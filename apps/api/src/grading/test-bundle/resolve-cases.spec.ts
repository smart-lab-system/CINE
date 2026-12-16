import { BadRequestException } from '@nestjs/common';
import { sameOutput as rulerSameOutput, STDOUT_LIMIT } from '../../exam-authoring/ruler/ruler-core';
import { MAX_TYPED_OUTPUT_CHARS } from './cross-check-types';
import { planResolutions, sameOutput, TEACHER_DROPPED_REASON } from './resolve-cases';

const pending = (caseKey: string, expectedOutput = '6 5\n', checkOutput = '5 6\n') => ({ caseKey, expectedOutput, checkOutput });

describe('planResolutions', () => {
  const one = [pending('a')];

  describe('đủ và đúng danh sách ca chờ', () => {
    it('thiếu một ca chờ → 400 nêu ca còn thiếu', () => {
      expect(() => planResolutions([pending('a'), pending('b')], [{ caseKey: 'a', choice: 'main' }])).toThrow(/b/);
      expect(() => planResolutions([pending('a'), pending('b')], [{ caseKey: 'a', choice: 'main' }])).toThrow(BadRequestException);
    });

    it('trùng caseKey → 400', () => {
      expect(() =>
        planResolutions(one, [
          { caseKey: 'a', choice: 'main' },
          { caseKey: 'a', choice: 'check' },
        ]),
      ).toThrow(/trùng/i);
    });

    it('caseKey không phải ca chờ → 400', () => {
      expect(() =>
        planResolutions(one, [
          { caseKey: 'a', choice: 'main' },
          { caseKey: 'lạ', choice: 'main' },
        ]),
      ).toThrow(/không phải ca chờ/i);
    });

    it('danh sách rỗng khi có ca chờ → 400', () => {
      expect(() => planResolutions(one, [])).toThrow(BadRequestException);
    });
  });

  describe('từng lựa chọn', () => {
    it('main giữ output của đáp án chính', () => {
      const { byKey } = planResolutions(one, [{ caseKey: 'a', choice: 'main' }]);
      expect(byKey.get('a')).toEqual({ expectedOutput: '6 5\n', resolvedChoice: 'main', dropped: false });
    });

    it('check lấy output của lượt kiểm', () => {
      const { byKey } = planResolutions(one, [{ caseKey: 'a', choice: 'check' }]);
      expect(byKey.get('a')).toEqual({ expectedOutput: '5 6\n', resolvedChoice: 'check', dropped: false });
    });

    it('typed khác cả hai output lưu chữ người gõ', () => {
      const { byKey } = planResolutions(one, [{ caseKey: 'a', choice: 'typed', output: '9 9\n' }]);
      expect(byKey.get('a')).toEqual({ expectedOutput: '9 9\n', resolvedChoice: 'typed', dropped: false });
    });

    it('typed là chuỗi rỗng hợp lệ (đáp án đúng có thể không in gì)', () => {
      const { byKey } = planResolutions(one, [{ caseKey: 'a', choice: 'typed', output: '' }]);
      expect(byKey.get('a')).toMatchObject({ expectedOutput: '', resolvedChoice: 'typed' });
    });

    it('drop giữ ca nhưng đánh dấu bỏ, ghi lựa chọn dropped', () => {
      const { byKey } = planResolutions(one, [{ caseKey: 'a', choice: 'drop' }]);
      expect(byKey.get('a')).toEqual({ expectedOutput: '6 5\n', resolvedChoice: 'dropped', dropped: true });
      expect(TEACHER_DROPPED_REASON).toBe('Giảng viên bỏ ca này khi xác nhận');
    });
  });

  describe('typed', () => {
    it('thiếu output → 400', () => {
      expect(() => planResolutions(one, [{ caseKey: 'a', choice: 'typed' }])).toThrow(/output/i);
    });

    it('có ký tự NUL → 400', () => {
      expect(() => planResolutions(one, [{ caseKey: 'a', choice: 'typed', output: 'a\u0000b' }])).toThrow(/NUL/);
    });

    it('từ 65 536 ký tự trở lên (cùng ngưỡng STDOUT_LIMIT) → 400, còn 65 535 ký tự thì qua', () => {
      expect(() => planResolutions(one, [{ caseKey: 'a', choice: 'typed', output: 'x'.repeat(MAX_TYPED_OUTPUT_CHARS + 1) }])).toThrow(BadRequestException);
      const ok = planResolutions(one, [{ caseKey: 'a', choice: 'typed', output: 'x'.repeat(MAX_TYPED_OUTPUT_CHARS) }]);
      expect(ok.byKey.get('a')?.resolvedChoice).toBe('typed');
    });

    it('typed bằng output chính (sameOutput) ghi main và lưu đúng output CHÍNH, không lưu chữ thô', () => {
      const { byKey, refuted } = planResolutions(one, [{ caseKey: 'a', choice: 'typed', output: '6 5  \r\n\r\n' }]);
      expect(byKey.get('a')).toEqual({ expectedOutput: '6 5\n', resolvedChoice: 'main', dropped: false });
      expect(refuted).toBe(false);
    });

    it('typed bằng output kiểm vẫn ghi check (lưu output kiểm) và làm refuted', () => {
      const { byKey, refuted } = planResolutions(one, [{ caseKey: 'a', choice: 'typed', output: '5 6' }]);
      expect(byKey.get('a')).toEqual({ expectedOutput: '5 6\n', resolvedChoice: 'check', dropped: false });
      expect(refuted).toBe(true);
    });
  });

  describe('refuted', () => {
    const two = [pending('a'), pending('b')];

    it('toàn main → không refuted', () => {
      expect(
        planResolutions(two, [
          { caseKey: 'a', choice: 'main' },
          { caseKey: 'b', choice: 'main' },
        ]).refuted,
      ).toBe(false);
    });

    it('drop không làm refuted', () => {
      expect(
        planResolutions(two, [
          { caseKey: 'a', choice: 'drop' },
          { caseKey: 'b', choice: 'main' },
        ]).refuted,
      ).toBe(false);
    });

    it('một ca check làm refuted', () => {
      expect(
        planResolutions(two, [
          { caseKey: 'a', choice: 'main' },
          { caseKey: 'b', choice: 'check' },
        ]).refuted,
      ).toBe(true);
    });

    it('một ca typed khác cả hai làm refuted', () => {
      expect(
        planResolutions(two, [
          { caseKey: 'a', choice: 'main' },
          { caseKey: 'b', choice: 'typed', output: 'khác hẳn\n' },
        ]).refuted,
      ).toBe(true);
    });
  });
});

describe('hằng số và so sánh dùng chung với đường sinh', () => {
  it('MAX_TYPED_OUTPUT_CHARS + 1 === STDOUT_LIMIT (grading không import được exam-authoring nên hằng số được lặp, test này giữ chúng khớp)', () => {
    expect(MAX_TYPED_OUTPUT_CHARS + 1).toBe(STDOUT_LIMIT);
  });

  it('sameOutput của gói cho kết quả giống ruler-core.sameOutput trên cùng các cặp', () => {
    const pairs: [string, string][] = [
      ['6 5\n', '6 5\n'],
      ['6 5\n', '6 5  \n'], // dấu cách cuối dòng
      ['6 5\n', '6 5\t\n'], // tab cuối dòng
      ['a\nb\n', 'a\r\nb\r\n'], // CRLF
      ['6 5\n', '6 5\n\n\n'], // dòng trống cuối
      ['6 5\n', '6 5'],
      ['', '\n'],
      ['6 5\n', '5 6\n'], // khác thật
      ['a\nb\n', 'a\n\nb\n'], // dòng trống ở giữa là khác
      [' 6 5\n', '6 5\n'], // dấu cách ĐẦU dòng là khác
    ];
    for (const [a, b] of pairs) {
      expect({ a, b, same: sameOutput(a, b) }).toEqual({ a, b, same: rulerSameOutput(a, b) });
    }
  });
});
