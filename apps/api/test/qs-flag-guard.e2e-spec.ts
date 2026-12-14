import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { PostgresExceptionFilter } from '../src/common/postgres-exception.filter';
import { QS_INVESTIGATION_ENV, QS_ON_INVESTIGATOR_MESSAGE } from '../src/grading/qs-investigator-guard';
import { createTestAccount } from './helpers/create-account';
import { liveSessionWindow } from './helpers/session-window';

/**
 * Cờ `QS_INVESTIGATION_ENABLED` (spec rubric theo câu hỏi chấm bằng đường điều tra, D8) nới chốt chặn D10 và chỉ nới
 * khi bật. Cờ tắt (mặc định) thì `start-grading` vẫn từ chối rubric theo câu hỏi trên bài code cpp; cờ bật thì thông
 * báo D10 biến mất và lỗi kế tiếp là thông báo thiếu gói test (phiên chưa ghim gói test).
 *
 * `process.env` được đọc MỖI LẦN gọi `isQsOnInvestigator`, nên đổi giữa các ca được mà không dựng lại app. Mọi ca tự
 * đặt và tự trả lại biến: không ghi cờ bật vào tệp env hay mặc định nào.
 */
describe('start-grading — cờ QS_INVESTIGATION_ENABLED nới chốt chặn D10 (e2e)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let courseId: string;
  const stamp = Date.now();
  const PASSWORD = 'correct-horse-battery';
  const D10 = /Rubric theo câu hỏi chưa chấm được bằng đường điều tra/;
  const savedFlag = process.env[QS_INVESTIGATION_ENV];

  async function login(label: string): Promise<{ id: string; token: string }> {
    const email = `qsflag_${label}_${stamp}@example.com`;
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
    const [course] = await ds.query(
      `INSERT INTO examcollect.course (code, name, status) VALUES ($1, 'Môn kiểm thử cờ QS', 'active') RETURNING id`,
      [`QF-${stamp}`],
    );
    courseId = course.id as string;
  }, 60_000);

  afterEach(() => {
    if (savedFlag === undefined) delete process.env[QS_INVESTIGATION_ENV];
    else process.env[QS_INVESTIGATION_ENV] = savedFlag;
  });

  afterAll(async () => app.close());

  async function seedCollectedSubmission(sessionId: string, deliverableId: string, teacherId: string, classId: string, label: string) {
    const mssv = `QF${label}${Date.now() % 100000}`.slice(0, 20);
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

  async function createCppSession(token: string, classId: string, rubricId: string, label: string) {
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
        requiredFilenames: [{ filename: 'bai1.zip', deliverableType: 'code_project', language: 'cpp' }],
      });
    if (created.status !== 201) throw new Error(`POST /exam-sessions ${created.status}: ${JSON.stringify(created.body)}`);
    return { id: created.body.id as string, deliverables: created.body.requiredDeliverables as { id: string }[] };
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

  async function qsCppSession(label: string) {
    const owner = await login(label);
    const classId = await createClass(owner.id, label);
    const rubricId = await createQsRubric(owner.token, label);
    const session = await createCppSession(owner.token, classId, rubricId, label);
    await seedCollectedSubmission(session.id, session.deliverables[0].id, owner.id, classId, label);
    return { owner, session };
  }

  it('cờ không đặt: QS + code cpp → 400 với thông báo D10 (tiêu chí nghiệm thu 5: cờ tắt thì chốt chặn vẫn từ chối)', async () => {
    delete process.env[QS_INVESTIGATION_ENV];
    const { owner, session } = await qsCppSession('f1');

    const res = await startGrading(owner.token, session.id);

    expect(res.status).toBe(400);
    const body = JSON.stringify(res.body);
    expect(body).toMatch(D10);
    expect(body).toContain(QS_ON_INVESTIGATOR_MESSAGE);
    expect(body).not.toMatch(/chưa ghim gói test/);
    expect(await resultCount(session.id)).toBe(0);
  });

  it('cờ đặt "false": vẫn từ chối bằng thông báo D10', async () => {
    process.env[QS_INVESTIGATION_ENV] = 'false';
    const { owner, session } = await qsCppSession('f2');

    const res = await startGrading(owner.token, session.id);

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toMatch(D10);
    expect(await resultCount(session.id)).toBe(0);
  });

  it('cờ đặt giá trị lạ ("1"): vẫn từ chối bằng thông báo D10 (giá trị dễ dãi phải là giá trị an toàn)', async () => {
    process.env[QS_INVESTIGATION_ENV] = '1';
    const { owner, session } = await qsCppSession('f3');

    const res = await startGrading(owner.token, session.id);

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toMatch(D10);
    expect(await resultCount(session.id)).toBe(0);
  });

  it('cờ "true": thông báo D10 không còn; lỗi kế tiếp là thiếu gói test (phiên chưa ghim gói test)', async () => {
    process.env[QS_INVESTIGATION_ENV] = 'true';
    const { owner, session } = await qsCppSession('f4');

    const res = await startGrading(owner.token, session.id);

    expect(res.status).toBe(400);
    const body = JSON.stringify(res.body);
    expect(body).toMatch(/gói test/);
    expect(body).not.toMatch(/Rubric theo câu hỏi chưa chấm được/);
    expect(await resultCount(session.id)).toBe(0);
  });

  it('cờ đổi giữa hai lần gọi (không dựng lại app): bật rồi tắt thì chốt chặn trở lại', async () => {
    const { owner, session } = await qsCppSession('f5');

    process.env[QS_INVESTIGATION_ENV] = 'true';
    const on = await startGrading(owner.token, session.id);
    expect(on.status).toBe(400);
    expect(JSON.stringify(on.body)).not.toMatch(D10);

    delete process.env[QS_INVESTIGATION_ENV];
    const off = await startGrading(owner.token, session.id);
    expect(off.status).toBe(400);
    expect(JSON.stringify(off.body)).toMatch(D10);
  });
});
