/**
 * Rubric gắn vào phiên thi.
 *
 * Rubric của chính chủ phiên: gắn được (kể cả bản cũ), trừ khi đã vô hiệu hoá.
 * Rubric của giảng viên khác: chỉ QS, cùng môn với lớp của phiên, bản đang dùng,
 * chưa vô hiệu hoá. Sửa rubric vẫn chỉ chủ rubric.
 */
export interface RubricAttachSnapshot {
  teacherId: string;
  kind: string | null;
  isActive: boolean;
  isArchived: boolean;
  courseId: string | null;
}

export function rubricAttachError(
  rubric: RubricAttachSnapshot | null,
  sessionTeacherId: string,
  sessionCourseId: string | null,
): string | null {
  if (!rubric) return 'Không tìm thấy rubric.';
  if (rubric.isArchived) return 'Rubric đã bị vô hiệu hoá - chọn rubric khác.';
  if (rubric.teacherId === sessionTeacherId) return null;
  const sameCourse = Boolean(sessionCourseId) && rubric.courseId === sessionCourseId;
  const shareable = (rubric.kind ?? 'qa') === 'qs' && rubric.isActive && sameCourse;
  if (!shareable) {
    return 'Chỉ gắn được rubric QS của giảng viên khác khi cùng môn, bản đang dùng và chưa bị vô hiệu hoá.';
  }
  return null;
}

/** Đọc rubric người khác để xem và gắn: QS thuộc môn giảng viên đang dạy. Bản cũ vẫn đọc được nếu phiên đã ghim. */
export function foreignRubricReadable(
  rubric: { teacherId: string; kind: string | null; courseId: string | null },
  teacherId: string,
  teachesCourse: boolean,
): boolean {
  if (rubric.teacherId === teacherId) return true;
  return (rubric.kind ?? 'qa') === 'qs' && Boolean(rubric.courseId) && teachesCourse;
}
