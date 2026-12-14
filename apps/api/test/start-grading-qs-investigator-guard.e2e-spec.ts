import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { PostgresExceptionFilter } from '../src/common/postgres-exception.filter';
import { QS_ON_INVESTIGATOR_MESSAGE } from '../src/grading/qs-investigator-guard';
import { createTestAccount } from './helpers/create-account';
import { liveSessionWindow } from './helpers/session-window';

/**
 * Chốt chặn D10 (spec rubric hợp nhất, mục 7): bài đi đường điều tra mà rubric đã ghim của chính bài đó là rubric
 * theo câu hỏi thì cả lượt `start-grading` không bắt đầu. Đường điều tra nạp mọi tiêu chí của mọi cách giải, lấy
 * tổng làm điểm tối đa và gắn cờ mọi bước, nên bài ra điểm sai thang.
 */
describe('start-grading — chặn rubric theo câu hỏi trên bài đi đường điều tra (e2e)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let courseId: string;
  const stamp = Date.now();
  const PASSWORD = 'correct-horse-battery';
  const D10 = /Rubric theo câu hỏi chưa chấm được bằng đường điều tra/;

  async function login(label: string): Promise<{ id: string; token: string }> {
    const email = `qsguard_${label}_${stamp}@example.com`;
    const id = await createTestAccount(ds, { email, password: PASSWORD, role: 'teacher' });
    const res = await request(app.getHttpServer()).post('/auth/login').send({ email, password: PASSWORD });
    return { id, token: res.body.accessToken as string };
  }
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.useGlobalFilters(new PostgresExceptionFilter());
    await app.init();
    ds = app.get(DataSource);
    // `POST /rubrics` đòi môn. Môn này KHÔNG gắn vào lớp nào (lớp legacy course_id NULL vẫn chấm AI); ca môn chấm thủ công gắn riêng.
    const [course] = await ds.query(
      `INSERT INTO examcollect.course (code, name, status) VALUES ($1, 'Môn kiểm thử D10', 'active') RETURNING id`,
      [`QG-${stamp}`],
    );
    courseId = course.id as string;
  }, 60_000);

  afterAll(async () => app.close());

  async function seedCollectedSubmission(sessionId: string, deliverableId: string, teacherId: string, classId: string, label: string) {
    const mssv = `QG${label}${Date.now() % 100000}`.slice(0, 20);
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
    return row.id as string;
  }

  async function createClass(teacherId: string, label: string): Promise<string> {
    const [klass] = await ds.query(
      `INSERT INTO examcollect.class (course_name, name, teacher_id) VALUES ($1, $2, $3) RETURNING id`,
      [`Môn ${label}`, `Nhóm ${label}`, teacherId],
    );
    return klass.id as string;
  }

  async function createQaRubric(token: string, label: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/rubrics')
      .set(as(token))
      .send({ name: `QA ${label} ${stamp}`, courseId, criteria: [{ description: 'Đúng thuật toán', maxPoints: 10 }] });
    if (res.status !== 201) throw new Error(`POST /rubrics ${res.status}: ${JSON.stringify(res.body)}`);
    return res.body.id as string;
  }

  async function createQsRubric(token: string, label: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/rubrics')
      .set(as(token))
      .send({
        name: `QS ${label} ${stamp}`,
        courseId,
        kind: 'qs',
        approaches: [
          { name: 'Cách 1', steps: [{ description: 'Khởi tạo biến', maxPoints: 2 }, { description: 'Trả kết quả', maxPoints: 3 }] },
          { name: 'Cách 2', steps: [{ description: 'Vét cạn', maxPoints: 4 }] },
        ],
      });
    if (res.status !== 201) throw new Error(`POST /rubrics ${res.status}: ${JSON.stringify(res.body)}`);
    return res.body.id as string;
  }

  async function createSession(
    token: string,
    classId: string,
    rubricId: string,
    label: string,
    requiredFilenames: unknown[],
  ): Promise<{ id: string; deliverables: { id: string; requiredFilename: string }[] }> {
    const created = await request(app.getHttpServer())
      .post('/exam-sessions')
      .set(as(token))
      .send({
        name: `Phiên ${label}`,
        classId,
        roomName: `Phòng ${label} ${stamp}`,
        semesterName: 'HK kiểm thử',
        examType: 'CK',
        rubricId,
        ...liveSessionWindow(),
        requiredFilenames,
      });
    if (created.status !== 201) throw new Error(`POST /exam-sessions ${created.status}: ${JSON.stringify(created.body)}`);
    return { id: created.body.id as string, deliverables: created.body.requiredDeliverables };
  }

  const startGrading = (token: string, sessionId: string) =>
    request(app.getHttpServer()).post(`/exam-sessions/${sessionId}/start-grading`).set(as(token));

  const resultCount = async (sessionId: string): Promise<number> => {
    const [{ n }] = await ds.query(
      `SELECT COUNT(*)::int AS n FROM examcollect.grading_result g
         JOIN examcollect.submission s ON s.id = g.submission_id WHERE s.exam_session_id = $1`,
      [sessionId],
    );
    return n as number;
  };

  it('QS + code cpp → 400 với đúng thông báo, trước thông báo thiếu gói test, không tạo dòng nào', async () => {
    const owner = await login('a1');
    const classId = await createClass(owner.id, 'a1');
    const rubricId = await createQsRubric(owner.token, 'a1');
    const session = await createSession(owner.token, classId, rubricId, 'a1', [{ filename: 'bai1.zip', deliverableType: 'code_project', language: 'cpp' }]);
    await seedCollectedSubmission(session.id, session.deliverables[0].id, owner.id, classId, 'a1');

    const res = await startGrading(owner.token, session.id);

    expect(res.status).toBe(400);
    const body = JSON.stringify(res.body);
    expect(body).toMatch(D10);
    expect(body).toContain(QS_ON_INVESTIGATOR_MESSAGE);
    // Phiên chưa ghim gói test: nếu chốt chặn đứng SAU kiểm gói test thì giảng viên sẽ đọc thông báo gói test.
    expect(body).not.toMatch(/chưa ghim gói test/);
    // Nhãn câu hợp lệ cả khi bài không có câu ghép (rơi về câu mặc định).
    expect(body).not.toMatch(/undefined|null/);
    expect(await resultCount(session.id)).toBe(0);
  });

  it('QS + document → không bị chặn (đường đọc một lượt giữ nguyên)', async () => {
    const owner = await login('a2');
    const classId = await createClass(owner.id, 'a2');
    const rubricId = await createQsRubric(owner.token, 'a2');
    const session = await createSession(owner.token, classId, rubricId, 'a2', ['baocao.docx']);
    await seedCollectedSubmission(session.id, session.deliverables[0].id, owner.id, classId, 'a2');

    const res = await startGrading(owner.token, session.id);

    expect(res.status).toBe(200);
    expect(res.body.queued).toBe(1);
  });

  it('QS + code java (đường đọc một lượt) → không bị chặn bởi D10', async () => {
    const owner = await login('a3');
    const classId = await createClass(owner.id, 'a3');
    const rubricId = await createQsRubric(owner.token, 'a3');
    const session = await createSession(owner.token, classId, rubricId, 'a3', [{ filename: 'Bai1.zip', deliverableType: 'code_project', language: 'java' }]);
    await seedCollectedSubmission(session.id, session.deliverables[0].id, owner.id, classId, 'a3');

    const res = await startGrading(owner.token, session.id);

    expect(res.status).toBe(200);
    expect(res.body.queued).toBe(1);
  });

  it('QA + code cpp → không bị chặn bởi D10 (vẫn 400 vì thiếu gói test)', async () => {
    const owner = await login('a4');
    const classId = await createClass(owner.id, 'a4');
    const rubricId = await createQaRubric(owner.token, 'a4');
    const session = await createSession(owner.token, classId, rubricId, 'a4', [{ filename: 'bai1.zip', deliverableType: 'code_project', language: 'cpp' }]);
    await seedCollectedSubmission(session.id, session.deliverables[0].id, owner.id, classId, 'a4');

    const res = await startGrading(owner.token, session.id);

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toMatch(/Rubric theo câu hỏi/);
    expect(JSON.stringify(res.body)).toMatch(/chưa ghim gói test/);
  });

  it('phiên nhiều câu trộn (câu 1 rubric chung, câu 2 rubric theo câu hỏi, cả hai cpp) → 400 và nêu đúng câu 2', async () => {
    const owner = await login('a5');
    const classId = await createClass(owner.id, 'a5');
    const qaId = await createQaRubric(owner.token, 'a5');
    const qsId = await createQsRubric(owner.token, 'a5');
    const session = await createSession(owner.token, classId, qaId, 'a5', [
      { filename: 'bai1.zip', deliverableType: 'code_project', language: 'cpp' },
      { filename: 'bai2.zip', deliverableType: 'code_project', language: 'cpp' },
    ]);
    const d1 = session.deliverables.find((d) => d.requiredFilename === 'bai1.zip')!;
    const d2 = session.deliverables.find((d) => d.requiredFilename === 'bai2.zip')!;
    await ds.query(
      `INSERT INTO examcollect.exam_problem (exam_session_id, ordinal, title, points_hundredths, rubric_id, required_deliverable_id)
       VALUES ($1, 1, 'Câu 1', 500, $2, $3)
       ON CONFLICT (exam_session_id, ordinal) DO UPDATE
         SET rubric_id = EXCLUDED.rubric_id, required_deliverable_id = EXCLUDED.required_deliverable_id`,
      [session.id, qaId, d1.id],
    );
    await ds.query(
      `INSERT INTO examcollect.exam_problem (exam_session_id, ordinal, title, points_hundredths, rubric_id, required_deliverable_id)
       VALUES ($1, 2, 'Câu 2', 500, $2, $3)`,
      [session.id, qsId, d2.id],
    );
    await ds.query(`UPDATE examcollect.exam_session SET blueprint_confirmed_at = now(), blueprint_confirmed_by = $2 WHERE id = $1`, [session.id, owner.id]);
    await seedCollectedSubmission(session.id, d1.id, owner.id, classId, 'a5x');
    await seedCollectedSubmission(session.id, d2.id, owner.id, classId, 'a5y');

    const res = await startGrading(owner.token, session.id);

    expect(res.status).toBe(400);
    const body = JSON.stringify(res.body);
    expect(body).toMatch(D10);
    expect(body).toContain('Câu 2');
    expect(body).not.toContain('Câu 1');
    expect(await resultCount(session.id)).toBe(0);
  });

  it('mọi bài đã có dòng chấm (todo rỗng) → không bị chặn vô cớ', async () => {
    const owner = await login('a6');
    const classId = await createClass(owner.id, 'a6');
    const rubricId = await createQsRubric(owner.token, 'a6');
    const session = await createSession(owner.token, classId, rubricId, 'a6', [{ filename: 'bai1.zip', deliverableType: 'code_project', language: 'cpp' }]);
    const submissionId = await seedCollectedSubmission(session.id, session.deliverables[0].id, owner.id, classId, 'a6');
    await ds.query(
      `INSERT INTO examcollect.grading_result (submission_id, rubric_id_version, grading_triggered_by, status, pipeline)
       VALUES ($1, $2, $3, 'ai_grading', 'one_shot')`,
      [submissionId, rubricId, owner.id],
    );

    const res = await startGrading(owner.token, session.id);

    expect(res.status).toBe(200);
    expect(res.body.queued).toBe(0);
    expect(res.body.alreadyGraded).toBe(1);
  });

  it('môn chấm thủ công (ngoài whitelist AI) → không bị chặn', async () => {
    const owner = await login('a7');
    const classId = await createClass(owner.id, 'a7');
    // Gắn lớp vào môn có mã ngoài whitelist AI → `usesAiGrading` false.
    await ds.query(`UPDATE examcollect.class SET course_id = $1 WHERE id = $2`, [courseId, classId]);
    const rubricId = await createQsRubric(owner.token, 'a7');
    const session = await createSession(owner.token, classId, rubricId, 'a7', [{ filename: 'bai1.zip', deliverableType: 'code_project', language: 'cpp' }]);
    await seedCollectedSubmission(session.id, session.deliverables[0].id, owner.id, classId, 'a7');

    const res = await startGrading(owner.token, session.id);

    expect(res.status).toBe(200);
    expect(res.body.mode).toBe('manual');
  });
});
