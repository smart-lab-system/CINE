import { ForbiddenException } from '@nestjs/common';
import {
  assertStudentCodePreviewEnabled,
  isStudentCodePreviewEnabled,
} from './student-code-preview';

describe('student-code-preview gate', () => {
  it('tắt khi biến không đặt', () => {
    expect(isStudentCodePreviewEnabled({})).toBe(false);
    expect(() => assertStudentCodePreviewEnabled({})).toThrow(ForbiddenException);
  });

  it('chỉ bật khi đúng chuỗi "true"', () => {
    for (const value of ['false', '1', 'TRUE', 'yes', '']) {
      expect(isStudentCodePreviewEnabled({ PLAYGROUND_STUDENT_CODE_PREVIEW: value })).toBe(false);
    }
    expect(isStudentCodePreviewEnabled({ PLAYGROUND_STUDENT_CODE_PREVIEW: 'true' })).toBe(true);
    expect(() =>
      assertStudentCodePreviewEnabled({ PLAYGROUND_STUDENT_CODE_PREVIEW: 'true' }),
    ).not.toThrow();
  });
});
