import type { GradingPipeline } from './grading-model.types';

/**
 * Chốt chặn tạm thời (spec rubric hợp nhất, D10): rubric theo câu hỏi chưa chấm được bằng đường điều tra.
 *
 * Đường điều tra nạp MỌI tiêu chí của MỌI cách giải, lấy tổng làm điểm tối đa và gắn cờ cho mọi bước
 * (không có luật lỗi nào trỏ vào chúng): bài ra điểm sai thang. Cho tới khi đường điều tra hiểu rubric
 * theo câu hỏi, không cho bài nào đi vào đó.
 *
 * Module THUẦN: không import nest hay typeorm, để `grading-run.service` và `regrade.service` dùng chung.
 */

/** Nguyên văn của spec, mục 7. Bản web (`apps/web/src/lib/preflight.ts`) giữ cùng chữ. */
export const QS_ON_INVESTIGATOR_MESSAGE =
  'Rubric theo câu hỏi chưa chấm được bằng đường điều tra bài code. Dùng rubric chung cho câu này, hoặc đợi tính năng này.';

export function isQsOnInvestigator(x: { pipeline: GradingPipeline; rubricKind: 'qa' | 'qs' }): boolean {
  return x.pipeline === 'investigator' && x.rubricKind === 'qs';
}

/** Một ô bị chặn: một câu (hoặc nhãn thay cho câu), một rubric, số bài rơi vào đó. */
export interface BlockedCell {
  problemLabel: string;
  rubricName: string;
  submissions: number;
}

/** Câu thông báo trả cho giảng viên. Chỉ gọi khi có ít nhất một ô bị chặn. */
export function qsOnInvestigatorMessage(blocked: readonly BlockedCell[]): string {
  if (blocked.length === 0) {
    throw new Error('qsOnInvestigatorMessage: không có ô nào bị chặn');
  }
  const cells = blocked
    .map((c) => `${c.problemLabel} (rubric "${c.rubricName}", ${c.submissions} bài)`)
    .join('; ');
  return `${QS_ON_INVESTIGATOR_MESSAGE} Câu bị chặn: ${cells}.`;
}
