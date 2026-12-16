import { groupRuleRows, type GroupRuleRow } from './rubric-group-intents';

const row = (group: string, ruleKey: string, name = ruleKey, description = ''): GroupRuleRow => ({
  group,
  ruleKey,
  name,
  description,
});

describe('groupRuleRows', () => {
  it('gom các luật cùng nhóm vào một mục, nhóm theo thứ tự chuỗi rồi rule_key', () => {
    const out = groupRuleRows([
      row('tran', 'z_tran'),
      row('bien_am', 'b_luat'),
      row('bien_am', 'a_luat'),
    ]);
    expect(out.map((g) => g.group)).toEqual(['bien_am', 'tran']);
    expect(out[0].ruleKeys).toEqual(['a_luat', 'b_luat']);
    expect(out[0].rules.map((r) => r.ruleKey)).toEqual(['a_luat', 'b_luat']);
    expect(out[1].ruleKeys).toEqual(['z_tran']);
  });

  it("giữ nguyên từng chữ tên nhóm ('Biên âm' vẫn là 'Biên âm')", () => {
    const out = groupRuleRows([row('Biên âm', 'sai_bien_am', 'Sai ca biên âm', 'Mô tả')]);
    expect(out).toEqual([
      {
        group: 'Biên âm',
        ruleKeys: ['sai_bien_am'],
        rules: [{ ruleKey: 'sai_bien_am', name: 'Sai ca biên âm', description: 'Mô tả' }],
      },
    ]);
  });

  it('đầu vào rỗng cho kết quả rỗng', () => {
    expect(groupRuleRows([])).toEqual([]);
  });

  it('mô tả rỗng được giữ là chuỗi rỗng, không đổi thành null', () => {
    const [g] = groupRuleRows([row('co_ban', 'sai_co_ban', 'Sai ca cơ bản', '')]);
    expect(g.rules[0].description).toBe('');
  });

  it('hai nhóm chỉ khác hoa thường vẫn là hai mục riêng (so chuỗi chính xác, không locale)', () => {
    const out = groupRuleRows([row('Bien', 'k1'), row('bien', 'k2')]);
    expect(out.map((g) => g.group)).toEqual(['Bien', 'bien']);
  });

  it('không làm thay đổi mảng đầu vào', () => {
    const input = [row('b', 'k2'), row('a', 'k1')];
    const snapshot = JSON.stringify(input);
    groupRuleRows(input);
    expect(JSON.stringify(input)).toBe(snapshot);
  });
});
