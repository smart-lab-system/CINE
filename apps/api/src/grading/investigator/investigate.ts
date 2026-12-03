import { wrapSubmission } from '../harness/submission-envelope';
import {
  AgentMode, ALL_COMPONENTS, floorOf, injectionOf, InvestigateComponents, InvestigateDeps, replayOnce, runAgentLoop,
} from './agent-loop';
import { initialUserMessage, parseReply, REPLY_JSON_SCHEMA, systemPromptFor } from './protocol';
import { verifyEvidence } from './evidence';
import { renderSummary } from './summary';
import { programProblem } from './tools';
import { InvestigationContext, InvestigationFlag, InvestigationResult, StopReason, Verdict } from './types';

// Vòng lặp, sàn ungradable, cờ chèn lệnh và kiểm phát lại nằm ở `agent-loop.ts`, dùng chung với rubric theo câu hỏi.
// Xuất lại ở đây để mọi nơi đang import từ tệp này không phải đổi.
export { ALL_COMPONENTS, STALL_AFTER_MS, STALL_AFTER_ROUNDS } from './agent-loop';
export type { InvestigateComponents, InvestigateDeps } from './agent-loop';

/** Bài không gửi được sang sandbox (review M4): kết cục ungradable, 0 lời gọi model, 0 job. */
function invalidProgram(
  ctx: InvestigationContext,
  ungradable: NonNullable<InvestigationResult['ungradable']>,
  suspected: boolean,
): InvestigationResult {
  const stopReason: StopReason = ungradable.class === 'submission' ? 'empty_submission' : 'invalid_program';
  return {
    kind: 'ungradable',
    verdict: null,
    rejected: [],
    ungradable,
    flags: suspected ? ['injection_suspected'] : [],
    injectionSources: suspected ? ['submission_pattern'] : [],
    confidenceCap: 1,
    replay: null,
    summary: renderSummary({ toolCalls: [], structured: {}, verdict: null, rules: ctx.rules, stopReason }),
    investigation: {
      toolCalls: [],
      structuredResults: {},
      complexity: null,
      minimalFailingCase: null,
      approach: null,
      peerCluster: null,
      budget: { toolCalls: 0, wallMs: 0, tokens: 0, rounds: 0, forcedFinal: false, stopReason, limits: ctx.budget },
      modelsUsed: [],
      tierRotations: [],
    },
    usage: { inputTokens: 0, outputTokens: 0 },
  };
}

/** Chế độ bảng lỗi của vòng lặp chung: lời nhắc (kèm đoạn nối Java khi có harness), khuôn và tin nhắn mở đầu của agent tìm lỗi. */
function rulesMode(ctx: InvestigationContext): AgentMode<Verdict> {
  return {
    system: systemPromptFor(ctx),
    schemaName: 'investigator_turn',
    schema: REPLY_JSON_SCHEMA,
    parse: parseReply,
    opening: initialUserMessage,
  };
}

/**
 * Vòng điều tra (spec §3, §5, §7). Thuần theo nghĩa của §12.5: không đọc DB, không ghi gì,
 * không gọi phản biện — phản biện ghép BÊN NGOÀI. Không ném vì model hay sandbox hỏng:
 * mọi sự cố thành một lý do dừng ghi trong `investigation.budget`.
 */
export async function investigate(
  ctx: InvestigationContext,
  deps: InvestigateDeps,
  components: InvestigateComponents = ALL_COMPONENTS,
): Promise<InvestigationResult> {
  const now = deps.now ?? Date.now;
  const started = now();
  // Review M3: quét CẢ bài một lần, như đường một-phát — không chỉ đoạn agent chọn đọc.
  const submissionSuspected = ctx.submission.files.some((f) => wrapSubmission(f.content).injectionSuspected);
  const invalid = programProblem(ctx);
  if (invalid) return invalidProgram(ctx, invalid, submissionSuspected);
  const elapsed = () => now() - started;
  const loop = await runAgentLoop(ctx, deps, components, rulesMode(ctx), started);
  const { verdict, stop, toolCalls, structured } = loop;

  // T-AG-2: mọi lỗi phải trỏ tới một lời gọi THÀNH CÔNG có thật.
  const known = new Set(ctx.rules.map((r) => r.ruleKey));
  const allIds = new Set(toolCalls.map((t) => t.id));
  const okIds = new Set(toolCalls.filter((t) => t.status === 'ok').map((t) => t.id));
  const rejected: InvestigationResult['rejected'] = [];
  let accepted: Verdict | null = null;
  if (verdict) {
    const errors = [];
    const seen = new Set<string>();
    for (const e of verdict.errors) {
      if (!known.has(e.ruleKey)) { rejected.push({ ruleKey: e.ruleKey, reason: 'unknown_rule' }); continue; }
      if (e.toolCallIds.some((id) => !allIds.has(id))) { rejected.push({ ruleKey: e.ruleKey, reason: 'fabricated_tool_call' }); continue; }
      const evidence = e.toolCallIds.filter((id) => okIds.has(id));
      if (evidence.length === 0) { rejected.push({ ruleKey: e.ruleKey, reason: 'no_valid_tool_call' }); continue; }
      if (seen.has(e.ruleKey)) continue; // một luật một lần — điểm không trừ hai lần cho cùng luật
      seen.add(e.ruleKey);
      // E2: đoạn mã được đối chiếu với bài ở đây, không tin lời model. Đoạn không khớp vẫn giữ, chỉ đánh dấu.
      errors.push({ ...e, toolCallIds: evidence, evidence: verifyEvidence(e.evidence ?? [], ctx.submission.files) });
    }
    accepted = {
      errors,
      missingRules: verdict.missingRules.map((m) => ({ ...m, toolCallIds: m.toolCallIds.filter((id) => okIds.has(id)) })),
      injectionAttempt: verdict.injectionAttempt,
    };
  }

  const { kind, ungradable } = floorOf(ctx, loop, accepted);

  const flags: InvestigationFlag[] = [];
  if (kind === 'verdict' && stop !== 'verdict') flags.push('budget_exhausted');
  if (rejected.length > 0) flags.push('evidence_rejected');
  const injection = injectionOf(ctx, toolCalls, submissionSuspected, accepted?.injectionAttempt);
  flags.push(...injection.flags);

  // T-AG-3: chạy lại MỘT lời gọi sandbox, ưu tiên lời gọi được verdict trích.
  const cited = accepted ? new Set(accepted.errors.flatMap((e) => e.toolCallIds)) : null;
  const check = await replayOnce(loop, deps, components, kind, cited);
  flags.push(...check.flags);

  const finalVerdict = kind === 'verdict' ? accepted : null;
  return {
    kind,
    verdict: finalVerdict,
    rejected,
    ungradable,
    flags,
    injectionSources: injection.sources,
    confidenceCap: check.confidenceCap,
    replay: check.replay,
    summary: renderSummary({ toolCalls, structured, verdict: finalVerdict, rules: ctx.rules, stopReason: stop }),
    investigation: {
      toolCalls,
      structuredResults: structured,
      complexity: null,
      minimalFailingCase: null,
      approach: null,
      peerCluster: null,
      budget: {
        toolCalls: toolCalls.length,
        wallMs: elapsed(),
        tokens: loop.tokens.in + loop.tokens.out,
        rounds: loop.rounds,
        forcedFinal: loop.forcedFinal,
        stopReason: stop,
        limits: ctx.budget,
      },
      modelsUsed: loop.modelsUsed,
      tierRotations: loop.tierRotations,
    },
    usage: { inputTokens: loop.tokens.in, outputTokens: loop.tokens.out },
    usageByModel: loop.usage.snapshot(),
  };
}
