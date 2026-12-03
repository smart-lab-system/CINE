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

export interface SampleRun extends SampleFacts {
  /** Job bị worker cắt (hết ngân sách) trước khi chạy đủ ca. */
  aborted: boolean;
  /** Tổng số ca của gói; so với số ca thật sự có kết quả để phát hiện job không đủ ca. */
  casesTotal: number;
}

/**
 * Kết cục của một lượt chạy ma trận. Khác `sampleOutcome`: job bị cắt hay thiếu ca là `aborted`, không bao giờ là
 * pass/fail (spec 6.1: không job nào vượt ngân sách). Biên dịch hỏng được xét trước để không nhầm với "thiếu ca".
 */
export function matrixOutcome(f: SampleRun): string {
  if (f.unavailable) return 'unavailable';
  if (!f.compileOk) return 'compile_error';
  if (f.aborted || f.caseStatuses.length < f.casesTotal) return 'aborted';
  return sampleOutcome(f);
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
  /** Số lệch theo cặp `kỳ vọng->thực tế`, ví dụ `timeout->fail`: để bản ghi nói được lệch thuộc loại nào. */
  mismatchKinds: Record<string, number>;
}

export function summarizeMatrix(rows: MatrixRow[]): MatrixSummary {
  const mismatches = rows.filter((r) => compareOutcome(r.actual, r.expected) === 'mismatch');
  const correctFailures = rows.filter((r) => /\/correct_[^/]*$/.test(r.file) && r.actual !== 'pass');
  const mismatchKinds: Record<string, number> = {};
  for (const r of mismatches) {
    const kind = `${r.expected}->${r.actual}`;
    mismatchKinds[kind] = (mismatchKinds[kind] ?? 0) + 1;
  }
  return { total: rows.length, matched: rows.length - mismatches.length, mismatches, correctFailures, mismatchKinds };
}
