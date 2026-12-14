import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { QsApproachRecord, QsStepRecord, QsStoredChallenge } from './investigation-types';
import type { QsApproach, StepVerdict } from './qs.types';
import {
  QS_AMBIGUITY_RATIO,
  QS_APPROACH_UNVERIFIED_RATIO,
  QS_MAX_VERIFIED_APPROACHES,
  scoreQsInvestigation,
} from './score-qs-investigation';

interface PilotFile {
  problemPoints: number;
  approaches: QsApproach[];
}

const pilotPath = join(
  __dirname,
  '../../../eval/fixtures/dsa-qs-01-largest-product/qs-pilot.json',
);
const pilot = JSON.parse(readFileSync(pilotPath, 'utf8')) as PilotFile;
/** "Tích lớn nhất": 7, 5, 6, 5, 5 điểm; M = 700 hundredths; tổng mọi cách = 2800. */
const rubric: QsApproach[] = pilot.approaches;

function step(stepKey: string, verdict: StepVerdict, extra: Partial<QsStepRecord> = {}): QsStepRecord {
  return {
    stepKey,
    verdict,
    claimedVerdict: verdict,
    toolCallIds: ['t1'],
    evidenceKind: 'executed',
    note: null,
    ...extra,
  };
}

/** Hồ sơ của một cách giải: mọi bước của cách đó cùng một verdict, trừ các bước ghi đè. */
function record(
  approachKey: string,
  base: StepVerdict,
  overrides: Record<string, StepVerdict> = {},
): QsApproachRecord {
  const approach = rubric.find((a) => a.key === approachKey)!;
  return {
    approachKey,
    steps: approach.steps.map((s) => step(s.key, overrides[s.key] ?? base)),
  };
}

/** Cách giải tổng hợp, mỗi bước `[key, maxPoints]`. */
function synth(key: string, steps: [string, number][]): QsApproach {
  return {
    key,
    name: key,
    steps: steps.map(([k, maxPoints]) => ({ key: k, description: k, maxPoints })),
  };
}

function metAll(approach: QsApproach, only?: string[]): QsApproachRecord {
  return {
    approachKey: approach.key,
    steps: approach.steps
      .filter((s) => only === undefined || only.includes(s.key))
      .map((s) => step(s.key, 'met')),
  };
}

describe('scoreQsInvestigation', () => {
  describe('hằng số', () => {
    it('giá trị khởi đầu khớp kế hoạch', () => {
      expect(QS_MAX_VERIFIED_APPROACHES).toBe(2);
      expect(QS_APPROACH_UNVERIFIED_RATIO).toBe(0.5);
      expect(QS_AMBIGUITY_RATIO).toBe(0.1);
    });
  });

  describe('chọn cách giải và tính điểm', () => {
    it('Tích lớn nhất, mọi bước của Sliding Window đạt → 700 hundredths, scaleMax 700 (không phải 2800)', () => {
      const out = scoreQsInvestigation({
        approaches: rubric,
        records: [record('sliding_window', 'met')],
      })!;
      expect(out).not.toBeNull();
      expect(out.scored.selectedApproachKey).toBe('sliding_window');
      expect(out.scored.earnedHundredths).toBe(700);
      expect(out.scored.approachMaxHundredths).toBe(700);
      expect(out.scored.scaleMaxHundredths).toBe(700);
      // K1: không truyền điểm câu, điểm câu = M nên điểm quy đổi = điểm đạt.
      expect(out.scored.problemPointsHundredths).toBe(700);
      expect(out.scored.scoreHundredths).toBe(700);
      expect(out.scored.perStep).toHaveLength(6);
    });

    it('chọn cách có điểm đạt cao nhất trong hai cách ứng viên', () => {
      const out = scoreQsInvestigation({
        approaches: rubric,
        records: [
          // 3 bước của Sliding Window = 300.
          record('sliding_window', 'not_met', {
            sw_bounds: 'met',
            sw_track: 'met',
            sw_update: 'met',
          }),
          // Brute Force đủ 5/5 = 500.
          record('brute_force', 'met'),
        ],
      })!;
      expect(out.scored.selectedApproachKey).toBe('brute_force');
      expect(out.selectionSource).toBe('code_highest_earned');
      expect(out.candidates).toEqual([
        { approachKey: 'sliding_window', earnedHundredths: 300, approachMaxHundredths: 700 },
        { approachKey: 'brute_force', earnedHundredths: 500, approachMaxHundredths: 500 },
      ]);
    });

    it('hoà → cách đứng trước theo thứ tự rubric, selectionSource code_tie_sort_order, và đảo thứ tự records cho CÙNG kết quả', () => {
      // Sliding Window: 100 + 100 + 200 + 100 = 500; Brute Force đủ 5/5 = 500.
      const sw = record('sliding_window', 'not_met', {
        sw_bounds: 'met',
        sw_track: 'met',
        sw_logic: 'met',
        sw_update: 'met',
      });
      const bf = record('brute_force', 'met');

      const forward = scoreQsInvestigation({ approaches: rubric, records: [sw, bf] })!;
      const reversed = scoreQsInvestigation({ approaches: rubric, records: [bf, sw] })!;

      expect(forward.scored.selectedApproachKey).toBe('sliding_window');
      expect(forward.selectionSource).toBe('code_tie_sort_order');
      expect(reversed).toEqual(forward);
    });

    it('một cách ứng viên duy nhất là code_highest_earned, kể cả khi điểm bằng 0', () => {
      const out = scoreQsInvestigation({
        approaches: rubric,
        records: [record('brute_force', 'not_met')],
      })!;
      expect(out.scored.selectedApproachKey).toBe('brute_force');
      expect(out.selectionSource).toBe('code_highest_earned');
      expect(out.scored.earnedHundredths).toBe(0);
    });

    it('M tính trên MỌI cách giải của rubric: Brute Force đạt đủ 5/5 → 500, không phải 700', () => {
      const out = scoreQsInvestigation({
        approaches: rubric,
        records: [record('brute_force', 'met')],
      })!;
      expect(out.scored.selectedApproachKey).toBe('brute_force');
      expect(out.scored.earnedHundredths).toBe(500);
      expect(out.scored.approachMaxHundredths).toBe(500);
      expect(out.scored.scaleMaxHundredths).toBe(700);
      expect(out.scored.scoreHundredths).toBe(500);
    });

    it('M không co lại khi cách có bước dài nhất không được xác minh', () => {
      // Chỉ Brute Force được xác minh, nhưng M vẫn là 700 của Sliding Window.
      const out = scoreQsInvestigation({
        approaches: rubric,
        records: [record('brute_force', 'met'), record('two_pointer', 'not_met')],
      })!;
      expect(out.scored.scaleMaxHundredths).toBe(700);
    });
  });

  describe('verdict từng bước', () => {
    it('bước không có trong records là not_met; bước có rejected là not_met dù claimedVerdict là met', () => {
      const out = scoreQsInvestigation({
        approaches: rubric,
        records: [
          {
            approachKey: 'sliding_window',
            steps: [
              step('sw_bounds', 'met'),
              // sw_track không nhắc tới.
              // Bị từ chối: verdict sau sàn là not_met, agent đã khẳng định met.
              step('sw_logic', 'not_met', {
                claimedVerdict: 'met',
                rejected: 'no_valid_tool_call',
                toolCallIds: [],
                evidenceKind: 'none',
              }),
              // Phòng thủ: dù verdict còn là met, rejected vẫn thắng.
              step('sw_update', 'met', { rejected: 'fabricated_tool_call' }),
            ],
          },
        ],
      })!;
      const byKey = new Map(out.scored.perStep.map((p) => [p.stepKey, p]));
      expect(byKey.get('sw_bounds')).toMatchObject({ verdict: 'met', earnedHundredths: 100 });
      expect(byKey.get('sw_track')).toMatchObject({ verdict: 'not_met', earnedHundredths: 0 });
      expect(byKey.get('sw_logic')).toMatchObject({ verdict: 'not_met', earnedHundredths: 0 });
      expect(byKey.get('sw_update')).toMatchObject({ verdict: 'not_met', earnedHundredths: 0 });
      expect(out.scored.earnedHundredths).toBe(100);
    });

    it('partially_met = Math.round(maxHundredths/2): bước 1 điểm → 50; bước 1,25 điểm → 63', () => {
      const a = synth('a', [
        ['one', 1],
        ['one_quarter', 1.25],
      ]);
      const out = scoreQsInvestigation({
        approaches: [a],
        records: [
          {
            approachKey: 'a',
            steps: [step('one', 'partially_met'), step('one_quarter', 'partially_met')],
          },
        ],
      })!;
      const byKey = new Map(out.scored.perStep.map((p) => [p.stepKey, p.earnedHundredths]));
      expect(byKey.get('one')).toBe(50);
      expect(byKey.get('one_quarter')).toBe(63); // 62,5 làm tròn lên
      expect(out.scored.earnedHundredths).toBe(113);
    });

    it('stepKey lạ trong hồ sơ không làm hàm ném và không cộng điểm', () => {
      const out = scoreQsInvestigation({
        approaches: rubric,
        records: [
          {
            approachKey: 'brute_force',
            steps: [step('bf_loops', 'met'), step('khong_co_buoc_nay', 'met')],
          },
        ],
      })!;
      expect(out.scored.earnedHundredths).toBe(100);
    });
  });

  describe('phản biện', () => {
    const baseRecords = [record('sliding_window', 'met')];

    function challengeOf(
      status: 'confirmed' | 'refuted' | 'unverified',
      approachKey = 'sliding_window',
      stepKey = 'sw_logic',
    ): QsStoredChallenge {
      return { perStep: [{ approachKey, stepKey, status, toolCallIds: [] }], caseNotes: [] };
    }

    it('challenge: bước refuted → not_met, điểm giảm; unverified giữ nguyên điểm', () => {
      const none = scoreQsInvestigation({ approaches: rubric, records: baseRecords })!;
      const refuted = scoreQsInvestigation({
        approaches: rubric,
        records: baseRecords,
        challenge: challengeOf('refuted'),
      })!;
      const unverified = scoreQsInvestigation({
        approaches: rubric,
        records: baseRecords,
        challenge: challengeOf('unverified'),
      })!;
      const confirmed = scoreQsInvestigation({
        approaches: rubric,
        records: baseRecords,
        challenge: challengeOf('confirmed'),
      })!;

      expect(none.scored.earnedHundredths).toBe(700);
      expect(refuted.scored.earnedHundredths).toBe(500); // sw_logic (200) bị bác
      expect(refuted.scored.perStep.find((p) => p.stepKey === 'sw_logic')).toMatchObject({
        verdict: 'not_met',
        earnedHundredths: 0,
      });
      expect(unverified.scored.earnedHundredths).toBe(700);
      expect(confirmed.scored.earnedHundredths).toBe(700);
    });

    it('bước refuted của cách khác, hoặc challenge null/vắng, không đổi điểm', () => {
      const none = scoreQsInvestigation({ approaches: rubric, records: baseRecords })!;
      const otherApproach = scoreQsInvestigation({
        approaches: rubric,
        records: baseRecords,
        challenge: challengeOf('refuted', 'brute_force', 'sw_logic'),
      })!;
      const nullChallenge = scoreQsInvestigation({
        approaches: rubric,
        records: baseRecords,
        challenge: null,
      })!;
      expect(otherApproach).toEqual(none);
      expect(nullChallenge).toEqual(none);
    });

    it('bước refuted có thể làm đổi cách thắng', () => {
      // Sliding Window đủ = 700; sau khi bác sw_logic còn 500 → hoà 500 với Brute Force, vẫn theo thứ tự rubric.
      // Bác thêm sw_bounds → 400 < 500, Brute Force thắng.
      const out = scoreQsInvestigation({
        approaches: rubric,
        records: [record('sliding_window', 'met'), record('brute_force', 'met')],
        challenge: {
          perStep: [
            { approachKey: 'sliding_window', stepKey: 'sw_logic', status: 'refuted', toolCallIds: [] },
            { approachKey: 'sliding_window', stepKey: 'sw_bounds', status: 'refuted', toolCallIds: [] },
          ],
          caseNotes: [],
        },
      })!;
      expect(out.scored.selectedApproachKey).toBe('brute_force');
      expect(out.candidates.map((c) => c.earnedHundredths)).toEqual([400, 500]);
    });
  });

  describe('ambiguous', () => {
    // M = 700. A = 6,30 + 0,70.
    const A = synth('a', [
      ['a1', 6.3],
      ['a2', 0.7],
    ]);

    function pair(bSteps: [string, number][], bMet: string[]) {
      const B = synth('b', bSteps);
      return {
        approaches: [A, B],
        records: [metAll(A), metAll(B, bMet)],
      };
    }

    it('top1 − top2 đúng bằng Math.round(M × 0,1) → true (biên bao gồm)', () => {
      // A đạt 700; B đạt 630 → chênh 70 = round(700 × 0,1).
      const out = scoreQsInvestigation(
        pair(
          [
            ['b1', 6.3],
            ['b2', 0.7],
          ],
          ['b1'],
        ),
      )!;
      expect(out.candidates.map((c) => c.earnedHundredths)).toEqual([700, 630]);
      expect(out.ambiguous).toBe(true);
    });

    it('hơn ngưỡng 1 hundredth → false', () => {
      // B đạt 629 → chênh 71.
      const out = scoreQsInvestigation(
        pair(
          [
            ['b1', 6.29],
            ['b2', 0.71],
          ],
          ['b1'],
        ),
      )!;
      expect(out.candidates.map((c) => c.earnedHundredths)).toEqual([700, 629]);
      expect(out.ambiguous).toBe(false);
    });

    it('so sánh SAU khi làm tròn ngưỡng: M = 125 → ngưỡng 13 (không phải 12,5)', () => {
      const small = synth('small', [['s1', 1.25]]);
      const near = synth('near', [['n1', 1.12], ['n2', 0.13]]); // đạt n1 = 112, chênh 13
      const far = synth('far', [['f1', 1.11], ['f2', 0.14]]); // đạt f1 = 111, chênh 14
      const atEdge = scoreQsInvestigation({
        approaches: [small, near],
        records: [metAll(small), metAll(near, ['n1'])],
      })!;
      const pastEdge = scoreQsInvestigation({
        approaches: [small, far],
        records: [metAll(small), metAll(far, ['f1'])],
      })!;
      expect(atEdge.scored.scaleMaxHundredths).toBe(125);
      expect(atEdge.ambiguous).toBe(true);
      expect(pastEdge.ambiguous).toBe(false);
    });

    it('hoà điểm dương → true', () => {
      const X = synth('x', [['x1', 3]]);
      const Y = synth('y', [['y1', 3]]);
      const tie = scoreQsInvestigation({
        approaches: [X, Y],
        records: [metAll(X), metAll(Y)],
      })!;
      expect(tie.selectionSource).toBe('code_tie_sort_order');
      expect(tie.ambiguous).toBe(true);
    });

    it('chênh lớn hơn ngưỡng nhiều (700 so với 500 của Tích lớn nhất) → false', () => {
      const out = scoreQsInvestigation({
        approaches: rubric,
        records: [record('sliding_window', 'met'), record('brute_force', 'met')],
      })!;
      expect(out.candidates.map((c) => c.earnedHundredths)).toEqual([700, 500]);
      expect(out.ambiguous).toBe(false);
    });

    it('cả hai bằng 0 → false', () => {
      const out = scoreQsInvestigation({
        approaches: rubric,
        records: [record('sliding_window', 'not_met'), record('brute_force', 'not_met')],
      })!;
      expect(out.candidates.map((c) => c.earnedHundredths)).toEqual([0, 0]);
      expect(out.ambiguous).toBe(false);
    });

    it('R-A: top2 = 0 với 0 < top1 ≤ round(0,1·M) vẫn gắn ambiguous', () => {
      // M = 700 → ngưỡng 70. A đạt 50 (một phần bước 1 điểm), B đạt 0, cả hai đều được xác minh:
      // chênh 50 ≤ 70 nên mơ hồ. Chỉ "cả hai bằng 0" mới được miễn.
      const a = synth('a', [
        ['a1', 1],
        ['a2', 6],
      ]);
      const b = synth('b', [['b1', 7]]);
      const out = scoreQsInvestigation({
        approaches: [a, b],
        records: [
          { approachKey: 'a', steps: [step('a1', 'partially_met'), step('a2', 'not_met')] },
          { approachKey: 'b', steps: [step('b1', 'not_met')] },
        ],
      })!;
      expect(out.scored.scaleMaxHundredths).toBe(700);
      expect(out.candidates.map((c) => c.earnedHundredths)).toEqual([50, 0]);
      expect(out.ambiguous).toBe(true);
    });

    it('ngưỡng ambiguous dùng M của CẢ rubric, không phải M của các cách đã xác minh', () => {
      // Hai cách đã xác minh đều max 200 (M_verified = 200 → ngưỡng 20); cách `big` chưa xác minh max 1000
      // (M_all = 1000 → ngưỡng 100). A đạt 200, B đạt 140 → chênh 60: 20 < 60 ≤ 100.
      // Dùng M_verified sẽ cho false; dùng M_all cho true.
      const a = synth('a', [['a1', 2]]);
      const b = synth('b', [
        ['b1', 1.4],
        ['b2', 0.6],
      ]);
      const big = synth('big', [['big1', 10]]);
      const out = scoreQsInvestigation({
        approaches: [a, b, big],
        records: [metAll(a), metAll(b, ['b1'])],
      })!;
      expect(out.candidates.map((c) => c.earnedHundredths)).toEqual([200, 140]);
      expect(out.scored.scaleMaxHundredths).toBe(1000);
      expect(out.ambiguous).toBe(true);
    });

    it('chỉ một cách được xác minh → false', () => {
      const out = scoreQsInvestigation({
        approaches: rubric,
        records: [record('sliding_window', 'met')],
      })!;
      expect(out.ambiguous).toBe(false);
    });

    it('chênh được tính sau phản biện', () => {
      // Trước phản biện 700 vs 630 (mơ hồ). Bác a1 (630) → a chỉ còn 70, b thắng 630: chênh 560 → không mơ hồ.
      const B = synth('b', [
        ['b1', 6.3],
        ['b2', 0.7],
      ]);
      const out = scoreQsInvestigation({
        approaches: [A, B],
        records: [metAll(A), metAll(B, ['b1'])],
        challenge: {
          perStep: [{ approachKey: 'a', stepKey: 'a1', status: 'refuted', toolCallIds: [] }],
          caseNotes: [],
        },
      })!;
      expect(out.candidates.map((c) => c.earnedHundredths)).toEqual([70, 630]);
      expect(out.scored.selectedApproachKey).toBe('b');
      expect(out.ambiguous).toBe(false);
    });
  });

  describe('unverifiedBest', () => {
    it('cách tốt nhất đạt dưới 50% max của chính nó và còn cách chưa xác minh → true', () => {
      // Sliding Window đạt 300/700, bốn cách còn lại chưa được xác minh.
      const out = scoreQsInvestigation({
        approaches: rubric,
        records: [
          record('sliding_window', 'not_met', {
            sw_bounds: 'met',
            sw_track: 'met',
            sw_update: 'met',
          }),
        ],
      })!;
      expect(out.unverifiedBest).toBe(true);
    });

    it('đúng 50% → false', () => {
      // 200 (sw_logic) + 100 (sw_bounds) + 50 (sw_track một phần) = 350 = 50% của 700.
      const out = scoreQsInvestigation({
        approaches: rubric,
        records: [
          record('sliding_window', 'not_met', {
            sw_logic: 'met',
            sw_bounds: 'met',
            sw_track: 'partially_met',
          }),
        ],
      })!;
      expect(out.scored.earnedHundredths).toBe(350);
      expect(out.unverifiedBest).toBe(false);
    });

    it('dưới 50% đúng 1 hundredth → true', () => {
      const a = synth('a', [
        ['a1', 1.74],
        ['a2', 1.76],
      ]); // max 350
      const other = synth('other', [['o1', 1]]); // chưa xác minh
      const out = scoreQsInvestigation({
        approaches: [a, other],
        records: [{ approachKey: 'a', steps: [step('a1', 'met'), step('a2', 'not_met')] }],
      })!;
      expect(out.scored.earnedHundredths).toBe(174); // 174 < 175 = 50% của 350
      expect(out.unverifiedBest).toBe(true);
    });

    it('không còn cách chưa xác minh → false', () => {
      const out = scoreQsInvestigation({
        approaches: rubric,
        records: rubric.map((a) => record(a.key, 'not_met')),
      })!;
      expect(out.candidates).toHaveLength(5);
      expect(out.scored.earnedHundredths).toBe(0);
      expect(out.unverifiedBest).toBe(false);
    });

    it('cách rubric không có bước không tính là "chưa xác minh"', () => {
      const real = synth('real', [['r1', 2]]);
      const empty = synth('empty', []);
      const out = scoreQsInvestigation({
        approaches: [real, empty],
        records: [{ approachKey: 'real', steps: [step('r1', 'not_met')] }],
      })!;
      expect(out.scored.earnedHundredths).toBe(0);
      expect(out.unverifiedBest).toBe(false);
    });

    it('cách tốt nhất đạt trên 50% → false dù còn cách chưa xác minh', () => {
      const out = scoreQsInvestigation({
        approaches: rubric,
        records: [record('sliding_window', 'met')],
      })!;
      expect(out.unverifiedBest).toBe(false);
    });
  });

  describe('đầu vào không dùng được', () => {
    it('trả null khi records rỗng', () => {
      expect(scoreQsInvestigation({ approaches: rubric, records: [] })).toBeNull();
    });

    it('trả null khi approachKey lạ', () => {
      expect(
        scoreQsInvestigation({
          approaches: rubric,
          records: [{ approachKey: 'khong_co', steps: [step('x', 'met')] }],
        }),
      ).toBeNull();
    });

    it('trả null khi cách được xác minh không có bước trong rubric', () => {
      const empty = synth('empty', []);
      expect(
        scoreQsInvestigation({
          approaches: [empty],
          records: [{ approachKey: 'empty', steps: [step('x', 'met')] }],
        }),
      ).toBeNull();
    });

    it('trả null khi rubric không có cách giải nào', () => {
      expect(
        scoreQsInvestigation({
          approaches: [],
          records: [{ approachKey: 'a', steps: [step('x', 'met')] }],
        }),
      ).toBeNull();
    });

    it('rubric có một cách không có bước không làm hàm ném', () => {
      const real = synth('real', [['r1', 2]]);
      const empty = synth('empty', []);
      expect(() =>
        scoreQsInvestigation({
          approaches: [empty, real],
          records: [
            { approachKey: 'real', steps: [step('r1', 'met')] },
            { approachKey: 'empty', steps: [step('x', 'met')] },
          ],
        }),
      ).not.toThrow();
      const out = scoreQsInvestigation({
        approaches: [empty, real],
        records: [
          { approachKey: 'real', steps: [step('r1', 'met')] },
          { approachKey: 'empty', steps: [step('x', 'met')] },
        ],
      })!;
      // Chỉ `real` là ứng viên; `empty` bị bỏ qua nhưng không phá M.
      expect(out.candidates.map((c) => c.approachKey)).toEqual(['real']);
      expect(out.scored.earnedHundredths).toBe(200);
    });

    it('hai bản ghi cùng approachKey: lấy bản đầu, kết quả xác định', () => {
      const first = record('brute_force', 'met');
      const second = record('brute_force', 'not_met');
      const out = scoreQsInvestigation({ approaches: rubric, records: [first, second] })!;
      expect(out.candidates).toHaveLength(1);
      expect(out.scored.earnedHundredths).toBe(500);
    });
  });

  describe('không sửa đầu vào', () => {
    function deepFreeze<T>(value: T): T {
      if (value !== null && typeof value === 'object') {
        for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
        Object.freeze(value);
      }
      return value;
    }

    it('không đổi approaches, records, challenge (đóng băng sâu, không ném)', () => {
      const approaches = rubric.map((a) => structuredClone(a));
      const records = [record('sliding_window', 'met'), record('brute_force', 'partially_met')];
      const challenge: QsStoredChallenge = {
        perStep: [
          { approachKey: 'sliding_window', stepKey: 'sw_logic', status: 'refuted', toolCallIds: ['t1'] },
        ],
        caseNotes: [],
      };
      const snapshot = JSON.stringify({ approaches, records, challenge });
      deepFreeze(approaches);
      deepFreeze(records);
      deepFreeze(challenge);

      expect(() => scoreQsInvestigation({ approaches, records, challenge })).not.toThrow();
      expect(JSON.stringify({ approaches, records, challenge })).toBe(snapshot);
    });
  });
});
