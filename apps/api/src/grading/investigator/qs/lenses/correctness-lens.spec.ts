import { ExecRequest } from '../../../../sandbox/sandbox.client';
import { ChatTextRequest } from '../../../ai-provider/openai-chat';
import { ModelTier } from '../../model-pool';
import { QS_CTX } from '../../testing/context';
import { execResult, fakeSandbox } from '../../testing/fake-sandbox';
import { ToolCall } from '../../types';
import type { QsStepChallengeInput } from '../challenge-phase';
import { QS_LENS_INCONCLUSIVE, QS_STEP_CHALLENGE_JSON_SCHEMA } from '../lens-protocol';
import { QsCorrectnessLens } from './correctness-lens';

// Khuôn của lenses/correctness-lens.spec.ts, khoá theo bước thay vì theo luật.
const USAGE = { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheCreationTokens: 0 };
const AGENT_RUN_TESTS: ToolCall = {
  id: 'tc-1', tool: 'run_tests', args: { group: null }, status: 'ok', output: 'co_ban: 2/2 đạt', structuredRef: null,
  startedAt: '2026-12-01T00:00:00.000Z', wallMs: 1, injectionSuspected: false,
};
const AGENT_READ: ToolCall = { ...AGENT_RUN_TESTS, id: 'tc-2', tool: 'read_file', args: { path: 'bai-nop/main.cpp', fromLine: null, toLine: null }, output: 'int f();' };

const call = (tool: string, extra: Record<string, unknown> = {}) => ({ tool, input: null, group: null, path: null, fromLine: null, toLine: null, ...extra });
const turn = (...calls: object[]) => JSON.stringify({ action: 'call', calls, conclusion: null });
const conclude = (status: 'confirmed' | 'refuted', toolCallIds: string[], reason?: string) =>
  JSON.stringify({ action: 'final', calls: [], conclusion: { status, toolCallIds, ...(reason ? { reason } : {}) } });

function scripted(script: string[], onCall?: (req: ChatTextRequest) => void): ModelTier {
  let i = 0;
  return {
    label: 'A', model: 'A-m', ceiling: 0.5,
    async call(req) { onCall?.(req); const c = script[Math.min(i, script.length - 1)]; i++; return { content: c, usage: USAGE }; },
  };
}
const answer = (status: 'pass' | 'fail') => (req: ExecRequest) =>
  execResult(req.cases.map((c) => ({ name: c.name, group: c.group, status: c.expected ? status : 'ran', stdout: c.expected ? null : '6\n' })));
const passAll = () => fakeSandbox(answer('pass'));
const failAll = () => fakeSandbox(answer('fail'));

const TRON = QS_CTX.qs.approaches[0];
function input(over: Partial<QsStepChallengeInput> = {}): QsStepChallengeInput {
  return {
    approach: { key: TRON.key, name: TRON.name },
    step: TRON.steps[1],
    claimed: 'met',
    evidenceKind: 'executed',
    ctx: QS_CTX,
    evidence: [AGENT_RUN_TESTS],
    ...over,
  };
}
const STATIC = { evidenceKind: 'static' as const, evidence: [AGENT_READ] };

describe('QsCorrectnessLens — xác minh lại MỘT bước đã khẳng định', () => {
  it('bước executed: tự chạy run_tests rồi xác nhận → confirmed; toolCallIds chỉ gồm mã CỦA LƯỢT REVIEW (không tc-1 của agent chấm)', async () => {
    const lens = new QsCorrectnessLens({ models: [scripted([turn(call('run_tests')), conclude('confirmed', ['tc-1', 'tinh_dung-tc-1'])])], sandbox: passAll() });
    expect(lens.name).toBe('tinh_dung');
    const r = await lens.review(input());
    expect(r.status).toBe('confirmed');
    expect(r.toolCallIds).toEqual(['tinh_dung-tc-1']);
  });

  it('tiêu chí 7 — bác được một bước: tự chạy và thấy bài không làm bước đó → refuted, giữ lý do', async () => {
    const lens = new QsCorrectnessLens({
      models: [scripted([turn(call('run_tests')), conclude('refuted', ['tinh_dung-tc-1'], 'cả hai ca đều sai: bài không trộn hai nửa')])],
      sandbox: failAll(),
    });
    const r = await lens.review(input());
    expect(r).toEqual({ status: 'refuted', toolCallIds: ['tinh_dung-tc-1'], reason: 'cả hai ca đều sai: bài không trộn hai nửa' });
  });

  it('"refuted" hay "confirmed" suông (không lời gọi nào của chính nó) → ném, ở cả bước executed lẫn static; lý do không chứa tên trạng thái', async () => {
    for (const status of ['confirmed', 'refuted'] as const) {
      for (const over of [{}, STATIC]) {
        const lens = new QsCorrectnessLens({ models: [scripted([conclude(status, ['tc-1'])])], sandbox: passAll() });
        const err = await lens.review(input(over)).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(Error);
        expect((err as Error).message).toMatch(/không được tin/);
        expect((err as Error).message).not.toMatch(/confirmed|refuted|static|executed/);
      }
    }
  });

  it('bước executed mà lăng kính chỉ read_file (dù thành công) → ném: chạy mã mới chứng minh được hành vi', async () => {
    for (const status of ['confirmed', 'refuted'] as const) {
      const model = scripted([turn(call('read_file', { path: 'bai-nop/main.cpp' })), conclude(status, ['tinh_dung-tc-1'])]);
      const lens = new QsCorrectnessLens({ models: [model], sandbox: passAll() });
      await expect(lens.review(input())).rejects.toThrow(/không tự chạy thử/);
    }
  });

  it('bước static (cấu trúc) mà lăng kính tự read_file → được tin, cả confirmed lẫn refuted', async () => {
    for (const status of ['confirmed', 'refuted'] as const) {
      const model = scripted([turn(call('read_file', { path: 'bai-nop/main.cpp' })), conclude(status, ['tinh_dung-tc-1'])]);
      const lens = new QsCorrectnessLens({ models: [model], sandbox: passAll() });
      const r = await lens.review(input(STATIC));
      expect(r).toEqual({ status, toolCallIds: ['tinh_dung-tc-1'] });
    }
  });

  it('bước static mà lăng kính tự chạy run_tests → cũng được tin (chạy mã thì đã đọc được bài)', async () => {
    const lens = new QsCorrectnessLens({ models: [scripted([turn(call('run_tests')), conclude('confirmed', ['tinh_dung-tc-1'])])], sandbox: passAll() });
    expect((await lens.review(input(STATIC))).status).toBe('confirmed');
  });

  it('bước static mà lăng kính chỉ list_files → ném: liệt kê thư mục không phải đọc mã', async () => {
    const lens = new QsCorrectnessLens({ models: [scripted([turn(call('list_files')), conclude('confirmed', ['tinh_dung-tc-1'])])], sandbox: passAll() });
    await expect(lens.review(input(STATIC))).rejects.toThrow(/không được tin/);
  });

  it('lời gọi của lăng kính bị lỗi (status error) không tính là bằng chứng → ném', async () => {
    const lens = new QsCorrectnessLens({
      models: [scripted([turn(call('run_tests', { group: 'khong_co' })), conclude('refuted', ['tinh_dung-tc-1'])])],
      sandbox: passAll(),
    });
    await expect(lens.review(input())).rejects.toThrow(/không được tin/);
  });

  it('mọi bậc model hỏng → ném (để pha phản biện ghi bước là unverified)', async () => {
    const dead: ModelTier = { label: 'A', model: 'A-m', ceiling: 0.5, async call() { throw Object.assign(new Error('500'), { status: 500 }); } };
    await expect(new QsCorrectnessLens({ models: [dead], sandbox: passAll() }).review(input())).rejects.toThrow(/không kết luận được/);
  });

  it('không kết luận được → lỗi ném ra là câu an toàn cho giảng viên: không mã lỗi, không tên bậc model (chi tiết chỉ ở logger.warn của vòng lăng kính)', async () => {
    const lens = new QsCorrectnessLens({ models: [scripted(['không phải JSON'])], sandbox: passAll() });
    const err = await lens.review(input()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe(QS_LENS_INCONCLUSIVE);
    expect((err as Error).message).not.toMatch(/bad_output|A-m|bậc|hết giờ \(|\d+s\b/);
  });

  it('hạn chót trong đầu vào đi vào vòng lăng kính: hạn đã qua → không hỏi model lần nào, ném câu an toàn', async () => {
    let called = 0;
    const lens = new QsCorrectnessLens({ models: [scripted([conclude('confirmed', [])], () => called++)], sandbox: passAll(), now: () => 5_000 });
    await expect(lens.review(input({ deadline: 5_000 }))).rejects.toThrow(QS_LENS_INCONCLUSIVE);
    expect(called).toBe(0);
  });

  it('mục 3 — mã trích dẫn lọc xong rỗng (chỉ trích mã của agent chấm, hay không trích) → dùng các lời gọi đủ chuẩn của CHÍNH lăng kính', async () => {
    for (const cited of [['tc-1'], [], ['tinh_dung-tc-9']]) {
      const lens = new QsCorrectnessLens({ models: [scripted([turn(call('list_files'), call('run_tests')), conclude('confirmed', cited)])], sandbox: passAll() });
      // list_files (tinh_dung-tc-1) thành công nhưng không đủ chuẩn cho bước chạy mã: chỉ run_tests (tinh_dung-tc-2).
      expect((await lens.review(input())).toolCallIds).toEqual(['tinh_dung-tc-2']);
    }
    // Bước cấu trúc: read_file đủ chuẩn, list_files thì không.
    const staticLens = new QsCorrectnessLens({
      models: [scripted([turn(call('list_files'), call('read_file', { path: 'bai-nop/main.cpp' })), conclude('refuted', [], 'không khởi tạo biến')])],
      sandbox: passAll(),
    });
    expect(await staticLens.review(input(STATIC))).toEqual({ status: 'refuted', toolCallIds: ['tinh_dung-tc-2'], reason: 'không khởi tạo biến' });
  });

  it('fix round 2, mục 3 — bước chạy mã chỉ trích list_files ok của CHÍNH nó (không đủ chuẩn) → dùng mã run_tests đủ chuẩn của nó', async () => {
    const lens = new QsCorrectnessLens({ models: [scripted([turn(call('list_files'), call('run_tests')), conclude('confirmed', ['tinh_dung-tc-1'])])], sandbox: passAll() });
    expect((await lens.review(input())).toolCallIds).toEqual(['tinh_dung-tc-2']);
    // Trích lẫn cả hai: chỉ giữ mã đủ chuẩn.
    const mixed = new QsCorrectnessLens({ models: [scripted([turn(call('list_files'), call('run_tests')), conclude('confirmed', ['tinh_dung-tc-1', 'tinh_dung-tc-2'])])], sandbox: passAll() });
    expect((await mixed.review(input())).toolCallIds).toEqual(['tinh_dung-tc-2']);
  });

  it('mục 3 — trích ít nhất một mã ok của chính nó → giữ đúng các mã đó, không thêm', async () => {
    const lens = new QsCorrectnessLens({ models: [scripted([turn(call('run_tests'), call('run', { input: '3\n' })), conclude('confirmed', ['tc-1', 'tinh_dung-tc-2'])])], sandbox: passAll() });
    expect((await lens.review(input())).toolCallIds).toEqual(['tinh_dung-tc-2']);
  });

  it('mục 2 — model nhận khuôn có "reason" (chuỗi hay null, không bắt buộc), và một bước bị bác kèm lý do đọc được', async () => {
    const seen: ChatTextRequest[] = [];
    const model = scripted([turn(call('run_tests')), conclude('refuted', ['tinh_dung-tc-1'], 'bài không trộn hai nửa')], (r) => seen.push(r));
    const r = await new QsCorrectnessLens({ models: [model], sandbox: failAll() }).review(input());
    expect(seen[0].schema).toBe(QS_STEP_CHALLENGE_JSON_SCHEMA);
    expect(r).toEqual({ status: 'refuted', toolCallIds: ['tinh_dung-tc-1'], reason: 'bài không trộn hai nửa' });
  });

  it('tin nhắn nêu cách giải, bước (khoá và mô tả), điều agent khẳng định, loại bằng chứng gốc và mã gốc; prompt nói quy tắc bằng chứng theo loại', async () => {
    const seen: ChatTextRequest[] = [];
    const model = scripted([turn(call('run_tests')), conclude('confirmed', ['tinh_dung-tc-1'])], (r) => seen.push(r));
    await new QsCorrectnessLens({ models: [model], sandbox: passAll() }).review(input({ claimed: 'partially_met' }));
    const user = seen[0].messages[0].content;
    expect(user).toMatch(/Cách giải: Sắp xếp trộn \(tron\)/);
    expect(user).toMatch(/tron_s2 — Trộn hai nửa đã sắp/);
    expect(user).toMatch(/khẳng định[^\n]*đạt một phần/);
    expect(user).toMatch(/bằng chứng gốc[^\n]*chạy mã[^\n]*run hoặc run_tests/i);
    expect(user).toContain('tc-1');
    expect(seen[0].system).toContain('buoc-cham.md');
    expect(seen[0].system).toMatch(/CẤU TRÚC[^]*read_file/);

    const staticSeen: ChatTextRequest[] = [];
    const staticModel = scripted([turn(call('read_file', { path: 'bai-nop/main.cpp' })), conclude('confirmed', ['tinh_dung-tc-1'])], (r) => staticSeen.push(r));
    await new QsCorrectnessLens({ models: [staticModel], sandbox: passAll() }).review(input(STATIC));
    expect(staticSeen[0].messages[0].content).toMatch(/khẳng định[^\n]*: đạt$/m);
    expect(staticSeen[0].messages[0].content).toMatch(/bằng chứng gốc[^\n]*đọc mã[^\n]*read_file/i);
  });

  it('workspace của lăng kính có buoc-cham.md (dựng lại từ cùng ngữ cảnh, spec 5.2), không có bang-loi.md', async () => {
    const seen: ChatTextRequest[] = [];
    const model = scripted([turn(call('list_files'), call('run_tests')), conclude('confirmed', ['tinh_dung-tc-2'])], (r) => seen.push(r));
    const r = await new QsCorrectnessLens({ models: [model], sandbox: passAll() }).review(input());
    expect(r.toolCallIds).toEqual(['tinh_dung-tc-2']);
    const results = seen[1].messages.at(-1)!.content;
    expect(results).toContain('buoc-cham.md');
    expect(results).not.toContain('bang-loi.md');
  });
});
