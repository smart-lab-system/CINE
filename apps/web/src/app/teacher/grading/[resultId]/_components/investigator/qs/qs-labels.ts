import { formatVnPoints } from '@/lib/format';
import type { QsEvidenceKind, QsStepVerdict } from '@/lib/api/grading';
import type { QsChallengeStatus, QsStepResult } from './qs-view';

/** Nhãn kết quả một bước bằng CHỮ (không chỉ màu), kèm màu bằng token. */
export const RESULT_LABEL: Record<QsStepResult, { text: string; className: string }> = {
  met: { text: 'Đạt', className: 'bg-success-subtle text-success-strong' },
  partially_met: { text: 'Đạt một phần', className: 'bg-warning-subtle text-warning-strong' },
  not_met: { text: 'Chưa đạt', className: 'bg-danger-subtle text-danger-strong' },
  rejected: { text: 'Không được tính', className: 'bg-danger-subtle text-danger-strong' },
  unmentioned: { text: 'Chưa được xét', className: 'bg-surface-2 text-muted-foreground' },
};

/** Chip loại bằng chứng: đã chạy, chỉ đọc mã, hoặc không có. */
export const EVIDENCE_LABEL: Record<QsEvidenceKind, { text: string; className: string }> = {
  executed: { text: 'Đã chạy', className: 'bg-success-subtle text-success-strong' },
  static: { text: 'Chỉ đọc mã', className: 'bg-info-subtle text-info-strong' },
  none: { text: 'Không có bằng chứng', className: 'bg-surface-2 text-muted-foreground' },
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
