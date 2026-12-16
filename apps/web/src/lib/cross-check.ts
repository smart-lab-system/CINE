import type { CaseCrossCheck, ResolvedChoice } from '@/lib/api/test-bundle';

/**
 * Nhãn trạng thái đối chiếu hai đáp án của một ca (đợt 2). Luôn BẰNG CHỮ: trạng thái không được chỉ nằm ở màu (UI spec).
 * `null`/`undefined` là ca không qua đối chiếu (gói tự viết, gói sinh từ đáp án của giảng viên): không có gì để nói.
 */
const CROSS_CHECK_LABEL: Record<CaseCrossCheck, string> = {
  agreed: 'Khớp',
  pending: 'Chờ xác nhận',
  resolved: 'Đã xác nhận',
  not_checked: 'Chưa đối chiếu',
};

export const crossCheckLabel = (state: CaseCrossCheck | null | undefined): string | null => (state ? CROSS_CHECK_LABEL[state] : null);

const RESOLVED_CHOICE_LABEL: Record<ResolvedChoice, string> = {
  main: 'giữ đáp án chính',
  check: 'chọn đáp án kiểm',
  typed: 'tự nhập',
  dropped: 'đã bỏ ca',
};

/** Giảng viên đã chọn gì ở một ca đã xác nhận, nói thành lời. */
export const resolvedChoiceLabel = (choice: ResolvedChoice | null | undefined): string | null => (choice ? RESOLVED_CHOICE_LABEL[choice] : null);

/** Lý do chặn duyệt (và chặn dựng phiên bản mới từ gói) khi gói còn ca chờ; `null` khi không còn ca nào chờ. */
export const pendingBlockReason = (pendingCount: number | null | undefined): string | null =>
  pendingCount && pendingCount > 0 ? `Còn ${pendingCount} ca chờ xác nhận` : null;

/**
 * Lý do một ca không dùng để chấm, kèm tiền tố đúng người bỏ. Ca HỆ THỐNG tự bỏ mang tiền tố của chỗ hiển thị ("Hệ thống đã bỏ ca này: ",
 * "Đã bỏ: "…). Ca giảng viên bỏ khi xác nhận (`resolvedChoice === 'dropped'`) đã có lý do tự nói rõ ai bỏ, nên KHÔNG thêm tiền tố: gắn chữ
 * "Hệ thống" lên một việc người làm là nói sai.
 */
export const withDropPrefix = (prefix: string, reason: string, resolvedChoice: ResolvedChoice | null | undefined): string =>
  resolvedChoice === 'dropped' ? reason : `${prefix}${reason}`;
