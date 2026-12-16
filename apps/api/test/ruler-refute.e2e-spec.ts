import { createHash } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { AppModule } from '../src/app.module';
import { PostgresExceptionFilter } from '../src/common/postgres-exception.filter';
import { ExamSessionEntity } from '../src/exam-session/entities/exam-session.entity';
import { GradingReferenceEntity } from '../src/grading/entities/grading-reference.entity';
import { GradingReferenceService } from '../src/grading/grading-reference.service';
import { ScoreService } from '../src/grading/scoring/score.service';
import { BundleCaseInput, TestBundleService } from '../src/grading/test-bundle/test-bundle.service';
import { StorageService } from '../src/storage/storage.service';
import { createTestAccount } from './helpers/create-account';
import { seedSession, SeedSession } from './helpers/grading-seed';
import { seedInvestigatorResult, seedInvestigatorSession, seedRule, storedWith } from './helpers/investigator-seed';

/**
 * Đợt 2, Task 7 — bác đáp án mẫu gắn vào BĂM. Giảng viên chọn output của lượt kiểm (hay tự gõ khác đáp án chính) ở một ca chờ thì đáp án mà
 * gói đó được sinh ra từ nó bị hạ về `unverified` và không xác nhận lại được; một đáp án KHÁC (băm khác, hay do giảng viên tải) không bị đụng.
 * Gói dựng bằng `createGeneratedWithin` + một dòng `grading_test_run` mang `source_sha256` (đường truy về đáp án đã sinh).
 */
describe('Bác đáp án mẫu gắn vào băm (đợt 2, e2e)', () => {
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
    const email = `refute_${label}_${counter}_${stamp}@example.com`;
    const id = await createTestAccount(ds, { email, password: 'correct-horse-battery', role: 'teacher' });
    const res = await request(app.getHttpServer()).post('/auth/login').send({ email, password: 'correct-horse-battery' });
    return { id, token: res.body.accessToken as string };
  }
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const sha = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

  const kase = (caseKey: string, over: Partial<BundleCaseInput> = {}): BundleCaseInput => ({
    caseKey,
    group: 'co_ban',
    input: `in-${caseKey}\n`,
    expectedOutput: `out-${caseKey}\n`,
    ...over,
  });
  const FIXTURE = (): BundleCaseInput[] => [
    kase('pe1', { crossCheck: 'pending', checkOutput: 'chk-pe1\n' }),
    kase('pe2', { crossCheck: 'pending', checkOutput: 'chk-pe2\n' }),
    kase('ag', { crossCheck: 'agreed' }),
  ];
  /** Một ca bác (chọn output kiểm) và một ca giữ chính: đủ để `refuted` = true. */
  const REFUTING = [
    { caseKey: 'pe1', choice: 'check' },
    { caseKey: 'pe2', choice: 'main' },
  ];
  const KEEPING = [
    { caseKey: 'pe1', choice: 'main' },
    { caseKey: 'pe2', choice: 'drop' },
  ];

  interface Ctx {
    owner: { id: string; token: string };
    session: SeedSession;
    entity: ExamSessionEntity;
    bundleId: string;
    version: number;
    runId: string;
    hash: string;
  }

  /** Dòng chạy sinh (mang băm của đáp án đã sinh) + một gói mang `source_run_id` trỏ tới nó. */
  async function addGeneratedBundle(owner: { id: string }, sessionId: string, hash: string, cases: BundleCaseInput[] = FIXTURE()) {
    const [run] = await ds.query(
      `INSERT INTO examcollect.grading_test_run (exam_session_id, kind, source_sha256, requested_by, status, finished_at)
       VALUES ($1, 'generate_statement', $2, $3, 'pass', now()) RETURNING id`,
      [sessionId, hash, owner.id],
    );
    const created = await ds.transaction((m) =>
      bundles.createGeneratedWithin(m, { sessionId, teacherId: owner.id, origin: 'generated', cases, sourceRunId: run.id as string }),
    );
    return { runId: run.id as string, bundleId: created.id, version: created.version };
  }

  /**
   * Phiên có đáp án mẫu do hệ thống sinh (băm `hash`, thước `verified`), một gói sinh từ nó, và lượt xác nhận thước của giảng viên
   * (nên `ruler_trust = 'teacher'` và có `ruler_confirmed_at` — thứ mà một lần bác phải xoá).
   */
  async function setup(
    label: string,
    opts: { origin?: 'generated' | 'teacher'; confirm?: boolean; cases?: BundleCaseInput[]; beforeBundle?: (session: SeedSession) => Promise<void> } = {},
  ): Promise<Ctx> {
    const owner = await login(label);
    const session = await seedSession(ds, `refute-${label}-${counter}`, { teacherId: owner.id, deliverableType: 'code_project', language: 'cpp' });
    const hash = sha(`code-${label}-${counter}-${stamp}`);
    // Dữ liệu của người khác dựng trên cùng phiên (vd. gói ghim phiên bản 1) phải có TRƯỚC gói sinh, để `nextVersion` tránh nó.
    await opts.beforeBundle?.(session);
    await ds.query(
      `INSERT INTO examcollect.grading_reference
         (exam_session_id, model_answer_source_key, model_answer_source_sha256, model_answer_origin, model_answer_unverified, ruler_trust, created_by)
       VALUES ($1, $2, $3, $4, false, $5, $6)`,
      [
        session.sessionId,
        `grading-reference/${session.sessionId}/source-${hash}.cpp`,
        hash,
        opts.origin ?? 'generated',
        (opts.origin ?? 'generated') === 'generated' ? 'verified' : 'teacher',
        owner.id,
      ],
    );
    const generated = await addGeneratedBundle(owner, session.sessionId, hash, opts.cases);
    const entity = await ds.getRepository(ExamSessionEntity).findOneByOrFail({ id: session.sessionId });
    const ctx: Ctx = { owner, session, entity, hash, ...generated };
    if (opts.confirm !== false) expect((await confirmRuler(ctx)).status).toBe(200);
    return ctx;
  }

  const resolve = (ctx: Ctx, resolutions: unknown, bundleId = ctx.bundleId, token = ctx.owner.token) =>
    request(app.getHttpServer()).post(`/exam-sessions/${ctx.session.sessionId}/test-bundles/${bundleId}/resolve-cases`).set(as(token)).send({ resolutions });
  const confirmRuler = (ctx: Ctx) => request(app.getHttpServer()).post(`/exam-sessions/${ctx.session.sessionId}/ruler/confirm`).set(as(ctx.owner.token));
  const readiness = (ctx: Ctx) => request(app.getHttpServer()).get(`/exam-sessions/${ctx.session.sessionId}/grading-readiness`).set(as(ctx.owner.token));

  async function refOf(sessionId: string) {
    const [row] = await ds.query(
      `SELECT ruler_trust, model_answer_unverified, ruler_confirmed_by, ruler_confirmed_at, ruler_refuted_sha256, model_answer_origin, model_answer_source_sha256
         FROM examcollect.grading_reference WHERE exam_session_id = $1`,
      [sessionId],
    );
    return row as {
      ruler_trust: string | null;
      model_answer_unverified: boolean;
      ruler_confirmed_by: string | null;
      ruler_confirmed_at: Date | null;
      ruler_refuted_sha256: string | null;
      model_answer_origin: string | null;
      model_answer_source_sha256: string | null;
    };
  }

  /** Một dòng `grading_result` đang chấm: kích hoạt luật khoá chấm (`isGradingLocked`). */
  async function lockGrading(ctx: Ctx) {
    counter += 1;
    const [submission] = await ds.query(
      `INSERT INTO examcollect.submission (exam_session_id, required_deliverable_id, student_mssv, student_name_input, home_class_id, home_teacher_id, status)
       VALUES ($1, $2, $3, 'SV', $4, $5, 'received') RETURNING id`,
      [ctx.session.sessionId, ctx.session.deliverableId, `RF${counter}${Date.now() % 100000}`.slice(0, 20), ctx.session.classId, ctx.owner.id],
    );
    for (const next of ['validated', 'collected']) await ds.query(`UPDATE examcollect.submission SET status = $1 WHERE id = $2`, [next, submission.id]);
    await ds.query(`INSERT INTO examcollect.grading_result (submission_id, rubric_id_version, grading_triggered_by, status) VALUES ($1, $2, $3, 'ai_grading')`, [
      submission.id,
      ctx.session.rubricId,
      ctx.owner.id,
    ]);
  }

  describe('resolveCases bác đáp án đã sinh gói', () => {
    it('lô có ca chọn `check` → trust unverified, cờ chưa kiểm chứng, xoá xác nhận, ghi băm đã bác', async () => {
      const ctx = await setup('check');
      const before = await refOf(ctx.session.sessionId);
      expect(before).toMatchObject({ ruler_trust: 'teacher', model_answer_unverified: false, ruler_confirmed_by: ctx.owner.id });
      expect(before.ruler_confirmed_at).not.toBeNull();

      const res = await resolve(ctx, REFUTING);

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ refuted: true, trustChanged: true, note: null });
      const after = await refOf(ctx.session.sessionId);
      expect(after).toMatchObject({
        ruler_trust: 'unverified',
        model_answer_unverified: true,
        ruler_confirmed_by: null,
        ruler_confirmed_at: null,
        ruler_refuted_sha256: ctx.hash,
        model_answer_source_sha256: ctx.hash,
      });
    });

    it('`typed` khác cả hai output cũng là bác; `typed` bằng output chính thì KHÔNG', async () => {
      const typedOther = await setup('typed-other');
      expect((await resolve(typedOther, [{ caseKey: 'pe1', choice: 'typed', output: 'một kết quả khác hẳn\n' }, { caseKey: 'pe2', choice: 'main' }])).status).toBe(201);
      expect((await refOf(typedOther.session.sessionId)).ruler_trust).toBe('unverified');

      const typedMain = await setup('typed-main');
      const res = await resolve(typedMain, [{ caseKey: 'pe1', choice: 'typed', output: 'out-pe1\n' }, { caseKey: 'pe2', choice: 'main' }]);
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ refuted: false, trustChanged: false, note: null });
      expect(await refOf(typedMain.session.sessionId)).toMatchObject({ ruler_trust: 'teacher', ruler_refuted_sha256: null });
    });

    it('lô toàn `main` hay `drop` → trust KHÔNG đổi, xác nhận cũ còn nguyên', async () => {
      const ctx = await setup('keep');

      const res = await resolve(ctx, KEEPING);

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ refuted: false, trustChanged: false, note: null });
      const after = await refOf(ctx.session.sessionId);
      expect(after).toMatchObject({ ruler_trust: 'teacher', model_answer_unverified: false, ruler_confirmed_by: ctx.owner.id, ruler_refuted_sha256: null });
      expect(after.ruler_confirmed_at).not.toBeNull();
    });

    it('đáp án hiện hành đã đổi sang băm khác rồi mới xác nhận gói cũ chọn `check`: trust của đáp án MỚI không đổi, phản hồi có `note`, các ca vẫn được xác nhận', async () => {
      const ctx = await setup('stale', { confirm: false });
      const newHash = sha(`code-moi-${ctx.hash}`);
      await ds.query(`UPDATE examcollect.grading_reference SET model_answer_source_sha256 = $2 WHERE exam_session_id = $1`, [ctx.session.sessionId, newHash]);

      const res = await resolve(ctx, REFUTING);

      expect(res.status).toBe(201);
      expect(res.body.refuted).toBe(true);
      expect(res.body.trustChanged).toBe(false);
      expect(res.body.note).toMatch(/không phải đáp án đã sinh gói này/);
      expect(await refOf(ctx.session.sessionId)).toMatchObject({ ruler_trust: 'verified', model_answer_unverified: false, ruler_refuted_sha256: null });
      const cases = await ds.query(`SELECT cross_check FROM examcollect.grading_test_case WHERE bundle_id = $1 AND case_key IN ('pe1','pe2')`, [res.body.id]);
      expect(cases.map((c: { cross_check: string }) => c.cross_check)).toEqual(['resolved', 'resolved']);
    });

    it('gói sinh ở lần A, sinh lại lần B (băm hiện hành là của B): xác nhận gói A chọn `check` KHÔNG đổi trust của B; xác nhận gói B thì có', async () => {
      const ctx = await setup('regen', { confirm: false });
      const hashB = sha(`code-B-${ctx.hash}`);
      await ds.query(`UPDATE examcollect.grading_reference SET model_answer_source_sha256 = $2 WHERE exam_session_id = $1`, [ctx.session.sessionId, hashB]);
      const b = await addGeneratedBundle(ctx.owner, ctx.session.sessionId, hashB);

      const onA = await resolve(ctx, REFUTING, ctx.bundleId);
      expect(onA.status).toBe(201);
      expect(onA.body).toMatchObject({ trustChanged: false });
      expect(await refOf(ctx.session.sessionId)).toMatchObject({ ruler_trust: 'verified', ruler_refuted_sha256: null });

      const onB = await resolve(ctx, REFUTING, b.bundleId);
      expect(onB.status).toBe(201);
      expect(onB.body).toMatchObject({ trustChanged: true, note: null });
      expect(await refOf(ctx.session.sessionId)).toMatchObject({ ruler_trust: 'unverified', ruler_refuted_sha256: hashB });
    });

    it('phiên bản do `dropCase` chép từ gói sinh (còn ca chờ) vẫn tìm đúng đáp án đã sinh qua `source_run_id`', async () => {
      const ctx = await setup('dropcase');
      const dropped = await request(app.getHttpServer())
        .post(`/exam-sessions/${ctx.session.sessionId}/test-bundles/${ctx.bundleId}/drop-case`)
        .set(as(ctx.owner.token))
        .send({ caseKey: 'ag' });
      expect(dropped.status).toBe(201);
      expect(dropped.body.id).not.toBe(ctx.bundleId);

      const res = await resolve(ctx, REFUTING, dropped.body.id as string);

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ refuted: true, trustChanged: true });
      expect(await refOf(ctx.session.sessionId)).toMatchObject({ ruler_trust: 'unverified', ruler_refuted_sha256: ctx.hash });
    });

    it('đáp án hiện hành do giảng viên tải (origin teacher) có CÙNG băm với mã đã sinh: KHÔNG bị bác', async () => {
      const ctx = await setup('teacher-same-hash', { origin: 'teacher', confirm: false });

      const res = await resolve(ctx, REFUTING);

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ refuted: true, trustChanged: false });
      expect(res.body.note).toMatch(/không phải đáp án đã sinh gói này/);
      expect(await refOf(ctx.session.sessionId)).toMatchObject({ ruler_trust: 'teacher', ruler_refuted_sha256: null });
    });

    it('gói không do hệ thống sinh (không có `source_run_id`) chọn `check` → không đổi gì, có `note`', async () => {
      const ctx = await setup('no-run', { confirm: false });
      // Gói do giảng viên dựng tay hay chép từ nơi khác: không có dòng chạy sinh nào đứng sau (`source_run_id` NULL).
      const { id: bundleId } = await ds.transaction((m) =>
        bundles.createGeneratedWithin(m, { sessionId: ctx.session.sessionId, teacherId: ctx.owner.id, origin: 'generated', cases: FIXTURE(), sourceRunId: null }),
      );

      const res = await resolve(ctx, REFUTING, bundleId);

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ trustChanged: false });
      expect(res.body.note).toMatch(/không phải đáp án đã sinh gói này/);
      expect(await refOf(ctx.session.sessionId)).toMatchObject({ ruler_trust: 'verified', ruler_refuted_sha256: null });
    });

    it('phiên đã chấm → 409, trust không đổi', async () => {
      const ctx = await setup('graded');
      await lockGrading(ctx);

      const res = await resolve(ctx, REFUTING);

      expect(res.status).toBe(409);
      expect(await refOf(ctx.session.sessionId)).toMatchObject({ ruler_trust: 'teacher', ruler_refuted_sha256: null });
    });
  });

  describe('xác nhận thước sau khi bị bác', () => {
    it('sau khi bác, `confirmRuler` → 409 (không trả mốc cũ); gọi hai lần vẫn 409', async () => {
      const ctx = await setup('confirm-409');
      expect((await resolve(ctx, REFUTING)).status).toBe(201);

      for (let i = 0; i < 2; i += 1) {
        const res = await confirmRuler(ctx);
        expect(res.status).toBe(409);
        expect(res.body.confirmedAt).toBeUndefined();
      }
      expect(await refOf(ctx.session.sessionId)).toMatchObject({ ruler_trust: 'unverified', ruler_confirmed_at: null, ruler_confirmed_by: null });
    });

    it('bác rồi xác nhận lại nhiều lần: không để lại `ruler_confirmed_at` cũ', async () => {
      const ctx = await setup('no-stale-confirmed-at');
      expect((await resolve(ctx, REFUTING)).status).toBe(201);
      await confirmRuler(ctx);
      await confirmRuler(ctx);
      expect((await refOf(ctx.session.sessionId)).ruler_confirmed_at).toBeNull();
    });

    it('đáp án CHƯA từng bị bác → 200; kể cả đáp án chỉ có ghi chú (băm NULL, cả hai cột NULL) không bị 409 oan', async () => {
      const owner = await login('note-only');
      const session = await seedSession(ds, `refute-note-${counter}`, { teacherId: owner.id, deliverableType: 'code_project', language: 'cpp' });
      await ds.query(
        `INSERT INTO examcollect.grading_reference (exam_session_id, model_answer_note, model_answer_origin, model_answer_unverified, ruler_trust, created_by)
         VALUES ($1, 'ghi chú đáp án', 'authoring', true, 'unverified', $2)`,
        [session.sessionId, owner.id],
      );
      const ctx = { owner, session } as Ctx;

      const res = await confirmRuler(ctx);

      expect(res.status).toBe(200);
      expect(await refOf(session.sessionId)).toMatchObject({ ruler_trust: 'teacher', ruler_refuted_sha256: null });
    });

    it('một lần bác chen vào GIỮA lúc `confirmRuler` đọc và lúc ghi → 409 và không ghi xác nhận (điều kiện nằm trong câu UPDATE)', async () => {
      const ctx = await setup('race', { confirm: false });
      const references = app.get<Repository<GradingReferenceEntity>>(getRepositoryToken(GradingReferenceEntity));
      // Bản chụp TRƯỚC khi bác: chưa bác, chưa xác nhận — thứ `confirmRuler` đã đọc xong khi lần bác đến.
      const stale = await references.findOneByOrFail({ examSessionId: ctx.session.sessionId });
      expect((await resolve(ctx, REFUTING)).status).toBe(201);
      const spy = jest.spyOn(references, 'findOne').mockResolvedValueOnce(stale);

      const res = await confirmRuler(ctx);
      spy.mockRestore();

      expect(res.status).toBe(409);
      expect(await refOf(ctx.session.sessionId)).toMatchObject({ ruler_trust: 'unverified', ruler_confirmed_at: null, ruler_refuted_sha256: ctx.hash });
    });

    it('xác nhận lần hai khi chưa bị bác vẫn trả đúng mốc lần đầu (idempotent)', async () => {
      const ctx = await setup('idempotent');
      const { ruler_confirmed_at: first } = await refOf(ctx.session.sessionId);
      const again = await confirmRuler(ctx);
      expect(again.status).toBe(200);
      expect(new Date(again.body.confirmedAt).getTime()).toBe(new Date(first as Date).getTime());
    });
  });

  describe('đường khác ghi đáp án gỡ dấu bác', () => {
    async function refuted(label: string): Promise<Ctx> {
      const ctx = await setup(label);
      expect((await resolve(ctx, REFUTING)).status).toBe(201);
      expect(await refOf(ctx.session.sessionId)).toMatchObject({ ruler_trust: 'unverified', ruler_refuted_sha256: ctx.hash });
      return ctx;
    }

    it('giảng viên tải đáp án riêng (confirmAnswerSource) → `ruler_refuted_sha256` null, trust theo đường đó, `confirmRuler` chạy lại được', async () => {
      const ctx = await refuted('own-upload');
      const post = (path: string, body: object) => request(app.getHttpServer()).post(`/exam-sessions/${ctx.session.sessionId}/grading-reference/${path}`).set(as(ctx.owner.token)).send(body);
      const up = await post('answer-source/upload-url', { extension: 'cpp' });
      expect(up.status).toBe(201);
      const put = await fetch(up.body.uploadUrl as string, { method: 'PUT', body: 'int main() { return 42; }\n' });
      expect(put.ok).toBe(true);
      expect((await post('answer-source/confirm', { storageKey: up.body.storageKey })).status).toBe(201);

      expect(await refOf(ctx.session.sessionId)).toMatchObject({ ruler_refuted_sha256: null, ruler_trust: 'unverified', model_answer_origin: 'teacher' });
      expect((await confirmRuler(ctx)).status).toBe(200);
      expect(await refOf(ctx.session.sessionId)).toMatchObject({ ruler_trust: 'teacher' });
    });

    it('sinh lại (băm mới) → `ruler_refuted_sha256` null và trust theo kết quả kiểm ví dụ mới', async () => {
      const ctx = await refuted('regenerate');
      const code = `int main() { return ${counter}; }\n`;
      const hash = sha(code);
      const key = `grading-reference/${ctx.session.sessionId}/source-${hash}.cpp`;
      await app.get(StorageService).putObject(key, Buffer.from(code, 'utf8'), 'text/plain; charset=utf-8');

      await ds.transaction((m) => app.get(GradingReferenceService).writeGeneratedSource(m, ctx.entity, ctx.owner.id, { key, sha256: hash }, 'verified'));

      expect(await refOf(ctx.session.sessionId)).toMatchObject({
        ruler_refuted_sha256: null,
        ruler_trust: 'verified',
        model_answer_unverified: false,
        model_answer_origin: 'generated',
        model_answer_source_sha256: hash,
      });
      expect((await confirmRuler(ctx)).status).toBe(200);
    });

    it('PUT lưu đáp án với `modelAnswerUnverified:false` mà KHÔNG gửi đáp án mới, sau khi bác: trust vẫn `unverified`', async () => {
      const ctx = await refuted('put-flag');

      const res = await request(app.getHttpServer())
        .put(`/exam-sessions/${ctx.session.sessionId}/grading-reference`)
        .set(as(ctx.owner.token))
        .send({ modelAnswerUnverified: false });

      expect(res.status).toBe(200);
      expect(await refOf(ctx.session.sessionId)).toMatchObject({ ruler_trust: 'unverified', model_answer_unverified: true, ruler_refuted_sha256: ctx.hash });
    });

    it('PUT kèm đáp án mới (ghi chú của giảng viên) → `ruler_refuted_sha256` null', async () => {
      const ctx = await refuted('put-new');

      const res = await request(app.getHttpServer())
        .put(`/exam-sessions/${ctx.session.sessionId}/grading-reference`)
        .set(as(ctx.owner.token))
        .send({ modelAnswerNote: 'đáp án tôi tự viết' });

      expect(res.status).toBe(200);
      // Lượt chỉ gửi ghi chú thừa kế cờ chưa kiểm chứng như mọi lượt PUT trước đợt 2 (nên thước vẫn `unverified`); điều đợt này đòi là dấu bác
      // đã gỡ, nên giảng viên xác nhận lại được.
      expect(await refOf(ctx.session.sessionId)).toMatchObject({ ruler_refuted_sha256: null, ruler_trust: 'unverified', model_answer_origin: 'teacher' });
      expect((await confirmRuler(ctx)).status).toBe(200);
      expect(await refOf(ctx.session.sessionId)).toMatchObject({ ruler_trust: 'teacher' });
    });
  });

  describe('đầu ra', () => {
    it('`readiness()` báo `sources.modelAnswer.refuted` = true sau bác và false sau khi tải đáp án riêng', async () => {
      const ctx = await setup('readiness');
      expect((await readiness(ctx)).body.sources.modelAnswer.refuted).toBe(false);

      expect((await resolve(ctx, REFUTING)).status).toBe(201);
      const after = await readiness(ctx);
      expect(after.status).toBe(200);
      expect(after.body.sources.modelAnswer).toMatchObject({ refuted: true, unverified: true });

      const note = await request(app.getHttpServer())
        .put(`/exam-sessions/${ctx.session.sessionId}/grading-reference`)
        .set(as(ctx.owner.token))
        .send({ modelAnswerNote: 'đáp án riêng' });
      expect(note.status).toBe(200);
      expect((await readiness(ctx)).body.sources.modelAnswer.refuted).toBe(false);
    });

    it('thước `unverified` sau bác làm `decide` gắn cờ: bài đúng hoàn toàn về giảng viên, không tự quyết (đối chứng: thước teacher → tự quyết)', async () => {
      const ctx = await setup('flag', { beforeBundle: (session) => seedInvestigatorSession(ds, session).then(() => undefined) });
      expect((await resolve(ctx, REFUTING)).status).toBe(201);
      // Sau khi bác mới dựng kết quả chấm: kết quả chấm khoá việc xác nhận ca (xem test "phiên đã chấm").
      await seedRule(ds, ctx.owner.id, 'sai_bien', 'tinh_dung', { kind: 'test_group_failed', group: 'bien' });
      await seedRule(ds, ctx.owner.id, 'ten_bien', 'trinh_bay', null);
      const { resultId } = await seedInvestigatorResult(
        ds,
        ctx.session,
        storedWith(
          [
            { ruleKey: 'sai_bien', checkedBy: 'machine' as const },
            { ruleKey: 'ten_bien', checkedBy: 'model' as const },
          ],
          [],
          false,
        ),
      );
      const scores = app.get(ScoreService);

      expect((await scores.preview(resultId, (rules) => rules)).outcome).toBe('flagged');

      await ds.query(`UPDATE examcollect.grading_reference SET ruler_trust = 'teacher', model_answer_unverified = false WHERE exam_session_id = $1`, [ctx.session.sessionId]);
      expect((await scores.preview(resultId, (rules) => rules)).outcome).toBe('auto');
    });
  });
});
