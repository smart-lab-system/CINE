import { buildCourseExamTitle, resolveCourseExamTitle } from './exam-bank.constants';

describe('buildCourseExamTitle', () => {
  it('ghép loại đề và tên môn', () => {
    expect(buildCourseExamTitle('GK', 'Cấu trúc dữ liệu và giải thuật')).toBe(
      'Đề thi giữa kỳ - Cấu trúc dữ liệu và giải thuật',
    );
    expect(buildCourseExamTitle('CK', 'Lập trình Web')).toBe('Đề thi cuối kỳ - Lập trình Web');
    expect(buildCourseExamTitle('TK', 'Toán rời rạc')).toBe('Đề thi thường kỳ - Toán rời rạc');
  });

  it('thêm detail (folder DSA) và cắt 200 ký tự', () => {
    expect(buildCourseExamTitle('TK', 'CTDL', '01_largest_product')).toBe(
      'Đề thi thường kỳ - CTDL - 01_largest_product',
    );
    const long = buildCourseExamTitle('TK', 'Môn', 'x'.repeat(250));
    expect(long.length).toBe(200);
  });
});

describe('resolveCourseExamTitle', () => {
  it('dùng tiêu đề giảng viên nhập', () => {
    expect(resolveCourseExamTitle('GK', 'CTDL', '  Tích lớn nhất  ')).toBe('Tích lớn nhất');
  });

  it('ghép loại và môn khi không nhập tiêu đề', () => {
    expect(resolveCourseExamTitle('TK', 'CTDL', '  ', '01_largest_product')).toBe(
      'Đề thi thường kỳ - CTDL - 01_largest_product',
    );
  });
});
