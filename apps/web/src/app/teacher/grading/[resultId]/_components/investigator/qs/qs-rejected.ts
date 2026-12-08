import type { QsApproachRejectReason, QsStepRecord, ResultDetailQs } from '@/lib/api/grading';
import { REJECT_CAUSE } from './qs-labels';
import type { RubricApproachLite } from './qs-view';

/**
 * Các mục hệ thống BỎ QUA khi chấm bài rubric theo câu hỏi (spec B §2 "không bỏ qua im lặng", §5.10): cách giải bị từ
 * chối nguyên khối và bước bị từ chối bằng chứng. Máy chủ chỉ ghi chúng ở `qs.rejectedApproaches` / `qs.rejectedSteps`;
 * bảng bước chỉ thấy phần có bản ghi, nên khoá lạ và lần nêu thêm không hiện ở đâu nếu thiếu danh sách này, còn cách giải
 * thứ ba chỉ hiện ở khối cách giải như "chưa được kiểm tra", không có lý do.
 */

/** Vì sao một cách giải bị từ chối nguyên khối (khớp `QsApproachRejectReason` của máy chủ). */
export const APPROACH_REJECT_CAUSE: Record<QsApproachRejectReason, string> = {
  // evidence-floor.ts thêm khoá vào tập đã nêu TRƯỚC khi tra rubric: khoá lạ nằm trong hai khoá khác nhau nêu đầu tiên thì
  // chiếm một chỗ, nằm sau thì không. Câu nói điều kiện đó, vì tuỳ thứ tự nêu mà nó có đẩy một cách hợp lệ ra hay không.
  unknown_approach: 'khoá cách giải không có trong rubric (nếu là một trong hai khoá khác nhau nêu đầu tiên thì vẫn chiếm một trong hai chỗ hệ thống xét)',
  // Đúng cả khi lần nêu đầu cũng bị loại (vì thừa): lần nêu thêm không bao giờ được xét.
  duplicate_approach: 'nêu lại, hệ thống không xét lần nêu thêm',
  extra_approach: 'vượt quá hai cách hệ thống xét (nếu trước đó có khoá cách giải lạ thì khoá đó cũng được tính vào hai cách này)',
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
  keptRefuted: 'Lần nêu đầu bị kiểm tra lại bác bỏ nên không có điểm, lần nêu thêm bị bỏ.',
  notSelected: 'Cách giải này không được chọn để chấm, nên bước này không tính vào điểm bài.',
  unknown: 'Không có điểm nào được tính.',
} as const;

/**
 * Gộp hai danh sách báo cáo của máy chủ thành mục hiển thị. Mỗi cặp (cách giải, bước) chỉ hiện một lần: một bước có
 * thể vừa có bản ghi bị từ chối vừa có mục báo cáo. Ảnh hưởng đến điểm lấy từ BẢN GHI bước, không từ danh sách báo cáo:
 * bản ghi bị từ chối → 0 điểm; có bản ghi sạch (lần nêu đầu hợp lệ, lần nêu thêm dẫn mã hỏng) → vẫn tính; không có bản
 * ghi (khoá lạ) → không có điểm. Điểm bài chỉ tính trên cách được chọn (`selectedApproachKey`), và bước đạt bị kiểm tra
 * lại bác thì cũng thành 0 (score-qs-investigation.ts): hai điều đó đổi câu "vẫn được tính". Cách giải và bước đều khử
 * trùng theo khoá, giữ lý do của mục đầu (điểm không đổi). `selectedApproachKey` không có thì không nói gì về cách được chọn.
 */
export function rejectedItemsOf(
  qs: ResultDetailQs,
  rubric: RubricApproachLite[] | undefined,
  selectedApproachKey?: string | null,
): QsRejectedItems {
  const nameOf = (key: string): string => rubric?.find((a) => a.key === key)?.name ?? key;
  // Một khoá nêu nhiều lần sinh nhiều mục (vượt hai cách rồi nêu lại: hai lý do): chỉ hiện lý do đầu (cách vượt hai thì cả khoá đã bị bỏ; cách được giữ mà bị nêu lại vẫn được xét, chỉ lần nêu thêm bị bỏ).
  const approachSeen = new Set<string>();
  const approaches: RejectedApproachItem[] = [];
  for (const r of qs.rejectedApproaches ?? []) {
    if (approachSeen.has(r.approachKey)) continue;
    approachSeen.add(r.approachKey);
    approaches.push({ key: r.approachKey, name: nameOf(r.approachKey), cause: APPROACH_REJECT_CAUSE[r.reason] });
  }

  const seen = new Set<string>();
  const steps: RejectedStepItem[] = [];
  for (const r of qs.rejectedSteps ?? []) {
    const id = JSON.stringify([r.approachKey, r.stepKey]);
    if (seen.has(id)) continue;
    seen.add(id);
    const record = qs.approaches.find((a) => a.approachKey === r.approachKey)?.steps.find((s) => s.stepKey === r.stepKey);
    steps.push({
      approachKey: r.approachKey,
      approachName: nameOf(r.approachKey),
      stepKey: r.stepKey,
      label: rubric?.find((a) => a.key === r.approachKey)?.steps.find((s) => s.key === r.stepKey)?.description ?? r.stepKey,
      cause: REJECT_CAUSE[r.reason],
      effect: effectOf(qs, r.approachKey, r.stepKey, record, selectedApproachKey),
    });
  }
  return { approaches, steps };
}

function effectOf(
  qs: ResultDetailQs,
  approachKey: string,
  stepKey: string,
  record: QsStepRecord | undefined,
  selectedApproachKey: string | null | undefined,
): string {
  if (!record) return EFFECT.unknown;
  if (selectedApproachKey != null && approachKey !== selectedApproachKey) return EFFECT.notSelected;
  if (record.rejected !== undefined) return EFFECT.zero;
  if (record.verdict === 'not_met') return EFFECT.keptNotMet;
  const refuted = (qs.challenge?.perStep ?? []).some(
    (c) => c.approachKey === approachKey && c.stepKey === stepKey && c.status === 'refuted',
  );
  return refuted ? EFFECT.keptRefuted : EFFECT.kept;
}
