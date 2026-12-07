import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { cloneRubricForQuestion, QS_TEMPLATE_REFUSAL, scaleCriteriaHundredths } from './question-rubric';

describe('scaleCriteriaHundredths — co giãn tiêu chí của rubric mẫu theo điểm câu (5.1)', () => {
  it('tỉ lệ chia hết: 200/300/500 (tổng 1000) → 600 cho ra 120/180/300', () => {
    expect(scaleCriteriaHundredths([200, 300, 500], 600)).toEqual([120, 180, 300]);
  });

  it('tổng luôn bằng điểm câu, kể cả khi không chia hết: phần dư dồn vào mục cuối', () => {
    const out = scaleCriteriaHundredths([200, 300, 500], 333);
    expect(out.reduce((s, h) => s + h, 0)).toBe(333);
    expect(out.slice(0, 2)).toEqual([66, 99]); // floor(200·333/1000), floor(300·333/1000)
    expect(out[2]).toBe(168); // 333 − 66 − 99
  });

  it('không mục nào âm, kể cả khi điểm câu rất nhỏ', () => {
    const out = scaleCriteriaHundredths([1, 1, 998], 1);
    expect(out.every((h) => h >= 0)).toBe(true);
    expect(out.reduce((s, h) => s + h, 0)).toBe(1);
  });

  it('rubric mẫu không có tiêu chí có điểm → lỗi rõ ràng, không chia cho 0', () => {
    expect(() => scaleCriteriaHundredths([], 500)).toThrow(/tiêu chí/);
    expect(() => scaleCriteriaHundredths([0, 0], 500)).toThrow(/tiêu chí/);
  });
});

/** EntityManager giả: định tuyến theo nội dung SQL, ghi lại mọi câu đã chạy kèm tham số. */
function routedManager(routes: [RegExp, unknown][]): { m: EntityManager; calls: { sql: string; params: unknown[] }[] } {
  const calls: { sql: string; params: unknown[] }[] = [];
  const query = jest.fn(async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    const hit = routes.find(([pattern]) => pattern.test(sql));
    if (!hit) throw new Error(`không có route cho SQL: ${sql.slice(0, 90)}`);
    return hit[1];
  });
  return { m: { query } as unknown as EntityManager, calls };
}

const WRITE = /^\s*(INSERT|UPDATE|DELETE)\b/i;
const INPUT = { teacherId: 't-1', templateRubricId: 'tpl-1', sessionCode: 'S1', ordinal: 2, pointsHundredths: 500 };
const TEMPLATE = /SELECT name, teacher_id, kind FROM examcollect\.rubric WHERE id/;

/**
 * Nhân bản rubric mẫu cho từng câu (K2, Review Focus 3, spec B §5.9): rubric theo câu hỏi không được lặng lẽ thành
 * rubric chung phẳng (mọi bước của mọi cách giải thành tiêu chí, `kind` mặc định `qa`, mất `approach_id`).
 */
describe('cloneRubricForQuestion — rubric mẫu theo câu hỏi', () => {
  it('rubric mẫu kind = qs → 400 nói rõ, TRƯỚC mọi câu ghi: chỉ đúng một câu đọc rubric mẫu đã chạy', async () => {
    const { m, calls } = routedManager([[TEMPLATE, [{ name: 'Tích lớn nhất', teacher_id: 't-1', kind: 'qs' }]]]);
    await expect(cloneRubricForQuestion(m, INPUT)).rejects.toEqual(new BadRequestException(QS_TEMPLATE_REFUSAL));
    expect(QS_TEMPLATE_REFUSAL).toMatch(/Rubric theo câu hỏi/);
    expect(calls.map((c) => c.sql)).toHaveLength(1);
    expect(calls.filter((c) => WRITE.test(c.sql))).toEqual([]);
  });

  it('rubric mẫu không thuộc giảng viên chủ phiên vẫn bị từ chối như cũ, trước cả kiểm loại', async () => {
    const { m, calls } = routedManager([[TEMPLATE, [{ name: 'X', teacher_id: 't-khac', kind: 'qs' }]]]);
    await expect(cloneRubricForQuestion(m, INPUT)).rejects.toEqual(new BadRequestException('Rubric mẫu không thuộc giảng viên chủ phiên.'));
    expect(calls.filter((c) => WRITE.test(c.sql))).toEqual([]);
  });

  it('rubric mẫu chung → nhân bản y hệt hôm nay: rubric mới không đặt kind, tiêu chí co giãn theo điểm câu, không approach_id', async () => {
    const { m, calls } = routedManager([
      [TEMPLATE, [{ name: 'Lập trình C', teacher_id: 't-1', kind: 'qa' }]],
      [/FROM examcollect\.rubric_criterion WHERE rubric_id/, [
        { key: 'dung', description: 'Đúng', sort_order: 0, h: 200 },
        { key: 'dep', description: 'Đẹp', sort_order: 1, h: 300 },
      ]],
      [/INSERT INTO examcollect\.rubric \(/, [{ id: 'moi-1' }]],
      [/INSERT INTO examcollect\.rubric_criterion/, []],
      [/FROM examcollect\.rubric_error\s+WHERE/, []],
      [/FROM examcollect\.price_table_version/, []],
    ]);

    expect(await cloneRubricForQuestion(m, INPUT)).toBe('moi-1');

    const rubricInsert = calls.filter((c) => /INSERT INTO examcollect\.rubric \(/.test(c.sql));
    expect(rubricInsert).toHaveLength(1);
    expect(rubricInsert[0].sql).not.toMatch(/\bkind\b/);
    expect(rubricInsert[0].params).toEqual(['t-1', 'Lập trình C — S1 — Câu 2']);
    const criteria = calls.filter((c) => /INSERT INTO examcollect\.rubric_criterion/.test(c.sql));
    expect(criteria.map((c) => c.params)).toEqual([
      ['moi-1', 'dung', 'Đúng', '2.00', 0],
      ['moi-1', 'dep', 'Đẹp', '3.00', 1],
    ]);
    for (const c of criteria) expect(c.sql).not.toMatch(/approach_id/);
  });
});
