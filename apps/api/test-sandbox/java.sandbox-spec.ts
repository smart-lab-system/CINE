import { handleExec } from '../src/sandbox-worker/handle-exec';
import { execJobOf, inline, realDeps } from './helpers';

/**
 * Bẫy của bài Java qua bộ chạy gọi hàm CineHarness trên worker THẬT (spec C, Review Focus). Chạy bằng Docker và image
 * cine-sandbox-java:1. Giới hạn ca của Java tạm 6000 ms và 128 pids (JVM khởi động nguội); giá trị chốt ở Task 12.
 */
const deps = realDeps();
const HARNESS = { kind: 'java_function' as const, method: 'twoSum', listOutput: 'json' as const };
const LIMITS = { wallMsPerCase: 6_000, memoryMb: 512, pids: 128, outputBytes: 4 * 1024 * 1024 };
const ONE_CASE = [{ name: 'c1', group: 'co_ban', stdin: inline('[[2,7,11,15],9]'), expected: inline('[0,1]\n') }];

type JobCase = { name: string; group: string | null; stdin: ReturnType<typeof inline>; expected: ReturnType<typeof inline> | null };

function javaJob(source: string, method = 'twoSum', cases: JobCase[] = ONE_CASE, file = 'Solution.java') {
  return execJobOf({
    language: 'java',
    program: { files: [{ path: file, ref: inline(source) }], driver: null, entry: null, harness: { ...HARNESS, method } },
    cases,
    limits: LIMITS,
  });
}

describe('bẫy Java trên worker thật (spec C)', () => {
  it('J1 — lời giải đúng: ca pass, mã Java biên dịch được và harness gọi đúng hàm', async () => {
    const src = 'class Solution { static int[] twoSum(int[] nums, int target) { for (int i = 0; i < nums.length; i++) for (int j = i + 1; j < nums.length; j++) if (nums[i] + nums[j] == target) return new int[]{i, j}; return new int[]{-1, -1}; } }';
    const r = await handleExec(javaJob(src), deps, null);
    expect(r.unavailable).toBeNull();
    expect(r.compile?.ok).toBe(true);
    expect(r.cases[0].status).toBe('pass');
  }, 120_000);

  it('J2 — lỗi biên dịch: compile.ok = false, không ca nào chạy', async () => {
    const r = await handleExec(javaJob('class Solution { static int[] twoSum( { return null; } }'), deps, null);
    expect(r.compile?.ok).toBe(false);
    expect(r.cases).toEqual([]);
  }, 120_000);

  it('J3 — hình dạng sai: không có phương thức khớp (mã 88) → runtime_crash, không harness_error', async () => {
    const r = await handleExec(javaJob('class Solution { static int g(int x) { return x; } }'), deps, null);
    expect(r.cases[0].status).toBe('runtime_crash');
  }, 120_000);

  it('J4 — hai ứng viên cùng tên và số đối số trong hai lớp → lỗi của bài (88), không pass', async () => {
    const src = 'class A { static int[] twoSum(int[] a, int t) { return a; } } class B { static int[] twoSum(int[] a, int t) { return a; } }';
    const r = await handleExec(javaJob(src), deps, null);
    expect(r.cases[0].status).toBe('runtime_crash');
  }, 120_000);

  it('J5 — vòng lặp vô hạn → timeout trong giới hạn ca, không treo job', async () => {
    const r = await handleExec(javaJob('class Solution { static int[] twoSum(int[] a, int t) { while (true) { } } }'), deps, null);
    expect(r.cases[0].status).toBe('timeout');
  }, 180_000);

  it('J6 — đệ quy vô hạn → recursion_limit hoặc runtime_crash (ghi kết cục thực tế); không harness_error, không sập worker', async () => {
    const r = await handleExec(javaJob('class Solution { static int[] twoSum(int[] a, int t) { return twoSum(a, t); } }'), deps, null);
    expect(['recursion_limit', 'runtime_crash']).toContain(r.cases[0].status);
    expect(r.unavailable).toBeNull();
  }, 180_000);

  it('J7 — đệ quy sâu 100 000 nút trong ngăn xếp 512 MB → ran (không tràn), đảo đúng', async () => {
    const values = Array.from({ length: 100_000 }, (_, i) => i + 1);
    const src = 'class Solution { static Node rev(Node h) { if (h == null || h.next == null) return h; Node n = rev(h.next); h.next.next = h; h.next = null; return n; } }';
    const cases = [{ name: 'deep', group: 'lon', stdin: inline(JSON.stringify([{ list: values }])), expected: null }];
    const r = await handleExec(javaJob(src, 'rev', cases), deps, null);
    expect(r.cases[0].status).toBe('ran');
    expect(r.cases[0].stdout?.startsWith('{"list":[100000,99999,')).toBe(true);
  }, 240_000);

  it('J8 — lớp của bài tên Node (kiểu GFG): dùng được, không bị lớp phụ che', async () => {
    const src = 'class Node { int data; Node next; Node(int d) { data = d; } } class Solution { static int len(Node h) { int n = 0; while (h != null) { n++; h = h.next; } return n; } }';
    const cases = [{ name: 'gfg', group: 'co_ban', stdin: inline('[{"list":[1,2,3]}]'), expected: inline('3\n') }];
    const r = await handleExec(javaJob(src, 'len', cases), deps, null);
    expect(r.cases[0].status).toBe('pass');
  }, 120_000);

  it('J9 — System.exit trước khi trả: không được báo pass (không có kết quả để so)', async () => {
    const src = 'class Solution { static int[] twoSum(int[] a, int t) { System.exit(0); return null; } }';
    const r = await handleExec(javaJob(src), deps, null);
    expect(r.cases[0].status).not.toBe('pass');
  }, 120_000);
});
