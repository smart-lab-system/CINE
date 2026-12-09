import { ChatTextRequest } from '../../../ai-provider/openai-chat';
import { qsStep } from '../../../decision/testing/qs-result';
import type { QsInvestigation } from '../../../qs/investigation-types';
import { ModelTier } from '../../model-pool';
import { QS_CTX } from '../../testing/context';
import { execResult, fakeSandbox } from '../../testing/fake-sandbox';
import { QS_LENS_INCONCLUSIVE } from '../lens-protocol';
import { QsOmissionLens } from './omission-lens';

const USAGE = { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheCreationTokens: 0 };

/**
 * Hồ sơ sau sàn bằng chứng (QS_CTX: tron = tron_s1, tron_s2; chen = chen_s1, chen_s2). Bước được tính CHƯA ĐẠT:
 * tron_s2 (agent nói đạt nhưng dẫn mã bịa, sàn hạ về chưa đạt) và chen_s2 (agent không nêu).
 */
const QS: QsInvestigation = {
  version: 1,
  approaches: [
    {
      approachKey: 'tron',
      steps: [
        qsStep('tron_s1', 'met'),
        qsStep('tron_s2', 'not_met', { claimedVerdict: 'met', toolCallIds: [], evidenceKind: 'none', rejected: 'fabricated_tool_call' }),
      ],
    },
    { approachKey: 'chen', steps: [qsStep('chen_s1', 'partially_met')] },
  ],
  selectionReason: null,
  rejectedApproaches: [],
  rejectedSteps: [{ approachKey: 'tron', stepKey: 'tron_s2', reason: 'fabricated_tool_call' }],
  challenge: null,
};
/** Mọi bước của cách giải đã chọn được tính đạt (một bước đạt một phần): không còn bước nào chưa đạt. */
const ALL_COUNTED: QsInvestigation = {
  ...QS,
  approaches: [{ approachKey: 'tron', steps: [qsStep('tron_s1', 'met'), qsStep('tron_s2', 'partially_met')] }],
  rejectedSteps: [],
};

const CALL = JSON.stringify({ action: 'call', calls: [{ tool: 'read_file', path: 'bai-nop/main.cpp' }], conclusion: null });
const checklist = (steps: { stepKey: string; verdict: string }[], note: string) =>
  JSON.stringify({ action: 'final', calls: [], conclusion: { steps, note } });

function scripted(script: string[], onCall?: (req: ChatTextRequest) => void): ModelTier {
  let i = 0;
  return {
    label: 'A', model: 'A-m', ceiling: 0.5,
    async call(req) { onCall?.(req); const c = script[Math.min(i, script.length - 1)]; i++; return { content: c, usage: USAGE }; },
  };
}
const passAll = () => fakeSandbox((req) => execResult(req.cases.map((c) => ({ name: c.name, group: c.group, status: 'pass' }))));

describe('QsOmissionLens — bảng kiểm từng bước đang được tính chưa đạt', () => {
  it('bảng kiểm theo stepKey chỉ gồm bước được tính chưa đạt (cả bước bị từ chối ở sàn lẫn bước agent không nêu); bước đã tính đạt chỉ là ngữ cảnh', async () => {
    const seen: ChatTextRequest[] = [];
    const lens = new QsOmissionLens({ models: [scripted([checklist([], 'ok')], (req) => seen.push(req))], sandbox: passAll() });
    expect(lens.name).toBe('bo_sot');
    await lens.review(QS_CTX, QS, []);
    const user = seen[0].messages[0].content;
    const openLine = user.split('\n').find((l) => l.includes('CHƯA ĐẠT'))!;
    expect(openLine).toContain('tron_s2 (Trộn hai nửa đã sắp; cách giải "Sắp xếp trộn")');
    expect(openLine).toContain('chen_s2 (Chèn phần tử vào đúng vị trí; cách giải "Sắp xếp chèn")');
    expect(openLine).not.toMatch(/tron_s1|chen_s1/);
    const countedLine = user.split('\n').find((l) => l.includes('tính ĐẠT'))!;
    expect(countedLine).toMatch(/tron_s1[^;]*đạt/);
    expect(countedLine).toMatch(/chen_s1[^;]*đạt một phần/);
    expect(seen[0].system).toContain('"steps"');
    expect(seen[0].system).toContain('500 ký tự');
  });

  it('"achieved" kèm ít nhất một lời gọi ok của chính nó → suspected true, ghi chú nêu bước bằng mô tả (không bằng khoá nội bộ)', async () => {
    const lens = new QsOmissionLens({ models: [scripted([CALL, checklist([{ stepKey: 'tron_s2', verdict: 'achieved' }], 'hàm merge trộn đúng hai nửa')])], sandbox: passAll() });
    const r = await lens.review(QS_CTX, QS, []);
    expect(r).toMatchObject({ lens: 'bo_sot', suspected: true, concluded: true });
    expect(r.note).toContain('Có thể bỏ sót');
    expect(r.note).toContain('Trộn hai nửa đã sắp');
    expect(r.note).toContain('Sắp xếp trộn');
    expect(r.note).toContain('hàm merge trộn đúng hai nửa');
    expect(r.note).not.toContain('tron_s2');
  });

  it('"achieved" cho bước đã tính đạt hay bước không có trong bảng → bỏ qua, không nghi', async () => {
    const lens = new QsOmissionLens({
      models: [scripted([CALL, checklist([{ stepKey: 'tron_s1', verdict: 'achieved' }, { stepKey: 'khong_co', verdict: 'achieved' }, { stepKey: 'tron_s2', verdict: 'not_achieved' }, { stepKey: 'chen_s2', verdict: 'not_achieved' }], 'x')])],
      sandbox: passAll(),
    });
    const r = await lens.review(QS_CTX, QS, []);
    expect(r).toEqual({ lens: 'bo_sot', suspected: false, concluded: true, note: 'x' });
  });

  it('"not_achieved" hay "unsure" → không nghi', async () => {
    for (const verdict of ['not_achieved', 'unsure']) {
      const lens = new QsOmissionLens({ models: [scripted([CALL, checklist([{ stepKey: 'tron_s2', verdict }, { stepKey: 'chen_s2', verdict }], 'x')])], sandbox: passAll() });
      expect((await lens.review(QS_CTX, QS, [])).suspected).toBe(false);
    }
  });

  it('không có bước nào chưa đạt → KHÔNG gọi model, suspected false, concluded true', async () => {
    let calls = 0;
    const lens = new QsOmissionLens({ models: [scripted([checklist([], 'x')], () => calls++)], sandbox: passAll() });
    const r = await lens.review(QS_CTX, ALL_COUNTED, []);
    expect(calls).toBe(0);
    expect(r.suspected).toBe(false);
    expect(r.concluded).toBe(true);
  });

  it('"achieved" mà KHÔNG tự kiểm (không lời gọi ok nào) → hạ về false, ghi "(chưa tự kiểm được)"', async () => {
    const lens = new QsOmissionLens({ models: [scripted([checklist([{ stepKey: 'tron_s2', verdict: 'achieved' }], 'có thể đạt')])], sandbox: passAll() });
    const r = await lens.review(QS_CTX, QS, []);
    expect(r.suspected).toBe(false);
    expect(r.concluded).toBe(true);
    expect(r.note).toContain('chưa tự kiểm được');
  });

  it('model không xét hết bảng kiểm → ghi chú nêu bước CHƯA XÉT bằng mô tả, không lặng lẽ coi là chưa đạt', async () => {
    const lens = new QsOmissionLens({ models: [scripted([CALL, checklist([{ stepKey: 'tron_s2', verdict: 'not_achieved' }], 'đã đọc bài')])], sandbox: passAll() });
    const r = await lens.review(QS_CTX, QS, []);
    expect(r.suspected).toBe(false);
    expect(r.note).toContain('chưa xét: bước "Chèn phần tử vào đúng vị trí"');
  });

  it('không kết luận được → concluded false, ghi chú là câu an toàn cho giảng viên: không mã lỗi, không tên bậc model (chi tiết chỉ ở logger.warn của vòng lăng kính)', async () => {
    const lens = new QsOmissionLens({ models: [scripted(['không phải JSON'])], sandbox: passAll() });
    const r = await lens.review(QS_CTX, QS, []);
    expect(r).toEqual({ lens: 'bo_sot', suspected: false, concluded: false, note: QS_LENS_INCONCLUSIVE });
    expect(r.note).toContain('không kết luận được');
    expect(r.note).not.toMatch(/bad_output|A-m|bậc|hết giờ \(|\d+s\b/);
  });

  it('hạn chót của người gọi đi vào vòng lăng kính: hạn đã qua → không hỏi model lần nào, ghi chú an toàn', async () => {
    let called = 0;
    const lens = new QsOmissionLens({ models: [scripted([CALL], () => called++)], sandbox: passAll(), now: () => 5_000 });
    const r = await lens.review(QS_CTX, QS, [], undefined, 5_000);
    expect(called).toBe(0);
    expect(r).toEqual({ lens: 'bo_sot', suspected: false, concluded: false, note: QS_LENS_INCONCLUSIVE });
  });

  it('kết luận hợp lệ nhưng note dài 800 ký tự → giữ kết luận, note ≤ 500', async () => {
    const lens = new QsOmissionLens({ models: [scripted([CALL, checklist([{ stepKey: 'tron_s2', verdict: 'achieved' }], `đạt. ${'chi tiết '.repeat(90)}`)])], sandbox: passAll() });
    const r = await lens.review(QS_CTX, QS, []);
    expect(r.suspected).toBe(true);
    expect(r.note.length).toBeLessThanOrEqual(500);
  });

  it('ngữ cảnh không có rubric theo câu hỏi → không gọi model, concluded false', async () => {
    let calls = 0;
    const noQs = { ...QS_CTX, qs: undefined };
    const lens = new QsOmissionLens({ models: [scripted([checklist([], 'x')], () => calls++)], sandbox: passAll() });
    const r = await lens.review(noQs, QS, []);
    expect(calls).toBe(0);
    expect(r).toMatchObject({ suspected: false, concluded: false });
  });
});
