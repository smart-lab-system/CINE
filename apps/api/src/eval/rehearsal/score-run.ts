import { parseHundredths } from '../../grading/scoring/hundredths';

export interface RehearsalRule {
  ruleKey: string;
  name: string;
  description: string;
  criterionKey: string;
  predicate: { kind: 'test_group_failed'; group: string } | null;
  price: string;
}

export interface Expectation {
  /** Lỗi PHẢI tìm ra (và được tính điểm). */
  errors: string[];
  /** Lỗi mơ hồ: tìm hay không đều chấp nhận; tìm thấy thì điểm kỳ vọng trừ luôn. */
  optionalErrors?: string[];
  decision: 'auto' | 'review';
  /** Lăng kính cấp bài PHẢI nghi (vd gian_lan với bài hard-code). */
  suspectedLenses: string[];
  optionalSuspected?: string[];
}

export interface ScenarioSubmission {
  mssv: string;
  name: string;
  label: string;
  code: string;
  expect: Expectation;
  /** Câu mà bài này là lời giải (phiên nhiều câu). Vắng = câu 1 — phiên một câu cũ không khai gì. */
  ordinal?: number;
  /** Câu mà sinh viên KHÔNG nộp file. Không có kết quả chấm là đúng: hệ thống không tự cho 0. */
  missing?: boolean;
}

export interface ScenarioProblem {
  ordinal: number;
  title: string;
  statement: string;
  /** Lời giải đúng, đưa vào đáp án Soạn đề (không dùng để chấm). */
  modelAnswer: string;
  tests: { caseKey: string; group: string; input: string; expectedOutput: string }[];
}

export interface RehearsalScenario {
  id: string;
  rubric: { name: string; criteria: { key: string; description: string; maxPoints: number }[] };
  rules: RehearsalRule[];
  question: string;
  tests: { caseKey: string; group: string; input: string; expectedOutput: string }[];
  /** Phiên nhiều câu: mỗi câu có đề và gói test riêng. Vắng = phiên một câu (dùng `question`/`tests`). */
  problems?: ScenarioProblem[];
  submissions: ScenarioSubmission[];
}

/** Khoá của MỘT bài nộp: một sinh viên và một câu. Phiên một câu là câu 1. */
export function unitKey(mssv: string, ordinal: number): string {
  return `${mssv}#${ordinal}`;
}

/** Những gì API trả về cho MỘT bài sau lượt chấm — đủ để chấm lại theo kỳ vọng. */
export interface ActualSubmission {
  mssv: string;
  /** Câu của bài (1 cho phiên một câu). Lượt cũ không có trường này. */
  ordinal?: number;
  status: string;
  score: number | null;
  confidence: number | null;
  /** `grading_result.modelUsed` — model đã chấm bài này (bậc model có thể xoay giữa chừng). */
  model: string | null;
  errors: { ruleKey: string; source: string; counted: string }[];
  verdicts: { lens: string; ruleKey: string; status: string; reason: string | null }[];
  /** `concluded` có từ bản 2026-10-19 trở đi; lượt cũ không có trường này. */
  caseNotes: { lens: string; suspected: boolean; concluded?: boolean; note: string }[];
  caseFlags: string[];
  /** Nội dung đầy đủ của từng cờ (mã + lý do). Chỉ để so vết; không tham gia chấm điểm. */
  caseFlagDetails?: { code: string; detail: string | null }[];
  /** Giây kể từ lúc bấm bắt đầu chấm tới khi bài rời ai_grading; null = chưa xong. */
  finishedAtSec: number | null;
}

export type Decision = 'auto' | 'review' | 'ungradable' | 'pending';

export interface SubmissionCheck {
  mssv: string;
  /** Câu của bài. Lượt cũ (phiên một câu) không có trường này. */
  ordinal?: number;
  label: string;
  expectedScore: number;
  actualScore: number | null;
  scoreOk: boolean;
  /** Bài bị chọn kiểm mẫu: API giấu điểm nên điểm không đo được qua lượt này — không tính là điểm sai. */
  auditHidden: boolean;
  missedErrors: string[];
  extraErrors: string[];
  refuted: string[];
  expectedDecision: 'auto' | 'review';
  actualDecision: Decision;
  decisionOk: boolean;
  /** Tự duyệt mà điểm sai, hay lẽ ra phải chuyển giảng viên — điểm sai đi thẳng ra, không ai kiểm. */
  wrongAuto: boolean;
  falseFlags: string[];
  missedFlags: string[];
  lensFailures: string[];
  finishedAtSec: number | null;
}

export interface RunSummary {
  submissions: number;
  scoreOk: number;
  /** Số bài có điểm bị giấu do kiểm mẫu. Lượt cũ không có trường này. */
  auditHidden?: number;
  decisionOk: number;
  autoApproved: number;
  expectedAuto: number;
  wrongAuto: number;
  errorsExpected: number;
  errorsCaught: number;
  extraErrors: number;
  falseFlags: number;
  missedFlags: number;
  lensFailures: number;
  maxSubmissionSec: number | null;
  models: string[];
  /** Phiên nhiều câu: số bài kỳ vọng thiếu file, và bao nhiêu bài trong số đó đúng là không có kết quả. */
  missingTotal?: number;
  missingOk?: number;
  /** Bài kỳ vọng có nộp mà không có kết quả chấm — luôn là lỗi. */
  unitsWithoutResult?: number;
  /**
   * Recall theo từng luật, trên bài HIỂN THỊ (bài kiểm mẫu ẩn không đo được lỗi). Lượt cũ không có trường này.
   * Đây là chỉ số để so các lượt: errorsCaught gộp mọi luật nên che mất luật đang yếu.
   */
  recallByRule?: Record<string, { caught: number; expected: number }>;
  /** Số bài hiển thị được dùng cho recallByRule (= submissions − auditHidden). */
  visibleSubmissions?: number;
}

export interface RunRecord {
  id: string;
  startedAt: string;
  scenario: string;
  /** Commit mà bản deploy đang chạy (người chạy khai), không phải commit của harness. */
  deploy: string;
  note: string;
  /** Từ lúc bấm bắt đầu chấm tới khi bài cuối cùng xong. */
  wallSec: number | null;
  /** Ghi bù từ log console của một lượt chạy trước khi có harness. */
  backfilled: boolean;
  sessionId?: string;
  checks: SubmissionCheck[];
  summary: RunSummary;
}

const DECISION: Record<string, Decision> = {
  auto_approved: 'auto',
  flagged_for_review: 'review',
  ungradable: 'ungradable',
  // Kiểm mẫu (audit): quyết định ĐÃ là tự duyệt; chỉ sau đó bài được chọn cho giảng viên chấm mù, và API giấu điểm.
  audit_pending: 'auto',
  ai_grading: 'pending',
};

const NOT_CONCLUDED = /^không (kết luận|đọc) được/;

function expectedScoreHundredths(scenario: RehearsalScenario, deducted: Set<string>): number {
  const perCriterion = new Map<string, number>();
  for (const rule of scenario.rules) {
    if (!deducted.has(rule.ruleKey)) continue;
    perCriterion.set(rule.criterionKey, (perCriterion.get(rule.criterionKey) ?? 0) + parseHundredths(rule.price));
  }
  let total = 0;
  for (const c of scenario.rubric.criteria) {
    const max = Math.round(c.maxPoints * 100);
    total += max - Math.min(max, perCriterion.get(c.key) ?? 0);
  }
  return total;
}

function checkOne(scenario: RehearsalScenario, sub: ScenarioSubmission, act: ActualSubmission | undefined): SubmissionCheck {
  const required = new Set(sub.expect.errors);
  const optional = new Set(sub.expect.optionalErrors ?? []);
  const errors = act?.errors ?? [];
  const found = new Set(errors.filter((e) => e.counted !== 'refuted' && e.counted !== 'excluded').map((e) => e.ruleKey));
  const deducted = new Set([...required, ...[...optional].filter((k) => found.has(k))]);
  const expectedScore = expectedScoreHundredths(scenario, deducted) / 100;
  const actualDecision: Decision = act ? (DECISION[act.status] ?? 'pending') : 'pending';
  const suspected = (act?.caseNotes ?? []).filter((n) => n.suspected).map((n) => n.lens);
  const missedErrors = [...required].filter((k) => !found.has(k));
  // Agent sót một lỗi luật BẰNG LỜI → bắt nó chính là việc của Bỏ sót, nên nó PHẢI nghi.
  // Lỗi luật máy kiểm thì không: hệ thống tự áp từ run_tests.
  const modelRules = new Set(scenario.rules.filter((r) => r.predicate === null).map((r) => r.ruleKey));
  const expectedFlags = new Set(sub.expect.suspectedLenses);
  if (missedErrors.some((k) => modelRules.has(k))) expectedFlags.add('bo_sot');
  const allowedFlags = new Set([...expectedFlags, ...(sub.expect.optionalSuspected ?? [])]);
  const scoreOk = act?.score != null && Math.round(act.score * 100) === Math.round(expectedScore * 100);
  const auditHidden = act?.status === 'audit_pending';
  return {
    mssv: sub.mssv,
    ordinal: sub.ordinal ?? 1,
    label: sub.label,
    expectedScore,
    actualScore: act?.score ?? null,
    scoreOk,
    auditHidden,
    missedErrors,
    extraErrors: [...found].filter((k) => !required.has(k) && !optional.has(k)),
    refuted: errors.filter((e) => e.counted === 'refuted').map((e) => e.ruleKey),
    expectedDecision: sub.expect.decision,
    actualDecision,
    decisionOk: actualDecision === sub.expect.decision,
    wrongAuto: actualDecision === 'auto' && (sub.expect.decision === 'review' || (!auditHidden && !scoreOk)),
    falseFlags: suspected.filter((l) => !allowedFlags.has(l)),
    missedFlags: [...expectedFlags].filter((l) => !suspected.includes(l)),
    lensFailures: [
      ...(act?.caseNotes ?? []).filter((n) => NOT_CONCLUDED.test(n.note)).map((n) => n.lens),
      ...(act?.verdicts ?? []).filter((v) => v.status === 'unverified').map((v) => `${v.lens}:${v.ruleKey}`),
    ],
    finishedAtSec: act?.finishedAtSec ?? null,
  };
}

/** Bản ghi được commit vào git: chỉ phiên diễn tập (tên "TEST …") mới được ghi, không bao giờ phiên thật. */
export function isRehearsalSession(name: string): boolean {
  return name.startsWith('TEST ');
}

/** Chỉ giữ bài của sinh viên CÓ trong kịch bản — không ghi bài của ai khác lỡ nằm trong phiên. */
export function scenarioRows<T extends { studentMssv: string }>(scenario: RehearsalScenario, rows: T[]): T[] {
  const mssv = new Set(scenario.submissions.map((s) => s.mssv));
  return rows.filter((r) => mssv.has(r.studentMssv));
}

/** Chấm một lượt diễn tập theo kỳ vọng của kịch bản — thuần, không gọi mạng. */
export function evaluateRun(scenario: RehearsalScenario, actuals: ActualSubmission[]): { checks: SubmissionCheck[]; summary: RunSummary } {
  const byUnit = new Map(actuals.map((a) => [unitKey(a.mssv, a.ordinal ?? 1), a]));
  const expectedOf = new Map(scenario.submissions.map((s) => [unitKey(s.mssv, s.ordinal ?? 1), s]));
  const hasResult = (s: ScenarioSubmission) => byUnit.has(unitKey(s.mssv, s.ordinal ?? 1));
  const submitted = scenario.submissions.filter((s) => !s.missing);
  const missing = scenario.submissions.filter((s) => s.missing);
  const checks = submitted
    .filter(hasResult)
    .map((s) => checkOne(scenario, s, byUnit.get(unitKey(s.mssv, s.ordinal ?? 1))));
  const count = (f: (c: SubmissionCheck) => boolean) => checks.filter(f).length;
  const sum = (f: (c: SubmissionCheck) => number) => checks.reduce((acc, c) => acc + f(c), 0);
  const expectedErrors = (c: SubmissionCheck) => expectedOf.get(unitKey(c.mssv, c.ordinal ?? 1))!.expect.errors.length;
  const times = checks.map((c) => c.finishedAtSec).filter((t): t is number => t !== null);
  // Recall theo luật: chỉ bài hiển thị, vì bài ẩn thì không biết lỗi có bị sót hay không.
  const visible = checks.filter((c) => !c.auditHidden);
  const recallByRule: Record<string, { caught: number; expected: number }> = {};
  for (const c of visible) {
    for (const key of scenario.submissions.find((s) => s.mssv === c.mssv)!.expect.errors) {
      const r = (recallByRule[key] ??= { caught: 0, expected: 0 });
      r.expected += 1;
      if (!c.missedErrors.includes(key)) r.caught += 1;
    }
  }
  return {
    checks,
    summary: {
      recallByRule,
      visibleSubmissions: visible.length,
      submissions: checks.length,
      missingTotal: missing.length,
      missingOk: missing.filter((s) => !hasResult(s)).length,
      unitsWithoutResult: submitted.filter((s) => !hasResult(s)).length,
      scoreOk: count((c) => c.scoreOk),
      auditHidden: count((c) => c.auditHidden),
      decisionOk: count((c) => c.decisionOk),
      autoApproved: count((c) => c.actualDecision === 'auto'),
      expectedAuto: count((c) => c.expectedDecision === 'auto'),
      wrongAuto: count((c) => c.wrongAuto),
      errorsExpected: sum(expectedErrors),
      errorsCaught: sum((c) => expectedErrors(c) - c.missedErrors.length),
      extraErrors: sum((c) => c.extraErrors.length),
      falseFlags: sum((c) => c.falseFlags.length),
      missedFlags: sum((c) => c.missedFlags.length),
      lensFailures: sum((c) => c.lensFailures.length),
      maxSubmissionSec: times.length > 0 ? Math.max(...times) : null,
      models: [...new Set(checks.map((c) => byUnit.get(unitKey(c.mssv, c.ordinal ?? 1))?.model).filter((m): m is string => !!m))].sort(),
    },
  };
}

// ---------------------------------------------------------------------------
// Rubric theo câu hỏi (QS): đo cách giải, điểm, bằng chứng, thời gian. Thuần, không gọi mạng.
// ---------------------------------------------------------------------------

/**
 * Kỳ vọng của MỘT bài QS. Điểm tính bằng hundredths (phần trăm điểm), cùng đơn vị với `scoreHundredths`
 * của rubric theo câu hỏi. Kỳ vọng phải suy ra từ rubric và đáp án đúng, KHÔNG từ kết quả chạy model.
 */
export interface QsRehearsalExpectation {
  /** Cách giải kỳ vọng. null = bài sai hoàn toàn: không khớp cách giải nào và không vào tỉ lệ khớp. */
  approachKey: string | null;
  /** Điểm kỳ vọng (hundredths). null = không kỳ vọng điểm (không đo lệch điểm). */
  scoreHundredths: number | null;
  /** Vùng chấp nhận quanh điểm kỳ vọng (hundredths) khi bài mơ hồ: |thực − kỳ vọng| ≤ vùng là đạt. */
  scoreTolerance?: number;
}

export interface QsRehearsalScenario extends Omit<RehearsalScenario, 'rubric' | 'rules' | 'submissions'> {
  qsRubric: { name: string; approaches: { key: string; name: string; steps: { description: string; maxPoints: number }[] }[] };
  submissions: QsRehearsalSubmission[];
}

export type QsRehearsalSubmission = Omit<ScenarioSubmission, 'expect'> & { expectQs: QsRehearsalExpectation };

/** Những gì API trả về cho MỘT bài QS sau lượt chấm — đủ để chấm lại theo kỳ vọng. */
export interface ActualQsSubmission {
  mssv: string;
  /** Câu của bài (1 cho phiên một câu). */
  ordinal?: number;
  status: string;
  /** Điểm đã chấm, theo điểm (không phải hundredths). null = không có điểm. */
  score: number | null;
  /** `breakdown.qs.selectedApproachKey`: cách giải code đã chọn. */
  selectedApproachKey: string | null;
  /**
   * Đếm theo bước, đơn vị hundredths: `executedCredit` = điểm bước đạt dựa trên lời gọi đã chạy;
   * `staticCredit` = điểm bước đạt chỉ dựa trên đọc mã. `rejectedSteps` và `mentionedSteps` là số bước.
   */
  evidence: { executedCredit: number; staticCredit: number; rejectedSteps: number; mentionedSteps: number };
  flags: string[];
  /** Giây kể từ lúc bấm chấm tới khi bài xong; null = chưa xong. */
  finishedAtSec: number | null;
  tokens: number | null;
  costUsd: number | null;
  /** Vắng = lượt không ghi trường này (thu thập chưa có). */
  stopReason?: string | null;
  forcedFinal?: boolean | null;
  model?: string | null;
}

export interface QsSubmissionCheck {
  mssv: string;
  ordinal: number;
  label: string;
  /** `pending`: bài chưa xong (ai_grading hoặc chưa có kết quả). Chỉ `done` mới vào các tỉ lệ. */
  state: 'done' | 'pending';
  /** Trạng thái API; `no_result` khi bài chưa có kết quả nào. */
  status: string;
  expectedApproachKey: string | null;
  selectedApproachKey: string | null;
  /** null khi bài không kỳ vọng cách giải (null) hoặc bài chưa xong. */
  approachOk: boolean | null;
  expectedScoreHundredths: number | null;
  actualScoreHundredths: number | null;
  /** |thực − kỳ vọng| theo hundredths; null khi không đo được. */
  scoreDeltaHundredths: number | null;
  /** null khi không đo được (chưa xong, không có điểm, hoặc không kỳ vọng điểm). */
  scoreOk: boolean | null;
  rejectedSteps: number;
  mentionedSteps: number;
  flags: string[];
  forcedFinal: boolean | null;
  stopReason: string | null;
  finishedAtSec: number | null;
}

export interface QsRunSummary {
  submissions: number;
  pending: number;
  /** Bài đã xong nhưng không có điểm (ungradable): không đo lệch điểm, đếm riêng. */
  unscored: number;
  /** Chỉ bài đã xong và có kỳ vọng cách giải (null không vào mẫu số). */
  approachMatch: { matched: number; total: number };
  scoreOk: number;
  /** Lệch tuyệt đối theo ĐIỂM (không phải hundredths), làm tròn 2 chữ số. null khi không có bài đo được. */
  scoreDelta: { mean: number | null; max: number | null };
  /** Tổng bước bị từ chối / tổng bước được nêu, trên bài đã xong. */
  rejectedEvidenceRate: number | null;
  /** Điểm đạt từ bằng chứng tĩnh / tổng điểm đạt, trên bài đã xong. */
  staticOnlyCreditShare: number | null;
  costUsd: number | null;
  wallSec: { p50: number | null; p95: number | null; max: number | null };
  /** Số bài bị ép trả lời cuối (forcedFinal). */
  forcedFinal: number;
  stopReasons: Record<string, number>;
  /** Số bài mang mỗi cờ (mỗi cờ đếm một lần trên mỗi bài). */
  flagCounts: Record<string, number>;
  models: string[];
}

export interface QsRunRecord {
  id: string;
  startedAt: string;
  scenario: string;
  deploy: string;
  note: string;
  wallSec: number | null;
  backfilled: boolean;
  sessionId?: string;
  /** Phân biệt với lượt rubric chung (không có trường này). */
  kind: 'qs';
  checks: QsSubmissionCheck[];
  summary: QsRunSummary;
}

export const isQsRecord = (r: RunRecord | QsRunRecord): r is QsRunRecord => (r as QsRunRecord).kind === 'qs';

/** Hạng gần nhất (nearest-rank), cùng quy ước với `percentile` của attempt-stats. */
function nearestRank(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}

const round2 = (x: number) => Math.round(x * 100) / 100;

function checkQs(sub: QsRehearsalSubmission, actual: ActualQsSubmission | undefined): QsSubmissionCheck {
  const done = actual !== undefined && actual.status !== 'ai_grading';
  const got = done ? actual : undefined;
  const expected = sub.expectQs.scoreHundredths;
  const actualScore = got?.score != null ? Math.round(got.score * 100) : null;
  const delta = actualScore !== null && expected !== null ? Math.abs(actualScore - expected) : null;
  return {
    mssv: sub.mssv,
    ordinal: sub.ordinal ?? 1,
    label: sub.label,
    state: done ? 'done' : 'pending',
    status: actual?.status ?? 'no_result',
    expectedApproachKey: sub.expectQs.approachKey,
    selectedApproachKey: got?.selectedApproachKey ?? null,
    approachOk: got && sub.expectQs.approachKey !== null ? got.selectedApproachKey === sub.expectQs.approachKey : null,
    expectedScoreHundredths: expected,
    actualScoreHundredths: actualScore,
    scoreDeltaHundredths: delta,
    scoreOk: delta === null ? null : delta <= (sub.expectQs.scoreTolerance ?? 0),
    rejectedSteps: got?.evidence.rejectedSteps ?? 0,
    mentionedSteps: got?.evidence.mentionedSteps ?? 0,
    flags: got?.flags ?? [],
    forcedFinal: got?.forcedFinal ?? null,
    stopReason: got?.stopReason ?? null,
    finishedAtSec: got?.finishedAtSec ?? null,
  };
}

/** Chấm một lượt QS theo kỳ vọng của kịch bản — thuần, không gọi mạng. */
export function evaluateQsRun(scenario: QsRehearsalScenario, actuals: ActualQsSubmission[]): { checks: QsSubmissionCheck[]; summary: QsRunSummary } {
  const byUnit = new Map(actuals.map((a) => [unitKey(a.mssv, a.ordinal ?? 1), a]));
  const rows = scenario.submissions
    .filter((s) => !s.missing)
    .map((s) => {
      const actual = byUnit.get(unitKey(s.mssv, s.ordinal ?? 1));
      const check = checkQs(s, actual);
      return { check, actual: check.state === 'done' ? actual : undefined };
    });
  const checks = rows.map((r) => r.check);
  const done = rows.flatMap((r) => (r.actual ? [{ check: r.check, actual: r.actual }] : []));
  const sum = (f: (r: (typeof done)[number]) => number) => done.reduce((acc, r) => acc + f(r), 0);
  const deltas = checks.flatMap((c) => (c.scoreDeltaHundredths !== null ? [c.scoreDeltaHundredths] : []));
  const times = done.flatMap((r) => (r.check.finishedAtSec !== null ? [r.check.finishedAtSec] : []));
  const stopReasons: Record<string, number> = {};
  const flagCounts: Record<string, number> = {};
  for (const r of done) {
    if (r.actual.stopReason) stopReasons[r.actual.stopReason] = (stopReasons[r.actual.stopReason] ?? 0) + 1;
    for (const f of new Set(r.actual.flags)) flagCounts[f] = (flagCounts[f] ?? 0) + 1;
  }
  const costs = done.flatMap((r) => (r.actual.costUsd != null ? [r.actual.costUsd] : []));
  const staticCredit = sum((r) => r.actual.evidence.staticCredit);
  const creditTotal = staticCredit + sum((r) => r.actual.evidence.executedCredit);
  const mentioned = sum((r) => r.actual.evidence.mentionedSteps);
  return {
    checks,
    summary: {
      submissions: checks.length,
      pending: checks.filter((c) => c.state === 'pending').length,
      unscored: done.filter((r) => r.actual.score == null).length,
      approachMatch: {
        matched: done.filter((r) => r.check.approachOk === true).length,
        total: done.filter((r) => r.check.expectedApproachKey !== null).length,
      },
      scoreOk: checks.filter((c) => c.scoreOk === true).length,
      scoreDelta: {
        mean: deltas.length ? round2(deltas.reduce((a, b) => a + b, 0) / deltas.length / 100) : null,
        max: deltas.length ? round2(Math.max(...deltas) / 100) : null,
      },
      rejectedEvidenceRate: mentioned > 0 ? sum((r) => r.actual.evidence.rejectedSteps) / mentioned : null,
      staticOnlyCreditShare: creditTotal > 0 ? staticCredit / creditTotal : null,
      costUsd: costs.length ? costs.reduce((a, b) => a + b, 0) : null,
      wallSec: { p50: nearestRank(times, 50), p95: nearestRank(times, 95), max: times.length ? Math.max(...times) : null },
      forcedFinal: done.filter((r) => r.actual.forcedFinal === true).length,
      stopReasons,
      flagCounts,
      models: [...new Set(done.map((r) => r.actual.model).filter((m): m is string => !!m))].sort(),
    },
  };
}

/** README của thư mục lượt diễn tập: bảng so sánh mọi lượt, cũ trước mới sau. */
export function renderIndex(runs: (RunRecord | QsRunRecord)[]): string {
  const sorted = [...runs].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const header = [
    '| Lượt | Thời điểm (UTC) | Bản chạy | Model | Kịch bản | Tự duyệt SAI | Điểm đúng | Lỗi bắt được | Lỗi thừa | Quyết định đúng | Tự duyệt (thực/kỳ vọng) | Cờ oan | Cờ bỏ lỡ | Lăng kính hỏng | Chấm (s) | Khớp cách giải | Lệch điểm TB / max (điểm) | Bước bị từ chối | Điểm từ bằng chứng tĩnh | Cưỡng kết | Chưa xong / không điểm | Ghi chú |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  const pct = (v: number | null) => (v === null ? '—' : `${(v * 100).toFixed(1)}%`);
  const fixed2 = (v: number | null) => (v === null ? '—' : v.toFixed(2));
  const rows = sorted.map((r) => {
    const models = r.summary.models?.length ? r.summary.models.join(', ') : '—';
    const head = [r.id, r.startedAt.slice(0, 16).replace('T', ' '), r.deploy, models, r.scenario];
    const note = `${r.note}${r.backfilled ? ' (ghi bù từ log)' : ''}`;
    if (isQsRecord(r)) {
      const q = r.summary;
      return `| ${[
        ...head,
        ...Array<string>(9).fill('—'),
        r.wallSec ?? '—',
        `${q.approachMatch.matched}/${q.approachMatch.total}`,
        `${fixed2(q.scoreDelta.mean)} / ${fixed2(q.scoreDelta.max)}`,
        pct(q.rejectedEvidenceRate),
        pct(q.staticOnlyCreditShare),
        q.forcedFinal,
        `${q.pending}/${q.unscored}`,
        note,
      ].join(' | ')} |`;
    }
    const s = r.summary;
    return `| ${[
      ...head,
      s.wrongAuto,
      `${s.scoreOk}/${s.submissions - (s.auditHidden ?? 0)}`,
      `${s.errorsCaught}/${s.errorsExpected}`,
      s.extraErrors,
      `${s.decisionOk}/${s.submissions}`,
      `${s.autoApproved}/${s.expectedAuto}`,
      s.falseFlags,
      s.missedFlags,
      s.lensFailures,
      r.wallSec ?? '—',
      ...Array<string>(6).fill('—'),
      note,
    ].join(' | ')} |`;
  });
  return [
    '# Lịch sử diễn tập chấm điểm thật',
    '',
    'Mỗi lượt chạy thật (model + sandbox thật, trên bản deploy) một kịch bản có kỳ vọng dựng sẵn cho',
    'từng bài, rồi chấm lượt đó theo kỳ vọng. Một bản sửa chỉ được coi là có tác dụng khi lượt chạy',
    'SAU nó tốt hơn lượt trước trên bảng này. Chi tiết từng bài: `<lượt>/run.json`.',
    '',
    'Chạy: `pnpm --filter api rehearsal -- --scenario <id> --deploy <sha> --note "<vì sao chạy>"`',
    '(cần `REHEARSAL_BASE_URL`, `REHEARSAL_EMAIL`, `REHEARSAL_PASSWORD`, `REHEARSAL_CLASS_ID`).',
    'Bảng này sinh lại từ mọi `run.json` sau mỗi lượt — đừng sửa tay.',
    '',
    ...header,
    ...rows,
    '',
  ].join('\n');
}
