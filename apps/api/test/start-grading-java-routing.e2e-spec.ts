import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { PostgresExceptionFilter } from '../src/common/postgres-exception.filter';
import { createTestAccount } from './helpers/create-account';
import { liveSessionWindow } from './helpers/session-window';

/**
 * Định tuyến bài Java theo gói test đã ghim (spec C, D4): bài Java đi đường điều tra CHỈ khi gói của câu có harness.
 * Gói không có harness, hay không có gói nào, thì one_shot và không bị đòi gói test. Rubric theo câu hỏi vẫn bị chặn
 * (D10) kể cả khi có harness.
 */
describe('start-grading — định tuyến bài Java theo harness (spec C, e2e)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let courseId: string;
  const stamp = Date.now();
  const PASSWORD = 'correct-horse-battery';
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const HARNESS = { kind: 'java_function', method: 'twoSum' };
  const oneCase = [{ caseKey: 'ca1', group: 'co_ban', input: '[[2,7],9]', expectedOutput: '[0,1]' }];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.useGlobalFilters(new PostgresExceptionFilter());
    await app.init();
    ds = app.get(DataSource);
    const [course] = await ds.query(
      `INSERT INTO examcollect.course (code, name, status) VALUES ($1, 'Môn Java routing', 'active') RETURNING id`,
      [`JR-${stamp}`],
    );
    courseId = course.id as string;
  }, 60_000);

  afterAll(async () => app.close());

  async function login(label: string): Promise<{ id: string; token: string }> {
    const email = `jroute_${label}_${stamp}@example.com`;
    const id = await createTestAccount(ds, { email, password: PASSWORD, role: 'teacher' });
    const res = await request(app.getHttpServer()).post('/auth/login').send({ email, password: PASSWORD });
    return { id, token: res.body.accessToken as string };
  }

  async function createRubric(token: string, label: string, kind: 'qa' | 'qs'): Promise<string> {
    const body =
      kind === 'qs'
        ? { name: `QS ${label} ${stamp}`, courseId, kind: 'qs', approaches: [{ name: 'Cách 1', steps: [{ description: 'Bước', maxPoints: 2 }] }] }
        : { name: `QA ${label} ${stamp}`, courseId, criteria: [{ description: 'Đúng', maxPoints: 10 }] };
    const res = await request(app.getHttpServer()).post('/rubrics').set(as(token)).send(body);
    if (res.status !== 201) throw new Error(`POST /rubrics ${res.status}: ${JSON.stringify(res.body)}`);
    return res.body.id as string;
  }

  async function javaSession(label: string, kind: 'qa' | 'qs' = 'qa') {
    const owner = await login(label);
    const [klass] = await ds.query(
      `INSERT INTO examcollect.class (course_name, name, teacher_id) VALUES ($1, $2, $3) RETURNING id`,
      [`Môn ${label}`, `Nhóm ${label}`, owner.id],
    );
    const rubricId = await createRubric(owner.token, label, kind);
    const created = await request(app.getHttpServer())
      .post('/exam-sessions')
      .set(as(owner.token))
      .send({
        name: `Phiên ${label}`,
        classId: klass.id,
        roomName: `Phòng ${label} ${stamp}`,
        semesterName: 'HK kiểm thử',
        examType: 'CK',
        rubricId,
        ...liveSessionWindow(),
        requiredFilenames: [{ filename: 'Solution.zip', deliverableType: 'code_project', language: 'java' }],
      });
    if (created.status !== 201) throw new Error(`POST /exam-sessions ${created.status}: ${JSON.stringify(created.body)}`);
    return {
      owner,
      classId: klass.id as string,
      sessionId: created.body.id as string,
      deliverableId: created.body.requiredDeliverables[0].id as string,
    };
  }

  async function pinBundle(token: string, sessionId: string, harness: Record<string, unknown> | undefined): Promise<void> {
    const body: Record<string, unknown> = { cases: oneCase };
    if (harness !== undefined) body.harness = harness;
    const bundle = await request(app.getHttpServer()).post(`/exam-sessions/${sessionId}/test-bundles`).set(as(token)).send(body);
    if (bundle.status !== 201) throw new Error(`POST test-bundles ${bundle.status}: ${JSON.stringify(bundle.body)}`);
    await request(app.getHttpServer()).post(`/exam-sessions/${sessionId}/test-bundles/${bundle.body.id}/approve`).set(as(token));
    const pinned = await request(app.getHttpServer()).post(`/exam-sessions/${sessionId}/test-bundles/${bundle.body.id}/pin`).set(as(token));
    if (pinned.status !== 201) throw new Error(`pin ${pinned.status}: ${JSON.stringify(pinned.body)}`);
  }

  async function seedSubmission(sessionId: string, deliverableId: string, teacherId: string, classId: string, label: string) {
    const mssv = `JR${label}${Date.now() % 100000}`.slice(0, 20);
    await ds.query(
      `INSERT INTO examcollect.enrollment (student_mssv, student_name, home_class_id, home_teacher_id)
       VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
      [mssv, `Sinh viên ${label}`, classId, teacherId],
    );
    const [row] = await ds.query(
      `INSERT INTO examcollect.submission
         (exam_session_id, required_deliverable_id, student_mssv, student_name_input,
          home_class_id, home_teacher_id, storage_key, checksum, file_size, submitted_via, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 10, 'normal', 'received') RETURNING id`,
      [sessionId, deliverableId, mssv, `Sinh viên ${label}`, classId, teacherId, `submissions/${sessionId}/${mssv}/${deliverableId}`, 'a'.repeat(64)],
    );
    await ds.query(`UPDATE examcollect.submission SET status = 'validated' WHERE id = $1`, [row.id]);
    await ds.query(`UPDATE examcollect.submission SET status = 'collected' WHERE id = $1`, [row.id]);
  }

  const startGrading = (token: string, sessionId: string) =>
    request(app.getHttpServer()).post(`/exam-sessions/${sessionId}/start-grading`).set(as(token));

  const pipelinesOf = async (sessionId: string): Promise<string[]> =>
    (
      await ds.query(
        `SELECT g.pipeline FROM examcollect.grading_result g JOIN examcollect.submission s ON s.id = g.submission_id
          WHERE s.exam_session_id = $1`,
        [sessionId],
      )
    ).map((r: { pipeline: string }) => r.pipeline);

  it('gói đã ghim CÓ harness → bài Java đi investigator, và start-grading chạy', async () => {
    const s = await javaSession('r1');
    await pinBundle(s.owner.token, s.sessionId, HARNESS);
    await seedSubmission(s.sessionId, s.deliverableId, s.owner.id, s.classId, 'r1');

    const res = await startGrading(s.owner.token, s.sessionId);

    expect(res.status).toBe(200);
    expect(res.body.queued).toBe(1);
    expect(await pipelinesOf(s.sessionId)).toEqual(['investigator']);
  });

  it('không có gói test nào → bài Java là one_shot, KHÔNG bị đòi gói test (đường cũ không đổi)', async () => {
    const s = await javaSession('r2');
    await seedSubmission(s.sessionId, s.deliverableId, s.owner.id, s.classId, 'r2');

    const res = await startGrading(s.owner.token, s.sessionId);

    expect(res.status).toBe(200);
    expect(res.body.queued).toBe(1);
    expect(await pipelinesOf(s.sessionId)).toEqual(['one_shot']);
  });

  it('gói đã ghim KHÔNG có harness → bài Java là one_shot (dự án/Spring Boot không vào đường điều tra)', async () => {
    const s = await javaSession('r3');
    await pinBundle(s.owner.token, s.sessionId, undefined);
    await seedSubmission(s.sessionId, s.deliverableId, s.owner.id, s.classId, 'r3');

    const res = await startGrading(s.owner.token, s.sessionId);

    expect(res.status).toBe(200);
    expect(await pipelinesOf(s.sessionId)).toEqual(['one_shot']);
  });

  it('rubric theo câu hỏi + Java có harness → vẫn bị chặn D10 (chốt chặn không đổi)', async () => {
    const s = await javaSession('r4', 'qs');
    await pinBundle(s.owner.token, s.sessionId, HARNESS);
    await seedSubmission(s.sessionId, s.deliverableId, s.owner.id, s.classId, 'r4');

    const res = await startGrading(s.owner.token, s.sessionId);

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toMatch(/Rubric theo câu hỏi chưa chấm được bằng đường điều tra/);
    expect(await pipelinesOf(s.sessionId)).toEqual([]);
  });
});
