import { createHash } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { ExamSessionEntity } from '../src/exam-session/entities/exam-session.entity';
import { GradingReferenceService } from '../src/grading/grading-reference.service';
import { execResult, fakeSandbox } from '../src/grading/investigator/testing/fake-sandbox';
import { INVESTIGATOR_DEPS, InvestigatorDeps } from '../src/grading/pipeline/investigator-deps';
import { BundleCaseInput, TestBundleService } from '../src/grading/test-bundle/test-bundle.service';
import { TestRunService } from '../src/grading/test-bundle/test-run.service';
import { StorageService } from '../src/storage/storage.service';
import { seedCriterion, seedSession, SeedSession } from './helpers/grading-seed';
import { rubricNameOf, seedAssignment, seedRuleOnly } from './helpers/investigator-seed';

/**
 * Đợt 2, Task 2 — trạng thái đối chiếu hai đáp án đi qua MỌI đường chép ca của gói test, và gói còn ca chờ không duyệt được.
 * Dựng gói bằng `createGeneratedWithin` (đường duy nhất của đợt 2 ghi được ba cột trạng thái), đọc lại bằng SQL thô.
 */
describe('Gói test — trạng thái đối chiếu (đợt 2, e2e)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let bundles: TestBundleService;
  let testRuns: TestRunService;
  const deps: InvestigatorDeps = { models: [], sandbox: null, challengers: [], caseLenses: [], ceilingOf: () => 1, close: async () => undefined };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(INVESTIGATOR_DEPS)
      .useValue(deps)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    ds = app.get(DataSource);
    bundles = app.get(TestBundleService);
    testRuns = app.get(TestRunService);
  }, 60_000);
  afterEach(() => {
    deps.sandbox = null;
  });
  afterAll(async () => {
    await app.close();
  }, 60_000);

  const kase = (caseKey: string, over: Partial<BundleCaseInput> = {}): BundleCaseInput => ({
    caseKey,
    group: 'co_ban',
    input: `in-${caseKey}\n`,
    expectedOutput: `out-${caseKey}\n`,
    ...over,
  });

  /** Ca như giảng viên gửi lên route tạo gói (`TestCaseDto`): không có trường trạng thái nào. */
  const dto = (caseKey: string, over: { input?: string; expectedOutput?: string } = {}) => ({
    caseKey,
    group: 'co_ban',
    input: `in-${caseKey}\n`,
    expectedOutput: `out-${caseKey}\n`,
    ...over,
  });

  /** Bốn trạng thái và một ca không có trạng thái, đủ để mọi đường chép ca phải giữ hay bỏ đúng. */
  const MIXED = (): BundleCaseInput[] => [
    kase('ag', { crossCheck: 'agreed' }),
    kase('pe', { crossCheck: 'pending', checkOutput: 'khac\n' }),
    kase('re', { crossCheck: 'resolved', checkOutput: 'kiem\n', resolvedChoice: 'check' }),
    kase('nc', { crossCheck: 'not_checked' }),
    kase('nu'),
  ];

  async function session(label: string, opts: Parameters<typeof seedSession>[2] = {}): Promise<SeedSession> {
    return seedSession(ds, label, { deliverableType: 'code_project', language: 'cpp', ...opts });
  }

  async function generate(
    ctx: SeedSession,
    cases: BundleCaseInput[],
    sourceRunId?: string | null,
  ): Promise<{ id: string; version: number }> {
    return ds.transaction((m) =>
      bundles.createGeneratedWithin(m, { sessionId: ctx.sessionId, teacherId: ctx.teacherId, origin: 'generated', cases, sourceRunId }),
    );
  }

  async function runRow(ctx: SeedSession): Promise<string> {
    const [run] = await ds.query(
      `INSERT INTO examcollect.grading_test_run (exam_session_id, kind, requested_by, status)
       VALUES ($1, 'generate_statement', $2, 'running') RETURNING id`,
      [ctx.sessionId, ctx.teacherId],
    );
    return run.id as string;
  }

  type Row = { case_key: string; cross_check: string | null; check_output: string | null; resolved_choice: string | null };
  async function casesOf(bundleId: string): Promise<Record<string, Row>> {
    const rows: Row[] = await ds.query(
      `SELECT case_key, cross_check, check_output, resolved_choice FROM examcollect.grading_test_case WHERE bundle_id = $1`,
      [bundleId],
    );
    return Object.fromEntries(rows.map((r) => [r.case_key, r]));
  }
  const stateOf = (r: Row) => [r.cross_check, r.check_output, r.resolved_choice];
  async function sourceRunOf(bundleId: string): Promise<string | null> {
    const [b] = await ds.query(`SELECT source_run_id FROM examcollect.grading_test_bundle WHERE id = $1`, [bundleId]);
    return b.source_run_id as string | null;
  }
  async function bundleCount(sessionId: string): Promise<number> {
    const [r] = await ds.query(`SELECT count(*)::int AS n FROM examcollect.grading_test_bundle WHERE exam_session_id = $1`, [sessionId]);
    return r.n as number;
  }

  describe('createGeneratedWithin / insertCases', () => {
    it('ghi đủ ba cột; ca vắng trạng thái đọc ra NULL', async () => {
      const ctx = await session('x2-insert');
      const b = await generate(ctx, MIXED());
      const rows = await casesOf(b.id);
      expect(stateOf(rows.ag)).toEqual(['agreed', null, null]);
      expect(stateOf(rows.pe)).toEqual(['pending', 'khac\n', null]);
      expect(stateOf(rows.re)).toEqual(['resolved', 'kiem\n', 'check']);
      expect(stateOf(rows.nc)).toEqual(['not_checked', null, null]);
      expect(stateOf(rows.nu)).toEqual([null, null, null]);
    });

    it('sourceRunId được ghi vào gói; vắng thì NULL', async () => {
      const ctx = await session('x2-srcrun');
      const run = await runRow(ctx);
      const withRun = await generate(ctx, [kase('a')], run);
      const without = await generate(ctx, [kase('a')]);
      expect(await sourceRunOf(withRun.id)).toBe(run);
      expect(await sourceRunOf(without.id)).toBeNull();
    });
  });

  describe('dropCase', () => {
    it('bỏ một ca: các ca còn lại giữ NGUYÊN trạng thái, phiên bản mới giữ source_run_id của gói gốc', async () => {
      const ctx = await session('x2-drop');
      const run = await runRow(ctx);
      const b = await generate(ctx, MIXED(), run);

      const next = await bundles.dropCase(ctx.sessionId, b.id, 'nu');

      expect(next.version).toBe(b.version + 1);
      const rows = await casesOf(next.id);
      expect(Object.keys(rows).sort()).toEqual(['ag', 'nc', 'pe', 're']);
      expect(stateOf(rows.ag)).toEqual(['agreed', null, null]);
      expect(stateOf(rows.pe)).toEqual(['pending', 'khac\n', null]);
      expect(stateOf(rows.re)).toEqual(['resolved', 'kiem\n', 'check']);
      expect(stateOf(rows.nc)).toEqual(['not_checked', null, null]);
      expect(await sourceRunOf(next.id)).toBe(run);
    });

    it('bỏ chính ca pending: phiên bản mới không còn ca chờ', async () => {
      const ctx = await session('x2-drop-pending');
      const b = await generate(ctx, [kase('ag', { crossCheck: 'agreed' }), kase('pe', { crossCheck: 'pending', checkOutput: 'x\n' })]);
      const next = await bundles.dropCase(ctx.sessionId, b.id, 'pe');
      const rows = await casesOf(next.id);
      expect(Object.keys(rows)).toEqual(['ag']);
      expect((await bundles.get(ctx.sessionId, next.id, ctx.teacherId)).pendingCount).toBe(0);
    });
  });

  describe('create kèm derivedFromBundleId', () => {
    it('gói gốc còn ca pending → 409 nêu số ca, nói "xác nhận các ca chờ trước", không tạo phiên bản nào', async () => {
      const ctx = await session('x2-derive-pending');
      const b = await generate(ctx, [
        kase('p1', { crossCheck: 'pending', checkOutput: 'x\n' }),
        kase('p2', { crossCheck: 'pending', checkOutput: 'y\n' }),
        kase('ag', { crossCheck: 'agreed' }),
      ]);
      const before = await bundleCount(ctx.sessionId);

      const attempt = bundles.create(ctx.sessionId, ctx.teacherId, { cases: [dto('ag')], derivedFromBundleId: b.id });

      await expect(attempt).rejects.toThrow(/2 ca/);
      await expect(
        bundles.create(ctx.sessionId, ctx.teacherId, { cases: [dto('ag')], derivedFromBundleId: b.id }),
      ).rejects.toThrow(/xác nhận các ca chờ trước/i);
      expect(await bundleCount(ctx.sessionId)).toBe(before);
    });

    it('gói gốc không có ca chờ: ca giữ nguyên caseKey, input, expectedOutput thì GIỮ trạng thái', async () => {
      const ctx = await session('x2-derive-keep');
      const b = await generate(ctx, [
        kase('ag', { crossCheck: 'agreed' }),
        kase('re', { crossCheck: 'resolved', checkOutput: 'kiem\n', resolvedChoice: 'check' }),
        kase('nc', { crossCheck: 'not_checked' }),
        kase('nu'),
      ]);

      const next = await bundles.create(ctx.sessionId, ctx.teacherId, {
        cases: [dto('ag'), dto('re'), dto('nc'), dto('nu')],
        derivedFromBundleId: b.id,
      });

      const rows = await casesOf(next.id);
      expect(stateOf(rows.ag)).toEqual(['agreed', null, null]);
      expect(stateOf(rows.re)).toEqual(['resolved', 'kiem\n', 'check']);
      expect(stateOf(rows.nc)).toEqual(['not_checked', null, null]);
      expect(stateOf(rows.nu)).toEqual([null, null, null]);
    });

    it('ca sửa expectedOutput, sửa input, hay thêm tay (khoá mới) có trạng thái NULL', async () => {
      const ctx = await session('x2-derive-edit');
      const b = await generate(ctx, [
        kase('e1', { crossCheck: 'agreed' }),
        kase('e2', { crossCheck: 'resolved', checkOutput: 'kiem\n', resolvedChoice: 'check' }),
        kase('e3', { crossCheck: 'agreed' }),
      ]);

      const next = await bundles.create(ctx.sessionId, ctx.teacherId, {
        cases: [
          dto('e1', { expectedOutput: 'sua\n' }),
          dto('e2', { input: 'sua\n' }),
          dto('e3'),
          dto('moi'),
        ],
        derivedFromBundleId: b.id,
      });

      const rows = await casesOf(next.id);
      expect(stateOf(rows.e1)).toEqual([null, null, null]);
      expect(stateOf(rows.e2)).toEqual([null, null, null]);
      expect(stateOf(rows.e3)).toEqual(['agreed', null, null]);
      expect(stateOf(rows.moi)).toEqual([null, null, null]);
    });

    it('ca hệ thống đã tự bỏ ở gói gốc, thêm lại bằng create, không mang trạng thái cũ (nó đã thành ca chấm được)', async () => {
      const ctx = await session('x2-derive-dropped');
      const b = await generate(ctx, [
        kase('ok', { crossCheck: 'agreed' }),
        kase('bo', { crossCheck: 'agreed', autoDroppedReason: 'không ổn định' }),
      ]);
      const next = await bundles.create(ctx.sessionId, ctx.teacherId, { cases: [dto('ok'), dto('bo')], derivedFromBundleId: b.id });
      const rows = await casesOf(next.id);
      expect(stateOf(rows.ok)).toEqual(['agreed', null, null]);
      expect(stateOf(rows.bo)).toEqual([null, null, null]);
    });

    it('gói tạo không kèm derivedFromBundleId: mọi ca NULL, source_run_id NULL', async () => {
      const ctx = await session('x2-derive-none');
      await generate(ctx, [kase('ag', { crossCheck: 'agreed' })], await runRow(ctx));
      const next = await bundles.create(ctx.sessionId, ctx.teacherId, { cases: [dto('ag')] });
      expect(stateOf((await casesOf(next.id)).ag)).toEqual([null, null, null]);
      expect(await sourceRunOf(next.id)).toBeNull();
    });

    it('phiên bản dẫn xuất không thừa source_run_id (gói gốc của nó đã không còn ca chờ)', async () => {
      const ctx = await session('x2-derive-srcrun');
      const b = await generate(ctx, [kase('ag', { crossCheck: 'agreed' })], await runRow(ctx));
      const next = await bundles.create(ctx.sessionId, ctx.teacherId, { cases: [dto('ag')], derivedFromBundleId: b.id });
      expect(await sourceRunOf(next.id)).toBeNull();
    });
  });

  describe('approve', () => {
    it('gói còn ca pending → 409 nêu số ca, approved_at vẫn null', async () => {
      const ctx = await session('x2-approve-pending');
      const b = await generate(ctx, [kase('ag', { crossCheck: 'agreed' }), kase('pe', { crossCheck: 'pending', checkOutput: 'x\n' })]);

      await expect(bundles.approve(ctx.sessionId, b.id, ctx.teacherId)).rejects.toThrow(/1 ca/);

      const [row] = await ds.query(`SELECT approved_at FROM examcollect.grading_test_bundle WHERE id = $1`, [b.id]);
      expect(row.approved_at).toBeNull();
    });

    it('hết ca chờ thì duyệt qua', async () => {
      const ctx = await session('x2-approve-ok');
      const b = await generate(ctx, [kase('ag', { crossCheck: 'agreed' }), kase('pe', { crossCheck: 'pending', checkOutput: 'x\n' })]);
      const next = await bundles.dropCase(ctx.sessionId, b.id, 'pe');
      const approved = await bundles.approve(ctx.sessionId, next.id, ctx.teacherId);
      expect(approved.id).toBe(next.id);
    });

    it('gói cũ không có cột đối chiếu duyệt như trước', async () => {
      const ctx = await session('x2-approve-legacy');
      const b = await bundles.create(ctx.sessionId, ctx.teacherId, { cases: [dto('a'), dto('b')] });
      await expect(bundles.approve(ctx.sessionId, b.id, ctx.teacherId)).resolves.toMatchObject({ id: b.id });
    });
  });

  describe('get và list', () => {
    it('get trả crossCheck, checkOutput, resolvedChoice của từng ca và pendingCount của gói', async () => {
      const ctx = await session('x2-get');
      const b = await generate(ctx, MIXED());
      const detail = await bundles.get(ctx.sessionId, b.id, ctx.teacherId);
      const byKey = Object.fromEntries(detail.cases.map((c) => [c.caseKey, c]));
      expect(detail.pendingCount).toBe(1);
      expect(byKey.ag).toMatchObject({ crossCheck: 'agreed', checkOutput: null, resolvedChoice: null });
      expect(byKey.pe).toMatchObject({ crossCheck: 'pending', checkOutput: 'khac\n', resolvedChoice: null });
      expect(byKey.re).toMatchObject({ crossCheck: 'resolved', checkOutput: 'kiem\n', resolvedChoice: 'check' });
      expect(byKey.nc).toMatchObject({ crossCheck: 'not_checked', checkOutput: null, resolvedChoice: null });
      expect(byKey.nu).toMatchObject({ crossCheck: null, checkOutput: null, resolvedChoice: null });
    });

    it('list trả pendingCount của từng gói (gói không có ca chờ là 0)', async () => {
      const ctx = await session('x2-list');
      const withPending = await generate(ctx, MIXED());
      const clean = await bundles.create(ctx.sessionId, ctx.teacherId, { cases: [dto('a')] });
      const list = await bundles.list(ctx.sessionId);
      expect(list.find((x) => x.id === withPending.id)?.pendingCount).toBe(1);
      expect(list.find((x) => x.id === clean.id)?.pendingCount).toBe(0);
    });

    it('rubricCoverage.agreedCount/pendingCount/notCheckedCount khớp trạng thái các ca (agreed và resolved cùng vào agreedCount)', async () => {
      const ctx = await session('x2-cover');
      await seedCriterion(ds, ctx.rubricId, 'dung_dan', 10);
      const rule = await seedRuleOnly(ds, ctx.teacherId, 'sai_bien_am', { kind: 'test_group_failed', group: 'bien_am' }, 'active');
      await seedAssignment(ds, ctx.teacherId, await rubricNameOf(ds, ctx.rubricId), rule.ruleId, 'dung_dan');
      const inGroup = (key: string, over: Partial<BundleCaseInput>) => kase(key, { group: 'bien_am', ...over });
      const b = await generate(ctx, [
        inGroup('ag', { crossCheck: 'agreed' }),
        inGroup('re', { crossCheck: 'resolved', checkOutput: 'k\n', resolvedChoice: 'main' }),
        inGroup('pe', { crossCheck: 'pending', checkOutput: 'x\n' }),
        inGroup('nc', { crossCheck: 'not_checked' }),
        inGroup('nu', {}),
        kase('ngoai', { crossCheck: 'agreed' }),
      ]);

      const detail = await bundles.get(ctx.sessionId, b.id, ctx.teacherId);

      expect(detail.rubricCoverage).toEqual([
        { group: 'bien_am', ruleKeys: ['sai_bien_am'], caseCount: 5, agreedCount: 2, pendingCount: 1, notCheckedCount: 1 },
      ]);
    });
  });

  describe('chạy thử (TestRunService.run)', () => {
    const CODE = '#include <iostream>\nint main() { std::cout << "ok"; }\n';

    async function giveSource(ctx: SeedSession): Promise<void> {
      const sha = createHash('sha256').update(CODE, 'utf8').digest('hex');
      const key = `grading-reference/${ctx.sessionId}/source-${sha}.cpp`;
      await app.get(StorageService).putObject(key, Buffer.from(CODE, 'utf8'), 'text/plain; charset=utf-8');
      const entity = await ds.getRepository(ExamSessionEntity).findOneByOrFail({ id: ctx.sessionId });
      await app.get(GradingReferenceService).upsert(entity, { modelAnswerNote: 'Đáp án mẫu' }, ctx.teacherId, 'teacher', true, { key, sha256: sha });
    }

    it('mỗi ca của kết quả mang crossCheck của ca gói; dòng grading_test_run.cases đã lưu KHÔNG có trường mới', async () => {
      const ctx = await session('x2-run');
      await giveSource(ctx);
      const b = await generate(ctx, [kase('ag', { crossCheck: 'agreed' }), kase('pe', { crossCheck: 'pending', checkOutput: 'x\n' }), kase('nu')]);
      deps.sandbox = fakeSandbox((req) => execResult(req.cases.map((c) => ({ name: c.name, group: c.group, status: 'pass' }))));

      const result = await testRuns.run(ctx.sessionId, ctx.teacherId, b.id, null);

      const byName = Object.fromEntries(result.cases.map((c) => [c.name, c.crossCheck]));
      expect(byName).toEqual({ ag: 'agreed', nu: null, pe: 'pending' });
      const [stored] = await ds.query(`SELECT cases FROM examcollect.grading_test_run WHERE id = $1`, [result.runId]);
      expect((stored.cases as Record<string, unknown>[]).every((c) => !('crossCheck' in c))).toBe(true);
    });
  });
});
