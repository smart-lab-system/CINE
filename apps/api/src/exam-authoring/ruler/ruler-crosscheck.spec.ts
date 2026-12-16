import { execResult } from '../../grading/investigator/testing/fake-sandbox';
import { ExampleProposal, KeptCase, LARGE_INPUT_CHARS, STDOUT_LIMIT } from './ruler-core';
import {
  calibrateChecker,
  classifyCrossCheck,
  CROSS_CHECK_BUDGET_MS,
  CROSS_CHECK_MIN_PENDING_TO_ABORT,
  CrossCheckCandidate,
  CrossCheckResult,
  selectCandidates,
  shouldAbort,
} from './ruler-crosscheck';

const keptCase = (key: string, input: string): KeptCase => ({ key, group: 'co_ban', input, quote: 'In ra tổng các số' });

describe('selectCandidates() — ca nào đủ nhỏ và đủ ổn định để đối chiếu', () => {
  it('ca ngắn có output ổn định là ứng viên, mang output của đáp án chính', () => {
    const out = selectCandidates([keptCase('a', '3\n1 2 3\n')], new Map([['a', '6\n']]));
    expect(out).toEqual([{ key: 'a', input: '3\n1 2 3\n', mainOutput: '6\n' }]);
  });

  it('input đúng bằng LARGE_INPUT_CHARS không phải ứng viên (ranh giới), ngắn hơn một ký tự thì là', () => {
    const exactly = keptCase('lon', 'x'.repeat(LARGE_INPUT_CHARS));
    const justBelow = keptCase('nho', 'x'.repeat(LARGE_INPUT_CHARS - 1));
    const stable = new Map([
      ['lon', '1\n'],
      ['nho', '1\n'],
    ]);
    expect(selectCandidates([exactly, justBelow], stable).map((c) => c.key)).toEqual(['nho']);
  });

  it('ca không có trong stable (đã bị bỏ vì không ổn định) bị loại', () => {
    expect(selectCandidates([keptCase('a', '1\n'), keptCase('b', '2\n')], new Map([['b', '2\n']])).map((c) => c.key)).toEqual(['b']);
  });

  it('không có ca nào → mảng rỗng', () => {
    expect(selectCandidates([], new Map())).toEqual([]);
  });
});

describe('classifyCrossCheck() — kết quả của lượt chạy đáp án kiểm thành trạng thái từng ca', () => {
  const cand = (key: string, mainOutput: string): CrossCheckCandidate => ({ key, input: '1\n', mainOutput });
  const run = (cases: { name: string; status?: string; stdout: string | null }[]) =>
    execResult(cases as Parameters<typeof execResult>[0]);

  it('khớp (chỉ khác dấu cách cuối dòng và dòng trống cuối) → agreed, không giữ checkOutput', () => {
    const r = classifyCrossCheck([cand('a', '3 2 1\n')], run([{ name: 'a', status: 'ran', stdout: '3 2 1  \r\n\n' }]));
    expect(r.perCase.get('a')).toEqual({ state: 'agreed', checkOutput: null });
  });

  it('khác → pending kèm checkOutput là stdout của đáp án kiểm', () => {
    const r = classifyCrossCheck([cand('a', '6\n')], run([{ name: 'a', status: 'ran', stdout: '7\n' }]));
    expect(r.perCase.get('a')).toEqual({ state: 'pending', checkOutput: '7\n' });
  });

  it.each(['timeout', 'runtime_crash', 'output_limit', 'recursion_limit'])(
    'trạng thái %s → not_checked, KHÔNG phải pending (đáp án kiểm chết không phải là bất đồng)',
    (status) => {
      const r = classifyCrossCheck([cand('a', '6\n')], run([{ name: 'a', status, stdout: null }]));
      expect(r.perCase.get('a')).toEqual({ state: 'not_checked', checkOutput: null });
    },
  );

  it('stdout chứa NUL → not_checked (cơ sở dữ liệu không lưu được)', () => {
    const r = classifyCrossCheck([cand('a', '6\n')], run([{ name: 'a', status: 'ran', stdout: '6\u0000\n' }]));
    expect(r.perCase.get('a')?.state).toBe('not_checked');
  });

  it('stdout null ở ca đáng lẽ chạy → not_checked', () => {
    const r = classifyCrossCheck([cand('a', '6\n')], run([{ name: 'a', status: 'ran', stdout: null }]));
    expect(r.perCase.get('a')?.state).toBe('not_checked');
  });

  it('stdout chạm trần 64 KiB (bị worker cắt, không toàn vẹn) → not_checked, không so', () => {
    const r = classifyCrossCheck([cand('a', 'x')], run([{ name: 'a', status: 'ran', stdout: 'y'.repeat(STDOUT_LIMIT) }]));
    expect(r.perCase.get('a')?.state).toBe('not_checked');
  });

  it('ứng viên vắng trong kết quả → not_checked', () => {
    const r = classifyCrossCheck([cand('a', '6\n'), cand('b', '1\n')], run([{ name: 'a', status: 'pass', stdout: '6\n' }]));
    expect(r.perCase.get('a')?.state).toBe('agreed');
    expect(r.perCase.get('b')).toEqual({ state: 'not_checked', checkOutput: null });
  });

  it('bộ đếm cộng đúng và bằng số ứng viên', () => {
    const r = classifyCrossCheck(
      [cand('a', '1\n'), cand('b', '2\n'), cand('c', '3\n'), cand('d', '4\n'), cand('e', '5\n')],
      run([
        { name: 'a', status: 'ran', stdout: '1\n' },
        { name: 'b', status: 'ran', stdout: '2\n' },
        { name: 'c', status: 'ran', stdout: '9\n' },
        { name: 'd', status: 'timeout', stdout: null },
      ]),
    );
    expect({ agreed: r.agreed, pending: r.pending, notChecked: r.notChecked }).toEqual({ agreed: 2, pending: 1, notChecked: 2 });
    expect(r.perCase.size).toBe(5);
  });

  it('không ứng viên nào → kết quả rỗng, mọi bộ đếm 0', () => {
    const r = classifyCrossCheck([], run([]));
    expect({ agreed: r.agreed, pending: r.pending, notChecked: r.notChecked, size: r.perCase.size }).toEqual({
      agreed: 0,
      pending: 0,
      notChecked: 0,
      size: 0,
    });
  });
});

describe('calibrateChecker() — đáp án kiểm phải tái tạo ví dụ trong đề trước khi được tin', () => {
  const STATEMENT = 'Cho dãy số. Ví dụ: đầu vào 3 1 2 3 thì đầu ra 6 vì tổng bằng 6.';
  const example = (over: Partial<ExampleProposal> = {}): ExampleProposal => ({
    input: '3\n1 2 3\n',
    output: '6\n',
    quote: 'đầu vào 3 1 2 3 thì đầu ra 6',
    ...over,
  });

  it('mọi ví dụ kiểm được đều khớp → yes', () => {
    const r = calibrateChecker([example()], STATEMENT, () => '6\n');
    expect(r).toEqual({ calibrated: 'yes', checked: 1, mismatches: [] });
  });

  it('một ví dụ lệch → no, kèm mismatches', () => {
    const r = calibrateChecker([example()], STATEMENT, () => '7\n');
    expect(r.calibrated).toBe('no');
    expect(r.checked).toBe(1);
    expect(r.mismatches).toEqual([{ index: 0, input: '3\n1 2 3\n', expected: '6\n', actual: '7\n' }]);
  });

  it('đáp án kiểm không in gì ở ví dụ (stdout null) tính là lệch, không bỏ qua âm thầm', () => {
    expect(calibrateChecker([example()], STATEMENT, () => null).calibrated).toBe('no');
  });

  it('đề không có ví dụ kiểm được (ví dụ bịa không nằm trong đề) → unknown, checked 0', () => {
    const invented = example({ quote: 'một câu không có trong đề này', output: '99\n' });
    const r = calibrateChecker([invented], STATEMENT, () => '99\n');
    expect(r).toEqual({ calibrated: 'unknown', checked: 0, mismatches: [] });
  });

  it('không có ví dụ nào → unknown', () => {
    expect(calibrateChecker([], STATEMENT, () => '6\n').calibrated).toBe('unknown');
  });
});

describe('shouldAbort() — quá nhiều bất đồng thì không phải lỗi của vài ca mà của một trong hai đáp án', () => {
  const result = (agreed: number, pending: number): CrossCheckResult => ({ perCase: new Map(), agreed, pending, notChecked: 0 });

  it('hằng số: ngưỡng tối thiểu 3 ca lệch, ngân sách 30 giây', () => {
    expect(CROSS_CHECK_MIN_PENDING_TO_ABORT).toBe(3);
    expect(CROSS_CHECK_BUDGET_MS).toBe(30_000);
  });

  it('2 lệch / 2 đã đối chiếu → không dừng (dưới 3 ca)', () => {
    expect(shouldAbort(result(0, 2))).toBe(false);
  });

  it('3 lệch / 5 đã đối chiếu → dừng (hơn một nửa)', () => {
    expect(shouldAbort(result(2, 3))).toBe(true);
  });

  it('3 lệch / 6 đã đối chiếu → không dừng (đúng một nửa)', () => {
    expect(shouldAbort(result(3, 3))).toBe(false);
  });

  it('0 ca đối chiếu → không dừng', () => {
    expect(shouldAbort(result(0, 0))).toBe(false);
  });

  it('chỉ ca not_checked (không agreed, không pending) không bao giờ dừng', () => {
    expect(shouldAbort({ perCase: new Map(), agreed: 0, pending: 0, notChecked: 40 })).toBe(false);
  });
});
