import { randomBytes } from 'node:crypto';
import { chmod, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { CompileInfo, cppCompileFlags, JavaHarness, LimitHit, Limits, ProgramSpec, SandboxLanguage } from '../sandbox/contract';
import { classifyExit, isDockerFailure, RunOutcome } from './classify';
import { Mount, Runtime, runArgs, timeoutCommand } from './docker-args';
import { DockerCli } from './docker-cli';
import { FetchPolicy, materialize } from './fetch-files';

const MiB = 1024 * 1024;
export const COMPILE_MS = 60_000;
/** Docker phải trả lời trong trần của ca cộng khoảng này; không thì là lỗi hạ tầng. */
export const DOCKER_SLACK_MS = 20_000;

/** Lỗi không chứng minh được là của bài → job `unavailable` (spec §4.4). */
export class InfraError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InfraError';
  }
}

export interface RunnerEnv {
  docker: DockerCli;
  runtime: Runtime;
  images: Record<SandboxLanguage, string>;
  fetchPolicy: FetchPolicy;
  /** Gọi khi `docker rm -f` hỏng: container có thể còn chạy trên lõi của khe (review I4). */
  onLeak?: (name: string) => void;
}

export const DRIVER_FILE: Record<SandboxLanguage, string> = {
  cpp: '__cine_driver.cpp',
  python: '__cine_driver.py',
  // Java không có driver: bộ chạy gọi hàm là harness trong image (spec C). Tên này không bao giờ được ghi.
  java: '__cine_harness.java',
};

export function containerName(): string {
  return `cine-${randomBytes(6).toString('hex')}`;
}

/**
 * `docker rm -f` trả 0 cả khi container không còn — nên mã khác 0 (hay docker
 * treo) là container có thể CÒN, và người gọi phải biết (review I4).
 */
export async function removeContainer(env: Pick<RunnerEnv, 'docker' | 'onLeak'>, name: string): Promise<void> {
  const r = await env.docker.run(['rm', '-f', name], { maxStdoutBytes: 1_024, wallMs: 30_000 }).catch(() => null);
  if (!r || r.code !== 0) env.onLeak?.(name);
}

/** Tiền tố `mkdtemp` của thư mục job — chỉ những thư mục này bị dọn lúc khởi động. */
const JOB_DIR = /^(exec|measure)-/;

/**
 * Lúc khởi động: xoá container sót của lần chạy trước (crash, systemd giết giữa
 * job, `rm` hỏng) và thư mục job cũ. Container đo sót chạy `sleep infinity` trên
 * đúng cpuset của khe, có khi kèm tiến trình nền đốt CPU (review I4). Không xoá
 * được thì cảnh báo, không nổ: job đo tự kiểm khe của nó trước khi đo.
 */
export async function cleanupLeftovers(docker: DockerCli, workRoot: string, log: (line: string) => void): Promise<void> {
  const r = await docker.run(['ps', '-aq', '--filter', 'label=cine.sandbox=1'], { maxStdoutBytes: 1_024 * 1_024, wallMs: 30_000 });
  if (r.code !== 0) {
    log(`CẢNH BÁO: không liệt kê được container sót: ${r.stderr.slice(0, 300)}`);
  } else {
    const ids = r.stdout.toString('utf8').split('\n').map((s) => s.trim()).filter(Boolean);
    const failed: string[] = [];
    for (const id of ids) await removeContainer({ docker, onLeak: (n) => failed.push(n) }, id);
    if (ids.length > 0) log(`dọn ${ids.length - failed.length}/${ids.length} container sót từ lần chạy trước`);
    if (failed.length > 0) log(`CẢNH BÁO: không xoá được container sót ${failed.join(', ')} — job đo tự kiểm khe trước khi đo`);
  }
  const names = await readdir(workRoot).catch(() => [] as string[]);
  for (const name of names.filter((n) => JOB_DIR.test(n))) await rm(join(workRoot, name), { recursive: true, force: true });
}

interface ContainerState {
  oomKilled: boolean;
  /** Container đã thật sự chạy (StartedAt khác mốc 0001-01-01 của Docker). */
  started: boolean;
  exitCode: number | null;
  error: string;
}

async function inspectState(docker: DockerCli, name: string): Promise<ContainerState> {
  const r = await docker.run(
    ['inspect', '--format', '{{.State.OOMKilled}}|{{.State.StartedAt}}|{{.State.ExitCode}}|{{.State.Error}}', name],
    { maxStdoutBytes: 4_096, wallMs: 30_000 },
  );
  const [oom = '', startedAt = '', exit = '', ...rest] = r.code === 0 ? r.stdout.toString('utf8').trim().split('|') : [];
  return {
    oomKilled: oom === 'true',
    started: startedAt !== '' && !startedAt.startsWith('0001-'),
    exitCode: exit === '' ? null : Number(exit),
    error: rest.join('|'),
  };
}

/**
 * Ghi mã của MỘT chương trình ra `dir`. Chỉ mã bài và driver — không bao giờ
 * input hay output mong đợi của ca nào (spec §3.5 luật 4).
 */
export async function writeProgram(
  dir: string,
  language: SandboxLanguage,
  program: ProgramSpec,
  policy: FetchPolicy,
): Promise<{ entry: string }> {
  await mkdir(dir, { recursive: true });
  await chmod(dir, 0o755);
  // chmod TƯỜNG MINH sau mỗi lần tạo: `mode` của mkdir/writeFile bị umask cắt, và
  // worker chạy dưới umask 077 thì uid của bài không đọc được file nào — mọi
  // bài ra compile_error "Permission denied" (review I9).
  const ensureDir = async (target: string) => {
    const parts = relative(dir, target).split(sep).filter(Boolean);
    let cur = dir;
    for (const part of parts) {
      cur = join(cur, part);
      await mkdir(cur, { recursive: true });
      await chmod(cur, 0o755);
    }
  };
  const put = async (target: string, bytes: Buffer) => {
    await writeFile(target, bytes);
    await chmod(target, 0o644);
  };
  for (const file of program.files) {
    const target = join(dir, ...file.path.split('/'));
    await ensureDir(dirname(target));
    await put(target, await materialize(file.ref, policy));
  }
  if (program.driver) {
    await put(join(dir, DRIVER_FILE[language]), await materialize(program.driver, policy));
  }
  if (language === 'cpp') return { entry: 'a.out' };
  // Java: bộ chạy gọi hàm đọc phương thức từ harness; không có entry (spec C).
  if (language === 'java') return { entry: program.harness?.method ?? '' };
  if (program.driver) return { entry: DRIVER_FILE.python };
  const entry = program.entry!;
  if (!program.files.some((f) => f.path === entry)) {
    throw new InfraError(`entry ${entry} không có trong bài nộp — job dựng sai`);
  }
  return { entry };
}

/**
 * C++: g++ vào `outDir/a.out`. Python: chỉ parse (`check_syntax.py`) — thư mục
 * bài chỉ đọc nên không ghi được .pyc, và cũng không cần.
 *
 * Tên file đã qua `safePath` của hợp đồng (không khoảng trắng, không ký tự
 * shell), nên `sh -c` với `$(find …)` ở đây không tách sai được.
 */
export async function compile(
  env: RunnerEnv,
  p: {
    language: SandboxLanguage;
    srcDir: string;
    outDir: string;
    sanitize: boolean;
    cpuset: string | null;
    labels?: Record<string, string>;
  },
): Promise<CompileInfo> {
  const started = Date.now();
  const name = containerName();
  let script: string;
  const mounts: Mount[] = [{ source: p.srcDir, target: '/src', readonly: true }];
  if (p.language === 'cpp') {
    await mkdir(p.outDir, { recursive: true });
    // uid của bài trong container phải ghi được a.out vào đây (Review Focus 5).
    await chmod(p.outDir, 0o777);
    mounts.push({ source: p.outDir, target: '/out', readonly: false });
    const flags = cppCompileFlags(p.sanitize);
    script = `g++ ${flags.join(' ')} -I/src -o /out/a.out $(find /src -name '*.cpp' | sort)`;
  } else if (p.language === 'java') {
    // Biên dịch bằng JDK 17 (khớp image), ghi vào /out như cpp; classpath có bộ chạy và lớp phụ trong /opt/cine.
    await mkdir(p.outDir, { recursive: true });
    await chmod(p.outDir, 0o777);
    mounts.push({ source: p.outDir, target: '/out', readonly: false });
    script = `javac --release 17 -encoding UTF-8 -proc:none -d /out -cp /opt/cine $(find /src -name '*.java' | sort)`;
  } else {
    script = "find /src -name '*.py' | sort | xargs -r python3 /opt/cine/check_syntax.py";
  }
  const args = runArgs({
    name,
    image: env.images[p.language],
    hardening: {
      runtime: env.runtime,
      cpuset: p.cpuset,
      cpus: 1,
      memoryMb: 1_536,
      pids: 128,
      fsizeBytes: 256 * MiB,
      labels: p.labels,
    },
    mounts,
    env: {},
    interactive: false,
    detach: false,
    command: timeoutCommand(COMPILE_MS, ['sh', '-c', script]),
  });
  try {
    const r = await env.docker.run(args, { maxStdoutBytes: 64 * 1_024, wallMs: COMPILE_MS + DOCKER_SLACK_MS });
    if (r.wallTimedOut) throw new InfraError('docker không trả lời trong hạn biên dịch');
    if (isDockerFailure(r.code, r.stderr)) throw new InfraError(`docker lỗi khi biên dịch: ${r.stderr.slice(0, 300)}`);
    const log = r.code === 124 ? 'biên dịch quá 60 giây' : `${r.stdout.toString('utf8')}${r.stderr}`;
    return { ok: r.code === 0, log: log.slice(0, 16_384), ms: Date.now() - started };
  } finally {
    await removeContainer(env, name);
  }
}

/**
 * Cờ JVM của bài Java (spec C). Không PerfData: container không có /tmp ghi được cho hsperfdata.
 * Chốt theo đo ngày 2026-12-02 (docs/rehearsals/2026-12-02-java-limits.md): MaxRAMPercentage 60 giữ heap ~307 MB trong
 * container 512 MB, đỉnh RSS khi cấp phát tới OOM 333 MB; 50 và 75 đã đo nhưng không đổi kết luận cho ca hợp lệ.
 * Đổi có chủ đích: sửa test trong programs.spec.ts và ghi bản đo mới.
 */
export const JVM_FLAGS = ['-XX:+UseSerialGC', '-XX:-UsePerfData', '-XX:MaxRAMPercentage=60', '-Xshare:auto'];

/** Lệnh chạy một ca trong container: cpp chạy a.out, python chạy cine_run.py, Java chạy CineHarness (spec C). */
function targetOf(p: { language: SandboxLanguage; entry: string; harness?: JavaHarness }): string[] {
  if (p.language === 'cpp') return ['/work/a.out'];
  if (p.language === 'java') {
    if (!p.harness) throw new InfraError('job java thiếu harness gọi hàm — đường chấm Java cần gói test có harness');
    return ['java', ...JVM_FLAGS, '-cp', '/work:/opt/cine', 'CineHarness', '/work', p.harness.method,
      ...(p.harness.listOutput === 'lines' ? ['--lines'] : [])];
  }
  return ['python3', '/opt/cine/cine_run.py', `/work/${p.entry}`];
}

/**
 * Chạy MỘT ca trong một container MỚI (spec §3.5 luật 5). Input qua stdin,
 * không bao giờ qua mount. Trần thời gian đặt trong container (`timeout`);
 * trần của worker chỉ bắt docker treo.
 */
export async function runCase(
  env: RunnerEnv,
  p: {
    language: SandboxLanguage;
    workDir: string;
    entry: string;
    stdin: Buffer;
    limits: Limits;
    sanitize: boolean;
    cpuset: string | null;
    /** Chỉ Java: bộ chạy gọi hàm lấy từ gói test (spec C). */
    harness?: JavaHarness;
  },
): Promise<{ status: RunOutcome; stdout: Buffer; ms: number; limitsHit: LimitHit[] }> {
  const name = containerName();
  // ASan ăn RAM gấp 2–3 lần (§3.5): lượt có sanitizer có trần riêng.
  const memoryMb = p.sanitize ? Math.min(p.limits.memoryMb * 3, 2_048) : p.limits.memoryMb;
  const target = targetOf(p);
  const args = runArgs({
    name,
    image: env.images[p.language],
    hardening: { runtime: env.runtime, cpuset: p.cpuset, cpus: 1, memoryMb, pids: p.limits.pids, fsizeBytes: 64 * MiB },
    mounts: [{ source: p.workDir, target: '/work', readonly: true }],
    env: { ASAN_OPTIONS: 'detect_leaks=0', UBSAN_OPTIONS: 'print_stacktrace=0' },
    interactive: true,
    detach: false,
    command: timeoutCommand(p.limits.wallMsPerCase, target),
  });
  try {
    const r = await env.docker.run(args, {
      stdin: p.stdin,
      maxStdoutBytes: p.limits.outputBytes,
      wallMs: p.limits.wallMsPerCase + DOCKER_SLACK_MS,
      onStdoutCap: () => void env.docker.run(['kill', name], { maxStdoutBytes: 64, wallMs: 30_000 }).catch(() => undefined),
    });
    if (r.wallTimedOut) throw new InfraError('docker không trả lời trong hạn của ca');
    const state = await inspectState(env.docker, name);
    // stderr lẫn stderr của bài: bài tự in "Error response from daemon" rồi thoát
    // 125 thì vẫn là mã của BÀI nếu container đã chạy, runtime không báo lỗi, và mã
    // thoát khớp (review I1). Không có bằng chứng đó mới là lỗi hạ tầng.
    const bySubmission = state.started && state.error === '' && state.exitCode === r.code;
    if (isDockerFailure(r.code, r.stderr) && !bySubmission) {
      throw new InfraError(`docker lỗi: ${r.stderr.slice(0, 300)}`);
    }
    const ms = Number(r.ns / 1_000_000n);
    const c = classifyExit({
      exitCode: r.code,
      oomKilled: state.oomKilled,
      outputTruncated: r.stdoutTruncated,
      language: p.language,
      elapsedMs: ms,
      wallMs: p.limits.wallMsPerCase,
    });
    return { ...c, stdout: r.stdout, ms };
  } finally {
    await removeContainer(env, name);
  }
}
