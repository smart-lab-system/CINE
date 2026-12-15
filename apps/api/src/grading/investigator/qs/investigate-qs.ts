import type { QsInvestigation } from '../../qs/investigation-types';
import {
  AgentMode, ALL_COMPONENTS, floorOf, injectionOf, InvestigateComponents, InvestigateDeps, investigationPrologue, replayOnce,
  runAgentLoop,
} from '../agent-loop';
import { invalidProgram, investigationRecord } from '../result-shape';
import { renderQsSummary } from '../summary';
import { InvestigationContext, InvestigationFlag, InvestigationResult, QsContext, StopReason } from '../types';
import { floorQsVerdict } from './evidence-floor';
import { parseQsReply, QS_REPLY_JSON_SCHEMA, qsInitialUserMessage, QsRawVerdict, qsSystemPromptFor } from './protocol';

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
function qsMode(ctx: InvestigationContext): AgentMode<QsRawVerdict> {
  return {
    system: qsSystemPromptFor(ctx),
    schemaName: 'qs_investigator_turn',
    schema: QS_REPLY_JSON_SCHEMA,
    parse: parseQsReply,
    opening: qsInitialUserMessage,
  };
}

/**
 * R-S (chặn hợp nhất spec B + spec C): bài Java chạy bằng bộ gọi hàm, mà lời nhắc QS chưa có đoạn nối Java như
 * `systemPromptFor` của đường bảng lỗi — agent sẽ gọi `run`/`run_tests` sai khuôn đối số. Đóng phía an toàn: không gọi
 * model, không gửi job, về giảng viên.
 */
export const QS_JAVA_UNSUPPORTED_REASON =
  'rubric theo câu hỏi chưa hỗ trợ bộ chấm Java (bài chạy bằng bộ gọi hàm) — không gọi agent, không chạy job nào';

/**
 * Vòng điều tra của rubric theo câu hỏi (spec B §5.1–§5.4): agent xác minh từng bước của tối đa hai cách giải. Cùng
 * mở đầu, vòng lặp, công cụ, ngân sách, sàn ungradable, cờ chèn lệnh, kiểm phát lại và khuôn kết quả với đường bảng lỗi
 * (`agent-loop.ts`, `result-shape.ts`); chỉ chế độ (`QS_MODE`) và sàn bằng chứng theo bước (`floorQsVerdict`) là riêng.
 * Thuần như `investigate()`: không đọc DB, không ghi gì, không gọi lăng kính. Mã `tc-N` do harness cấp; mọi con số
 * điểm do `scoreQsInvestigation` tính về sau, không ở đây.
 */
export async function investigateQs(
  ctx: InvestigationContext & { qs: QsContext },
  deps: InvestigateDeps,
  components: InvestigateComponents = ALL_COMPONENTS,
): Promise<QsInvestigateOutput> {
  const { now, started, submissionSuspected, invalid } = investigationPrologue(ctx, deps);
  const summarizeEarly = (stopReason: StopReason) =>
    renderQsSummary({ toolCalls: [], structured: {}, qs: null, rubric: ctx.qs.approaches, stopReason });
  if (invalid) return { result: invalidProgram(ctx, invalid, submissionSuspected, summarizeEarly), qs: null };
  if (ctx.harness) {
    // Cùng khuôn "dừng trước lời gọi model đầu tiên" với `invalidProgram`, nhưng lý do dừng riêng (`unsupported_harness`):
    // nhãn của `invalid_program` nói bài không gửi được sang sandbox, sai với bài Java (ghi nợ R-S, task 8).
    const stopReason: StopReason = 'unsupported_harness';
    const unsupported = invalidProgram(
      ctx,
      { class: 'system', reason: QS_JAVA_UNSUPPORTED_REASON },
      submissionSuspected,
      () => summarizeEarly(stopReason),
    );
    return {
      result: { ...unsupported, investigation: { ...unsupported.investigation, budget: { ...unsupported.investigation.budget, stopReason } } },
      qs: null,
    };
  }
  const elapsed = () => now() - started;
  const loop = await runAgentLoop(ctx, deps, components, qsMode(ctx), started);
  const { verdict: raw, stop, toolCalls, structured } = loop;

  // Sàn bằng chứng theo bước (§5.4): lời khẳng định của model đối chiếu với lời gọi THẬT của harness.
  const floored = raw ? floorQsVerdict(raw, ctx.qs.approaches, toolCalls) : null;

  // Sàn chung trước, cùng thứ tự với đường bảng lỗi; rồi sàn riêng của QS: không cách giải nào qua sàn bằng chứng thì
  // không có bước nào để chấm — ungradable lớp system, không phải điểm 0 bịa (Review Focus 5). Cách giải có thể rơi vì
  // khoá lạ, nêu trùng, hay bị đẩy ra bởi trần hai cách (khoá lạ chiếm chỗ) — lý do không giả định là "lạ".
  const floor = floorOf(ctx, loop, raw);
  let kind = floor.kind;
  let ungradable = floor.ungradable;
  if (kind === 'verdict' && floored && floored.approaches.length === 0) {
    kind = 'ungradable';
    ungradable = {
      class: 'system',
      reason:
        `không cách giải nào qua sàn bằng chứng (${floored.rejectedApproaches.length} mục bị từ chối) — ` +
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
      // `elapsed()` đọc ở đây: SAU kiểm phát lại và sau tóm tắt, như đường bảng lỗi.
      ...investigationRecord(ctx, loop, stop, elapsed()),
    },
    qs,
  };
}
