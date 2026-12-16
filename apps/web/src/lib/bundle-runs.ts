import type { RunCaseResult, RunStatus, TestRunResult } from '@/lib/api/test-bundle';

/**
 * Kết quả chạy thử còn nhớ trên màn hình, theo phiên bản gói (G2b-R). Chỉ ở bộ nhớ trình duyệt: server ghi lại từng lượt ở
 * `grading_test_run`, nhưng chưa có route đọc lại, và kết quả chạy thử là thứ giảng viên xem ngay rồi quyết, không phải hồ sơ.
 *
 * Thuần (không React, không mạng) để mỗi luật gộp có test trực tiếp.
 */
export interface BundleRunState {
  /** Trạng thái của lượt chạy CẢ GÓI gần nhất; null khi mới chỉ chạy từng ca lẻ. */
  status: RunStatus | null;
  cases: Record<string, RunCaseResult>;
  compileLog: string | null;
}

export type RunsState = Record<string, BundleRunState>;

const byName = (cases: RunCaseResult[]): Record<string, RunCaseResult> => Object.fromEntries(cases.map((c) => [c.name, c]));

/**
 * Gộp một lượt chạy vào state.
 * - Biên dịch hỏng: mã đã đổi hay hỏng, kết quả từng ca cũ không còn đáng tin nên xoá.
 * - Cả gói: thay hẳn kết quả cũ.
 * - Một ca: chỉ cập nhật ca đó; trạng thái cả lượt giữ nguyên (nó không nói gì về các ca khác).
 */
export function applyRun(state: RunsState, bundleId: string, caseKey: string | null, result: TestRunResult): RunsState {
  if (result.status === 'compile_error') {
    return { ...state, [bundleId]: { status: 'compile_error', cases: {}, compileLog: result.compileLog ?? '' } };
  }
  const prev = state[bundleId];
  if (caseKey === null) {
    return { ...state, [bundleId]: { status: result.status, cases: byName(result.cases), compileLog: null } };
  }
  // Một lượt chạy ca lẻ đã CHẠY được, nên mã đã biên dịch được: trạng thái "không biên dịch" cũ không còn đúng và phải gỡ.
  return {
    ...state,
    [bundleId]: {
      status: prev?.status === 'compile_error' ? null : (prev?.status ?? null),
      cases: { ...(prev?.cases ?? {}), ...byName(result.cases) },
      compileLog: null,
    },
  };
}

/**
 * Ca còn CHỜ xác nhận (đợt 2) không được tính khớp hay lệch: hai đáp án còn bất đồng nên chưa ai biết output nào đúng, và một "khớp" ở đây chỉ
 * chứng tỏ máy chạy ra đúng cái đáp án chính đã viết. Có số riêng (`pending`); `total` là mọi ca đã chạy, kể cả ca chờ.
 */
export function summarizeRun(entry: BundleRunState): { matched: number; mismatched: number; total: number; pending: number } {
  const all = Object.values(entry.cases);
  const decided = all.filter((c) => c.crossCheck !== 'pending');
  const matched = decided.filter((c) => c.status === 'pass').length;
  return { matched, mismatched: decided.length - matched, total: all.length, pending: all.length - decided.length };
}

/** Nhãn một ca sau khi chạy: `pass` khớp, `fail` lệch, trạng thái khác (timeout, crash...) nêu nguyên văn. */
export function caseVerdict(status: string): { label: string; tone: 'ok' | 'bad' } {
  if (status === 'pass') return { label: 'Khớp', tone: 'ok' };
  if (status === 'fail') return { label: 'Lệch', tone: 'bad' };
  return { label: `Lỗi chạy: ${status}`, tone: 'bad' };
}
