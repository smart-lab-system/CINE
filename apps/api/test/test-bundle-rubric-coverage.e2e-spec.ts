import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { PostgresExceptionFilter } from '../src/common/postgres-exception.filter';
import { createTestAccount } from './helpers/create-account';
import { TestBundleService } from '../src/grading/test-bundle/test-bundle.service';
import { ensureDefaultProblem } from '../src/grading/problem/resolve-problem-config';
import { seedCriterion, seedSession } from './helpers/grading-seed';
import { rubricNameOf, seedAssignment, seedRuleOnly } from './helpers/investigator-seed';

/** Chi tiết gói test trả độ phủ rubric (đợt 1): nhóm của luật máy trong rubric CỦA CÂU mà gói thuộc về. */
describe('Chi tiết gói test — độ phủ rubric (e2e)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let bundles: TestBundleService;
  const stamp = Date.now();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.useGlobalFilters(new PostgresExceptionFilter());
    await app.init();
    ds = app.get(DataSource);
    bundles = app.get(TestBundleService);
  }, 60_000);
  afterAll(async () => {
    await app.close();
  }, 60_000);

  async function login(label: string): Promise<{ id: string; token: string }> {
    const email = `bundlecov_${label}_${stamp}@example.com`;
    const id = await createTestAccount(ds, { email, password: 'correct-horse-battery', role: 'teacher' });
    const res = await request(app.getHttpServer()).post('/auth/login').send({ email, password: 'correct-horse-battery' });
    return { id, token: res.body.accessToken as string };
  }
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });

  /** Phiên code của một giảng viên đăng nhập được, rubric một tiêu chí `dung_dan`. */
  async function codeSession(label: string, teacherId: string) {
    const ctx = await seedSession(ds, label, { teacherId, deliverableType: 'code_project', language: 'cpp' });
    await seedCriterion(ds, ctx.rubricId, 'dung_dan', 10);
    return { ctx, rubricName: await rubricNameOf(ds, ctx.rubricId) };
  }

  async function groupRule(teacherId: string, rubricName: string, ruleKey: string, group: string) {
    const rule = await seedRuleOnly(ds, teacherId, ruleKey, { kind: 'test_group_failed', group }, 'active');
    await seedAssignment(ds, teacherId, rubricName, rule.ruleId, 'dung_dan');
    return rule;
  }

  const kase = (caseKey: string, group: string) => ({ caseKey, group, input: '1\n', expectedOutput: '1\n' });

  it('gói của câu 1: mỗi nhóm của rubric kèm số ca và luật; nhóm không có ca → caseCount 0', async () => {
    const owner = await login('c1');
    const { ctx, rubricName } = await codeSession('bcov-c1', owner.id);
    await groupRule(owner.id, rubricName, 'sai_bien_am', 'bien_am');
    await groupRule(owner.id, rubricName, 'sai_tran', 'tran');
    const created = await bundles.create(ctx.sessionId, owner.id, {
      cases: [kase('a1', 'bien_am'), kase('a2', 'bien_am'), kase('b1', 'co_ban')],
    });

    const detail = await bundles.get(ctx.sessionId, created.id, owner.id);

    expect(detail.rubricCoverage).toEqual([
      { group: 'bien_am', ruleKeys: ['sai_bien_am'], caseCount: 2, agreedCount: 0, pendingCount: 0, notCheckedCount: 0 },
      { group: 'tran', ruleKeys: ['sai_tran'], caseCount: 0, agreedCount: 0, pendingCount: 0, notCheckedCount: 0 },
    ]);
  });

  it('gói của câu 2: dùng rubric RIÊNG của câu 2, không phải rubric của phiên', async () => {
    const owner = await login('c2');
    const { ctx, rubricName } = await codeSession('bcov-c2', owner.id);
    await groupRule(owner.id, rubricName, 'sai_nhom_x', 'nhom_x'); // rubric của phiên (= câu 1)
    const [rubric2] = await ds.query(
      `INSERT INTO examcollect.rubric (version, teacher_id, name) VALUES (1, $1, $2) RETURNING id`,
      [owner.id, `Rubric câu 2 ${stamp}`],
    );
    await seedCriterion(ds, rubric2.id as string, 'dung_dan', 10);
    await groupRule(owner.id, await rubricNameOf(ds, rubric2.id as string), 'sai_nhom_y', 'nhom_y');
    await ensureDefaultProblem(ds.manager, ctx.sessionId);
    const [d2] = await ds.query(
      `INSERT INTO examcollect.required_deliverable (exam_session_id, required_filename, deliverable_type, language)
       VALUES ($1, 'Cau2.cpp', 'code_project', 'cpp') RETURNING id`,
      [ctx.sessionId],
    );
    const [p2] = await ds.query(
      `INSERT INTO examcollect.exam_problem (exam_session_id, ordinal, title, points_hundredths, required_deliverable_id, rubric_id)
       VALUES ($1, 2, 'Câu 2', 1000, $2, $3) RETURNING id`,
      [ctx.sessionId, d2.id, rubric2.id],
    );
    const created = await bundles.create(ctx.sessionId, owner.id, {
      cases: [kase('y1', 'nhom_y')],
      problemId: p2.id as string,
    });

    const detail = await bundles.get(ctx.sessionId, created.id, owner.id);

    expect(detail.rubricCoverage.map((g) => g.group)).toEqual(['nhom_y']);
    expect(detail.rubricCoverage[0].caseCount).toBe(1);
  });

  it('rubric không có luật máy nào → rubricCoverage rỗng', async () => {
    const owner = await login('c3');
    const { ctx, rubricName } = await codeSession('bcov-c3', owner.id);
    const rule = await seedRuleOnly(ds, owner.id, 'chi_goi_ham', { kind: 'calls_function', name: 'sort' }, 'active');
    await seedAssignment(ds, owner.id, rubricName, rule.ruleId, 'dung_dan');
    const created = await bundles.create(ctx.sessionId, owner.id, { cases: [kase('a1', 'co_ban')] });

    const detail = await bundles.get(ctx.sessionId, created.id, owner.id);

    expect(detail.rubricCoverage).toEqual([]);
  });

  it('ca bị tự loại không được đếm vào độ phủ', async () => {
    const owner = await login('c4');
    const { ctx, rubricName } = await codeSession('bcov-c4', owner.id);
    await groupRule(owner.id, rubricName, 'sai_bien_am', 'bien_am');
    const created = await bundles.create(ctx.sessionId, owner.id, { cases: [kase('a1', 'bien_am'), kase('a2', 'bien_am')] });
    // Bảng ca chỉ-thêm (guard_append_only): gói chưa duyệt vẫn không UPDATE được ca, nên dựng gói có ca loại bằng INSERT.
    await ds.query(
      `INSERT INTO examcollect.grading_test_case (bundle_id, case_key, "group", input, expected_output, auto_dropped_reason)
       VALUES ($1, 'loai1', 'bien_am', '1\n', '1\n', 'sai ràng buộc')`,
      [created.id],
    );

    const detail = await bundles.get(ctx.sessionId, created.id, owner.id);

    expect(detail.rubricCoverage).toEqual([
      { group: 'bien_am', ruleKeys: ['sai_bien_am'], caseCount: 2, agreedCount: 0, pendingCount: 0, notCheckedCount: 0 },
    ]);
  });

  it('GET /exam-sessions/:id/test-bundles/:bundleId lộ rubricCoverage (camelCase) cho chủ phiên', async () => {
    const owner = await login('c5');
    const { ctx, rubricName } = await codeSession('bcov-c5', owner.id);
    await groupRule(owner.id, rubricName, 'sai_bien_am', 'bien_am');
    const created = await bundles.create(ctx.sessionId, owner.id, { cases: [kase('a1', 'bien_am')] });

    const res = await request(app.getHttpServer())
      .get(`/exam-sessions/${ctx.sessionId}/test-bundles/${created.id}`)
      .set(as(owner.token));

    expect(res.status).toBe(200);
    expect(res.body.rubricCoverage).toEqual([
      { group: 'bien_am', ruleKeys: ['sai_bien_am'], caseCount: 1, agreedCount: 0, pendingCount: 0, notCheckedCount: 0 },
    ]);
  });

  it('giảng viên khác vẫn bị từ chối như cũ (không lộ độ phủ)', async () => {
    const owner = await login('c6a');
    const other = await login('c6b');
    const { ctx, rubricName } = await codeSession('bcov-c6', owner.id);
    await groupRule(owner.id, rubricName, 'sai_bien_am', 'bien_am');
    const created = await bundles.create(ctx.sessionId, owner.id, { cases: [kase('a1', 'bien_am')] });

    const res = await request(app.getHttpServer())
      .get(`/exam-sessions/${ctx.sessionId}/test-bundles/${created.id}`)
      .set(as(other.token));

    expect(res.status).toBeGreaterThanOrEqual(403);
    expect(res.status).toBeLessThanOrEqual(404);
    expect(res.body.rubricCoverage).toBeUndefined();
  });
});
