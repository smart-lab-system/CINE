import { wrapSubmission } from '../../harness/submission-envelope';
import type { QsInvestigation } from '../../qs/investigation-types';
import {
  AgentMode, ALL_COMPONENTS, floorOf, injectionOf, InvestigateComponents, InvestigateDeps, replayOnce, runAgentLoop,
} from '../agent-loop';
import { renderQsSummary } from '../summary';
import { programProblem } from '../tools';
import { InvestigationContext, InvestigationFlag, InvestigationResult, QsContext, StopReason } from '../types';
import { floorQsVerdict } from './evidence-floor';
import { parseQsReply, QS_INVESTIGATOR_SYSTEM_PROMPT, QS_REPLY_JSON_SCHEMA, qsInitialUserMessage, QsRawVerdict } from './protocol';

export interface QsInvestigateOutput {
  /**
   * Sàn, cờ, kiểm phát lại, ngân sách, tóm tắt — cùng khuôn với đường bảng lỗi. `verdict` luôn null và `rejected` luôn
   * rỗng: kết luận nằm ở `qs`, bước và cách giải bị từ chối nằm ở `qs.rejectedSteps` / `qs.rejectedApproaches`.
   */
  result: InvestigationResult;
  /** Hồ sơ từng bước sau sàn bằng chứng. null khi `result.kind = 'ungradable'`. */
  qs: QsInvestigation | null;
}

/** Chế độ QS của vòng lặp chung: chỉ lời nhắc, khuôn kết luận và tin nhắn mở đầu khác đường bảng lỗi. */
const QS_MODE: AgentMode<QsRawVerdict> = {
  system: QS_INVESTIGATOR_SYSTEM_PROMPT,
  schemaName: 'qs_investigator_turn',
  schema: QS_REPLY_JSON_SCHEMA,
  parse: parseQsReply,
  opening: qsInitialUserMessage,
};

/** Như `invalidProgram` của `investigate.ts` (review M4): ungradable trước lời gọi model đầu tiên, 0 job; tóm tắt khuôn QS. */
function invalidQsProgram(
  ctx: InvestigationContext & { qs: QsContext },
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
    summary: renderQsSummary({ toolCalls: [], structured: {}, qs: null, rubric: ctx.qs.approaches, stopReason }),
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

/**
 * Vòng điều tra của rubric theo câu hỏi (spec B §5.1–§5.4): agent xác minh từng bước của tối đa hai cách giải. Cùng
 * vòng lặp, công cụ, ngân sách, sàn ungradable, cờ chèn lệnh và kiểm phát lại với đường bảng lỗi (`agent-loop.ts`);
 * chỉ chế độ (`QS_MODE`) và sàn bằng chứng theo bước (`floorQsVerdict`) là riêng. Thuần như `investigate()`: không đọc
 * DB, không ghi gì, không gọi lăng kính. Mã `tc-N` do harness cấp; mọi con số điểm do `scoreQsInvestigation` tính về
 * sau, không ở đây.
 */
export async function investigateQs(
  ctx: InvestigationContext & { qs: QsContext },
  deps: InvestigateDeps,
  components: InvestigateComponents = ALL_COMPONENTS,
): Promise<QsInvestigateOutput> {
  const now = deps.now ?? Date.now;
  const started = now();
  // Như investigate(): quét CẢ bài một lần (review M3); bài không gửi được sang sandbox dừng trước lời gọi model (M4).
  const submissionSuspected = ctx.submission.files.some((f) => wrapSubmission(f.content).injectionSuspected);
  const invalid = programProblem(ctx);
  if (invalid) return { result: invalidQsProgram(ctx, invalid, submissionSuspected), qs: null };
  const elapsed = () => now() - started;
  const loop = await runAgentLoop(ctx, deps, components, QS_MODE, started);
  const { verdict: raw, stop, toolCalls, structured } = loop;

  // Sàn bằng chứng theo bước (§5.4): lời khẳng định của model đối chiếu với lời gọi THẬT của harness.
  const floored = raw ? floorQsVerdict(raw, ctx.qs.approaches, toolCalls) : null;

  // Sàn chung trước, cùng thứ tự với đường bảng lỗi; rồi sàn riêng của QS: không cách giải hợp lệ nào thì không có
  // bước nào để chấm — ungradable lớp system, không phải điểm 0 bịa (Review Focus 5).
  const floor = floorOf(ctx, loop, raw);
  let kind = floor.kind;
  let ungradable = floor.ungradable;
  if (kind === 'verdict' && floored && floored.approaches.length === 0) {
    kind = 'ungradable';
    ungradable = {
      class: 'system',
      reason:
        `agent không nêu cách giải nào có trong rubric (${floored.rejectedApproaches.length} cách giải bị từ chối) — ` +
        'không có bước nào để chấm, không phải bài 0 điểm',
    };
  }

  const flags: InvestigationFlag[] = [];
  if (kind === 'verdict' && stop !== 'verdict') flags.push('budget_exhausted');
  // Có MỤC báo cáo nào là đủ — kể cả khi bản ghi giữ lại của bước đó vẫn đạt (bước nêu hai lần): bảo thủ có chủ đích.
  if (floored && (floored.rejectedSteps.length > 0 || floored.rejectedApproaches.length > 0)) flags.push('evidence_rejected');
  // Lời khai chèn lệnh đọc từ kết luận THÔ: sàn bằng chứng không trả nó.
  const injection = injectionOf(ctx, toolCalls, submissionSuspected, raw?.injectionAttempt);
  flags.push(...injection.flags);

  // T-AG-3: ưu tiên chạy lại lời gọi do bước ĐẠT (sau sàn) dẫn — chính những lời gọi đang quyết điểm.
  const cited = floored
    ? new Set(floored.approaches.flatMap((a) => a.steps.filter((s) => s.verdict !== 'not_met').flatMap((s) => s.toolCallIds)))
    : null;
  const check = await replayOnce(loop, deps, components, kind, cited);
  flags.push(...check.flags);

  const qs: QsInvestigation | null =
    kind === 'verdict' && floored
      ? {
          version: 1,
          approaches: floored.approaches,
          selectionReason: floored.selectionReason,
          rejectedApproaches: floored.rejectedApproaches,
          rejectedSteps: floored.rejectedSteps,
          challenge: null,
        }
      : null;
  return {
    result: {
      kind,
      verdict: null,
      rejected: [],
      ungradable,
      flags,
      injectionSources: injection.sources,
      confidenceCap: check.confidenceCap,
      replay: check.replay,
      summary: renderQsSummary({ toolCalls, structured, qs, rubric: ctx.qs.approaches, stopReason: stop }),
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
    },
    qs,
  };
}
