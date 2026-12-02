/**
 * Phần thuần của ma trận bài Java DSA (spec C, mục 6.1): gộp kết cục các ca thành kết cục của một bài mẫu, so với
 * `adjudication.json`, và tóm tắt. Không gọi worker, không đọc tệp: có thể kiểm bằng unit test.
 */

/** Thứ tự ưu tiên khi nhiều ca cho kết cục khác nhau: lỗi bộ chạy > quá giờ > đệ quy > crash > ra quá nhiều > sai. */
const PRIORITY = ['harness_error', 'timeout', 'recursion_limit', 'runtime_crash', 'output_limit', 'fail'] as const;

export interface SampleFacts {
  compileOk: boolean;
  unavailable: boolean;
  caseStatuses: string[];
}

/**
 * Kết cục của một bài mẫu. `ran` (ca không có đáp án để so) không được coi là pass: bài chỉ pass khi MỌI ca là pass.
 */
export function sampleOutcome(f: SampleFacts): string {
  if (f.unavailable) return 'unavailable';
  if (!f.compileOk) return 'compile_error';
  if (f.caseStatuses.length > 0 && f.caseStatuses.every((s) => s === 'pass')) return 'pass';
  for (const kind of PRIORITY) {
    if (f.caseStatuses.includes(kind)) return kind;
  }
  return 'fail';
}

export interface MatrixRow {
  /** Đường dẫn tương đối của bài mẫu, ví dụ `01_largest_product/correct_1.java`. */
  file: string;
  expected: string;
  actual: string;
}

export function compareOutcome(actual: string, expected: string): 'match' | 'mismatch' {
  return actual === expected ? 'match' : 'mismatch';
}

export interface MatrixSummary {
  total: number;
  matched: number;
  mismatches: MatrixRow[];
  /** Bài đúng (`correct_*`) không pass: tiêu chí 1 cấm điều này. */
  correctFailures: MatrixRow[];
}

export function summarizeMatrix(rows: MatrixRow[]): MatrixSummary {
  const mismatches = rows.filter((r) => compareOutcome(r.actual, r.expected) === 'mismatch');
  const correctFailures = rows.filter((r) => /\/correct_[^/]*$/.test(r.file) && r.actual !== 'pass');
  return { total: rows.length, matched: rows.length - mismatches.length, mismatches, correctFailures };
}
