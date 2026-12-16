import { computeRubricCoverage, type CoverageCase } from './rubric-coverage';
import type { RubricGroupIntent } from './rubric-group-intents';

const intent = (group: string, ruleKeys: string[]): RubricGroupIntent => ({
  group,
  ruleKeys,
  rules: ruleKeys.map((ruleKey) => ({ ruleKey, name: ruleKey, description: '' })),
});

const c = (group: string, extra: Partial<CoverageCase> = {}): CoverageCase => ({
  group,
  autoDropped: false,
  ...extra,
});

describe('computeRubricCoverage', () => {
  it('nhóm không có ca nào → caseCount 0 và mọi đếm khác 0', () => {
    const out = computeRubricCoverage([intent('bien_am', ['sai_bien_am'])], []);
    expect(out).toEqual([
      { group: 'bien_am', ruleKeys: ['sai_bien_am'], caseCount: 0, agreedCount: 0, pendingCount: 0, notCheckedCount: 0 },
    ]);
  });

  it('ca hệ thống đã tự bỏ không tính', () => {
    const out = computeRubricCoverage(
      [intent('bien_am', ['k'])],
      [c('bien_am'), c('bien_am', { autoDropped: true, crossCheck: 'pending' })],
    );
    expect(out[0].caseCount).toBe(1);
    expect(out[0].pendingCount).toBe(0);
  });

  it("'bien_am' không khớp 'Bien am' (so chuỗi chính xác)", () => {
    const out = computeRubricCoverage([intent('Bien am', ['k'])], [c('bien_am')]);
    expect(out[0].caseCount).toBe(0);
  });

  it('agreedCount gồm agreed và resolved, pendingCount gồm pending, notCheckedCount gồm not_checked, trạng thái vắng không vào cột nào', () => {
    const out = computeRubricCoverage(
      [intent('tran', ['k'])],
      [
        c('tran', { crossCheck: 'agreed' }),
        c('tran', { crossCheck: 'resolved' }),
        c('tran', { crossCheck: 'pending' }),
        c('tran', { crossCheck: 'not_checked' }),
        c('tran', { crossCheck: 'not_checked' }),
        c('tran', { crossCheck: null }),
        c('tran'),
      ],
    );
    expect(out[0]).toEqual({
      group: 'tran',
      ruleKeys: ['k'],
      caseCount: 7,
      agreedCount: 2,
      pendingCount: 1,
      notCheckedCount: 2,
    });
  });

  it('giữ thứ tự và ruleKeys của ý định', () => {
    const out = computeRubricCoverage(
      [intent('b', ['k2', 'k3']), intent('a', ['k1'])],
      [c('a'), c('b')],
    );
    expect(out.map((e) => e.group)).toEqual(['b', 'a']);
    expect(out[0].ruleKeys).toEqual(['k2', 'k3']);
  });

  it('không có ý định nào → mảng rỗng, dù có ca', () => {
    expect(computeRubricCoverage([], [c('co_ban')])).toEqual([]);
  });
});
