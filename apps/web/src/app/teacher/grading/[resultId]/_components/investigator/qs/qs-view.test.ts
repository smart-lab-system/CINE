import { describe, expect, it } from 'vitest';
import { buildQsView, type QsView } from './qs-view';
import { QS_A, QS_D, RUBRIC } from './qs-fixtures';

const step = (view: QsView, approachKey: string, stepKey: string) => {
  const approach = view.approaches.find((a) => a.key === approachKey);
  const found = approach?.steps.find((s) => s.stepKey === stepKey);
  if (!found) throw new Error(`thiếu bước ${stepKey} của ${approachKey}`);
  return found;
};

describe('buildQsView - điểm từng bước', () => {
  it('cách được chấm: tổng các bước khớp điểm của máy chủ và điểm câu quy theo thang chung', () => {
    const view = buildQsView({ ...QS_A, rubric: RUBRIC });
    const sw = view.approaches.find((a) => a.selected)!;
    expect(sw.key).toBe('sliding_window');
    expect(sw.name).toBe('Sliding Window');
    expect(sw.steps.reduce((sum, s) => sum + (s.earnedHundredths ?? 0), 0)).toBe(700);
    expect(view.earnedHundredths).toBe(700);
    expect(view.scoreHundredths).toBe(700);
  });

  it('cách còn lại đã kiểm tra: tính phía client, tổng khớp candidates[].earnedHundredths', () => {
    const view = buildQsView({ ...QS_A, rubric: RUBRIC });
    const bf = view.approaches.find((a) => a.key === 'brute_force')!;
    const candidate = QS_A.breakdown.candidates.find((c) => c.approachKey === 'brute_force')!;
    expect(bf.selected).toBe(false);
    expect(bf.steps.reduce((sum, s) => sum + (s.earnedHundredths ?? 0), 0)).toBe(candidate.earnedHundredths);
    expect(bf.earnedHundredths).toBe(candidate.earnedHundredths);
    expect(bf.maxHundredths).toBe(500);
  });

  it('bước bị loại = 0 điểm, nhãn "rejected", chữ "hệ thống loại bước này"', () => {
    const view = buildQsView({ ...QS_D, rubric: RUBRIC });
    const s = step(view, 'sliding_window', 'sw_best');
    expect(s.result).toBe('rejected');
    expect(s.earnedHundredths).toBe(0);
    expect(s.claimedVerdict).toBe('met');
    expect(s.attention).toBe('hệ thống loại bước này');
  });

  it('phản biện refuted → 0 điểm (not_met), bước không có phản biện hợp lệ vẫn đúng', () => {
    const refuted = structuredClone(QS_A);
    refuted.qs.challenge = {
      caseNotes: [],
      perStep: [{ approachKey: 'sliding_window', stepKey: 'sw_prod', status: 'refuted', toolCallIds: ['tc-1'], reason: 'Không khởi tạo prod.' }],
    };
    refuted.breakdown.perStep = refuted.breakdown.perStep.map((p) =>
      p.stepKey === 'sw_prod' ? { ...p, verdict: 'not_met', earnedHundredths: 0, challenge: 'refuted' } : p,
    );
    refuted.breakdown.earnedHundredths = 600;
    const view = buildQsView({ ...refuted, rubric: RUBRIC });
    const s = step(view, 'sliding_window', 'sw_prod');
    expect(s.result).toBe('not_met');
    expect(s.earnedHundredths).toBe(0);
    expect(s.attention).toBe('kiểm tra lại chưa xác nhận');
    expect(view.earnedHundredths).toBe(600);
  });

  it('bước không nhắc tới = "unmentioned", 0 điểm, chữ "hệ thống chưa xét bước này"', () => {
    const view = buildQsView({ ...QS_D, rubric: RUBRIC });
    const s = step(view, 'sliding_window', 'sw_slide');
    expect(s.result).toBe('unmentioned');
    expect(s.earnedHundredths).toBe(0);
    expect(s.lostHundredths).toBe(100);
    expect(s.attention).toBe('hệ thống chưa xét bước này');
  });

  it('đạt một phần: nửa điểm làm tròn, cờ "chỉ đạt một phần"', () => {
    const view = buildQsView({ ...QS_D, rubric: RUBRIC });
    const s = step(view, 'sliding_window', 'sw_window');
    expect(s.result).toBe('partially_met');
    expect(s.earnedHundredths).toBe(100);
    expect(s.lostHundredths).toBe(100);
    expect(s.attention).toBe('chỉ đạt một phần');
  });

  it('bước đạt đủ chỉ đọc mã không bị gắn cờ "Nên xem kỹ"', () => {
    const view = buildQsView({ ...QS_A, rubric: RUBRIC });
    expect(step(view, 'sliding_window', 'sw_init').attention).toBeNull();
    expect(step(view, 'sliding_window', 'sw_slide').evidenceKind).toBe('static');
    expect(step(view, 'sliding_window', 'sw_slide').attention).toBeNull();
  });

  it('phản biện confirmed trên bước đạt đủ không bị gắn cờ', () => {
    const view = buildQsView({ ...QS_D, rubric: RUBRIC });
    const s = step(view, 'sliding_window', 'sw_window');
    expect(s.challenge?.status).toBe('confirmed');
    expect(s.challenge?.reason).toMatch(/nhân lại cả cửa sổ/);
  });
});

describe('buildQsView - cách chưa kiểm tra và rubric', () => {
  it('liệt kê cách của rubric chưa được kiểm tra, kèm tối đa của nó', () => {
    const view = buildQsView({ ...QS_D, rubric: RUBRIC });
    expect(view.unchecked).toEqual([{ key: 'brute_force', name: 'Brute Force', maxHundredths: 500 }]);
    expect(view.rubricLoaded).toBe(true);
  });

  it('rubric chưa tải: tên là khoá, không có cách chưa kiểm, cách không được chấm không có mô tả bước', () => {
    const view = buildQsView({ ...QS_A, rubric: undefined });
    expect(view.rubricLoaded).toBe(false);
    expect(view.approaches.find((a) => a.selected)!.name).toBe('sliding_window');
    const bf = view.approaches.find((a) => a.key === 'brute_force')!;
    expect(bf.name).toBe('brute_force');
    expect(bf.stepsKnown).toBe(false);
    expect(bf.earnedHundredths).toBe(200);
    expect(view.unchecked).toEqual([]);
  });

  it('điểm câu = điểm đạt ÷ thang × điểm của câu, làm tròn theo hundredths', () => {
    const view = buildQsView({
      ...QS_D,
      breakdown: { ...QS_D.breakdown, problemPointsHundredths: 500 },
      rubric: RUBRIC,
    });
    // 400 / 700 × 500 = 285,71 → 286
    expect(view.scoreHundredths).toBe(286);
  });

  it('cách được sắp: điểm cao trước, bằng điểm thì theo thứ tự rubric', () => {
    const view = buildQsView({ ...QS_A, rubric: RUBRIC });
    expect(view.approaches.map((a) => a.key)).toEqual(['sliding_window', 'brute_force']);
  });
});
