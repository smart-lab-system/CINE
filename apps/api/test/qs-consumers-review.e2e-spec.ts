import { ConflictException, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { PostgresExceptionFilter } from '../src/common/postgres-exception.filter';
import { largestProductApproaches, qsRecord, qsStoredWith } from '../src/grading/decision/testing/qs-result';
import { SubmitReviewDto } from '../src/grading/dto/submit-review.dto';
import { GradingService } from '../src/grading/grading.service';
import { ErrorRuleService } from '../src/grading/rules/error-rule.service';
import { PriceService } from '../src/grading/rules/price.service';
import { ScoreService } from '../src/grading/scoring/score.service';
import { TeacherReviewService } from '../src/grading/teacher-review.service';
import { createTestAccount } from './helpers/create-account';
import { scoreResult, seedResult, seedSession } from './helpers/grading-seed';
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

/**
 * Rubric theo câu hỏi trên các đường sửa điểm của giảng viên (spec B §5.9, bảng consumers của task 10): bỏ / giữ lỗi
 * không có nghĩa (không có lỗi), chấm tay cả bài có trần là M — tổng cao nhất giữa các cách giải — chứ không phải tổng
 * mọi tiêu chí ("Tích lớn nhất": 7, không phải 28), và đường duyệt theo tiêu chí trả lời bằng câu nói về chấm tay.
 */
describe('Rubric theo câu hỏi trong bỏ lỗi, chấm tay và duyệt tiêu chí (e2e)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let scores: ScoreService;
  let rules: ErrorRuleService;
  let prices: PriceService;
  let reviews: TeacherReviewService;
  const stamp = Date.now();
  const PASSWORD = 'correct-horse-battery';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.useGlobalFilters(new PostgresExceptionFilter());
    await app.init();
    ds = app.get(DataSource);
    scores = app.get(ScoreService);
    rules = app.get(ErrorRuleService);
    prices = app.get(PriceService);
    reviews = app.get(TeacherReviewService);
  }, 60_000);
  afterAll(async () => app.close());

  async function login(label: string): Promise<{ id: string; token: string }> {
    const email = `qsrev_${label}_${stamp}@example.com`;
    const id = await createTestAccount(ds, { email, password: PASSWORD, role: 'teacher' });
    const res = await request(app.getHttpServer()).post('/auth/login').send({ email, password: PASSWORD });
    return { id, token: res.body.accessToken as string };
  }

  /**
   * Một giảng viên, một phiên: rubric chung của phiên (`tinh_dung` 6, `trinh_bay` 4; `sai_bien` 1,50 máy kiểm,
   * `ten_bien` 0,50) và rubric theo câu hỏi "Tích lớn nhất" riêng (7, 5, 6, 5, 5: M = 7, tổng mọi bước = 28).
   */
  async function world(label: string) {
    const owner = await login(label);
    const ctx = await seedSession(ds, `qsrev-${label}`, { teacherId: owner.id, deliverableType: 'code_project', language: 'cpp' });
    await seedInvestigatorSession(ds, ctx);
    const bien = await seedRule(ds, ctx.teacherId, 'sai_bien', 'tinh_dung', { kind: 'test_group_failed', group: 'bien' });
    const ten = await seedRule(ds, ctx.teacherId, 'ten_bien', 'trinh_bay');
    await seedPrices(ds, ctx.teacherId, { [bien.ruleId]: '1.50', [ten.ruleId]: '0.50' });
    const [qsRubric] = await ds.query(`INSERT INTO examcollect.rubric (version, teacher_id, name) VALUES (1, $1, $2) RETURNING id`, [
      ctx.teacherId,
      `Tích lớn nhất ${label} ${stamp}`,
    ]);
    const approaches = await seedQsRubric(
      ds,
      qsRubric.id,
      largestProductApproaches().map((a) => ({
        key: a.key,
        name: a.name,
        steps: a.steps.map((s) => ({ description: s.description, maxPoints: s.maxPoints })),
      })),
    );
    const [{ total }] = await ds.query(`SELECT sum(max_points)::text AS total FROM examcollect.rubric_criterion WHERE rubric_id = $1`, [
      qsRubric.id,
    ]);
    // Trần cũ của chấm tay là tổng mọi tiêu chí: 28,00. M là 7,00.
    expect(total).toBe('28.00');
    return { owner, ctx, bien, ten, qsRubricId: qsRubric.id as string, approaches };
  }
  type World = Awaited<ReturnType<typeof world>>;

  /** Bài QS đường điều tra chấm qua `finishAttempt`: Sliding Window đạt mọi bước → 7,00, `flagged_for_review` (D5). */
  async function qsInvestigator(w: World): Promise<string> {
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
  /** Bài QS đường một lượt: điểm AI 7,00 (thang M, như `resolveAndScoreQs`), gắn cờ chờ duyệt. */
  async function qsOneShot(w: World): Promise<string> {
    const { resultId } = await seedResult(ds, { ...w.ctx, rubricId: w.qsRubricId }, 'one_shot');
    await scoreResult(ds, resultId, '7.00');
    await ds.query(`UPDATE examcollect.grading_result SET status = 'flagged_for_review' WHERE id = $1`, [resultId]);
    return resultId;
  }
  /** Bài rubric chung có lỗi `sai_bien` (8,50), tự quyết. */
  async function rulesResult(w: World): Promise<string> {
    const { resultId } = await seedInvestigatorResult(ds, w.ctx, storedWith(SEEN));
    expect(await scores.computeInitial(resultId)).toMatchObject({ outcome: 'auto' });
    return resultId;
  }

  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const postException = (w: World, id: string, body: object) =>
    request(app.getHttpServer()).post(`/grading-results/${id}/error-exceptions`).set(as(w.owner.token)).send(body);
  const postManual = (w: World, id: string, score: string) =>
    request(app.getHttpServer()).post(`/grading-results/${id}/manual-score`).set(as(w.owner.token)).send({ score });

  const statusOf = async (id: string): Promise<string> =>
    (await ds.query(`SELECT status FROM examcollect.grading_result WHERE id = $1`, [id]))[0].status as string;
  const reviewsOf = (id: string): Promise<{ kind: string; final_score: string | null }[]> =>
    ds.query(`SELECT kind, final_score FROM examcollect.teacher_review WHERE grading_result_id = $1 ORDER BY reviewed_at, id`, [id]);
  const computations = (id: string): Promise<{ id: string; reason: string; score: string | null }[]> =>
    ds.query(`SELECT id, reason, score FROM examcollect.score_computation WHERE grading_result_id = $1 ORDER BY created_at, id`, [id]);
  const currentOf = async (w: World, id: string) =>
    (await app.get(GradingService).listForSession(w.ctx.sessionId)).find((v) => v.id === id)!;

  it('bỏ / giữ lỗi trên bài QS đường điều tra → 409 nói rubric theo câu hỏi không có lỗi; không dòng teacher_review, không lượt tính mới', async () => {
    const w = await world('exc');
    const qs = await qsInvestigator(w);
    const before = await computations(qs);
    expect(before).toEqual([{ id: expect.any(String), reason: 'initial', score: '7.00' }]);

    for (const direction of ['exclude', 'include']) {
      const res = await postException(w, qs, { ruleId: w.bien.ruleId, direction }).expect(409);
      expect(res.body.message).toMatch(/rubric theo câu hỏi/i);
      expect(res.body.message).toMatch(/không có lỗi/);
    }

    expect(await reviewsOf(qs)).toEqual([]);
    // `recomputeOne` đứng sau cửa này: bài QS không bao giờ tới đó, nên không có lượt tính `error_exception` nào.
    expect(await computations(qs)).toEqual(before);
    expect(await statusOf(qs)).toBe('flagged_for_review');
  });

  it('chấm tay bài QS đường điều tra: trần là M = 7 — "7" và "7.00" nhận, "7.01" và "28" → 400 vượt trần; bài sang teacher_reviewed và từ đó không lượt tính lại nào đổi điểm (§2.2)', async () => {
    const w = await world('manual');
    const qs = await qsInvestigator(w);
    await rulesResult(w);
    const before = await computations(qs);

    for (const over of ['7.01', '28', '28.00']) {
      const res = await postManual(w, qs, over).expect(400);
      expect(res.body.message).toBe('Điểm vượt trần của rubric (7.00)');
    }
    expect(await reviewsOf(qs)).toEqual([]);
    expect(await statusOf(qs)).toBe('flagged_for_review');

    expect((await postManual(w, qs, '7').expect(201)).body).toEqual({ score: '7.00', status: 'teacher_reviewed' });
    expect((await postManual(w, qs, '7.00').expect(201)).body).toEqual({ score: '7.00', status: 'teacher_reviewed' });
    // Điểm tay khác điểm lượt tính để thấy nguồn: điểm hiện tại là điểm tay.
    expect((await postManual(w, qs, '6.50').expect(201)).body).toEqual({ score: '6.50', status: 'teacher_reviewed' });
    expect(await reviewsOf(qs)).toEqual([
      { kind: 'manual_score', final_score: '7.00' },
      { kind: 'manual_score', final_score: '7.00' },
      { kind: 'manual_score', final_score: '6.50' },
    ]);
    expect(await currentOf(w, qs)).toMatchObject({ currentScore: 6.5, currentScoreSource: 'manual', status: 'teacher_reviewed' });

    // Mọi đường tính lại của giảng viên: đổi luật (cả giảng viên), đổi giá, cầu dao lớp không lỗi.
    await rules.revise(w.ctx.teacherId, w.ten.ruleId, { predicate: { kind: 'test_group_failed', group: 'bien' } });
    await prices.setPrice(w.ctx.teacherId, await assignmentId(ds, w.ctx.teacherId, await rubricNameOf(ds, w.ctx.rubricId), w.bien.ruleId), '2.00', w.ctx.teacherId);
    await ds.transaction((m) => scores.recomputeForTeacher(m, w.ctx.teacherId, 'auto_rule_tripped', null, { noErrors: true }));

    expect(await computations(qs)).toEqual(before);
    expect(await currentOf(w, qs)).toMatchObject({ currentScore: 6.5, currentScoreSource: 'manual', status: 'teacher_reviewed' });
  });

  it('chấm tay bài QS đường một lượt: CÙNG trần M = 7 (trần cũ là tổng mọi tiêu chí, 28)', async () => {
    const w = await world('oneshot');
    const qs = await qsOneShot(w);

    for (const over of ['7.01', '28']) {
      const res = await postManual(w, qs, over).expect(400);
      expect(res.body.message).toBe('Điểm vượt trần của rubric (7.00)');
    }
    expect(await reviewsOf(qs)).toEqual([]);
    expect((await postManual(w, qs, '7.00').expect(201)).body).toEqual({ score: '7.00', status: 'teacher_reviewed' });
    expect(await statusOf(qs)).toBe('teacher_reviewed');
  });

  it('duyệt theo tiêu chí bài QS đường điều tra → 409 nhắc chấm tay, KHÔNG nhắc bỏ lỗi; bài rubric chung giữ câu cũ', async () => {
    const w = await world('review');
    const qs = await qsInvestigator(w);
    const plain = await rulesResult(w);
    const grading = app.get(GradingService);
    const dto = { criteria: [] } as unknown as SubmitReviewDto;

    const qsError = await reviews.review(await grading.findResultForOwner(qs, w.ctx.teacherId), w.ctx.teacherId, dto).catch((e: unknown) => e);
    expect(qsError).toBeInstanceOf(ConflictException);
    const qsMessage = (qsError as ConflictException).message;
    expect(qsMessage).toMatch(/chấm tay/);
    expect(qsMessage).not.toMatch(/bỏ lỗi/);
    expect(qsMessage).toMatch(/rubric theo câu hỏi/i);

    const plainError = await reviews
      .review(await grading.findResultForOwner(plain, w.ctx.teacherId), w.ctx.teacherId, dto)
      .catch((e: unknown) => e);
    expect(plainError).toBeInstanceOf(ConflictException);
    expect((plainError as ConflictException).message).toBe(
      'Bài chấm theo bảng lỗi — sửa điểm bằng bỏ lỗi hoặc chấm tay, không bằng sửa tiêu chí',
    );

    expect(await reviewsOf(qs)).toEqual([]);
    expect(await statusOf(qs)).toBe('flagged_for_review');
  });
});
