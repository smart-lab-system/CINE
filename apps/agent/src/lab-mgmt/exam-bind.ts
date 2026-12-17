/**
 * Hub gắn đúng một phiên thi, lấy từ máy sinh viên sau khi vào thi.
 * Máy báo mã khác thì giữ phiên đã nhận.
 */

export interface ExamBindReport {
  examSessionId: string;
  sessionCode: string;
  mssv: string;
}

export type ExamBindDecision =
  | { action: 'adopt' }
  | { action: 'ignore' }
  | { action: 'reject'; warning: string };

export function decideExamBind(
  currentExamSessionId: string | null,
  incoming: ExamBindReport,
): ExamBindDecision {
  const id = incoming.examSessionId.trim();
  const mssv = incoming.mssv.trim();
  if (!id || !mssv) return { action: 'ignore' };
  if (!currentExamSessionId) return { action: 'adopt' };
  if (currentExamSessionId === id) return { action: 'ignore' };
  const code = incoming.sessionCode.trim().toUpperCase() || id;
  return {
    action: 'reject',
    warning: `Máy ${mssv} nhập mã phiên khác (${code}). Hub giữ phiên đã nhận.`,
  };
}
