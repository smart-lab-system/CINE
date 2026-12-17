import { foreignRubricReadable, rubricAttachError, type RubricAttachSnapshot } from './session-rubric-access';

const course = '11111111-1111-4111-8111-111111111111';
const otherCourse = '22222222-2222-4222-8222-222222222222';

function rubric(over: Partial<RubricAttachSnapshot> = {}): RubricAttachSnapshot {
  return {
    teacherId: 'owner',
    kind: 'qs',
    isActive: true,
    isArchived: false,
    courseId: course,
    ...over,
  };
}

describe('rubricAttachError', () => {
  it('cho phép rubric của chính chủ phiên', () => {
    expect(rubricAttachError(rubric({ teacherId: 'me', kind: 'qa', isActive: false }), 'me', course)).toBeNull();
  });

  it('từ chối rubric đã vô hiệu hoá', () => {
    expect(rubricAttachError(rubric({ teacherId: 'me', isArchived: true }), 'me', course)).toMatch(/vô hiệu/);
  });

  it('cho phép QS đang dùng của giảng viên khác cùng môn', () => {
    expect(rubricAttachError(rubric(), 'me', course)).toBeNull();
  });

  it('từ chối QA, bản cũ, khác môn, hoặc phiên không có môn', () => {
    expect(rubricAttachError(rubric({ kind: 'qa' }), 'me', course)).toMatch(/QS/);
    expect(rubricAttachError(rubric({ isActive: false }), 'me', course)).toMatch(/QS/);
    expect(rubricAttachError(rubric({ courseId: otherCourse }), 'me', course)).toMatch(/QS/);
    expect(rubricAttachError(rubric(), 'me', null)).toMatch(/QS/);
    expect(rubricAttachError(null, 'me', course)).toMatch(/Không tìm thấy/);
  });
});

describe('foreignRubricReadable', () => {
  it('chủ rubric luôn đọc được', () => {
    expect(foreignRubricReadable({ teacherId: 'me', kind: 'qa', courseId: null }, 'me', false)).toBe(true);
  });

  it('người khác chỉ đọc QS của môn mình dạy', () => {
    expect(foreignRubricReadable({ teacherId: 'owner', kind: 'qs', courseId: course }, 'me', true)).toBe(true);
    expect(foreignRubricReadable({ teacherId: 'owner', kind: 'qs', courseId: course }, 'me', false)).toBe(false);
    expect(foreignRubricReadable({ teacherId: 'owner', kind: 'qa', courseId: course }, 'me', true)).toBe(false);
    expect(foreignRubricReadable({ teacherId: 'owner', kind: 'qs', courseId: null }, 'me', true)).toBe(false);
  });
});
