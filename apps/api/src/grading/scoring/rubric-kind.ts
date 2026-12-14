import type { EntityManager } from 'typeorm';
import type { QsApproach } from '../qs/qs.types';

/**
 * Loại rubric (spec B, D4): `qs` = rubric theo câu hỏi (cách giải + bước), `qa` = rubric chung (tiêu chí phẳng, trừ
 * điểm theo lỗi). Đây là nơi DUY NHẤT quyết một kết quả có thuộc rubric theo câu hỏi hay không: theo loại của rubric
 * ĐÃ GHIM cho kết quả (`grading_result.rubric_id_version`), không theo `pipeline`, không theo rubric hiện tại của phiên.
 */
export type RubricKind = 'qa' | 'qs';

type Queryable = Pick<EntityManager, 'query'>;

/** Giá trị cột `rubric.kind` → `RubricKind`. Chỉ đúng `'qs'` mới là rubric theo câu hỏi; mọi thứ khác là rubric chung. */
export function asRubricKind(value: unknown): RubricKind {
  return value === 'qs' ? 'qs' : 'qa';
}

/** Loại rubric đã ghim cho kết quả. Kết quả không tồn tại → ném (không đoán `qa`). */
export async function rubricKindOfResult(q: Queryable, resultId: string): Promise<RubricKind> {
  const [row] = await q.query(
    `SELECT rb.kind FROM examcollect.grading_result g
       JOIN examcollect.rubric rb ON rb.id = g.rubric_id_version
      WHERE g.id = $1`,
    [resultId],
  );
  if (!row) throw new Error(`không có kết quả chấm ${resultId}`);
  return asRubricKind(row.kind);
}

/**
 * Mọi cách giải của MỘT phiên bản rubric, theo `sort_order`, mỗi cách với các bước của nó theo `sort_order` — cùng
 * cấu trúc và thứ tự như `RubricService.loadQsApproaches`, nhưng đọc bằng SQL để tầng không có Nest dùng được. Cách
 * không bước vẫn có mặt với `steps: []`. Rubric không có cách giải nào (kể cả rubric chung) → `[]`; người gọi quyết
 * loại rubric bằng `rubricKindOfResult` / `asRubricKind`, không bằng mảng rỗng.
 */
export async function loadQsApproaches(q: Queryable, rubricId: string): Promise<QsApproach[]> {
  const approaches: { id: string; key: string; name: string }[] = await q.query(
    `SELECT id, key, name FROM examcollect.rubric_approach
      WHERE rubric_id = $1 ORDER BY sort_order, created_at, key`,
    [rubricId],
  );
  if (approaches.length === 0) return [];
  const steps: { approach_id: string; key: string; description: string; max_points: string }[] = await q.query(
    `SELECT approach_id, key, description, max_points FROM examcollect.rubric_criterion
      WHERE rubric_id = $1 AND approach_id IS NOT NULL ORDER BY sort_order, created_at, key`,
    [rubricId],
  );
  return approaches.map((a) => ({
    key: a.key,
    name: a.name,
    steps: steps
      .filter((s) => s.approach_id === a.id)
      .map((s) => ({ key: s.key, description: s.description, maxPoints: Number(s.max_points) })),
  }));
}

const SQL_ALIAS = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Điều kiện SQL "kết quả có bí danh `resultAlias` thuộc rubric theo câu hỏi", để chèn vào câu `WHERE` (thêm `NOT` để
 * loại). Bí danh do code đặt, không bao giờ từ người dùng; vẫn kiểm là định danh SQL để không thành chỗ chèn câu lệnh.
 */
export const isQsRubricSql = (resultAlias: string): string => {
  if (!SQL_ALIAS.test(resultAlias)) throw new Error(`bí danh SQL không hợp lệ: "${resultAlias}"`);
  return `EXISTS (SELECT 1 FROM examcollect.rubric qr WHERE qr.id = ${resultAlias}.rubric_id_version AND qr.kind = 'qs')`;
};
