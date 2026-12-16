import type { CoverageState } from '../rules/rubric-coverage';

/**
 * Kiểu LÁ của đợt 2 (đối chiếu hai đáp án): chỉ kiểu, không import gì ngoài kiểu, để `test-bundle.service.ts` và
 * `resolve-cases.ts` dùng chung mà không import vòng nhau.
 */

/** Trạng thái đối chiếu của một ca: cùng bộ giá trị với độ phủ rubric của đợt 1, không định nghĩa lại. */
export type CaseCrossCheck = CoverageState;

/** Giảng viên đã chọn gì ở một ca chờ. `dropped` là bỏ ca (ca mới mang `auto_dropped_reason`). */
export type ResolvedChoice = 'main' | 'check' | 'typed' | 'dropped';
