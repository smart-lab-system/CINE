import { ChatTextRequest } from '../ai-provider/openai-chat';
import { LENS_BUDGET, LensRunOptions, runLensLoop } from './lens-loop';
import { ModelTier } from './model-pool';
import { CTX } from './testing/context';
import { execResult, fakeSandbox } from './testing/fake-sandbox';
import { UsageSink } from './usage-sink';

/**
 * Hạn chót của người gọi (R-Y, fix round 1 của Task 6). Tách khỏi `lens-loop.spec.ts` để file đó không đổi một dòng.
 */

const USAGE = { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheCreationTokens: 0 };
type Reply = { action: 'call' | 'final'; calls: { tool: 'run_tests' }[]; conclusion: { status: 'confirmed' | 'refuted' } | null };
const parse = (content: string): Reply | null => { try { return JSON.parse(content); } catch { return null; } };
const argsFor = () => ({ group: null });
const SCHEMA = { type: 'object' };
const CALL = JSON.stringify({ action: 'call', calls: [{ tool: 'run_tests' }], conclusion: null });
const FINAL = JSON.stringify({ action: 'final', calls: [], conclusion: { status: 'confirmed' } });
const CALLER = 'chạm hạn chót do người gọi đặt';

/** Đồng hồ tay: test tự đẩy giờ. Model mỗi lần hỏi tốn `costMs`, tôn trọng `timeoutMs` như provider thật. */
function rig(script: string[], costMs = 0) {
  let t = 0;
  const now = () => t;
  const seen: { at: number; timeoutMs: number | undefined }[] = [];
  let i = 0;
  const model: ModelTier = {
    label: 'A',
    model: 'A-m',
    ceiling: 0.5,
    async call(req: ChatTextRequest) {
      seen.push({ at: t, timeoutMs: req.timeoutMs });
      if (req.timeoutMs !== undefined && req.timeoutMs < costMs) {
        t += req.timeoutMs;
        // Hết giờ giữa chừng: provider vẫn tính token phần đã đọc — phải vào sink.
        throw Object.assign(new Error('timeout'), { usage: { inputTokens: 3, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 } });
      }
      t += costMs;
      const c = script[Math.min(i, script.length - 1)];
      i++;
      return { content: c, usage: USAGE };
    },
  };
  const sandbox = fakeSandbox((req) => execResult(req.cases.map((c) => ({ name: c.name, group: c.group, status: 'pass' }))));
  const advance = (ms: number) => { t += ms; };
  return { now, model, sandbox, seen, advance };
}

async function run(r: ReturnType<typeof rig>, options?: LensRunOptions, sink?: UsageSink) {
  const deps = { models: [r.model], sandbox: r.sandbox, now: r.now, sleep: async (ms: number) => r.advance(ms) };
  return options === undefined
    ? runLensLoop(CTX, 'tinh_dung', 'system', 'user', SCHEMA, parse, argsFor, (reply: Reply) => reply.conclusion, deps, sink)
    : runLensLoop(CTX, 'tinh_dung', 'system', 'user', SCHEMA, parse, argsFor, (reply: Reply) => reply.conclusion, deps, sink, options);
}

describe('runLensLoop() — hạn chót của người gọi (R-Y)', () => {
  it('vắng mặt, {} , deadline undefined, hay hạn MUỘN hơn trần riêng → y hệt hôm nay: mỗi lần hỏi 60 giây, sandbox 120 giây', async () => {
    const variants: (LensRunOptions | undefined)[] = [undefined, {}, { deadline: undefined }, { deadline: LENS_BUDGET.maxWallMs + 1 }, { deadline: 10 * LENS_BUDGET.maxWallMs }];
    for (const options of variants) {
      const r = rig([CALL, FINAL]);
      const out = await run(r, options);
      expect(out).toMatchObject({ conclusion: { status: 'confirmed' }, end: 'final', failure: null });
      expect(r.seen.map((s) => s.timeoutMs)).toEqual([60_000, 60_000]);
      expect(r.sandbox.requests.map((q) => q.budgetMs)).toEqual([120_000]);
    }
  });

  it('hạn SỚM hơn trần riêng → mỗi lần hỏi model và mỗi lần chạy sandbox bị chặn ở phần còn lại tới hạn đó', async () => {
    const r = rig([CALL, FINAL]);
    const out = await run(r, { deadline: 30_000 });
    expect(out.end).toBe('final');
    expect(r.seen.map((s) => s.timeoutMs)).toEqual([30_000, 30_000]);
    expect(r.sandbox.requests.map((q) => q.budgetMs)).toEqual([30_000]);
  });

  it('chạm hạn khi đang chờ model → dừng ĐÚNG ở hạn, không hỏi thêm; token của mọi lần hỏi, kể cả lần bị cắt, vào sink; lý do nêu hạn của người gọi', async () => {
    const r = rig([CALL, CALL, CALL], 20_000);
    const sink = new UsageSink();
    const out = await run(r, { deadline: 30_000 }, sink);
    // Lần 1: 0–20 giây, thành công. Lần 2: còn 10 giây < 20 giây model cần → hết giờ đúng lúc 30 giây.
    expect(r.seen).toEqual([{ at: 0, timeoutMs: 30_000 }, { at: 20_000, timeoutMs: 10_000 }]);
    expect(r.now()).toBe(30_000);
    expect(out).toMatchObject({ conclusion: null, end: 'deadline' });
    expect(out.failure).toContain(CALLER);
    expect(sink.snapshot()).toEqual({ 'A-m': { inputTokens: 13, outputTokens: 5 } });
  });

  it('hạn đã qua lúc bắt đầu → không hỏi model, không chạy sandbox lần nào', async () => {
    const r = rig([FINAL]);
    const out = await run(r, { deadline: 0 });
    expect(r.seen).toEqual([]);
    expect(r.sandbox.requests).toEqual([]);
    expect(out).toMatchObject({ conclusion: null, toolCalls: [], end: 'max_wall' });
    expect(out.failure).toContain(CALLER);
  });

  it('công cụ chạy vượt hạn → vòng sau dừng trước khi hỏi model, không xin lượt ép kết luận', async () => {
    const r = rig([CALL, FINAL]);
    const slow = fakeSandbox((req) => {
      r.advance(31_000);
      return execResult(req.cases.map((c) => ({ name: c.name, group: c.group, status: 'pass' })));
    });
    const deps = { models: [r.model], sandbox: slow, now: r.now };
    const out = await runLensLoop(CTX, 'tinh_dung', 'system', 'user', SCHEMA, parse, argsFor, (reply: Reply) => reply.conclusion, deps, undefined, { deadline: 30_000 });
    expect(r.seen).toHaveLength(1);
    expect(out).toMatchObject({ conclusion: null, end: 'max_wall' });
    expect(out.toolCalls).toHaveLength(1);
    expect(out.failure).toContain(CALLER);
  });

  it('trần riêng đến trước hạn của người gọi → dừng ở trần riêng như hôm nay, lý do không nhắc hạn của người gọi', async () => {
    const r = rig([CALL]);
    const slow = fakeSandbox((req) => {
      r.advance(LENS_BUDGET.maxWallMs / 2 + 1);
      return execResult(req.cases.map((c) => ({ name: c.name, group: c.group, status: 'pass' })));
    });
    const deps = { models: [r.model], sandbox: slow, now: r.now };
    const out = await runLensLoop(CTX, 'tinh_dung', 'system', 'user', SCHEMA, parse, argsFor, (reply: Reply) => reply.conclusion, deps, undefined, { deadline: LENS_BUDGET.maxWallMs * 2 });
    // Hai vòng, mỗi vòng sandbox tốn quá nửa trần riêng → vòng ba dừng vì trần riêng, hạn người gọi còn xa.
    expect(r.seen).toHaveLength(2);
    expect(out).toMatchObject({ conclusion: null, end: 'max_wall' });
    expect(out.failure).not.toContain(CALLER);
  });
});
