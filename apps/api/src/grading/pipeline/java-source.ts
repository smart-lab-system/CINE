import type { JavaHarness } from '../../sandbox/contract';

/**
 * Quy tắc nguồn Java thuần (spec C, mục 5.4). Dùng chung cho nguồn bài (`source-files.ts`) và cho
 * `buildExecRequest` (`test-bundle/run-source.ts`), để tên tệp và tiền tố không lệch giữa chấm và chạy thử.
 */

/**
 * Chuỗi đặt ở dòng 1 của MỌI file .java, KHÔNG xuống dòng trước nội dung gốc: số dòng trong thông báo lỗi biên
 * dịch không lệch (spec 5.4). Đủ import cho bài DSA hay dùng (ArrayList, HashMap, Function, …).
 */
export const JAVA_IMPORT_PREFIX = 'import java.util.*; import java.util.function.*; ';

/** Dòng `package …;` của bài: không hỗ trợ ở chế độ gọi hàm (lỗi của bài). */
const PACKAGE_LINE = /^\s*package\s+[A-Za-z_][\w.]*\s*;/m;
const PUBLIC_CLASS = /\bpublic\s+(?:(?:final|abstract|strictfp)\s+)*class\s+([A-Za-z_][A-Za-z0-9_]*)/;

export function hasPackage(content: string): boolean {
  return PACKAGE_LINE.test(content);
}

/** Tên tệp của bài một file: `<lớp public>.java`, không có lớp public thì `Solution.java`. */
export function javaFileName(content: string): string {
  const m = PUBLIC_CLASS.exec(content);
  return `${m ? m[1] : 'Solution'}.java`;
}

/** Thêm tiền tố import vào đầu nội dung, không xuống dòng. */
export function prefixJava(content: string): string {
  return JAVA_IMPORT_PREFIX + content;
}

/**
 * Bài Java chạy đường điều tra cần bộ gọi hàm: không có thì không có cách gọi phương thức của bài (spec C, D4). Trả
 * thông báo cho giảng viên, hoặc null khi không chặn. Ngôn ngữ khác không bị kiểm ở đây.
 */
export function harnessGate(language: string, harness: JavaHarness | null): string | null {
  if (language === 'java' && harness === null) {
    return 'Bài Java cần bộ gọi hàm (harness) từ gói test đã ghim để chấm bằng điều tra — gói hiện tại chưa có.';
  }
  return null;
}
