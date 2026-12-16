import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { PostgresExceptionFilter } from '../src/common/postgres-exception.filter';
import { GRADING_LOCKED_MESSAGE } from '../src/grading/grading-lock';
import { BundleCaseInput, TestBundleService } from '../src/grading/test-bundle/test-bundle.service';
import { createTestAccount } from './helpers/create-account';
import { seedSession, SeedSession } from './helpers/grading-seed';

/**
 * Đợt 2, Task 6 — route xác nhận các ca chờ: MỘT phiên bản mới cho cả lô, phiên bản cũ nguyên vẹn.
 * Gói dựng bằng `createGeneratedWithin` (đường duy nhất ghi được trạng thái `pending`), đọc lại bằng SQL thô.
 */
describe('Gói test — xác nhận ca chờ (đợt 2, e2e)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let bundles: TestBundleService;
  const stamp = Date.now();
  let counter = 0;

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
    counter += 1;
    const email = `resolve_${label}_${counter}_${stamp}@example.com`;
    const id = await createTestAccount(ds, { email, password: 'correct-horse-battery', role: 'teacher' });
    const res = await request(app.getHttpServer()).post('/auth/login').send({ email, password: 'correct-horse-battery' });
    return { id, token: res.body.accessToken as string };
  }
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });

  const kase = (caseKey: string, over: Partial<BundleCaseInput> = {}): BundleCaseInput => ({
    caseKey,
    group: 'co_ban',
    input: `in-${caseKey}\n`,
    expectedOutput: `out-${caseKey}\n`,
    ...over,
  });
  /** Hai ca chờ (`pe1`, `pe2`: output chính `out-…`, output kiểm `chk-…`) cùng ca khớp, chưa đối chiếu, không trạng thái, và ca hệ thống đã bỏ. */
  const FIXTURE = (): BundleCaseInput[] => [
    kase('pe1', { crossCheck: 'pending', checkOutput: 'chk-pe1\n' }),
    kase('pe2', { crossCheck: 'pending', checkOutput: 'chk-pe2\n' }),
    kase('ag', { crossCheck: 'agreed' }),
    kase('nc', { crossCheck: 'not_checked' }),
    kase('nu'),
    kase('dr', { expectedOutput: '', autoDroppedReason: 'hệ thống đã bỏ ca này' }),
  ];

  interface Ctx {
    owner: { id: string; token: string };
    session: SeedSession;
    bundleId: string;
    version: number;
  }
  async function setup(label: string, cases: BundleCaseInput[] = FIXTURE(), opts: { language?: string; harness?: Record<string, unknown>; withRun?: boolean } = {}): Promise<Ctx> {
    const owner = await login(label);
    const session = await seedSession(ds, `resolve-${label}-${counter}`, {
      teacherId: owner.id,
      deliverableType: 'code_project',
      language: opts.language ?? 'cpp',
    });
    let sourceRunId: string | null = null;
    if (opts.withRun) {
      const [run] = await ds.query(
        `INSERT INTO examcollect.grading_test_run (exam_session_id, kind, requested_by, status) VALUES ($1, 'generate_statement', $2, 'running') RETURNING id`,
        [session.sessionId, owner.id],
      );
      sourceRunId = run.id as string;
    }
    const created = await ds.transaction((m) =>
      bundles.createGeneratedWithin(m, {
        sessionId: session.sessionId,
        teacherId: owner.id,
        origin: 'generated',
        cases,
        sourceRunId,
        harness: opts.harness as never,
      }),
    );
    return { owner, session, bundleId: created.id, version: created.version };
  }

  const resolve = (ctx: Ctx, resolutions: unknown, token = ctx.owner.token, bundleId = ctx.bundleId, sessionId = ctx.session.sessionId) =>
    request(app.getHttpServer()).post(`/exam-sessions/${sessionId}/test-bundles/${bundleId}/resolve-cases`).set(as(token)).send({ resolutions });
  const BOTH_MAIN = [
    { caseKey: 'pe1', choice: 'main' },
    { caseKey: 'pe2', choice: 'main' },
  ];

  interface Row {
    case_key: string;
    expected_output: string;
    cross_check: string | null;
    check_output: string | null;
    resolved_choice: string | null;
    auto_dropped_reason: string | null;
  }
  async function rowsOf(bundleId: string): Promise<Record<string, Row>> {
    const rows: Row[] = await ds.query(
      `SELECT case_key, expected_output, cross_check, check_output, resolved_choice, auto_dropped_reason FROM examcollect.grading_test_case WHERE bundle_id = $1`,
      [bundleId],
    );
    return Object.fromEntries(rows.map((r) => [r.case_key, r]));
  }
  async function bundleCount(sessionId: string): Promise<number> {
    const [r] = await ds.query(`SELECT count(*)::int AS n FROM examcollect.grading_test_bundle WHERE exam_session_id = $1`, [sessionId]);
    return r.n as number;
  }

  /** Một dòng `grading_result` đang chấm: kích hoạt luật khoá chấm (`isGradingLocked`). */
  async function lockGrading(ctx: Ctx) {
    counter += 1;
    const [submission] = await ds.query(
      `INSERT INTO examcollect.submission (exam_session_id, required_deliverable_id, student_mssv, student_name_input, home_class_id, home_teacher_id, status)
       VALUES ($1, $2, $3, 'SV', $4, $5, 'received') RETURNING id`,
      [ctx.session.sessionId, ctx.session.deliverableId, `RC${counter}${Date.now() % 100000}`.slice(0, 20), ctx.session.classId, ctx.owner.id],
    );
    for (const next of ['validated', 'collected']) await ds.query(`UPDATE examcollect.submission SET status = $1 WHERE id = $2`, [next, submission.id]);
    await ds.query(`INSERT INTO examcollect.grading_result (submission_id, rubric_id_version, grading_triggered_by, status) VALUES ($1, $2, $3, 'ai_grading')`, [
      submission.id,
      ctx.session.rubricId,
      ctx.owner.id,
    ]);
  }

  it('xác nhận đủ ca chờ tạo ĐÚNG MỘT phiên bản mới (version + 1); phiên bản cũ nguyên vẹn, ca vẫn pending', async () => {
    const ctx = await setup('one-version');

    const res = await resolve(ctx, BOTH_MAIN);

    expect(res.status).toBe(201);
    expect(res.body.version).toBe(ctx.version + 1);
    expect(res.body.id).not.toBe(ctx.bundleId);
    expect(res.body.refuted).toBe(false);
    expect(await bundleCount(ctx.session.sessionId)).toBe(2);
    const old = await rowsOf(ctx.bundleId);
    expect(old.pe1).toMatchObject({ cross_check: 'pending', check_output: 'chk-pe1\n', resolved_choice: null, expected_output: 'out-pe1\n' });
    expect(old.pe2).toMatchObject({ cross_check: 'pending' });
  });

  it('mỗi lựa chọn: main giữ output chính, check lấy check_output, typed lấy chữ gõ, drop giữ ca kèm auto_dropped_reason; ca khác giữ nguyên trạng thái', async () => {
    const cases = [...FIXTURE(), kase('pe3', { crossCheck: 'pending', checkOutput: 'chk-pe3\n' }), kase('pe4', { crossCheck: 'pending', checkOutput: 'chk-pe4\n' })];
    const ctx = await setup('choices', cases);

    const res = await resolve(ctx, [
      { caseKey: 'pe1', choice: 'main' },
      { caseKey: 'pe2', choice: 'check' },
      { caseKey: 'pe3', choice: 'typed', output: 'do giảng viên gõ\n' },
      { caseKey: 'pe4', choice: 'drop' },
    ]);

    expect(res.status).toBe(201);
    expect(res.body.refuted).toBe(true);
    const rows = await rowsOf(res.body.id);
    expect(rows.pe1).toMatchObject({ cross_check: 'resolved', resolved_choice: 'main', expected_output: 'out-pe1\n', auto_dropped_reason: null });
    expect(rows.pe2).toMatchObject({ cross_check: 'resolved', resolved_choice: 'check', expected_output: 'chk-pe2\n', auto_dropped_reason: null });
    expect(rows.pe3).toMatchObject({ cross_check: 'resolved', resolved_choice: 'typed', expected_output: 'do giảng viên gõ\n', auto_dropped_reason: null });
    expect(rows.pe4).toMatchObject({ cross_check: 'resolved', resolved_choice: 'dropped', auto_dropped_reason: 'Giảng viên bỏ ca này khi xác nhận' });
    // Ca ngoài danh sách chờ giữ NGUYÊN trạng thái (kể cả ca hệ thống đã bỏ).
    expect(rows.ag).toMatchObject({ cross_check: 'agreed', check_output: null, resolved_choice: null });
    expect(rows.nc).toMatchObject({ cross_check: 'not_checked' });
    expect(rows.nu).toMatchObject({ cross_check: null, check_output: null, resolved_choice: null });
    expect(rows.dr).toMatchObject({ cross_check: null, auto_dropped_reason: 'hệ thống đã bỏ ca này' });
  });

  it('typed trùng output chính ghi main (không làm refuted); typed trùng output kiểm ghi check (làm refuted); chữ thô không được lưu', async () => {
    const ctx = await setup('typed-same');

    const res = await resolve(ctx, [
      { caseKey: 'pe1', choice: 'typed', output: 'out-pe1  \r\n\r\n' },
      { caseKey: 'pe2', choice: 'typed', output: 'chk-pe2' },
    ]);

    expect(res.status).toBe(201);
    expect(res.body.refuted).toBe(true);
    const rows = await rowsOf(res.body.id);
    expect(rows.pe1).toMatchObject({ resolved_choice: 'main', expected_output: 'out-pe1\n' });
    expect(rows.pe2).toMatchObject({ resolved_choice: 'check', expected_output: 'chk-pe2\n' });
  });

  it('problem_id, harness, origin và source_run_id của gói gốc được giữ ở phiên bản mới', async () => {
    const harness = { kind: 'java_function', method: 'solve', listOutput: 'json' };
    const ctx = await setup('keep-meta', FIXTURE(), { language: 'java', harness, withRun: true });
    const [before] = await ds.query(`SELECT problem_id, origin, harness, source_run_id, created_by FROM examcollect.grading_test_bundle WHERE id = $1`, [ctx.bundleId]);
    expect(before.source_run_id).not.toBeNull();

    const res = await resolve(ctx, BOTH_MAIN);

    expect(res.status).toBe(201);
    const [after] = await ds.query(`SELECT problem_id, origin, harness, source_run_id, created_by, approved_at FROM examcollect.grading_test_bundle WHERE id = $1`, [res.body.id]);
    expect(after).toMatchObject({
      problem_id: before.problem_id,
      origin: before.origin,
      harness,
      source_run_id: before.source_run_id,
      created_by: before.created_by,
      approved_at: null,
    });
  });

  describe('đầu vào sai → 400 và KHÔNG tạo phiên bản', () => {
    it.each([
      ['thiếu một ca chờ', [{ caseKey: 'pe1', choice: 'main' }]],
      ['trùng caseKey', [...BOTH_MAIN, { caseKey: 'pe1', choice: 'check' }]],
      ['caseKey không phải ca chờ', [...BOTH_MAIN, { caseKey: 'ag', choice: 'main' }]],
      ['caseKey không tồn tại', [...BOTH_MAIN, { caseKey: 'khong-co', choice: 'main' }]],
      ['typed thiếu output', [{ caseKey: 'pe1', choice: 'typed' }, BOTH_MAIN[1]]],
      ['typed có NUL', [{ caseKey: 'pe1', choice: 'typed', output: 'a\u0000b' }, BOTH_MAIN[1]]],
      ['typed từ 65 536 ký tự', [{ caseKey: 'pe1', choice: 'typed', output: 'x'.repeat(65_536) }, BOTH_MAIN[1]]],
      ['lựa chọn không có trong danh sách', [{ caseKey: 'pe1', choice: 'xoa' }, BOTH_MAIN[1]]],
      ['danh sách rỗng', []],
    ])('%s', async (_label, resolutions) => {
      const ctx = await setup('bad-input');

      const res = await resolve(ctx, resolutions);

      expect(res.status).toBe(400);
      expect(await bundleCount(ctx.session.sessionId)).toBe(1);
    });

    it('typed dài đúng 65 535 ký tự vẫn qua', async () => {
      const ctx = await setup('typed-max');

      const res = await resolve(ctx, [{ caseKey: 'pe1', choice: 'typed', output: 'x'.repeat(65_535) }, BOTH_MAIN[1]]);

      expect(res.status).toBe(201);
      expect((await rowsOf(res.body.id)).pe1.expected_output).toHaveLength(65_535);
    });
  });

  describe('điều kiện của gói và phiên → 409, không tạo phiên bản', () => {
    it('gói đã duyệt', async () => {
      const ctx = await setup('approved', [kase('ag', { crossCheck: 'agreed' }), kase('nu')]);
      const approved = await request(app.getHttpServer()).post(`/exam-sessions/${ctx.session.sessionId}/test-bundles/${ctx.bundleId}/approve`).set(as(ctx.owner.token));
      expect(approved.status).toBe(201);

      const res = await resolve(ctx, [{ caseKey: 'ag', choice: 'main' }]);

      expect(res.status).toBe(409);
      expect(await bundleCount(ctx.session.sessionId)).toBe(1);
    });

    it('phiên đã bắt đầu chấm (isGradingLocked trong transaction): 409 với GRADING_LOCKED_MESSAGE', async () => {
      const ctx = await setup('locked');
      await lockGrading(ctx);

      const res = await resolve(ctx, BOTH_MAIN);

      expect(res.status).toBe(409);
      expect(JSON.stringify(res.body)).toContain(GRADING_LOCKED_MESSAGE);
      expect(await bundleCount(ctx.session.sessionId)).toBe(1);
    });

    it('gói không còn ca chờ', async () => {
      const ctx = await setup('no-pending', [kase('ag', { crossCheck: 'agreed' }), kase('nu')]);

      const res = await resolve(ctx, [{ caseKey: 'ag', choice: 'main' }]);

      // Kiểm "còn ca chờ không" đến TRƯỚC khi đối chiếu danh sách: gói không có ca chờ thì mọi danh sách đều sai, và 409 nói đúng lý do.
      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/không còn ca chờ/);
      expect(await bundleCount(ctx.session.sessionId)).toBe(1);
    });

    it('xác nhận làm hết ca còn chấm được (mọi ca chờ chọn drop, gói không còn ca nào chấm được)', async () => {
      const ctx = await setup('drop-all', [
        kase('pe1', { crossCheck: 'pending', checkOutput: 'chk-pe1\n' }),
        kase('dr', { expectedOutput: '', autoDroppedReason: 'hệ thống đã bỏ ca này' }),
      ]);

      const res = await resolve(ctx, [{ caseKey: 'pe1', choice: 'drop' }]);

      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/ca cuối cùng|ít nhất một ca/);
      expect(await bundleCount(ctx.session.sessionId)).toBe(1);
    });
  });

  describe('quyền và phạm vi', () => {
    it('gói của phiên khác → 404', async () => {
      const ctx = await setup('other-session');
      const other = await seedSession(ds, `resolve-other-${counter}`, { teacherId: ctx.owner.id, deliverableType: 'code_project', language: 'cpp', startHoursAgo: 10 });

      const res = await resolve(ctx, BOTH_MAIN, ctx.owner.token, ctx.bundleId, other.sessionId);

      expect(res.status).toBe(404);
      expect(await bundleCount(ctx.session.sessionId)).toBe(1);
    });

    it('giảng viên khác → 403 và không tạo phiên bản; chưa đăng nhập → 401', async () => {
      const ctx = await setup('other-teacher');
      const stranger = await login('stranger');

      const forbidden = await resolve(ctx, BOTH_MAIN, stranger.token);
      const anonymous = await request(app.getHttpServer()).post(`/exam-sessions/${ctx.session.sessionId}/test-bundles/${ctx.bundleId}/resolve-cases`).send({ resolutions: BOTH_MAIN });

      expect(forbidden.status).toBe(403);
      expect(anonymous.status).toBe(401);
      expect(await bundleCount(ctx.session.sessionId)).toBe(1);
    });
  });

  it('sau khi xác nhận hết, approve bản mới qua; approve bản cũ vẫn 409', async () => {
    const ctx = await setup('approve-after');

    const res = await resolve(ctx, BOTH_MAIN);
    expect(res.status).toBe(201);
    const url = (bundleId: string) => `/exam-sessions/${ctx.session.sessionId}/test-bundles/${bundleId}/approve`;
    const oldApprove = await request(app.getHttpServer()).post(url(ctx.bundleId)).set(as(ctx.owner.token));
    const newApprove = await request(app.getHttpServer()).post(url(res.body.id)).set(as(ctx.owner.token));

    expect(oldApprove.status).toBe(409);
    expect(newApprove.status).toBe(201);
  });
});
