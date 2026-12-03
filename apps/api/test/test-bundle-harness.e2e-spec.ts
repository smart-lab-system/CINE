import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { PostgresExceptionFilter } from '../src/common/postgres-exception.filter';
import { createTestAccount } from './helpers/create-account';
import { liveSessionWindow } from './helpers/session-window';

/**
 * Gói test lưu mô tả bộ chạy gọi hàm Java (spec C, mục 5.6, D6): cột `harness` trên gói. Gói không có harness (đường
 * cpp/python và gói cũ) để null và đọc lại như trước.
 */
describe('gói test có harness gọi hàm Java (spec C, e2e)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let courseId: string;
  const stamp = Date.now();
  const PASSWORD = 'correct-horse-battery';
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.useGlobalFilters(new PostgresExceptionFilter());
    await app.init();
    ds = app.get(DataSource);
    // POST /rubrics đòi môn. Môn không gắn vào lớp nào (lớp legacy vẫn chấm AI).
    const [course] = await ds.query(
      `INSERT INTO examcollect.course (code, name, status) VALUES ($1, 'Môn Java harness', 'active') RETURNING id`,
      [`JH-${stamp}`],
    );
    courseId = course.id as string;
  }, 60_000);

  afterAll(async () => app.close());

  async function login(label: string): Promise<{ id: string; token: string }> {
    const email = `jharness_${label}_${stamp}@example.com`;
    const id = await createTestAccount(ds, { email, password: PASSWORD, role: 'teacher' });
    const res = await request(app.getHttpServer()).post('/auth/login').send({ email, password: PASSWORD });
    return { id, token: res.body.accessToken as string };
  }

  async function javaSession(label: string): Promise<{ token: string; sessionId: string }> {
    const owner = await login(label);
    const [klass] = await ds.query(
      `INSERT INTO examcollect.class (course_name, name, teacher_id) VALUES ($1, $2, $3) RETURNING id`,
      [`Môn ${label}`, `Nhóm ${label}`, owner.id],
    );
    const rubric = await request(app.getHttpServer())
      .post('/rubrics')
      .set(as(owner.token))
      .send({ name: `Rubric ${label} ${stamp}`, courseId, criteria: [{ description: 'Đúng', maxPoints: 10 }] });
    if (rubric.status !== 201) throw new Error(`POST /rubrics ${rubric.status}: ${JSON.stringify(rubric.body)}`);
    const created = await request(app.getHttpServer())
      .post('/exam-sessions')
      .set(as(owner.token))
      .send({
        name: `Phiên ${label}`,
        classId: klass.id,
        roomName: `Phòng ${label} ${stamp}`,
        semesterName: 'HK kiểm thử',
        examType: 'CK',
        rubricId: rubric.body.id,
        ...liveSessionWindow(),
        requiredFilenames: [{ filename: 'Solution.zip', deliverableType: 'code_project', language: 'java' }],
      });
    if (created.status !== 201) throw new Error(`POST /exam-sessions ${created.status}: ${JSON.stringify(created.body)}`);
    return { token: owner.token, sessionId: created.body.id as string };
  }

  const oneCase = [{ caseKey: 'ca1', group: 'co_ban', input: '[[2,7],9]', expectedOutput: '[0,1]' }];

  it('tạo gói có harness → 201; GET trả đúng harness', async () => {
    const { token, sessionId } = await javaSession('h1');
    const created = await request(app.getHttpServer())
      .post(`/exam-sessions/${sessionId}/test-bundles`)
      .set(as(token))
      .send({ cases: oneCase, harness: { kind: 'java_function', method: 'twoSum' } });
    expect(created.status).toBe(201);

    const got = await request(app.getHttpServer())
      .get(`/exam-sessions/${sessionId}/test-bundles/${created.body.id}`)
      .set(as(token));
    expect(got.status).toBe(200);
    expect(got.body.harness).toEqual({ kind: 'java_function', method: 'twoSum', listOutput: 'json' });
  });

  it('tên phương thức không phải định danh Java → 400, không tạo gói', async () => {
    const { token, sessionId } = await javaSession('h2');
    const res = await request(app.getHttpServer())
      .post(`/exam-sessions/${sessionId}/test-bundles`)
      .set(as(token))
      .send({ cases: oneCase, harness: { kind: 'java_function', method: 'Solution.x' } });
    expect(res.status).toBe(400);
    const [{ n }] = await ds.query(`SELECT COUNT(*)::int AS n FROM examcollect.grading_test_bundle WHERE exam_session_id = $1`, [sessionId]);
    expect(n).toBe(0);
  });

  it('gói không có harness → 201, GET trả harness null (đường cũ không đổi)', async () => {
    const { token, sessionId } = await javaSession('h3');
    const created = await request(app.getHttpServer())
      .post(`/exam-sessions/${sessionId}/test-bundles`)
      .set(as(token))
      .send({ cases: oneCase });
    expect(created.status).toBe(201);
    const got = await request(app.getHttpServer())
      .get(`/exam-sessions/${sessionId}/test-bundles/${created.body.id}`)
      .set(as(token));
    expect(got.body.harness).toBeNull();
  });
});
