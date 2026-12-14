import { formatVnPoints } from '@/lib/format';
import type { QsEvidenceKind, QsStepRejectReason, QsStepVerdict } from '@/lib/api/grading';
import type { QsChallengeStatus, QsStepResult } from './qs-view';

/** Nhãn kết quả một bước bằng CHỮ (không chỉ màu), kèm màu bằng token. */
export const RESULT_LABEL: Record<QsStepResult, { text: string; className: string }> = {
  met: { text: 'Đạt', className: 'bg-success-subtle text-success-strong' },
  partially_met: { text: 'Đạt một phần', className: 'bg-warning-subtle text-warning-strong' },
  not_met: { text: 'Chưa đạt', className: 'bg-danger-subtle text-danger-strong' },
  rejected: { text: 'Không được tính', className: 'bg-danger-subtle text-danger-strong' },
  unmentioned: { text: 'Chưa được xét', className: 'bg-surface-2 text-muted-foreground' },
};

/**
 * Loại bằng chứng của một bước để hiện. Máy chủ ghi `evidenceKind = 'none'` cho MỌI bước không có điểm (không đạt,
 * bị loại), kể cả khi bước vẫn dẫn lượt kiểm tra hợp lệ (evidence-floor.ts), nên "không có bằng chứng" chỉ đúng khi
 * bước không dẫn lượt nào. Bước không có điểm mà có lượt dẫn là `cited_unscored`.
 */
export type QsEvidenceCase = QsEvidenceKind | 'cited_unscored';

export const evidenceCaseOf = (step: { evidenceKind: QsEvidenceKind; toolCallIds: readonly string[] }): QsEvidenceCase =>
  step.evidenceKind === 'none' && step.toolCallIds.length > 0 ? 'cited_unscored' : step.evidenceKind;

/** Chip loại bằng chứng: đã chạy, chỉ đọc mã, có lượt dẫn nhưng không tính điểm, hoặc không có. */
export const EVIDENCE_LABEL: Record<QsEvidenceCase, { text: string; className: string }> = {
  executed: { text: 'Đã chạy', className: 'bg-success-subtle text-success-strong' },
  static: { text: 'Chỉ đọc mã', className: 'bg-info-subtle text-info-strong' },
  cited_unscored: { text: 'Có lượt dẫn', className: 'bg-surface-2 text-muted-foreground' },
  none: { text: 'Không có bằng chứng', className: 'bg-surface-2 text-muted-foreground' },
};

/** Vì sao một bước bị loại (khớp `QsStepRejectReason` của máy chủ), nối sau "nhưng" trong câu. */
export const REJECT_CAUSE: Record<QsStepRejectReason, string> = {
  // "Hợp lệ" = lượt có trạng thái "Xong" (status ok): lượt lỗi hay bị chặn không tính.
  no_valid_tool_call: 'không dẫn lượt kiểm tra nào ở trạng thái “Xong”',
  fabricated_tool_call: 'dẫn tới một lượt kiểm tra không có trong hồ sơ chạy thật',
  // Không bao giờ nằm ở một bản ghi bước (máy chủ chỉ ghi `unknown_step` ở `rejectedSteps`); hiện ở danh sách "bỏ qua" (QsRejectedList).
  unknown_step: 'khoá bước không có trong cách giải này',
};

/** Kết luận của khối "Hệ thống tự kiểm tra lại" của một bước. */
export const CHALLENGE_LABEL: Record<QsChallengeStatus, { text: string; className: string }> = {
  confirmed: { text: 'Giữ nguyên', className: 'bg-success-subtle text-success-strong' },
  refuted: { text: 'Bác bỏ', className: 'bg-danger-subtle text-danger-strong' },
  unverified: { text: 'Chưa kiểm được', className: 'bg-warning-subtle text-warning-strong' },
};

/** Nhận định của hệ thống (trước khi bị loại hay bác bỏ), chữ của trạng thái đạt. */
export const CLAIMED_TEXT: Record<QsStepVerdict, string> = {
  met: 'Đạt',
  partially_met: 'Đạt một phần',
  not_met: 'Chưa đạt',
};

/** Điểm tính bằng phần trăm điểm nguyên → chữ theo đúng hàm định dạng điểm của trang chấm. */
export const pointsText = (hundredths: number | null): string => formatVnPoints(hundredths === null ? null : hundredths / 100);
