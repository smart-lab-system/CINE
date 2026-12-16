import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { PostgresExceptionFilter } from '../src/common/postgres-exception.filter';
import { createTestAccount } from './helpers/create-account';
import { unpinBundle } from './helpers/investigator-seed';
import { liveSessionWindow } from './helpers/session-window';

/**
 * `testBundleMissingCount` của GET /submissions/overview (spec 2026-12-15-test-bundle-reminder): số yêu cầu nộp đi đường
 * investigator mà chưa có gói test hiệu lực. Khớp cổng ở `startGrading`: bài của câu có gói riêng dùng gói đó, bài còn lại
 * rơi về gói của câu mặc định.
 */
describe('overview — testBundleMissingCount (e2e)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let courseId: string;
  let manualCourseId: string;
  const stamp = Date.now();
  const PASSWORD = 'correct-horse-battery';
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });

  type FileSpec = { filename: string; deliverableType: 'code_project' | 'document'; language?: string };
  const CPP: FileSpec = { filename: 'bai1.cpp', deliverableType: 'code_project', language: 'cpp' };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.useGlobalFilters(new PostgresExceptionFilter());
    await app.init();
    ds = app.get(DataSource);
    // Mã môn không nằm trong AI_GRADING_COURSE_CODES: lớp gắn vào môn này là môn chấm tay.
    const [course] = await ds.query(
      `INSERT INTO examcollect.course (code, name, status) VALUES ($1, 'Môn nhắc gói', 'active') RETURNING id`,
      [`NG-${stamp}`],
    );
    courseId = course.id as string;
    const [manual] = await ds.query(
      `INSERT INTO examcollect.course (code, name, status) VALUES ($1, 'Môn chấm tay', 'active') RETURNING id`,
      [`TBM-${stamp}`],
    );
    manualCourseId = manual.id as string;
  }, 60_000);

  afterAll(async () => app.close());

  async function login(label: string): Promise<{ id: string; token: string }> {
    const email = `bundle_missing_${label}_${stamp}@example.com`;
    const id = await createTestAccount(ds, { email, password: PASSWORD, role: 'teacher' });
    const res = await request(app.getHttpServer()).post('/auth/login').send({ email, password: PASSWORD });
    return { id, token: res.body.accessToken as string };
  }

  async function createRubric(token: string, label: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/rubrics')
      .set(as(token))
      .send({ name: `QA ${label} ${stamp}`, courseId, criteria: [{ description: 'Đúng', maxPoints: 10 }] });
    if (res.status !== 201) throw new Error(`POST /rubrics ${res.status}: ${JSON.stringify(res.body)}`);
    return res.body.id as string;
  }

  /** Phiên đang diễn ra của một giảng viên mới, lớp chưa gắn môn nào (nên là môn chấm AI). */
  async function codeSession(label: string, files: FileSpec[] = [CPP]) {
    const owner = await login(label);
    const [klass] = await ds.query(
      `INSERT INTO examcollect.class (course_name, name, teacher_id) VALUES ($1, $2, $3) RETURNING id`,
      [`Môn ${label}`, `Nhóm ${label}`, owner.id],
    );
    const rubricId = await createRubric(owner.token, label);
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
        requiredFilenames: files,
      });
    if (created.status !== 201) throw new Error(`POST /exam-sessions ${created.status}: ${JSON.stringify(created.body)}`);
    return {
      owner,
      classId: klass.id as string,
      sessionId: created.body.id as string,
      deliverableIds: (created.body.requiredDeliverables as { id: string }[]).map((d) => d.id),
    };
  }

  async function countOf(token: string, sessionId: string): Promise<number | undefined> {
    const res = await request(app.getHttpServer()).get('/submissions/overview').set(as(token));
    expect(res.status).toBe(200);
    const item = (res.body.items as { id: string; testBundleMissingCount?: number }[]).find((i) => i.id === sessionId);
    if (!item) throw new Error(`phiên ${sessionId} không có trong overview`);
    return item.testBundleMissingCount;
  }

  async function pinBundle(token: string, sessionId: string): Promise<void> {
    const bundle = await request(app.getHttpServer())
      .post(`/exam-sessions/${sessionId}/test-bundles`)
      .set(as(token))
      .send({ cases: [{ caseKey: 'ca1', group: 'co_ban', input: '1', expectedOutput: '1' }] });
    if (bundle.status !== 201) throw new Error(`POST test-bundles ${bundle.status}: ${JSON.stringify(bundle.body)}`);
    await request(app.getHttpServer()).post(`/exam-sessions/${sessionId}/test-bundles/${bundle.body.id}/approve`).set(as(token));
    const pinned = await request(app.getHttpServer()).post(`/exam-sessions/${sessionId}/test-bundles/${bundle.body.id}/pin`).set(as(token));
    if (pinned.status !== 201) throw new Error(`pin ${pinned.status}: ${JSON.stringify(pinned.body)}`);
  }

  async function seedSubmission(sessionId: string, deliverableId: string, teacherId: string, classId: string, label: string) {
    const mssv = `BM${label}${Date.now() % 100000}`.slice(0, 20);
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

  it('bài cpp đã thu chưa ghim gói: đếm 1 và start-grading trả 400; ghim gói thì về 0 và start-grading chạy', async () => {
    const s = await codeSession('gate');
    await seedSubmission(s.sessionId, s.deliverableIds[0], s.owner.id, s.classId, 'gate');
    expect(await countOf(s.owner.token, s.sessionId)).toBe(1);

    const blocked = await startGrading(s.owner.token, s.sessionId);
    expect(blocked.status).toBe(400);
    expect(JSON.stringify(blocked.body)).toMatch(/chưa ghim gói test/);

    await pinBundle(s.owner.token, s.sessionId);
    expect(await countOf(s.owner.token, s.sessionId)).toBe(0);
    expect((await startGrading(s.owner.token, s.sessionId)).status).toBe(200);
  });

  it('phiên chưa có bài nào đã thu vẫn được nhắc (sớm hơn cổng)', async () => {
    const s = await codeSession('early');

    expect(await countOf(s.owner.token, s.sessionId)).toBe(1);
  });

  it('Java, văn bản, và code chưa khai ngôn ngữ đều bằng 0', async () => {
    const java = await codeSession('java', [{ filename: 'Solution.zip', deliverableType: 'code_project', language: 'java' }]);
    const doc = await codeSession('doc', [{ filename: 'de.docx', deliverableType: 'document' }]);
    const undeclared = await codeSession('undeclared');
    await ds.query(`UPDATE examcollect.required_deliverable SET language = NULL WHERE id = $1`, [undeclared.deliverableIds[0]]);

    expect(await countOf(java.owner.token, java.sessionId)).toBe(0);
    expect(await countOf(doc.owner.token, doc.sessionId)).toBe(0);
    expect(await countOf(undeclared.owner.token, undeclared.sessionId)).toBe(0);
  });

  it('môn chấm tay bằng 0', async () => {
    const s = await codeSession('manual');
    expect(await countOf(s.owner.token, s.sessionId)).toBe(1);

    await ds.query(`UPDATE examcollect.class SET course_id = $1 WHERE id = $2`, [manualCourseId, s.classId]);

    expect(await countOf(s.owner.token, s.sessionId)).toBe(0);
  });

  it('phiên đã có kết quả chấm bằng 0, kể cả khi gói sau đó bị bỏ ghim', async () => {
    const s = await codeSession('graded');
    await pinBundle(s.owner.token, s.sessionId);
    await seedSubmission(s.sessionId, s.deliverableIds[0], s.owner.id, s.classId, 'graded');
    expect((await startGrading(s.owner.token, s.sessionId)).status).toBe(200);

    await unpinBundle(ds, s.sessionId);

    expect(await countOf(s.owner.token, s.sessionId)).toBe(0);
  });

  it('hai bài code, gói của câu mặc định phủ cả hai', async () => {
    const s = await codeSession('two', [CPP, { filename: 'bai2.cpp', deliverableType: 'code_project', language: 'cpp' }]);
    expect(await countOf(s.owner.token, s.sessionId)).toBe(2);

    await pinBundle(s.owner.token, s.sessionId);

    expect(await countOf(s.owner.token, s.sessionId)).toBe(0);
  });

  it('gói riêng của câu 2 chỉ phủ bài của câu 2', async () => {
    const s = await codeSession('routed', [CPP, { filename: 'bai2.cpp', deliverableType: 'code_project', language: 'cpp' }]);
    expect(await countOf(s.owner.token, s.sessionId)).toBe(2);
    const [first] = await ds.query(
      `SELECT required_deliverable_id AS deliverable_id, rubric_id FROM examcollect.exam_problem WHERE exam_session_id = $1 AND ordinal = 1`,
      [s.sessionId],
    );
    const secondDeliverable = s.deliverableIds.find((id) => id !== first.deliverable_id) as string;
    const [problem2] = await ds.query(
      `INSERT INTO examcollect.exam_problem
         (exam_session_id, ordinal, title, points_hundredths, required_deliverable_id, language, rubric_id, test_bundle_id)
       VALUES ($1, 2, 'Câu 2', 0, $2, 'cpp', $3, NULL) RETURNING id`,
      [s.sessionId, secondDeliverable, first.rubric_id],
    );
    const [bundle] = await ds.query(
      `INSERT INTO examcollect.grading_test_bundle (exam_session_id, version, origin, created_by, approved_by, approved_at, problem_id)
       VALUES ($1, 1, 'teacher', $2, $2, now(), $3) RETURNING id`,
      [s.sessionId, s.owner.id, problem2.id],
    );
    await ds.query(
      `INSERT INTO examcollect.grading_test_case (bundle_id, case_key, "group", input, expected_output) VALUES ($1, 'c1', 'co_ban', '1', '1')`,
      [bundle.id],
    );
    await ds.query(`UPDATE examcollect.exam_problem SET test_bundle_id = $2 WHERE id = $1`, [problem2.id, bundle.id]);

    expect(await countOf(s.owner.token, s.sessionId)).toBe(1);
  });
});
