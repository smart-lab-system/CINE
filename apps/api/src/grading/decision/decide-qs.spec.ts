import type { QsStoredChallenge, QsStepChallenge } from '../qs/investigation-types';
import type { QsApproach } from '../qs/qs.types';
import type { StoredInvestigation } from '../scoring/stored-investigation';
import { BUDGET_STOPS } from './decide';
import { decideQs, QsDecision, QsDecisionInput } from './decide-qs';
import {
  largestProductApproaches,
  QS_BUNDLE_CASES,
  qsRecord,
  qsRunAll,
  qsStep,
  qsStoredWith,
} from './testing/qs-result';
import { readFileCall, runTestsCall } from './testing/result';
import type { CaseFlagCode } from './types';

/** "Tích lớn nhất": Sliding Window 7, Brute Force 5, Prefix Products 6, Two-Pointer 5, Logarithm 5 điểm; M = 700. */
const RUBRIC = largestProductApproaches();
const approach = (key: string): QsApproach => RUBRIC.find((a) => a.key === key)!;
const SW = approach('sliding_window');
const BF = approach('brute_force');
const TP = approach('two_pointer');
const READ = () => readFileCall('tc-2', 'bai-nop/main.cpp');

function input(stored: StoredInvestigation = qsStoredWith(), over: Partial<QsDecisionInput> = {}): QsDecisionInput {
  return {
    result: stored.result,
    qs: stored.qs,
    approaches: RUBRIC,
    bundle: { cases: QS_BUNDLE_CASES },
    modelCeiling: stored.modelCeiling,
    ...over,
  };
}

const codes = (d: QsDecision): CaseFlagCode[] => d.caseFlags.map((f) => f.code);
const flagOf = (d: QsDecision, code: CaseFlagCode) => d.caseFlags.find((f) => f.code === code);

/** Hai lăng kính cấp bài đã kết luận "không có gì đáng ngờ". */
const CONCLUDED_NOTES: QsStoredChallenge['caseNotes'] = [
  { lens: 'gian_lan', suspected: false, concluded: true, note: 'không thấy hard-code' },
  { lens: 'bo_sot', suspected: false, concluded: true, note: 'không bước nào bị bỏ sót' },
];

/** Kết luận phản biện cho mọi bước của một cách giải; `except` ghi đè từng bước. */
function challengeOf(
  a: QsApproach,
  status: QsStepChallenge['status'],
  except: Record<string, Partial<QsStepChallenge>> = {},
  caseNotes: QsStoredChallenge['caseNotes'] = CONCLUDED_NOTES,
): QsStoredChallenge {
  return {
    perStep: a.steps.map((s) => ({
      approachKey: a.key,
      stepKey: s.key,
      status,
      toolCallIds: ['tc-9'],
      ...except[s.key],
    })),
    caseNotes,
  };
}

describe('decideQs — D5: không bao giờ tự chốt', () => {
  it('không bao giờ trả auto: bài hoàn hảo, bằng chứng executed, mọi lăng kính xác nhận, không cờ nào khác → outcome flagged, có caseFlag qs_auto_disabled', () => {
    const stored = qsStoredWith({ approaches: [qsRecord(SW, 'met')], challenge: challengeOf(SW, 'confirmed') });
    const d = decideQs(input(stored, { rulerTrust: 'teacher' }));
    expect(d.outcome).toBe('flagged');
    expect(d.ungradable).toBeNull();
    expect(d.caseFlags).toEqual([{ code: 'qs_auto_disabled', detail: expect.any(String) }]);
    // Chữ gửi giảng viên: không mã mục spec, không tên nội bộ.
    expect(d.caseFlags[0].detail).not.toMatch(/§|\bQS\b|qs_/);
    expect(d).toMatchObject({ scoreHundredths: 700, maxHundredths: 700, confidence: 0.8 });
  });
});

describe('decideQs — sàn như rubric chung', () => {
  it('cuộc điều tra ungradable → ungradable, giữ nguyên lớp và lý do; không điểm, không breakdown, không cờ', () => {
    const ungradable = { class: 'submission' as const, reason: 'bài nộp không có dòng mã nào (T-EMPTY-1)' };
    const d = decideQs(input(qsStoredWith({ kind: 'ungradable', ungradable })));
    expect(d).toEqual({
      outcome: 'ungradable',
      ungradable,
      scoreHundredths: null,
      maxHundredths: 700,
      confidence: null,
      caseFlags: [],
      breakdown: null,
    });
  });

  it('cuộc điều tra ungradable mà không ghi lý do → ungradable lớp system', () => {
    const d = decideQs(input(qsStoredWith({ kind: 'ungradable' })));
    expect(d).toMatchObject({ outcome: 'ungradable', ungradable: { class: 'system' } });
  });

  it('gói test rỗng → ungradable lớp system', () => {
    const d = decideQs(input(qsStoredWith(), { bundle: { cases: [] } }));
    expect(d).toMatchObject({
      outcome: 'ungradable',
      scoreHundredths: null,
      breakdown: null,
      ungradable: { class: 'system', reason: expect.stringMatching(/gói test rỗng/) },
    });
    expect(d.ungradable?.reason).not.toMatch(/§/);
  });

  it('còn ca chưa có kết quả (uncoveredCases) → ungradable lớp system, nêu nhóm còn thiếu', () => {
    const half = runTestsCall('tc-1', 'co_ban', [{ name: 'c1', group: 'co_ban', status: 'pass' }]);
    const d = decideQs(input(qsStoredWith({ calls: [half, READ()] })));
    expect(d).toMatchObject({
      outcome: 'ungradable',
      breakdown: null,
      ungradable: { class: 'system', reason: expect.stringMatching(/chưa chạy đủ.*bien/) },
    });
  });

  it('không lời gọi run_tests nào, dù mọi bước được khẳng định bằng đọc file → ungradable, không phải điểm', () => {
    const steps = SW.steps.map((s) => qsStep(s.key, 'met', { toolCallIds: ['tc-2'], evidenceKind: 'static' }));
    const d = decideQs(input(qsStoredWith({ calls: [READ()], approaches: [{ approachKey: SW.key, steps }] })));
    expect(d).toMatchObject({ outcome: 'ungradable', scoreHundredths: null, ungradable: { class: 'system' } });
  });

  it.each([...BUDGET_STOPS])('cạn ngân sách (%s) với 0 bước được tính điểm → ungradable lớp system (T-FLOOR-1)', (stop) => {
    const stored = qsStoredWith({ stopReason: stop, flags: ['budget_exhausted'], approaches: [qsRecord(SW, 'not_met')] });
    expect(decideQs(input(stored))).toMatchObject({
      outcome: 'ungradable',
      scoreHundredths: null,
      breakdown: null,
      ungradable: { class: 'system', reason: expect.stringMatching(/T-FLOOR-1/) },
    });
  });

  it('cạn ngân sách và mọi bước được khẳng định đều bị phản biện bác → điểm đạt 0, vẫn là T-FLOOR-1', () => {
    const stored = qsStoredWith({
      stopReason: 'max_rounds',
      approaches: [qsRecord(SW, 'not_met', { sw_logic: 'met' })],
      challenge: { perStep: [{ approachKey: SW.key, stepKey: 'sw_logic', status: 'refuted', toolCallIds: ['tc-9'] }], caseNotes: CONCLUDED_NOTES },
    });
    expect(decideQs(input(stored)).ungradable?.reason).toMatch(/T-FLOOR-1/);
  });

  it('cạn ngân sách NHƯNG có bước được tính điểm → flagged, giữ điểm, cờ budget_exhausted', () => {
    const stored = qsStoredWith({
      stopReason: 'max_rounds',
      flags: ['budget_exhausted'],
      approaches: [qsRecord(SW, 'not_met', { sw_logic: 'met' })],
    });
    const d = decideQs(input(stored));
    expect(d).toMatchObject({ outcome: 'flagged', ungradable: null, scoreHundredths: 200 });
    expect(d.caseFlags).toContainEqual({ code: 'investigation_flag', detail: 'budget_exhausted' });
  });

  it.each([
    ['null', null],
    ['undefined (hồ sơ cũ)', undefined],
  ])('qs %s → ungradable lớp system, lý do nói thiếu dữ liệu bước', (_label, qs) => {
    const d = decideQs(input(qsStoredWith(), { qs }));
    expect(d).toMatchObject({
      outcome: 'ungradable',
      scoreHundredths: null,
      breakdown: null,
      ungradable: { class: 'system', reason: expect.stringMatching(/dữ liệu bước/) },
    });
  });

  it('không cách giải hợp lệ (mọi approachKey lạ, hay không nêu cách nào) → ungradable lớp system, không phải điểm 0 bịa', () => {
    for (const approaches of [[{ approachKey: 'khong_co', steps: [qsStep('x', 'met')] }], []]) {
      expect(decideQs(input(qsStoredWith({ approaches })))).toMatchObject({
        outcome: 'ungradable',
        scoreHundredths: null,
        breakdown: null,
        ungradable: { class: 'system', reason: expect.stringMatching(/cách giải/) },
      });
    }
  });

  it('rubric có cách giải không bước không làm hàm ném; agent chỉ nêu cách đó → ungradable lớp system', () => {
    const approaches = [...RUBRIC, { key: 'rong', name: 'Rỗng', steps: [] }];
    expect(decideQs(input(qsStoredWith(), { approaches }))).toMatchObject({ outcome: 'flagged', scoreHundredths: 700 });
    const onlyEmpty = qsStoredWith({ approaches: [{ approachKey: 'rong', steps: [] }] });
    expect(decideQs(input(onlyEmpty, { approaches }))).toMatchObject({ outcome: 'ungradable', ungradable: { class: 'system' } });
  });

  it('thứ tự kiểm là luật: điều tra ungradable → gói rỗng → ca chưa chạy → qs thiếu → cạn ngân sách + 0 điểm → không cách giải hợp lệ', () => {
    const reason = (stored: StoredInvestigation, over: Partial<QsDecisionInput> = {}) =>
      decideQs(input(stored, over)).ungradable?.reason;
    const empty = { bundle: { cases: [] } };
    expect(reason(qsStoredWith({ kind: 'ungradable', ungradable: { class: 'submission', reason: 'rỗng' } }), empty)).toBe('rỗng');
    expect(reason(qsStoredWith({ calls: [READ()] }), empty)).toMatch(/gói test rỗng/);
    expect(reason(qsStoredWith({ calls: [READ()], qs: null }))).toMatch(/chưa chạy đủ/);
    expect(reason(qsStoredWith({ qs: null, stopReason: 'max_wall' }))).toMatch(/dữ liệu bước/);
    expect(reason(qsStoredWith({ approaches: [], stopReason: 'max_wall' }))).toMatch(/T-FLOOR-1/);
    expect(reason(qsStoredWith({ approaches: [] }))).toMatch(/cách giải/);
  });
});

describe('decideQs — bài sai hoàn toàn (Review Focus 5)', () => {
  it('mọi bước not_met, dừng vì đã kết luận → flagged, điểm 0, KHÔNG ungradable', () => {
    const d = decideQs(input(qsStoredWith({ approaches: [qsRecord(BF, 'not_met')] })));
    expect(d).toMatchObject({ outcome: 'flagged', ungradable: null, scoreHundredths: 0, maxHundredths: 700, confidence: null });
    expect(d.breakdown?.earnedHundredths).toBe(0);
    expect(codes(d)).toContain('qs_auto_disabled');
  });
});

describe('decideQs — bài không biên dịch (quyết định 2026-12-09: điểm 0, có cờ)', () => {
  /** Mọi bước của Sliding Window được khẳng định BẰNG BẰNG CHỨNG TĨNH: trước đây đường này cộng đủ 700 từ đó. */
  const staticSW = () => ({
    approachKey: SW.key,
    steps: SW.steps.map((s) => qsStep(s.key, 'met', { evidenceKind: 'static', toolCallIds: ['tc-2'] })),
  });

  it('mọi run_tests hỏng biên dịch: điểm 0, flagged, mọi bước not_met dù khẳng định tĩnh, có cờ qs_compile_failed, không cờ phụ, KHÔNG ungradable', () => {
    const broken = runTestsCall('tc-1', null, [], { compileOk: false });
    const d = decideQs(input(qsStoredWith({ calls: [broken, READ()], approaches: [staticSW()] })));
    expect(d).toMatchObject({ outcome: 'flagged', ungradable: null, scoreHundredths: 0, maxHundredths: 700 });
    expect(d.breakdown?.earnedHundredths).toBe(0);
    expect(d.breakdown?.perStep.every((p) => p.verdict === 'not_met' && p.earnedHundredths === 0)).toBe(true);
    // Khẳng định của agent vẫn được giữ để giảng viên đối chiếu, chỉ không được tính điểm.
    expect(d.breakdown?.perStep.every((p) => p.claimedVerdict === 'met')).toBe(true);
    expect(flagOf(d, 'qs_compile_failed')?.detail).toMatch(/không biên dịch/);
    // Không có cách nào khác để so, nên không gắn approach_unverified dù 0 điểm dưới 50% của cách chưa xác minh.
    expect(codes(d)).not.toContain('approach_unverified');
    expect(codes(d)).toContain('qs_auto_disabled');
  });

  it('biên dịch chập chờn (một lần hỏng, một lần biên dịch được và pass): KHÔNG ép 0, không cờ qs_compile_failed', () => {
    const calls = [
      runTestsCall('tc-1', 'co_ban', [], { compileOk: false }),
      runTestsCall('tc-3', 'bien', [{ name: 'c2', group: 'bien', status: 'pass' }]),
      READ(),
    ];
    const d = decideQs(input(qsStoredWith({ calls, approaches: [staticSW()] })));
    expect(d.scoreHundredths).toBe(700);
    expect(flagOf(d, 'qs_compile_failed')).toBeUndefined();
  });

  it('cạn ngân sách (max_rounds) mà mọi run_tests hỏng biên dịch: vẫn 0 điểm, flagged, có cờ qs_compile_failed, KHÔNG ungradable', () => {
    const broken = runTestsCall('tc-1', null, [], { compileOk: false });
    const d = decideQs(input(qsStoredWith({ calls: [broken, READ()], approaches: [staticSW()], stopReason: 'max_rounds' })));
    expect(d).toMatchObject({ outcome: 'flagged', ungradable: null, scoreHundredths: 0 });
    expect(flagOf(d, 'qs_compile_failed')).toBeDefined();
  });

  it('lời gọi run_tests thành công nhưng không có báo cáo cấu trúc không được tính là hỏng biên dịch: không ép 0', () => {
    const calls = [
      runTestsCall('tc-1', 'co_ban', [], { compileOk: false }),
      runTestsCall('tc-4', 'bien', [], { compileOk: false }),
      { ...runTestsCall('tc-3', null, []).call, structuredRef: null },
      READ(),
    ];
    const d = decideQs(input(qsStoredWith({ calls, approaches: [staticSW()] })));
    expect(d.scoreHundredths).toBe(700);
    expect(flagOf(d, 'qs_compile_failed')).toBeUndefined();
  });
});

describe('decideQs — cờ', () => {
  it('cờ của cuộc điều tra → investigation_flag, cùng định dạng rubric chung', () => {
    for (const f of ['evidence_rejected', 'replay_mismatch', 'replay_unverified', 'budget_exhausted', 'injection_suspected'] as const) {
      const d = decideQs(input(qsStoredWith({ flags: [f] })));
      expect(d.outcome).toBe('flagged');
      expect(d.caseFlags.filter((x) => x.code === 'investigation_flag')).toEqual([{ code: 'investigation_flag', detail: f }]);
    }
  });

  it('injection_suspected ghi kèm nguồn đã khớp: injection_suspected:<nguồn>', () => {
    const d = decideQs(input(qsStoredWith({ flags: ['injection_suspected'], injectionSources: ['submission_pattern', 'tool_output'] })));
    expect(d.caseFlags).toContainEqual({ code: 'investigation_flag', detail: 'injection_suspected:submission_pattern,tool_output' });
  });

  it('approach_ambiguous: hai cách đứng đầu sát điểm → cờ kèm số điểm của cả hai', () => {
    // Sliding Window 5,5/7 (hai bước đạt một phần), Two-Pointer 5/5: chênh 0,5 ≤ 10% của M = 0,7.
    const stored = qsStoredWith({
      approaches: [qsRecord(SW, 'met', { sw_bounds: 'partially_met', sw_logic: 'partially_met' }), qsRecord(TP, 'met')],
    });
    const d = decideQs(input(stored));
    expect(d.scoreHundredths).toBe(550);
    const detail = flagOf(d, 'approach_ambiguous')?.detail;
    expect(detail).toMatch(/Sliding Window 5,5\/7/);
    expect(detail).toMatch(/Two-Pointer 5\/5/);
    expect(detail).not.toMatch(/sliding_window|two_pointer/);
  });

  it('hai cách cách xa nhau → không cờ approach_ambiguous', () => {
    const d = decideQs(input(qsStoredWith({ approaches: [qsRecord(SW, 'met'), qsRecord(TP, 'met')] })));
    expect(codes(d)).not.toContain('approach_ambiguous');
  });

  it('approach_unverified: cách tốt nhất đã xác minh đạt dưới 50% của chính nó và còn cách chưa xác minh → cờ kèm số điểm', () => {
    const d = decideQs(input(qsStoredWith({ approaches: [qsRecord(BF, 'not_met', { bf_loops: 'met', bf_product: 'met' })] })));
    expect(d.scoreHundredths).toBe(200);
    const detail = flagOf(d, 'approach_unverified')?.detail;
    expect(detail).toMatch(/Brute Force 2\/5/);
    expect(detail).toEqual(expect.stringContaining('Sliding Window'));
    expect(detail).not.toEqual(expect.stringContaining('brute_force'));
  });

  it('đạt đúng 50%, hay không còn cách chưa xác minh → không cờ approach_unverified', () => {
    const half = qsRecord(BF, 'not_met', { bf_loops: 'met', bf_product: 'met', bf_max: 'partially_met' }); // 250/500
    expect(codes(decideQs(input(qsStoredWith({ approaches: [half] }))))).not.toContain('approach_unverified');
    const low = qsRecord(BF, 'not_met', { bf_loops: 'met' }); // 100/500, nhưng rubric chỉ có hai cách và cả hai đã xác minh
    const both = decideQs(input(qsStoredWith({ approaches: [low, qsRecord(SW, 'not_met')] }), { approaches: [SW, BF] }));
    expect(codes(both)).not.toContain('approach_unverified');
  });

  it('challenge_suspected từ ghi chú cấp bài của qs.challenge', () => {
    const challenge = challengeOf(SW, 'confirmed', {}, [{ lens: 'gian_lan', suspected: true, concluded: true, note: 'nghi hard-code' }]);
    const d = decideQs(input(qsStoredWith({ challenge })));
    expect(d.caseFlags).toContainEqual({ code: 'challenge_suspected', detail: 'gian_lan: nghi hard-code' });
  });

  it('challenge_incomplete từ lăng kính cấp bài không kết luận được (concluded: false)', () => {
    const notes = [{ lens: 'bo_sot', suspected: false, concluded: false, note: 'không kết luận được — hết giờ' }];
    const d = decideQs(input(qsStoredWith({ challenge: challengeOf(SW, 'confirmed', {}, notes) })));
    expect(flagOf(d, 'challenge_incomplete')?.detail).toEqual(expect.stringContaining('bo_sot: không kết luận được — hết giờ'));
  });

  it('challenge_incomplete từ bước unverified: nêu bước, độ tin cậy về 0,5, điểm không đổi', () => {
    const challenge = challengeOf(SW, 'confirmed', { sw_logic: { status: 'unverified', toolCallIds: [], reason: 'hết giờ' } });
    const d = decideQs(input(qsStoredWith({ challenge })));
    expect(d.scoreHundredths).toBe(700);
    expect(d.confidence).toBe(0.5);
    expect(flagOf(d, 'challenge_incomplete')?.detail).toEqual(expect.stringContaining('Logic sliding window kích thước k'));
    expect(d.breakdown?.perStep.find((s) => s.stepKey === 'sw_logic')?.challenge).toBe('unverified');
  });

  it('lăng kính cấp bài không kết luận VÀ bước unverified → MỘT cờ challenge_incomplete nêu cả hai', () => {
    const notes = [{ lens: 'bo_sot', suspected: false, concluded: false, note: 'hết giờ' }];
    const challenge = challengeOf(SW, 'confirmed', { sw_return: { status: 'unverified' } }, notes);
    const d = decideQs(input(qsStoredWith({ challenge })));
    const incomplete = d.caseFlags.filter((f) => f.code === 'challenge_incomplete');
    expect(incomplete).toHaveLength(1);
    expect(incomplete[0].detail).toEqual(expect.stringContaining('bo_sot'));
    expect(incomplete[0].detail).toEqual(expect.stringContaining('Trả về tích lớn nhất'));
  });

  it('không có phản biện (challenge: null) → không challenge_suspected / challenge_incomplete, độ tin cậy không bị hạ', () => {
    const d = decideQs(input(qsStoredWith({ challenge: null })));
    expect(codes(d)).toEqual(['qs_auto_disabled']);
    expect(d.confidence).toBe(0.8);
  });

  it('ruler_unverified khi thước chưa kiểm chứng; teacher, verified, null, vắng thì không', () => {
    expect(decideQs(input(qsStoredWith(), { rulerTrust: 'unverified' })).caseFlags).toContainEqual({
      code: 'ruler_unverified',
      detail: expect.stringContaining('chưa được kiểm chứng'),
    });
    for (const rulerTrust of ['teacher', 'verified', null, undefined] as const) {
      expect(codes(decideQs(input(qsStoredWith(), { rulerTrust })))).not.toContain('ruler_unverified');
    }
  });

  it('không bao giờ sinh criterion_without_rules, criterion_untouched, low_confidence, nothing_passed', () => {
    const staticSteps = SW.steps.map((s) => qsStep(s.key, 'met', { toolCallIds: ['tc-2'], evidenceKind: 'static' }));
    const samples: QsDecisionInput[] = [
      input(),
      // Mọi ca không đạt: rubric chung sẽ gắn nothing_passed.
      input(qsStoredWith({ calls: [qsRunAll('tc-1', 'fail'), READ()], approaches: [qsRecord(SW, 'not_met', { sw_bounds: 'met' })] })),
      // Độ tin cậy rất thấp: rubric chung sẽ gắn low_confidence.
      input(qsStoredWith({ approaches: [{ approachKey: SW.key, steps: staticSteps }], modelCeiling: 0.1 })),
      // Không đọc file bài nộp nào: rubric chung sẽ gắn criterion_untouched.
      input(qsStoredWith({ calls: [qsRunAll('tc-1')] })),
    ];
    for (const s of samples) {
      const d = decideQs(s);
      expect(d.outcome).toBe('flagged');
      for (const never of ['criterion_without_rules', 'criterion_untouched', 'low_confidence', 'nothing_passed'] as const) {
        expect(codes(d)).not.toContain(never);
      }
    }
  });
});

describe('decideQs — điểm', () => {
  it('"Tích lớn nhất", Sliding Window đủ → scoreHundredths 700, maxHundredths 700 (không 2800); problemPointsHundredths === scaleMaxHundredths', () => {
    const d = decideQs(input());
    expect(d).toMatchObject({ scoreHundredths: 700, maxHundredths: 700 });
    expect(d.breakdown).toMatchObject({
      selectedApproachKey: 'sliding_window',
      selectionSource: 'code_highest_earned',
      approachMaxHundredths: 700,
      scaleMaxHundredths: 700,
      earnedHundredths: 700,
      problemPointsHundredths: 700,
      candidates: [{ approachKey: 'sliding_window', earnedHundredths: 700, approachMaxHundredths: 700 }],
    });
    expect(d.breakdown!.problemPointsHundredths).toBe(d.breakdown!.scaleMaxHundredths);
    expect(d.breakdown!.perStep.map((s) => s.stepKey)).toEqual(SW.steps.map((s) => s.key));
    expect(d.breakdown!.perStep[2]).toEqual({
      stepKey: 'sw_logic',
      description: 'Logic sliding window kích thước k (mở rộng + trượt)',
      maxHundredths: 200,
      earnedHundredths: 200,
      verdict: 'met',
      claimedVerdict: 'met',
      mentioned: true,
      evidenceKind: 'executed',
      toolCallIds: ['tc-1'],
    });
  });

  it('Brute Force đủ → 500 trên thang M 700 (M tính trên mọi cách giải)', () => {
    const d = decideQs(input(qsStoredWith({ approaches: [qsRecord(BF, 'met')] })));
    expect(d).toMatchObject({ scoreHundredths: 500, maxHundredths: 700 });
    expect(d.breakdown).toMatchObject({ selectedApproachKey: 'brute_force', approachMaxHundredths: 500, scaleMaxHundredths: 700 });
  });

  it('lăng kính refuted một bước → điểm giảm đúng điểm bước; perStep ghi challenge refuted, verdict not_met, giữ claimedVerdict', () => {
    const challenge = challengeOf(SW, 'confirmed', { sw_logic: { status: 'refuted' } });
    const d = decideQs(input(qsStoredWith({ challenge })));
    expect(d.scoreHundredths).toBe(700 - 200);
    expect(d.breakdown!.perStep.find((s) => s.stepKey === 'sw_logic')).toMatchObject({
      challenge: 'refuted',
      verdict: 'not_met',
      claimedVerdict: 'met',
      earnedHundredths: 0,
    });
    expect(d.breakdown!.perStep.find((s) => s.stepKey === 'sw_bounds')?.challenge).toBe('confirmed');
  });

  it('bước agent không nhắc và bước bị từ chối: not_met, perStep ghi đúng', () => {
    const steps = SW.steps
      .filter((s) => s.key !== 'sw_return')
      .map((s) =>
        s.key === 'sw_divide'
          ? qsStep(s.key, 'not_met', { claimedVerdict: 'met', toolCallIds: [], evidenceKind: 'none', rejected: 'fabricated_tool_call' })
          : qsStep(s.key, 'met'),
      );
    const d = decideQs(input(qsStoredWith({ approaches: [{ approachKey: SW.key, steps }] })));
    expect(d.scoreHundredths).toBe(500);
    const byKey = new Map(d.breakdown!.perStep.map((s) => [s.stepKey, s]));
    expect(byKey.get('sw_return')).toEqual({
      stepKey: 'sw_return',
      description: 'Trả về tích lớn nhất',
      maxHundredths: 100,
      earnedHundredths: 0,
      verdict: 'not_met',
      claimedVerdict: null,
      mentioned: false,
      evidenceKind: 'none',
      toolCallIds: [],
    });
    expect(byKey.get('sw_divide')).toMatchObject({
      rejected: 'fabricated_tool_call',
      verdict: 'not_met',
      claimedVerdict: 'met',
      earnedHundredths: 0,
      mentioned: true,
    });
  });

  it('độ tin cậy theo loại bằng chứng của bước, rồi lấy min với trần của cuộc điều tra', () => {
    expect(decideQs(input()).confidence).toBe(0.8);
    expect(decideQs(input(qsStoredWith({ confidenceCap: 0.5, flags: ['replay_mismatch'] }))).confidence).toBe(0.5);
    const staticSteps = SW.steps.map((s) => qsStep(s.key, 'met', { toolCallIds: ['tc-2'], evidenceKind: 'static' }));
    expect(decideQs(input(qsStoredWith({ approaches: [{ approachKey: SW.key, steps: staticSteps }] }))).confidence).toBe(0.5);
  });

  it('tính lại được: gọi hai lần trên cùng hồ sơ ra cùng kết quả, không sửa đầu vào (hàm thuần)', () => {
    const stored = qsStoredWith({
      approaches: [qsRecord(SW, 'met', { sw_logic: 'partially_met' }), qsRecord(TP, 'met')],
      challenge: challengeOf(SW, 'confirmed', { sw_update: { status: 'refuted' }, sw_return: { status: 'unverified' } }),
      flags: ['evidence_rejected'],
    });
    const i = input(stored, { rulerTrust: 'unverified' });
    const before = JSON.parse(JSON.stringify(i)) as unknown;
    const first = decideQs(i);
    expect(decideQs(i)).toEqual(first);
    expect(JSON.parse(JSON.stringify(i))).toEqual(before);
  });
});
