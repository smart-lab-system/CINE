import { UnprocessableEntityException } from '@nestjs/common';
import { SandboxPort } from '../../grading/investigator/tools';
import { buildExecRequest, RunnableCase } from '../../grading/test-bundle/run-source';
import { ExecResult } from '../../sandbox/contract';
import { ExampleProposal, LARGE_INPUT_CHARS } from './ruler-core';
import { CheckerLanguage } from './ruler-prompt';
import { calibrateChecker, classifyCrossCheck, CROSS_CHECK_BUDGET_MS, CrossCheckCandidate, CrossCheckCase, CrossCheckResult } from './ruler-crosscheck';

/**
 * Chạy đáp án KIỂM độc lập (đợt 2) và dựng trạng thái từng ca. Không DB, không model: nhận sandbox và mã kiểm, trả kết quả.
 * Bất biến (spec §3): output của đáp án kiểm KHÔNG BAO GIỜ thành `expected_output`; nó chỉ nằm ở `checkOutput` của ca `pending`.
 * Mọi hỏng hóc của lượt kiểm chỉ làm BỎ đối chiếu (ca `not_checked` kèm cảnh báo), không bao giờ làm hỏng lượt sinh.
 */

/** Tên ca của ví dụ trong job (cả job chính lẫn job kiểm). Có dấu chấm, mà khoá ca của gói không bao giờ có, nên không đụng ca của model. */
export const EXAMPLE_PREFIX = 'ex.';
export const MAX_MISMATCHES_SHOWN = 5;
const SNIPPET_CHARS = 200;

export const clip = (text: string) => (text.length > SNIPPET_CHARS ? `${text.slice(0, SNIPPET_CHARS)}…` : text);

const SKIPPED = 'Gói chưa đối chiếu được với đáp án thứ hai';
const REVIEW_HINT = 'Hãy xem kỹ các ca và đáp án mẫu trước khi duyệt gói.';
/** Lượt model kiểm không trả được mã (hỏng, bị từ chối, trống hay quá lớn). */
export const CHECKER_UNAVAILABLE_WARNING = `${SKIPPED}: lượt model kiểm độc lập không trả được đáp án kiểm. ${REVIEW_HINT}`;
const NO_CANDIDATE_WARNING = `${SKIPPED}: mọi ca đều dài (từ ${LARGE_INPUT_CHARS} ký tự), mà đáp án kiểm chỉ chạy ca nhỏ. ${REVIEW_HINT}`;
const JOB_FAILED_WARNING = `${SKIPPED}: máy chạy bài không chạy được đáp án kiểm. ${REVIEW_HINT}`;
const UNCALIBRATED_WARNING =
  'Đáp án kiểm chưa hiệu chuẩn được (đề không có ví dụ nào kiểm được): ca lệch, nếu có, chỉ là tín hiệu để xem, không phải bằng chứng đáp án nào sai.';
const miscalibratedWarning = (mismatched: number) =>
  `${SKIPPED}: đáp án kiểm không tái tạo đúng ${mismatched} ví dụ trong đề nên bất đồng của nó không đáng tin và đã bị bỏ. ${REVIEW_HINT}`;

export type CrossCheckRun =
  | { status: 'skipped'; warning: string }
  | { status: 'done'; result: CrossCheckResult; warning: string | null };

/** Tóm tắt trả cho người gọi: số ca MỖI trạng thái, đếm trên các ca ổn định của gói. */
export interface CrossCheckSummary {
  status: 'done' | 'skipped';
  agreed: number;
  pending: number;
  notChecked: number;
}

export interface CrossCheckRunInput {
  sandbox: SandboxPort;
  language: CheckerLanguage;
  checkCode: string;
  statement: string;
  /** Mọi ví dụ model đề xuất, theo chỉ số của đề xuất (chỉ ví dụ có thật trong đề được tính). */
  examples: ExampleProposal[];
  /** Ví dụ có thật trong đề, kèm chỉ số trong `examples`. */
  runnableExamples: { example: ExampleProposal; index: number }[];
  candidates: CrossCheckCandidate[];
  /** Lý do kỹ thuật của một job kiểm hỏng: vào log, không vào phản hồi. */
  onJobFailure: (detail: string) => void;
}

/**
 * MỘT job chạy đáp án kiểm trên các ví dụ của đề (đặt TRƯỚC, để hiệu chuẩn xong trước khi hết ngân sách) rồi trên các ca ứng viên;
 * hiệu chuẩn bằng ví dụ; phân loại. Worker mất, không biên dịch, hay không hiệu chuẩn được → `skipped`. Hết ngân sách giữa chừng
 * → ca đã chạy vẫn được đối chiếu, ca chưa chạy là `not_checked`.
 */
export async function runCrossCheck(input: CrossCheckRunInput): Promise<CrossCheckRun> {
  if (input.candidates.length === 0) return { status: 'skipped', warning: NO_CANDIDATE_WARNING };

  const cases: RunnableCase[] = [
    ...input.runnableExamples.map(({ example, index }) => ({ name: `${EXAMPLE_PREFIX}${index}`, group: null, input: example.input, expected: null })),
    ...input.candidates.map((c) => ({ name: c.key, group: null, input: c.input, expected: null })),
  ];
  let run: ExecResult;
  try {
    run = await input.sandbox.exec(buildExecRequest(input.language, input.checkCode, cases, CROSS_CHECK_BUDGET_MS));
  } catch (error) {
    input.onJobFailure(`job kiểm ném lỗi: ${String(error)}`);
    return { status: 'skipped', warning: JOB_FAILED_WARNING };
  }
  if (run.unavailable !== null || (run.compile && !run.compile.ok)) {
    input.onJobFailure(run.unavailable !== null ? `job kiểm: worker không phản hồi (${run.unavailable})` : 'job kiểm: mã kiểm không biên dịch được');
    return { status: 'skipped', warning: JOB_FAILED_WARNING };
  }

  // Đáp án kiểm phải tái tạo đúng ví dụ của đề thì bất đồng của nó mới có nghĩa. `null` (không chạy ra) tính là lệch, như đáp án chính.
  const stdoutOf = (index: number): string | null => {
    const got = run.cases.find((c) => c.name === `${EXAMPLE_PREFIX}${index}`);
    return got && (got.status === 'ran' || got.status === 'pass') ? got.stdout : null;
  };
  const calibration = calibrateChecker(input.examples, input.statement, stdoutOf);
  if (calibration.calibrated === 'no') return { status: 'skipped', warning: miscalibratedWarning(calibration.mismatches.length) };

  return {
    status: 'done',
    result: classifyCrossCheck(input.candidates, run),
    warning: calibration.calibrated === 'unknown' ? UNCALIBRATED_WARNING : null,
  };
}

/**
 * Trạng thái của từng ca ổn định. `run` là kết quả đối chiếu; ca không được đối chiếu (ca dài, hay cả lượt bị bỏ) là `not_checked`.
 * Ca bị bỏ tự động KHÔNG nằm ở đây: chúng mang trạng thái NULL.
 */
export function caseStates(stableKeys: string[], run: CrossCheckRun): { states: Map<string, CrossCheckCase>; summary: CrossCheckSummary } {
  const states = new Map<string, CrossCheckCase>();
  const summary: CrossCheckSummary = { status: run.status, agreed: 0, pending: 0, notChecked: 0 };
  for (const key of stableKeys) {
    const state: CrossCheckCase = (run.status === 'done' ? run.result.perCase.get(key) : undefined) ?? { state: 'not_checked', checkOutput: null };
    states.set(key, state);
    if (state.state === 'agreed') summary.agreed += 1;
    else if (state.state === 'pending') summary.pending += 1;
    else summary.notChecked += 1;
  }
  return { states, summary };
}

/**
 * Hai đáp án bất đồng ở ĐA SỐ ca: nhiều khả năng một trong hai sai từ gốc. Dừng lượt sinh bằng 422 kèm tối đa
 * `MAX_MISMATCHES_SHOWN` mẫu (cắt ngắn); không ghi gói và không đoán đáp án nào đúng.
 */
export function disagreementError(candidates: CrossCheckCandidate[], result: CrossCheckResult): UnprocessableEntityException {
  const byKey = new Map(candidates.map((c) => [c.key, c]));
  const mismatches: { input: string; expected: string; actual: string }[] = [];
  for (const [key, one] of result.perCase) {
    const cand = byKey.get(key);
    if (one.state !== 'pending' || !cand || mismatches.length >= MAX_MISMATCHES_SHOWN) continue;
    mismatches.push({ input: clip(cand.input), expected: clip(cand.mainOutput), actual: clip(one.checkOutput ?? '') });
  }
  return new UnprocessableEntityException({
    message:
      `Hai đáp án độc lập bất đồng ở ${result.pending}/${result.agreed + result.pending} ca đã đối chiếu — nhiều khả năng một trong hai sai từ gốc. ` +
      'Hệ thống không đoán đáp án nào đúng và không ghi gói: hãy xem các mẫu (expected là đáp án chính, actual là đáp án kiểm), kiểm tra đề rồi sinh lại hoặc tự tạo gói test.',
    mismatches,
  });
}
