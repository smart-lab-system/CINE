import {
  caseStatus,
  execJob,
  execResult,
  HARNESS_EXIT_CODE,
  measureJob,
  programSpec,
  sandboxLanguage,
  SANDBOX_CONTRACT_VERSION,
  SHAPE_EXIT_CODE,
  unavailableExec,
} from './contract';

const JOB_ID = '6f1c2a4e-9d7b-4c1a-8e3f-2b5d7a9c0e11';
const inline = (content: string) => ({ kind: 'inline' as const, content });
const host = {
  hostname: 'h', cpuModel: 'c', cpuCount: 4, kernel: 'k', runtime: 'runc' as const,
  dockerVersion: '27', images: { cpp: 'sha256:a', python: 'sha256:b' }, workerVersion: 'dev',
};

describe('execJob', () => {
  const base = {
    contract: SANDBOX_CONTRACT_VERSION, kind: 'exec', jobId: JOB_ID, language: 'cpp',
    program: { files: [{ path: 'main.cpp', ref: inline('int f(){return 1;}') }], driver: null, entry: null },
    cases: [{ name: 'c1', group: 'co_ban', stdin: inline('1\n'), expected: inline('1\n') }],
  };

  it('điền mặc định: sanitizer bật, comparator exact, giới hạn chuẩn', () => {
    const job = execJob.parse(base);
    expect(job.sanitize).toBe(true);
    expect(job.comparator).toEqual({ kind: 'exact' });
    expect(job.limits).toEqual({ wallMsPerCase: 2000, memoryMb: 512, pids: 64, outputBytes: 4 * 1024 * 1024 });
  });

  it('review I3 — ngân sách thời gian của job: mặc định 120 s, có trần', () => {
    expect(execJob.parse(base).budgetMs).toBe(120_000);
    expect(execJob.safeParse({ ...base, budgetMs: 10 }).success).toBe(false);
  });

  it('từ chối đường dẫn thoát thư mục, tên dành riêng, và đường tuyệt đối', () => {
    for (const path of ['../x.cpp', 'a/../../x.cpp', '/etc/passwd', '__cine_driver.cpp', '-rf.cpp', '.hidden.cpp']) {
      const job = { ...base, program: { ...base.program, files: [{ path, ref: inline('') }] } };
      expect(execJob.safeParse(job).success).toBe(false);
    }
  });

  it('Python không driver thì phải có entry', () => {
    const py = { ...base, language: 'python', program: { files: [{ path: 'bai.py', ref: inline('print(1)') }], driver: null, entry: null } };
    expect(execJob.safeParse(py).success).toBe(false);
    expect(execJob.safeParse({ ...py, program: { ...py.program, entry: 'bai.py' } }).success).toBe(true);
  });

  it('ngôn ngữ ngoài cpp | python | java bị từ chối', () => {
    expect(execJob.safeParse({ ...base, language: 'ruby' }).success).toBe(false);
  });

  it('URL phải kèm sha256 và kích thước', () => {
    const url = { kind: 'url', url: 'https://s3.example/x', sha256: 'a'.repeat(64), bytes: 10 };
    const job = { ...base, cases: [{ ...base.cases[0], stdin: url }] };
    expect(execJob.safeParse(job).success).toBe(true);
    const bad = { ...base, cases: [{ ...base.cases[0], stdin: { ...url, sha256: 'xyz' } }] };
    expect(execJob.safeParse(bad).success).toBe(false);
  });
});

describe('measureJob', () => {
  it('lặp mặc định 5 lần, tối đa 12 điểm n', () => {
    const job = measureJob.parse({
      contract: SANDBOX_CONTRACT_VERSION, kind: 'measure', jobId: JOB_ID, language: 'cpp', timingMode: 'in_process',
      submission: { files: [{ path: 'main.cpp', ref: inline('') }], driver: inline(''), entry: null },
      reference: null,
      points: [{ n: 10, stdin: { kind: 'generate', generator: 'int_array', n: 10, lo: 0, hi: 9, seed: 1 } }],
    });
    expect(job.repeats).toBe(5);
    expect(job.budgetMs).toBe(240_000);
  });
});

describe('fileRef generate — review M3', () => {
  const pt = (n: number, lo: number, hi: number) => ({ n, stdin: { kind: 'generate', generator: 'int_array', n, lo, hi, seed: 1 } });
  const mj = (points: unknown[]) => ({
    contract: SANDBOX_CONTRACT_VERSION, kind: 'measure', jobId: JOB_ID, language: 'cpp', timingMode: 'in_process',
    submission: { files: [{ path: 'main.cpp', ref: inline('') }], driver: inline(''), entry: null },
    reference: null, points,
  });
  it('lo > hi bị từ chối (từng sinh NaN vào input — lỗi của gói chấm đổ lên bài)', () => {
    expect(measureJob.safeParse(mj([pt(10, 0, 9)])).success).toBe(true);
    expect(measureJob.safeParse(mj([pt(10, 9, 0)])).success).toBe(false);
  });
  it('điểm n phải khớp n của bộ sinh', () => {
    const p = pt(10, 0, 9);
    expect(measureJob.safeParse(mj([{ ...p, n: 20 }])).success).toBe(false);
  });
});

describe('execResult', () => {
  it('T-ISO-5 — kết quả thật (không unavailable) phải mang dấu vân tay máy', () => {
    const ok = {
      contract: SANDBOX_CONTRACT_VERSION, kind: 'exec', jobId: JOB_ID, host, compile: null,
      cases: [], totalMs: 1, unavailable: null,
    };
    expect(execResult.safeParse(ok).success).toBe(true);
    expect(execResult.safeParse({ ...ok, host: null }).success).toBe(false);
  });

  it('unavailableExec dựng được kết quả hợp lệ kể cả khi không biết máy', () => {
    const r = unavailableExec(JOB_ID, 'docker không chạy');
    expect(execResult.parse(r).unavailable).toBe('docker không chạy');
    expect(r.cases).toEqual([]);
    expect(r.aborted).toBeNull();
  });
});

describe('Java — harness gọi hàm (spec C)', () => {
  const javaProgram = {
    files: [{ path: 'Solution.java', ref: inline('class Solution { static int f(int x) { return x; } }') }],
    driver: null,
    entry: null,
    harness: { kind: 'java_function' as const, method: 'reverseList' },
  };
  const javaBase = {
    contract: SANDBOX_CONTRACT_VERSION, kind: 'exec', jobId: JOB_ID, language: 'java',
    program: javaProgram,
    cases: [{ name: 'c1', group: 'co_ban', stdin: inline('[[1,2,3]]'), expected: inline('[3,2,1]') }],
  };

  it('sandboxLanguage nhận java', () => {
    expect(sandboxLanguage.safeParse('java').success).toBe(true);
  });

  it('job java có harness hợp lệ được nhận, listOutput mặc định là json', () => {
    const parsed = execJob.parse(javaBase);
    expect(parsed.program.harness).toEqual({ kind: 'java_function', method: 'reverseList', listOutput: 'json' });
  });

  it('job java KHÔNG có harness bị từ chối, thông báo nêu harness', () => {
    const noHarness = { ...javaBase, program: { ...javaProgram, harness: null } };
    const res = execJob.safeParse(noHarness);
    expect(res.success).toBe(false);
    expect(JSON.stringify(res)).toMatch(/harness/);
  });

  it('cpp và python không có harness vẫn hợp lệ (job cũ, tương thích ngược)', () => {
    const cppJob = { contract: SANDBOX_CONTRACT_VERSION, kind: 'exec', jobId: JOB_ID, language: 'cpp', program: { files: [{ path: 'main.cpp', ref: inline('int main(){}') }], driver: null, entry: null }, cases: [{ name: 'c1', group: null, stdin: inline(''), expected: null }] };
    expect(execJob.safeParse(cppJob).success).toBe(true);
  });

  it('tên method phải là định danh Java: reverseList được nhận, Solution.x và 9a bị từ chối', () => {
    const with_ = (method: string) => execJob.safeParse({ ...javaBase, program: { ...javaProgram, harness: { kind: 'java_function', method } } }).success;
    expect(with_('reverseList')).toBe(true);
    expect(with_('Solution.x')).toBe(false);
    expect(with_('9a')).toBe(false);
  });

  it('programSpec thiếu trường harness (job cũ) → harness là null', () => {
    expect(programSpec.parse({ files: [{ path: 'a.cpp', ref: inline('int main(){}') }], driver: null, entry: null }).harness).toBeNull();
  });

  it('measure java bị từ chối: bản đầu không đo độ phức tạp cho Java (D11)', () => {
    const m = { contract: SANDBOX_CONTRACT_VERSION, kind: 'measure', jobId: JOB_ID, language: 'java', timingMode: 'in_process', submission: javaProgram, reference: null, points: [{ n: 10, stdin: inline('[]') }] };
    expect(measureJob.safeParse(m).success).toBe(false);
  });

  it('caseStatus nhận harness_error; mã 87 và 88 là hằng của hợp đồng', () => {
    expect(caseStatus.safeParse('harness_error').success).toBe(true);
    expect(HARNESS_EXIT_CODE).toBe(87);
    expect(SHAPE_EXIT_CODE).toBe(88);
  });
});
