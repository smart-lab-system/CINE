import type { EntityManager } from 'typeorm';

/**
 * Ý định theo nhóm test của MỘT rubric: các luật máy (`test_group_failed`) đang dùng trong rubric, gom theo tên nhóm
 * đúng như giảng viên viết. Đường sinh gói test đọc nó để biết mỗi nhóm cần ca gì, và chi tiết gói đọc nó để báo
 * độ phủ (spec §5.1, §5.2).
 *
 * Không có phụ thuộc vào `exam-authoring`: `GradingModule` không được import nó. Nhóm so bằng chuỗi chính xác, vì
 * đường chấm cũng so `c.group === p.group` (`decision/predicates.ts`).
 */
export interface RubricGroupIntent {
  /** Chuỗi nhóm của luật, từng chữ (có thể có hoa, dấu, khoảng trắng). */
  group: string;
  /** `rule_key` của các luật trong nhóm, theo thứ tự chuỗi. */
  ruleKeys: string[];
  rules: { ruleKey: string; name: string; description: string }[];
}

export interface GroupRuleRow {
  group: string;
  ruleKey: string;
  name: string;
  description: string;
}

/** So chuỗi theo điểm mã, không theo locale: kết quả không đổi giữa các máy. */
function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Gom các dòng (luật, nhóm) thành ý định theo nhóm, nhóm theo thứ tự chuỗi, luật theo `ruleKey`. Không đổi đầu vào. */
export function groupRuleRows(rows: GroupRuleRow[]): RubricGroupIntent[] {
  const byGroup = new Map<string, GroupRuleRow[]>();
  for (const r of rows) {
    const list = byGroup.get(r.group);
    if (list) list.push(r);
    else byGroup.set(r.group, [r]);
  }
  return [...byGroup.keys()]
    .sort(cmp)
    .map((group) => {
      const rules = byGroup
        .get(group)!
        .slice()
        .sort((a, b) => cmp(a.ruleKey, b.ruleKey))
        .map((r) => ({ ruleKey: r.ruleKey, name: r.name, description: r.description }));
      return { group, ruleKeys: rules.map((r) => r.ruleKey), rules };
    });
}

/**
 * Các luật máy (`test_group_failed`) ĐANG DÙNG trong rubric `rubricId` của giảng viên `teacherId`, gom theo nhóm.
 * Cùng cách nối với `loadRuleSnapshots` (`scoring/score-inputs.ts`): dòng áp dụng chưa gỡ, luật `active`, bản sửa HIỆN HÀNH.
 * `rubricId === null` → `[]` và không truy vấn. Rubric của giảng viên khác → `[]`. Không đọc cột bí danh của phiên.
 * Rubric theo câu hỏi (`kind = 'qs'`) → `[]`: chấm qs không bao giờ đánh giá luật (`score.service` rẽ sang `computeQsScore`),
 * nên một luật gắn vào bước qs không làm nhóm nào "đo được" hay "không đo được".
 */
export async function loadRubricGroupIntents(
  m: EntityManager,
  teacherId: string,
  rubricId: string | null,
): Promise<RubricGroupIntent[]> {
  if (rubricId === null) return [];
  const rows: { grp: string; rule_key: string; name: string; description: string }[] = await m.query(
    `SELECT DISTINCT v.predicate->>'group' AS grp, r.rule_key, v.name, coalesce(v.description, '') AS description
       FROM examcollect.rubric rb
       JOIN examcollect.rubric_error re
         ON re.teacher_id = $1 AND re.rubric_name = rb.name AND re.removed_at IS NULL
       JOIN examcollect.error_rule r ON r.id = re.error_rule_id AND r.state = 'active'
       JOIN examcollect.error_rule_revision v ON v.id = r.current_revision_id
      WHERE rb.id = $2 AND rb.teacher_id = $1
        AND rb.kind <> 'qs'
        AND v.predicate->>'kind' = 'test_group_failed'
        AND v.predicate->>'group' IS NOT NULL`,
    [teacherId, rubricId],
  );
  return groupRuleRows(
    rows.map((r) => ({ group: r.grp, ruleKey: r.rule_key, name: r.name, description: r.description })),
  );
}

/**
 * Rubric của MỘT câu: `exam_problem.rubric_id` (nguồn sự thật theo câu; cột bí danh của phiên chỉ là câu 1 sao chép).
 * Câu không tồn tại, hay gói cũ không có `problem_id`, → null.
 */
export async function rubricIdOfProblem(
  m: EntityManager,
  problemId: string | null | undefined,
): Promise<string | null> {
  if (!problemId) return null;
  const [row] = await m.query(`SELECT rubric_id FROM examcollect.exam_problem WHERE id = $1`, [problemId]);
  return (row?.rubric_id as string | null | undefined) ?? null;
}
