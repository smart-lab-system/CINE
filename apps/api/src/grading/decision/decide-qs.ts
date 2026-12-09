import { uncoveredCases } from '../investigator/coverage';
import type { InvestigationResult } from '../investigator/types';
import type {
  QsBreakdown,
  QsBreakdownStep,
  QsInvestigation,
  QsStepChallenge,
  QsStoredChallenge,
} from '../qs/investigation-types';
import type { QsApproach } from '../qs/qs.types';
import { scaleMaxHundredths } from '../qs/score-qs';
import {
  QS_AMBIGUITY_RATIO,
  QS_APPROACH_UNVERIFIED_RATIO,
  scoreQsInvestigation,
} from '../qs/score-qs-investigation';
import type { QsInvestigationScore } from '../qs/score-qs-investigation';
import { qsConfidence } from './confidence-qs';
import { BUDGET_STOPS } from './decide';
import type { CaseFlag } from './types';

/** Cùng trần với `UNVERIFIED_CONFIDENCE_CAP` của `decide.ts`: có bước chưa được phản biện xác minh. */
const UNVERIFIED_STEP_CONFIDENCE_CAP = 0.5;

export interface QsDecisionInput {
  /** Sàn, cờ điều tra, phát lại, `confidenceCap`. `verdict` luôn null với đường QS: không đọc. */
  result: InvestigationResult;
  /** Hồ sơ từng bước; null/vắng mặt = hồ sơ cũ hay ghi thiếu → ungradable. */
  qs: QsInvestigation | null | undefined;
  /** Rubric ĐÃ GHIM của kết quả, theo `sort_order`. */
  approaches: QsApproach[];
  bundle: { cases: { name: string; group: string }[] };
  /** Trần thấp nhất của các bậc model đã trả lời — chỉ kéo được bước `static` xuống (`capOf`). */
  modelCeiling: number;
  rulerTrust?: 'teacher' | 'verified' | 'unverified' | null;
}

export interface QsDecision {
  /** KHÔNG có `auto` (D5): kết quả rubric theo câu hỏi luôn về giảng viên, hoặc dưới sàn. */
  outcome: 'flagged' | 'ungradable';
  ungradable: { class: 'system' | 'submission'; reason: string } | null;
  scoreHundredths: number | null;
  /** M: tổng cao nhất giữa mọi cách giải của rubric (K1). */
  maxHundredths: number;
  confidence: number | null;
  caseFlags: CaseFlag[];
  /** null khi ungradable. */
  breakdown: QsBreakdown | null;
}

/**
 * Quyết định của đường điều tra rubric theo câu hỏi (spec B §5.6). Thuần: không DB, không model, không sandbox —
 * gọi lại được trên hồ sơ đã lưu và ra cùng kết quả. Mọi con số điểm do `scoreQsInvestigation` (trên `scoreQs`)
 * tính, không dùng số nào của model.
 *
 * Thứ tự kiểm là luật, như `decide()`: sàn đứng trước điểm.
 *   1. cuộc điều tra `ungradable` (giữ lớp và lý do);
 *   2. gói test rỗng; 3. còn ca chưa có kết quả (`uncoveredCases`);
 *   4. thiếu hồ sơ từng bước (`qs` null/vắng mặt);
 *   5. cạn ngân sách mà điểm đạt 0 (T-FLOOR-1: không phải bài 0 điểm) — điểm đạt tính SAU sàn bằng chứng và phản biện;
 *   6. không có cách giải hợp lệ (`scoreQsInvestigation` trả null: không phải điểm 0 bịa);
 *   rồi điểm, cờ, độ tin cậy.
 *
 * Không bao giờ `auto` (D5): mọi kết quả có điểm mang cờ chính sách `qs_auto_disabled`. Không dùng
 * `criterion_without_rules`, `criterion_untouched`, `nothing_passed`, `low_confidence` của rubric chung. Độ tin cậy
 * chỉ để hiển thị.
 */
export function decideQs(input: QsDecisionInput): QsDecision {
  const { result, qs, approaches } = input;
  const maxHundredths = scaleMaxHundredths(approaches);
  const below = (ungradable: NonNullable<QsDecision['ungradable']>): QsDecision => ({
    outcome: 'ungradable',
    ungradable,
    scoreHundredths: null,
    maxHundredths,
    confidence: null,
    caseFlags: [],
    breakdown: null,
  });

  if (result.kind === 'ungradable') {
    return below(result.ungradable ?? { class: 'system', reason: 'không có kết luận' });
  }

  if (input.bundle.cases.length === 0) {
    return below({ class: 'system', reason: 'gói test rỗng — không có thước nào để chạy' });
  }
  const missing = uncoveredCases(input.bundle.cases, result.investigation.toolCalls, result.investigation.structuredResults);
  if (missing.length > 0) {
    const groups = [...new Set(missing.map((c) => c.group))].join(', ');
    return below({
      class: 'system',
      reason:
        `gói test chưa chạy đủ: ${missing.length}/${input.bundle.cases.length} ca chưa có kết quả (nhóm ${groups}) — ` +
        'bằng chứng của các bước chưa đủ để tính điểm',
    });
  }

  if (!qs) {
    return below({
      class: 'system',
      reason: 'hồ sơ điều tra thiếu dữ liệu bước của rubric theo câu hỏi (hồ sơ cũ, hay lượt chấm ghi thiếu) — không có gì để tính điểm',
    });
  }

  // Bài không biên dịch: thước đã đo, mọi bước không chạy được nên không tính điểm từ bằng chứng tĩnh (quyết định
  // 2026-12-09: điểm 0, có cờ, giảng viên duyệt). Trước đây bước tĩnh vẫn được cộng điểm.
  const compileBroken = compileBrokenOf(result.investigation);
  const scored = scoreQsInvestigation({
    approaches,
    records: qs.approaches,
    challenge: qs.challenge,
    forceNotMet: compileBroken,
  });

  // Bài không biên dịch không bị sàn ngân sách chặn: 0 điểm đến từ lần chạy đã đo xong (mọi ca đã có kết quả biên dịch
  // lỗi), không phải từ cuộc điều tra dừng giữa chừng, nên không thuộc T-FLOOR-1.
  const stop = result.investigation.budget.stopReason;
  if (!compileBroken && BUDGET_STOPS.has(stop) && (scored === null || scored.scored.earnedHundredths === 0)) {
    return below({
      class: 'system',
      reason: `cạn ngân sách (${stop}) mà không bước nào được tính điểm — không phải bài 0 điểm (T-FLOOR-1)`,
    });
  }

  if (scored === null) {
    return below({
      class: 'system',
      reason:
        'agent không nêu cách giải hợp lệ nào của rubric (cách giải lạ, hay cách giải không có bước) — ' +
        'không có gì để tính điểm, không phải bài 0 điểm',
    });
  }

  const selectedKey = scored.scored.selectedApproachKey;
  const stepChallenges = stepChallengesOf(qs.challenge, selectedKey);
  const breakdown = breakdownOf(approaches, qs, scored, stepChallenges);

  const caseFlags: CaseFlag[] = [];
  // Cùng định dạng `decide.ts`: cờ injection ghi kèm nguồn đã khớp; hồ sơ cũ không có nguồn giữ chuỗi cũ.
  for (const f of result.flags) {
    const sources = f === 'injection_suspected' ? result.injectionSources ?? [] : [];
    caseFlags.push({ code: 'investigation_flag', detail: sources.length > 0 ? `${f}:${sources.join(',')}` : f });
  }

  if (scored.ambiguous) {
    caseFlags.push({ code: 'approach_ambiguous', detail: ambiguousDetail(approaches, scored) });
  }
  if (scored.unverifiedBest) {
    caseFlags.push({ code: 'approach_unverified', detail: unverifiedDetail(approaches, scored) });
  }

  const caseNotes = qs.challenge?.caseNotes ?? [];
  const suspectedNotes = caseNotes.filter((n) => n.suspected);
  if (suspectedNotes.length > 0) {
    caseFlags.push({ code: 'challenge_suspected', detail: suspectedNotes.map((n) => `${n.lens}: ${n.note}`).join(' · ') });
  }

  // Phản biện chưa xét xong: lăng kính cấp bài không kết luận được (hồ sơ thiếu `concluded` cũng tính là chưa xét,
  // như `decide.ts`), hay bước của cách được chọn chưa được xác minh lại. Bước của cách KHÔNG được chọn không tính:
  // giữ nguyên verdict khẳng định thì nó vẫn thua, bị bác thì càng thua — không đổi được điểm.
  const unverifiedSteps = breakdown.perStep.filter((s) => s.challenge === 'unverified');
  const incomplete = [
    ...caseNotes.filter((n) => !n.concluded).map((n) => `${n.lens}: ${n.note}`),
    ...unverifiedSteps.map((s) => {
      const reasons = stepChallenges.get(s.stepKey)?.reasons ?? [];
      return `bước "${s.description}" chưa được xác minh lại${reasons.length > 0 ? ` (${reasons.join('; ')})` : ''}`;
    }),
  ];
  if (incomplete.length > 0) {
    caseFlags.push({ code: 'challenge_incomplete', detail: incomplete.join(' · ') });
  }

  if (input.rulerTrust === 'unverified') {
    caseFlags.push({ code: 'ruler_unverified', detail: 'đáp án mẫu của đề chưa được kiểm chứng bằng chạy thử' });
  }

  if (compileBroken) {
    caseFlags.push({
      code: 'qs_compile_failed',
      detail: 'bài không biên dịch được: mọi bước tính 0 điểm, bài cần giảng viên xem',
    });
  }

  // D5: cờ chính sách, luôn có — kết quả có điểm không bao giờ tự chốt ở bản đầu.
  caseFlags.push({
    code: 'qs_auto_disabled',
    detail: 'rubric theo câu hỏi chưa được tự chốt ở bản đầu — bài cần giảng viên duyệt',
  });

  let confidence = qsConfidence(breakdown.perStep, { modelCeiling: input.modelCeiling });
  if (confidence !== null) {
    confidence = Math.min(confidence, result.confidenceCap);
    if (unverifiedSteps.length > 0) confidence = Math.min(confidence, UNVERIFIED_STEP_CONFIDENCE_CAP);
  }

  return {
    outcome: 'flagged',
    ungradable: null,
    scoreHundredths: scored.scored.scoreHundredths,
    maxHundredths,
    confidence,
    caseFlags,
    breakdown,
  };
}

/**
 * Bài không biên dịch: MỌI lời gọi run_tests thành công đều báo lỗi biên dịch (thước đã đo, T-COMPILE-1). Một lần biên
 * dịch được là hạ tầng chập chờn, không phải bằng chứng về bài (predicates.ts), nên không ép 0 trong trường hợp đó.
 */
function compileBrokenOf(inv: InvestigationResult['investigation']): boolean {
  const compiles: ({ ok: boolean } | null)[] = [];
  for (const t of inv.toolCalls) {
    if (t.tool !== 'run_tests' || t.status !== 'ok') continue;
    // Lời gọi thành công mà không có báo cáo cấu trúc không chứng minh được lỗi biên dịch: tính là "không hỏng" (null).
    const s = t.structuredRef ? inv.structuredResults[t.structuredRef] : undefined;
    compiles.push(s?.kind === 'run_tests' ? s.compile : null);
  }
  return compiles.length > 0 && compiles.every((c) => c !== null && !c.ok);
}

interface StepChallenge {
  status: QsStepChallenge['status'];
  /** Lý do của các kết luận `unverified` (vì sao lăng kính không kết luận được). */
  reasons: string[];
}

/**
 * Kết luận phản biện gộp theo bước của MỘT cách giải. Cùng luật với `scoreQsInvestigation` (bước có bất kỳ `refuted`
 * nào là `not_met`) và với `mergedStatusOf` của `decide.ts`: một bác bỏ là đủ; không bác bỏ mà có xác nhận là
 * `confirmed`; chỉ khi không lăng kính nào kết luận được mới là `unverified`.
 */
function stepChallengesOf(challenge: QsStoredChallenge | null, approachKey: string): Map<string, StepChallenge> {
  const byStep = new Map<string, QsStepChallenge[]>();
  for (const c of challenge?.perStep ?? []) {
    if (c.approachKey !== approachKey) continue;
    byStep.set(c.stepKey, [...(byStep.get(c.stepKey) ?? []), c]);
  }
  const merged = new Map<string, StepChallenge>();
  for (const [stepKey, entries] of byStep) {
    const status: QsStepChallenge['status'] = entries.some((e) => e.status === 'refuted')
      ? 'refuted'
      : entries.some((e) => e.status === 'confirmed')
        ? 'confirmed'
        : 'unverified';
    const reasons = status === 'unverified' ? entries.flatMap((e) => (e.reason ? [e.reason] : [])) : [];
    merged.set(stepKey, { status, reasons });
  }
  return merged;
}

/** Khối `qs` của breakdown: số từ `scoreQsInvestigation`, hồ sơ bước từ bản ghi của agent, phản biện đã gộp. */
function breakdownOf(
  approaches: QsApproach[],
  qs: QsInvestigation,
  scored: QsInvestigationScore,
  stepChallenges: Map<string, StepChallenge>,
): QsBreakdown {
  const s = scored.scored;
  const approach = approaches.find((a) => a.key === s.selectedApproachKey)!;
  const description = new Map(approach.steps.map((step) => [step.key, step.description]));
  // Cùng cách đọc với `scoreQsInvestigation`/`scoreQs`: bản ghi đầu của cách giải; bước trùng khoá thì bản sau thắng.
  const record = qs.approaches.find((r) => r.approachKey === s.selectedApproachKey);
  const recorded = new Map((record?.steps ?? []).map((step) => [step.stepKey, step]));

  const perStep: QsBreakdownStep[] = s.perStep.map((p) => {
    const rec = recorded.get(p.stepKey);
    const challenge = stepChallenges.get(p.stepKey)?.status;
    return {
      stepKey: p.stepKey,
      description: description.get(p.stepKey) ?? '',
      maxHundredths: p.maxHundredths,
      earnedHundredths: p.earnedHundredths,
      verdict: p.verdict,
      claimedVerdict: rec?.claimedVerdict ?? null,
      mentioned: rec !== undefined,
      evidenceKind: rec?.evidenceKind ?? 'none',
      toolCallIds: rec ? [...rec.toolCallIds] : [],
      ...(rec?.rejected !== undefined ? { rejected: rec.rejected } : {}),
      ...(challenge !== undefined ? { challenge } : {}),
    };
  });

  return {
    selectedApproachKey: s.selectedApproachKey,
    selectionSource: scored.selectionSource,
    approachMaxHundredths: s.approachMaxHundredths,
    scaleMaxHundredths: s.scaleMaxHundredths,
    earnedHundredths: s.earnedHundredths,
    problemPointsHundredths: s.problemPointsHundredths,
    candidates: scored.candidates.map((c) => ({ ...c })),
    perStep,
  };
}

/** Hai cách đứng đầu theo điểm đạt; hoà thì cách đứng trước theo thứ tự rubric (sắp xếp ổn định). */
function ambiguousDetail(approaches: QsApproach[], scored: QsInvestigationScore): string {
  const [top1, top2] = [...scored.candidates].sort((a, b) => b.earnedHundredths - a.earnedHundredths);
  const gap = top1.earnedHundredths - top2.earnedHundredths;
  return (
    `hai cách giải đứng đầu sát điểm: ${scoreLine(approaches, top1)}, ${scoreLine(approaches, top2)} ` +
    `(chênh ${points(gap)} điểm, không quá ${Math.round(QS_AMBIGUITY_RATIO * 100)}% thang ${points(scored.scored.scaleMaxHundredths)} điểm)`
  );
}

function unverifiedDetail(approaches: QsApproach[], scored: QsInvestigationScore): string {
  const best = scored.candidates.find((c) => c.approachKey === scored.scored.selectedApproachKey)!;
  const verified = new Set(scored.candidates.map((c) => c.approachKey));
  const unverified = approaches.filter((a) => a.steps.length > 0 && !verified.has(a.key)).map((a) => a.name);
  return (
    `cách giải tốt nhất đã xác minh, ${scoreLine(approaches, best)}, đạt dưới ` +
    `${Math.round(QS_APPROACH_UNVERIFIED_RATIO * 100)}% điểm tối đa của nó; cách giải chưa xác minh: ${unverified.join(', ')}`
  );
}

/** "Sliding Window 5,5/7 điểm": tên cách giải (không phải khoá nội bộ), điểm đạt trên điểm tối đa của cách đó. */
function scoreLine(approaches: QsApproach[], c: QsBreakdown['candidates'][number]): string {
  const name = approaches.find((a) => a.key === c.approachKey)?.name ?? c.approachKey;
  return `${name} ${points(c.earnedHundredths)}/${points(c.approachMaxHundredths)} điểm`;
}

/** Hundredths (số nguyên không âm) viết cho giảng viên: 550 → "5,5", 525 → "5,25", 700 → "7". */
function points(hundredths: number): string {
  const whole = Math.floor(hundredths / 100);
  const frac = String(hundredths % 100).padStart(2, '0').replace(/0+$/, '');
  return frac === '' ? String(whole) : `${whole},${frac}`;
}
