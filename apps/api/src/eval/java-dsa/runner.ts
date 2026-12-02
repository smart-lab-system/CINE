import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildExecRequest, RunnableCase } from '../../grading/test-bundle/run-source';
import { ExecResult, JAVA_LIMITS, SANDBOX_CONTRACT_VERSION } from '../../sandbox/contract';
import { spawnCli } from '../../sandbox-worker/docker-cli';
import { handleExec, WorkerDeps } from '../../sandbox-worker/handle-exec';

export { JAVA_LIMITS };

/**
 * Chạy bài Java qua worker THẬT (Docker + image cine-sandbox-java:1). Giới hạn lấy từ `sandbox/contract.ts` (Task 12).
 * Ngân sách của một job eval; đây là ngân sách của bộ chạy eval, không phải trần sản phẩm (trần sản phẩm là JAVA_MAX_CASES_PER_JOB).
 */
export const JAVA_JOB_BUDGET_MS = 600_000;

export function workerDeps(): WorkerDeps {
  const workRoot = join(tmpdir(), 'cine-java-dsa');
  mkdirSync(workRoot, { recursive: true });
  return {
    runner: {
      docker: spawnCli(),
      runtime: 'runc',
      images: { cpp: 'cine-sandbox-cpp:1', python: 'cine-sandbox-python:1', java: 'cine-sandbox-java:1' },
      fetchPolicy: { allowedHosts: [], allowHttp: false, maxBytes: 64 * 1024 * 1024 },
    },
    host: {
      hostname: 'eval', cpuModel: 'eval', cpuCount: 1, kernel: 'eval', runtime: 'runc',
      dockerVersion: 'eval', images: {}, workerVersion: 'eval',
    },
    workRoot,
  };
}

export interface RunCaseSpec {
  name: string;
  group: string | null;
  stdin: string;
  expected: string | null;
}

/** Một lượt chạy: nguồn đáp án/bài + danh sách ca. `expected` null = chỉ lấy đầu ra (dùng khi sinh đáp án). */
export async function runJava(deps: WorkerDeps, source: string, method: string, cases: RunCaseSpec[]): Promise<ExecResult> {
  const runnable: RunnableCase[] = cases.map((c) => ({ name: c.name, group: c.group, input: c.stdin, expected: c.expected }));
  const req = buildExecRequest('java', source, runnable, JAVA_JOB_BUDGET_MS, { kind: 'java_function', method, listOutput: 'json' });
  // `req` đã mang JAVA_LIMITS (buildExecRequest): không khai lại ở đây để chỉ có một nguồn.
  return handleExec({ contract: SANDBOX_CONTRACT_VERSION, kind: 'exec', jobId: randomUUID(), ...req }, deps, null);
}
