import type { RubricKind } from '../scoring/rubric-kind';

/** Lý do một bài không được xác nhận hàng loạt (spec duyệt nhanh 2026-10-21 §5.4). Bài bị bỏ không đổi gì. */
export type ConfirmSkipReason = 'not_flagged' | 'has_manual' | 'ungradable' | 'no_computation' | 'not_investigator';

/**
 * Tiền tố khoá xác nhận MỘT bài rubric theo câu hỏi (spec B §5.9): `qs:<resultId>`. Bài QS không có lỗi để gom nên
 * không thuộc nhóm lỗi nào; khoá này là nhóm một bài của nó. Không đụng khoá nhóm lỗi: khoá `single` bắt đầu bằng uuid
 * (chữ số hệ 16), còn lại là `multi`, `none`.
 */
export const QS_CONFIRM_KEY_PREFIX = 'qs:';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Khoá `confirmGroup` nhận: khoá nhóm lỗi (đi nguyên — server dựng lại nhóm rồi so khoá, không tách chuỗi) hoặc
 * `qs:<resultId>`. Phần sau tiền tố không phải uuid → `resultId: null`: không nhóm nào khớp (404 như một khoá nhóm lạ),
 * và chuỗi lạ không bao giờ tới câu SQL. Uuid quy về chữ thường, như Postgres trả.
 */
export type ConfirmKey = { kind: 'group'; key: string } | { kind: 'qs'; resultId: string | null };

export function parseConfirmKey(key: string): ConfirmKey {
  if (!key.startsWith(QS_CONFIRM_KEY_PREFIX)) return { kind: 'group', key };
  const id = key.slice(QS_CONFIRM_KEY_PREFIX.length);
  return { kind: 'qs', resultId: UUID.test(id) ? id.toLowerCase() : null };
}

export interface ConfirmOutcome {
  confirmed: number;
  /** Theo thứ tự id bài tăng dần. */
  skipped: { resultId: string; reason: ConfirmSkipReason }[];
}

/** Trạng thái của MỘT bài, đọc SAU khi đã khoá giảng viên và khoá dòng. */
export interface ConfirmCandidate {
  status: string;
  pipeline: string;
  /**
   * Loại của rubric ĐÃ GHIM cho bài (`rubric-kind.ts`). Bài `qs` chỉ thuộc nhóm một bài của chính nó (khoá
   * `qs:<id>`), không bao giờ thuộc một nhóm lỗi.
   */
  rubricKind: RubricKind;
  ungradableClass: string | null;
  hasManualScore: boolean;
  /** Lượt tính mới nhất (`latestComputationRow`); `null` = bài chưa có lượt tính nào. */
  latestComputation: { id: string; score: string | null } | null;
  /** Bài có trong nhóm vừa dựng lại cho khoá được gửi. */
  inGroup: boolean;
}

export type ConfirmVerdict =
  | { kind: 'confirm'; computationId: string }
  | { kind: 'skip'; reason: ConfirmSkipReason }
  /** Đủ điều kiện xác nhận nhưng thuộc nhóm KHÁC: người gọi từ chối cả lô, không bỏ qua một mình bài này. */
  | { kind: 'other_group' };

const skip = (reason: ConfirmSkipReason): ConfirmVerdict => ({ kind: 'skip', reason });

/**
 * Bài này có được xác nhận không. Hàm thuần; thứ tự kiểm là thứ tự lý do được báo khi một bài vướng nhiều lý do:
 *
 * 1. Trạng thái trước: chỉ `flagged_for_review` mới có chỗ để xác nhận. Bài đã duyệt, đã chốt hay đang kiểm mẫu đều
 *    `not_flagged` - kể cả bài đã chấm thủ công (thường đã `teacher_reviewed`).
 * 2. Bài rubric theo câu hỏi (spec B §5.9) gắn cờ mà nằm ngoài nhóm → `other_group` ngay, trước mọi lý do bỏ qua
 *    khác: nó chỉ thuộc nhóm một bài của khoá `qs:<id>`, nên có mặt trong lô của một nhóm lỗi nghĩa là giảng viên đang
 *    nhìn một danh sách cũ. Báo "chấm thủ công" hay "không chấm được" cho nó là bỏ qua im lặng như thể nó từng thuộc nhóm.
 * 3. `not_investigator`: bài một-phát không có lượt tính để trỏ tới.
 * 4. `has_manual`: chấm thủ công khoá bài khỏi mọi lượt tính lại (§2.2); chấp nhận "điểm của hệ thống" lên trên đó là ghi
 *    một quyết định trái với điểm hiện tại của bài.
 * 5. `ungradable`: lớp không chấm được, hoặc lượt tính mới nhất dưới sàn (điểm null) - `system_confirm` đòi điểm.
 * 6. `no_computation`: không có lượt tính nào để trỏ `confirmed_computation_id` tới.
 *
 * Qua đủ các cửa mà không thuộc nhóm thì bài nằm ở một nhóm khác của phiên: `other_group`.
 */
export function confirmVerdict(c: ConfirmCandidate): ConfirmVerdict {
  if (c.status !== 'flagged_for_review') return skip('not_flagged');
  if (c.rubricKind === 'qs' && !c.inGroup) return { kind: 'other_group' };
  if (c.pipeline !== 'investigator') return skip('not_investigator');
  if (c.hasManualScore) return skip('has_manual');
  if (c.ungradableClass !== null) return skip('ungradable');
  if (c.latestComputation === null) return skip('no_computation');
  if (c.latestComputation.score === null) return skip('ungradable');
  if (!c.inGroup) return { kind: 'other_group' };
  return { kind: 'confirm', computationId: c.latestComputation.id };
}
