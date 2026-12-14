import { describe, expect, it } from 'vitest';
import type { QsStepRecord } from '@/lib/api/grading';
import { buildQsView, type QsView, type RubricApproachLite } from './qs-view';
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
    // Bị bác bỏ là "đã bác bước này", không phải "chưa xác nhận" (hai trạng thái khác nhau, điểm khác nhau).
    expect(s.attention).toBe('kiểm tra lại đã bác bước này');
    expect(s.challenge?.status).toBe('refuted');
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

  it('phản biện chưa xác nhận trên bước đạt đủ bị gắn cờ "kiểm tra lại chưa xác nhận"', () => {
    const unverified = structuredClone(QS_A);
    unverified.qs.challenge = {
      caseNotes: [],
      perStep: [{ approachKey: 'sliding_window', stepKey: 'sw_init', status: 'unverified', toolCallIds: [] }],
    };
    const s = step(buildQsView({ ...unverified, rubric: RUBRIC }), 'sliding_window', 'sw_init');
    expect(s.result).toBe('met');
    expect(s.attention).toBe('kiểm tra lại chưa xác nhận');
  });

  it('phản biện confirmed trên bước đạt một phần: giữ trạng thái xác nhận kèm lý do', () => {
    const view = buildQsView({ ...QS_D, rubric: RUBRIC });
    const s = step(view, 'sliding_window', 'sw_window');
    expect(s.challenge?.status).toBe('confirmed');
    expect(s.challenge?.reason).toMatch(/nhân lại cả cửa sổ/);
    // Đạt một phần vẫn có cờ riêng của nó, phản biện xác nhận không thêm cờ thứ hai.
    expect(s.attention).toBe('chỉ đạt một phần');
  });

  it('bước đạt đủ có phản biện confirmed thì không có cờ nào', () => {
    const confirmed = structuredClone(QS_A);
    confirmed.qs.challenge = {
      caseNotes: [],
      perStep: [{ approachKey: 'sliding_window', stepKey: 'sw_window', status: 'confirmed', toolCallIds: ['tc-2'], reason: 'Đúng.' }],
    };
    const s = step(buildQsView({ ...confirmed, rubric: RUBRIC }), 'sliding_window', 'sw_window');
    expect(s.result).toBe('met');
    expect(s.challenge?.status).toBe('confirmed');
    expect(s.attention).toBeNull();
  });
});

describe('buildQsView - gộp phản biện của một bước (cùng luật với máy chủ)', () => {
  const withEntries = (perStep: NonNullable<typeof QS_A.qs.challenge>['perStep']) => {
    const data = structuredClone(QS_A);
    data.qs.challenge = { caseNotes: [], perStep };
    return step(buildQsView({ ...data, rubric: RUBRIC }), 'sliding_window', 'sw_prod');
  };
  const entry = (status: 'confirmed' | 'refuted' | 'unverified', toolCallIds: string[], reason?: string) => ({
    approachKey: 'sliding_window',
    stepKey: 'sw_prod',
    status,
    toolCallIds,
    ...(reason ? { reason } : {}),
  });

  it('một lăng kính bác bỏ là đủ: refuted thắng confirmed, lý do và lượt lấy từ phản biện bác bỏ', () => {
    const s = withEntries([entry('confirmed', ['tc-1'], 'Đúng.'), entry('refuted', ['tc-2'], 'Không khởi tạo prod.')]);
    expect(s.challenge).toEqual({ status: 'refuted', reason: 'Không khởi tạo prod.', toolCallIds: ['tc-2'] });
    expect(s.result).toBe('not_met');
    expect(s.attention).toBe('kiểm tra lại đã bác bước này');
  });

  it('thứ tự không quan trọng: refuted đứng trước hay sau confirmed đều ra refuted', () => {
    const a = withEntries([entry('refuted', ['tc-2']), entry('confirmed', ['tc-1'])]);
    const b = withEntries([entry('confirmed', ['tc-1']), entry('refuted', ['tc-2'])]);
    expect(a.challenge?.status).toBe('refuted');
    expect(b.challenge?.status).toBe('refuted');
  });

  it('không có bác bỏ mà có xác nhận thì là confirmed, dù có lăng kính khác chưa kết luận', () => {
    const s = withEntries([entry('unverified', ['tc-1']), entry('confirmed', ['tc-2', 'tc-3'], 'Đúng.')]);
    expect(s.challenge).toEqual({ status: 'confirmed', reason: 'Đúng.', toolCallIds: ['tc-2', 'tc-3'] });
  });

  it('mọi lăng kính chưa kết luận thì là unverified, lượt dẫn không bị lặp', () => {
    const s = withEntries([entry('unverified', ['tc-1', 'tc-2']), entry('unverified', ['tc-2'])]);
    expect(s.challenge?.status).toBe('unverified');
    expect(s.challenge?.toolCallIds).toEqual(['tc-1', 'tc-2']);
  });

  it('không có phản biện cho bước thì challenge là null', () => {
    expect(withEntries([]).challenge).toBeNull();
  });
});

describe('buildQsView - điểm các cách khác khớp máy chủ (candidates)', () => {
  // Cách "alt" của rubric riêng, đủ mọi loại bước: đạt, đạt một phần với tối đa lẻ (0,75 điểm = 75 hundredths →
  // nửa điểm làm tròn lên 38), bước bị loại (hệ thống ghi một phần), bước bị bác bỏ, bước chưa xét.
  const ALT_RUBRIC: RubricApproachLite[] = [
    { key: 'main', name: 'Chính', maxPoints: 2, steps: [{ key: 'm1', description: 'm1', maxPoints: 2 }] },
    {
      key: 'alt',
      name: 'Phụ',
      maxPoints: 4.75,
      steps: [
        { key: 'a_met', description: 'đạt', maxPoints: 1 },
        { key: 'a_part', description: 'một phần, tối đa lẻ', maxPoints: 0.75 },
        { key: 'a_rej', description: 'bị loại', maxPoints: 1 },
        { key: 'a_ref', description: 'bị bác bỏ', maxPoints: 1 },
        { key: 'a_none', description: 'chưa xét', maxPoints: 1 },
      ],
    },
  ];
  const record = (
    stepKey: string,
    verdict: 'met' | 'partially_met' | 'not_met',
    extra: Partial<QsStepRecord> = {},
  ): QsStepRecord => ({ stepKey, verdict, claimedVerdict: verdict, toolCallIds: ['tc-1'], evidenceKind: 'static', note: null, ...extra });

  const build = (
    altRecords: QsStepRecord[],
    altEarned: number,
    challenges: NonNullable<typeof QS_A.qs.challenge>['perStep'] = [],
    rubric: RubricApproachLite[] = ALT_RUBRIC,
  ) =>
    buildQsView({
      qs: {
        selectionReason: null,
        approaches: [
          { approachKey: 'main', steps: [record('m1', 'met')] },
          { approachKey: 'alt', steps: altRecords },
        ],
        rejectedApproaches: [],
        rejectedSteps: [],
        challenge: challenges.length > 0 ? { caseNotes: [], perStep: challenges } : null,
      },
      breakdown: {
        selectedApproachKey: 'main',
        selectionSource: 'code_highest_earned',
        approachMaxHundredths: 200,
        scaleMaxHundredths: 475,
        earnedHundredths: 200,
        problemPointsHundredths: 475,
        candidates: [
          { approachKey: 'main', earnedHundredths: 200, approachMaxHundredths: 200 },
          { approachKey: 'alt', earnedHundredths: altEarned, approachMaxHundredths: 475 },
        ],
        perStep: [
          {
            stepKey: 'm1', description: 'm1', maxHundredths: 200, earnedHundredths: 200, verdict: 'met', claimedVerdict: 'met',
            mentioned: true, evidenceKind: 'static', toolCallIds: ['tc-1'],
          },
        ],
      },
      rubric,
    });
  const sumOf = (view: QsView, key: string) =>
    view.approaches.find((a) => a.key === key)!.steps.reduce((sum, s) => sum + (s.earnedHundredths ?? 0), 0);

  it('tối đa lẻ: nửa điểm làm tròn lên (75 → 38), khớp quy tắc của máy chủ', () => {
    // met 100 + part 38 = 138
    const view = build([record('a_met', 'met'), record('a_part', 'partially_met')], 138);
    expect(step(view, 'alt', 'a_part').earnedHundredths).toBe(38);
    expect(sumOf(view, 'alt')).toBe(138);
    expect(view.approaches.find((a) => a.key === 'alt')!.earnedHundredths).toBe(138);
  });

  it('bước bị loại = 0 dù hệ thống ghi "đạt một phần"; bước bị bác bỏ = 0; bước chưa xét = 0', () => {
    const view = build(
      [
        record('a_met', 'met'),
        record('a_part', 'partially_met'),
        record('a_rej', 'not_met', { claimedVerdict: 'partially_met', rejected: 'no_valid_tool_call', evidenceKind: 'none' }),
        record('a_ref', 'met'),
      ],
      138,
      [{ approachKey: 'alt', stepKey: 'a_ref', status: 'refuted', toolCallIds: ['tc-1'], reason: 'Sai.' }],
    );
    expect(step(view, 'alt', 'a_rej').result).toBe('rejected');
    expect(step(view, 'alt', 'a_rej').earnedHundredths).toBe(0);
    expect(step(view, 'alt', 'a_ref').result).toBe('not_met');
    expect(step(view, 'alt', 'a_ref').earnedHundredths).toBe(0);
    expect(step(view, 'alt', 'a_none').result).toBe('unmentioned');
    expect(step(view, 'alt', 'a_none').earnedHundredths).toBe(0);
    expect(sumOf(view, 'alt')).toBe(138);
  });

  it('bước đạt có phản biện chỉ chưa xác nhận vẫn được tính đủ điểm (khác bị bác bỏ)', () => {
    const view = build(
      [record('a_met', 'met')],
      100,
      [{ approachKey: 'alt', stepKey: 'a_met', status: 'unverified', toolCallIds: [] }],
    );
    expect(step(view, 'alt', 'a_met').earnedHundredths).toBe(100);
    expect(sumOf(view, 'alt')).toBe(100);
  });

  it('hai cách bằng điểm (200 = 200): xếp theo thứ tự của rubric, không theo cách nào được chấm', () => {
    const tied = [record('a_met', 'met'), record('a_ref', 'met')];
    const inRubricOrder = build(tied, 200);
    expect(sumOf(inRubricOrder, 'alt')).toBe(200);
    expect(inRubricOrder.approaches.map((a) => a.key)).toEqual(['main', 'alt']);
    // Đảo thứ tự rubric thì thứ tự đảo theo: chứng tỏ thứ tự lấy từ rubric.
    const reversed = build(tied, 200, [], [...ALT_RUBRIC].reverse());
    expect(reversed.approaches.map((a) => a.key)).toEqual(['alt', 'main']);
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
