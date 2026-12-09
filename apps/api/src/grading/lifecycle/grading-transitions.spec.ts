import { BLOCKS_FINALIZE, canTransition, GRADING_STATUSES, GRADING_TRANSITIONS } from './grading-transitions';

describe('bảng chuyển trạng thái §14.3', () => {
  it('đúng 16 cặp: 8 có từ trước + 7 cặp mới của §14.3 (sáu dòng Thêm, một dòng hai nguồn) + 1 cặp chấm lại bằng AI', () => {
    expect(GRADING_TRANSITIONS).toHaveLength(16);
    expect(new Set(GRADING_TRANSITIONS.map(([f, t]) => `${f}>${t}`)).size).toBe(16);
  });

  it('cặp chấm lại bằng AI là auto_approved → ai_grading (bb4e1a34, migration 1790700000000): bài đã có điểm AI được chấm lại', () => {
    expect(canTransition('auto_approved', 'ai_grading')).toBe(true);
    // Bài đã chốt thì không còn đường quay về chấm lại.
    expect(canTransition('finalized', 'ai_grading')).toBe(false);
    expect(canTransition('exported', 'ai_grading')).toBe(false);
  });

  it('không cặp nào tự trỏ về chính nó, và mọi trạng thái đều có trong enum', () => {
    for (const [from, to] of GRADING_TRANSITIONS) {
      expect(from).not.toBe(to);
      expect(GRADING_STATUSES).toContain(from);
      expect(GRADING_STATUSES).toContain(to);
    }
  });

  it('finalized chỉ đến từ teacher_reviewed và auto_approved', () => {
    const into = GRADING_TRANSITIONS.filter(([, t]) => t === 'finalized').map(([f]) => f).sort();
    expect(into).toEqual(['auto_approved', 'teacher_reviewed']);
  });

  it('audit_pending chặn chốt, và không đi thẳng sang finalized', () => {
    expect(BLOCKS_FINALIZE.has('audit_pending')).toBe(true);
    expect(canTransition('audit_pending', 'finalized')).toBe(false);
  });

  it('BLOCKS_FINALIZE đúng danh sách của §14.3', () => {
    expect([...BLOCKS_FINALIZE].sort()).toEqual(['ai_graded', 'ai_grading', 'audit_pending', 'flagged_for_review']);
  });
});
