/**
 * Khi nào hiện nút Chạy thử trên bàn chấm.
 *
 * Chỉ bốn môn web (stack do API map theo mã học phần). Bài console và
 * code_project ngoài các mã này không hiện nút.
 */

/** Khớp `COURSE_PLAYGROUND_LANGUAGE` trên API. */
export const PLAYGROUND_COURSE_CODES = new Set([
  '4220002399', // Hệ Thống và Công nghệ Web → static
  '4220015436', // Phát triển giao diện ứng dụng → vite-react
  '4220003262', // Công nghệ mới trong phát triển ứng dụng CNTT → express
  '4220003950', // Lập trình WWW (Java) → spring-boot
]);

export function canOfferPlaygroundFromResult(opts: {
  courseCode?: string | null;
  deliverableType?: string | null;
  deliverableLanguage?: string | null;
}): boolean {
  const code = opts.courseCode?.trim() ?? '';
  return PLAYGROUND_COURSE_CODES.has(code);
}
