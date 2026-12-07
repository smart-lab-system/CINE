import type { QsEvidenceKind, QsInvestigation, QsStepChallenge, QsStepRecord, QsStoredChallenge } from '../../qs/investigation-types';
import type { QsApproach, QsStep } from '../../qs/qs.types';
import { scoreQsInvestigation } from '../../qs/score-qs-investigation';
import type { CaseLens } from '../case-lens';
import type { CaseLensNote } from '../challenge';
import { CHALLENGE_PHASE_BUDGET_MS } from '../lens-loop';
import type { InvestigationContext, ToolCall, Verdict } from '../types';
import { UsageByModel, UsageSink } from '../usage-sink';
import type { QsInvestigateOutput } from './investigate-qs';
import { QS_LENS_INCONCLUSIVE } from './lens-protocol';

/**
 * Pha phản biện của rubric theo câu hỏi (spec B §5.7). Hàm thuần như `runChallengePhase`: không DB, không nest; lăng
 * kính thật tiêm qua `QsChallengeDeps`. Không import `investigate.ts`.
 */

/**
 * Đầu vào của lăng kính theo bước. KHÔNG có `note` của agent chấm: phản biện không được thấy lập luận của agent
 * (§6 ràng buộc 1). `step` lấy từ rubric (khoá, nội dung, điểm), không từ lời agent.
 */
export interface QsStepChallengeInput {
  approach: { key: string; name: string };
  step: { key: string; description: string; maxPoints: number };
  claimed: 'met' | 'partially_met';
  /** Loại bằng chứng gốc do CODE suy ra ở sàn bằng chứng — quyết loại lời gọi lăng kính phải tự chạy. */
  evidenceKind: QsEvidenceKind;
  ctx: InvestigationContext;
  /** Các lời gọi THÔ bước đó dẫn. */
  evidence: ToolCall[];
  usage?: UsageSink;
  /**
   * Hạn chót tuyệt đối của lăng kính (cùng đồng hồ với `QsChallengeDeps.now` và `LensDeps.now`), chuyển vào
   * `runLensLoop`: mọi lần hỏi model và lời gọi công cụ dừng ở đó. Vắng mặt = chỉ trần riêng `LENS_BUDGET`.
   */
  deadline?: number;
}

/**
 * Lăng kính theo bước (Tính đúng). `review()` NÉM khi không kết luận được hay không đủ bằng chứng của chính nó; pha
 * phản biện bọc mọi lỗi ném ra thành `unverified`, KHÔNG BAO GIỜ `refuted`.
 */
export interface QsStepChallenger {
  readonly name: string;
  review(i: QsStepChallengeInput): Promise<{ status: 'confirmed' | 'refuted'; toolCallIds: string[]; reason?: string }>;
}

/**
 * Lăng kính cấp bài của rubric theo câu hỏi (Bỏ sót, Gian lận) — chỉ gắn cờ, không đổi điểm. `deadline`: như
 * `QsStepChallengeInput.deadline`.
 */
export interface QsCaseLens {
  readonly name: string;
  review(ctx: InvestigationContext, qs: QsInvestigation, toolCalls: ToolCall[], usage?: UsageSink, deadline?: number): Promise<CaseLensNote>;
}

const EMPTY_VERDICT: Verdict = { errors: [], missingRules: [], injectionAttempt: { detected: false, excerpt: null } };

/**
 * Dùng lại NGUYÊN một lăng kính cấp bài của đường bảng lỗi (Gian lận gần như không phụ thuộc luật, spec 5.7) với verdict
 * rỗng: rubric theo câu hỏi không có lỗi nào. Hồ sơ bước không được chuyển vào. Không bọc lỗi — pha phản biện bọc.
 *
 * Lăng kính bên trong không kết luận được (`concluded: false`) → ghi chú thay bằng `QS_LENS_INCONCLUSIVE` (fix round 2,
 * mục 4): ghi chú của đường bảng lỗi mang nguyên `failure` của `runLensLoop` (bad_output, nhãn bậc), mà `decideQs` in ghi
 * chú cho giảng viên. Chỉ đổi ở đây; văn bản của `CheatingLens` giữ nguyên cho đường bảng lỗi. Chi tiết vẫn ở logger.warn.
 */
export function adaptCaseLens(lens: CaseLens): QsCaseLens {
  return {
    name: lens.name,
    review: async (ctx, _qs, toolCalls, usage, deadline) => {
      const note = await lens.review(ctx, EMPTY_VERDICT, toolCalls, usage, deadline);
      return note.concluded ? note : { ...note, note: QS_LENS_INCONCLUSIVE };
    },
  };
}

/** Số lăng kính (theo bước và cấp bài) chạy cùng lúc tối đa trong MỘT pha phản biện. */
export const QS_CHALLENGE_CONCURRENCY = 4;
/** Không bắt đầu một lăng kính khi pha còn ít hơn chừng này trong `CHALLENGE_PHASE_BUDGET_MS`. */
export const QS_LENS_MIN_START_MS = 60_000;
/**
 * Lăng kính nhận hạn chót SỚM hơn nhát cắt của pha chừng này (fix round 1, R-Y). Lăng kính dừng ở hạn của nó, ghi token
 * vào sink rồi mới trả về; nếu hạn của lăng kính TRÙNG nhát cắt thì hai bên chạy đua đúng một khoảnh khắc và nhát cắt
 * thường thắng (provider trả lời trễ hơn hạn vài trăm ms), làm rơi token của lần hỏi cuối. Nhát cắt ở
 * `CHALLENGE_PHASE_BUDGET_MS` vẫn giữ làm lưới an toàn.
 *
 * Ngoại lệ đã biết: một lần chạy sandbox có thể sống quá hạn của lăng kính nhiều hơn khoảng đệm. `ToolRunner` chỉ chặn
 * `budgetMs` (phần chạy) theo hạn; `SandboxClient` còn chờ thêm thời gian xếp hàng (`queueWaitMs`, mặc định 30 giây cho
 * exec), cộng 1 giây trần ngoài và tới 2 giây cho `job.remove()`. Khi đó nhát cắt thắng, lăng kính bị bỏ và
 * `usageComplete` là false — người gọi lưu `costUsd = null` (phía bảo thủ), không ghi một chi phí thiếu như số thật.
 */
export const QS_LENS_DEADLINE_MARGIN_MS = 10_000;

export interface QsChallengeDeps {
  /** Tính đúng theo bước. null (không có sandbox) → không có pha phản biện, như `runChallengePhase`. */
  challenger: QsStepChallenger | null;
  /** Bỏ sót, Gian lận (qua `adaptCaseLens`). */
  caseLenses: readonly QsCaseLens[];
  /**
   * Đồng hồ của pha (ms epoch). Mặc định `Date.now` — PHẢI cùng đồng hồ với `LensDeps.now` của các lăng kính (mặc định
   * cũng `Date.now`), vì pha chuyển cho chúng một hạn chót TUYỆT ĐỐI. Test truyền cùng một đồng hồ giả cho cả hai.
   */
  now?: () => number;
  /**
   * Hẹn giờ cắt pha ở `CHALLENGE_PHASE_BUDGET_MS`; phải xong (resolve) khi `signal` bị huỷ. Mặc định `setTimeout` có
   * huỷ, để pha xong sớm không để lại hẹn giờ treo tiến trình. Test truyền bản giả cùng đồng hồ với `now`.
   */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}

interface PlannedStep {
  approach: QsApproach;
  step: QsStep;
  record: QsStepRecord;
}

const isLive = (s: QsStepRecord): boolean => s.rejected === undefined && (s.verdict === 'met' || s.verdict === 'partially_met');

function planDetailed(qs: QsInvestigation, rubric: QsApproach[]): PlannedStep[] {
  const recordByKey = new Map<string, QsInvestigation['approaches'][number]>();
  for (const record of qs.approaches) if (!recordByKey.has(record.approachKey)) recordByKey.set(record.approachKey, record);
  // Cách đang dẫn điểm: do `scoreQsInvestigation` chọn (hoà theo thứ tự rubric), không phải số nào của model.
  const leader = scoreQsInvestigation({ approaches: rubric, records: qs.approaches, challenge: null })?.scored.selectedApproachKey;
  const verified = rubric.filter((a) => recordByKey.has(a.key));
  const ordered = [...verified.filter((a) => a.key === leader), ...verified.filter((a) => a.key !== leader)];

  const plan: PlannedStep[] = [];
  for (const approach of ordered) {
    const byStep = new Map<string, QsStepRecord>();
    for (const s of recordByKey.get(approach.key)!.steps) if (!byStep.has(s.stepKey)) byStep.set(s.stepKey, s);
    approach.steps
      .map((step, index) => ({ step, index, record: byStep.get(step.key) }))
      .filter((x): x is { step: QsStep; index: number; record: QsStepRecord } => x.record !== undefined && isLive(x.record))
      .sort((a, b) => b.step.maxPoints - a.step.maxPoints || a.index - b.index)
      .forEach((x) => plan.push({ approach, step: x.step, record: x.record }));
  }
  return plan;
}

/**
 * Thứ tự ưu tiên của pha phản biện (spec 5.7: hết giờ thì ưu tiên bước điểm cao). Chỉ bước `met`/`partially_met` còn
 * hiệu lực (không bị từ chối ở sàn bằng chứng) của cách giải có trong rubric. Cách giải đang dẫn điểm trước, trong đó
 * bước điểm cao trước (hoà theo thứ tự rubric), rồi cách còn lại. Xác định: chỉ phụ thuộc rubric và verdict, không phụ
 * thuộc thứ tự agent nêu.
 */
export function planStepChallenges(qs: QsInvestigation, rubric: QsApproach[]): { approachKey: string; stepKey: string }[] {
  return planDetailed(qs, rubric).map((p) => ({ approachKey: p.approach.key, stepKey: p.step.key }));
}

const REASON_MAX = 300;
const clampReason = (message: string): string => (message.length > REASON_MAX ? `${message.slice(0, REASON_MAX - 1)}…` : message);

// Chữ giảng viên đọc (qua cờ `challenge_incomplete`): không khoá bước, không tên trạng thái.
const PHASE_SECONDS = CHALLENGE_PHASE_BUDGET_MS / 1000;
const MIN_START_SECONDS = QS_LENS_MIN_START_MS / 1000;
const STEP_NOT_STARTED = `hết giờ pha phản biện trước khi kịp bắt đầu: còn dưới ${MIN_START_SECONDS} trong ${PHASE_SECONDS} giây`;
const STEP_CUT = `hết giờ pha phản biện khi đang xác minh: đã dùng hết ${PHASE_SECONDS} giây`;
const CASE_NOT_STARTED = `hết giờ pha phản biện trước khi lăng kính này kịp chạy: còn dưới ${MIN_START_SECONDS} trong ${PHASE_SECONDS} giây`;
const CASE_CUT = `hết giờ pha phản biện khi lăng kính này đang chạy: đã dùng hết ${PHASE_SECONDS} giây`;
/** Cùng câu với `runCaseLens` của đường bảng lỗi. */
const CASE_BROKEN = 'không đọc được ý kiến của lăng kính này';

function cancellableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise<void>((resolve) => {
    const handle = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => { clearTimeout(handle); resolve(); }, { once: true });
  });
}

type Job = { kind: 'case'; index: number; lens: QsCaseLens } | { kind: 'step'; index: number; planned: PlannedStep };

export interface QsChallengePhaseResult {
  challenge: QsStoredChallenge | null;
  /** Token của mọi lần hỏi model mà các lăng kính đã ghi vào sink TRƯỚC lúc pha trả về. */
  usageByModel: UsageByModel;
  /**
   * true chỉ khi MỌI lăng kính đã bắt đầu đều trả về trước nhát cắt `CHALLENGE_PHASE_BUDGET_MS` — khi đó
   * `usageByModel` là đủ. false: có lăng kính bị bỏ giữa chừng, token nó tiêu sau lúc cắt không được đếm, nên
   * `usageByModel` chỉ là cận dưới. Khi false, người gọi PHẢI lưu `costUsd = null` — cùng luật với `resumed` ở
   * `investigator-run.service.ts` (`costUsd: resumed ? null : costOf(...)`): không ghi một con số chi phí biết là thiếu.
   */
  usageComplete: boolean;
}

/**
 * Pha phản biện của MỘT lượt chấm rubric theo câu hỏi. `challenge: null` khi không có hồ sơ QS (điều tra ungradable)
 * hay không có lăng kính theo bước.
 *
 * Lên lịch bằng MỘT hàng đợi, tối đa `QS_CHALLENGE_CONCURRENCY` lăng kính chạy cùng lúc (không `Promise.all` trên mọi
 * bước): lăng kính cấp bài đứng đầu hàng (chỉ vài cái, luôn kịp chạy), rồi các bước theo `planStepChallenges`. Đồng hồ
 * là `deps.now`. Một lăng kính chỉ BẮT ĐẦU khi pha còn ít nhất `QS_LENS_MIN_START_MS`.
 *
 * Hai tầng giờ (fix round 1, R-Y). Tầng 1, tại nguồn: mọi lăng kính nhận hạn chót tuyệt đối
 * `bắt đầu pha + CHALLENGE_PHASE_BUDGET_MS − QS_LENS_DEADLINE_MARGIN_MS`; `runLensLoop` dừng mọi lần hỏi model và mọi
 * lời gọi công cụ ở đó, ghi token rồi trả về, nên một lăng kính chậm VÌ MODEL thường kết thúc trước nhát cắt và token
 * của nó nằm trong `usageByModel`. Không phải luôn luôn: một lần chạy sandbox phải chờ hàng đợi có thể sống quá hạn của
 * lăng kính lâu hơn khoảng đệm (xem `QS_LENS_DEADLINE_MARGIN_MS`). Tầng 2, lưới an toàn: pha bị cắt CỨNG ở
 * `CHALLENGE_PHASE_BUDGET_MS` (trần job `gradeJobTimeoutMs` cộng đúng số này) cho lăng kính không tôn trọng hạn hay còn
 * kẹt ở sandbox; lăng kính còn chạy lúc cắt bị bỏ, kết luận muộn không được đọc, token nó tiêu sau lúc cắt không vào
 * `usageByModel`, và `usageComplete` là false.
 *
 * Bước không kịp → `unverified` kèm lý do hết giờ (cờ `challenge_incomplete` ở `decideQs`); lăng kính cấp bài không kịp
 * → `concluded: false`. Lỗi của lăng kính theo bước → `unverified`, không bao giờ `refuted`; lỗi của lăng kính cấp bài →
 * `suspected: false, concluded: false`.
 *
 * Một `UsageSink` cho mỗi lời gọi (các lăng kính là singleton dùng chung giữa các job).
 */
export async function runQsChallengePhase(
  out: QsInvestigateOutput,
  ctx: InvestigationContext,
  deps: QsChallengeDeps,
): Promise<QsChallengePhaseResult> {
  const sink = new UsageSink();
  const qs = out.qs;
  const challenger = deps.challenger;
  if (!qs || !challenger) return { challenge: null, usageByModel: sink.snapshot(), usageComplete: true };
  if (!ctx.qs) throw new Error('runQsChallengePhase: ngữ cảnh không có rubric theo câu hỏi (ctx.qs vắng mặt)');

  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? cancellableSleep;
  const deadline = now() + CHALLENGE_PHASE_BUDGET_MS;
  const lensDeadline = deadline - QS_LENS_DEADLINE_MARGIN_MS;
  const toolCalls = out.result.investigation.toolCalls;
  const byId = new Map(toolCalls.map((t) => [t.id, t]));
  const plan = planDetailed(qs, ctx.qs.approaches);

  const perStep: (QsStepChallenge | undefined)[] = plan.map(() => undefined);
  const caseNotes: (CaseLensNote | undefined)[] = deps.caseLenses.map(() => undefined);
  const jobs: Job[] = [
    ...deps.caseLenses.map((lens, index): Job => ({ kind: 'case', index, lens })),
    ...plan.map((planned, index): Job => ({ kind: 'step', index, planned })),
  ];

  const stepTimeout = (p: PlannedStep, reason: string): QsStepChallenge =>
    ({ approachKey: p.approach.key, stepKey: p.step.key, status: 'unverified', toolCallIds: [], reason });
  const caseTimeout = (lens: QsCaseLens, note: string): CaseLensNote => ({ lens: lens.name, suspected: false, concluded: false, note });

  const reviewStep = async ({ approach, step, record }: PlannedStep): Promise<QsStepChallenge> => {
    const input: QsStepChallengeInput = {
      approach: { key: approach.key, name: approach.name },
      step: { key: step.key, description: step.description, maxPoints: step.maxPoints },
      claimed: record.verdict === 'partially_met' ? 'partially_met' : 'met',
      evidenceKind: record.evidenceKind,
      ctx,
      evidence: record.toolCallIds.map((id) => byId.get(id)).filter((t): t is ToolCall => t !== undefined),
      usage: sink,
      deadline: lensDeadline,
    };
    try {
      const r = await challenger.review(input);
      return { approachKey: approach.key, stepKey: step.key, status: r.status, toolCallIds: r.toolCallIds, ...(r.reason === undefined ? {} : { reason: r.reason }) };
    } catch (error) {
      // Không đọc được → `unverified`, KHÔNG BAO GIỜ `refuted`: bác một bước vì lăng kính hỏng là trừ điểm oan.
      return stepTimeout({ approach, step, record }, clampReason(error instanceof Error ? error.message : String(error)));
    }
  };
  const reviewCase = async (lens: QsCaseLens): Promise<CaseLensNote> => {
    try {
      return await lens.review(ctx, qs, toolCalls, sink, lensDeadline);
    } catch {
      return caseTimeout(lens, CASE_BROKEN);
    }
  };

  const running = new Set<Job>();
  let closed = false;
  let cursor = 0;

  const markNotStarted = (job: Job) => {
    if (job.kind === 'case') caseNotes[job.index] = caseTimeout(job.lens, CASE_NOT_STARTED);
    else perStep[job.index] = stepTimeout(job.planned, STEP_NOT_STARTED);
  };
  const worker = async () => {
    while (!closed && cursor < jobs.length) {
      const job = jobs[cursor++];
      if (deadline - now() < QS_LENS_MIN_START_MS) {
        markNotStarted(job);
        continue;
      }
      running.add(job);
      if (job.kind === 'case') {
        const note = await reviewCase(job.lens);
        if (!closed) caseNotes[job.index] = note;
      } else {
        const result = await reviewStep(job.planned);
        if (!closed) perStep[job.index] = result;
      }
      running.delete(job);
    }
  };

  const abort = new AbortController();
  const workers = Promise.all(Array.from({ length: Math.min(QS_CHALLENGE_CONCURRENCY, jobs.length) }, () => worker()));
  await Promise.race([workers, sleep(Math.max(0, deadline - now()), abort.signal)]);
  closed = true;
  abort.abort();
  // Đọc CÙNG lúc với snapshot: lăng kính còn trong `running` chưa trả về, token nó còn tiêu sẽ không vào snapshot.
  const usageComplete = running.size === 0;
  const usageByModel = sink.snapshot();

  // Hết giờ trước khi mọi việc xong: việc đang chạy bị cắt, việc chưa tới lượt không bắt đầu.
  for (const job of jobs) {
    if (job.kind === 'case' && caseNotes[job.index] === undefined) {
      caseNotes[job.index] = caseTimeout(job.lens, running.has(job) ? CASE_CUT : CASE_NOT_STARTED);
    } else if (job.kind === 'step' && perStep[job.index] === undefined) {
      perStep[job.index] = stepTimeout(job.planned, running.has(job) ? STEP_CUT : STEP_NOT_STARTED);
    }
  }
  return {
    challenge: { perStep: perStep as QsStepChallenge[], caseNotes: caseNotes as CaseLensNote[] },
    usageByModel,
    usageComplete,
  };
}
