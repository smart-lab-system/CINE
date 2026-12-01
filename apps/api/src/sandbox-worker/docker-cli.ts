import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface CliResult {
  code: number;
  stdout: Buffer;
  stderr: string;
  stdoutTruncated: boolean;
  wallTimedOut: boolean;
  /** Thời gian đo từ NGOÀI, quanh cả lời gọi CLI. */
  ns: bigint;
}

export interface CliOptions {
  stdin?: Buffer;
  maxStdoutBytes: number;
  wallMs: number;
  /** Gọi đúng một lần khi stdout chạm trần — người gọi giết container ở đây. */
  onStdoutCap?: () => void;
}

export interface DockerCli {
  run(args: string[], opts: CliOptions): Promise<CliResult>;
}

export class DockerUnavailableError extends Error {
  constructor(detail: string) {
    super(
      `không gọi được docker: ${detail} - bật Docker Desktop, kiểm tra PATH, hoặc set DOCKER_BIN; rồi khởi động lại API`,
    );
    this.name = 'DockerUnavailableError';
  }
}

const MAX_STDERR = 64 * 1024;

const WIN_DOCKER_CANDIDATES = [
  'C:/Program Files/Docker/Docker/resources/bin/docker.exe',
  'C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe',
  'C:/Program Files (x86)/Docker/Docker/resources/bin/docker.exe',
  'C:\\Program Files (x86)\\Docker\\Docker\\resources\\bin\\docker.exe',
] as const;

/**
 * Terminal Cursor / process Nest đôi khi không kế thừa PATH có Docker.
 * Ưu tiên `DOCKER_BIN` (nếu file tồn tại), rồi đường cài Docker Desktop.
 * Trên Windows không trả về chữ `docker` trần (dễ ENOENT / buildx tự gọi lại).
 */
export function resolveDockerBin(): string {
  // .env quoted: `\resources` bị dotenv biến `\r` thành CR - chỉ nhận path còn tồn tại.
  const fromEnv = process.env.DOCKER_BIN?.trim().replace(/^["']|["']$/g, '');
  if (fromEnv && existsSync(fromEnv)) return fromEnv;

  if (process.platform === 'win32') {
    const programFiles = process.env.ProgramFiles ?? 'C:\\Program Files';
    const programFilesX86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
    const candidates = [
      join(programFiles, 'Docker', 'Docker', 'resources', 'bin', 'docker.exe'),
      join(programFilesX86, 'Docker', 'Docker', 'resources', 'bin', 'docker.exe'),
      ...WIN_DOCKER_CANDIDATES,
    ];
    for (const candidate of candidates) {
      if (existsSync(candidate)) return candidate;
    }
    throw new DockerUnavailableError(
      'không tìm thấy docker.exe (Docker Desktop). Cài Desktop hoặc set DOCKER_BIN',
    );
  }

  return 'docker';
}

/** Thư mục chứa docker.exe - cần có trên PATH khi CLI tự gọi lại `docker` (buildx). */
export function dockerBinDir(bin = resolveDockerBin()): string | null {
  if (!bin.includes('/') && !bin.includes('\\')) return null;
  const dir = dirname(bin);
  return existsSync(dir) ? dir : null;
}

function spawnEnv(bin: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  const dir = dockerBinDir(bin);
  if (dir) {
    const cur = env.PATH ?? env.Path ?? '';
    if (!cur.toLowerCase().includes(dir.toLowerCase())) {
      env.PATH = `${dir}${process.platform === 'win32' ? ';' : ':'}${cur}`;
    }
    env.DOCKER_BIN = bin;
  }
  return env;
}

/**
 * Gọi Docker CLI. Giết tiến trình CLI khi quá trần thời gian KHÔNG giết
 * container — người gọi luôn `docker rm -f` trong `finally`.
 */
export function spawnCli(bin?: string): DockerCli {
  return {
    run(args, opts) {
      return new Promise((resolve, reject) => {
        let exe: string;
        try {
          exe = bin ?? resolveDockerBin();
        } catch (e) {
          reject(e instanceof Error ? e : new Error(String(e)));
          return;
        }

        const started = process.hrtime.bigint();
        const child = spawn(exe, args, {
          windowsHide: true,
          env: spawnEnv(exe),
        });
        const chunks: Buffer[] = [];
        let size = 0;
        let truncated = false;
        let stderr = '';
        let timedOut = false;

        const timer = setTimeout(() => {
          timedOut = true;
          child.kill('SIGKILL');
        }, opts.wallMs);

        child.stdout.on('data', (d: Buffer) => {
          if (truncated) return;
          const room = opts.maxStdoutBytes - size;
          if (d.length > room) {
            chunks.push(d.subarray(0, room));
            size += room;
            truncated = true;
            opts.onStdoutCap?.();
            return;
          }
          chunks.push(d);
          size += d.length;
        });
        child.stderr.on('data', (d: Buffer) => {
          if (stderr.length < MAX_STDERR) stderr += d.toString('utf8').slice(0, MAX_STDERR - stderr.length);
        });
        // Bài đóng stdin sớm là chuyện bình thường, không phải lỗi của lời gọi.
        child.stdin.on('error', () => undefined);
        child.on('error', (error) => {
          clearTimeout(timer);
          reject(new DockerUnavailableError(`${error.message} (bin=${exe})`));
        });
        child.on('close', (code) => {
          clearTimeout(timer);
          resolve({
            code: code ?? -1,
            stdout: Buffer.concat(chunks),
            stderr,
            stdoutTruncated: truncated,
            wallTimedOut: timedOut,
            ns: process.hrtime.bigint() - started,
          });
        });

        if (opts.stdin) child.stdin.end(opts.stdin);
        else child.stdin.end();
      });
    },
  };
}
