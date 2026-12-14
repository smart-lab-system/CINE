import { AI_GRADING_COURSE_CODE, usesAiGrading } from './ai-grading-courses';

describe('usesAiGrading', () => {
  it('chỉ mã CTDLGT được AI', () => {
    expect(usesAiGrading(AI_GRADING_COURSE_CODE)).toBe(true);
    expect(usesAiGrading('4220001611')).toBe(true);
  });

  it('môn khác đã gắn catalog → chấm thủ công', () => {
    expect(usesAiGrading('4220002399')).toBe(false);
    expect(usesAiGrading('9999999999')).toBe(false);
  });

  it('chưa có mã (lớp legacy) → vẫn AI', () => {
    expect(usesAiGrading(null)).toBe(true);
    expect(usesAiGrading(undefined)).toBe(true);
    expect(usesAiGrading('')).toBe(true);
    expect(usesAiGrading('   ')).toBe(true);
  });

  it('trim mã trước khi so', () => {
    expect(usesAiGrading(`  ${AI_GRADING_COURSE_CODE}  `)).toBe(true);
  });
});
