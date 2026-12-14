import type {
  QsApproachRecord,
  QsBreakdown,
  QsStoredChallenge,
} from './investigation-types';
import type { QsApproach, QsScoreOutput, QsStepResult } from './qs.types';
import { scoreQs } from './score-qs';
import { selectWinningApproach } from './select-approach';

/** D6: tối đa hai cách giải ứng viên do agent chọn. Bộ dựng hồ sơ (task 4) dùng hằng số này. */
export const QS_MAX_VERIFIED_APPROACHES = 2;
/** Cách tốt nhất đạt DƯỚI tỉ lệ này của max chính nó mà còn cách chưa xác minh → `unverifiedBest`. Khởi đầu, đo lại ở task 15. */
export const QS_APPROACH_UNVERIFIED_RATIO = 0.5;
/** Ngưỡng `approach_ambiguous`, tính trên M; so SAU khi làm tròn ra hundredths, bao gồm biên. Khởi đầu, đo lại ở task 15. */
export const QS_AMBIGUITY_RATIO = 0.1;

export interface QsInvestigationScore {
  /** Kết quả `scoreQs` của cách thắng, với M lấy trên MỌI cách giải của rubric. */
  scored: QsScoreOutput;
  selectionSource: QsBreakdown['selectionSource'];
  /** Chỉ các cách đã xác minh, theo thứ tự rubric. */
  candidates: QsBreakdown['candidates'];
  /** Hai cách đứng đầu cách nhau không quá `round(M × QS_AMBIGUITY_RATIO)` và không phải cả hai bằng 0. */
  ambiguous: boolean;
  /** Cách tốt nhất đạt dưới `QS_APPROACH_UNVERIFIED_RATIO` max của chính nó và rubric còn cách có bước chưa được xác minh. */
  unverifiedBest: boolean;
}

/**
 * Chọn cách giải và tính điểm QS từ hồ sơ điều tra. Hàm thuần: không đổi đầu vào, mọi con số điểm
 * do `scoreQs` tính, không dùng số nào của model.
 *
 * - Ứng viên = các cách trong `records` mà rubric có và có bước, xét THEO THỨ TỰ RUBRIC (không theo
 *   thứ tự agent nêu) nên hoà luôn về cách đứng trước và đảo `records` không đổi kết quả. Hai bản ghi
 *   cùng `approachKey`: lấy bản đầu.
 * - Verdict của bước: không có trong hồ sơ → `not_met`; có `rejected` → `not_met` (bất kể `verdict`
 *   lưu là gì); bị phản biện `refuted` → `not_met`; `unverified` và `confirmed` giữ nguyên.
 * - M (mẫu số) là max tổng mark mọi cách của rubric, kể cả cách chưa xác minh (K1): `scoreQs` cuối
 *   nhận toàn bộ `approaches` và KHÔNG nhận `problemPointsHundredths`, nên điểm câu = M.
 * - `forceNotMet` (bài không biên dịch, đo bằng run_tests): mọi bước là `not_met`, không bước nào được tính điểm
 *   từ bằng chứng tĩnh; điểm 0. Không có cờ cách chưa xác minh vì không có gì để so.
 *
 * Trả `null` khi không có cách giải ứng viên dùng được.
 */
export function scoreQsInvestigation(input: {
  approaches: QsApproach[];
  records: readonly QsApproachRecord[];
  challenge?: QsStoredChallenge | null;
  forceNotMet?: boolean;
}): QsInvestigationScore | null {
  const forceNotMet = input.forceNotMet === true;
  const recordByKey = new Map<string, QsApproachRecord>();
  for (const record of input.records) {
    if (!recordByKey.has(record.approachKey)) recordByKey.set(record.approachKey, record);
  }

  // Theo thứ tự rubric; bỏ cách lạ và cách không có bước (scoreQs sẽ ném với cách không có bước).
  const verified = input.approaches.filter(
    (a) => a.steps.length > 0 && recordByKey.has(a.key),
  );
  if (verified.length === 0) return null;

  const refuted = new Set(
    (input.challenge?.perStep ?? [])
      .filter((c) => c.status === 'refuted')
      .map((c) => stepId(c.approachKey, c.stepKey)),
  );

  const resultsByApproach = new Map<string, QsStepResult[]>();
  for (const approach of verified) {
    const record = recordByKey.get(approach.key)!;
    resultsByApproach.set(
      approach.key,
      record.steps.map((s) => ({
        stepKey: s.stepKey,
        verdict:
          forceNotMet || s.rejected !== undefined || refuted.has(stepId(approach.key, s.stepKey))
            ? 'not_met'
            : s.verdict,
      })),
    );
  }

  // Chỉ chọn giữa các cách đã xác minh; earnedHundredths không phụ thuộc M nên truyền tập con là đủ.
  const { selectedApproachKey, candidates } = selectWinningApproach(verified, resultsByApproach);
  const best = candidates.find((c) => c.approachKey === selectedApproachKey)!;
  const tied = candidates.some(
    (c) => c.approachKey !== best.approachKey && c.earnedHundredths === best.earnedHundredths,
  );

  // Điểm cuối: toàn bộ approaches của rubric để M không co lại, không truyền điểm câu (K1).
  const scored = scoreQs({
    approaches: input.approaches,
    selectedApproachKey,
    stepResults: resultsByApproach.get(selectedApproachKey) ?? [],
  });

  const verifiedKeys = new Set(verified.map((a) => a.key));
  const hasUnverified = input.approaches.some(
    (a) => a.steps.length > 0 && !verifiedKeys.has(a.key),
  );

  return {
    scored,
    selectionSource: tied ? 'code_tie_sort_order' : 'code_highest_earned',
    candidates,
    ambiguous: isAmbiguous(candidates, scored.scaleMaxHundredths),
    unverifiedBest:
      !forceNotMet &&
      hasUnverified &&
      best.earnedHundredths < QS_APPROACH_UNVERIFIED_RATIO * best.approachMaxHundredths,
  };
}

function stepId(approachKey: string, stepKey: string): string {
  return JSON.stringify([approachKey, stepKey]);
}

function isAmbiguous(candidates: QsBreakdown['candidates'], scaleMax: number): boolean {
  if (candidates.length < 2) return false;
  const [top1, top2] = candidates.map((c) => c.earnedHundredths).sort((a, b) => b - a);
  // Cả hai bằng 0: không cách nào có bằng chứng, không có gì để nhập nhằng.
  if (top1 === 0) return false;
  return top1 - top2 <= Math.round(scaleMax * QS_AMBIGUITY_RATIO);
}
