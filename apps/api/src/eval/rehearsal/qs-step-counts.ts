/**
 * Đếm bước agent đã nêu và bước bị từ chối bằng chứng, trên các cách giải ĐƯỢC GHI NHẬN (tối đa hai, không chỉ cách được chọn).
 *
 * Tiêu chí 9 của spec B đo "tỉ lệ bằng chứng bị từ chối" để quyết định có bật cờ; plan (task 13) cụ thể hoá thành "tỉ lệ
 * bước bị từ chối trên số bước được nêu". Đếm chỉ trên cách được chọn (`breakdown.qs.perStep`) bỏ sót bước bị từ chối ở
 * cách giải thứ hai, và bản trùng hoặc khoá lạ chỉ nằm ở `rejectedSteps`, nên con số trông tốt hơn thực tế.
 *
 * GIỚI HẠN: kết quả là CẬN DƯỚI. Cách giải bị từ chối nguyên khối (`rejectedApproaches`: lạ, trùng, hay thứ ba trở đi)
 * bị bỏ qua trước khi xét bước (`evidence-floor.ts`), nên bước của chúng không có bản ghi và không có mục `rejectedSteps`:
 * không vào tử số, cũng không vào mẫu số.
 */

/** Hình tối thiểu của khối `qs` trong `GET /grading-results/:id/investigation` mà phép đếm cần. */
export interface QsStatedSteps {
  approaches: { approachKey: string; steps: { stepKey: string; rejected?: string }[] }[];
  rejectedSteps: { approachKey: string; stepKey: string }[];
}

const keyOf = (approachKey: string, stepKey: string): string => `${approachKey}\u0000${stepKey}`;

/**
 * `stated` = số cặp (cách giải, bước) agent nêu: mọi bản ghi bước cộng mọi mục `rejectedSteps` (bước lạ và bản trùng
 * không thành bản ghi). `rejected` = số cặp bị từ chối: bản ghi có `rejected` cộng mọi mục `rejectedSteps`. Đếm theo
 * cặp duy nhất, nên một bước vừa có bản ghi bị từ chối vừa có mục `rejectedSteps` chỉ tính một lần.
 */
export function statedStepCounts(qs: QsStatedSteps | null | undefined): { stated: number; rejected: number } {
  if (!qs) return { stated: 0, rejected: 0 };
  const stated = new Set<string>();
  const rejected = new Set<string>();
  for (const approach of qs.approaches) {
    for (const step of approach.steps) {
      const key = keyOf(approach.approachKey, step.stepKey);
      stated.add(key);
      if (step.rejected !== undefined) rejected.add(key);
    }
  }
  for (const r of qs.rejectedSteps) {
    const key = keyOf(r.approachKey, r.stepKey);
    stated.add(key);
    rejected.add(key);
  }
  return { stated: stated.size, rejected: rejected.size };
}
