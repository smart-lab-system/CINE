import type { QsApproachRejectReason, ResultDetailQs } from '@/lib/api/grading';
import { REJECT_CAUSE } from './qs-labels';
import type { RubricApproachLite } from './qs-view';

/**
 * Các mục hệ thống BỎ QUA khi chấm bài rubric theo câu hỏi (spec B §2 "không bỏ qua im lặng", §5.10): cách giải bị từ
 * chối nguyên khối và bước bị từ chối bằng chứng. Máy chủ chỉ ghi chúng ở `qs.rejectedApproaches` / `qs.rejectedSteps`;
 * bảng bước chỉ thấy phần có bản ghi, nên cách giải thứ ba, khoá lạ và lần nêu thêm sẽ không hiện ở đâu nếu thiếu danh sách này.
 */

/** Vì sao một cách giải bị từ chối nguyên khối (khớp `QsApproachRejectReason` của máy chủ). */
export const APPROACH_REJECT_CAUSE: Record<QsApproachRejectReason, string> = {
  // Khoá lạ cũng chiếm một trong hai chỗ được xét (evidence-floor.ts): nó là một lựa chọn của agent, chỉ là lựa chọn hỏng.
  unknown_approach: 'khoá cách giải không có trong rubric, và vẫn chiếm một trong hai chỗ hệ thống xét',
  // Đúng cả khi lần nêu đầu cũng bị loại (vì thừa): lần nêu thêm không bao giờ được xét.
  duplicate_approach: 'nêu lại, hệ thống không xét lần nêu thêm',
  extra_approach: 'vượt quá hai cách hệ thống xét (khoá cách giải lạ cũng chiếm một chỗ)',
};

export interface RejectedApproachItem {
  key: string;
  /** Tên trong rubric; không có (khoá lạ hay chưa tải rubric) thì là khoá. */
  name: string;
  cause: string;
}

export interface RejectedStepItem {
  approachKey: string;
  approachName: string;
  stepKey: string;
  /** Mô tả bước trong rubric; không có thì là khoá bước. */
  label: string;
  cause: string;
  /** Bước còn được tính điểm không, theo bản ghi của chính bước đó. */
  effect: string;
}

export interface QsRejectedItems {
  approaches: RejectedApproachItem[];
  steps: RejectedStepItem[];
}

const EFFECT = {
  zero: 'Bước này không được tính, được 0 điểm.',
  kept: 'Lần nêu đầu vẫn được tính, lần nêu thêm bị bỏ.',
  keptNotMet: 'Lần nêu đầu chưa đạt nên không có điểm, lần nêu thêm bị bỏ.',
  unknown: 'Không có điểm nào được tính.',
} as const;

/**
 * Gộp hai danh sách báo cáo của máy chủ thành mục hiển thị. Mỗi cặp (cách giải, bước) chỉ hiện một lần: một bước có
 * thể vừa có bản ghi bị từ chối vừa có mục báo cáo. Ảnh hưởng đến điểm lấy từ BẢN GHI bước, không từ danh sách báo cáo:
 * bản ghi bị từ chối → 0 điểm; có bản ghi sạch (lần nêu đầu hợp lệ, lần nêu thêm dẫn mã hỏng) → vẫn tính; không có bản
 * ghi (khoá lạ) → không có điểm. Hai mục cùng cặp nhưng khác lý do chỉ hiện lý do của mục đầu (điểm không đổi).
 */
export function rejectedItemsOf(qs: ResultDetailQs, rubric: RubricApproachLite[] | undefined): QsRejectedItems {
  const nameOf = (key: string): string => rubric?.find((a) => a.key === key)?.name ?? key;
  // Một khoá nêu nhiều lần sinh nhiều mục cùng khoá và cùng lý do: chỉ hiện một.
  const approachSeen = new Set<string>();
  const approaches: RejectedApproachItem[] = [];
  for (const r of qs.rejectedApproaches ?? []) {
    const id = `${r.approachKey}\u0000${r.reason}`;
    if (approachSeen.has(id)) continue;
    approachSeen.add(id);
    approaches.push({ key: r.approachKey, name: nameOf(r.approachKey), cause: APPROACH_REJECT_CAUSE[r.reason] });
  }

  const seen = new Set<string>();
  const steps: RejectedStepItem[] = [];
  for (const r of qs.rejectedSteps ?? []) {
    const id = `${r.approachKey}\u0000${r.stepKey}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const record = qs.approaches.find((a) => a.approachKey === r.approachKey)?.steps.find((s) => s.stepKey === r.stepKey);
    steps.push({
      approachKey: r.approachKey,
      approachName: nameOf(r.approachKey),
      stepKey: r.stepKey,
      label: rubric?.find((a) => a.key === r.approachKey)?.steps.find((s) => s.key === r.stepKey)?.description ?? r.stepKey,
      cause: REJECT_CAUSE[r.reason],
      effect: !record
        ? EFFECT.unknown
        : record.rejected !== undefined
          ? EFFECT.zero
          : record.verdict === 'not_met'
            ? EFFECT.keptNotMet
            : EFFECT.kept,
    });
  }
  return { approaches, steps };
}
