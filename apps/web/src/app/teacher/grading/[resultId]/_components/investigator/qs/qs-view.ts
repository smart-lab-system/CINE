import type {
  QsBreakdown,
  QsEvidenceKind,
  QsStepChallenge,
  QsStepRecord,
  QsStepRejectReason,
  QsStepVerdict,
  ResultDetailQs,
} from '@/lib/api/grading';

/** Một cách giải của rubric, chỉ phần hồ sơ này cần (rút từ `Rubric.approaches`). */
export interface RubricApproachLite {
  key: string;
  name: string;
  maxPoints: number;
  steps: { key: string; description: string; maxPoints: number }[];
}

/** Nhãn kết quả một bước: ba mức chấm, cộng hai trạng thái không được tính và chưa được xét. */
export type QsStepResult = 'met' | 'partially_met' | 'not_met' | 'rejected' | 'unmentioned';
export type QsChallengeStatus = QsStepChallenge['status'];

export interface QsStepView {
  stepKey: string;
  description: string;
  /** null khi rubric chưa có mô tả bước của cách này. */
  maxHundredths: number | null;
  earnedHundredths: number | null;
  lostHundredths: number | null;
  result: QsStepResult;
  claimedVerdict: QsStepVerdict | null;
  evidenceKind: QsEvidenceKind;
  note: string | null;
  toolCallIds: string[];
  rejected: QsStepRejectReason | null;
  challenge: { status: QsChallengeStatus; reason: string | null; toolCallIds: string[] } | null;
  /** Lý do cần giảng viên xem bước này ("Nên xem kỹ"), hoặc null khi không có gì cần xem. */
  attention: string | null;
}

export interface QsApproachView {
  key: string;
  /** Tên trong rubric; rubric chưa tải được thì là khoá. */
  name: string;
  selected: boolean;
  maxHundredths: number;
  earnedHundredths: number;
  /** false: rubric không có mô tả bước của cách này nên các bước chỉ có khoá. */
  stepsKnown: boolean;
  steps: QsStepView[];
}

export interface QsUncheckedApproach {
  key: string;
  name: string;
  maxHundredths: number;
}

export interface QsView {
  selectedKey: string;
  selectionSource: QsBreakdown['selectionSource'];
  /** Lời hệ thống nêu khi chọn cách, chỉ để tham khảo: điểm do phép so điểm của code. */
  selectionReason: string | null;
  rubricLoaded: boolean;
  scaleMaxHundredths: number;
  problemPointsHundredths: number;
  /** Điểm câu tính từ cách được chấm: earned ÷ thang × điểm của câu. */
  scoreHundredths: number;
  earnedHundredths: number;
  approachMaxHundredths: number;
  /** Các cách đã kiểm tra, điểm cao trước; bằng điểm thì theo thứ tự rubric. */
  approaches: QsApproachView[];
  /** Cách của rubric chưa được kiểm tra. Rỗng khi rubric chưa tải được. */
  unchecked: QsUncheckedApproach[];
}

export interface QsViewInput {
  qs: ResultDetailQs;
  breakdown: QsBreakdown;
  /** `undefined` = rubric chưa tải được. */
  rubric: RubricApproachLite[] | undefined;
}

/** Điểm (đơn vị điểm) → phần trăm điểm nguyên, cùng cách máy chủ làm. */
function hundredthsOf(points: number): number {
  return Math.round(points * 100);
}

/** Đúng quy tắc của `scoreQs` (apps/api): đủ = cả điểm, một phần = một nửa làm tròn, còn lại 0. */
function earnedOf(maxHundredths: number, result: QsStepResult): number {
  switch (result) {
    case 'met':
      return maxHundredths;
    case 'partially_met':
      return Math.round(maxHundredths / 2);
    default:
      return 0;
  }
}

/**
 * Nhãn kết quả một bước. Chưa nhắc tới = chưa được xét; bị loại = không được tính; bị bác bỏ = chưa đạt
 * (cùng luật với `scoreQsInvestigation`).
 */
function resultOf(input: {
  mentioned: boolean;
  verdict: QsStepVerdict;
  rejected: boolean;
  challenge: QsChallengeStatus | null;
}): QsStepResult {
  if (!input.mentioned) return 'unmentioned';
  if (input.rejected) return 'rejected';
  if (input.challenge === 'refuted') return 'not_met';
  return input.verdict;
}

/** Cột "Nên xem kỹ": chỉ bước có lý do cần giảng viên nhìn lại. Bước đạt đủ chỉ đọc mã không được gắn cờ. */
function attentionOf(result: QsStepResult, challenge: QsChallengeStatus | null): string | null {
  if (result === 'rejected') return 'hệ thống loại bước này';
  if (result === 'unmentioned') return 'hệ thống chưa xét bước này';
  if (result === 'partially_met') return 'chỉ đạt một phần';
  if (challenge === 'refuted') return 'kiểm tra lại đã bác bước này';
  if (challenge === 'unverified') return 'kiểm tra lại chưa xác nhận';
  return null;
}

function makeStep(input: {
  stepKey: string;
  description: string;
  maxHundredths: number | null;
  earnedHundredths: number | null;
  result: QsStepResult;
  claimedVerdict: QsStepVerdict | null;
  evidenceKind: QsEvidenceKind;
  note: string | null;
  toolCallIds: string[];
  rejected: QsStepRejectReason | null;
  challenge: QsStepView['challenge'];
}): QsStepView {
  const lostHundredths =
    input.maxHundredths !== null && input.earnedHundredths !== null ? input.maxHundredths - input.earnedHundredths : null;
  return {
    ...input,
    lostHundredths,
    attention: attentionOf(input.result, input.challenge?.status ?? null),
  };
}

/**
 * Hàm thuần dựng hồ sơ rubric theo câu hỏi cho giao diện. Cách được chấm lấy điểm từng bước từ máy chủ
 * (`breakdown.qs.perStep`, nguồn duy nhất). Các cách còn lại đã kiểm tra được tính ở đây bằng đúng quy tắc
 * của `scoreQs`, và tổng của chúng khớp `candidates[].earnedHundredths` (test kiểm).
 */
export function buildQsView({ qs, breakdown, rubric }: QsViewInput): QsView {
  const rubricOf = (key: string) => rubric?.find((a) => a.key === key);
  const recordsOf = (approachKey: string) => {
    const records = new Map<string, QsStepRecord>();
    const approach = qs.approaches.find((a) => a.approachKey === approachKey);
    // Bước trùng khoá: bản sau thắng (cùng cách đọc với máy chủ).
    for (const step of approach?.steps ?? []) records.set(step.stepKey, step);
    return records;
  };
  const challengeOf = (approachKey: string, stepKey: string): QsStepView['challenge'] => {
    const entries = (qs.challenge?.perStep ?? []).filter((p) => p.approachKey === approachKey && p.stepKey === stepKey);
    if (entries.length === 0) return null;
    // Cùng luật gộp với máy chủ (decide-qs.ts, stepChallengesOf): một bác bỏ là đủ; không bác bỏ mà có xác nhận là
    // xác nhận; không lăng kính nào kết luận được mới là chưa kiểm được.
    const status: NonNullable<QsStepView['challenge']>['status'] = entries.some((e) => e.status === 'refuted')
      ? 'refuted'
      : entries.some((e) => e.status === 'confirmed')
        ? 'confirmed'
        : 'unverified';
    const same = entries.filter((e) => e.status === status);
    return {
      status,
      reason: same.find((e) => e.reason)?.reason ?? null,
      toolCallIds: [...new Set(same.flatMap((e) => e.toolCallIds))],
    };
  };

  const selectedKey = breakdown.selectedApproachKey;
  const selectedRecords = recordsOf(selectedKey);
  const selectedRubric = rubricOf(selectedKey);
  const selectedSteps = breakdown.perStep.map((p) => {
    const challenge =
      challengeOf(selectedKey, p.stepKey) ??
      (p.challenge !== undefined ? { status: p.challenge, reason: null, toolCallIds: [] } : null);
    const rec = selectedRecords.get(p.stepKey);
    return makeStep({
      stepKey: p.stepKey,
      description: selectedRubric?.steps.find((s) => s.key === p.stepKey)?.description || p.description || p.stepKey,
      maxHundredths: p.maxHundredths,
      earnedHundredths: p.earnedHundredths,
      result: resultOf({
        mentioned: p.mentioned,
        verdict: p.verdict,
        rejected: p.rejected !== undefined,
        challenge: challenge?.status ?? null,
      }),
      claimedVerdict: p.claimedVerdict,
      evidenceKind: p.evidenceKind,
      note: rec?.note ?? null,
      toolCallIds: [...p.toolCallIds],
      rejected: p.rejected ?? null,
      challenge,
    });
  });
  const selectedApproach: QsApproachView = {
    key: selectedKey,
    name: selectedRubric?.name ?? selectedKey,
    selected: true,
    maxHundredths: breakdown.approachMaxHundredths,
    earnedHundredths: breakdown.earnedHundredths,
    stepsKnown: true,
    steps: selectedSteps,
  };

  const checkedKeys = [selectedKey, ...breakdown.candidates.map((c) => c.approachKey).filter((k) => k !== selectedKey)];
  const others: QsApproachView[] = checkedKeys
    .filter((k) => k !== selectedKey)
    .map((k) => {
      const candidate = breakdown.candidates.find((c) => c.approachKey === k);
      const approachRubric = rubricOf(k);
      const records = recordsOf(k);
      if (approachRubric) {
        const steps = approachRubric.steps.map((s) => {
          const rec = records.get(s.key);
          const challenge = challengeOf(k, s.key);
          const maxHundredths = hundredthsOf(s.maxPoints);
          const result = resultOf({
            mentioned: rec !== undefined,
            verdict: rec?.verdict ?? 'not_met',
            rejected: rec?.rejected !== undefined,
            challenge: challenge?.status ?? null,
          });
          return makeStep({
            stepKey: s.key,
            description: s.description,
            maxHundredths,
            earnedHundredths: earnedOf(maxHundredths, result),
            result,
            claimedVerdict: rec?.claimedVerdict ?? null,
            evidenceKind: rec?.evidenceKind ?? 'none',
            note: rec?.note ?? null,
            toolCallIds: rec ? [...rec.toolCallIds] : [],
            rejected: rec?.rejected ?? null,
            challenge,
          });
        });
        return {
          key: k,
          name: approachRubric.name,
          selected: false,
          maxHundredths: steps.reduce((sum, s) => sum + (s.maxHundredths ?? 0), 0),
          earnedHundredths: steps.reduce((sum, s) => sum + (s.earnedHundredths ?? 0), 0),
          stepsKnown: true,
          steps,
        };
      }
      // Rubric không có cách này: chỉ còn các bước đã ghi nhận, không có tối đa từng bước.
      const steps = [...records.values()].map((rec) => {
        const challenge = challengeOf(k, rec.stepKey);
        const result = resultOf({
          mentioned: true,
          verdict: rec.verdict,
          rejected: rec.rejected !== undefined,
          challenge: challenge?.status ?? null,
        });
        return makeStep({
          stepKey: rec.stepKey,
          description: rec.stepKey,
          maxHundredths: null,
          earnedHundredths: null,
          result,
          claimedVerdict: rec.claimedVerdict,
          evidenceKind: rec.evidenceKind,
          note: rec.note,
          toolCallIds: [...rec.toolCallIds],
          rejected: rec.rejected ?? null,
          challenge,
        });
      });
      return {
        key: k,
        name: k,
        selected: false,
        maxHundredths: candidate?.approachMaxHundredths ?? 0,
        earnedHundredths: candidate?.earnedHundredths ?? 0,
        stepsKnown: false,
        steps,
      };
    });

  const rank = (key: string) => {
    const index = rubric?.findIndex((a) => a.key === key) ?? -1;
    return index < 0 ? Number.MAX_SAFE_INTEGER : index;
  };
  const approaches = [selectedApproach, ...others].sort(
    (a, b) => b.earnedHundredths - a.earnedHundredths || rank(a.key) - rank(b.key),
  );

  const unchecked: QsUncheckedApproach[] = (rubric ?? [])
    .filter((a) => !checkedKeys.includes(a.key))
    .map((a) => ({
      key: a.key,
      name: a.name,
      maxHundredths: a.steps.reduce((sum, s) => sum + hundredthsOf(s.maxPoints), 0),
    }));

  const scaleMaxHundredths = breakdown.scaleMaxHundredths;
  const problemPointsHundredths = breakdown.problemPointsHundredths;
  return {
    selectedKey,
    selectionSource: breakdown.selectionSource,
    selectionReason: qs.selectionReason,
    rubricLoaded: rubric !== undefined,
    scaleMaxHundredths,
    problemPointsHundredths,
    scoreHundredths:
      scaleMaxHundredths === 0 ? 0 : Math.round((breakdown.earnedHundredths / scaleMaxHundredths) * problemPointsHundredths),
    earnedHundredths: breakdown.earnedHundredths,
    approachMaxHundredths: breakdown.approachMaxHundredths,
    approaches,
    unchecked,
  };
}
