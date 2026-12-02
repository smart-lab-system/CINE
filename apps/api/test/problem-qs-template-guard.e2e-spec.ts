import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { PostgresExceptionFilter } from '../src/common/postgres-exception.filter';
import { QS_TEMPLATE_REFUSAL } from '../src/grading/problem/question-rubric';
import { createTestAccount } from './helpers/create-account';
import { seedCriterion, seedSession } from './helpers/grading-seed';

/**
 * Nhân bản rubric cho từng câu (`cloneRubricForQuestion`) không biết rubric theo câu hỏi: nó chép mọi bước của mọi cách
 * giải thành tiêu chí phẳng và đặt `kind` mặc định `qa`. Bản sao đó lọt qua chốt chặn D10 (rubric `qa` trên bài đi đường
 * điều tra) và ra điểm sai thang. Cho tới khi có nhân bản đúng, rubric mẫu theo câu hỏi bị từ chối ở chỗ ghi.
 */
describe('Thêm câu từ rubric mẫu theo câu hỏi bị từ chối (e2e)', () => {
  let app: INestApplication;
  let ds: DataSource;
  const stamp = Date.now();
  const PASSWORD = 'correct-horse-battery';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.useGlobalFilters(new PostgresExceptionFilter());
    await app.init();
    ds = app.get(DataSource);
  }, 60_000);
  afterAll(async () => app.close());

  async function login(label: string): Promise<{ id: string; token: string }> {
    const email = `qstpl_${label}_${stamp}@example.com`;
    const id = await createTestAccount(ds, { email, password: PASSWORD, role: 'teacher' });
    const res = await request(app.getHttpServer()).post('/auth/login').send({ email, password: PASSWORD });
    return { id, token: res.body.accessToken as string };
  }

  const problemCount = async (sessionId: string): Promise<number> => {
    const [{ n }] = await ds.query(`SELECT COUNT(*)::int AS n FROM examcollect.exam_problem WHERE exam_session_id = $1`, [sessionId]);
    return n as number;
  };

  async function sessionWithTemplate(label: string, kind: 'qa' | 'qs') {
    const owner = await login(label);
    const ctx = await seedSession(ds, `qstpl-${label}`, { teacherId: owner.id, deliverableType: 'code_project', language: 'cpp' });
    await seedCriterion(ds, ctx.rubricId, 'buoc_1', 5);
    if (kind === 'qs') await ds.query(`UPDATE examcollect.rubric SET kind = 'qs' WHERE id = $1`, [ctx.rubricId]);
    await ds.query(
      `INSERT INTO examcollect.exam_problem (exam_session_id, ordinal, title, points_hundredths, rubric_id, required_deliverable_id)
       VALUES ($1, 1, 'Câu 1', 500, $2, $3)`,
      [ctx.sessionId, ctx.rubricId, ctx.deliverableId],
    );
    return { owner, ctx };
  }

  const append = (token: string, sessionId: string, body: Record<string, unknown>) =>
    request(app.getHttpServer()).post(`/exam-sessions/${sessionId}/problems`).set('Authorization', `Bearer ${token}`).send(body);

  it('rubric mẫu theo câu hỏi → 400 đúng thông báo, và không câu nào được tạo', async () => {
    const { owner, ctx } = await sessionWithTemplate('qs', 'qs');

    const res = await append(owner.token, ctx.sessionId, {
      title: 'Câu 2',
      pointsHundredths: 500,
      requiredDeliverableId: ctx.deliverableId,
      rubricId: ctx.rubricId,
      language: 'cpp',
    });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe(QS_TEMPLATE_REFUSAL);
    expect(await problemCount(ctx.sessionId)).toBe(1);
  });

  it('rubric mẫu chung vẫn nhân bản như cũ (không bị chặn nhầm)', async () => {
    const { owner, ctx } = await sessionWithTemplate('qa', 'qa');

    const res = await append(owner.token, ctx.sessionId, {
      title: 'Câu 2',
      pointsHundredths: 500,
      requiredDeliverableId: ctx.deliverableId,
      rubricId: ctx.rubricId,
      language: 'cpp',
    });

    expect(res.body.message ?? '').not.toBe(QS_TEMPLATE_REFUSAL);
    expect(JSON.stringify(res.body)).not.toMatch(/Rubric theo câu hỏi/);
  });
});
