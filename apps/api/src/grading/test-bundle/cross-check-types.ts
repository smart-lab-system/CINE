import type { CoverageState } from '../rules/rubric-coverage';

/**
 * Kiểu LÁ của đợt 2 (đối chiếu hai đáp án): chỉ kiểu, không import gì ngoài kiểu, để `test-bundle.service.ts` và
 * `resolve-cases.ts` dùng chung mà không import vòng nhau.
 */

/** Trạng thái đối chiếu của một ca: cùng bộ giá trị với độ phủ rubric của đợt 1, không định nghĩa lại. */
export type CaseCrossCheck = CoverageState;

/** Giảng viên đã chọn gì ở một ca chờ. `dropped` là bỏ ca (ca mới mang `auto_dropped_reason`). */
export type ResolvedChoice = 'main' | 'check' | 'typed' | 'dropped';

/**
 * Chữ giảng viên gõ làm output mong đợi của một ca chờ tối đa từng này ký tự. Bằng `STDOUT_LIMIT - 1` của `ruler-core.ts` (nơi
 * `interpretRuns` coi từ `STDOUT_LIMIT` trở lên là output bị cắt): `grading` không import được `exam-authoring`, nên hằng số được
 * lặp ở đây và `resolve-cases.spec.ts` khẳng định chúng khớp.
 */
export const MAX_TYPED_OUTPUT_CHARS = 65_535;
