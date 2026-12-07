import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { largestProductApproaches, qsRecord, qsStoredWith } from '../src/grading/decision/testing/qs-result';
import { advanceStatus } from '../src/grading/lifecycle/advance';
import { CriterionWaiverService } from '../src/grading/rules/criterion-waiver.service';
import { ErrorRuleService } from '../src/grading/rules/error-rule.service';
import { PriceService } from '../src/grading/rules/price.service';
import { ScoreService } from '../src/grading/scoring/score.service';
import { TeacherReviewService } from '../src/grading/teacher-review.service';
import { seedResult, seedSession } from './helpers/grading-seed';
import {
  assignmentId,
  rubricNameOf,
  seedInvestigatorResult,
  seedInvestigatorSession,
  seedPrices,
  seedQsRubric,
  seedRule,
  storedWith,
} from './helpers/investigator-seed';

const SEEN = [
  { ruleKey: 'sai_bien', checkedBy: 'machine' as const },
  { ruleKey: 'ten_bien', checkedBy: 'model' as const },
];
const META = { modelUsed: 'm', tokensIn: 100, tokensOut: 20, sandboxHost: null };
const REAPPLY = 'grading_result.score_reapplied_after_finalize';

/**
 * Rubric theo câu hỏi ngoài các đường của bảng lỗi (spec B §5.9, Review Focus 4): đổi luật, đánh dấu tiêu chí, cầu dao
 * lớp không lỗi, xem trước giá và áp lại giá cho phiên đã chốt chỉ chạm bài của rubric chung. Điểm của bài QS đến từ
 * cách giải và bước của rubric, không từ luật hay giá — tính lại nó theo bảng lỗi là ghi một điểm sai (áp lại giá biến
 * 7,00 thành 28,00: tổng mọi cách giải, không lỗi nào để trừ).
 */
describe('Rubric theo câu hỏi ngoài tính lại tầng luật và áp lại giá (e2e)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let scores: ScoreService;
  let rules: ErrorRuleService;
  let waivers: CriterionWaiverService;
  let prices: PriceService;
  let reviews: TeacherReviewService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    ds = app.get(DataSource);
    scores = app.get(ScoreService);
    rules = app.get(ErrorRuleService);
    waivers = app.get(CriterionWaiverService);
    prices = app.get(PriceService);
    reviews = app.get(TeacherReviewService);
  }, 60_000);
  afterAll(async () => app.close());

  /**
   * Một giảng viên mới, một phiên. Rubric chung (`tinh_dung` 6, `trinh_bay` 4; `sai_bien` 1,50 máy kiểm, `ten_bien`
   * 0,50) và rubric theo câu hỏi "Tích lớn nhất" CÙNG TÊN (phiên bản 2): mọi phạm vi theo tên rubric — dòng áp dụng,
   * giá — cũng phủ lên nó, nên chỉ điều kiện loại rubric mới để nó ngoài.
   */
  async function world(label: string) {
    const ctx = await seedSession(ds, label);
    await seedInvestigatorSession(ds, ctx);
    const bien = await seedRule(ds, ctx.teacherId, 'sai_bien', 'tinh_dung', { kind: 'test_group_failed', group: 'bien' });
    const ten = await seedRule(ds, ctx.teacherId, 'ten_bien', 'trinh_bay');
    await seedPrices(ds, ctx.teacherId, { [bien.ruleId]: '1.50', [ten.ruleId]: '0.50' });
    const rubricName = await rubricNameOf(ds, ctx.rubricId);
    const [qsRubric] = await ds.query(
      `INSERT INTO examcollect.rubric (version, teacher_id, name) VALUES (2, $1, $2) RETURNING id`,
      [ctx.teacherId, rubricName],
    );
    const approaches = await seedQsRubric(
      ds,
      qsRubric.id,
      largestProductApproaches().map((a) => ({
        key: a.key,
        name: a.name,
        steps: a.steps.map((s) => ({ description: s.description, maxPoints: s.maxPoints })),
      })),
    );
    return { ctx, bien, ten, rubricName, qsRubricId: qsRubric.id as string, approaches };
  }
  type World = Awaited<ReturnType<typeof world>>;

  /** Bài QS chấm qua `finishAttempt`: Sliding Window đạt mọi bước → 7,00, `flagged_for_review` (D5, không tự chốt). */
  async function qsResult(w: World): Promise<string> {
    const { resultId } = await seedResult(ds, { ...w.ctx, rubricId: w.qsRubricId }, 'investigator');
    const [a] = await ds.query(
      `INSERT INTO examcollect.grading_attempt (grading_result_id, attempt_no, triggered_by) VALUES ($1, 1, $2) RETURNING id`,
      [resultId, w.ctx.teacherId],
    );
    await ds.query(`UPDATE examcollect.grading_result SET current_attempt_id = $2 WHERE id = $1`, [resultId, a.id]);
    const out = await scores.finishAttempt(resultId, a.id, qsStoredWith({ approaches: [qsRecord(w.approaches[0], 'met')] }), META);
    expect(out).toMatchObject({ kind: 'scored', outcome: 'flagged', scoreHundredths: 700 });
    return resultId;
  }
  /** Bài rubric chung tự quyết: `withError` → lỗi `sai_bien` (8,50); không → bài không lỗi (10,00). */
  async function rulesResult(w: World, withError = true): Promise<string> {
    const { resultId } = await seedInvestigatorResult(ds, w.ctx, withError ? storedWith(SEEN) : storedWith(SEEN, [], false));
    expect(await scores.computeInitial(resultId)).toMatchObject({ outcome: 'auto' });
    return resultId;
  }

  const computations = (id: string): Promise<{ id: string; reason: string; score: string | null }[]> =>
    ds.query(`SELECT id, reason, score FROM examcollect.score_computation WHERE grading_result_id = $1 ORDER BY created_at, id`, [id]);
  const reasonsOf = async (id: string): Promise<string[]> => (await computations(id)).map((c) => c.reason);
  const stateOf = async (id: string) =>
    (
      await ds.query(
        `SELECT status, ai_total_score, selected_approach_key, finalized_computation_id FROM examcollect.grading_result WHERE id = $1`,
        [id],
      )
    )[0];
  const finalizedScore = async (id: string): Promise<string> =>
    (
      await ds.query(
        `SELECT c.score FROM examcollect.grading_result g JOIN examcollect.score_computation c ON c.id = g.finalized_computation_id
          WHERE g.id = $1`,
        [id],
      )
    )[0].score as string;
  const reapplyLogs = (id: string) =>
    ds.query(`SELECT 1 FROM examcollect.audit_log WHERE action = $1 AND target_id = $2`, [REAPPLY, id]);

  /** Trạng thái bài QS lúc đầu: đúng một lượt tính `initial` 7,00, gắn cờ. */
  async function expectQsUntouched(id: string, before: { id: string; reason: string; score: string | null }[]): Promise<void> {
    expect(await computations(id)).toEqual(before);
    expect(await stateOf(id)).toMatchObject({ status: 'flagged_for_review', ai_total_score: '7.00' });
  }

  it('(a) sửa điều kiện một luật (rule_revision, cả giảng viên) → bài rubric chung tính lại; bài QS không thêm dòng, điểm giữ nguyên', async () => {
    const w = await world('qsc-rule');
    const qs = await qsResult(w);
    const plain = await rulesResult(w);
    const before = await computations(qs);
    expect(before).toEqual([{ id: expect.any(String), reason: 'initial', score: '7.00' }]);

    const { recompute } = await rules.revise(w.ctx.teacherId, w.ten.ruleId, {
      predicate: { kind: 'test_group_failed', group: 'bien' },
    });

    expect(recompute).toMatchObject({ recomputed: 1 });
    await expectQsUntouched(qs, before);
    expect(await reasonsOf(plain)).toEqual(['initial', 'rule_revision']);
  });

  it('(b) đánh dấu tiêu chí (criterion_waiver): trên rubric QS → không bài nào tính lại; trên rubric chung → bài rubric chung tính lại', async () => {
    const w = await world('qsc-waiver');
    const qs = await qsResult(w);
    const plain = await rulesResult(w);
    const before = await computations(qs);

    const onQs = await waivers.set(w.ctx.teacherId, w.qsRubricId, w.approaches[0].steps[0].key);
    expect(onQs.recompute).toEqual({ recomputed: 0, promoted: 0, demoted: 0, belowFloor: 0 });
    await expectQsUntouched(qs, before);

    const onRules = await waivers.set(w.ctx.teacherId, w.ctx.rubricId, 'trinh_bay');
    expect(onRules.recompute).toMatchObject({ recomputed: 1 });
    await expectQsUntouched(qs, before);
    expect(await reasonsOf(plain)).toEqual(['initial', 'criterion_waiver']);
  });

  it('(c) cầu dao lớp không lỗi tắt (noErrors) → bài rubric chung không lỗi tính lại; bài QS (errors rỗng) không', async () => {
    const w = await world('qsc-noerr');
    const qs = await qsResult(w);
    const clean = await rulesResult(w, false);
    const before = await computations(qs);

    const sum = await ds.transaction((m) =>
      scores.recomputeForTeacher(m, w.ctx.teacherId, 'auto_rule_tripped', null, { noErrors: true }),
    );

    expect(sum.recomputed).toBe(1);
    await expectQsUntouched(qs, before);
    expect(await reasonsOf(clean)).toEqual(['initial', 'auto_rule_tripped']);
  });

  it('phiên đã chốt có cả hai loại: xem trước áp giá không nêu bài QS; áp thật giữ điểm và lượt tính đã chốt của bài QS, bài rubric chung được áp giá', async () => {
    const w = await world('qsc-reapply');
    const qs = await qsResult(w);
    const plain = await rulesResult(w);
    // Bài QS sang `teacher_reviewed` như một lần xác nhận (dòng `system_confirm` trỏ lượt tính mới nhất), để chốt được.
    await ds.query(
      `INSERT INTO examcollect.teacher_review
         (grading_result_id, teacher_id, final_score, kind, confirmed_computation_id, edited_criteria, reviewed_at)
       SELECT c.grading_result_id, $2, c.score, 'system_confirm', c.id, '[]'::jsonb, clock_timestamp()
         FROM examcollect.score_computation c WHERE c.grading_result_id = $1 ORDER BY c.created_at DESC, c.id DESC LIMIT 1`,
      [qs, w.ctx.teacherId],
    );
    expect(await advanceStatus(ds.manager, qs, ['flagged_for_review'], 'teacher_reviewed', { flagForReview: false })).toBe(true);
    await reviews.finalizeGrades(w.ctx.sessionId, w.ctx.teacherId);
    const qsComputations = await computations(qs);
    const qsBefore = await stateOf(qs);
    expect(qsBefore).toMatchObject({ status: 'finalized', ai_total_score: '7.00', finalized_computation_id: qsComputations[qsComputations.length - 1].id });
    expect(await finalizedScore(qs)).toBe('7.00');

    await seedPrices(ds, w.ctx.teacherId, { [w.bien.ruleId]: '2.00', [w.ten.ruleId]: '0.50' });

    expect(await scores.previewReapply(w.ctx.sessionId, w.ctx.teacherId)).toEqual({
      changes: [
        {
          resultId: plain,
          oldScore: '8.50',
          newScore: '8.00',
          changedRules: [{ ruleId: w.bien.ruleId, ruleKey: 'sai_bien', oldDeduction: '1.50', newDeduction: '2.00' }],
        },
      ],
      skipped: [],
    });

    expect(await scores.reapplyFinalizedSession(w.ctx.sessionId, w.ctx.teacherId)).toEqual({ changed: 1 });
    expect(await stateOf(qs)).toEqual(qsBefore);
    expect(await computations(qs)).toEqual(qsComputations);
    expect(await finalizedScore(qs)).toBe('7.00');
    expect(await reapplyLogs(qs)).toHaveLength(0);
    expect(await finalizedScore(plain)).toBe('8.00');
    expect(await reapplyLogs(plain)).toHaveLength(1);
  });

  it('xem trước giá: rubric QS trùng tên với rubric đã gán luật → không nêu bài QS, kể cả khi lượt tính cũ của nó còn lỗi của luật đó', async () => {
    const w = await world('qsc-price');
    const qs = await qsResult(w);
    await rulesResult(w);
    const bienInRubric = await assignmentId(ds, w.ctx.teacherId, w.rubricName, w.bien.ruleId);

    // Lượt tính của đường QS không có lỗi nào.
    const natural = await prices.preview(w.ctx.teacherId, bienInRubric, '2.00');
    expect(natural.openSessions.map((s) => [s.sessionId, s.affected])).toEqual([[w.ctx.sessionId, 1]]);

    // Lượt tính theo bảng lỗi để lại từ trước spec B (bài rubric QS từng đi đường luật): lỗi `sai_bien` còn trong
    // `breakdown.errors` của lượt mới nhất. Chỉ điều kiện loại rubric giữ bài này ngoài xem trước.
    await ds.query(
      `INSERT INTO examcollect.score_computation
         (grading_result_id, attempt_id, price_table_version_id, rubric_id_version, test_bundle_id, reason, score, breakdown, created_by, created_at)
       SELECT grading_result_id, attempt_id, price_table_version_id, rubric_id_version, test_bundle_id, 'rule_revision', score,
              jsonb_set(breakdown, '{errors}', jsonb_build_array(jsonb_build_object('ruleId', $2::text, 'ruleKey', 'sai_bien'))),
              created_by, clock_timestamp()
         FROM examcollect.score_computation WHERE grading_result_id = $1`,
      [qs, w.bien.ruleId],
    );

    const legacy = await prices.preview(w.ctx.teacherId, bienInRubric, '2.00');
    expect(legacy.openSessions.map((s) => [s.sessionId, s.affected])).toEqual([[w.ctx.sessionId, 1]]);
    expect(legacy.finalizedSessions).toEqual([]);
  });
});
