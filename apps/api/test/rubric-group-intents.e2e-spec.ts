import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { loadRubricGroupIntents, rubricIdOfProblem } from '../src/grading/rules/rubric-group-intents';
import { ensureDefaultProblem } from '../src/grading/problem/resolve-problem-config';
import { seedCriterion, seedSession, seedTeacher } from './helpers/grading-seed';
import { rubricNameOf, seedAssignment, seedRuleOnly } from './helpers/investigator-seed';

describe('đọc ý định nhóm test của rubric (đợt 1)', () => {
  let app: INestApplication;
  let ds: DataSource;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    ds = app.get(DataSource);
  }, 60_000);
  afterAll(async () => {
    await app.close();
  }, 60_000);

  /** Một phiên có rubric một tiêu chí `dung_dan`; trả cả tên rubric để gắn luật. */
  async function sessionWithRubric(label: string) {
    const ctx = await seedSession(ds, label);
    await seedCriterion(ds, ctx.rubricId, 'dung_dan', 10);
    return { ctx, rubricName: await rubricNameOf(ds, ctx.rubricId) };
  }

  async function ruleInRubric(
    teacherId: string,
    rubricName: string,
    ruleKey: string,
    predicate: object | null,
    state: 'active' | 'proposed' = 'active',
  ) {
    const rule = await seedRuleOnly(ds, teacherId, ruleKey, predicate, state);
    const assignmentId = await seedAssignment(ds, teacherId, rubricName, rule.ruleId, 'dung_dan');
    return { ...rule, assignmentId };
  }

  it('trả luật test_group_failed của rubric, theo nhóm', async () => {
    const { ctx, rubricName } = await sessionWithRubric('rgi-theo-nhom');
    await ruleInRubric(ctx.teacherId, rubricName, 'sai_bien_am_b', { kind: 'test_group_failed', group: 'bien_am' });
    await ruleInRubric(ctx.teacherId, rubricName, 'sai_bien_am_a', { kind: 'test_group_failed', group: 'bien_am' });
    await ruleInRubric(ctx.teacherId, rubricName, 'sai_tran', { kind: 'test_group_failed', group: 'Tràn số' });
    await ruleInRubric(ctx.teacherId, rubricName, 'goi_ham', { kind: 'calls_function', name: 'sort' });

    const intents = await loadRubricGroupIntents(ds.manager, ctx.teacherId, ctx.rubricId);

    expect(intents.map((g) => g.group)).toEqual(['Tràn số', 'bien_am']); // theo thứ tự chuỗi: chữ hoa đứng trước chữ thường
    const bienAm = intents.find((g) => g.group === 'bien_am')!;
    expect(bienAm.ruleKeys).toEqual(['sai_bien_am_a', 'sai_bien_am_b']);
    expect(bienAm.rules.map((r) => r.name)).toEqual(['sai_bien_am_a', 'sai_bien_am_b']); // seedRuleOnly: name = ruleKey
    expect(intents.find((g) => g.group === 'Tràn số')!.ruleKeys).toEqual(['sai_tran']);
    expect(intents.flatMap((g) => g.ruleKeys)).not.toContain('goi_ham');
  });

  it('đọc phiên bản HIỆN HÀNH của luật: INSERT thêm revision 2 với mô tả khác rồi đặt current_revision_id', async () => {
    const { ctx, rubricName } = await sessionWithRubric('rgi-hien-hanh');
    const rule = await ruleInRubric(ctx.teacherId, rubricName, 'sai_co_ban', { kind: 'test_group_failed', group: 'co_ban' });
    // Bảng bản sửa CHỈ THÊM (UPDATE bị trg_error_rule_revision_append_only từ chối): thêm bản 2 rồi chuyển con trỏ.
    const [rev2] = await ds.query(
      `INSERT INTO examcollect.error_rule_revision (error_rule_id, revision, name, description, predicate, created_by)
       VALUES ($1, 2, $2, $3, $4, $5) RETURNING id`,
      [
        rule.ruleId,
        'Sai ca cơ bản (mới)',
        'Mô tả mới của luật',
        JSON.stringify({ kind: 'test_group_failed', group: 'co_ban' }),
        ctx.teacherId,
      ],
    );
    await ds.query(`UPDATE examcollect.error_rule SET current_revision_id = $2 WHERE id = $1`, [rule.ruleId, rev2.id]);

    const [g] = await loadRubricGroupIntents(ds.manager, ctx.teacherId, ctx.rubricId);

    expect(g.rules).toEqual([{ ruleKey: 'sai_co_ban', name: 'Sai ca cơ bản (mới)', description: 'Mô tả mới của luật' }]);
  });

  it('đổi nhóm ở bản sửa mới: nhóm theo bản HIỆN HÀNH, không theo bản 1', async () => {
    const { ctx, rubricName } = await sessionWithRubric('rgi-doi-nhom');
    const rule = await ruleInRubric(ctx.teacherId, rubricName, 'sai_nhom', { kind: 'test_group_failed', group: 'cu' });
    const [rev2] = await ds.query(
      `INSERT INTO examcollect.error_rule_revision (error_rule_id, revision, name, description, predicate, created_by)
       VALUES ($1, 2, 'n', 'd', $2, $3) RETURNING id`,
      [rule.ruleId, JSON.stringify({ kind: 'test_group_failed', group: 'moi' }), ctx.teacherId],
    );
    await ds.query(`UPDATE examcollect.error_rule SET current_revision_id = $2 WHERE id = $1`, [rule.ruleId, rev2.id]);

    const intents = await loadRubricGroupIntents(ds.manager, ctx.teacherId, ctx.rubricId);

    expect(intents.map((g) => g.group)).toEqual(['moi']);
  });

  it('bỏ luật có rubric_error.removed_at khác null và luật không active', async () => {
    const { ctx, rubricName } = await sessionWithRubric('rgi-bo-qua');
    await ruleInRubric(ctx.teacherId, rubricName, 'con_dung', { kind: 'test_group_failed', group: 'a_con_dung' });
    const removed = await ruleInRubric(ctx.teacherId, rubricName, 'da_go', { kind: 'test_group_failed', group: 'b_da_go' });
    await ds.query(`UPDATE examcollect.rubric_error SET removed_at = now() WHERE id = $1`, [removed.assignmentId]);
    await ruleInRubric(ctx.teacherId, rubricName, 'chi_de_xuat', { kind: 'test_group_failed', group: 'c_de_xuat' }, 'proposed');

    const intents = await loadRubricGroupIntents(ds.manager, ctx.teacherId, ctx.rubricId);

    expect(intents.map((g) => g.group)).toEqual(['a_con_dung']);
  });

  it('rubricId null → [] và không truy vấn', async () => {
    const spy = jest.spyOn(ds.manager, 'query');
    try {
      expect(await loadRubricGroupIntents(ds.manager, await seedTeacher(ds, 'rgi-null'), null)).toEqual([]);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('rubric của giảng viên khác → []', async () => {
    const { ctx, rubricName } = await sessionWithRubric('rgi-chu');
    await ruleInRubric(ctx.teacherId, rubricName, 'sai_chu', { kind: 'test_group_failed', group: 'co_ban' });
    const other = await seedTeacher(ds, 'rgi-khac');

    expect(await loadRubricGroupIntents(ds.manager, other, ctx.rubricId)).toEqual([]);
  });

  it('rubric theo câu hỏi (kind qs) dù có luật test_group_failed gắn vào → []: chấm qs không đánh giá luật', async () => {
    const { ctx, rubricName } = await sessionWithRubric('rgi-qs');
    await ruleInRubric(ctx.teacherId, rubricName, 'sai_bien_am_qs', { kind: 'test_group_failed', group: 'bien_am' });
    await ds.query(`UPDATE examcollect.rubric SET kind = 'qs' WHERE id = $1`, [ctx.rubricId]);

    expect(await loadRubricGroupIntents(ds.manager, ctx.teacherId, ctx.rubricId)).toEqual([]);
  });

  it('rubric không có luật máy nào → []', async () => {
    const { ctx, rubricName } = await sessionWithRubric('rgi-khong-luat');
    await ruleInRubric(ctx.teacherId, rubricName, 'chi_goi_ham', { kind: 'calls_function', name: 'f' });

    expect(await loadRubricGroupIntents(ds.manager, ctx.teacherId, ctx.rubricId)).toEqual([]);
  });

  it('rubricIdOfProblem trả exam_problem.rubric_id của câu; câu không tồn tại → null; problemId null/undefined → null', async () => {
    const { ctx } = await sessionWithRubric('rgi-cau');
    const problemId = await ensureDefaultProblem(ds.manager, ctx.sessionId);

    expect(await rubricIdOfProblem(ds.manager, problemId)).toBe(ctx.rubricId);
    expect(await rubricIdOfProblem(ds.manager, '00000000-0000-4000-8000-000000000000')).toBeNull();
    expect(await rubricIdOfProblem(ds.manager, null)).toBeNull();
    expect(await rubricIdOfProblem(ds.manager, undefined)).toBeNull();
  });
});
