import { PER_ERROR_JSON_SCHEMA } from '../lens-protocol';
import { parseQsOmissionReply, QS_OMISSION_JSON_SCHEMA } from './lens-protocol';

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
