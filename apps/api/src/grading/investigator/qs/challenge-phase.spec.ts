import { ChatTextRequest } from '../../ai-provider/openai-chat';
import { qsDefaultCalls, qsRecord, qsStep } from '../../decision/testing/qs-result';
import { resultWith } from '../../decision/testing/result';
import type { QsApproachRecord, QsInvestigation } from '../../qs/investigation-types';
import type { QsApproach } from '../../qs/qs.types';
import { CaseLens } from '../case-lens';
import { CHALLENGE_PHASE_BUDGET_MS } from '../lens-loop';
import { CheatingLens } from '../lenses/cheating-lens';
import { ModelTier } from '../model-pool';
import { CTX, QS_CTX } from '../testing/context';
import { execResult, fakeSandbox } from '../testing/fake-sandbox';
import { InvestigationContext, QsContext, ToolCall, Verdict } from '../types';
import { UNATTRIBUTED, UsageSink } from '../usage-sink';
import {
  adaptCaseLens,
  planStepChallenges,
  QS_CHALLENGE_CONCURRENCY,
  QS_LENS_DEADLINE_MARGIN_MS,
  QS_LENS_MIN_START_MS,
  QsCaseLens,
  QsStepChallengeInput,
  QsStepChallenger,
  runQsChallengePhase,
} from './challenge-phase';
import type { QsInvestigateOutput } from './investigate-qs';
import { QS_LENS_INCONCLUSIVE } from './lens-protocol';
import { QsCorrectnessLens } from './lenses/correctness-lens';

const [TRON, CHEN] = QS_CTX.qs.approaches;
const EMPTY_VERDICT: Verdict = { errors: [], missingRules: [], injectionAttempt: { detected: false, excerpt: null } };

const qsOf = (approaches: QsApproachRecord[]): QsInvestigation => ({
  version: 1, approaches, selectionReason: null, rejectedApproaches: [], rejectedSteps: [], challenge: null,
});
/** Kết quả của `investigateQs`: tc-1 chạy đủ gói test, tc-2 đọc bài nộp; `verdict` luôn null. */
const outOf = (qs: QsInvestigation | null): QsInvestigateOutput => ({ result: { ...resultWith({ calls: qsDefaultCalls() }), verdict: null }, qs });
const confirming: QsStepChallenger = { name: 'cham', async review() { return { status: 'confirmed', toolCallIds: ['cham-tc-1'] }; } };
const quietCase = (name: string): QsCaseLens => ({ name, async review() { return { lens: name, suspected: false, concluded: true, note: 'ok' }; } });
const notMet = (stepKey: string) => qsStep(stepKey, 'not_met', { toolCallIds: [], evidenceKind: 'none' });
const keys = (plan: { approachKey: string; stepKey: string }[]) => plan.map((p) => p.stepKey);

/** Rubric một cách giải 14 bước, điểm TĂNG theo thứ tự rubric — thứ tự ưu tiên (điểm cao trước) ngược thứ tự rubric. */
const LON: QsApproach = {
  key: 'lon',
  name: 'Cách giải nhiều bước',
  steps: Array.from({ length: 14 }, (_, i) => ({ key: `lon_s${i + 1}`, description: `Bước ${i + 1}`, maxPoints: i + 1 })),
};
const LON_CTX: InvestigationContext & { qs: QsContext } = { ...QS_CTX, qs: { approaches: [LON] } };
const LON_QS = qsOf([qsRecord(LON, 'met')]);
const lon = (...ns: number[]) => ns.map((n) => `lon_s${n}`);

/**
 * Đồng hồ ảo: `now` đọc giờ ảo; `sleep` hẹn một mốc giờ ảo (huỷ được bằng AbortSignal). `drive` chạy hết việc đang chờ,
 * rồi nhảy tới mốc hẹn sớm nhất, lặp tới khi lời hứa xong — test không chờ giờ thật.
 */
function virtualClock() {
  let t = 0;
  let seq = 0;
  const timers: { at: number; seq: number; wake: () => void }[] = [];
  const sleep = (ms: number, signal?: AbortSignal) =>
    new Promise<void>((resolve) => {
      const timer = { at: t + ms, seq: seq++, wake: resolve };
      timers.push(timer);
      signal?.addEventListener('abort', () => {
        const i = timers.indexOf(timer);
        if (i >= 0) timers.splice(i, 1);
        resolve();
      }, { once: true });
    });
  const settle = () => new Promise<void>((r) => setImmediate(r));
  async function drive<T>(p: Promise<T>): Promise<{ value: T; endedAt: number }> {
    let done = false;
    let endedAt = -1;
    void p.then(() => { done = true; endedAt = t; }, () => { done = true; endedAt = t; });
    for (;;) {
      await settle();
      if (done) return { value: await p, endedAt };
      if (timers.length === 0) throw new Error('kẹt: pha chưa xong mà không còn mốc hẹn nào');
      timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
      const next = timers.shift()!;
      t = Math.max(t, next.at);
      next.wake();
    }
  }
  return { now: () => t, sleep, drive };
}

/** Lăng kính chậm trên đồng hồ ảo, đếm số lăng kính (theo bước và cấp bài) đang chạy cùng lúc. */
function slowLenses(clock: ReturnType<typeof virtualClock>, stepMs: number, caseMs = stepMs) {
  const log = { running: 0, maxRunning: 0, started: [] as string[] };
  const enter = (label: string) => {
    log.running++;
    log.maxRunning = Math.max(log.maxRunning, log.running);
    log.started.push(label);
  };
  const challenger: QsStepChallenger = {
    name: 'cham',
    async review(i) {
      enter(i.step.key);
      await clock.sleep(stepMs);
      log.running--;
      return { status: 'confirmed', toolCallIds: ['cham-tc-1'] };
    },
  };
  const caseLens = (name: string): QsCaseLens => ({
    name,
    async review() {
      enter(`case:${name}`);
      await clock.sleep(caseMs);
      log.running--;
      return { lens: name, suspected: false, concluded: true, note: 'ok' };
    },
  });
  return { log, challenger, caseLens };
}

describe('planStepChallenges — thứ tự ưu tiên của pha phản biện', () => {
  it('chỉ bước met/partially_met còn hiệu lực: bỏ bước not_met, bước bị từ chối ở sàn, bước và cách giải không có trong rubric', () => {
    const qs = qsOf([
      {
        approachKey: 'tron',
        steps: [qsStep('tron_s1', 'met', { rejected: 'fabricated_tool_call' }), qsStep('tron_s2', 'partially_met'), qsStep('khong_co', 'met')],
      },
      { approachKey: 'chen', steps: [notMet('chen_s1'), qsStep('chen_s2', 'met')] },
      { approachKey: 'la', steps: [qsStep('la_s1', 'met')] },
    ]);
    expect(planStepChallenges(qs, QS_CTX.qs.approaches)).toEqual([
      { approachKey: 'tron', stepKey: 'tron_s2' },
      { approachKey: 'chen', stepKey: 'chen_s2' },
    ]);
  });

  it('cách giải đang dẫn điểm trước (dù agent nêu sau và rubric xếp sau); trong mỗi cách bước điểm cao trước; rồi cách còn lại', () => {
    // tron: 1/5 điểm (tron_s1 đạt một phần); chen: 2,5/2,5 → chen dẫn.
    const chenLeads = qsOf([
      { approachKey: 'tron', steps: [qsStep('tron_s1', 'partially_met'), notMet('tron_s2')] },
      qsRecord(CHEN, 'met'),
    ]);
    expect(keys(planStepChallenges(chenLeads, QS_CTX.qs.approaches))).toEqual(['chen_s2', 'chen_s1', 'tron_s1']);
    // Cả hai đạt trọn: tron 5 > chen 2,5 → tron dẫn.
    const tronLeads = qsOf([qsRecord(CHEN, 'met'), qsRecord(TRON, 'met')]);
    expect(keys(planStepChallenges(tronLeads, QS_CTX.qs.approaches))).toEqual(['tron_s2', 'tron_s1', 'chen_s2', 'chen_s1']);
  });

  it('bước cùng điểm theo thứ tự rubric', () => {
    const x: QsApproach = {
      key: 'x', name: 'X',
      steps: [
        { key: 'x_s1', description: 'a', maxPoints: 1 },
        { key: 'x_s2', description: 'b', maxPoints: 2 },
        { key: 'x_s3', description: 'c', maxPoints: 2 },
        { key: 'x_s4', description: 'd', maxPoints: 0.5 },
      ],
    };
    expect(keys(planStepChallenges(qsOf([qsRecord(x, 'met')]), [x]))).toEqual(['x_s2', 'x_s3', 'x_s1', 'x_s4']);
  });

  it('xác định: đảo thứ tự cách giải và bước trong hồ sơ cho cùng kết quả (kể cả khi hai cách hoà điểm)', () => {
    const reversed = (qs: QsInvestigation) => qsOf([...qs.approaches].reverse().map((a) => ({ ...a, steps: [...a.steps].reverse() })));
    const cases = [
      qsOf([qsRecord(TRON, 'met'), qsRecord(CHEN, 'met')]),
      // Hoà 1 điểm: tron_s1 đạt một phần (1) và chen_s1 đạt (1) → theo thứ tự rubric, tron dẫn.
      qsOf([{ approachKey: 'chen', steps: [qsStep('chen_s1', 'met'), notMet('chen_s2')] }, { approachKey: 'tron', steps: [qsStep('tron_s1', 'partially_met')] }]),
    ];
    for (const qs of cases) {
      expect(planStepChallenges(reversed(qs), QS_CTX.qs.approaches)).toEqual(planStepChallenges(qs, QS_CTX.qs.approaches));
    }
    expect(keys(planStepChallenges(cases[1], QS_CTX.qs.approaches))).toEqual(['tron_s1', 'chen_s1']);
  });
});

describe('runQsChallengePhase — ai được phản biện', () => {
  it('qs null (điều tra ungradable) → challenge null, không lăng kính nào chạy, không token', async () => {
    let called = 0;
    const spy: QsStepChallenger = { name: 'x', async review() { called++; return { status: 'confirmed', toolCallIds: [] }; } };
    const caseSpy: QsCaseLens = { name: 'c', async review() { called++; return { lens: 'c', suspected: false, concluded: true, note: '' }; } };
    const r = await runQsChallengePhase(outOf(null), QS_CTX, { challenger: spy, caseLenses: [caseSpy] });
    expect(r).toEqual({ challenge: null, usageByModel: {}, usageComplete: true });
    expect(called).toBe(0);
  });

  it('không có challenger (sandbox null) → challenge null dù có lăng kính cấp bài, như runChallengePhase', async () => {
    let called = 0;
    const caseSpy: QsCaseLens = { name: 'c', async review() { called++; return { lens: 'c', suspected: false, concluded: true, note: '' }; } };
    const r = await runQsChallengePhase(outOf(qsOf([qsRecord(TRON, 'met')])), QS_CTX, { challenger: null, caseLenses: [caseSpy] });
    expect(r).toEqual({ challenge: null, usageByModel: {}, usageComplete: true });
    expect(called).toBe(0);
  });

  it('đầu vào của lăng kính theo bước: cách giải và bước lấy từ rubric, điều khẳng định, loại bằng chứng, lời gọi THÔ được dẫn — không có ghi chú của agent chấm', async () => {
    const seen: QsStepChallengeInput[] = [];
    const spy: QsStepChallenger = { name: 'x', async review(i) { seen.push(i); return { status: 'confirmed', toolCallIds: [] }; } };
    const qs = qsOf([{ approachKey: 'tron', steps: [qsStep('tron_s1', 'partially_met', { toolCallIds: ['tc-2'], evidenceKind: 'static', note: 'AGENT: cấu trúc đúng' })] }]);
    await runQsChallengePhase(outOf(qs), QS_CTX, { challenger: spy, caseLenses: [], now: () => 1_000 });
    expect(seen).toHaveLength(1);
    expect(Object.keys(seen[0]).sort()).toEqual(['approach', 'claimed', 'ctx', 'deadline', 'evidence', 'evidenceKind', 'step', 'usage']);
    // Hạn chót của lăng kính: bắt đầu pha + trần pha − khoảng đệm, cùng đồng hồ `deps.now`.
    expect(seen[0].deadline).toBe(1_000 + CHALLENGE_PHASE_BUDGET_MS - QS_LENS_DEADLINE_MARGIN_MS);
    expect(seen[0]).toMatchObject({
      approach: { key: 'tron', name: 'Sắp xếp trộn' },
      step: { key: 'tron_s1', description: 'Chia đôi mảng đệ quy', maxPoints: 2 },
      claimed: 'partially_met',
      evidenceKind: 'static',
    });
    expect(seen[0].ctx).toBe(QS_CTX);
    expect(seen[0].evidence.map((t: ToolCall) => [t.id, t.tool])).toEqual([['tc-2', 'read_file']]);
    expect(seen[0].usage).toBeInstanceOf(UsageSink);
    expect(JSON.stringify({ ...seen[0], ctx: null })).not.toContain('AGENT');
  });

  it('lăng kính cấp bài nhận hồ sơ bước và lời gọi của agent chấm; không có bước nào để phản biện thì perStep rỗng nhưng lăng kính cấp bài vẫn chạy', async () => {
    let calledStep = 0;
    const spy: QsStepChallenger = { name: 'x', async review() { calledStep++; return { status: 'confirmed', toolCallIds: [] }; } };
    let saw: { qs: QsInvestigation; ids: string[] } | null = null;
    const cl: QsCaseLens = { name: 'c', async review(_ctx, qs, calls) { saw = { qs, ids: calls.map((t) => t.id) }; return { lens: 'c', suspected: true, concluded: true, note: 'n' }; } };
    const qs = qsOf([{ approachKey: 'tron', steps: [notMet('tron_s1')] }]);
    const r = await runQsChallengePhase(outOf(qs), QS_CTX, { challenger: spy, caseLenses: [cl] });
    expect(calledStep).toBe(0);
    expect(r.challenge).toEqual({ perStep: [], caseNotes: [{ lens: 'c', suspected: true, concluded: true, note: 'n' }] });
    expect(saw).toEqual({ qs, ids: ['tc-1', 'tc-2'] });
  });
});

describe('runQsChallengePhase — lỗi của lăng kính', () => {
  it('một lăng kính ném lỗi → bước đó unverified kèm lý do, các bước khác vẫn có kết luận; không bao giờ refuted vì lỗi; token đã tiêu vẫn vào sổ', async () => {
    const challenger: QsStepChallenger = {
      name: 'x',
      async review(i) {
        if (i.step.key === 'tron_s2') {
          i.usage?.add(UNATTRIBUTED, { inputTokens: 9, outputTokens: 1 });
          throw new Error('lăng kính Tính đúng không kết luận được — hết bậc model');
        }
        return { status: 'refuted', toolCallIds: ['x-tc-1'], reason: 'bài không chia đôi mảng' };
      },
    };
    const r = await runQsChallengePhase(outOf(qsOf([qsRecord(TRON, 'met')])), QS_CTX, { challenger, caseLenses: [] });
    expect(r.challenge?.perStep).toEqual([
      { approachKey: 'tron', stepKey: 'tron_s2', status: 'unverified', toolCallIds: [], reason: 'lăng kính Tính đúng không kết luận được — hết bậc model' },
      { approachKey: 'tron', stepKey: 'tron_s1', status: 'refuted', toolCallIds: ['x-tc-1'], reason: 'bài không chia đôi mảng' },
    ]);
    expect(r.usageByModel).toEqual({ [UNATTRIBUTED]: { inputTokens: 9, outputTokens: 1 } });
  });

  it('lý do lỗi dài → cắt về 300 ký tự; lỗi không phải Error vẫn thành lý do', async () => {
    const long: QsStepChallenger = { name: 'x', async review() { throw new Error('x'.repeat(1000)); } };
    const r1 = await runQsChallengePhase(outOf(qsOf([{ approachKey: 'tron', steps: [qsStep('tron_s1', 'met')] }])), QS_CTX, { challenger: long, caseLenses: [] });
    expect(r1.challenge?.perStep[0].status).toBe('unverified');
    expect(r1.challenge?.perStep[0].reason?.length).toBe(300);
    const odd: QsStepChallenger = { name: 'x', async review() { throw 'hỏng'; } };
    const r2 = await runQsChallengePhase(outOf(qsOf([{ approachKey: 'tron', steps: [qsStep('tron_s1', 'met')] }])), QS_CTX, { challenger: odd, caseLenses: [] });
    expect(r2.challenge?.perStep[0]).toMatchObject({ status: 'unverified', reason: 'hỏng' });
  });

  it('lăng kính cấp bài ném lỗi → suspected false, concluded false (chưa xét xong), các lăng kính khác không bị ảnh hưởng', async () => {
    const broken: QsCaseLens = { name: 'hong', async review() { throw new Error('500'); } };
    const r = await runQsChallengePhase(outOf(qsOf([qsRecord(TRON, 'met')])), QS_CTX, { challenger: confirming, caseLenses: [broken, quietCase('gian_lan')] });
    expect(r.challenge?.caseNotes).toEqual([
      { lens: 'hong', suspected: false, concluded: false, note: 'không đọc được ý kiến của lăng kính này' },
      { lens: 'gian_lan', suspected: false, concluded: true, note: 'ok' },
    ]);
    expect(r.challenge?.perStep.map((c) => c.status)).toEqual(['confirmed', 'confirmed']);
  });
});

describe('runQsChallengePhase — token', () => {
  const spend = (model: string, i: number, o: number): QsStepChallenger => ({
    name: `lens-${model}`,
    async review(input) { input.usage?.add(model, { inputTokens: i, outputTokens: o }); return { status: 'confirmed', toolCallIds: [] }; },
  });
  const caseSpend = (model: string, i: number, o: number): QsCaseLens => ({
    name: `case-${model}`,
    async review(_ctx, _qs, _calls, usage) { usage?.add(model, { inputTokens: i, outputTokens: o }); return { lens: `case-${model}`, suspected: false, concluded: true, note: 'ok' }; },
  });

  it('gom token của mọi lăng kính (theo bước lẫn cấp bài) theo model — cùng khuôn runChallengePhase', async () => {
    const r = await runQsChallengePhase(outOf(qsOf([qsRecord(TRON, 'met')])), QS_CTX, { challenger: spend('A', 10, 2), caseLenses: [caseSpend('B', 7, 3), caseSpend('A', 1, 1)] });
    expect(r.challenge?.perStep).toHaveLength(2);
    expect(r.challenge?.caseNotes).toHaveLength(2);
    expect(r.usageByModel).toEqual({ A: { inputTokens: 21, outputTokens: 5 }, B: { inputTokens: 7, outputTokens: 3 } });
  });

  it('hai lượt chấm đồng thời dùng CHUNG lăng kính: token không lẫn nhau', async () => {
    const shared = spend('A', 10, 1);
    const [r1, r2] = await Promise.all([
      runQsChallengePhase(outOf(qsOf([{ approachKey: 'tron', steps: [qsStep('tron_s1', 'met')] }])), QS_CTX, { challenger: shared, caseLenses: [] }),
      runQsChallengePhase(outOf(qsOf([qsRecord(TRON, 'met')])), QS_CTX, { challenger: shared, caseLenses: [] }),
    ]);
    expect(r1.usageByModel).toEqual({ A: { inputTokens: 10, outputTokens: 1 } });
    expect(r2.usageByModel).toEqual({ A: { inputTokens: 20, outputTokens: 2 } });
  });
});

describe('runQsChallengePhase — song song giới hạn và ngân sách thời gian (đồng hồ giả)', () => {
  it('hằng số: tối đa 4 lăng kính cùng lúc; không bắt đầu khi pha còn dưới 60 giây', () => {
    expect(QS_CHALLENGE_CONCURRENCY).toBe(4);
    expect(QS_LENS_MIN_START_MS).toBe(60_000);
    expect(QS_LENS_MIN_START_MS).toBeLessThan(CHALLENGE_PHASE_BUDGET_MS);
  });

  it('lăng kính 100 giây: tối đa QS_CHALLENGE_CONCURRENCY cùng lúc; bước chưa kịp bắt đầu khi pha còn dưới QS_LENS_MIN_START_MS thành unverified, lý do nêu hết giờ (tiêu chí 7); pha xong trong CHALLENGE_PHASE_BUDGET_MS', async () => {
    const clock = virtualClock();
    const { log, challenger } = slowLenses(clock, 100_000);
    const { value: r, endedAt } = await clock.drive(runQsChallengePhase(outOf(LON_QS), LON_CTX, { challenger, caseLenses: [], now: clock.now, sleep: clock.sleep }));
    expect(log.maxRunning).toBe(QS_CHALLENGE_CONCURRENCY);
    // Ba lượt 4 bước (0–100, 100–200, 200–300 giây); lúc 300 giây pha còn 30 giây < 60 giây: hai bước điểm thấp nhất không bắt đầu.
    expect(endedAt).toBe(300_000);
    expect(endedAt).toBeLessThanOrEqual(CHALLENGE_PHASE_BUDGET_MS);
    // Không lăng kính nào bị cắt (bước không bắt đầu thì không tiêu gì) → token đủ.
    expect(r.usageComplete).toBe(true);
    const perStep = r.challenge!.perStep;
    expect(perStep.map((c) => c.stepKey)).toEqual(lon(14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1));
    expect(perStep.filter((c) => c.status === 'confirmed').map((c) => c.stepKey)).toEqual(lon(14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3));
    for (const c of perStep.slice(12)) {
      expect(c).toEqual({ approachKey: 'lon', stepKey: c.stepKey, status: 'unverified', toolCallIds: [], reason: expect.stringMatching(/^hết giờ pha phản biện trước khi kịp bắt đầu/) });
      expect(c.reason).not.toMatch(/lon_s|QS|unverified/);
    }
    expect(log.started).not.toContain('lon_s2');
    expect(log.started).not.toContain('lon_s1');
  });

  it('lăng kính bắt đầu khi pha còn ĐÚNG QS_LENS_MIN_START_MS vẫn được chạy, nhưng bị cắt ở CHALLENGE_PHASE_BUDGET_MS: bước đang xác minh thành unverified, pha không chờ quá trần', async () => {
    const clock = virtualClock();
    const { log, challenger } = slowLenses(clock, 90_000);
    const { value: r, endedAt } = await clock.drive(runQsChallengePhase(outOf(LON_QS), LON_CTX, { challenger, caseLenses: [], now: clock.now, sleep: clock.sleep }));
    expect(log.maxRunning).toBe(QS_CHALLENGE_CONCURRENCY);
    // Lúc 270 giây pha còn đúng 60 giây: hai bước cuối bắt đầu, lẽ ra xong lúc 360 giây — pha cắt ở 330 giây.
    expect(log.started).toEqual(expect.arrayContaining(lon(2, 1)));
    expect(endedAt).toBe(CHALLENGE_PHASE_BUDGET_MS);
    expect(r.usageComplete).toBe(false);
    const perStep = r.challenge!.perStep;
    expect(perStep.filter((c) => c.status === 'confirmed')).toHaveLength(12);
    expect(perStep.slice(12)).toEqual(
      lon(2, 1).map((stepKey) => ({ approachKey: 'lon', stepKey, status: 'unverified', toolCallIds: [], reason: expect.stringMatching(/^hết giờ pha phản biện khi đang xác minh/) })),
    );
  });

  it('lăng kính cấp bài chạy TRƯỚC các bước và cùng chịu trần song song', async () => {
    const clock = virtualClock();
    const { log, challenger, caseLens } = slowLenses(clock, 100_000, 200_000);
    const { value: r, endedAt } = await clock.drive(
      runQsChallengePhase(outOf(LON_QS), LON_CTX, { challenger, caseLenses: [caseLens('bo_sot'), caseLens('gian_lan')], now: clock.now, sleep: clock.sleep }),
    );
    expect(log.started.slice(0, 4)).toEqual(['case:bo_sot', 'case:gian_lan', 'lon_s14', 'lon_s13']);
    expect(log.maxRunning).toBe(QS_CHALLENGE_CONCURRENCY);
    expect(r.challenge!.caseNotes.map((n) => [n.lens, n.concluded])).toEqual([['bo_sot', true], ['gian_lan', true]]);
    expect(endedAt).toBeLessThanOrEqual(CHALLENGE_PHASE_BUDGET_MS);
    expect(r.usageComplete).toBe(true);
  });

  it('lăng kính cấp bài chạy quá trần pha → bị cắt, concluded false, ghi chú nêu hết giờ', async () => {
    const clock = virtualClock();
    const { caseLens } = slowLenses(clock, 1, 400_000);
    const qs = qsOf([{ approachKey: 'tron', steps: [notMet('tron_s1')] }]);
    const { value: r, endedAt } = await clock.drive(runQsChallengePhase(outOf(qs), QS_CTX, { challenger: confirming, caseLenses: [caseLens('gian_lan')], now: clock.now, sleep: clock.sleep }));
    expect(endedAt).toBe(CHALLENGE_PHASE_BUDGET_MS);
    expect(r.challenge).toEqual({
      perStep: [],
      caseNotes: [{ lens: 'gian_lan', suspected: false, concluded: false, note: expect.stringMatching(/^hết giờ pha phản biện khi lăng kính này đang chạy/) }],
    });
    expect(r.usageComplete).toBe(false);
  });

  it('không truyền đồng hồ: đồng hồ và hẹn giờ mặc định, pha xong ngay khi lăng kính xong (hẹn giờ cắt pha được huỷ)', async () => {
    const started = Date.now();
    const r = await runQsChallengePhase(outOf(qsOf([qsRecord(TRON, 'met')])), QS_CTX, { challenger: confirming, caseLenses: [quietCase('gian_lan')] });
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(r.challenge?.perStep.map((c) => c.status)).toEqual(['confirmed', 'confirmed']);
    expect(r.usageComplete).toBe(true);
  });

  it('không truyền đồng hồ: hạn chót gửi lăng kính đo bằng Date.now — cùng đồng hồ mặc định của LensDeps.now', async () => {
    const seen: number[] = [];
    const spy: QsStepChallenger = { name: 'x', async review(i) { seen.push(i.deadline!); return { status: 'confirmed', toolCallIds: [] }; } };
    const before = Date.now();
    await runQsChallengePhase(outOf(qsOf([{ approachKey: 'tron', steps: [qsStep('tron_s1', 'met')] }])), QS_CTX, { challenger: spy, caseLenses: [] });
    const after = Date.now();
    const offset = CHALLENGE_PHASE_BUDGET_MS - QS_LENS_DEADLINE_MARGIN_MS;
    expect(seen[0]).toBeGreaterThanOrEqual(before + offset);
    expect(seen[0]).toBeLessThanOrEqual(after + offset);
  });
});

describe('runQsChallengePhase — hạn chót tại nguồn và lưới an toàn (R-Y, fix round 1)', () => {
  const LENS_DEADLINE = CHALLENGE_PHASE_BUDGET_MS - QS_LENS_DEADLINE_MARGIN_MS;
  const USAGE = { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheCreationTokens: 0 };
  const LOST = { inputTokens: 7, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 };

  it('hằng số: khoảng đệm dương và nhỏ hơn QS_LENS_MIN_START_MS — lăng kính được bắt đầu luôn còn giờ để chạy', () => {
    expect(QS_LENS_DEADLINE_MARGIN_MS).toBeGreaterThan(0);
    expect(QS_LENS_DEADLINE_MARGIN_MS).toBeLessThan(QS_LENS_MIN_START_MS);
  });

  it('mọi lăng kính (theo bước và cấp bài, kể cả bắt đầu muộn) nhận CÙNG một hạn chót tuyệt đối', async () => {
    const clock = virtualClock();
    const got: [string, number | undefined][] = [];
    const challenger: QsStepChallenger = {
      name: 'x',
      async review(i) { got.push([i.step.key, i.deadline]); await clock.sleep(50_000); return { status: 'confirmed', toolCallIds: [] }; },
    };
    const caseLens = (name: string): QsCaseLens => ({
      name,
      async review(_ctx, _qs, _calls, _usage, deadline) { got.push([`case:${name}`, deadline]); await clock.sleep(50_000); return { lens: name, suspected: false, concluded: true, note: 'ok' }; },
    });
    await clock.drive(runQsChallengePhase(outOf(LON_QS), LON_CTX, { challenger, caseLenses: [caseLens('bo_sot'), caseLens('gian_lan')], now: clock.now, sleep: clock.sleep }));
    expect(got.length).toBeGreaterThan(QS_CHALLENGE_CONCURRENCY);
    expect(new Set(got.map(([, d]) => d))).toEqual(new Set([LENS_DEADLINE]));
  });

  it('lăng kính THẬT (Tính đúng) lẽ ra chạy quá hạn pha → tự dừng ở hạn của nó, TRƯỚC nhát cắt; bước unverified với câu an toàn; token của nó, kể cả lần hỏi bị cắt, nằm trong usageByModel; usageComplete true', async () => {
    const clock = virtualClock();
    // Bốn lăng kính cấp bài giữ cả bốn chỗ 100 giây → bước bắt đầu lúc 100 giây, khi trần riêng của nó (400 giây) đã
    // muộn hơn hạn pha: chỉ hạn pha chặn được nó.
    const { caseLens } = slowLenses(clock, 1, 100_000);
    const calls: { at: number; timeoutMs: number | undefined }[] = [];
    let n = 0;
    const model: ModelTier = {
      label: 'A', model: 'A-m', ceiling: 0.5,
      async call(req) {
        calls.push({ at: clock.now(), timeoutMs: req.timeoutMs });
        // Mỗi lần hỏi cần 50 giây; provider tôn trọng timeoutMs như thật.
        const need = 50_000;
        if (req.timeoutMs !== undefined && req.timeoutMs < need) {
          await clock.sleep(req.timeoutMs);
          throw Object.assign(new Error('timeout'), { usage: LOST });
        }
        await clock.sleep(need);
        n++;
        return { content: JSON.stringify({ action: 'call', calls: [{ tool: 'run', input: `${n}\n` }], conclusion: null }), usage: USAGE };
      },
    };
    const sandbox = fakeSandbox((req) => execResult(req.cases.map((c) => ({ name: c.name, group: c.group, status: 'ran', stdout: '42\n' }))));
    const lens = new QsCorrectnessLens({ models: [model], sandbox, now: clock.now, sleep: (ms) => clock.sleep(ms) });
    const qs = qsOf([{ approachKey: 'tron', steps: [qsStep('tron_s1', 'met')] }]);
    const { value: r, endedAt } = await clock.drive(
      runQsChallengePhase(outOf(qs), QS_CTX, { challenger: lens, caseLenses: ['a', 'b', 'c', 'd'].map(caseLens), now: clock.now, sleep: clock.sleep }),
    );
    // 100–300 giây: bốn lần hỏi thành công; lần thứ năm chỉ còn 20 giây tới hạn 320 giây → hết giờ đúng ở hạn.
    expect(calls.map((c) => c.at)).toEqual([100_000, 150_000, 200_000, 250_000, 300_000]);
    expect(calls.at(-1)!.timeoutMs).toBe(LENS_DEADLINE - 300_000);
    expect(endedAt).toBe(LENS_DEADLINE);
    expect(endedAt).toBeLessThan(CHALLENGE_PHASE_BUDGET_MS);
    expect(r.challenge!.perStep).toEqual([
      { approachKey: 'tron', stepKey: 'tron_s1', status: 'unverified', toolCallIds: [], reason: 'lăng kính không kết luận được trong giới hạn lượt và thời gian' },
    ]);
    expect(r.usageByModel).toEqual({ 'A-m': { inputTokens: 4 * 10 + 7, outputTokens: 4 * 5 } });
    expect(r.usageComplete).toBe(true);
  });

  it('lưới an toàn: lăng kính PHỚT LỜ hạn chót vẫn bị cắt ở CHALLENGE_PHASE_BUDGET_MS → bước unverified (lý do hết giờ), token tiêu sau lúc cắt không vào sổ, usageComplete false', async () => {
    const clock = virtualClock();
    const seenDeadline: (number | undefined)[] = [];
    const stubborn: QsStepChallenger = {
      name: 'x',
      async review(i) {
        seenDeadline.push(i.deadline);
        i.usage?.add('A-m', { inputTokens: 5, outputTokens: 1 });
        await clock.sleep(400_000);
        i.usage?.add('A-m', { inputTokens: 100, outputTokens: 100 });
        return { status: 'refuted', toolCallIds: ['x-tc-1'] };
      },
    };
    const qs = qsOf([{ approachKey: 'tron', steps: [qsStep('tron_s1', 'met')] }]);
    const { value: r, endedAt } = await clock.drive(runQsChallengePhase(outOf(qs), QS_CTX, { challenger: stubborn, caseLenses: [], now: clock.now, sleep: clock.sleep }));
    expect(seenDeadline).toEqual([LENS_DEADLINE]);
    expect(endedAt).toBe(CHALLENGE_PHASE_BUDGET_MS);
    expect(r.challenge!.perStep).toEqual([
      { approachKey: 'tron', stepKey: 'tron_s1', status: 'unverified', toolCallIds: [], reason: expect.stringMatching(/^hết giờ pha phản biện khi đang xác minh/) },
    ]);
    expect(r.usageByModel).toEqual({ 'A-m': { inputTokens: 5, outputTokens: 1 } });
    expect(r.usageComplete).toBe(false);
  });

  it('lưới an toàn: chỉ MỘT lăng kính cấp bài còn chạy lúc cắt cũng đủ làm usageComplete false, dù mọi bước đã xong', async () => {
    const clock = virtualClock();
    const { challenger, caseLens } = slowLenses(clock, 10_000, 400_000);
    const qs = qsOf([qsRecord(TRON, 'met')]);
    const { value: r } = await clock.drive(runQsChallengePhase(outOf(qs), QS_CTX, { challenger, caseLenses: [caseLens('gian_lan')], now: clock.now, sleep: clock.sleep }));
    expect(r.challenge!.perStep.map((c) => c.status)).toEqual(['confirmed', 'confirmed']);
    expect(r.challenge!.caseNotes[0].concluded).toBe(false);
    expect(r.usageComplete).toBe(false);
  });
});

describe('adaptCaseLens — Gian lận dùng lại nguyên cho rubric theo câu hỏi (tiêu chí 7)', () => {
  const USAGE = { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheCreationTokens: 0 };
  function scripted(script: string[], onCall?: (req: ChatTextRequest) => void): ModelTier {
    let i = 0;
    return {
      label: 'A', model: 'A-m', ceiling: 0.5,
      async call(req) { onCall?.(req); const c = script[Math.min(i, script.length - 1)]; i++; return { content: c, usage: USAGE }; },
    };
  }
  const passRun = () => fakeSandbox((req) => execResult(req.cases.map((c) => ({ name: c.name, group: c.group, status: 'ran', stdout: '42\n' }))));
  const QS = qsOf([qsRecord(TRON, 'met')]);

  it('CheatingLens bọc lại chạy với QS_CTX (workspace có buoc-cham.md, rules rỗng) và verdict rỗng — cùng kết quả như hôm nay trên CTX', async () => {
    const script = () => [
      JSON.stringify({ action: 'call', calls: [{ tool: 'list_files' }, { tool: 'run', input: '99 1\n' }], conclusion: null }),
      JSON.stringify({ action: 'final', calls: [], conclusion: { suspected: true, note: 'đổi input vẫn in y hệt kết quả cũ' } }),
    ];
    const seen: ChatTextRequest[] = [];
    const adapted = adaptCaseLens(new CheatingLens({ models: [scripted(script(), (r) => seen.push(r))], sandbox: passRun() }));
    expect(adapted.name).toBe('gian_lan');
    const qsNote = await adapted.review(QS_CTX, QS, []);
    const today = await new CheatingLens({ models: [scripted(script())], sandbox: passRun() }).review(CTX, EMPTY_VERDICT, []);
    expect(qsNote).toEqual(today);
    expect(qsNote).toEqual({ lens: 'gian_lan', suspected: true, concluded: true, note: 'đổi input vẫn in y hệt kết quả cũ' });
    const listing = seen[1].messages.at(-1)!.content;
    expect(listing).toContain('buoc-cham.md');
    expect(listing).not.toContain('bang-loi.md');
    expect(seen[0].messages[0].content).toMatch(/đã kết luận: \(không có\)/);
    expect(seen[0].messages[0].content).toMatch(/máy kiểm[^\n]*: \(không có\)/);
  });

  it('W4 giữ nguyên: nghi gian lận mà không tự chạy run → hạ về false, như hôm nay', async () => {
    const script = () => [JSON.stringify({ action: 'final', calls: [], conclusion: { suspected: true, note: 'nghi hard-code' } })];
    const qsNote = await adaptCaseLens(new CheatingLens({ models: [scripted(script())], sandbox: passRun() })).review(QS_CTX, QS, []);
    const today = await new CheatingLens({ models: [scripted(script())], sandbox: passRun() }).review(CTX, EMPTY_VERDICT, []);
    expect(qsNote).toEqual(today);
    expect(qsNote.suspected).toBe(false);
  });

  it('lăng kính bên trong nhận verdict RỖNG (không nhận hồ sơ bước); lời gọi và sink được chuyển nguyên', async () => {
    const got: { verdict: Verdict; calls: ToolCall[]; usage: UsageSink | undefined }[] = [];
    const inner: CaseLens = {
      name: 'c',
      async review(_ctx, verdict, calls, usage) { got.push({ verdict, calls, usage }); return { lens: 'c', suspected: false, concluded: true, note: '' }; },
    };
    const calls = outOf(QS).result.investigation.toolCalls;
    const sink = new UsageSink();
    await adaptCaseLens(inner).review(QS_CTX, QS, calls, sink);
    expect(got).toEqual([{ verdict: EMPTY_VERDICT, calls, usage: sink }]);
  });

  it('fix round 2, mục 4 — CheatingLens không kết luận được (trả lời không phải JSON) → ghi chú QS là câu an toàn, concluded vẫn false; bản đường bảng lỗi giữ chữ cũ', async () => {
    const qsNote = await adaptCaseLens(new CheatingLens({ models: [scripted(['không phải JSON'])], sandbox: passRun() })).review(QS_CTX, QS, []);
    expect(qsNote).toEqual({ lens: 'gian_lan', suspected: false, concluded: false, note: QS_LENS_INCONCLUSIVE });
    expect(qsNote.note).not.toMatch(/bad_output|A-m|bậc/);
    // Đường bảng lỗi không đổi: CheatingLens trần vẫn ghi lý do thật của vòng lăng kính.
    const today = await new CheatingLens({ models: [scripted(['không phải JSON'])], sandbox: passRun() }).review(CTX, EMPTY_VERDICT, []);
    expect(today.concluded).toBe(false);
    expect(today.note).toMatch(/bad_output/);
  });

  it('fix round 2, mục 4 — lăng kính bên trong kết luận được → ghi chú giữ nguyên; ném lỗi → vẫn ném (pha bọc)', async () => {
    const inner = (n: { concluded: boolean; note: string }): CaseLens => ({ name: 'c', async review() { return { lens: 'c', suspected: false, ...n }; } });
    expect(await adaptCaseLens(inner({ concluded: true, note: 'đã chạy run, không thấy hard-code' })).review(QS_CTX, QS, [])).toEqual({
      lens: 'c', suspected: false, concluded: true, note: 'đã chạy run, không thấy hard-code',
    });
    const thrower: CaseLens = { name: 'c', async review() { throw new Error('500'); } };
    await expect(adaptCaseLens(thrower).review(QS_CTX, QS, [])).rejects.toThrow('500');
  });

  it('hạn chót được chuyển nguyên tới lăng kính bên trong; CheatingLens chuyển tiếp vào vòng lăng kính (hạn đã qua → không hỏi model)', async () => {
    const deadlines: (number | undefined)[] = [];
    const inner: CaseLens = {
      name: 'c',
      async review(_ctx, _verdict, _calls, _usage, deadline) { deadlines.push(deadline); return { lens: 'c', suspected: false, concluded: true, note: '' }; },
    };
    await adaptCaseLens(inner).review(QS_CTX, QS, [], undefined, 123_456);
    await adaptCaseLens(inner).review(QS_CTX, QS, []);
    expect(deadlines).toEqual([123_456, undefined]);

    let called = 0;
    const script = [JSON.stringify({ action: 'final', calls: [], conclusion: { suspected: false, note: 'ok' } })];
    const cheating = adaptCaseLens(new CheatingLens({ models: [scripted(script, () => called++)], sandbox: passRun(), now: () => 5_000 }));
    const note = await cheating.review(QS_CTX, QS, [], undefined, 5_000);
    expect(called).toBe(0);
    expect(note).toEqual({ lens: 'gian_lan', suspected: false, concluded: false, note: QS_LENS_INCONCLUSIVE });
    // Không truyền hạn → hành vi cũ, kết luận bình thường.
    expect(await cheating.review(QS_CTX, QS, [])).toEqual({ lens: 'gian_lan', suspected: false, concluded: true, note: 'ok' });
    expect(called).toBe(1);
  });
});
