import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JAVA_LIMITS, JAVA_MAX_CASES_PER_JOB, JAVA_MEMORY_MB, JAVA_PIDS, JAVA_WALL_MS_PER_CASE } from '../sandbox/contract';
import { cleanupLeftovers, compile, JVM_FLAGS, runCase } from './programs';
import { FakeDocker, isCase, isPs } from './testing/fake-docker';

/**
 * Khoá các giá trị Java đã chốt theo đo (Task 12, 2026-12-02). Đổi một giá trị phải sửa test này có chủ đích và ghi bản
 * đo mới vào docs/rehearsals/2026-12-02-java-limits.md; test này không đo gì, chỉ giữ con số.
 */
describe('giới hạn Java đã chốt theo đo (Task 12)', () => {
  it('JVM_FLAGS giữ nguyên bộ đã đo: SerialGC, không PerfData, MaxRAMPercentage 60, Xshare auto', () => {
    expect(JVM_FLAGS).toEqual(['-XX:+UseSerialGC', '-XX:-UsePerfData', '-XX:MaxRAMPercentage=60', '-Xshare:auto']);
  });

  it('JAVA_LIMITS = 6 000 ms mỗi ca, 512 MB, 64 pids, 4 MiB đầu ra', () => {
    expect(JAVA_WALL_MS_PER_CASE).toBe(6_000);
    expect(JAVA_MEMORY_MB).toBe(512);
    expect(JAVA_PIDS).toBe(64);
    expect(JAVA_LIMITS).toEqual({ wallMsPerCase: 6_000, memoryMb: 512, pids: 64, outputBytes: 4 * 1024 * 1024 });
  });

  it('JAVA_MAX_CASES_PER_JOB = 40 và không vượt trần hợp đồng 200 ca một job', () => {
    expect(JAVA_MAX_CASES_PER_JOB).toBe(40);
    expect(JAVA_MAX_CASES_PER_JOB).toBeLessThanOrEqual(200);
  });
});

describe('cleanupLeftovers — review I4', () => {
  it('xoá mọi container mang nhãn cine.sandbox=1 và thư mục job cũ; không đụng thứ khác trong workRoot', async () => {
    const root = mkdtempSync(join(tmpdir(), 'leftovers-'));
    mkdirSync(join(root, 'exec-abc'));
    writeFileSync(join(root, 'exec-abc', 'main.cpp'), 'x');
    mkdirSync(join(root, 'measure-def'));
    writeFileSync(join(root, 'cua-nguoi-khac.txt'), 'giữ nguyên');
    const docker = new FakeDocker([(c) => (isPs(c) ? { stdout: Buffer.from('c1\nc2\n') } : undefined)]);
    const logs: string[] = [];
    await cleanupLeftovers(docker, root, (l) => logs.push(l));
    expect(docker.calls.find(isPs)!.args.join(' ')).toContain('label=cine.sandbox=1');
    const removed = docker.calls.filter((c) => c.args[0] === 'rm').flatMap((c) => c.args.slice(2));
    expect(removed.sort()).toEqual(['c1', 'c2']);
    expect(readdirSync(root)).toEqual(['cua-nguoi-khac.txt']);
    expect(logs.join(' ')).toMatch(/2 container/);
  });

  it('không xoá được container sót → cảnh báo, không nổ (khe đo tự kiểm lại trước mỗi job)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'leftovers-'));
    const docker = new FakeDocker([
      (c) => (isPs(c) ? { stdout: Buffer.from('c1\n') } : undefined),
      (c) => (c.args[0] === 'rm' ? { code: 1, stderr: 'Error response from daemon: busy' } : undefined),
    ]);
    const logs: string[] = [];
    await cleanupLeftovers(docker, root, (l) => logs.push(l));
    expect(logs.join(' ')).toMatch(/CẢNH BÁO.*c1/);
  });
});

const javaEnv = (docker: FakeDocker) => ({
  docker, runtime: 'runc' as const,
  images: { cpp: 'cpp-img', python: 'py-img', java: 'java-img' },
  fetchPolicy: { allowedHosts: [], allowHttp: false, maxBytes: 1_000_000 },
});
const javaLimits = { wallMsPerCase: 2_000, memoryMb: 512, pids: 64, outputBytes: 4_194_304 };

describe('Java — biên dịch và chạy qua CineHarness (spec C)', () => {
  it('biên dịch bằng javac --release 17, -proc:none, ghi vào /out, classpath /opt/cine', async () => {
    const root = mkdtempSync(join(tmpdir(), 'jc-'));
    const src = join(root, 'src');
    mkdirSync(src);
    writeFileSync(join(src, 'Solution.java'), 'class Solution {}');
    const docker = new FakeDocker([]);
    const r = await compile(javaEnv(docker), { language: 'java', srcDir: src, outDir: join(root, 'bin'), sanitize: false, cpuset: null });
    expect(r.ok).toBe(true);
    const text = docker.calls[0].args.join(' ');
    expect(text).toContain('javac --release 17');
    expect(text).toContain('-proc:none');
    expect(text).toContain('-d /out');
    expect(text).toContain('-cp /opt/cine');
    expect(text).not.toContain('check_syntax');
  });

  it('chạy CineHarness với thư mục bài, tên phương thức, cờ JVM; ca được đưa qua stdin', async () => {
    const docker = new FakeDocker([(c) => (isCase(c) ? { stdout: Buffer.from('[0,1]\n') } : undefined)]);
    const out = await runCase(javaEnv(docker), {
      language: 'java', workDir: join(tmpdir(), 'bin-x'), entry: '', stdin: Buffer.from('[[2,7],9]'), limits: javaLimits,
      sanitize: false, cpuset: null,
      harness: { kind: 'java_function', method: 'twoSum', listOutput: 'json' },
    });
    expect(out.status).toBe('ran');
    const text = docker.calls.find(isCase)!.args.join(' ');
    expect(text).toContain('CineHarness /work twoSum');
    expect(text).toContain('-cp /work:/opt/cine');
    expect(text).toContain('-XX:-UsePerfData');
  });

  it('job java không có harness khi chạy → lỗi hạ tầng (không chạy bừa)', async () => {
    const docker = new FakeDocker([]);
    await expect(
      runCase(javaEnv(docker), {
        language: 'java', workDir: join(tmpdir(), 'bin-y'), entry: '', stdin: Buffer.from('[]'), limits: javaLimits,
        sanitize: false, cpuset: null,
      }),
    ).rejects.toThrow(/harness/);
  });
});
