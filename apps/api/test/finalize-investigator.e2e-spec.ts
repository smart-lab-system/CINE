import { Test } from '@nestjs/testing';
import { ConflictException, INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { largestProductApproaches, qsRecord, qsStoredWith } from '../src/grading/decision/testing/qs-result';
import { GradingService } from '../src/grading/grading.service';
import { ErrorExceptionService } from '../src/grading/review/error-exception.service';
import { ReviewGroupConfirmService } from '../src/grading/review-group/review-group-confirm.service';
import { PriceService } from '../src/grading/rules/price.service';
import { ScoreService } from '../src/grading/scoring/score.service';
import { TeacherReviewService } from '../src/grading/teacher-review.service';
import { seedResult, seedSession, SeedSession } from './helpers/grading-seed';
import {
  assignmentId,
  rubricNameOf,
  seedInvestigatorResult,
  seedInvestigatorSession,
  seedPinnedBundle,
  seedPrices,
  seedQsRubric,
  seedRule,
  storedWith,
} from './helpers/investigator-seed';

const SEEN = [
  { ruleKey: 'sai_bien', checkedBy: 'machine' as const },
  { ruleKey: 'ten_bien', checkedBy: 'model' as const },
];
const REAPPLY = 'grading_result.score_reapplied_after_finalize';
const META = { modelUsed: 'm', tokensIn: 100, tokensOut: 20, sandboxHost: null };

/**
 * Chốt điểm đường điều tra (§14.2), bảng giá ghim lúc chốt, và *"áp giá mới cho phiên đã chốt"*
 * (§2.2) — T-FIN-1, T-FIN-2, T-PIN-1, T-VER-2.
 */
describe('Chốt điểm đường điều tra và ghim giá (e2e)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let scores: ScoreService;
  let prices: PriceService;
  let reviews: TeacherReviewService;

  let teacherId: string;
  let A: SeedSession;
  let B: SeedSession;
  let bien: { ruleId: string };
  let aBien: string;
  let bBien: string;
  let v1: string;
  const resultsOf: Record<'A' | 'B', string[]> = { A: [], B: [] };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    ds = app.get(DataSource);
    scores = app.get(ScoreService);
    prices = app.get(PriceService);
    reviews = app.get(TeacherReviewService);

    // MỘT giảng viên, hai phiên dùng chung bảng lỗi và bảng giá của người đó.
    A = await seedSession(ds, 'fin-a');
    teacherId = A.teacherId;
    B = await seedSession(ds, 'fin-b', { teacherId, startHoursAgo: 10 });
    await seedInvestigatorSession(ds, A);
    await seedInvestigatorSession(ds, B);
    bien = await seedRule(ds, teacherId, 'sai_bien', 'tinh_dung', { kind: 'test_group_failed', group: 'bien' });
    const ten = await seedRule(ds, teacherId, 'ten_bien', 'trinh_bay');
    v1 = await seedPrices(ds, teacherId, { [bien.ruleId]: '1.50', [ten.ruleId]: '0.50' });
    aBien = await assignmentId(ds, teacherId, await rubricNameOf(ds, A.rubricId), bien.ruleId);
    bBien = await assignmentId(ds, teacherId, await rubricNameOf(ds, B.rubricId), bien.ruleId);
    for (const [label, ctx] of [['A', A], ['B', B]] as const) {
      for (let i = 0; i < 2; i++) {
        const { resultId } = await seedInvestigatorResult(ds, ctx, storedWith(SEEN));
        await scores.computeInitial(resultId);
        resultsOf[label].push(resultId);
      }
    }
  }, 60_000);
  afterAll(async () => app.close());

  const reapplyLogs = (ids: string[]) =>
    ds.query(
      `SELECT actor_id, old_value, new_value FROM examcollect.audit_log WHERE action = $1 AND target_id = ANY($2) ORDER BY target_id`,
      [REAPPLY, ids],
    );
  const latestComputationId = async (id: string) =>
    (
      await ds.query(
        `SELECT id FROM examcollect.score_computation WHERE grading_result_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [id],
      )
    )[0].id as string;

  it('T-FIN-2 + T-VER-2: bài tự quyết chốt thẳng, mang tên người chốt và lượt tính đã chốt, không dòng teacher_review; phiên ghim bảng giá', async () => {
    const out = await reviews.finalizeGrades(A.sessionId, teacherId);
    expect(out).toMatchObject({ finalizedDirectly: 2, acceptedAsProposed: 0, reviewedByHand: 0 });
    for (const id of resultsOf.A) {
      const [row] = await ds.query(
        `SELECT g.status, g.finalized_by, g.finalized_computation_id, c.price_table_version_id
           FROM examcollect.grading_result g
           JOIN examcollect.score_computation c ON c.id = g.finalized_computation_id
          WHERE g.id = $1`,
        [id],
      );
      expect(row).toEqual({
        status: 'finalized',
        finalized_by: teacherId,
        finalized_computation_id: await latestComputationId(id),
        price_table_version_id: v1,
      });
      expect(await ds.query(`SELECT 1 FROM examcollect.teacher_review WHERE grading_result_id = $1`, [id])).toHaveLength(0);
    }
    const [session] = await ds.query(`SELECT pinned_price_version_id FROM examcollect.exam_session WHERE id = $1`, [A.sessionId]);
    expect(session.pinned_price_version_id).toBe(v1);
  });

  it('T-PIN-1: sửa giá luật chung → phiên chưa chốt tính lại, phiên đã chốt KHÔNG đổi, không dòng audit nào; xem trước tách hai loại phiên', async () => {
    const before = await Promise.all(resultsOf.A.map(latestComputationId));
    await prices.setPrice(teacherId, aBien, '2.00', teacherId);
    await prices.setPrice(teacherId, bBien, '2.00', teacherId);
    expect(await Promise.all(resultsOf.A.map(latestComputationId))).toEqual(before);
    for (const id of resultsOf.B) {
      const [last] = await ds.query(
        `SELECT reason, score FROM examcollect.score_computation WHERE grading_result_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [id],
      );
      expect(last).toEqual({ reason: 'price_change', score: '8.00' });
    }
    expect(await reapplyLogs([...resultsOf.A, ...resultsOf.B])).toHaveLength(0);
    const pa = await prices.preview(teacherId, aBien, '2.50');
    expect(pa.finalizedSessions).toEqual([{ sessionId: A.sessionId, name: expect.any(String), affected: 2 }]);
    expect(pa.openSessions).toEqual([]);
    const pb = await prices.preview(teacherId, bBien, '2.50');
    expect(pb.openSessions.map((s) => [s.sessionId, s.affected])).toEqual([[B.sessionId, 2]]);
    expect(pb.finalizedSessions).toEqual([]);
  });

  it('T-FIN-1: áp giá mới cho phiên đã chốt → đúng N dòng audit_log mang tên người bấm, phiên ghim bản mới; bấm lại không đổi gì', async () => {
    expect(await scores.reapplyFinalizedSession(A.sessionId, teacherId)).toEqual({ changed: 2 });
    const logs = await reapplyLogs(resultsOf.A);
    expect(logs).toHaveLength(2);
    for (const log of logs) {
      expect(log.actor_id).toBe(teacherId);
      expect(log.old_value).toMatchObject({ score: '8.50', priceTableVersionId: v1 });
      expect(log.new_value).toMatchObject({
        score: '8.00',
        changedRules: [{ ruleId: bien.ruleId, ruleKey: 'sai_bien', oldDeduction: '1.50', newDeduction: '2.00' }],
      });
    }
    for (const id of resultsOf.A) {
      const [row] = await ds.query(
        `SELECT c.reason, c.score FROM examcollect.grading_result g
           JOIN examcollect.score_computation c ON c.id = g.finalized_computation_id WHERE g.id = $1`,
        [id],
      );
      expect(row).toEqual({ reason: 'finalized_reapply', score: '8.00' });
    }
    const [session] = await ds.query(`SELECT pinned_price_version_id FROM examcollect.exam_session WHERE id = $1`, [A.sessionId]);
    expect(session.pinned_price_version_id).not.toBe(v1);

    expect(await scores.reapplyFinalizedSession(A.sessionId, teacherId)).toEqual({ changed: 0 });
    expect(await reapplyLogs(resultsOf.A)).toHaveLength(2);
  });

  it('phiên chưa chốt → 409', async () => {
    await expect(scores.reapplyFinalizedSession(B.sessionId, teacherId)).rejects.toBeInstanceOf(ConflictException);
    await expect(scores.previewReapply(B.sessionId, teacherId)).rejects.toBeInstanceOf(ConflictException);
  });
});

/** Review I3: "áp giá mới cho phiên này" đổi GIÁ, không kéo luật mới hay luật về chưa-giá vào phiên đã đóng. */
describe('Áp giá mới cho phiên đã chốt — chỉ giá (e2e)', () => {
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

  /** Một phiên đã chốt, hai bài tự quyết 8,50 theo bảng giá v1 (sai_bien 1,50, ten_bien 0,50). */
  async function closedSession(label: string) {
    const ctx = await seedSession(ds, label);
    await seedInvestigatorSession(ds, ctx);
    const bien = await seedRule(ds, ctx.teacherId, 'sai_bien', 'tinh_dung', { kind: 'test_group_failed', group: 'bien' });
    const ten = await seedRule(ds, ctx.teacherId, 'ten_bien', 'trinh_bay');
    await seedPrices(ds, ctx.teacherId, { [bien.ruleId]: '1.50', [ten.ruleId]: '0.50' });
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) {
      const { resultId } = await seedInvestigatorResult(ds, ctx, storedWith(SEEN));
      await scores.computeInitial(resultId);
      ids.push(resultId);
    }
    await app.get(TeacherReviewService).finalizeGrades(ctx.sessionId, ctx.teacherId);
    return { ctx, bien, ten, ids };
  }
  const audits = (ids: string[]) =>
    ds.query(`SELECT 1 FROM examcollect.audit_log WHERE action = $1 AND target_id = ANY($2)`, [REAPPLY, ids]);

  it('luật máy kiểm MỚI có giá, khớp bài của phiên đã chốt → không đổi điểm nào, không dòng audit nào', async () => {
    const { ctx, bien, ten, ids } = await closedSession('ra-newrule');
    const moi = await seedRule(ds, ctx.teacherId, 'bien_moi', 'trinh_bay', { kind: 'test_group_failed', group: 'bien' });
    await seedPrices(ds, ctx.teacherId, { [bien.ruleId]: '1.50', [ten.ruleId]: '0.50', [moi.ruleId]: '0.30' });
    expect(await scores.previewReapply(ctx.sessionId, ctx.teacherId)).toEqual({ changes: [], skipped: [] });
    expect(await scores.reapplyFinalizedSession(ctx.sessionId, ctx.teacherId)).toEqual({ changed: 0 });
    expect(await audits(ids)).toHaveLength(0);
  });

  it('luật lúc chốt có giá nay về chưa giá → xem trước nêu ra; áp thật TỪ CHỐI cả lượt, không công bố lỗi miễn phí', async () => {
    const { ctx, bien, ten, ids } = await closedSession('ra-unpriced');
    await seedPrices(ds, ctx.teacherId, { [bien.ruleId]: null, [ten.ruleId]: '0.50' });
    const skipped = [...ids].sort().map((resultId) => ({ resultId, reason: 'unpriced', ruleKeys: ['sai_bien'] }));
    expect(await scores.previewReapply(ctx.sessionId, ctx.teacherId)).toEqual({ changes: [], skipped });
    await expect(scores.reapplyFinalizedSession(ctx.sessionId, ctx.teacherId)).rejects.toBeInstanceOf(ConflictException);
    expect(await audits(ids)).toHaveLength(0);
  });

  it('xem trước trả đúng điểm cũ / mới từng bài và KHÔNG ghi gì', async () => {
    const { ctx, bien, ten, ids } = await closedSession('ra-preview');
    await seedPrices(ds, ctx.teacherId, { [bien.ruleId]: '2.00', [ten.ruleId]: '0.50' });
    const [{ n: before }] = await ds.query(`SELECT count(*)::int AS n FROM examcollect.score_computation`);
    const preview = await scores.previewReapply(ctx.sessionId, ctx.teacherId);
    expect(preview.skipped).toEqual([]);
    expect(preview.changes.map((c) => [c.oldScore, c.newScore])).toEqual([
      ['8.50', '8.00'],
      ['8.50', '8.00'],
    ]);
    expect(preview.changes.map((c) => c.resultId)).toEqual([...ids].sort());
    const [{ n: after }] = await ds.query(`SELECT count(*)::int AS n FROM examcollect.score_computation`);
    expect(after).toBe(before);
    expect(await audits(ids)).toHaveLength(0);
  });
});

/**
 * Chốt điểm bài rubric theo câu hỏi đường điều tra (spec B §5.9, bảng consumers: `teacher-review.service.ts:120,263,292`
 * — chứng minh). Bài QS không bao giờ tự quyết (D5) nên luôn tới tay giảng viên: còn gắn cờ thì chặn chốt; xác nhận
 * (`qs:<id>`) hay chấm tay thì chốt được. Nhánh investigator của `finalizeGrades` đọc điểm lượt tính, không đọc lỗi.
 */
describe('Chốt điểm bài rubric theo câu hỏi đường điều tra (e2e)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let scores: ScoreService;
  let reviews: TeacherReviewService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    ds = app.get(DataSource);
    scores = app.get(ScoreService);
    reviews = app.get(TeacherReviewService);
  }, 60_000);
  afterAll(async () => app.close());

  /** Phiên có rubric theo câu hỏi "Tích lớn nhất" (M = 7, tổng mọi bước = 28) và gói test hai ca ghim sẵn. */
  async function qsSession(label: string) {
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
    return { ctx, approaches };
  }
  type QsWorld = Awaited<ReturnType<typeof qsSession>>;

  /** Một bài QS qua `finishAttempt`. Mặc định Sliding Window đạt mọi bước → 7,00, `flagged_for_review`. */
  async function qsGraded(w: QsWorld, stored = qsStoredWith({ approaches: [qsRecord(w.approaches[0], 'met')] })) {
    const { resultId } = await seedResult(ds, w.ctx, 'investigator');
    const [a] = await ds.query(
      `INSERT INTO examcollect.grading_attempt (grading_result_id, attempt_no, triggered_by) VALUES ($1, 1, $2) RETURNING id`,
      [resultId, w.ctx.teacherId],
    );
    await ds.query(`UPDATE examcollect.grading_result SET current_attempt_id = $2 WHERE id = $1`, [resultId, a.id]);
    const out = await scores.finishAttempt(resultId, a.id, stored, META);
    return { resultId, out };
  }
  const rowOf = async (id: string) =>
    (
      await ds.query(
        `SELECT g.status, g.finalized_by, g.finalized_computation_id, c.score AS finalized_score
           FROM examcollect.grading_result g
           LEFT JOIN examcollect.score_computation c ON c.id = g.finalized_computation_id
          WHERE g.id = $1`,
        [id],
      )
    )[0];
  const latestComputation = async (id: string): Promise<{ id: string; score: string | null } | undefined> =>
    (
      await ds.query(
        `SELECT id, score FROM examcollect.score_computation WHERE grading_result_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`,
        [id],
      )
    )[0];
  const viewOf = async (w: QsWorld, id: string) =>
    (await app.get(GradingService).listForSession(w.ctx.sessionId)).find((v) => v.id === id)!;

  it('bài QS còn gắn cờ chặn chốt (409); xác nhận qs:<id> rồi chốt → finalized, trỏ lượt tính mang điểm, điểm công bố 7 (thang M, không 28)', async () => {
    const w = await qsSession('fin-qs-confirm');
    const { resultId: qs, out } = await qsGraded(w);
    expect(out).toMatchObject({ kind: 'scored', outcome: 'flagged', scoreHundredths: 700 });

    await expect(reviews.finalizeGrades(w.ctx.sessionId, w.ctx.teacherId)).rejects.toBeInstanceOf(ConflictException);
    expect(await rowOf(qs)).toMatchObject({ status: 'flagged_for_review', finalized_computation_id: null });

    expect(await app.get(ReviewGroupConfirmService).confirmGroup(w.ctx.sessionId, w.ctx.teacherId, { key: `qs:${qs}` })).toEqual({
      confirmed: 1,
      skipped: [],
    });
    const latest = await latestComputation(qs);

    expect(await reviews.finalizeGrades(w.ctx.sessionId, w.ctx.teacherId)).toEqual({
      reviewedByHand: 1,
      acceptedAsProposed: 0,
      finalizedDirectly: 0,
    });
    expect(await rowOf(qs)).toEqual({
      status: 'finalized',
      finalized_by: w.ctx.teacherId,
      finalized_computation_id: latest!.id,
      finalized_score: '7.00',
    });
    expect(await viewOf(w, qs)).toMatchObject({ currentScore: 7, currentScoreSource: 'finalized' });
  });

  it('chấm tay bài QS: có lượt tính mang điểm → trỏ lượt đó, điểm công bố là điểm tay; bài QS không chấm được (không lượt tính) + chấm tay → finalized_computation_id NULL', async () => {
    const w = await qsSession('fin-qs-manual');
    const { resultId: scored } = await qsGraded(w);
    // Hồ sơ không có khối `qs` → không chấm được (thiếu dữ liệu bước), không dòng lượt tính nào.
    const { resultId: ungradable, out } = await qsGraded(w, qsStoredWith({ qs: null }));
    expect(out).toMatchObject({ kind: 'ungradable' });
    expect(await latestComputation(ungradable)).toBeUndefined();

    const exceptions = app.get(ErrorExceptionService);
    expect(await exceptions.setManualScore(w.ctx.teacherId, scored, '5.50')).toEqual({ score: '5.50', status: 'teacher_reviewed' });
    expect(await exceptions.setManualScore(w.ctx.teacherId, ungradable, '4.00')).toEqual({ score: '4.00', status: 'teacher_reviewed' });
    const scoredLatest = await latestComputation(scored);

    expect(await reviews.finalizeGrades(w.ctx.sessionId, w.ctx.teacherId)).toEqual({
      reviewedByHand: 2,
      acceptedAsProposed: 0,
      finalizedDirectly: 0,
    });
    expect(await rowOf(scored)).toEqual({
      status: 'finalized',
      finalized_by: w.ctx.teacherId,
      finalized_computation_id: scoredLatest!.id,
      finalized_score: '7.00',
    });
    expect(await rowOf(ungradable)).toEqual({
      status: 'finalized',
      finalized_by: w.ctx.teacherId,
      finalized_computation_id: null,
      finalized_score: null,
    });
    expect(await viewOf(w, scored)).toMatchObject({ currentScore: 5.5, currentScoreSource: 'manual' });
    expect(await viewOf(w, ungradable)).toMatchObject({ currentScore: 4, currentScoreSource: 'manual' });
  });
});
