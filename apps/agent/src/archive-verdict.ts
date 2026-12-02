/**
 * Kết luận kiểm file nén do server trả về, và các hằng số của vòng chờ.
 *
 * Chỉ có kiểu và hằng số, không có I/O. Spec
 * docs/superpowers/specs/2026-12-01-workspace-cleanup-after-archive-verdict-design.md.
 */

/** Khớp `archive_check_status` phía server. `null` (chưa có dòng) không nằm ở đây. */
export type ArchiveVerdictStatus = 'pending' | 'passed' | 'failed' | 'unreadable' | 'not_applicable';

/** Một dòng trong `results` của ack `submission:archive-status`. */
export interface ArchiveVerdictRow {
  requiredDeliverableId: string;
  /** `null` nghĩa là server chưa có dòng submission cho deliverable này. */
  archiveCheckStatus: ArchiveVerdictStatus | null;
  archiveMissingEntries: string[] | null;
}

/** Kết thúc của vòng chờ: có kết luận đầy đủ, hết giờ, hoặc bị huỷ. */
export type WaitOutcome = 'complete' | 'timeout' | 'cancelled';

/** Mười lăm phút, đã duyệt (spec, 2026-12-02). */
export const ARCHIVE_VERDICT_TIMEOUT_MS = 15 * 60_000;

/** Chu kỳ hỏi server. */
export const ARCHIVE_VERDICT_POLL_MS = 5_000;

/**
 * Terminal = đã có kết luận, không cần hỏi thêm. `pending` và `null` thì chưa.
 * `failed` là kết luận dứt khoát nên dừng hỏi ngay.
 */
export function isTerminalVerdict(status: ArchiveVerdictStatus | null | undefined): boolean {
  return status === 'passed' || status === 'failed' || status === 'unreadable' || status === 'not_applicable';
}
