import { DataSource } from 'typeorm';
import { assignQsStepKeys } from '../../src/grading/criterion-key';
import { readFileCall, resultWith, runTestsCall } from '../../src/grading/decision/testing/result';
import type { QsApproach, QsStep } from '../../src/grading/qs/qs.types';
import type { StoredInvestigation } from '../../src/grading/scoring/stored-investigation';
import { seedCriterion, seedResult, SeedSession } from './grading-seed';
import { setSessionTestBundleAndProblem } from '../../src/grading/problem/resolve-problem-config';

/**
 * Phiên đường điều tra: rubric hai tiêu chí (`tinh_dung` 6, `trinh_bay` 4), gói test hai ca
 * (`c1` nhóm `co_ban`, `c2` nhóm `bien`) ghim vào phiên.
 */
export async function seedInvestigatorSession(ds: DataSource, ctx: SeedSession): Promise<{ bundleId: string }> {
  await seedCriterion(ds, ctx.rubricId, 'tinh_dung', 6);
  await seedCriterion(ds, ctx.rubricId, 'trinh_bay', 4);
  return seedPinnedBundle(ds, ctx);
}

/**
 * Chỉ gói test (hai ca `c1` nhóm `co_ban`, `c2` nhóm `bien`) ghim vào phiên và câu mặc định, KHÔNG thêm tiêu chí —
 * cho phiên có rubric theo câu hỏi (tiêu chí phẳng sẽ lẫn vào các bước).
 */
export async function seedPinnedBundle(ds: DataSource, ctx: SeedSession): Promise<{ bundleId: string }> {
  const [b] = await ds.query(
    `INSERT INTO examcollect.grading_test_bundle (exam_session_id, version, origin, created_by, approved_by, approved_at)
     VALUES ($1, 1, 'teacher', $2, $2, now()) RETURNING id`,
    [ctx.sessionId, ctx.teacherId],
  );
  await ds.query(
    `INSERT INTO examcollect.grading_test_case (bundle_id, case_key, "group", input, expected_output)
     VALUES ($1, 'c1', 'co_ban', '1', '1'), ($1, 'c2', 'bien', '2', '2')`,
    [b.id],
  );
  // Ghim qua đường ghi kép (cột bí danh + câu mặc định, §3.3), như API: resolver chỉ đọc câu mặc định.
  await ds.transaction((m) => setSessionTestBundleAndProblem(m, ctx.sessionId, b.id));
  return { bundleId: b.id };
}

/** Một cách giải để dựng: bước là điểm (mô tả tự sinh `Bước n của <khoá>`) hoặc mô tả + điểm, theo thứ tự. */
export interface SeedQsApproach {
  key: string;
  /** Mặc định = `key`. */
  name?: string;
  steps: (number | { description: string; maxPoints: number })[];
}

/**
 * Biến `rubricId` thành rubric theo câu hỏi (`kind = 'qs'`): mỗi cách giải một dòng `rubric_approach` (`sort_order` =
 * vị trí trong mảng), mỗi bước một `rubric_criterion` trỏ `approach_id`, khoá bước do `assignQsStepKeys` cấp
 * (`{approachKey}_s{n}`, như `RubricService`). Cách không bước vẫn có dòng cách giải. Gọi TRƯỚC khi có kết quả chấm
 * trỏ rubric (trigger đóng băng tiêu chí). Trả cấu trúc mong đợi, cùng hình với `RubricService.loadQsApproaches`.
 */
export async function seedQsRubric(ds: DataSource, rubricId: string, approaches: SeedQsApproach[]): Promise<QsApproach[]> {
  await ds.query(`UPDATE examcollect.rubric SET kind = 'qs' WHERE id = $1`, [rubricId]);
  const out: QsApproach[] = [];
  for (const [index, approach] of approaches.entries()) {
    const name = approach.name ?? approach.key;
    const [row] = await ds.query(
      `INSERT INTO examcollect.rubric_approach (rubric_id, key, name, sort_order) VALUES ($1, $2, $3, $4) RETURNING id`,
      [rubricId, approach.key, name, index],
    );
    const keys = assignQsStepKeys(approach.key, approach.steps.length, index);
    const steps: QsStep[] = approach.steps.map((s, i) =>
      typeof s === 'number'
        ? { key: keys[i], description: `Bước ${i + 1} của ${approach.key}`, maxPoints: s }
        : { key: keys[i], description: s.description, maxPoints: s.maxPoints },
    );
    for (const [i, step] of steps.entries()) {
      await ds.query(
        `INSERT INTO examcollect.rubric_criterion (rubric_id, description, max_points, sort_order, key, approach_id)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [rubricId, step.description, step.maxPoints, i, step.key, row.id],
      );
    }
    out.push({ key: approach.key, name, steps });
  }
  return out;
}

/** Bỏ ghim gói test của phiên, cả cột bí danh lẫn câu mặc định (cùng đường ghi kép). */
export async function unpinBundle(ds: DataSource, sessionId: string): Promise<void> {
  await ds.transaction((m) => setSessionTestBundleAndProblem(m, sessionId, null));
}

/**
 * Luật + dòng áp dụng ở MỌI rubric của giảng viên đang có tiêu chí `criterionKey` (gọi SAU khi tiêu chí đã
 * có — `seedInvestigatorSession` trước). Trùng hành vi cũ: "luật áp cho rubric nào có khoá đó".
 */
export async function seedRule(
  ds: DataSource,
  teacherId: string,
  ruleKey: string,
  criterionKey: string,
  predicate: object | null = null,
): Promise<{ ruleId: string; revisionId: string }> {
  const rule = await seedRuleOnly(ds, teacherId, ruleKey, predicate);
  await ds.query(
    `INSERT INTO examcollect.rubric_error (teacher_id, rubric_name, error_rule_id, criterion_key)
     SELECT DISTINCT $1::uuid, rb.name, $2::uuid, $3::text
       FROM examcollect.rubric rb
       JOIN examcollect.rubric_criterion rc ON rc.rubric_id = rb.id AND rc.key = $3
      WHERE rb.teacher_id = $1
     ON CONFLICT (teacher_id, rubric_name, error_rule_id) DO NOTHING`,
    [teacherId, rule.ruleId, criterionKey],
  );
  return rule;
}

/** Phiên bản bảng giá mới: mỗi luật nhận giá đã cho ở MỌI dòng áp dụng đang dùng của nó (luật không có = chưa giá). */
export async function seedPrices(ds: DataSource, teacherId: string, prices: Record<string, string | null>): Promise<string> {
  const [{ next }] = await ds.query(
    `SELECT COALESCE(MAX(version), 0) + 1 AS next FROM examcollect.price_table_version WHERE teacher_id = $1`,
    [teacherId],
  );
  const [v] = await ds.query(
    `INSERT INTO examcollect.price_table_version (teacher_id, version, created_by) VALUES ($1, $2, $1) RETURNING id`,
    [teacherId, next],
  );
  for (const [ruleId, deduction] of Object.entries(prices)) {
    await ds.query(
      `INSERT INTO examcollect.rubric_error_price (price_table_version_id, rubric_error_id, teacher_id, deduction)
       SELECT $1, re.id, $3, $4 FROM examcollect.rubric_error re
        WHERE re.error_rule_id = $2 AND re.teacher_id = $3 AND re.removed_at IS NULL`,
      [v.id, ruleId, teacherId, deduction],
    );
  }
  return v.id as string;
}

/**
 * Hồ sơ: nhóm `bien` fail (hay pass), model báo các lỗi `modelErrors`, đã đọc file bài nộp.
 * `ruleTable` mặc định = `rulesSeen` (chưa có phép truy hồi §2.1 cắt bớt luật).
 */
export function storedWith(
  rulesSeen: StoredInvestigation['rulesSeen'],
  modelErrors: string[] = [],
  bienFails = true,
  ruleTable: StoredInvestigation['ruleTable'] = rulesSeen,
): StoredInvestigation {
  return {
    version: 1,
    result: resultWith({
      calls: [
        runTestsCall('t1', null, [
          { name: 'c1', group: 'co_ban', status: 'pass' },
          { name: 'c2', group: 'bien', status: bienFails ? 'fail' : 'pass' },
        ]),
        readFileCall('r1', 'bai-nop/main.cpp'),
      ],
      errors: modelErrors.map((ruleKey) => ({ ruleKey, toolCallIds: ['r1'] })),
    }),
    rulesSeen,
    ruleTable,
    modelCeiling: 1,
  };
}

/** Luật + bản sửa 1, `criterion_key = NULL` (mô hình mới), KHÔNG dòng áp dụng. */
export async function seedRuleOnly(
  ds: DataSource,
  teacherId: string,
  ruleKey: string,
  predicate: object | null = null,
  state: 'active' | 'proposed' = 'active',
): Promise<{ ruleId: string; revisionId: string }> {
  const [r] = await ds.query(
    `INSERT INTO examcollect.error_rule (teacher_id, rule_key, origin, state) VALUES ($1, $2, 'teacher', $3) RETURNING id`,
    [teacherId, ruleKey, state],
  );
  const [v] = await ds.query(
    `INSERT INTO examcollect.error_rule_revision (error_rule_id, revision, name, description, predicate, created_by)
     VALUES ($1, 1, $2, $2, $3, $4) RETURNING id`,
    [r.id, ruleKey, predicate === null ? null : JSON.stringify(predicate), teacherId],
  );
  await ds.query(`UPDATE examcollect.error_rule SET current_revision_id = $2 WHERE id = $1`, [r.id, v.id]);
  return { ruleId: r.id, revisionId: v.id };
}

/** Một dòng áp dụng: lỗi `ruleId` nằm trong rubric `rubricName` thuộc tiêu chí `criterionKey`. */
export async function seedAssignment(
  ds: DataSource,
  teacherId: string,
  rubricName: string,
  ruleId: string,
  criterionKey: string,
): Promise<string> {
  const [row] = await ds.query(
    `INSERT INTO examcollect.rubric_error (teacher_id, rubric_name, error_rule_id, criterion_key) VALUES ($1, $2, $3, $4) RETURNING id`,
    [teacherId, rubricName, ruleId, criterionKey],
  );
  return row.id as string;
}

/** Phiên bản giá mới với ĐÚNG các giá theo DÒNG ÁP DỤNG (dòng không có = chưa giá). */
export async function seedAssignmentPrices(
  ds: DataSource,
  teacherId: string,
  prices: Record<string, string | null>,
): Promise<string> {
  const [{ next }] = await ds.query(
    `SELECT COALESCE(MAX(version), 0) + 1 AS next FROM examcollect.price_table_version WHERE teacher_id = $1`,
    [teacherId],
  );
  const [v] = await ds.query(
    `INSERT INTO examcollect.price_table_version (teacher_id, version, created_by) VALUES ($1, $2, $1) RETURNING id`,
    [teacherId, next],
  );
  for (const [rubricErrorId, deduction] of Object.entries(prices)) {
    await ds.query(
      `INSERT INTO examcollect.rubric_error_price (price_table_version_id, rubric_error_id, teacher_id, deduction) VALUES ($1, $2, $3, $4)`,
      [v.id, rubricErrorId, teacherId, deduction],
    );
  }
  return v.id as string;
}

export async function assignmentId(
  ds: DataSource,
  teacherId: string,
  rubricName: string,
  ruleId: string,
): Promise<string> {
  const [row] = await ds.query(
    `SELECT id FROM examcollect.rubric_error WHERE teacher_id = $1 AND rubric_name = $2 AND error_rule_id = $3`,
    [teacherId, rubricName, ruleId],
  );
  if (!row) throw new Error(`không có dòng áp dụng của luật ${ruleId} trong rubric "${rubricName}"`);
  return row.id as string;
}

export async function rubricNameOf(ds: DataSource, rubricId: string): Promise<string> {
  const [row] = await ds.query(`SELECT name FROM examcollect.rubric WHERE id = $1`, [rubricId]);
  return row.name as string;
}

/** Kết quả đường điều tra ở `ai_grading`, có lượt chấm `graded` mang hồ sơ đã cho. */
export async function seedInvestigatorResult(
  ds: DataSource,
  ctx: SeedSession,
  stored: StoredInvestigation,
): Promise<{ resultId: string; attemptId: string }> {
  const { resultId } = await seedResult(ds, ctx, 'investigator');
  const [a] = await ds.query(
    `INSERT INTO examcollect.grading_attempt (grading_result_id, attempt_no, outcome, investigation, triggered_by, finished_at)
     VALUES ($1, 1, 'graded', $2, $3, now()) RETURNING id`,
    [resultId, JSON.stringify(stored), ctx.teacherId],
  );
  await ds.query(`UPDATE examcollect.grading_result SET current_attempt_id = $2 WHERE id = $1`, [resultId, a.id]);
  return { resultId, attemptId: a.id };
}
