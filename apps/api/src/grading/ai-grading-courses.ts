/**
 * Môn được phép chạy luồng chấm AI. Các mã khác (khi đã gắn catalog) mở
 * form nhập điểm tay theo rubric, không xếp hàng LLM.
 *
 * Lớp legacy `course_id` NULL → không có mã → vẫn AI (không gãy phiên /
 * e2e cũ trước khi gắn catalog).
 */

export const AI_GRADING_COURSE_CODE = '4220001611';

export const AI_GRADING_COURSE_CODES: ReadonlySet<string> = new Set([AI_GRADING_COURSE_CODE]);

/** `null`/rỗng = chưa gắn catalog → giữ AI. */
export function usesAiGrading(courseCode: string | null | undefined): boolean {
  const code = courseCode?.trim();
  if (!code) return true;
  return AI_GRADING_COURSE_CODES.has(code);
}
