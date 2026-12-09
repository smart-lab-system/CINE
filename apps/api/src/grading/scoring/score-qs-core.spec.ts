import { largestProductApproaches, QS_BUNDLE_CASES, qsRecord, qsStoredWith } from '../decision/testing/qs-result';
import type { ScoreCoreOutput } from './score-core';
import { computeQsScore } from './score-qs-core';
import type { StoredInvestigation } from './stored-investigation';

/** "Tích lớn nhất": M = 700, tổng mọi bước của mọi cách = 2800. */
const RUBRIC = largestProductApproaches();

function input(stored: StoredInvestigation = qsStoredWith()) {
  return { stored, approaches: RUBRIC, bundleCases: QS_BUNDLE_CASES };
}

/**
 * Ràng buộc `ck_score_computation_below_floor`, đọc trên JSON như cột jsonb:
 * (score IS NULL) = (breakdown -> 'ungradable' IS NOT NULL AND breakdown -> 'ungradable' <> 'null').
 */
function satisfiesBelowFloorCheck(out: ScoreCoreOutput): boolean {
  const json = JSON.parse(JSON.stringify(out.breakdown)) as { ungradable?: unknown };
  const belowFloor = json.ungradable !== undefined && json.ungradable !== null;
  return (out.scoreHundredths === null) === belowFloor;
}

describe('computeQsScore — cùng khuôn ScoreCoreOutput với computeScore', () => {
  it('khi có điểm: errors và perCriterion rỗng, qs đủ trường, ungradable null; khớp ck_score_computation_below_floor', () => {
    const out = computeQsScore(input());
    expect(out.outcome).toBe('flagged');
    expect(out.ungradable).toBeNull();
    expect(out.scoreHundredths).toBe(700);
    expect(out.breakdown).toEqual({
      errors: [],
      perCriterion: [],
      caseFlags: [{ code: 'qs_auto_disabled', detail: expect.any(String) }],
      errorFlags: [],
      confidence: 0.8,
      mismatchedRules: [],
      notConsidered: [],
      ungradable: null,
      qs: expect.any(Object),
    });
    expect(Object.keys(out.breakdown.qs!).sort()).toEqual([
      'approachMaxHundredths',
      'candidates',
      'earnedHundredths',
      'perStep',
      'problemPointsHundredths',
      'scaleMaxHundredths',
      'selectedApproachKey',
      'selectionSource',
    ]);
    expect(out.breakdown.qs).toMatchObject({
      selectedApproachKey: 'sliding_window',
      selectionSource: 'code_highest_earned',
      approachMaxHundredths: 700,
      scaleMaxHundredths: 700,
      earnedHundredths: 700,
      problemPointsHundredths: 700,
    });
    expect(out.breakdown.qs!.perStep).toHaveLength(6);
    expect(satisfiesBelowFloorCheck(out)).toBe(true);
  });

  it('khi dưới sàn: score null, breakdown.ungradable khác null, không có qs; khớp ck_score_computation_below_floor', () => {
    const belowFloor = [
      qsStoredWith({ qs: null }),
      qsStoredWith({ approaches: [] }),
      qsStoredWith({ kind: 'ungradable', ungradable: { class: 'submission', reason: 'bài nộp rỗng' } }),
      qsStoredWith({ stopReason: 'max_tool_calls', approaches: [qsRecord(RUBRIC[0], 'not_met')] }),
    ];
    for (const stored of belowFloor) {
      const out = computeQsScore(input(stored));
      expect(out.outcome).toBe('ungradable');
      expect(out.scoreHundredths).toBeNull();
      expect(out.ungradable).not.toBeNull();
      expect(out.breakdown.ungradable).toEqual(out.ungradable);
      expect('qs' in out.breakdown).toBe(false);
      expect(out.breakdown).toMatchObject({ errors: [], perCriterion: [], errorFlags: [], mismatchedRules: [], notConsidered: [] });
      expect(satisfiesBelowFloorCheck(out)).toBe(true);
    }
  });

  it('bài sai hoàn toàn: điểm 0 là điểm thật (score 0, không phải null), qua được ràng buộc dưới sàn', () => {
    const out = computeQsScore(input(qsStoredWith({ approaches: [qsRecord(RUBRIC[0], 'not_met')] })));
    expect(out).toMatchObject({ outcome: 'flagged', scoreHundredths: 0, ungradable: null });
    expect(out.breakdown.confidence).toBeNull();
    expect(satisfiesBelowFloorCheck(out)).toBe(true);
  });

  it('không nhận danh sách tiêu chí phẳng (ctx.rubric): điểm trên thang M 700, không phải tổng mọi bước 2800', () => {
    const flat = RUBRIC.flatMap((a) => a.steps.map((s) => ({ key: s.key, maxHundredths: Math.round(s.maxPoints * 100) })));
    expect(flat.reduce((sum, c) => sum + c.maxHundredths, 0)).toBe(2800);
    const stored = qsStoredWith();
    // @ts-expect-error computeQsScore không có tham số rubric: danh sách phẳng chỉ phục vụ nhánh rubric chung.
    const withFlat = computeQsScore({ stored, approaches: RUBRIC, bundleCases: QS_BUNDLE_CASES, rubric: flat });
    expect(withFlat).toEqual(computeQsScore(input(stored)));
    expect(withFlat.scoreHundredths).toBe(700);
  });

  it('thước chưa kiểm chứng truyền xuống decideQs: cờ ruler_unverified, điểm không đổi', () => {
    const out = computeQsScore({ ...input(), rulerTrust: 'unverified' });
    expect(out.breakdown.caseFlags.map((f) => f.code)).toContain('ruler_unverified');
    expect(out.scoreHundredths).toBe(700);
  });

  it('tính lại được trên hồ sơ đã lưu qua JSON (cột jsonb): cùng kết quả', () => {
    const stored = qsStoredWith({ approaches: [qsRecord(RUBRIC[0], 'met', { sw_logic: 'partially_met' })] });
    const roundTrip = JSON.parse(JSON.stringify(stored)) as StoredInvestigation;
    expect(computeQsScore(input(roundTrip))).toEqual(computeQsScore(input(stored)));
  });
});
