import type { DeclaredLanguage } from '../exam-session/declared-language';
import type { DeliverableType } from '../exam-session/entities/required-deliverable.entity';
import { pipelineFor } from '../grading/pipeline';

/** Một yêu cầu nộp của phiên mà gói test hiệu lực của nó đang rỗng (SQL lọc việc đó, không phải hàm này). */
export interface MissingBundleCandidate {
  examSessionId: string;
  deliverableType: DeliverableType;
  language: DeclaredLanguage | null;
}

/**
 * Số yêu cầu nộp đi đường investigator mà chưa có gói, theo phiên. Phiên không có bài nào thiếu thì KHÔNG có khoá.
 *
 * Dùng lại `pipelineFor` (không chép danh sách ngôn ngữ) để lời nhắc không lệch cổng ở `startGrading`. Không truyền
 * `bundleHarness`: ứng viên này, theo định nghĩa, chưa có gói, nên Java luôn ra `one_shot` và không bao giờ bị đếm.
 */
export function countMissingBundles(candidates: readonly MissingBundleCandidate[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { examSessionId, deliverableType, language } of candidates) {
    if (pipelineFor({ deliverableType, language }) !== 'investigator') continue;
    counts.set(examSessionId, (counts.get(examSessionId) ?? 0) + 1);
  }
  return counts;
}
