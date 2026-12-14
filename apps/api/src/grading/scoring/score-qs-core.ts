import { decideQs, QsDecisionInput } from '../decision/decide-qs';
import type { QsApproach } from '../qs/qs.types';
import type { ScoreBreakdown, ScoreCoreOutput } from './score-core';
import type { StoredInvestigation } from './stored-investigation';

export interface QsScoreCoreInput {
  stored: StoredInvestigation;
  /** Rubric ĐÃ GHIM của kết quả, theo `sort_order` — không phải danh sách tiêu chí phẳng của rubric chung. */
  approaches: QsApproach[];
  bundleCases: { name: string; group: string }[];
  rulerTrust?: QsDecisionInput['rulerTrust'];
}

/**
 * Điểm của rubric theo câu hỏi trên hồ sơ đã lưu, cùng khuôn `ScoreCoreOutput` với `computeScore` để nơi ghi
 * `score_computation` không phải rẽ nhánh. Không đọc DB, bảng giá, luật hay cầu dao; không nhận danh sách tiêu chí
 * phẳng (`ctx.rubric`): M là tổng cao nhất giữa các cách giải. `errors`, `perCriterion`, `errorFlags`,
 * `mismatchedRules`, `notConsidered` là mảng rỗng để nơi đọc cũ không vỡ.
 *
 * `ck_score_computation_below_floor`: dưới sàn thì `scoreHundredths` null và `breakdown.ungradable` khác null, không
 * có `qs`; có điểm thì `breakdown.ungradable` null và có `qs`.
 */
export function computeQsScore(input: QsScoreCoreInput): ScoreCoreOutput {
  const decision = decideQs({
    result: input.stored.result,
    qs: input.stored.qs,
    approaches: input.approaches,
    bundle: { cases: input.bundleCases },
    modelCeiling: input.stored.modelCeiling,
    rulerTrust: input.rulerTrust,
  });
  const common: Omit<ScoreBreakdown, 'ungradable' | 'qs'> = {
    errors: [],
    perCriterion: [],
    caseFlags: decision.caseFlags,
    errorFlags: [],
    confidence: decision.confidence,
    mismatchedRules: [],
    notConsidered: [],
  };
  if (decision.outcome === 'ungradable') {
    return {
      outcome: 'ungradable',
      ungradable: decision.ungradable,
      scoreHundredths: null,
      breakdown: { ...common, ungradable: decision.ungradable },
    };
  }
  return {
    outcome: decision.outcome,
    ungradable: null,
    scoreHundredths: decision.scoreHundredths,
    // `decideQs` luôn trả breakdown khi có điểm.
    breakdown: { ...common, ungradable: null, qs: decision.breakdown! },
  };
}
