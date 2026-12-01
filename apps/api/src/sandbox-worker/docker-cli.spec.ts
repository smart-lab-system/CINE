import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DockerUnavailableError, resolveDockerBin, spawnCli } from './docker-cli';

const node = spawnCli(process.execPath);

describe('resolveDockerBin', () => {
  const prev = process.env.DOCKER_BIN;

  afterEach(() => {
    if (prev === undefined) delete process.env.DOCKER_BIN;
    else process.env.DOCKER_BIN = prev;
  });

  it('ưu tiên DOCKER_BIN khi path tồn tại', () => {
    process.env.DOCKER_BIN = process.execPath;
    expect(resolveDockerBin()).toBe(process.execPath);
  });

  it('bỏ DOCKER_BIN hỏng (vd. dotenv nuốt \\r) rồi tìm Docker Desktop', () => {
    process.env.DOCKER_BIN = 'C:\\Program Files\\Docker\\Docker\resources\\bin\\docker.exe';
    if (process.platform !== 'win32') return;
    const expected = join(
      process.env.ProgramFiles ?? 'C:\\Program Files',
      'Docker',
      'Docker',
      'resources',
      'bin',
      'docker.exe',
    );
    if (existsSync(expected)) {
      expect(resolveDockerBin()).toBe(expected);
    }
  });

  it('trên Windows tìm docker.exe Docker Desktop nếu có', () => {
    delete process.env.DOCKER_BIN;
    if (process.platform !== 'win32') return;
    const expected = join(
      process.env.ProgramFiles ?? 'C:\\Program Files',
      'Docker',
      'Docker',
      'resources',
      'bin',
      'docker.exe',
    );
    if (existsSync(expected)) {
      expect(resolveDockerBin()).toBe(expected);
    } else {
      expect(() => resolveDockerBin()).toThrow(/không tìm thấy docker\.exe/);
    }
  });
});

describe('spawnCli', () => {
  it('chuyển stdin vào, lấy stdout và mã thoát ra', async () => {
    const r = await node.run(['-e', 'process.stdin.pipe(process.stdout)'], {
      stdin: Buffer.from('xin chào'), maxStdoutBytes: 1_000, wallMs: 10_000,
    });
    expect(r.code).toBe(0);
    expect(r.stdout.toString()).toBe('xin chào');
    expect(r.ns > 0n).toBe(true);
  });

  it('vượt trần stdout → cắt, báo truncated, gọi onStdoutCap đúng một lần', async () => {
    const onCap = jest.fn();
    const r = await node.run(['-e', 'process.stdout.write("x".repeat(100000))'], {
      maxStdoutBytes: 1_000, wallMs: 10_000, onStdoutCap: onCap,
    });
    expect(r.stdoutTruncated).toBe(true);
    expect(r.stdout.length).toBe(1_000);
    expect(onCap).toHaveBeenCalledTimes(1);
  });

  it('quá trần thời gian → giết tiến trình, báo wallTimedOut', async () => {
    const r = await node.run(['-e', 'setTimeout(() => {}, 60000)'], { maxStdoutBytes: 10, wallMs: 300 });
    expect(r.wallTimedOut).toBe(true);
  });

  it('bài đóng stdin sớm không làm hỏng lời gọi (EPIPE)', async () => {
    const r = await node.run(['-e', 'process.exit(3)'], {
      stdin: Buffer.alloc(5_000_000, 97), maxStdoutBytes: 10, wallMs: 10_000,
    });
    expect(r.code).toBe(3);
  });

  it('không có binary docker → DockerUnavailableError', async () => {
    await expect(
      spawnCli('docker-khong-ton-tai-xyz').run(['version'], { maxStdoutBytes: 10, wallMs: 1_000 }),
    ).rejects.toThrow(DockerUnavailableError);
  });
});
