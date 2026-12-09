import type { AgentLoopOutput } from './agent-loop';
import { InvestigationContext, InvestigationResult, StopReason } from './types';

/*
 * Khuôn `InvestigationResult` DÙNG CHUNG của đường bảng lỗi (`investigate.ts`) và rubric theo câu hỏi
 * (`qs/investigate-qs.ts`). Thân hàm rút nguyên văn từ `investigate.ts`; chỉ khác ở tóm tắt (mỗi chế độ một bộ render,
 * vào qua `summarize`) và `wallMs` (người gọi đọc đồng hồ, để thứ tự đọc giữ nguyên).
 */

/** Bài không gửi được sang sandbox (review M4): kết cục ungradable, 0 lời gọi model, 0 job. */
export function invalidProgram(
  ctx: InvestigationContext,
  ungradable: NonNullable<InvestigationResult['ungradable']>,
  suspected: boolean,
  summarize: (stopReason: StopReason) => string,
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
    summary: summarize(stopReason),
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
 * Hồ sơ của một cuộc điều tra đã chạy vòng lặp: lời gọi, ngân sách đã dùng, model, token. `wallMs` do người gọi đọc
 * SAU kiểm phát lại và SAU tóm tắt — đúng chỗ `investigate()` đã đọc nó trước khi tách. Trải (`...`) vào kết quả ngay
 * sau `summary` để thứ tự khoá của hồ sơ không đổi.
 */
export function investigationRecord(
  ctx: InvestigationContext,
  loop: Pick<
    AgentLoopOutput<unknown>,
    'toolCalls' | 'structured' | 'tokens' | 'rounds' | 'forcedFinal' | 'modelsUsed' | 'tierRotations' | 'usage'
  >,
  stop: StopReason,
  wallMs: number,
): Pick<InvestigationResult, 'investigation' | 'usage' | 'usageByModel'> {
  const { toolCalls, structured } = loop;
  return {
    investigation: {
      toolCalls,
      structuredResults: structured,
      complexity: null,
      minimalFailingCase: null,
      approach: null,
      peerCluster: null,
      budget: {
        toolCalls: toolCalls.length,
        wallMs,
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
