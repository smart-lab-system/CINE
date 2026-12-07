import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { InvestigationContextService } from '../src/grading/pipeline/investigation-context.service';
import { loadScoreContext } from '../src/grading/scoring/score-inputs';
import { StorageService } from '../src/storage/storage.service';
import { SOURCE } from './helpers/code-session-seed';
import { seedResult, seedSession, SeedSession } from './helpers/grading-seed';
import { seedInvestigatorSession, seedQsRubric } from './helpers/investigator-seed';

/**
 * Spec B, task 7 (Review Focus 3, K3): kết quả của câu 2 phải dùng gói test và rubric của CHÍNH câu 2, ở cả ngữ cảnh
 * điều tra (`build`) lẫn đầu vào lượt tính (`loadScoreContext`, nơi sàn phủ ca và `score_computation.test_bundle_id`
 * đọc gói). Trước task này `loadScoreContext` đọc gói của câu mặc định cho mọi kết quả.
 *
 * Byte bài nộp lấy qua `StorageService.getObject` được thay bằng nguồn cố định (tiền lệ `archive-check.e2e-spec.ts`):
 * thứ được kiểm ở đây là các lần đọc DB, không phải kho lưu trữ.
 */
describe('Gói test và rubric theo câu của kết quả (e2e)', () => {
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
  beforeEach(() => {
    jest.spyOn(storage, 'getObject').mockResolvedValue(Buffer.from(SOURCE));
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => app.close());

  const QS_APPROACHES = [
    { key: 'cua_so_truot', name: 'Cửa sổ trượt', steps: [2, 3, 2] },
    { key: 'vet_can', name: 'Vét cạn', steps: [1, 2, 2] },
  ];

  /** Kết quả đường điều tra của `ctx` (rubric `ctx.rubricId`), gắn câu `problemId` (NULL = dòng cũ chưa có câu). */
  async function resultOn(ctx: SeedSession, problemId: string | null): Promise<string> {
    const { resultId } = await seedResult(ds, ctx, 'investigator', `e2e/score-context-per-problem/${randomUUID()}`);
    if (problemId) {
      await ds.query(`UPDATE examcollect.grading_result SET problem_id = $2 WHERE id = $1`, [resultId, problemId]);
    }
    return resultId;
  }

  /**
   * Phiên hai câu: câu 1 rubric chung (`tinh_dung` 6, `trinh_bay` 4) + gói `c1`/`c2` (ghim qua ghi kép như API);
   * câu 2 rubric theo câu hỏi riêng + gói riêng ba ca. Mỗi câu có đề riêng (`exam_problem.statement`).
   */
  async function twoProblemSession(label: string) {
    const ctx = await seedSession(ds, label, { deliverableType: 'code_project', language: 'cpp' });
    const { bundleId: bundle1 } = await seedInvestigatorSession(ds, ctx);
    await ds.query(
      `UPDATE examcollect.exam_problem SET statement = 'Đề câu 1: tổng mảng.' WHERE exam_session_id = $1 AND ordinal = 1`,
      [ctx.sessionId],
    );
    const [p1] = await ds.query(`SELECT id FROM examcollect.exam_problem WHERE exam_session_id = $1 AND ordinal = 1`, [
      ctx.sessionId,
    ]);
    const problem1 = p1.id as string;

    const [r2] = await ds.query(
      `INSERT INTO examcollect.rubric (version, teacher_id, name) VALUES (1, $1, $2) RETURNING id`,
      [ctx.teacherId, `Rubric câu 2 ${label} ${Date.now()}`],
    );
    const rubric2 = r2.id as string;
    const approaches2 = await seedQsRubric(ds, rubric2, QS_APPROACHES);
    const [p2] = await ds.query(
      `INSERT INTO examcollect.exam_problem (exam_session_id, ordinal, title, points_hundredths, rubric_id, statement, language)
       VALUES ($1, 2, 'Câu 2', 700, $2, 'Đề câu 2: tích lớn nhất của k phần tử liên tiếp.', 'cpp') RETURNING id`,
      [ctx.sessionId, rubric2],
    );
    const problem2 = p2.id as string;
    const [b2] = await ds.query(
      `INSERT INTO examcollect.grading_test_bundle (exam_session_id, version, origin, created_by, approved_by, approved_at, problem_id)
       VALUES ($1, 2, 'teacher', $2, $2, now(), $3) RETURNING id`,
      [ctx.sessionId, ctx.teacherId, problem2],
    );
    const bundle2 = b2.id as string;
    await ds.query(
      `INSERT INTO examcollect.grading_test_case (bundle_id, case_key, "group", input, expected_output)
       VALUES ($1, 'q2_a', 'co_ban', '3 2\n1 2 3', '6'), ($1, 'q2_b', 'bien', '1 1\n5', '5'), ($1, 'q2_c', 'lon', '2 2\n9 9', '81')`,
      [bundle2],
    );
    await ds.query(`UPDATE examcollect.exam_problem SET test_bundle_id = $2 WHERE id = $1`, [problem2, bundle2]);
    return { ctx, problem1, problem2, bundle1, bundle2, rubric2, approaches2 };
  }

  it('loadScoreContext: kết quả câu 2 đọc gói của câu 2; câu 1 giữ gói câu 1; dòng cũ problem_id NULL rơi về câu mặc định', async () => {
    const s = await twoProblemSession('scpp-score');
    const r1 = await resultOn(s.ctx, s.problem1);
    const r2 = await resultOn({ ...s.ctx, rubricId: s.rubric2 }, s.problem2);
    const legacy = await resultOn(s.ctx, null);

    const c2 = await loadScoreContext(ds.manager, r2);
    expect(c2).toMatchObject({
      problemId: s.problem2,
      rubricId: s.rubric2,
      bundleId: s.bundle2,
      bundleCases: [
        { name: 'q2_a', group: 'co_ban' },
        { name: 'q2_b', group: 'bien' },
        { name: 'q2_c', group: 'lon' },
      ],
    });

    const c1 = await loadScoreContext(ds.manager, r1);
    expect(c1).toMatchObject({
      problemId: s.problem1,
      rubricId: s.ctx.rubricId,
      bundleId: s.bundle1,
      bundleCases: [{ name: 'c1', group: 'co_ban' }, { name: 'c2', group: 'bien' }],
    });

    const old = await loadScoreContext(ds.manager, legacy);
    expect(old).toMatchObject({
      problemId: s.problem1,
      bundleId: s.bundle1,
      bundleCases: [{ name: 'c1', group: 'co_ban' }, { name: 'c2', group: 'bien' }],
    });
  });

  it('loadScoreContext: rubric theo câu hỏi → rubricKind "qs" + cách giải của rubric đã ghim; rubric chung → "qa", qsApproaches null', async () => {
    const s = await twoProblemSession('scpp-kind');
    const r1 = await resultOn(s.ctx, s.problem1);
    const r2 = await resultOn({ ...s.ctx, rubricId: s.rubric2 }, s.problem2);

    expect(await loadScoreContext(ds.manager, r2)).toMatchObject({ rubricKind: 'qs', qsApproaches: s.approaches2 });
    expect(await loadScoreContext(ds.manager, r1)).toMatchObject({ rubricKind: 'qa', qsApproaches: null });
  });

  it('build: kết quả câu 2 dùng gói, đề và rubric theo câu hỏi của câu 2; câu 1 dùng của câu 1, không có khối qs', async () => {
    const s = await twoProblemSession('scpp-build');
    const r1 = await resultOn(s.ctx, s.problem1);
    const r2 = await resultOn({ ...s.ctx, rubricId: s.rubric2 }, s.problem2);

    const b2 = await contexts.build(r2);
    expect(b2.kind).toBe('ok');
    if (b2.kind !== 'ok') throw new Error('unreachable');
    expect(b2.ctx.testBundle.id).toBe(s.bundle2);
    expect(b2.ctx.testBundle.cases.map((c) => c.name)).toEqual(['q2_a', 'q2_b', 'q2_c']);
    expect(b2.ctx.problemStatement).toBe('Đề câu 2: tích lớn nhất của k phần tử liên tiếp.');
    expect(b2.ctx.qs).toEqual({ approaches: s.approaches2 });
    expect(b2.ctx.rules).toEqual([]);
    expect(b2.ruleTable).toEqual([]);

    const b1 = await contexts.build(r1);
    expect(b1.kind).toBe('ok');
    if (b1.kind !== 'ok') throw new Error('unreachable');
    expect(b1.ctx.testBundle.id).toBe(s.bundle1);
    expect(b1.ctx.problemStatement).toBe('Đề câu 1: tổng mảng.');
    expect(b1.ctx.qs).toBeUndefined();
    expect('qs' in b1.ctx).toBe(false);
  });
});
