import { HttpException, Logger, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { SandboxPort } from '../../grading/investigator/tools';
import { TestRunStatus } from '../../grading/entities/grading-test-run.entity';
import { buildExecRequest } from '../../grading/test-bundle/run-source';
import type { FinishRun } from '../../grading/test-bundle/test-run.store';
import { ExecResult, JavaHarness, SandboxLanguage } from '../../sandbox/contract';

/**
 * Chạy sandbox cho đường sinh gói test: kiểm worker còn sống TRƯỚC khi tốn một lời gọi model, và chạy đáp án CHÍNH sao cho
 * không dùng được thì đóng dòng chạy bằng đúng kết cục. Tách khỏi `RulerGenerateService` (giữ file đó dưới 500 dòng); không DB.
 */

/** Job nhỏ để biết worker còn sống TRƯỚC khi tốn một lời gọi model. */
const PREFLIGHT_BUDGET_MS = 10_000;
const PREFLIGHT_CASE = 'preflight';
// Java: preflight gọi `probe()` (không đối số) qua bộ chạy gọi hàm, nên ca có đối số `[]`.
const PREFLIGHT_CODE: Record<SandboxLanguage, string> = {
  cpp: 'int main() { return 0; }\n',
  python: 'pass\n',
  java: 'class Solution { public int probe() { return 0; } }\n',
};
const PREFLIGHT_INPUT: Record<SandboxLanguage, string> = { cpp: '', python: '', java: '[]' };
const COMPILE_LOG_CHARS = 1_024;

/** Bộ chạy gọi hàm chỉ có với Java. `null` cho cpp, python, và cho Java chưa có tên phương thức (đã chặn trước khi gọi). */
export function harnessOf(language: SandboxLanguage, method: string | null): JavaHarness | null {
  if (language !== 'java' || method === null) return null;
  return { kind: 'java_function', method, listOutput: 'json' };
}

/** Worker còn trả lời không? Dừng bằng 503 TRƯỚC khi tốn một lời gọi model. */
export async function liveSandbox(sandbox: SandboxPort | null | undefined, language: SandboxLanguage, logger: Logger): Promise<SandboxPort> {
  if (!sandbox) {
    throw new ServiceUnavailableException('Máy chạy bài chưa được cấu hình trên máy chủ này — chưa sinh được gói test.');
  }
  let result: ExecResult;
  try {
    result = await sandbox.exec(
      buildExecRequest(
        language,
        PREFLIGHT_CODE[language],
        [{ name: PREFLIGHT_CASE, group: null, input: PREFLIGHT_INPUT[language], expected: null }],
        PREFLIGHT_BUDGET_MS,
        harnessOf(language, 'probe'),
      ),
    );
  } catch (error) {
    logger.warn(`preflight sandbox ném lỗi: ${String(error)}`);
    throw new ServiceUnavailableException('Máy chạy bài không phản hồi — thử lại sau.');
  }
  if (result.unavailable !== null || (result.compile && !result.compile.ok)) {
    throw new ServiceUnavailableException('Máy chạy bài không phản hồi — thử lại sau.');
  }
  return sandbox;
}

/**
 * Một lượt chạy đáp án chính. Không dùng được thì đóng dòng chạy bằng đúng kết cục và dừng: worker mất → 503, hết ngân sách →
 * 503, không biên dịch → 422 kèm log. Không bao giờ ghi một output rỗng thay cho "không chạy được".
 */
export async function execOrStop(
  sandbox: SandboxPort,
  request: ReturnType<typeof buildExecRequest>,
  stop: (status: TestRunStatus, error: HttpException, extra?: FinishRun) => Promise<never>,
  logger: Logger,
): Promise<ExecResult> {
  let result: ExecResult;
  try {
    result = await sandbox.exec(request);
  } catch (error) {
    logger.error(`lượt chạy đáp án hỏng bất ngờ: ${String(error)}`);
    return stop('aborted', new ServiceUnavailableException('Máy chạy bài gặp lỗi khi chạy đáp án — thử lại sau.'));
  }
  if (result.unavailable !== null) {
    return stop('unavailable', new ServiceUnavailableException('Máy chạy bài không phản hồi — thử lại sau.'), { host: result.host ? { ...result.host } : null });
  }
  if (result.compile && !result.compile.ok) {
    return stop(
      'compile_error',
      new UnprocessableEntityException({ message: 'Đáp án không biên dịch được — không ghi gói test.', compileLog: result.compile.log.slice(0, COMPILE_LOG_CHARS) }),
      { host: result.host ? { ...result.host } : null },
    );
  }
  if (result.aborted !== null) {
    return stop('aborted', new ServiceUnavailableException('Chạy đáp án hết ngân sách thời gian — không ghi gói test; thử lại hoặc giảm số ca.'), {
      host: result.host ? { ...result.host } : null,
    });
  }
  return result;
}
