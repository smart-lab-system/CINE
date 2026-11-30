/**
 * Ngôn ngữ giảng viên khai cho bài `code_project` (§14.1). File LEAF — đọc bởi decorator
 * `@Column` (xem ghi chú ở `advocate.types.ts`).
 *
 * Sandbox chỉ chạy `cpp`, `python` (§3.5). `java` / `node` / `javascript` / `typescript`
 * hợp lệ ở tầng khai báo (JPlag + one_shot); bài khai các ngôn ngữ đó đi đường `one_shot`.
 * `node` giữ tương thích ngược — map JPlag giống `javascript`.
 */
export const DECLARED_LANGUAGES = [
  'python',
  'cpp',
  'java',
  'node',
  'javascript',
  'typescript',
] as const;
export type DeclaredLanguage = (typeof DECLARED_LANGUAGES)[number];

/**
 * Ngôn ngữ / stack trên kho đề (`course_exam.language`) → giá trị ghi
 * `exam_problem.language` / `required_deliverable.language` (enum sandbox).
 * Stack web gom về javascript; Spring → java; C → cpp.
 */
export function mapCourseExamLanguageToDeclared(
  lang: string | null | undefined,
): DeclaredLanguage | null {
  if (!lang) return null;
  const v = lang.trim().toLowerCase();
  if (v === 'c' || v === 'cpp') return 'cpp';
  if (v === 'python') return 'python';
  if (v === 'java' || v === 'spring-boot') return 'java';
  if (
    v === 'javascript' ||
    v === 'node' ||
    v === 'static' ||
    v === 'vite-react' ||
    v === 'express'
  ) {
    return 'javascript';
  }
  if (v === 'typescript') return 'typescript';
  if ((DECLARED_LANGUAGES as readonly string[]).includes(v)) {
    return v as DeclaredLanguage;
  }
  return null;
}
