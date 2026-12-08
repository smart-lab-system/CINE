import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { resultWith } from '../src/grading/decision/testing/result';
import { largestProductApproaches, QS_BUNDLE_CASES, qsRecord, qsStoredWith } from '../src/grading/decision/testing/qs-result';
import { ProposalService } from '../src/grading/rules/proposal.service';
import { computeQsScore } from '../src/grading/scoring/score-qs-core';
import { ScoreService } from '../src/grading/scoring/score.service';
import type { StoredInvestigation } from '../src/grading/scoring/stored-investigation';
import { forceStatus, seedResult, seedSession, SeedSession } from './helpers/grading-seed';
import {
  seedInvestigatorSession,
  seedPinnedBundle,
  seedPrices,
  seedQsRubric,
  seedRule,
  storedWith,
  unpinBundle,
} from './helpers/investigator-seed';

const SEEN = [
  { ruleKey: 'sai_bien', checkedBy: 'machine' as const },
  { ruleKey: 'ten_bien', checkedBy: 'model' as const },
];
const META = { modelUsed: 'm', tokensIn: 100, tokensOut: 20, sandboxHost: null };

/** Kết thúc một lượt chấm điều tra: quyết kết cục TRƯỚC khi ghi (§14.4), đúng lớp (§4.4), luật còn thiếu (§2.1). */
describe('ScoreService.finishAttempt (e2e)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let scores: ScoreService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    ds = app.get(DataSource);
    scores = app.get(ScoreService);
  });
  afterAll(async () => app.close());

  async function world(label: string) {
    const ctx = await seedSession(ds, label);
    await seedInvestigatorSession(ds, ctx);
    const bien = await seedRule(ds, ctx.teacherId, 'sai_bien', 'tinh_dung', { kind: 'test_group_failed', group: 'bien' });
    const ten = await seedRule(ds, ctx.teacherId, 'ten_bien', 'trinh_bay');
    await seedPrices(ds, ctx.teacherId, { [bien.ruleId]: '1.50', [ten.ruleId]: '0.50' });
    return ctx;
  }
  /** Bài `investigator` ở `ai_grading` với MỘT lượt chấm đang chạy (`outcome` NULL) là lượt hiện hành. */
  async function running(ctx: SeedSession): Promise<{ resultId: string; attemptId: string }> {
    const { resultId } = await seedResult(ds, ctx, 'investigator');
    const [a] = await ds.query(
      `INSERT INTO examcollect.grading_attempt (grading_result_id, attempt_no, triggered_by) VALUES ($1, 1, $2) RETURNING id`,
      [resultId, ctx.teacherId],
    );
    await ds.query(`UPDATE examcollect.grading_result SET current_attempt_id = $2 WHERE id = $1`, [resultId, a.id]);
    return { resultId, attemptId: a.id };
  }
  const attempt = async (id: string) =>
    (
      await ds.query(
        `SELECT outcome, ungradable_class, ungradable_reason, investigation, model_used, tokens_in, finished_at IS NOT NULL AS finished
           FROM examcollect.grading_attempt WHERE id = $1`,
        [id],
      )
    )[0];
  const result = async (id: string) =>
    (await ds.query(`SELECT status, ai_total_score, ungradable_class FROM examcollect.grading_result WHERE id = $1`, [id]))[0];
  const computations = (id: string) => ds.query(`SELECT reason, score FROM examcollect.score_computation WHERE grading_result_id = $1`, [id]);

  it('ra điểm: lượt chấm graded mang đủ hồ sơ, lượt tính initial, bài tự quyết', async () => {
    const ctx = await world('fa-scored');
    const r = await running(ctx);
    const out = await scores.finishAttempt(r.resultId, r.attemptId, storedWith(SEEN), META);
    expect(out).toMatchObject({ kind: 'scored', outcome: 'auto', scoreHundredths: 850 });
    const a = await attempt(r.attemptId);
    expect(a).toMatchObject({ outcome: 'graded', ungradable_class: null, model_used: 'm', tokens_in: 100, finished: true });
    expect(a.investigation).toMatchObject({ version: 1, ruleTable: SEEN, rulesSeen: SEEN });
    expect(await computations(r.resultId)).toEqual([{ reason: 'initial', score: '8.50' }]);
    expect(await result(r.resultId)).toMatchObject({ status: 'auto_approved', ai_total_score: '8.50' });
  });

  it('P0 — ghi prompt_version, usage_by_model và cost_usd trong CÙNG câu UPDATE đặt outcome (trigger bất biến không chặn)', async () => {
    const ctx = await world('fa-usage');
    const r = await running(ctx);
    const usageByModel = {
      investigation: { m: { inputTokens: 100, outputTokens: 20 } },
      challenge: { m: { inputTokens: 50, outputTokens: 10 } },
    };
    const out = await scores.finishAttempt(r.resultId, r.attemptId, storedWith(SEEN), {
      ...META,
      promptVersion: 'abc123def456',
      usageByModel,
      costUsd: 0.0123,
    });
    expect(out).toMatchObject({ kind: 'scored' });
    const [a] = await ds.query(
      `SELECT outcome, prompt_version, usage_by_model, cost_usd FROM examcollect.grading_attempt WHERE id = $1`,
      [r.attemptId],
    );
    expect(a.outcome).toBe('graded');
    expect(a.prompt_version).toBe('abc123def456');
    expect(a.usage_by_model).toEqual(usageByModel);
    expect(Number(a.cost_usd)).toBeCloseTo(0.0123, 4);
  });

  it('P0 — không khai gì thì ba cột mới là NULL (hành vi cũ không đổi)', async () => {
    const ctx = await world('fa-usage-none');
    const r = await running(ctx);
    await scores.finishAttempt(r.resultId, r.attemptId, storedWith(SEEN), META);
    const [a] = await ds.query(
      `SELECT prompt_version, usage_by_model, cost_usd FROM examcollect.grading_attempt WHERE id = $1`,
      [r.attemptId],
    );
    expect(a).toEqual({ prompt_version: null, usage_by_model: null, cost_usd: null });
  });

  it('P0 — lượt không chấm được vẫn ghi token đã tiêu (điều tra tốn tiền dù bài ra ungradable)', async () => {
    const ctx = await world('fa-usage-ungradable');
    const r = await running(ctx);
    const stored: StoredInvestigation = {
      ...storedWith(SEEN),
      result: resultWith({ kind: 'ungradable', ungradable: { class: 'submission', reason: 'bài nộp không có dòng mã nào (T-EMPTY-1)' } }),
    };
    const usageByModel = { investigation: { m: { inputTokens: 7, outputTokens: 3 } }, challenge: {} };
    await scores.finishAttempt(r.resultId, r.attemptId, stored, { ...META, promptVersion: 'fff000fff000', usageByModel, costUsd: null });
    const [a] = await ds.query(
      `SELECT outcome, prompt_version, usage_by_model, cost_usd FROM examcollect.grading_attempt WHERE id = $1`,
      [r.attemptId],
    );
    expect(a.outcome).toBe('ungradable');
    expect(a.prompt_version).toBe('fff000fff000');
    expect(a.usage_by_model).toEqual(usageByModel);
    expect(a.cost_usd).toBeNull();
  });

  it('cuộc điều tra tự kết luận không chấm được (bài rỗng) → lượt ungradable/submission, bài gắn cờ đúng lớp, không lượt tính', async () => {
    const ctx = await world('fa-empty');
    const r = await running(ctx);
    const stored: StoredInvestigation = {
      ...storedWith(SEEN),
      result: resultWith({ kind: 'ungradable', ungradable: { class: 'submission', reason: 'bài nộp không có dòng mã nào (T-EMPTY-1)' } }),
    };
    expect(await scores.finishAttempt(r.resultId, r.attemptId, stored, META)).toEqual({
      kind: 'ungradable',
      class: 'submission',
      reason: 'bài nộp không có dòng mã nào (T-EMPTY-1)',
    });
    expect(await attempt(r.attemptId)).toMatchObject({ outcome: 'ungradable', ungradable_class: 'submission', finished: true });
    expect(await result(r.resultId)).toMatchObject({ status: 'flagged_for_review', ai_total_score: null, ungradable_class: 'submission' });
    expect(await computations(r.resultId)).toEqual([]);
  });

  it('dưới sàn theo lõi tính điểm (gói test rỗng) → system', async () => {
    const ctx = await world('fa-floor');
    await unpinBundle(ds, ctx.sessionId);
    const r = await running(ctx);
    expect(await scores.finishAttempt(r.resultId, r.attemptId, storedWith(SEEN), META)).toMatchObject({ kind: 'ungradable', class: 'system' });
    expect(await result(r.resultId)).toMatchObject({ status: 'flagged_for_review', ungradable_class: 'system' });
  });

  it('hai bài báo cùng một luật còn thiếu (khác hoa thường, khoảng trắng) → MỘT dòng proposed, bài thứ hai không nổ', async () => {
    const ctx = await world('fa-missing');
    for (const description of ['Dùng biến toàn cục thay tham số', '  dùng  BIẾN toàn cục   thay tham số ']) {
      const r = await running(ctx);
      const stored = storedWith(SEEN);
      stored.result.verdict!.missingRules = [{ description, toolCallIds: [] }];
      await scores.finishAttempt(r.resultId, r.attemptId, stored, META);
    }
    const missing = await app.get(ProposalService).list(ctx.teacherId);
    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatchObject({
      name: 'Dùng biến toàn cục thay tham số',
      legacy: false,
      sightings: { results: 2 },
    });
  });

  it('lượt không phải lượt hiện hành, hay đã có kết cục → ném, không ghi gì', async () => {
    const ctx = await world('fa-stale');
    const r = await running(ctx);
    await scores.finishAttempt(r.resultId, r.attemptId, storedWith(SEEN), META);
    await expect(scores.finishAttempt(r.resultId, r.attemptId, storedWith(SEEN), META)).rejects.toThrow();
    expect(await computations(r.resultId)).toHaveLength(1);
  });

  it('bài từng không chấm được lớp system (lượt chấm lại) → ra điểm được, lớp lý do xoá', async () => {
    const ctx = await world('fa-regrade');
    const r = await running(ctx);
    await forceStatus(ds, r.resultId, 'ai_grading', { ungradable_class: 'system', ungradable_reason: 'sandbox chết' });
    expect(await scores.finishAttempt(r.resultId, r.attemptId, storedWith(SEEN), META)).toMatchObject({ kind: 'scored' });
    expect(await result(r.resultId)).toMatchObject({ ungradable_class: null, ai_total_score: '8.50' });
  });

  it('hỏng trước khi điều tra → finishUngradable đóng lượt đang chạy, không cần hồ sơ', async () => {
    const ctx = await world('fa-pre');
    const r = await running(ctx);
    await scores.finishUngradable(r.resultId, r.attemptId, { class: 'system', reason: 'phiên chưa ghim gói test' });
    expect(await attempt(r.attemptId)).toMatchObject({ outcome: 'ungradable', ungradable_class: 'system', investigation: null, finished: true });
    expect(await result(r.resultId)).toMatchObject({ status: 'flagged_for_review', ungradable_class: 'system' });
  });

  describe('rubric theo câu hỏi (spec B, task 8)', () => {
    /**
     * Phiên có rubric "Tích lớn nhất" (fixture pilot: Sliding Window 7, Brute Force 5, Prefix Products 6, Two-Pointer 5,
     * Logarithm 5 — M = 7, tổng mọi tiêu chí 28), gói test hai ca, và một bảng giá của giảng viên (để chứng minh nhánh
     * QS không đọc giá: `price_table_version_id` vẫn NULL).
     */
    async function qsWorld(label: string) {
      const ctx = await seedSession(ds, label);
      const approaches = await seedQsRubric(
        ds,
        ctx.rubricId,
        largestProductApproaches().map((a) => ({
          key: a.key,
          name: a.name,
          steps: a.steps.map((s) => ({ description: s.description, maxPoints: s.maxPoints })),
        })),
      );
      await seedPinnedBundle(ds, ctx);
      await seedPrices(ds, ctx.teacherId, {});
      return { ctx, approaches };
    }
    const qsResult = async (id: string) =>
      (
        await ds.query(
          `SELECT status, ai_total_score, selected_approach_key, criterion_results, flag_for_review, ungradable_class, ungradable_reason
             FROM examcollect.grading_result WHERE id = $1`,
          [id],
        )
      )[0];

    it('ra điểm QS: lượt graded, lượt tính initial có breakdown.qs, điểm thang M, khoá cách giải thắng, KHÔNG tự chốt dù bài hoàn hảo', async () => {
      const { ctx, approaches } = await qsWorld('fa-qs-scored');
      const [sw, bf] = approaches;
      const r = await running(ctx);
      // Agent nêu Brute Force trước: cách thắng do CODE chọn theo điểm đạt (7 > 5), không theo thứ tự agent nêu.
      const stored = qsStoredWith({ approaches: [qsRecord(bf, 'met'), qsRecord(sw, 'met')] });

      const out = await scores.finishAttempt(r.resultId, r.attemptId, stored, META);

      expect(out).toMatchObject({ kind: 'scored', outcome: 'flagged', scoreHundredths: 700 });
      const a = await attempt(r.attemptId);
      expect(a).toMatchObject({ outcome: 'graded', ungradable_class: null, finished: true });
      expect(a.investigation.qs).toEqual(stored.qs);
      const rows = await ds.query(
        `SELECT reason, score, breakdown, price_table_version_id FROM examcollect.score_computation WHERE grading_result_id = $1`,
        [r.resultId],
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ reason: 'initial', score: '7.00', price_table_version_id: null });
      expect(rows[0].breakdown.errors).toEqual([]);
      expect(rows[0].breakdown.perCriterion).toEqual([]);
      expect(rows[0].breakdown.ungradable).toBeNull();
      expect(rows[0].breakdown.qs).toMatchObject({
        selectedApproachKey: sw.key,
        scaleMaxHundredths: 700,
        earnedHundredths: 700,
      });
      expect(rows[0].breakdown.caseFlags.map((f: { code: string }) => f.code)).toContain('qs_auto_disabled');
      // Tiêu chí 4, 5: điểm trên thang M (7), không phải tổng mọi tiêu chí (28); về giảng viên, không auto_approved.
      expect(await qsResult(r.resultId)).toMatchObject({
        status: 'flagged_for_review',
        ai_total_score: '7.00',
        selected_approach_key: sw.key,
        criterion_results: [],
        flag_for_review: true,
        ungradable_class: null,
      });
    });

    it('QS ungradable (cạn ngân sách, không bước nào được tính điểm) → lượt ungradable, bài gắn cờ đúng lớp và lý do của lõi QS, không lượt tính', async () => {
      const { ctx, approaches } = await qsWorld('fa-qs-ungradable');
      const r = await running(ctx);
      const stored = qsStoredWith({ stopReason: 'max_tool_calls', flags: ['budget_exhausted'], approaches: [qsRecord(approaches[0], 'not_met')] });
      // Cùng lõi mà ScoreService gọi: dưới sàn thì điểm NULL, `breakdown.ungradable` khác null, không có `qs`
      // (đúng hình `ck_score_computation_below_floor`) — và kết cục lượt chấm mang ĐÚNG lớp, lý do đó.
      const expected = computeQsScore({ stored, approaches, bundleCases: QS_BUNDLE_CASES, rulerTrust: null });
      expect(expected).toMatchObject({ outcome: 'ungradable', scoreHundredths: null });
      expect(expected.breakdown.ungradable).toEqual(expected.ungradable);
      expect(expected.breakdown.qs).toBeUndefined();
      expect(expected.ungradable).toEqual({ class: 'system', reason: expect.stringMatching(/T-FLOOR-1/) });

      const out = await scores.finishAttempt(r.resultId, r.attemptId, stored, META);

      expect(out).toEqual({ kind: 'ungradable', ...expected.ungradable });
      const a = await attempt(r.attemptId);
      expect(a).toMatchObject({
        outcome: 'ungradable',
        ungradable_class: 'system',
        ungradable_reason: expected.ungradable!.reason,
        finished: true,
      });
      expect(a.investigation.qs).toEqual(stored.qs);
      expect(await qsResult(r.resultId)).toMatchObject({
        status: 'flagged_for_review',
        ai_total_score: null,
        selected_approach_key: null,
        ungradable_class: 'system',
        ungradable_reason: expected.ungradable!.reason,
      });
      expect(await computations(r.resultId)).toEqual([]);
    });

    it('lượt tính lại QS ra dưới sàn (gói test bị bỏ ghim) ghi được dòng: điểm NULL, breakdown.ungradable khác null, không qs', async () => {
      const { ctx, approaches } = await qsWorld('fa-qs-below-floor');
      const r = await running(ctx);
      await scores.finishAttempt(r.resultId, r.attemptId, qsStoredWith({ approaches: [qsRecord(approaches[0], 'met')] }), META);
      await unpinBundle(ds, ctx.sessionId);

      await ds.transaction((m) => scores.recomputeOne(m, r.resultId, 'rule_revision', null));

      const rows = await ds.query(
        `SELECT score, breakdown, price_table_version_id FROM examcollect.score_computation WHERE grading_result_id = $1 ORDER BY created_at, id`,
        [r.resultId],
      );
      expect(rows).toHaveLength(2);
      expect(rows[1].score).toBeNull();
      // Nhánh QS không tính theo bảng giá lỗi (task 14, ghi nợ Task 8): dòng dưới sàn không mang phiên bản giá nào.
      expect(rows[1].price_table_version_id).toBeNull();
      expect(rows[1].breakdown.ungradable).toEqual({ class: 'system', reason: expect.stringMatching(/gói test rỗng/) });
      expect(rows[1].breakdown.qs).toBeUndefined();
      expect(rows[1].breakdown.errors).toEqual([]);
    });
  });
});
