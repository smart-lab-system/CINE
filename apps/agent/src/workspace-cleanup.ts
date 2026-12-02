/**
 * Quyết định xoá hay giữ thư mục làm bài sau khi nộp. Thuần, không I/O,
 * để test được mà không cần đĩa hay socket.
 *
 * Nguyên tắc: không biết kết quả thì giữ. Chỉ xoá khi mọi file nén đã được
 * nộp lên và server xác nhận đạt. Spec
 * docs/superpowers/specs/2026-12-01-workspace-cleanup-after-archive-verdict-design.md §2, §5.2.
 */

import type { ArchiveVerdictStatus, WaitOutcome } from './archive-verdict';

/** Một deliverable nén trong lượt nộp, đã ghép kết quả upload với kết luận server. */
export interface ArchiveDeliverableOutcome {
  requiredDeliverableId: string;
  requiredFilename: string;
  /** Upload của deliverable này thành công TRONG LƯỢT NÀY. */
  uploaded: boolean;
  /** `null` = server chưa có dòng cho deliverable này. */
  status: ArchiveVerdictStatus | null;
  missingEntries: string[] | null;
}

export interface WorkspaceRemovalDecision {
  remove: boolean;
  /** Tiếng Việt, đưa thẳng vào thông báo cho sinh viên và log. */
  reason: string;
}

export function decideWorkspaceRemoval(
  outcomes: ArchiveDeliverableOutcome[],
  waitOutcome: WaitOutcome,
): WorkspaceRemovalDecision {
  if (waitOutcome === 'timeout') {
    return { remove: false, reason: 'hết thời gian chờ kết quả kiểm bài nén' };
  }
  if (waitOutcome === 'cancelled') {
    return { remove: false, reason: 'đã huỷ việc chờ kết quả kiểm bài nén' };
  }

  const blockers: string[] = [];
  for (const outcome of outcomes) {
    const name = outcome.requiredFilename;
    if (!outcome.uploaded) {
      blockers.push(`${name}: chưa nộp được`);
      continue;
    }
    if (outcome.status === 'passed' || outcome.status === 'not_applicable') {
      continue;
    }
    if (outcome.status === 'failed') {
      const missing = outcome.missingEntries?.join(', ') ?? '';
      blockers.push(missing ? `${name}: thiếu ${missing}` : `${name}: thiếu file bên trong`);
      continue;
    }
    if (outcome.status === 'unreadable') {
      blockers.push(`${name}: không mở được file nén`);
      continue;
    }
    // pending hoặc null: chưa có kết luận.
    blockers.push(`${name}: chưa có kết luận kiểm tra`);
  }

  if (blockers.length > 0) {
    return { remove: false, reason: blockers.join('; ') };
  }
  return { remove: true, reason: 'mọi file nén đã đạt kiểm tra' };
}
