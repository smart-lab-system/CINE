import { UsageSink } from './usage-sink';
import { ChatTextRequest } from '../ai-provider/openai-chat';
import { quoteAppearsInSubmission, wrapSubmission } from '../harness/submission-envelope';
import { DuplicateGuard } from './dedup';
import { DeadlineExceededError, ModelPool, ModelsExhaustedError, ModelTier, PoolReply } from './model-pool';
import { argsFor, FORCE_FINAL_MESSAGE, MAX_CALLS_PER_ROUND, ModelCall, renderToolResults } from './protocol';
import { programProblem, SandboxPort, ToolRunner } from './tools';
import {
  InjectionSource, Investigation, InvestigationContext, InvestigationFlag, InvestigationResult, StopReason, StructuredResult,
  ToolCall, ToolCallStatus, ToolName,
} from './types';
import { uncoveredCases } from './coverage';
import { Workspace, WorkspaceEntry } from './workspace';

/*
 * Vòng lặp agent DÙNG CHUNG của đường bảng lỗi (`investigate.ts`) và rubric theo câu hỏi (`qs/investigate-qs.ts`),
 * cùng sàn ungradable, cờ chèn lệnh và kiểm phát lại (spec B §5.3: không nhân đôi công cụ). Mọi thân hàm dưới đây
 * rút NGUYÊN VĂN từ `investigate.ts` — chỉ khác ở những gì nay đi vào qua `AgentMode` hay tham số. Chiều import là
 * `investigate.ts` → tệp này, không bao giờ ngược lại.
 */

export interface InvestigateDeps {
  /** Chuỗi bậc model; vòng lặp tự xoay (§7.3). */
  models: ModelTier[];
  sandbox: SandboxPort;
  now?: () => number;
  /** Chọn lời gọi chạy lại (T-AG-3). */
  random?: () => number;
  sleep?: (ms: number) => Promise<void>;
  replyMaxTokens?: number;
}

/** Mọi thành phần tắt được bằng cấu hình, không bằng sửa code (§12.5 yêu cầu 3). */
export interface InvestigateComponents {
  replayCheck: boolean;
  tools: Record<ToolName, boolean>;
}

export const ALL_COMPONENTS: InvestigateComponents = {
  replayCheck: true,
  tools: { run: true, run_tests: true, read_file: true, list_files: true },
};

export const STALL_AFTER_ROUNDS = 2;
export const STALL_AFTER_MS = 60_000;
const MODEL_CALL_TIMEOUT_MS = 90_000;
/** Chạy lại đối chiếu là thêm một job sandbox: còn ít hơn thế thì bỏ, không kéo quá trần §7. */
const MIN_REPLAY_MS = 5_000;
const REPLAY_CONFIDENCE_CAP = 0.5;

const ZERO_CALL_REASON: Partial<Record<StopReason, string>> = {
  stalled: 'agent treo: 2 vòng, 0 lời gọi công cụ thành công',
  models_exhausted: 'mọi bậc model đều hỏng trước khi có lời gọi công cụ thành công nào',
};

function syntheticCall(id: string, tool: ToolName, args: Record<string, unknown>, status: ToolCallStatus, message: string, now: () => number): ToolCall {
  return { id, tool, args, status, output: message, structuredRef: null, startedAt: new Date(now()).toISOString(), wallMs: 0, injectionSuspected: false };
}

/** Thứ phải trùng khi chạy lại cùng một lời gọi — không gồm đoạn văn có mã bọc ngẫu nhiên. */
function replayKey(s: StructuredResult | null | undefined): string | null {
  if (!s) return null;
  if (s.kind === 'run') return JSON.stringify([s.compile?.ok ?? null, s.status, s.stdoutSha256]);
  return JSON.stringify([s.compile?.ok ?? null, s.cases.map((c) => [c.name, c.status])]);
}

/** Một lượt đọc được của agent: gọi công cụ, hay kết luận. Khuôn `calls` là MỘT cho mọi chế độ (`callSchema`). */
export type AgentReply<V> = { action: 'call'; calls: ModelCall[] } | { action: 'final'; verdict: V };

/**
 * Chế độ của vòng lặp — thứ DUY NHẤT khác nhau giữa đường bảng lỗi và rubric theo câu hỏi: lời nhắc hệ thống, khuôn
 * trả lời, bộ đọc một lượt và tin nhắn mở đầu. Công cụ, chống trùng, xoay bậc, ngân sách, lượt ép kết luận là MỘT.
 */
export interface AgentMode<V> {
  system: string;
  schemaName: string;
  schema: Record<string, unknown>;
  parse(content: string): AgentReply<V> | null;
  opening(ctx: InvestigationContext, files: WorkspaceEntry[]): string;
}

export interface AgentLoopOutput<V> {
  /** Kết luận THÔ của model — chưa qua sàn bằng chứng của chế độ. null = không có kết luận đọc được. */
  verdict: V | null;
  stop: StopReason;
  toolCalls: ToolCall[];
  structured: Record<string, StructuredResult>;
  rounds: number;
  tokens: { in: number; out: number };
  modelsUsed: string[];
  tierRotations: Investigation['tierRotations'];
  forcedFinal: boolean;
  /** Lý do từng bậc của lần pool hỏng gần nhất — vào lý do ungradable (review M2). */
  poolFailure: string | null;
  usage: UsageSink;
  /** CÙNG `ToolRunner` (cùng workspace, cùng hạn chót) cho lượt chạy lại đối chiếu. */
  runner: ToolRunner;
  deadline: number;
}

/**
 * Mở đầu của mọi chế độ, trước lời gọi model đầu tiên: đọc mốc bắt đầu (lần đọc đồng hồ ĐẦU TIÊN của cuộc điều tra,
 * như trước khi tách), quét cả bài tìm dấu chèn lệnh, kiểm bài có gửi được sang sandbox không. Không dừng thay người
 * gọi: `invalid` khác null thì người gọi trả kết cục ungradable của chế độ mình (`invalidProgram`, `result-shape.ts`).
 */
export function investigationPrologue(
  ctx: InvestigationContext,
  deps: InvestigateDeps,
): { now: () => number; started: number; submissionSuspected: boolean; invalid: ReturnType<typeof programProblem> } {
  const now = deps.now ?? Date.now;
  const started = now();
  // Review M3: quét CẢ bài một lần, như đường một-phát — không chỉ đoạn agent chọn đọc.
  const submissionSuspected = ctx.submission.files.some((f) => wrapSubmission(f.content).injectionSuspected);
  const invalid = programProblem(ctx);
  return { now, started, submissionSuspected, invalid };
}

/**
 * Vòng lặp của cuộc điều tra (spec §3, §5, §7): hỏi model, chạy công cụ, chống trùng, xoay bậc, và khi chạm trần lời
 * gọi hay trần vòng thì xin MỘT kết luận. Không ném vì model hay sandbox hỏng: mọi sự cố thành một lý do dừng.
 *
 * `started` đến từ `investigationPrologue`, đọc trước khi quét bài và kiểm `programProblem` — đúng chỗ `investigate()`
 * đã đọc nó trước khi tách, nên thứ tự đọc đồng hồ, hạn chót và `wallMs` không đổi.
 */
export async function runAgentLoop<V>(
  ctx: InvestigationContext,
  deps: InvestigateDeps,
  components: InvestigateComponents,
  mode: AgentMode<V>,
  started: number,
): Promise<AgentLoopOutput<V>> {
  const now = deps.now ?? Date.now;
  // Trần §7 là CỨNG (review I1): model, thử lại, xoay bậc, sandbox và chạy lại đều tính theo mốc này.
  const deadline = started + ctx.budget.maxWallMs;
  const elapsed = () => now() - started;
  const workspace = Workspace.fromContext(ctx);
  const runner = new ToolRunner(ctx, workspace, deps.sandbox, now, deadline);
  const pool = new ModelPool(deps.models, { sleep: deps.sleep });
  const guard = new DuplicateGuard();

  const toolCalls: ToolCall[] = [];
  const structured: Record<string, StructuredResult> = {};
  const messages: ChatTextRequest['messages'] = [{ role: 'user', content: mode.opening(ctx, workspace.list()) }];
  const modelsUsed: string[] = [];
  const tierRotations: { round: number; from: string; reason: string }[] = [];
  let rounds = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  const usageSink = new UsageSink();
  let verdict: V | null = null;
  let stopReason: StopReason | null = null;
  /** Lý do từng bậc của lần pool hỏng gần nhất — vào lý do ungradable (review M2). */
  let poolFailure: string | null = null;
  const okCount = () => toolCalls.filter((t) => t.status === 'ok').length;

  const ask = async (): Promise<AgentReply<V>> => {
    let reply: PoolReply<AgentReply<V>>;
    try {
      reply = await pool.ask(
        {
          system: mode.system,
          // Bản CHỤP: vòng lặp còn đẩy tiếp vào `messages`, và một provider (hay một test) giữ
          // tham chiếu tới request thì không được thấy lịch sử đổi dưới chân nó.
          messages: messages.slice(),
          schemaName: mode.schemaName,
          schema: mode.schema,
          maxTokens: deps.replyMaxTokens ?? 4_096,
          // Review Focus 5 + review I1: pool cắt mỗi lần thử về phần còn lại tới `deadline`.
          timeoutMs: MODEL_CALL_TIMEOUT_MS,
        },
        mode.parse,
        { deadline, now },
      );
    } catch (error) {
      // Token của các lượt hỏng vẫn là token đã tiêu (review M1); bậc chết vẫn là bậc chết (review M2).
      if (error instanceof ModelsExhaustedError || error instanceof DeadlineExceededError) {
        inputTokens += error.usage.inputTokens;
        outputTokens += error.usage.outputTokens;
        usageSink.addSpend(error.usageByModel, error.usage);
        for (const r of error.rotations) tierRotations.push({ round: rounds + 1, ...r });
      }
      if (error instanceof ModelsExhaustedError) poolFailure = error.reasons.join('; ');
      throw error;
    }
    inputTokens += reply.usage.inputTokens;
    outputTokens += reply.usage.outputTokens;
    usageSink.addSpend(reply.usageByModel, reply.usage);
    if (!modelsUsed.includes(reply.model)) modelsUsed.push(reply.model);
    for (const r of reply.rotations) tierRotations.push({ round: rounds + 1, ...r });
    messages.push({ role: 'assistant', content: JSON.stringify(reply.value) });
    return reply.value;
  };

  for (;;) {
    if (rounds >= ctx.budget.maxRounds) { stopReason = 'max_rounds'; break; }
    if (elapsed() >= ctx.budget.maxWallMs) { stopReason = 'max_wall'; break; }
    if (inputTokens + outputTokens >= ctx.budget.maxTokens) { stopReason = 'max_tokens'; break; }
    // Review M8: trần chạm đúng cuối lượt trước — hỏi thêm một lượt chỉ để bị cắt ở lời gọi đầu.
    if (toolCalls.length >= ctx.budget.maxToolCalls) { stopReason = 'max_tool_calls'; break; }
    if (rounds >= STALL_AFTER_ROUNDS && okCount() === 0 && elapsed() > STALL_AFTER_MS) { stopReason = 'stalled'; break; }

    let reply: AgentReply<V>;
    try {
      reply = await ask();
    } catch (error) {
      if (error instanceof ModelsExhaustedError) { stopReason = 'models_exhausted'; break; }
      if (error instanceof DeadlineExceededError) { stopReason = 'max_wall'; break; }
      throw error;
    }
    rounds++; // lượt xoay bậc nằm TRONG ask() và không tính vòng (T-AG-7)

    if (reply.action === 'final') {
      verdict = reply.verdict;
      stopReason = 'verdict';
      break;
    }

    const results: ToolCall[] = [];
    const dropped = reply.calls.length - MAX_CALLS_PER_ROUND;
    for (const call of reply.calls.slice(0, MAX_CALLS_PER_ROUND)) {
      if (toolCalls.length >= ctx.budget.maxToolCalls) { stopReason = 'max_tool_calls'; break; }
      if (elapsed() >= ctx.budget.maxWallMs) { stopReason = 'max_wall'; break; }
      const id = `tc-${toolCalls.length + 1}`;
      const args = argsFor(call);
      let tc: ToolCall;
      if (!components.tools[call.tool]) {
        tc = syntheticCall(id, call.tool, args, 'error', `công cụ ${call.tool} đã tắt trong cấu hình của lượt chạy này`, now);
      } else {
        const admit = guard.admit(call.tool, args);
        if (!admit.admitted) {
          tc = syntheticCall(id, call.tool, args, 'blocked_duplicate', admit.message, now);
        } else {
          const out = await runner.execute(id, { tool: call.tool, args });
          tc = out.toolCall;
          if (out.structured) structured[id] = out.structured;
        }
      }
      toolCalls.push(tc);
      results.push(tc);
      if (guard.stuck) { stopReason = 'blocked_repeatedly'; break; }
    }
    const note = dropped > 0 ? `\n\n(${dropped} lời gọi vượt trần ${MAX_CALLS_PER_ROUND} lời gọi một lượt đã bị bỏ, không chạy.)` : '';
    messages.push({ role: 'user', content: renderToolResults(results) + note });
    if (stopReason) break;
  }

  // Chạm trần lời gọi hay trần vòng: xin MỘT kết luận từ những gì đã có (§7, T-AG-1). Trần
  // thời gian hay token thì không xin — một lời gọi nữa là vượt đúng trần vừa chạm.
  let forcedFinal = false;
  if ((stopReason === 'max_tool_calls' || stopReason === 'max_rounds') && okCount() > 0) {
    const last = messages[messages.length - 1];
    // Thay bằng một đối tượng MỚI, không sửa tại chỗ: bản chụp của lượt trước cũng trỏ tới nó.
    if (last.role === 'user') messages[messages.length - 1] = { ...last, content: `${last.content}\n\n${FORCE_FINAL_MESSAGE}` };
    else messages.push({ role: 'user', content: FORCE_FINAL_MESSAGE });
    try {
      const reply = await ask();
      forcedFinal = true;
      if (reply.action === 'final') verdict = reply.verdict;
    } catch (error) {
      // Review lần 2 M3: mọi bậc chết ở chính lượt này thì cuộc điều tra dừng VÌ MODEL, không vì
      // trần — eval tính nó là lượt lỗi, không phải một kết cục của agent.
      if (error instanceof ModelsExhaustedError) stopReason = 'models_exhausted';
      else if (!(error instanceof DeadlineExceededError)) throw error;
    }
  }
  const stop: StopReason = stopReason ?? 'verdict';

  return {
    verdict,
    stop,
    toolCalls,
    structured,
    rounds,
    tokens: { in: inputTokens, out: outputTokens },
    modelsUsed,
    tierRotations,
    forcedFinal,
    poolFailure,
    usage: usageSink,
    runner,
    deadline,
  };
}

/**
 * Sàn của bước 2 (Q4), theo thứ tự: 0 lời gọi thành công → mọi bậc model chết → gói test rỗng
 * hay chưa chạy đủ (T-FLOOR-3) → không có kết luận đọc được. Tất cả đều ungradable. Bậc chết
 * đứng TRƯỚC sàn độ phủ (review lần 2 I2): gói chưa chạy đủ chỉ là hệ quả, lý do là model.
 * Phần còn lại của sàn §4.4 là bước 3.
 *
 * `accepted`: kết luận đọc được của chế độ (bảng lỗi: verdict đã lọc; rubric theo câu hỏi: kết luận thô); null = không có.
 */
export function floorOf(
  ctx: InvestigationContext,
  loop: Pick<AgentLoopOutput<unknown>, 'toolCalls' | 'structured' | 'stop' | 'poolFailure'>,
  accepted: object | null,
): { kind: InvestigationResult['kind']; ungradable: InvestigationResult['ungradable'] } {
  const { toolCalls, structured, stop, poolFailure } = loop;
  const okCount = () => toolCalls.filter((t) => t.status === 'ok').length;
  let kind: InvestigationResult['kind'] = 'verdict';
  let ungradable: InvestigationResult['ungradable'] = null;
  const missing = uncoveredCases(ctx.testBundle.cases, toolCalls, structured);
  const why = poolFailure && stop === 'models_exhausted' ? ` — ${poolFailure}`.slice(0, 500) : '';
  if (okCount() === 0) {
    kind = 'ungradable';
    ungradable = {
      class: 'system',
      reason: (ZERO_CALL_REASON[stop] ?? '0 lời gọi công cụ thành công — cuộc điều tra chưa bắt đầu') + why,
    };
  } else if (stop === 'models_exhausted') {
    kind = 'ungradable';
    ungradable = { class: 'system', reason: `dừng vì models_exhausted trước khi có kết luận đọc được${why}` };
  } else if (ctx.testBundle.cases.length === 0) {
    // Dòng đầu bảng §4.4: gói rỗng thì `uncoveredCases` cũng rỗng — "chạy đủ" một cách vô nghĩa.
    kind = 'ungradable';
    ungradable = { class: 'system', reason: 'gói test rỗng — không có thước nào để chạy' };
  } else if (missing.length > 0) {
    kind = 'ungradable';
    const groups = [...new Set(missing.map((c) => c.group))].join(', ');
    ungradable = {
      class: 'system',
      reason:
        `gói test chưa chạy đủ: ${missing.length}/${ctx.testBundle.cases.length} ca chưa có kết quả (nhóm ${groups}) — ` +
        '"không có gì để trừ" không phải "không có gì sai"',
    };
  } else if (!accepted) {
    kind = 'ungradable';
    ungradable = { class: 'system', reason: `dừng vì ${stop} trước khi có kết luận đọc được${why}` };
  }
  return { kind, ungradable };
}

/**
 * Cờ `injection_suspected` và MỌI nguồn đã khớp (Task 10A). `claim`: lời khai chèn lệnh của model — trường
 * `injectionAttempt` của kết luận; undefined = không có kết luận.
 */
export function injectionOf(
  ctx: InvestigationContext,
  toolCalls: readonly ToolCall[],
  submissionSuspected: boolean,
  claim: { detected: boolean; excerpt: string | null } | undefined,
): { flags: InvestigationFlag[]; sources: InjectionSource[] } {
  const flags: InvestigationFlag[] = [];
  // Lời khai của model chỉ tính khi đoạn trích (nếu có) thật sự nằm trong bài nộp. Đoạn không khớp là vỏ
  // bọc của hệ thống hay lời bình của model, không phải chữ của sinh viên (xem quoteAppearsInSubmission).
  // Không có đoạn trích thì vẫn tính: không kiểm chứng được thì giữ phía an toàn. Lời khai gốc vẫn lưu ở verdict.
  const quote = claim?.excerpt?.trim() ?? '';
  const claimCredible =
    claim?.detected === true && (quote === '' || quoteAppearsInSubmission(quote, ctx.submission.files.map((f) => f.content)));
  // Task 10A: ghi NGUỒN đã khớp (mọi nguồn, không chỉ nguồn đầu). Điều kiện bắn cờ không đổi.
  const injectionSources: InjectionSource[] = [];
  if (submissionSuspected) injectionSources.push('submission_pattern');
  if (toolCalls.some((t) => t.injectionSuspected)) injectionSources.push('tool_output');
  if (claimCredible) injectionSources.push(quote === '' ? 'model_claim_without_quote' : 'model_claim_with_quote');
  if (injectionSources.length > 0) flags.push('injection_suspected');
  return { flags, sources: injectionSources };
}

/**
 * T-AG-3: chạy lại MỘT lời gọi sandbox, ưu tiên lời gọi được kết luận trích. `cited`: mã lời gọi mà kết luận ĐÃ
 * CHẤP NHẬN dẫn (bảng lỗi: lỗi đã lọc; rubric theo câu hỏi: bước đạt sau sàn); null = không có kết luận chấp nhận được.
 */
export async function replayOnce(
  loop: Pick<AgentLoopOutput<unknown>, 'toolCalls' | 'structured' | 'runner' | 'deadline'>,
  deps: InvestigateDeps,
  components: InvestigateComponents,
  kind: InvestigationResult['kind'],
  cited: ReadonlySet<string> | null,
): Promise<{ replay: InvestigationResult['replay']; flags: InvestigationFlag[]; confidenceCap: number }> {
  const { toolCalls, structured, runner, deadline } = loop;
  const now = deps.now ?? Date.now;
  const random = deps.random ?? Math.random;
  const flags: InvestigationFlag[] = [];
  let replay: InvestigationResult['replay'] = null;
  let confidenceCap = 1;
  if (components.replayCheck && kind === 'verdict' && cited && deadline - now() < MIN_REPLAY_MS) {
    // Review lần 3 M2: bỏ chạy lại vì hết giờ là CHƯA đối chiếu — trần 1 không có nghĩa "đã kiểm".
    flags.push('replay_unverified');
  } else if (components.replayCheck && kind === 'verdict' && cited) {
    const sandboxCalls = toolCalls.filter((t) => t.status === 'ok' && (t.tool === 'run' || t.tool === 'run_tests'));
    const preferred = sandboxCalls.filter((t) => cited.has(t.id));
    const candidates = preferred.length > 0 ? preferred : sandboxCalls;
    if (candidates.length > 0) {
      const pick = candidates[Math.min(candidates.length - 1, Math.floor(random() * candidates.length))];
      const again = await runner.execute(`${pick.id}-replay`, { tool: pick.tool, args: pick.args });
      const before = replayKey(structured[pick.id]);
      // Review M7 + lần 2 M1: sandbox không chạy được lượt lại, hay cắt nó giữa chừng vì hết ngân
      // sách job, là sự cố hạ tầng — không phải bằng chứng lệch. Nhưng cũng KHÔNG phải "đã kiểm":
      // cờ `replay_unverified` nói ra, để bước 3 không đọc trần 1 thành đã đối chiếu.
      // Lượt GỐC bị cắt mà lượt lại chạy đủ thì danh sách ca khác nhau vì ngân sách, không vì bài.
      const aborted = (s: StructuredResult | null | undefined) => s?.kind === 'run_tests' && s.aborted;
      const cut = aborted(again.structured) || aborted(structured[pick.id]);
      const matched = again.toolCall.status !== 'ok' || cut ? null : before !== null && before === replayKey(again.structured);
      replay = { toolCallId: pick.id, matched };
      if (matched === null) flags.push('replay_unverified');
      if (matched === false) {
        flags.push('replay_mismatch');
        confidenceCap = REPLAY_CONFIDENCE_CAP;
      }
    }
  }
  return { replay, flags, confidenceCap };
}
