import type { DataSource } from 'typeorm';
import * as breaker from '../auto-breaker/breaker-queries';
import { loadResultDetail } from './result-detail';
import * as scoreInputs from './score-inputs';
import type { GradingResultEntity } from '../entities/grading-result.entity';

function resultEntity(over: Partial<GradingResultEntity> = {}): GradingResultEntity {
  return {
    id: 'r1',
    pipeline: 'investigator',
    aiTotalScore: null,
    status: 'ai_graded',
    ungradableClass: null,
    ungradableReason: null,
    currentAttemptId: 'a1',
    ...over,
  } as unknown as GradingResultEntity;
}

/** Không có lượt tính điểm nào (`computation: null`), không có luật bị mismatch — nhánh ngắn nhất
 *  để kiểm riêng `challengeNotes`, không phải để kiểm mọi nhánh của loadResultDetail() (đã có từ
 *  trước bước 6, không thuộc phạm vi plan này). */
function mockQueries(ds: DataSource, attemptInvestigation: unknown): void {
  (ds.manager.query as jest.Mock) = jest.fn().mockResolvedValueOnce([]); // latestComputationRow → null
  (ds.query as unknown as jest.Mock) = jest
    .fn()
    .mockResolvedValueOnce([{ investigation: attemptInvestigation }]) // attempt
    .mockResolvedValueOnce([{ latestComputationScore: null, finalizedComputationScore: null, latestManualScore: null }]) // scoreSource
    .mockResolvedValueOnce([]); // latestReview
}

function fakeDataSource(): DataSource {
  return { manager: { query: jest.fn() }, query: jest.fn() } as unknown as DataSource;
}

describe('loadResultDetail() — challengeNotes (bước 6)', () => {
  it('challengeNotes lấy từ stored.challenge.caseNotes', async () => {
    const ds = fakeDataSource();
    mockQueries(ds, {
      version: 1,
      result: { kind: 'ungradable', ungradable: { class: 'system', reason: 'x' } },
      rulesSeen: [],
      ruleTable: [],
      modelCeiling: 1,
      challenge: { perError: [], caseNotes: [{ lens: 'gian_lan', suspected: true, concluded: true, note: 'x' }] },
    });
    const detail = await loadResultDetail(ds, resultEntity());
    expect(detail.challengeNotes).toEqual([{ lens: 'gian_lan', suspected: true, concluded: true, note: 'x' }]);
  });

  it('hồ sơ trước bước 6 (không có field challenge) → challengeNotes và challengeVerdicts rỗng, không lỗi', async () => {
    const ds = fakeDataSource();
    mockQueries(ds, {
      version: 1,
      result: { kind: 'ungradable', ungradable: { class: 'system', reason: 'x' } },
      rulesSeen: [],
      ruleTable: [],
      modelCeiling: 1,
    });
    const detail = await loadResultDetail(ds, resultEntity());
    expect(detail.challengeNotes).toEqual([]);
    expect(detail.challengeVerdicts).toEqual([]);
  });

  it('challengeVerdicts: mỗi (lăng kính per-error, lỗi) một dòng, kèm lý do khi unverified — kể cả khi lăng kính XÁC NHẬN', async () => {
    const ds = fakeDataSource();
    mockQueries(ds, {
      version: 1,
      result: { kind: 'ungradable', ungradable: { class: 'system', reason: 'x' } },
      rulesSeen: [],
      ruleTable: [],
      modelCeiling: 1,
      challenge: {
        perError: [
          {
            challenger: 'tinh_dung',
            perError: [
              { ruleKey: 'thieu_chu_thich', status: 'unverified', toolCallIds: [], reason: 'hết 4 lượt mà chưa kết luận' },
              { ruleKey: 'ro_ri_bo_nho', status: 'confirmed', toolCallIds: ['tinh_dung-tc-2'] },
            ],
          },
          { challenger: 'qua_tay', perError: [{ ruleKey: 'thieu_chu_thich', status: 'confirmed', toolCallIds: [] }] },
        ],
        caseNotes: [],
      },
    });
    const detail = await loadResultDetail(ds, resultEntity());
    expect(detail.challengeVerdicts).toEqual([
      { lens: 'tinh_dung', ruleKey: 'thieu_chu_thich', status: 'unverified', reason: 'hết 4 lượt mà chưa kết luận', toolCallIds: [] },
      { lens: 'tinh_dung', ruleKey: 'ro_ri_bo_nho', status: 'confirmed', reason: null, toolCallIds: ['tinh_dung-tc-2'] },
      { lens: 'qua_tay', ruleKey: 'thieu_chu_thich', status: 'confirmed', reason: null, toolCallIds: [] },
    ]);
  });

  it('bài chưa từng có lượt chấm nào (currentAttemptId null) → challengeNotes rỗng, không lỗi', async () => {
    const ds = fakeDataSource();
    (ds.manager.query as jest.Mock) = jest.fn().mockResolvedValueOnce([]);
    (ds.query as unknown as jest.Mock) = jest
      .fn()
      .mockResolvedValueOnce([{ latestComputationScore: null, finalizedComputationScore: null, latestManualScore: null }])
      .mockResolvedValueOnce([]);
    const detail = await loadResultDetail(ds, resultEntity({ currentAttemptId: null }));
    expect(detail.challengeNotes).toEqual([]);
  });
});

/**
 * Định tuyến theo nội dung SQL, không theo thứ tự gọi: một lượt đọc có nhiều truy vấn, thứ tự dễ đổi. `seen` (nếu có)
 * nhận mọi câu SQL đã chạy, theo thứ tự.
 */
function routedDataSource(routes: [RegExp, unknown][], seen?: string[]): DataSource {
  const query = jest.fn(async (sql: string) => {
    seen?.push(sql);
    const hit = routes.find(([pattern]) => pattern.test(sql));
    if (!hit) throw new Error(`không có route cho SQL: ${sql.slice(0, 90)}`);
    return hit[1];
  });
  return { manager: { query }, query } as unknown as DataSource;
}

describe('loadResultDetail() — hồ sơ có lượt tính điểm (Task 13, E1)', () => {
  const stored = {
    version: 1,
    modelCeiling: 1,
    rulesSeen: [],
    ruleTable: [],
    result: {
      kind: 'verdict',
      verdict: null,
      rejected: [],
      ungradable: null,
      flags: [],
      confidenceCap: 1,
      replay: null,
      summary: '',
      investigation: {
        toolCalls: [{ id: 'tc-1', tool: 'run_tests', status: 'ok', structuredRef: 'tc-1' }],
        structuredResults: {
          'tc-1': {
            kind: 'run_tests',
            compile: null,
            aborted: false,
            host: null,
            cases: [
              { name: 'c1', group: 'bien', status: 'pass', diff: null, ms: 3 },
              { name: 'c2', group: 'bien', status: 'fail', diff: '- 4\n+ 5', ms: 5 },
            ],
          },
        },
      },
      usage: { inputTokens: 0, outputTokens: 0 },
    },
  };

  function fixture(): DataSource {
    return routedDataSource([
      // Loại rubric đã ghim (`rubricKindOfResult`, spec B): rubric chung.
      [/SELECT rb\.kind FROM examcollect\.grading_result/, [{ kind: 'qa' }]],
      [/test_bundle_id, breakdown FROM examcollect\.score_computation/, [{
        id: 'c-1', score: '7.00', price_table_version_id: 'pv-1', test_bundle_id: 'b-1',
        breakdown: {
          errors: [{ ruleId: 'rule-1', revisionId: 'rev-1', ruleKey: 'sai_ca_bien', criterionKey: 'c', source: 'llm_only', toolCallIds: [], deductionHundredths: 100, counted: 'counted' }],
          perCriterion: [], caseFlags: [], errorFlags: [], confidence: 0.5, mismatchedRules: [], notConsidered: [], ungradable: null,
        },
      }]],
      [/FROM examcollect\.grading_attempt/, [{ investigation: stored }]],
      [/SELECT es\.teacher_id FROM examcollect\.grading_result/, [{ teacher_id: 't-1' }]],
      [/v\.description, v\.predicate FROM examcollect\.error_rule/, [{ id: 'rule-1', name: 'Sai ca biên', description: 'Thiếu ca biên', predicate: { kind: 'test_group_failed', group: 'bien' } }]],
      [/FROM examcollect\.audit_rule_label/, [{ n: '3', disagreements: '1' }]],
      [/scope = 'rule' AND rule_id = \$2/, [{ open: true }]],
      [/FROM examcollect\.audit_no_error_label/, [{ n: '2', disagreements: '0' }]],
      [/scope = 'no_error' AND reset_at IS NULL/, [{ open: false }]],
      [/FROM examcollect\.grading_test_bundle WHERE id/, [{ id: 'b-1', version: 2, origin: 'teacher', filename: 'de.json', approved_at: new Date('2026-10-20') }]],
      [/FROM examcollect\.grading_test_case WHERE bundle_id/, [
        { caseKey: 'c1', group: 'bien', input: '1', expectedOutput: '2', constraintQuote: 'Đọc n', autoDroppedReason: null },
        { caseKey: 'c2', group: 'bien', input: '2', expectedOutput: '4', constraintQuote: null, autoDroppedReason: null },
      ]],
      [/JOIN examcollect\.rubric rb ON rb\.id = g\.rubric_id_version/, [{ name: 'Lập trình C' }]],
      [/FROM examcollect\.rubric_error re/, [{ rule_id: 'rule-1', revision_id: 'rev-1', rule_key: 'sai_ca_bien', criterion_key: 'c', predicate: { kind: 'test_group_failed', group: 'bien' }, deduction: '1.00' }]],
      [/FROM examcollect\.grading_result g\s+LEFT JOIN examcollect\.score_computation fc/, [{ latestComputationScore: '7.00', finalizedComputationScore: null, latestManualScore: null }]],
      [/FROM examcollect\.teacher_review tr/, []],
    ]);
  }

  it('lỗi mang luật và mô tả, điều kiện đo, và độ khớp; cầu dao đang mở thì paused = true', async () => {
    const detail = await loadResultDetail(fixture(), resultEntity());
    expect(detail.breakdown?.errors[0]).toMatchObject({
      ruleName: 'Sai ca biên',
      ruleDescription: 'Thiếu ca biên',
      predicate: { kind: 'test_group_failed', group: 'bien' },
      agreement: { n: 3, disagreements: 1, paused: true },
    });
  });

  it('bảng đóng góp confidence và độ khớp của lớp không lỗi', async () => {
    const detail = await loadResultDetail(fixture(), resultEntity());
    expect(detail.confidenceTerms).toEqual([{ ruleKey: 'sai_ca_bien', source: 'llm_only', cap: 0.5, deductionHundredths: 100 }]);
    expect(detail.noErrorAgreement).toEqual({ n: 2, disagreements: 0, paused: false });
  });

  it('gói test: ca chạy có kết quả, ca không chạy là not_run, luật đang trừ được đánh dấu', async () => {
    const detail = await loadResultDetail(fixture(), resultEntity());
    expect(detail.testBundle).toMatchObject({ id: 'b-1', version: 2, origin: 'teacher', approved: true, caseCount: 2 });
    const bien = detail.testBundle!.groups.find((g) => g.group === 'bien')!;
    expect(bien.cases.map((c) => [c.caseKey, c.status])).toEqual([
      ['c2', 'fail'],
      ['c1', 'pass'],
    ]);
    expect(bien.rules).toEqual([{ ruleId: 'rule-1', ruleKey: 'sai_ca_bien', deductionHundredths: 100, triggered: true }]);
  });

  it('hồ sơ cũ không có modelCeiling → bảng đóng góp rỗng; bài không ghim gói test → testBundle null', async () => {
    const legacy = { ...stored, modelCeiling: undefined };
    const ds = routedDataSource([
      [/SELECT rb\.kind FROM examcollect\.grading_result/, [{ kind: 'qa' }]],
      [/test_bundle_id, breakdown FROM examcollect\.score_computation/, [{
        id: 'c-1', score: '7.00', price_table_version_id: null, test_bundle_id: null,
        breakdown: {
          errors: [{ ruleId: 'rule-1', revisionId: 'rev-1', ruleKey: 'sai_ca_bien', criterionKey: 'c', source: 'llm_only', toolCallIds: [], deductionHundredths: 100, counted: 'counted' }],
          perCriterion: [], caseFlags: [], errorFlags: [], confidence: 0.5, mismatchedRules: [], notConsidered: [], ungradable: null,
        },
      }]],
      [/FROM examcollect\.grading_attempt/, [{ investigation: legacy }]],
      [/SELECT es\.teacher_id FROM examcollect\.grading_result/, [{ teacher_id: 't-1' }]],
      [/v\.description, v\.predicate FROM examcollect\.error_rule/, []],
      [/FROM examcollect\.audit_rule_label/, [{ n: '0', disagreements: '0' }]],
      [/scope = 'rule' AND rule_id = \$2/, [{ open: false }]],
      [/FROM examcollect\.audit_no_error_label/, [{ n: '0', disagreements: '0' }]],
      [/scope = 'no_error' AND reset_at IS NULL/, [{ open: false }]],
      [/FROM examcollect\.grading_result g\s+LEFT JOIN examcollect\.score_computation fc/, [{ latestComputationScore: '7.00', finalizedComputationScore: null, latestManualScore: null }]],
      [/FROM examcollect\.teacher_review tr/, []],
    ]);
    const detail = await loadResultDetail(ds, resultEntity());
    expect(detail.confidenceTerms).toEqual([]);
    expect(detail.testBundle).toBeNull();
  });

  it('rubric chung (cũ lẫn mới): qs = null, không có khối qs nào được dựng', async () => {
    const detail = await loadResultDetail(fixture(), resultEntity());
    expect(detail.qs).toBeNull();
    expect(detail.breakdown?.qs).toBeUndefined();
  });
});

/**
 * Rubric theo câu hỏi (spec B §5.9, bảng consumers `result-detail.ts:113-141`): không có luật, giá hay cầu dao để đọc —
 * mọi thứ của bài nằm trong `stored.qs` và `breakdown.qs`. Không có route nào cho câu đọc luật, độ khớp hay giá trong
 * nguồn dữ liệu giả dưới: gọi tới là ném "không có route", nên ca xanh chứng minh KHÔNG có câu đọc đó.
 */
describe('loadResultDetail() — bài rubric theo câu hỏi', () => {
  const qs = {
    version: 1,
    approaches: [
      {
        approachKey: 'sliding_window',
        steps: [
          { stepKey: 'sliding_window_s1', verdict: 'met', claimedVerdict: 'met', toolCallIds: ['tc-1'], evidenceKind: 'executed', note: null },
          {
            stepKey: 'sliding_window_s2',
            verdict: 'not_met',
            claimedVerdict: 'met',
            toolCallIds: [],
            evidenceKind: 'none',
            note: 'dẫn mã bịa',
            rejected: 'fabricated_tool_call',
          },
        ],
      },
    ],
    selectionReason: 'Bài dùng hai con trỏ trượt qua mảng',
    rejectedApproaches: [{ approachKey: 'la', reason: 'unknown_approach' }],
    rejectedSteps: [{ approachKey: 'sliding_window', stepKey: 'sliding_window_s2', reason: 'fabricated_tool_call' }],
    challenge: {
      perStep: [{ approachKey: 'sliding_window', stepKey: 'sliding_window_s1', status: 'confirmed', toolCallIds: ['tinh_dung-tc-1'] }],
      caseNotes: [{ lens: 'gian_lan', suspected: false, concluded: true, note: 'không thấy dấu hiệu gian lận' }],
    },
  };
  const qsStored = {
    version: 1,
    modelCeiling: 0.8,
    rulesSeen: [],
    ruleTable: [],
    // Đường QS không chạy phản biện của bảng lỗi: phản biện theo bước nằm trong `qs.challenge`.
    challenge: null,
    result: {
      kind: 'verdict',
      verdict: null,
      rejected: [],
      ungradable: null,
      flags: [],
      confidenceCap: 1,
      replay: null,
      summary: '',
      investigation: {
        toolCalls: [{ id: 'tc-1', tool: 'run_tests', status: 'ok', structuredRef: 'tc-1' }],
        structuredResults: {
          'tc-1': {
            kind: 'run_tests',
            compile: null,
            aborted: false,
            host: null,
            cases: [
              { name: 'c1', group: 'co_ban', status: 'pass', diff: null, ms: 3 },
              { name: 'c2', group: 'bien', status: 'fail', diff: '- 4\n+ 5', ms: 5 },
            ],
          },
        },
      },
      usage: { inputTokens: 0, outputTokens: 0 },
    },
    qs,
  };
  const qsBreakdown = {
    selectedApproachKey: 'sliding_window',
    selectionSource: 'code_highest_earned',
    approachMaxHundredths: 700,
    scaleMaxHundredths: 700,
    earnedHundredths: 300,
    problemPointsHundredths: 700,
    candidates: [{ approachKey: 'sliding_window', earnedHundredths: 300, approachMaxHundredths: 700 }],
    perStep: [],
  };

  /** Nguồn giả của bài QS: lượt tính mang điểm 3,00/7, gói test hai ca, rubric đã ghim `kind = 'qs'`. */
  function qsFixture(over: { stored?: unknown; computation?: unknown[] } = {}) {
    const seen: string[] = [];
    const ds = routedDataSource([
      [/test_bundle_id, breakdown FROM examcollect\.score_computation/, over.computation ?? [{
        id: 'c-1', score: '3.00', price_table_version_id: null, test_bundle_id: 'b-1',
        breakdown: {
          errors: [], perCriterion: [], caseFlags: [{ code: 'qs_auto_disabled', detail: 'luôn do giảng viên duyệt' }], errorFlags: [],
          confidence: 0.8, mismatchedRules: [], notConsidered: [], ungradable: null, qs: qsBreakdown,
        },
      }]],
      [/FROM examcollect\.grading_attempt/, [{ investigation: over.stored ?? qsStored }]],
      [/SELECT rb\.kind FROM examcollect\.grading_result/, [{ kind: 'qs' }]],
      [/FROM examcollect\.grading_test_bundle WHERE id/, [{ id: 'b-1', version: 1, origin: 'teacher', filename: null, approved_at: new Date('2026-12-01') }]],
      [/FROM examcollect\.grading_test_case WHERE bundle_id/, [
        { caseKey: 'c1', group: 'co_ban', input: '1', expectedOutput: '1', constraintQuote: null, autoDroppedReason: null },
        { caseKey: 'c2', group: 'bien', input: '2', expectedOutput: '4', constraintQuote: null, autoDroppedReason: null },
      ]],
      [/FROM examcollect\.grading_result g\s+LEFT JOIN examcollect\.score_computation fc/, [{ latestComputationScore: '3.00', finalizedComputationScore: null, latestManualScore: null }]],
      [/FROM examcollect\.teacher_review tr/, []],
    ], seen);
    return { ds, seen };
  }

  afterEach(() => jest.restoreAllMocks());

  it('khối qs đọc từ stored.qs: lý do chọn, cách giải đã xác minh, hai danh sách bị từ chối, phản biện theo bước', async () => {
    const detail = await loadResultDetail(qsFixture().ds, resultEntity());
    expect(detail.qs).toEqual({
      selectionReason: qs.selectionReason,
      approaches: qs.approaches,
      rejectedApproaches: qs.rejectedApproaches,
      rejectedSteps: qs.rejectedSteps,
      challenge: qs.challenge,
    });
    expect(detail.breakdown?.qs).toEqual(qsBreakdown);
    expect(detail.currentScore).toBe(3);
  });

  it('breakdown.errors và confidenceTerms rỗng; challengeNotes lấy từ qs.challenge.caseNotes; không kết luận per-error nào', async () => {
    const detail = await loadResultDetail(qsFixture().ds, resultEntity());
    expect(detail.breakdown?.errors).toEqual([]);
    expect(detail.confidenceTerms).toEqual([]);
    expect(detail.challengeNotes).toEqual(qs.challenge.caseNotes);
    expect(detail.challengeVerdicts).toEqual([]);
    expect(detail.noErrorAgreement).toEqual({ n: 0, disagreements: 0, paused: false });
  });

  it('gói test: ca chạy có kết quả, nhưng không nhóm nào mang luật', async () => {
    const detail = await loadResultDetail(qsFixture().ds, resultEntity());
    expect(detail.testBundle).toMatchObject({ id: 'b-1', caseCount: 2, unmeasuredRules: [] });
    expect(detail.testBundle!.groups.map((g) => [g.group, g.rules])).toEqual([
      ['co_ban', []],
      ['bien', []],
    ]);
    expect(detail.testBundle!.groups.flatMap((g) => g.cases.map((c) => [c.caseKey, c.status]))).toEqual([
      ['c1', 'pass'],
      ['c2', 'fail'],
    ]);
  });

  it('KHÔNG đọc luật, giá, độ khớp hay cầu dao: không gọi loadRuleSnapshots / đếm nhãn / hỏi cầu dao, không câu SQL nào chạm các bảng đó', async () => {
    const spies = [
      jest.spyOn(scoreInputs, 'loadRuleSnapshots'),
      jest.spyOn(scoreInputs, 'teacherOfResult'),
      jest.spyOn(breaker, 'countRuleLabelsSinceReset'),
      jest.spyOn(breaker, 'countNoErrorLabelsSinceReset'),
      jest.spyOn(breaker, 'isRuleBreakerOpen'),
      jest.spyOn(breaker, 'isNoErrorBreakerOpen'),
    ];
    const { ds, seen } = qsFixture();
    await loadResultDetail(ds, resultEntity());
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    expect(seen.filter((sql) => /error_rule|rubric_error|audit_rule_label|audit_no_error_label|auto_rule_breaker/.test(sql))).toEqual([]);
  });

  it('bài QS chưa có lượt tính (dưới sàn khi chấm): qs vẫn đọc từ hồ sơ, challengeNotes từ qs.challenge, không đọc gì thêm', async () => {
    const { ds } = qsFixture({ computation: [] });
    const detail = await loadResultDetail(ds, resultEntity());
    expect(detail.breakdown).toBeNull();
    expect(detail.qs?.selectionReason).toBe(qs.selectionReason);
    expect(detail.challengeNotes).toEqual(qs.challenge.caseNotes);
    expect(detail.testBundle).toBeNull();
  });

  it('hồ sơ QS chưa có phản biện (qs.challenge null) → challengeNotes rỗng, qs.challenge null', async () => {
    const { ds } = qsFixture({ stored: { ...qsStored, qs: { ...qs, challenge: null } } });
    const detail = await loadResultDetail(ds, resultEntity());
    expect(detail.challengeNotes).toEqual([]);
    expect(detail.qs?.challenge).toBeNull();
  });
});
