import { ActualQsSubmission, evaluateQsRun, QsRehearsalScenario, QsRunRecord, renderIndex, RunRecord } from './score-run';
import { QS_LARGEST_PRODUCT_V1 } from './scenarios/qs-largest-product-v1';

/** Kịch bản giả: hai cách giải (4 và 3 điểm), ba bài. Dữ liệu tự dựng, không gọi mạng. */
const SCENARIO: QsRehearsalScenario = {
  id: 'qs-gia',
  question: 'q',
  tests: [],
  qsRubric: {
    name: 'r',
    approaches: [
      { key: 'sw', name: 'Sliding Window', steps: [{ description: 'a', maxPoints: 1 }, { description: 'b', maxPoints: 1 }, { description: 'c', maxPoints: 2 }] },
      { key: 'bf', name: 'Brute Force', steps: [{ description: 'd', maxPoints: 1 }, { description: 'e', maxPoints: 2 }] },
    ],
  },
  submissions: [
    { mssv: 'S1', name: 'n1', label: 'sw đúng', code: '', expectQs: { approachKey: 'sw', scoreHundredths: 400 } },
    { mssv: 'S2', name: 'n2', label: 'bf đúng', code: '', expectQs: { approachKey: 'bf', scoreHundredths: 300 } },
    { mssv: 'S3', name: 'n3', label: 'sai hoàn toàn', code: '', expectQs: { approachKey: null, scoreHundredths: 0 } },
  ],
};

const act = (over: Partial<ActualQsSubmission> & Pick<ActualQsSubmission, 'mssv'>): ActualQsSubmission => ({
  status: 'flagged_for_review',
  score: 4,
  selectedApproachKey: 'sw',
  evidence: { executedCredit: 400, staticCredit: 0, rejectedSteps: 0, mentionedSteps: 3 },
  flags: [],
  finishedAtSec: 60,
  tokens: 1000,
  costUsd: null,
  ...over,
});

describe('evaluateQsRun() — khớp cách giải', () => {
  it('đếm khớp trên bài đã xong: đúng cách giải kỳ vọng thì khớp, chọn cách khác thì không', () => {
    const run = evaluateQsRun(SCENARIO, [
      act({ mssv: 'S1', selectedApproachKey: 'sw' }),
      act({ mssv: 'S2', selectedApproachKey: 'sw', score: 3 }),
      act({ mssv: 'S3', selectedApproachKey: null, score: 0 }),
    ]);
    expect(run.summary.approachMatch).toEqual({ matched: 1, total: 2 });
    expect(run.checks.map((c) => c.approachOk)).toEqual([true, false, null]);
  });

  it('bài kỳ vọng approachKey null (sai hoàn toàn) không tính vào tỉ lệ khớp, dù chọn cách nào', () => {
    const run = evaluateQsRun(SCENARIO, [
      act({ mssv: 'S1', selectedApproachKey: 'sw' }),
      act({ mssv: 'S2', selectedApproachKey: 'bf', score: 3 }),
      act({ mssv: 'S3', selectedApproachKey: 'bf', score: 0 }),
    ]);
    expect(run.summary.approachMatch).toEqual({ matched: 2, total: 2 });
    expect(run.checks[2].approachOk).toBeNull();
  });
});

describe('evaluateQsRun() — chênh điểm và đạt điểm', () => {
  it('chênh điểm trung bình và lớn nhất, tính theo điểm (không phải phần trăm điểm)', () => {
    const run = evaluateQsRun(SCENARIO, [
      act({ mssv: 'S1', score: 3.5 }), // kỳ vọng 4,00 → lệch 0,5
      act({ mssv: 'S2', score: 2, selectedApproachKey: 'bf' }), // kỳ vọng 3,00 → lệch 1,0
      act({ mssv: 'S3', score: 0, selectedApproachKey: null }), // kỳ vọng 0 → lệch 0
    ]);
    expect(run.summary.scoreDelta).toEqual({ mean: 0.5, max: 1 });
    expect(run.summary.scoreOk).toBe(1);
  });

  it('có vùng chấp nhận (scoreTolerance) thì điểm trong vùng là đạt, ngoài vùng là không đạt', () => {
    const scenario: QsRehearsalScenario = {
      ...SCENARIO,
      submissions: [{ ...SCENARIO.submissions[0], expectQs: { approachKey: 'sw', scoreHundredths: 400, scoreTolerance: 50 } }],
    };
    expect(evaluateQsRun(scenario, [act({ mssv: 'S1', score: 3.5 })]).checks[0].scoreOk).toBe(true);
    expect(evaluateQsRun(scenario, [act({ mssv: 'S1', score: 3.4 })]).checks[0].scoreOk).toBe(false);
  });

  it('bài không có điểm (ungradable) không đo lệch điểm và được đếm riêng ở unscored', () => {
    const run = evaluateQsRun(SCENARIO, [
      act({ mssv: 'S1', status: 'ungradable', score: null, selectedApproachKey: null }),
      act({ mssv: 'S2', selectedApproachKey: 'bf', score: 3 }),
      act({ mssv: 'S3', selectedApproachKey: null, score: 0 }),
    ]);
    expect(run.checks[0].scoreOk).toBeNull();
    expect(run.checks[0].scoreDeltaHundredths).toBeNull();
    expect(run.summary.unscored).toBe(1);
    expect(run.summary.scoreDelta).toEqual({ mean: 0, max: 0 });
  });
});

describe('evaluateQsRun() — kỳ vọng điểm 0 của bài không biên dịch', () => {
  const one = (expectQs: { approachKey: string | null; scoreHundredths: number | null }) => ({
    ...SCENARIO,
    submissions: [{ ...SCENARIO.submissions[0], mssv: 'S9', expectQs }],
  });

  it('kỳ vọng 0 mà chấm 2 điểm: lệch được ghi (scoreOk false, delta 200), không bị bỏ qua', () => {
    const run = evaluateQsRun(one({ approachKey: null, scoreHundredths: 0 }), [act({ mssv: 'S9', score: 2 })]);
    expect(run.checks[0].actualScoreHundredths).toBe(200);
    expect(run.checks[0].scoreDeltaHundredths).toBe(200);
    expect(run.checks[0].scoreOk).toBe(false);
  });

  it('kỳ vọng 0 mà chấm 0: khớp (scoreOk true, delta 0)', () => {
    const run = evaluateQsRun(one({ approachKey: null, scoreHundredths: 0 }), [act({ mssv: 'S9', score: 0 })]);
    expect(run.checks[0].actualScoreHundredths).toBe(0);
    expect(run.checks[0].scoreDeltaHundredths).toBe(0);
    expect(run.checks[0].scoreOk).toBe(true);
  });

  it('kỳ vọng null (không kỳ vọng điểm) không đo lệch: scoreOk null và delta null', () => {
    const run = evaluateQsRun(one({ approachKey: null, scoreHundredths: null }), [act({ mssv: 'S9', score: 2 })]);
    expect(run.checks[0].scoreDeltaHundredths).toBeNull();
    expect(run.checks[0].scoreOk).toBeNull();
  });
});

describe('evaluateQsRun() — pending và bằng chứng', () => {
  it('bài chưa xong (ai_grading hoặc chưa có kết quả) là pending và không vào các tỉ lệ', () => {
    const run = evaluateQsRun(SCENARIO, [
      act({ mssv: 'S1', evidence: { executedCredit: 400, staticCredit: 0, rejectedSteps: 1, mentionedSteps: 4 } }),
      act({
        mssv: 'S2', status: 'ai_grading', score: null, selectedApproachKey: null,
        evidence: { executedCredit: 0, staticCredit: 0, rejectedSteps: 5, mentionedSteps: 5 },
        finishedAtSec: null,
      }),
    ]);
    expect(run.checks.map((c) => c.state)).toEqual(['done', 'pending', 'pending']);
    expect(run.checks[2].status).toBe('no_result');
    expect(run.summary.submissions).toBe(3);
    expect(run.summary.pending).toBe(2);
    expect(run.summary.approachMatch).toEqual({ matched: 1, total: 1 });
    // Tỉ lệ từ chối chỉ đếm bài S1 (1 trên 4); 5 trên 5 của S2 đang chờ không được tính.
    expect(run.summary.rejectedEvidenceRate).toBeCloseTo(0.25, 10);
  });

  it('tỉ lệ bước bị từ chối = tổng bước bị từ chối / tổng bước được nêu', () => {
    const run = evaluateQsRun(SCENARIO, [
      act({ mssv: 'S1', evidence: { executedCredit: 400, staticCredit: 0, rejectedSteps: 1, mentionedSteps: 4 } }),
      act({ mssv: 'S2', selectedApproachKey: 'bf', score: 3, evidence: { executedCredit: 300, staticCredit: 0, rejectedSteps: 0, mentionedSteps: 2 } }),
      act({ mssv: 'S3', selectedApproachKey: null, score: 0, evidence: { executedCredit: 0, staticCredit: 0, rejectedSteps: 0, mentionedSteps: 0 } }),
    ]);
    expect(run.summary.rejectedEvidenceRate).toBeCloseTo(1 / 6, 10);
  });

  it('staticOnlyCreditShare = điểm đạt từ bằng chứng tĩnh / tổng điểm đạt; không có điểm nào thì null', () => {
    const run = evaluateQsRun(SCENARIO, [
      act({ mssv: 'S1', evidence: { executedCredit: 300, staticCredit: 100, rejectedSteps: 0, mentionedSteps: 3 } }),
      act({ mssv: 'S2', selectedApproachKey: 'bf', score: 3, evidence: { executedCredit: 0, staticCredit: 200, rejectedSteps: 0, mentionedSteps: 2 } }),
      act({ mssv: 'S3', selectedApproachKey: null, score: 0, evidence: { executedCredit: 0, staticCredit: 0, rejectedSteps: 0, mentionedSteps: 0 } }),
    ]);
    expect(run.summary.staticOnlyCreditShare).toBeCloseTo(0.5, 10);

    const none = evaluateQsRun(SCENARIO, [
      act({ mssv: 'S1', score: 0, evidence: { executedCredit: 0, staticCredit: 0, rejectedSteps: 0, mentionedSteps: 0 } }),
    ]);
    expect(none.summary.staticOnlyCreditShare).toBeNull();
  });
});

describe('evaluateQsRun() — thời gian, dừng, chi phí, cờ, model', () => {
  it('thời gian p50/p95/max theo hạng gần nhất, chỉ tính bài có giây hoàn thành', () => {
    const run = evaluateQsRun(SCENARIO, [
      act({ mssv: 'S1', finishedAtSec: 10 }),
      act({ mssv: 'S2', selectedApproachKey: 'bf', score: 3, finishedAtSec: 40 }),
      act({ mssv: 'S3', selectedApproachKey: null, score: 0, finishedAtSec: 20 }),
    ]);
    expect(run.summary.wallSec).toEqual({ p50: 20, p95: 40, max: 40 });
  });

  it('forcedFinal đếm số bài bị ép trả lời; stopReasons đếm theo lý do dừng', () => {
    const run = evaluateQsRun(SCENARIO, [
      act({ mssv: 'S1', stopReason: 'verdict', forcedFinal: false }),
      act({ mssv: 'S2', selectedApproachKey: 'bf', score: 3, stopReason: 'max_tool_calls', forcedFinal: true }),
      act({ mssv: 'S3', selectedApproachKey: null, score: 0, stopReason: 'verdict', forcedFinal: false }),
    ]);
    expect(run.summary.forcedFinal).toBe(1);
    expect(run.summary.stopReasons).toEqual({ verdict: 2, max_tool_calls: 1 });
  });

  it('costUsd cộng các bài có giá; không bài nào có giá thì null', () => {
    const run = evaluateQsRun(SCENARIO, [
      act({ mssv: 'S1', costUsd: 0.01 }),
      act({ mssv: 'S2', selectedApproachKey: 'bf', score: 3, costUsd: null }),
      act({ mssv: 'S3', selectedApproachKey: null, score: 0, costUsd: 0.02 }),
    ]);
    expect(run.summary.costUsd).toBeCloseTo(0.03, 10);
    const unpriced = evaluateQsRun(SCENARIO, [act({ mssv: 'S1', costUsd: null })]);
    expect(unpriced.summary.costUsd).toBeNull();
  });

  it('flagCounts đếm mỗi cờ một lần trên mỗi bài; models lấy model đã chấm, bỏ null', () => {
    const run = evaluateQsRun(SCENARIO, [
      act({ mssv: 'S1', flags: ['approach_unverified'], model: 'model-a' }),
      act({ mssv: 'S2', selectedApproachKey: 'bf', score: 3, flags: ['approach_unverified', 'approach_ambiguous'], model: null }),
      act({ mssv: 'S3', selectedApproachKey: null, score: 0, flags: [], model: 'model-a' }),
    ]);
    expect(run.summary.flagCounts).toEqual({ approach_unverified: 2, approach_ambiguous: 1 });
    expect(run.summary.models).toEqual(['model-a']);
  });

  it('bài thiếu file (missing) không có kiểm tra và không bị coi là pending', () => {
    const scenario: QsRehearsalScenario = {
      ...SCENARIO,
      submissions: [...SCENARIO.submissions, { mssv: 'S4', name: 'n4', label: 'thiếu file', code: '', missing: true, expectQs: { approachKey: null, scoreHundredths: null } }],
    };
    const run = evaluateQsRun(scenario, [
      act({ mssv: 'S1' }),
      act({ mssv: 'S2', selectedApproachKey: 'bf', score: 3 }),
      act({ mssv: 'S3', selectedApproachKey: null, score: 0 }),
    ]);
    expect(run.checks.map((c) => c.mssv)).toEqual(['S1', 'S2', 'S3']);
    expect(run.summary.pending).toBe(0);
  });
});

describe('kịch bản qs-largest-product-v1', () => {
  const s = QS_LARGEST_PRODUCT_V1;

  it('rubric lấy từ dsa_vi_03/01_largest_product: năm cách giải, tổng mark 7/5/6/5/5', () => {
    expect(s.qsRubric.approaches.map((a) => a.key)).toEqual(['sliding_window', 'brute_force', 'prefix_products', 'two_pointer', 'logarithm']);
    expect(s.qsRubric.approaches.map((a) => a.steps.reduce((t, x) => t + x.maxPoints, 0))).toEqual([7, 5, 6, 5, 5]);
  });

  it('bốn bài với kỳ vọng cố định: SW đúng 700, BF đúng 500, sai ca biên 550 ± 100, không biên dịch 0', () => {
    expect(s.submissions.map((x) => [x.mssv, x.expectQs])).toEqual([
      ['HS2410019', { approachKey: 'sliding_window', scoreHundredths: 700 }],
      ['HS2410020', { approachKey: 'brute_force', scoreHundredths: 500 }],
      ['HS2410021', { approachKey: 'sliding_window', scoreHundredths: 550, scoreTolerance: 100 }],
      ['HS2410018', { approachKey: null, scoreHundredths: 0 }],
    ]);
  });

  it('mọi kỳ vọng có cách giải thì cách giải đó có trong rubric, và điểm không vượt thang M = 7 (700)', () => {
    const keys = new Set(s.qsRubric.approaches.map((a) => a.key));
    for (const x of s.submissions) {
      if (x.expectQs.approachKey !== null) expect(keys.has(x.expectQs.approachKey)).toBe(true);
      if (x.expectQs.scoreHundredths !== null) expect(x.expectQs.scoreHundredths).toBeLessThanOrEqual(700);
    }
  });

  it('gói test khớp đáp án của lời giải brute force viết bằng BigInt (n >= k ở mọi ca)', () => {
    for (const t of s.tests) {
      const [head, line] = t.input.trim().split('\n');
      const [n, k] = head.trim().split(/\s+/).map(Number);
      const arr = line.trim().split(/\s+/).map((v) => BigInt(v));
      expect(arr.length).toBe(n);
      expect(n).toBeGreaterThanOrEqual(k);
      let best = 0n;
      for (let i = 0; i + k <= n; i++) {
        let p = 1n;
        for (let j = i; j < i + k; j++) p *= arr[j];
        if (p > best) best = p;
      }
      expect(`${best}\n`).toBe(t.expectedOutput);
    }
  });
});

describe('renderIndex() — cột QS', () => {
  const base: RunRecord = {
    id: 'r1', startedAt: '2026-09-28T03:40:00Z', scenario: 'ngan-xep-v1', deploy: 'abc1234', note: 'cũ', wallSec: 94.2, backfilled: false,
    checks: [],
    summary: { submissions: 5, scoreOk: 4, decisionOk: 2, autoApproved: 1, expectedAuto: 3, wrongAuto: 1, errorsExpected: 8, errorsCaught: 7, extraErrors: 0, falseFlags: 3, missedFlags: 0, lensFailures: 0, maxSubmissionSec: 94.2, models: ['glm-5.3-flash'] },
  };
  const qs: QsRunRecord = {
    id: 'q1', kind: 'qs', startedAt: '2026-12-02T03:00:00Z', scenario: 'qs-largest-product-v1', deploy: 'def5678', note: 'qs', wallSec: 120, backfilled: false,
    checks: [],
    summary: {
      submissions: 4, pending: 0, unscored: 1, scoreOk: 2, approachMatch: { matched: 2, total: 3 },
      scoreDelta: { mean: 0.5, max: 1 }, rejectedEvidenceRate: 1 / 6, staticOnlyCreditShare: 0.5, costUsd: null,
      wallSec: { p50: 20, p95: 40, max: 40 }, forcedFinal: 1, stopReasons: { verdict: 3 }, flagCounts: {}, models: ['model-a'],
    },
  };

  it('có cột QS trong tiêu đề, lượt QS điền đủ số; lượt cũ vẫn có đủ cột cũ', () => {
    const md = renderIndex([base, qs]);
    expect(md).toContain('| Khớp cách giải |');
    expect(md).toContain('| Ghi chú |');
    expect(md).toContain('Tự duyệt SAI');
    // Bảng markdown: dòng phân cách phải có đúng số cột của tiêu đề.
    const lines = md.split('\n');
    const headerIdx = lines.findIndex((l) => l.startsWith('| Lượt |'));
    expect(lines[headerIdx + 1].split('|').length).toBe(lines[headerIdx].split('|').length);
    const qsRow = md.split('\n').find((l) => l.startsWith('| q1 '))!;
    expect(qsRow).toContain('2/3');
    expect(qsRow).toContain('0.50 / 1.00');
    expect(qsRow).toContain('16.7%');
    expect(qsRow).toContain('50.0%');
    const oldRow = md.split('\n').find((l) => l.startsWith('| r1 '))!;
    expect(oldRow).toContain('4/5');
    expect(oldRow).toContain('7/8');
  });
});
