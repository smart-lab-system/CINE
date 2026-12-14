import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { InvestigationContextService } from '../src/grading/pipeline/investigation-context.service';
import { loadRuleEntries } from '../src/grading/pipeline/rule-entries';
import { StorageService } from '../src/storage/storage.service';
import { QUESTION, seedCodeSession, seedCodeSubmission, SOURCE } from './helpers/code-session-seed';
import { seedCriterion, seedResult, seedSession, SeedSession } from './helpers/grading-seed';
import {
  rubricNameOf,
  seedAssignment,
  seedPinnedBundle,
  seedPrices,
  seedQsRubric,
  SeedQsApproach,
  seedRule,
  seedRuleOnly,
  unpinBundle,
} from './helpers/investigator-seed';

/** Ngữ cảnh điều tra dựng từ DB và kho lưu trữ (§5, §2.1); thiếu thước / đề chữ là không chấm được (§4.4). */
describe('InvestigationContextService (e2e)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let storage: StorageService;
  let contexts: InvestigationContextService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    ds = app.get(DataSource);
    storage = app.get(StorageService);
    contexts = app.get(InvestigationContextService);
  });
  afterAll(async () => app.close());

  it('phiên đủ đồ → ngữ cảnh đủ: ngôn ngữ, đề chữ, bài nộp, gói test, bảng lỗi của giảng viên', async () => {
    const s = await seedCodeSession(ds, storage, 'ic-ok');
    const { resultId } = await seedCodeSubmission(ds, storage, s);
    const built = await contexts.build(resultId);
    expect(built.kind).toBe('ok');
    if (built.kind !== 'ok') throw new Error('unreachable');
    expect(built.teacherId).toBe(s.ctx.teacherId);
    expect(built.ctx).toMatchObject({
      language: 'cpp',
      problemStatement: QUESTION,
      requiredComplexity: null,
      driver: null,
      entry: null,
      submission: { files: [{ path: 'main.cpp', content: SOURCE }] },
      testBundle: { id: s.bundleId, cases: [
        { name: 'c1', group: 'co_ban', input: '1', expected: '1' },
        { name: 'c2', group: 'bien', input: '2', expected: '2' },
      ] },
      modelAnswerAvailable: false,
    });
    expect(built.ctx.rules.map((r) => [r.ruleKey, r.checkedBy, r.priced])).toEqual([
      ['sai_bien', 'machine', true],
      ['ten_bien', 'model', true],
    ]);
    expect(built.ruleTable).toEqual([
      { ruleKey: 'sai_bien', checkedBy: 'machine' },
      { ruleKey: 'ten_bien', checkedBy: 'model' },
    ]);
    expect(built.ctx.budget.maxToolCalls).toBeGreaterThan(0);
  });

  it('phiên chưa ghim gói test → system, nêu gói test', async () => {
    const s = await seedCodeSession(ds, storage, 'ic-nobundle');
    await unpinBundle(ds, s.ctx.sessionId);
    const { resultId } = await seedCodeSubmission(ds, storage, s);
    const ctx = await contexts.build(resultId);
    expect(ctx).toMatchObject({ kind: 'ungradable', class: 'system', reason: expect.stringMatching(/gói test/) });
    expect((ctx as { reason: string }).reason).not.toMatch(/§/);
  });

  it('đề chỉ có bản PDF (chưa đọc được thành chữ) → system, nêu đề', async () => {
    const s = await seedCodeSession(ds, storage, 'ic-pdf', { questionFilename: 'de-bai.pdf', question: '%PDF-1.4 ...' });
    const { resultId } = await seedCodeSubmission(ds, storage, s);
    expect(await contexts.build(resultId)).toMatchObject({ kind: 'ungradable', class: 'system', reason: expect.stringMatching(/đề bài/) });
  });

  it('phiên không có đề → system, nêu đề', async () => {
    const s = await seedCodeSession(ds, storage, 'ic-noq', { question: null });
    const { resultId } = await seedCodeSubmission(ds, storage, s);
    expect(await contexts.build(resultId)).toMatchObject({ kind: 'ungradable', class: 'system', reason: expect.stringMatching(/đề bài/) });
  });

  it('bài nộp RAR → submission (chấm thủ công)', async () => {
    const s = await seedCodeSession(ds, storage, 'ic-rar');
    const { resultId } = await seedCodeSubmission(ds, storage, s, Buffer.concat([Buffer.from('Rar!\x1a\x07\x00', 'latin1'), Buffer.alloc(32)]));
    expect(await contexts.build(resultId)).toMatchObject({ kind: 'ungradable', class: 'submission' });
  });

  /**
   * Spec B §5.2 (task 7): rubric theo câu hỏi nạp cách giải và bước của rubric ĐÃ GHIM cho kết quả, bảng lỗi rỗng.
   * Các ca dưới đặt đề lên câu (`exam_problem.statement`) và thay byte bài nộp bằng nguồn cố định (tiền lệ
   * `archive-check.e2e-spec.ts`): thứ được kiểm là các lần đọc DB, không phải kho lưu trữ.
   */
  describe('rubric theo câu hỏi', () => {
    const STATEMENT = 'Tìm tích lớn nhất của k phần tử liên tiếp.';
    const V1: SeedQsApproach[] = [
      { key: 'cua_so_truot', name: 'Cửa sổ trượt', steps: [2, 3, 2] },
      { key: 'vet_can', name: 'Vét cạn', steps: [1, 2, 2] },
    ];

    beforeEach(() => {
      jest.spyOn(storage, 'getObject').mockResolvedValue(Buffer.from(SOURCE));
    });
    afterEach(() => jest.restoreAllMocks());

    /** Phiên bài code C++ với gói test ghim, đề trên câu mặc định; rubric của phiên dựng bằng `rubric`. */
    async function codeSession(
      label: string,
      rubric: (ctx: SeedSession) => Promise<unknown>,
    ): Promise<{ ctx: SeedSession; bundleId: string }> {
      const ctx = await seedSession(ds, label, { deliverableType: 'code_project', language: 'cpp' });
      await rubric(ctx);
      const { bundleId } = await seedPinnedBundle(ds, ctx);
      await ds.query(`UPDATE examcollect.exam_problem SET statement = $2 WHERE exam_session_id = $1 AND ordinal = 1`, [
        ctx.sessionId,
        STATEMENT,
      ]);
      return { ctx, bundleId };
    }

    /** Kết quả đường điều tra trên rubric của `ctx`, gắn câu mặc định của phiên. */
    async function resultOnDefaultProblem(ctx: SeedSession): Promise<string> {
      const { resultId } = await seedResult(ds, ctx, 'investigator', `e2e/ic-qs/${randomUUID()}`);
      await ds.query(
        `UPDATE examcollect.grading_result g SET problem_id = p.id
           FROM examcollect.exam_problem p
          WHERE g.id = $1 AND p.exam_session_id = $2 AND p.ordinal = 1`,
        [resultId, ctx.sessionId],
      );
      return resultId;
    }

    it('ctx.qs là cách giải của rubric ĐÃ GHIM (phiên bản 1), dù đã có phiên bản 2 cùng tên và phiên trỏ sang nó', async () => {
      let v1: Awaited<ReturnType<typeof seedQsRubric>> = [];
      const { ctx } = await codeSession('ic-qs-pin', async (c) => {
        v1 = await seedQsRubric(ds, c.rubricId, V1);
      });
      const resultId = await resultOnDefaultProblem(ctx);
      const name = await rubricNameOf(ds, ctx.rubricId);
      const [v2] = await ds.query(
        `INSERT INTO examcollect.rubric (version, teacher_id, name) VALUES (2, $1, $2) RETURNING id`,
        [ctx.teacherId, name],
      );
      await seedQsRubric(ds, v2.id, [{ key: 'tien_to', name: 'Tích tiền tố', steps: [4, 3] }]);
      await ds.query(`UPDATE examcollect.rubric SET is_active = false WHERE id = $1`, [ctx.rubricId]);
      await ds.query(`UPDATE examcollect.exam_session SET rubric_id = $2 WHERE id = $1`, [ctx.sessionId, v2.id]);
      await ds.query(`UPDATE examcollect.exam_problem SET rubric_id = $2 WHERE exam_session_id = $1 AND ordinal = 1`, [
        ctx.sessionId,
        v2.id,
      ]);

      const built = await contexts.build(resultId);

      expect(built.kind).toBe('ok');
      if (built.kind !== 'ok') throw new Error('unreachable');
      expect(built.ctx.qs).toEqual({ approaches: v1 });
      expect(built.ctx.qs?.approaches.map((a) => a.key)).toEqual(['cua_so_truot', 'vet_can']);
      expect(built.ctx.problemStatement).toBe(STATEMENT);
      expect(built.ctx.submission.files).toEqual([{ path: 'main.cpp', content: SOURCE }]);
    });

    it('ctx.rules và ruleTable rỗng NGAY CẢ KHI giảng viên có lỗi gán vào đúng tên rubric theo câu hỏi đó', async () => {
      const { ctx } = await codeSession('ic-qs-rules', (c) => seedQsRubric(ds, c.rubricId, V1));
      const name = await rubricNameOf(ds, ctx.rubricId);
      const rule = await seedRuleOnly(ds, ctx.teacherId, 'sai_bien', { kind: 'test_group_failed', group: 'bien' });
      await seedAssignment(ds, ctx.teacherId, name, rule.ruleId, 'cua_so_truot_s1');
      // Bẫy đã giương: đọc bảng lỗi theo TÊN rubric thì có dòng này.
      expect((await loadRuleEntries(ds.manager, ctx.teacherId, name)).entries.map((e) => e.ruleKey)).toEqual(['sai_bien']);
      const resultId = await resultOnDefaultProblem(ctx);

      const built = await contexts.build(resultId);

      expect(built.kind).toBe('ok');
      if (built.kind !== 'ok') throw new Error('unreachable');
      expect(built.ctx.rules).toEqual([]);
      expect(built.ruleTable).toEqual([]);
      expect(built.ctx.qs?.approaches.map((a) => a.key)).toEqual(['cua_so_truot', 'vet_can']);
    });

    it.each([
      ['không có cách giải nào', [] as SeedQsApproach[]],
      ['có cách giải nhưng không cách nào có bước', [{ key: 'rong', steps: [] }] as SeedQsApproach[]],
    ])('rubric theo câu hỏi %s → không chấm được lớp system, nêu rõ, không ném', async (_label, approaches) => {
      const { ctx } = await codeSession('ic-qs-empty', (c) => seedQsRubric(ds, c.rubricId, approaches));
      const resultId = await resultOnDefaultProblem(ctx);

      const built = await contexts.build(resultId);

      expect(built).toMatchObject({ kind: 'ungradable', class: 'system', reason: expect.stringMatching(/cách giải/) });
      expect((built as { reason: string }).reason).toMatch(/bước/);
      expect((built as { reason: string }).reason).not.toMatch(/§|\bQS\b|\bqs\b/);
    });

    it('rubric chung → ctx.qs vắng mặt, bảng lỗi và mọi trường như cũ', async () => {
      // Cùng rubric hai tiêu chí như `seedInvestigatorSession`; gói do `codeSession` ghim.
      const { ctx, bundleId } = await codeSession('ic-qa', async (c) => {
        await seedCriterion(ds, c.rubricId, 'tinh_dung', 6);
        await seedCriterion(ds, c.rubricId, 'trinh_bay', 4);
      });
      const bien = await seedRule(ds, ctx.teacherId, 'sai_bien', 'tinh_dung', { kind: 'test_group_failed', group: 'bien' });
      const ten = await seedRule(ds, ctx.teacherId, 'ten_bien', 'trinh_bay');
      await seedPrices(ds, ctx.teacherId, { [bien.ruleId]: '1.50', [ten.ruleId]: '0.50' });
      const resultId = await resultOnDefaultProblem(ctx);

      const built = await contexts.build(resultId);

      expect(built.kind).toBe('ok');
      if (built.kind !== 'ok') throw new Error('unreachable');
      expect('qs' in built.ctx).toBe(false);
      expect(built.ctx).toMatchObject({
        language: 'cpp',
        problemStatement: STATEMENT,
        submission: { files: [{ path: 'main.cpp', content: SOURCE }] },
        testBundle: { id: bundleId, cases: [
          { name: 'c1', group: 'co_ban', input: '1', expected: '1' },
          { name: 'c2', group: 'bien', input: '2', expected: '2' },
        ] },
      });
      expect(built.ctx.rules.map((r) => [r.ruleKey, r.checkedBy, r.priced])).toEqual([
        ['sai_bien', 'machine', true],
        ['ten_bien', 'model', true],
      ]);
      expect(built.ruleTable).toEqual([
        { ruleKey: 'sai_bien', checkedBy: 'machine' },
        { ruleKey: 'ten_bien', checkedBy: 'model' },
      ]);
    });
  });
});
