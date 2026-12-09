import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { RubricService } from '../src/grading/rubric.service';
import { isQsRubricSql, loadQsApproaches, rubricKindOfResult } from '../src/grading/scoring/rubric-kind';
import { seedCriterion, seedResult, seedSession } from './helpers/grading-seed';
import { seedQsRubric } from './helpers/investigator-seed';

/**
 * Spec B, task 7: MỘT nơi quyết rubric của kết quả là rubric theo câu hỏi — loại của rubric ĐÃ GHIM
 * (`grading_result.rubric_id_version`), không theo `pipeline`, không theo rubric hiện tại của phiên — và MỘT bộ đọc
 * cách giải/bước cho tầng không có Nest, cho ra cùng cấu trúc như `RubricService.loadQsApproaches`.
 */
describe('Loại rubric của kết quả và cách giải của rubric theo câu hỏi (e2e)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let rubrics: RubricService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    ds = app.get(DataSource);
    rubrics = app.get(RubricService);
  });
  afterAll(async () => app.close());

  async function qaRubric(teacherId: string, label: string): Promise<string> {
    const [row] = await ds.query(
      `INSERT INTO examcollect.rubric (version, teacher_id, name) VALUES (1, $1, $2) RETURNING id`,
      [teacherId, `Rubric chung ${label} ${Date.now()}`],
    );
    await seedCriterion(ds, row.id, 'tinh_dung', 10);
    return row.id as string;
  }

  it('rubricKindOfResult theo rubric đã ghim của kết quả: không theo pipeline, không theo rubric hiện tại của phiên', async () => {
    const ctx = await seedSession(ds, 'rk-kind', { deliverableType: 'code_project', language: 'cpp' });
    await seedQsRubric(ds, ctx.rubricId, [{ key: 'lap', steps: [2, 3] }]);
    const qsOneShot = await seedResult(ds, ctx, 'one_shot');
    const qsInvestigator = await seedResult(ds, ctx, 'investigator');
    const qa = await qaRubric(ctx.teacherId, 'rk-kind');
    const qaInvestigator = await seedResult(ds, { ...ctx, rubricId: qa }, 'investigator');
    // Phiên đổi sang rubric chung SAU khi đã ghim: kết quả cũ vẫn mang rubric đã ghim.
    await ds.query(`UPDATE examcollect.exam_session SET rubric_id = $2 WHERE id = $1`, [ctx.sessionId, qa]);

    expect(await rubricKindOfResult(ds.manager, qsOneShot.resultId)).toBe('qs');
    expect(await rubricKindOfResult(ds.manager, qsInvestigator.resultId)).toBe('qs');
    expect(await rubricKindOfResult(ds.manager, qaInvestigator.resultId)).toBe('qa');
  });

  it('rubricKindOfResult của kết quả không tồn tại → ném, không đoán "qa"', async () => {
    await expect(rubricKindOfResult(ds.manager, '00000000-0000-4000-8000-000000000000')).rejects.toThrow(/kết quả chấm/);
  });

  it('loadQsApproaches cho CÙNG cấu trúc như RubricService.loadQsApproaches; cách không bước vẫn có steps: []', async () => {
    const ctx = await seedSession(ds, 'rk-load');
    const seeded = await seedQsRubric(ds, ctx.rubricId, [
      { key: 'hai_con_tro', name: 'Hai con trỏ', steps: [1, 2.5, { description: 'Trả về tích lớn nhất', maxPoints: 0.5 }] },
      { key: 'chua_co_buoc', name: 'Chưa tách bước', steps: [] },
      { key: 'vet_can', name: 'Vét cạn', steps: [3] },
    ]);

    const mine = await loadQsApproaches(ds.manager, ctx.rubricId);
    const theirs = await rubrics.loadQsApproaches(ctx.rubricId);

    expect(mine).toEqual(theirs);
    expect(mine).toEqual(seeded);
    expect(mine.map((a) => a.key)).toEqual(['hai_con_tro', 'chua_co_buoc', 'vet_can']);
    expect(mine[0].steps).toEqual([
      { key: 'hai_con_tro_s1', description: 'Bước 1 của hai_con_tro', maxPoints: 1 },
      { key: 'hai_con_tro_s2', description: 'Bước 2 của hai_con_tro', maxPoints: 2.5 },
      { key: 'hai_con_tro_s3', description: 'Trả về tích lớn nhất', maxPoints: 0.5 },
    ]);
    expect(mine[1]).toEqual({ key: 'chua_co_buoc', name: 'Chưa tách bước', steps: [] });
  });

  it('thứ tự theo sort_order của cách giải và của bước, không theo thứ tự chèn hay theo khoá', async () => {
    const ctx = await seedSession(ds, 'rk-order');
    await ds.query(`UPDATE examcollect.rubric SET kind = 'qs' WHERE id = $1`, [ctx.rubricId]);
    const approach = async (key: string, sortOrder: number): Promise<string> => {
      const [row] = await ds.query(
        `INSERT INTO examcollect.rubric_approach (rubric_id, key, name, sort_order) VALUES ($1, $2, $3, $4) RETURNING id`,
        [ctx.rubricId, key, `Cách ${key}`, sortOrder],
      );
      return row.id as string;
    };
    const step = (approachId: string, key: string, sortOrder: number, points: number) =>
      ds.query(
        `INSERT INTO examcollect.rubric_criterion (rubric_id, description, max_points, sort_order, key, approach_id)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [ctx.rubricId, `Bước ${key}`, points, sortOrder, key, approachId],
      );
    // Chèn ngược: cách "z" (sort 2) trước, rồi "a" (sort 0), rồi "m" (sort 1); bước của "a" chèn s2 trước s1.
    const z = await approach('z_cuoi', 2);
    const a = await approach('a_dau', 0);
    const m = await approach('m_giua', 1);
    await step(z, 'z_cuoi_s1', 0, 1);
    await step(a, 'a_dau_s2', 1, 2);
    await step(a, 'a_dau_s1', 0, 1);
    await step(m, 'm_giua_s1', 0, 4);

    const mine = await loadQsApproaches(ds.manager, ctx.rubricId);

    expect(mine).toEqual(await rubrics.loadQsApproaches(ctx.rubricId));
    expect(mine.map((x) => [x.key, x.steps.map((s) => s.key)])).toEqual([
      ['a_dau', ['a_dau_s1', 'a_dau_s2']],
      ['m_giua', ['m_giua_s1']],
      ['z_cuoi', ['z_cuoi_s1']],
    ]);
  });

  it('rubric chung → loadQsApproaches trả mảng rỗng (không có cách giải nào)', async () => {
    const ctx = await seedSession(ds, 'rk-qa');
    await seedCriterion(ds, ctx.rubricId, 'tinh_dung', 10);
    expect(await loadQsApproaches(ds.manager, ctx.rubricId)).toEqual([]);
  });

  it('isQsRubricSql lọc đúng kết quả của rubric theo câu hỏi, và từ chối bí danh không phải định danh', async () => {
    const ctx = await seedSession(ds, 'rk-sql', { deliverableType: 'code_project', language: 'cpp' });
    await seedQsRubric(ds, ctx.rubricId, [{ key: 'lap', steps: [1] }]);
    const qs = await seedResult(ds, ctx, 'investigator');
    const qa = await seedResult(ds, { ...ctx, rubricId: await qaRubric(ctx.teacherId, 'rk-sql') }, 'investigator');
    const ids = [qs.resultId, qa.resultId];

    const only: { id: string }[] = await ds.query(
      `SELECT g.id FROM examcollect.grading_result g WHERE g.id = ANY($1::uuid[]) AND ${isQsRubricSql('g')}`,
      [ids],
    );
    const without: { id: string }[] = await ds.query(
      `SELECT g.id FROM examcollect.grading_result g WHERE g.id = ANY($1::uuid[]) AND NOT ${isQsRubricSql('g')}`,
      [ids],
    );

    expect(only.map((r) => r.id)).toEqual([qs.resultId]);
    expect(without.map((r) => r.id)).toEqual([qa.resultId]);
    expect(() => isQsRubricSql('g; DROP TABLE x')).toThrow();
    expect(() => isQsRubricSql('')).toThrow();
  });
});
