import type { ExecResult } from '../../sandbox/contract';
import {
  checkExamples,
  ExampleMismatch,
  ExampleProposal,
  KeptCase,
  LARGE_INPUT_CHARS,
  sameOutput,
  STDOUT_LIMIT,
} from './ruler-core';

/**
 * Lõi THUẦN của đối chiếu hai đáp án (đợt 2): chọn ca nào đối chiếu, kiểm đáp án kiểm trên ví dụ trong đề, phân loại kết quả
 * từng ca, và quyết định khi nào quá nhiều bất đồng để dừng. Không I/O, không model, không DB.
 *
 * Bất biến (spec §3): output của đáp án kiểm KHÔNG BAO GIỜ trở thành `expected_output`. Nó chỉ được giữ ở `checkOutput` của một
 * ca `pending` để giảng viên nhìn thấy hai bên rồi chọn; `expected_output` luôn là stdout của đáp án chính trong sandbox.
 */

/** Ngân sách thời gian của MỘT job chạy đáp án kiểm trên mọi ca ứng viên (ca nhỏ nên ngắn hơn `TEST_RUN_BUDGET_MS`). */
export const CROSS_CHECK_BUDGET_MS = 30_000;

/** Từ chừng này ca lệch trở lên (và hơn một nửa số ca đã đối chiếu) thì gói bị coi là hỏng, không còn là "vài ca cần xem". */
export const CROSS_CHECK_MIN_PENDING_TO_ABORT = 3;

export interface CrossCheckCandidate {
  key: string;
  input: string;
  /** stdout ổn định của đáp án CHÍNH cho input này (cũng là `expected_output` sẽ ghi vào gói). */
  mainOutput: string;
}

export interface CrossCheckCase {
  state: 'agreed' | 'pending' | 'not_checked';
  /** Chỉ có khi `pending`. */
  checkOutput: string | null;
}

export interface CrossCheckResult {
  perCase: Map<string, CrossCheckCase>;
  agreed: number;
  pending: number;
  notChecked: number;
}

/**
 * Ca nào được đối chiếu: ca đã qua hai lượt chạy đáp án chính cho output ổn định (có trong `stable`), và input ngắn hơn
 * `LARGE_INPUT_CHARS`. Đáp án kiểm là brute-force, chạy ca lớn thì chậm và tốn ngân sách; ca lớn ở lại với trạng thái
 * `not_checked`, và chính việc "chưa đối chiếu" là thông tin giao diện nói ra.
 */
export function selectCandidates(kept: KeptCase[], stable: Map<string, string>): CrossCheckCandidate[] {
  const out: CrossCheckCandidate[] = [];
  for (const k of kept) {
    const mainOutput = stable.get(k.key);
    if (mainOutput === undefined || k.input.length >= LARGE_INPUT_CHARS) continue;
    out.push({ key: k.key, input: k.input, mainOutput });
  }
  return out;
}

/**
 * Đáp án kiểm phải tái tạo ĐÚNG các ví dụ trong đề (dùng lại `checkExamples`, cùng một bộ so với đáp án chính) trước khi
 * bất đồng của nó có nghĩa gì: một đáp án kiểm sai sẽ làm ca nào cũng "lệch" và đẩy việc đoán đáp án đúng sang giảng viên.
 * - `yes`: có ít nhất một ví dụ kiểm được và không ví dụ nào lệch.
 * - `no`: có ví dụ lệch (kèm chi tiết).
 * - `unknown`: không ví dụ nào kiểm được (đề không có ví dụ thật): không có bằng chứng nào cả, không phải bằng chứng tốt.
 */
export function calibrateChecker(
  examples: ExampleProposal[],
  statement: string,
  stdoutOf: (exampleIndex: number) => string | null,
): { calibrated: 'yes' | 'no' | 'unknown'; checked: number; mismatches: ExampleMismatch[] } {
  const { checked, mismatches } = checkExamples(examples, statement, stdoutOf);
  if (mismatches.length > 0) return { calibrated: 'no', checked, mismatches };
  if (checked === 0) return { calibrated: 'unknown', checked, mismatches };
  return { calibrated: 'yes', checked, mismatches };
}

/**
 * Kết quả chạy đáp án kiểm thành trạng thái từng ca. Chỉ một đáp án kiểm CHẠY RA output toàn vẹn và KHÁC mới là bất đồng
 * (`pending`); đáp án kiểm chết, chậm, hay in output không toàn vẹn nghĩa là "chưa đối chiếu được ca này" (`not_checked`),
 * không bao giờ là bất đồng. Output chạm trần `STDOUT_LIMIT` bị worker cắt nên so nó với output chính là so một đoạn đầu.
 */
export function classifyCrossCheck(candidates: CrossCheckCandidate[], run: ExecResult): CrossCheckResult {
  const byName = new Map(run.cases.map((c) => [c.name, c]));
  const perCase = new Map<string, CrossCheckCase>();
  let agreed = 0;
  let pending = 0;
  let notChecked = 0;
  for (const cand of candidates) {
    const got = byName.get(cand.key);
    const unusable =
      !got ||
      (got.status !== 'ran' && got.status !== 'pass') ||
      got.stdout === null ||
      got.stdout.includes('\u0000') ||
      got.stdout.length >= STDOUT_LIMIT;
    if (unusable) {
      perCase.set(cand.key, { state: 'not_checked', checkOutput: null });
      notChecked += 1;
    } else if (sameOutput(cand.mainOutput, got.stdout as string)) {
      perCase.set(cand.key, { state: 'agreed', checkOutput: null });
      agreed += 1;
    } else {
      perCase.set(cand.key, { state: 'pending', checkOutput: got.stdout as string });
      pending += 1;
    }
  }
  return { perCase, agreed, pending, notChecked };
}

/**
 * Dừng khi đã đối chiếu mà bất đồng là ĐA SỐ (hơn một nửa số ca đối chiếu được) và đủ nhiều (từ
 * `CROSS_CHECK_MIN_PENDING_TO_ABORT`): khi đó nhiều khả năng một trong hai đáp án sai ở gốc, và dồn hàng chục ca lên giảng
 * viên là đẩy việc sửa đáp án cho họ. Đúng một nửa thì không dừng.
 */
export function shouldAbort(r: CrossCheckResult): boolean {
  return r.pending >= CROSS_CHECK_MIN_PENDING_TO_ABORT && r.pending * 2 > r.agreed + r.pending;
}
