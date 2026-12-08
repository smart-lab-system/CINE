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
  unknown_approach: 'khoá cách giải không có trong rubric',
  duplicate_approach: 'nêu lần thứ hai, chỉ lần nêu đầu được xét',
  extra_approach: 'là cách thứ ba trở đi, hệ thống chỉ xét tối đa hai cách',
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
  unknown: 'Không có điểm nào được tính cho khoá này.',
} as const;

/**
 * Gộp hai danh sách báo cáo của máy chủ thành mục hiển thị. Mỗi cặp (cách giải, bước) chỉ hiện một lần: một bước có
 * thể vừa có bản ghi bị từ chối vừa có mục báo cáo. Ảnh hưởng đến điểm lấy từ BẢN GHI bước, không từ danh sách báo cáo:
 * bản ghi bị từ chối → 0 điểm; có bản ghi sạch (lần nêu đầu hợp lệ, lần nêu thêm dẫn mã hỏng) → vẫn tính; không có bản
 * ghi (khoá lạ) → không có điểm.
 */
export function rejectedItemsOf(qs: ResultDetailQs, rubric: RubricApproachLite[] | undefined): QsRejectedItems {
  const nameOf = (key: string): string => rubric?.find((a) => a.key === key)?.name ?? key;
  const approaches = qs.rejectedApproaches.map((r) => ({
    key: r.approachKey,
    name: nameOf(r.approachKey),
    cause: APPROACH_REJECT_CAUSE[r.reason],
  }));

  const seen = new Set<string>();
  const steps: RejectedStepItem[] = [];
  for (const r of qs.rejectedSteps) {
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
      effect: !record ? EFFECT.unknown : record.rejected !== undefined ? EFFECT.zero : EFFECT.kept,
    });
  }
  return { approaches, steps };
}
