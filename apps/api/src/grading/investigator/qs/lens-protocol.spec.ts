import { parsePerErrorReply, PER_ERROR_JSON_SCHEMA } from '../lens-protocol';
import { parseQsOmissionReply, QS_LENS_INCONCLUSIVE, QS_OMISSION_JSON_SCHEMA, QS_STEP_CHALLENGE_JSON_SCHEMA } from './lens-protocol';

const final = (conclusion: unknown) => JSON.stringify({ action: 'final', calls: [], conclusion });

describe('parseQsOmissionReply — bảng kiểm của lăng kính Bỏ sót theo bước', () => {
  it('lượt gọi công cụ đọc như mọi lăng kính: conclusion null hay vắng mặt đều được, trường công cụ vắng là null', () => {
    const withNull = parseQsOmissionReply(JSON.stringify({ action: 'call', calls: [{ tool: 'read_file', path: 'bai-nop/main.cpp' }], conclusion: null }));
    const absent = parseQsOmissionReply(JSON.stringify({ action: 'call', calls: [{ tool: 'run_tests', group: null }] }));
    expect(withNull).toEqual({
      action: 'call',
      calls: [{ tool: 'read_file', input: null, group: null, path: 'bai-nop/main.cpp', fromLine: null, toLine: null }],
      conclusion: null,
    });
    expect(absent?.action).toBe('call');
  });

  it('lượt kết luận: bảng kiểm theo stepKey; verdict viết hoa hay thừa khoảng trắng vẫn đọc', () => {
    const r = parseQsOmissionReply(final({
      steps: [
        { stepKey: 'tron_s2', verdict: ' Achieved ' },
        { stepKey: 'chen_s2', verdict: 'not_achieved' },
        { stepKey: 'chen_s1', verdict: 'UNSURE' },
      ],
      note: 'đã chạy run_tests',
    }));
    expect(r).toEqual({
      action: 'final',
      calls: [],
      conclusion: {
        steps: [
          { stepKey: 'tron_s2', verdict: 'achieved' },
          { stepKey: 'chen_s2', verdict: 'not_achieved' },
          { stepKey: 'chen_s1', verdict: 'unsure' },
        ],
        note: 'đã chạy run_tests',
      },
    });
  });

  it('thiếu "steps" → bảng rỗng (lăng kính ghi bước chưa xét), không bỏ cả lượt', () => {
    expect(parseQsOmissionReply(final({ note: 'x' }))).toEqual({ action: 'final', calls: [], conclusion: { steps: [], note: 'x' } });
  });

  it('verdict lạ, thiếu note hay không phải JSON → không dùng được (null)', () => {
    expect(parseQsOmissionReply(final({ steps: [{ stepKey: 'tron_s2', verdict: 'violated' }], note: 'x' }))).toBeNull();
    expect(parseQsOmissionReply(final({ steps: [] }))).toBeNull();
    expect(parseQsOmissionReply('không phải JSON')).toBeNull();
    expect(parseQsOmissionReply(JSON.stringify({ action: 'call', calls: [] }))).toBeNull();
  });

  it('note dài 800 ký tự → cắt về ≤ 500, giữ kết luận', () => {
    const r = parseQsOmissionReply(final({ steps: [{ stepKey: 'tron_s2', verdict: 'achieved' }], note: 'x'.repeat(800) }));
    expect(r?.action).toBe('final');
    if (r?.action !== 'final') return;
    expect(r.conclusion.note.length).toBeLessThanOrEqual(500);
    expect(r.conclusion.steps).toHaveLength(1);
  });
});

describe('QS_OMISSION_JSON_SCHEMA', () => {
  it('khuôn action/calls y hệt lăng kính per-error; conclusion là bảng kiểm stepKey + verdict, kèm note', () => {
    const props = QS_OMISSION_JSON_SCHEMA.properties as Record<string, unknown>;
    const base = PER_ERROR_JSON_SCHEMA.properties as Record<string, unknown>;
    expect(props.action).toEqual(base.action);
    expect(props.calls).toEqual(base.calls);
    expect(QS_OMISSION_JSON_SCHEMA.required).toEqual(['action', 'calls', 'conclusion']);
    const conclusion = (props.conclusion as { anyOf: Record<string, unknown>[] }).anyOf[1];
    expect(conclusion.required).toEqual(['steps', 'note']);
    const item = ((conclusion.properties as Record<string, { items: Record<string, unknown> }>).steps).items;
    expect(item.required).toEqual(['stepKey', 'verdict']);
    expect((item.properties as Record<string, { enum?: string[] }>).verdict.enum).toEqual(['achieved', 'not_achieved', 'unsure']);
  });
});

describe('QS_STEP_CHALLENGE_JSON_SCHEMA — khuôn của lăng kính Tính đúng theo bước (fix round 1, mục 2)', () => {
  type Obj = Record<string, unknown>;
  const conclusionObject = (schema: Obj): Obj =>
    ((schema.properties as Obj).conclusion as { anyOf: Obj[] }).anyOf.find((b) => b.type === 'object')!;

  it('y hệt khuôn per-error, chỉ thêm "reason" (chuỗi hay null) vào kết luận — có trong required vì request gửi strict', () => {
    const props = QS_STEP_CHALLENGE_JSON_SCHEMA.properties as Obj;
    const base = PER_ERROR_JSON_SCHEMA.properties as Obj;
    expect(props.action).toEqual(base.action);
    expect(props.calls).toEqual(base.calls);
    expect(QS_STEP_CHALLENGE_JSON_SCHEMA.required).toEqual(PER_ERROR_JSON_SCHEMA.required);
    expect(QS_STEP_CHALLENGE_JSON_SCHEMA.additionalProperties).toBe(false);
    expect(((props.conclusion as { anyOf: Obj[] }).anyOf)[0]).toEqual({ type: 'null' });
    const qs = conclusionObject(QS_STEP_CHALLENGE_JSON_SCHEMA);
    const per = conclusionObject(PER_ERROR_JSON_SCHEMA);
    expect(qs.additionalProperties).toBe(false);
    expect(qs.required).toEqual(['status', 'toolCallIds', 'reason']);
    expect(per.required).toEqual(['status', 'toolCallIds']);
    expect(qs.properties).toEqual({ ...(per.properties as Obj), reason: { anyOf: [{ type: 'string' }, { type: 'null' }] } });
  });

  it('strict (fix round 2, mục 1): mọi đối tượng của khuôn QS khai đủ required và cấm trường lạ — cùng luật protocol.spec.ts', () => {
    const walk = (node: unknown): void => {
      if (!node || typeof node !== 'object') return;
      const n = node as Record<string, unknown>;
      if (n.type === 'object') {
        expect(n.additionalProperties).toBe(false);
        expect(new Set(n.required as string[])).toEqual(new Set(Object.keys(n.properties as object)));
      }
      Object.values(n).forEach(walk);
    };
    let objects = 0;
    const count = (node: unknown): void => {
      if (!node || typeof node !== 'object') return;
      if ((node as Obj).type === 'object') objects++;
      Object.values(node as Obj).forEach(count);
    };
    for (const schema of [QS_STEP_CHALLENGE_JSON_SCHEMA, QS_OMISSION_JSON_SCHEMA]) walk(schema);
    count(QS_STEP_CHALLENGE_JSON_SCHEMA);
    // gốc, một lời gọi, kết luận: cây đi tới tận nhánh object của conclusion.
    expect(objects).toBe(3);
  });

  it('PER_ERROR_JSON_SCHEMA không đổi: kết luận vẫn chỉ có status và toolCallIds', () => {
    expect(Object.keys(conclusionObject(PER_ERROR_JSON_SCHEMA).properties as Obj)).toEqual(['status', 'toolCallIds']);
  });

  it('một bước bị bác kèm lý do: mọi khoá của kết luận có trong khuôn QS (khuôn per-error sẽ gạt "reason") và đọc ra giữ lý do; reason null đọc là vắng', () => {
    const conclusion = { status: 'refuted', toolCallIds: ['tinh_dung-tc-1'], reason: 'bài không trộn hai nửa đã sắp' };
    const allowed = Object.keys(conclusionObject(QS_STEP_CHALLENGE_JSON_SCHEMA).properties as Obj);
    expect(Object.keys(conclusion).every((k) => allowed.includes(k))).toBe(true);
    expect(Object.keys(conclusionObject(PER_ERROR_JSON_SCHEMA).properties as Obj)).not.toContain('reason');
    expect(parsePerErrorReply(final(conclusion))).toEqual({ action: 'final', calls: [], conclusion });
    expect(parsePerErrorReply(final({ ...conclusion, reason: null }))).toEqual({
      action: 'final', calls: [], conclusion: { status: 'refuted', toolCallIds: ['tinh_dung-tc-1'], reason: undefined },
    });
  });
});

describe('QS_LENS_INCONCLUSIVE — câu giảng viên đọc khi lăng kính không kết luận được', () => {
  it('tiếng Việt, không mã nội bộ, không QA/QS, không tên bậc', () => {
    expect(QS_LENS_INCONCLUSIVE).toBe('lăng kính không kết luận được trong giới hạn lượt và thời gian');
    expect(QS_LENS_INCONCLUSIVE).not.toMatch(/[A-Z_]{2,}|_|bad_output|tier|bậc/);
  });
});
