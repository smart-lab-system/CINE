import { UsageSink } from './usage-sink';
import { Logger } from '@nestjs/common';
import { DuplicateGuard } from './dedup';
import { ModelPool, ModelsExhaustedError, DeadlineExceededError, ModelTier } from './model-pool';
import { SandboxPort, ToolRunner } from './tools';
import { InvestigationContext, ToolCall, ToolCallStatus } from './types';
import { Workspace } from './workspace';

export interface LensDeps {
  models: ModelTier[];
  sandbox: SandboxPort;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Ngân sách RIÊNG của một lượt lăng kính — nhỏ hơn hẳn ngân sách của cuộc điều tra chính
 * (`ctx.budget`, đọc từ env qua `readInvestigationBudget()`): một lăng kính chỉ kiểm MỘT lỗi
 * (hay một câu hỏi cấp bài), không cần khám phá lại toàn bộ đề như agent chấm. Không đọc từ
 * env trong bản này (đơn giản hoá có chủ đích, ghi trong plan) — hằng số, chỉnh trực tiếp nếu
 * cần sau demo.
 *
 * Nâng lên 60s/4 vòng → 100s/6 vòng/8 lời gọi sau diễn tập 2026-09-28 đổi bậc chấm sang
 * occ/claude-sonnet-5 + cnb/glm-5.3: hai lượt liên tiếp đều thấy lăng kính hết vòng hay hết
 * giờ TRƯỚC khi kết luận — Sonnet suy luận lâu hơn hẳn glm-5.3-flash mà số cũ chỉnh cho. Job
 * chấm còn rất nhiều dư (bài chậm nhất đo được 148s trên trần 450s), nên nới ở đây an toàn.
 *
 * Nâng lên 180s ngày 2026-10-19 (lượt 65f990c): provider chậm, lời gọi báo timeout; 100s chỉ đủ hai lời gọi
 * hỏng, lăng kính rơi vào "hết giờ" mà không có kết luận.
 *
 * Nâng lên 300s ngày 2026-10-19 (lượt 85626, bản f2eefc6): với 180s, hai lăng kính của HS2410020 và HS2410022
 * vẫn hết giờ khi model chậm, và hai bài đó về giảng viên với cờ challenge_incomplete. 300s cho năm lời gọi chậm
 * nối tiếp. Hệ quả: trần job chấm mặc định = 600s điều tra + 60s + 330s = 990s.
 */
export const LENS_BUDGET = { maxRounds: 6, maxToolCalls: 8, maxWallMs: 300_000, maxTokens: 30_000 };

/**
 * Ngân sách CẢ pha phản biện (bốn lăng kính) cộng vào trần job chấm (`gradeJobTimeoutMs()`) —
 * sửa sau review cuối của bước 6 (finding C1). Bốn lăng kính chạy SONG SONG với nhau
 * (`runChallengePhase`), và mỗi lăng kính xét CÁC LỖI của nó cũng song song
 * (`challenge()` dùng `Promise.all`) — nên trần thời gian THẬT của cả pha là trần của MỘT lượt
 * lăng kính chậm nhất, không phải tổng theo số lỗi hay số lăng kính. +30s dư cho hàng đợi sandbox
 * khi nhiều job chạy cùng lúc.
 */
export const CHALLENGE_PHASE_BUDGET_MS = LENS_BUDGET.maxWallMs + 30_000;

/** Cùng tinh thần `FORCE_FINAL_MESSAGE` của vòng điều tra chính (`protocol.ts`), bản ngắn cho lens. */
const FORCE_FINAL_MESSAGE = 'Đã hết ngân sách. Trả {"action":"final",…} NGAY, chỉ dựa trên các lời gọi đã có ở trên.';

function syntheticCall(id: string, tool: ToolCall['tool'], args: Record<string, unknown>, status: ToolCallStatus, message: string, now: () => number): ToolCall {
  return { id, tool, args, status, output: message, structuredRef: null, startedAt: new Date(now()).toISOString(), wallMs: 0, injectionSuspected: false };
}

export type LensEnd = 'final' | 'max_rounds' | 'max_wall' | 'max_tool_calls' | 'models_exhausted' | 'deadline';

/** Tuỳ chọn của MỘT lượt lăng kính (theo lời gọi, không theo lăng kính: lăng kính là singleton). */
export interface LensRunOptions {
  /**
   * Hạn chót tuyệt đối do người gọi đặt, CÙNG đồng hồ với `deps.now` — vd hạn của pha phản biện rubric theo câu hỏi.
   * Mọi lần hỏi model và mọi lời gọi công cụ của lượt này dừng ở min(trần riêng `LENS_BUDGET.maxWallMs`, hạn này).
   * Vắng mặt = hành vi cũ, không đổi gì.
   */
  deadline?: number;
}

/** Đuôi của `failure` khi hạn của người gọi đến trước trần riêng — chỉ vào log và `failure`, không vào chữ giảng viên. */
const CALLER_DEADLINE = 'chạm hạn chót do người gọi đặt';

export interface LensRunResult<TConclusion> {
  /** null = mọi bậc model hỏng, hay cạn ngân sách trước khi có kết luận. */
  conclusion: TConclusion | null;
  toolCalls: ToolCall[];
  end: LensEnd;
  /** Câu cho người đọc (ghi chú, log): vì sao không có kết luận. null khi `end === 'final'`. */
  failure: string | null;
}

type LensStop = 'max_rounds' | 'max_wall' | 'max_tool_calls';

const logger = new Logger('LensLoop');

function describeEnd(end: Exclude<LensEnd, 'final'>, detail: string | null): string {
  const base = {
    models_exhausted: `hết bậc model (${detail ?? 'không rõ lý do'})`,
    deadline: `hết giờ (${LENS_BUDGET.maxWallMs / 1000}s) khi đang chờ model trả lời`,
    max_wall: `hết giờ (${LENS_BUDGET.maxWallMs / 1000}s) mà chưa kết luận`,
    max_rounds: `hết ${LENS_BUDGET.maxRounds} lượt mà chưa kết luận`,
    max_tool_calls: `hết ${LENS_BUDGET.maxToolCalls} lời gọi công cụ mà chưa kết luận`,
  }[end];
  return end !== 'models_exhausted' && detail ? `${base} — ${detail}` : base;
}

/**
 * Vòng lặp CHUNG cho cả `Challenger` (per-error) lẫn `CaseLens` (cấp bài) — hai hình dạng chỉ
 * khác ở SCHEMA của "conclusion" và ở tin nhắn mở đầu; cơ chế gọi công cụ, chống trùng, xoay
 * bậc model là MỘT, dùng lại nguyên `ToolRunner`/`DuplicateGuard`/`ModelPool` của đường điều
 * tra chính (§6 ràng buộc 2: lăng kính gọi công cụ CỦA CHÍNH NÓ, trên `Workspace` riêng của
 * lượt review này — không đọc lại toolCalls cũ của agent chấm).
 *
 * `label` (tên lăng kính, vd "tinh_dung"/"gian_lan") đi vào TIỀN TỐ mã lời gọi công cụ
 * (`${label}-tc-N`) — sửa sau review cuối (finding W4): bốn lăng kính của MỘT lượt chấm đều
 * đánh số `tc-1, tc-2, …` từ đầu, và không có tiền tố thì log/hồ sơ không phân biệt được lời
 * gọi nào của lăng kính nào khi đọc lại.
 */
export async function runLensLoop<TReply extends { action: 'call' | 'final'; calls: unknown[]; conclusion?: unknown }, TConclusion>(
  ctx: InvestigationContext,
  label: string,
  systemPrompt: string,
  userMessage: string,
  schema: Record<string, unknown>,
  parseReply: (content: string) => TReply | null,
  argsFor: (call: never) => Record<string, unknown>,
  extractConclusion: (reply: TReply) => TConclusion,
  deps: LensDeps,
  /** MỘT sink cho MỘT lượt chấm (P0): lăng kính là singleton nên sink đi theo lời gọi, không ở trong lăng kính. */
  sink?: UsageSink,
  options: LensRunOptions = {},
): Promise<LensRunResult<TConclusion>> {
  const now = deps.now ?? Date.now;
  const started = now();
  const ownDeadline = started + LENS_BUDGET.maxWallMs;
  // Hạn của người gọi chỉ có tác dụng khi nó đến TRƯỚC trần riêng; vắng mặt thì `deadline` y như trước.
  const callerFirst = options.deadline !== undefined && options.deadline < ownDeadline;
  const deadline = callerFirst ? (options.deadline as number) : ownDeadline;
  const callerDetail = callerFirst ? CALLER_DEADLINE : null;
  const workspace = Workspace.fromContext(ctx);
  const runner = new ToolRunner(ctx, workspace, deps.sandbox, now, deadline);
  const pool = new ModelPool(deps.models, { sleep: deps.sleep });
  const guard = new DuplicateGuard();

  const toolCalls: ToolCall[] = [];
  const messages: { role: 'user' | 'assistant'; content: string }[] = [{ role: 'user', content: userMessage }];
  let rounds = 0;
  let stop: LensStop = 'max_rounds';
  let stopDetail: string | null = null;

  const done = (reply: TReply): LensRunResult<TConclusion> => ({ conclusion: extractConclusion(reply), toolCalls, end: 'final', failure: null });
  const failed = (end: Exclude<LensEnd, 'final'>, detail: string | null = null): LensRunResult<TConclusion> => {
    const failure = describeEnd(end, detail);
    logger.warn(`lăng kính ${label}: không kết luận được — ${failure}`);
    return { conclusion: null, toolCalls, end, failure };
  };

  const ask = async () => {
    try {
      const reply = await pool.ask(
        { system: systemPrompt, messages: messages.slice(), schemaName: 'lens_turn', schema, maxTokens: 2_048, timeoutMs: 60_000 },
        parseReply,
        { deadline, now },
      );
      sink?.addSpend(reply.usageByModel, reply.usage);
      return reply;
    } catch (error) {
      // Ghi token của lần hỏi hỏng Ở ĐÂY, không ở từng chỗ gọi: lượt ÉP kết luận cũng gọi `ask` và đã
      // từng làm rơi token khi nó hỏng (review P0, C2).
      if (error instanceof ModelsExhaustedError || error instanceof DeadlineExceededError) sink?.addSpend(error.usageByModel, error.usage);
      throw error;
    }
  };

  for (;;) {
    if (rounds >= LENS_BUDGET.maxRounds) { stop = 'max_rounds'; break; }
    if (now() - started >= LENS_BUDGET.maxWallMs) { stop = 'max_wall'; break; }
    if (callerFirst && now() >= deadline) { stop = 'max_wall'; stopDetail = callerDetail; break; }
    if (toolCalls.length >= LENS_BUDGET.maxToolCalls) { stop = 'max_tool_calls'; break; }

    let reply: TReply;
    try {
      reply = (await ask()).value;
    } catch (error) {
      if (error instanceof ModelsExhaustedError) return failed('models_exhausted', error.reasons.join('; '));
      if (error instanceof DeadlineExceededError) return failed('deadline', callerDetail);
      throw error;
    }
    rounds++;
    messages.push({ role: 'assistant', content: JSON.stringify(reply) });

    if (reply.action === 'final') return done(reply);

    const results: ToolCall[] = [];
    for (const call of reply.calls as never[]) {
      if (toolCalls.length >= LENS_BUDGET.maxToolCalls) break;
      const id = `${label}-tc-${toolCalls.length + 1}`;
      const args = argsFor(call);
      const admit = guard.admit((call as { tool: ToolCall['tool'] }).tool, args);
      let tc: ToolCall;
      if (!admit.admitted) {
        tc = syntheticCall(id, (call as { tool: ToolCall['tool'] }).tool, args, 'blocked_duplicate', admit.message, now);
      } else {
        const out = await runner.execute(id, { tool: (call as { tool: ToolCall['tool'] }).tool, args });
        tc = out.toolCall;
      }
      toolCalls.push(tc);
      results.push(tc);
    }
    const rendered = results.map((t) => `[${t.id}] ${t.tool} → ${t.status}\n${t.output}`).join('\n\n');
    messages.push({ role: 'user', content: rendered || 'Không lời gọi nào được chạy.' });
  }

  // Chạm trần VÒNG hay LỜI GỌI (không phải trần GIỜ — xin thêm một lượt lúc đã hết giờ chỉ vượt
  // đúng trần vừa chạm) và đã có ít nhất một lời gọi THÀNH CÔNG → xin MỘT kết luận ép, cùng tinh
  // thần forced-final của vòng điều tra chính. Không có lời gọi thành công nào thì không có gì
  // để kết luận từ — hỏi thêm chỉ tốn thêm một lượt gọi model vô ích.
  if ((stop === 'max_rounds' || stop === 'max_tool_calls') && toolCalls.some((t) => t.status === 'ok')) {
    const last = messages[messages.length - 1];
    if (last.role === 'user') messages[messages.length - 1] = { ...last, content: `${last.content}\n\n${FORCE_FINAL_MESSAGE}` };
    else messages.push({ role: 'user', content: FORCE_FINAL_MESSAGE });
    try {
      const reply = (await ask()).value;
      if (reply.action === 'final') return done(reply);
      return failed(stop, 'lượt ép kết luận vẫn chỉ xin gọi thêm công cụ');
    } catch (error) {
      const why = error instanceof ModelsExhaustedError
        ? `lượt ép kết luận: hết bậc model (${error.reasons.join('; ')})`
        : 'lượt ép kết luận cũng không có phản hồi dùng được';
      return failed(stop, why);
    }
  }
  return failed(stop, stopDetail);
}
