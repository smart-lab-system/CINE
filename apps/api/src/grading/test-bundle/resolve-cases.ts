import { BadRequestException } from '@nestjs/common';
import { normalizeLines } from '../../sandbox-worker/comparators';
import { MAX_TYPED_OUTPUT_CHARS, ResolvedChoice } from './cross-check-types';

/**
 * Lõi THUẦN của việc xác nhận các ca chờ (đợt 2): từ danh sách ca `pending` và các lựa chọn của giảng viên, tính output mong đợi
 * và `resolved_choice` của từng ca. Không I/O. Mọi sai lệch đầu vào là `BadRequestException` (như phần còn lại của module).
 *
 * Bất biến: `expectedOutput` lưu xuống LUÔN là một trong ba thứ có nguồn gốc rõ — output của đáp án CHÍNH, output của lượt KIỂM
 * (đã được sandbox chạy ra), hoặc chữ giảng viên gõ mà KHÔNG trùng hai thứ trên. Chữ gõ trùng một trong hai (theo `sameOutput`) được
 * ghi nhận là lựa chọn tương ứng và lưu output gốc, không lưu chữ thô: để dấu cách thừa hay CRLF của người gõ không đổi bytes chuẩn.
 */

export type ResolveChoice = 'main' | 'check' | 'typed' | 'drop';

export interface PendingCase {
  caseKey: string;
  /** Output của đáp án CHÍNH (sandbox đã chạy). */
  expectedOutput: string;
  /** Output của lượt kiểm (sandbox đã chạy). */
  checkOutput: string;
}

export interface Resolution {
  caseKey: string;
  choice: ResolveChoice;
  /** Chỉ có (và bắt buộc) khi `choice` là `typed`. */
  output?: string;
}

export interface PlannedCase {
  expectedOutput: string;
  resolvedChoice: ResolvedChoice;
  /** Giảng viên bỏ ca này: ca ở lại trong gói với `auto_dropped_reason` = `TEACHER_DROPPED_REASON`, không chấm ai. */
  dropped: boolean;
}

/** Giao diện hiện đúng chữ này (không phải "hệ thống đã bỏ"): người bỏ ca là giảng viên. */
export const TEACHER_DROPPED_REASON = 'Giảng viên bỏ ca này khi xác nhận';

/**
 * So output đúng như `sameOutput` của `ruler-core.ts` (cùng `normalizeLines` của comparator `exact` của worker). `grading` không
 * import được `exam-authoring`, nên hàm hai dòng này được viết lại ở đây; `resolve-cases.spec.ts` khẳng định hai bản cho kết quả
 * giống nhau trên cùng các cặp.
 */
export function sameOutput(a: string, b: string): boolean {
  return normalizeLines(a).join('\n') === normalizeLines(b).join('\n');
}

export function planResolutions(
  pending: PendingCase[],
  resolutions: Resolution[],
): { byKey: Map<string, PlannedCase>; refuted: boolean } {
  const pendingByKey = new Map(pending.map((p) => [p.caseKey, p]));
  const seen = new Set<string>();
  for (const r of resolutions) {
    if (seen.has(r.caseKey)) throw new BadRequestException(`Ca "${r.caseKey}" bị trùng: xuất hiện hai lần trong danh sách xác nhận.`);
    seen.add(r.caseKey);
    if (!pendingByKey.has(r.caseKey)) {
      throw new BadRequestException(`Ca "${r.caseKey}" không phải ca chờ xác nhận của gói này.`);
    }
  }
  const missing = pending.filter((p) => !seen.has(p.caseKey)).map((p) => p.caseKey);
  if (missing.length > 0) {
    throw new BadRequestException(`Còn ${missing.length} ca chờ chưa được xác nhận: ${missing.join(', ')}. Xác nhận đủ mọi ca chờ trong một lần.`);
  }

  const byKey = new Map<string, PlannedCase>();
  for (const r of resolutions) {
    byKey.set(r.caseKey, planOne(pendingByKey.get(r.caseKey) as PendingCase, r));
  }
  const refuted = [...byKey.values()].some((p) => p.resolvedChoice === 'check' || p.resolvedChoice === 'typed');
  return { byKey, refuted };
}

function planOne(p: PendingCase, r: Resolution): PlannedCase {
  switch (r.choice) {
    case 'main':
      return { expectedOutput: p.expectedOutput, resolvedChoice: 'main', dropped: false };
    case 'check':
      return { expectedOutput: p.checkOutput, resolvedChoice: 'check', dropped: false };
    case 'drop':
      return { expectedOutput: p.expectedOutput, resolvedChoice: 'dropped', dropped: true };
    case 'typed': {
      const typed = r.output;
      if (typeof typed !== 'string') throw new BadRequestException(`Ca "${r.caseKey}": chọn tự gõ thì phải kèm output.`);
      if (typed.includes('\u0000')) throw new BadRequestException(`Ca "${r.caseKey}": output chứa ký tự NUL (cơ sở dữ liệu không lưu được).`);
      if (typed.length > MAX_TYPED_OUTPUT_CHARS) {
        throw new BadRequestException(`Ca "${r.caseKey}": output dài quá ${MAX_TYPED_OUTPUT_CHARS} ký tự (đường chạy chỉ giữ đến mức đó).`);
      }
      if (sameOutput(typed, p.expectedOutput)) return { expectedOutput: p.expectedOutput, resolvedChoice: 'main', dropped: false };
      if (sameOutput(typed, p.checkOutput)) return { expectedOutput: p.checkOutput, resolvedChoice: 'check', dropped: false };
      return { expectedOutput: typed, resolvedChoice: 'typed', dropped: false };
    }
  }
}
