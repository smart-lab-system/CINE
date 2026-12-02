import { compareOutcome, sampleOutcome, summarizeMatrix } from './matrix';

describe('sampleOutcome — gộp kết cục các ca thành kết cục của một bài mẫu (spec C, 6.1)', () => {
  it('mọi ca pass → pass', () => {
    expect(sampleOutcome({ compileOk: true, unavailable: false, caseStatuses: ['pass', 'pass'] })).toBe('pass');
  });

  it('biên dịch hỏng → compile_error, dù không có ca nào', () => {
    expect(sampleOutcome({ compileOk: false, unavailable: false, caseStatuses: [] })).toBe('compile_error');
  });

  it('worker không trả kết quả thật → unavailable, không đoán', () => {
    expect(sampleOutcome({ compileOk: true, unavailable: true, caseStatuses: [] })).toBe('unavailable');
  });

  it('có ca quá giờ dù các ca khác sai → timeout thắng fail (bài TLE đúng một phần vẫn là TLE)', () => {
    expect(sampleOutcome({ compileOk: true, unavailable: false, caseStatuses: ['fail', 'timeout'] })).toBe('timeout');
  });

  it('crash thắng fail; lỗi của bộ chạy thắng tất cả', () => {
    expect(sampleOutcome({ compileOk: true, unavailable: false, caseStatuses: ['fail', 'runtime_crash'] })).toBe('runtime_crash');
    expect(sampleOutcome({ compileOk: true, unavailable: false, caseStatuses: ['timeout', 'harness_error'] })).toBe('harness_error');
  });

  it('chỉ sai kết quả → fail', () => {
    expect(sampleOutcome({ compileOk: true, unavailable: false, caseStatuses: ['pass', 'fail'] })).toBe('fail');
  });

  it('ca "ran" (không có đáp án để so) không được tính là pass', () => {
    expect(sampleOutcome({ compileOk: true, unavailable: false, caseStatuses: ['ran'] })).toBe('fail');
  });
});

describe('compareOutcome và summarizeMatrix — so kết cục với adjudication.json', () => {
  it('khớp và lệch', () => {
    expect(compareOutcome('timeout', 'timeout')).toBe('match');
    expect(compareOutcome('fail', 'timeout')).toBe('mismatch');
  });

  it('đếm khớp, liệt kê lệch, và liệt kê bài correct_* không pass', () => {
    const s = summarizeMatrix([
      { file: '01/correct_1.java', expected: 'pass', actual: 'pass' },
      { file: '01/correct_2.java', expected: 'pass', actual: 'fail' },
      { file: '01/TLE.java', expected: 'timeout', actual: 'fail' },
      { file: '01/wrong.java', expected: 'fail', actual: 'fail' },
    ]);
    expect(s.total).toBe(4);
    expect(s.matched).toBe(2);
    expect(s.mismatches.map((r) => r.file)).toEqual(['01/correct_2.java', '01/TLE.java']);
    expect(s.correctFailures.map((r) => r.file)).toEqual(['01/correct_2.java']);
  });
});
