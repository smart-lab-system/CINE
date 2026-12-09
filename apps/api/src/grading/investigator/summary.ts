import type { QsEvidenceKind, QsInvestigation, QsStepRejectReason } from '../qs/investigation-types';
import type { QsApproach, StepVerdict } from '../qs/qs.types';
import { RuleEntry, StopReason, StructuredResult, ToolCall, Verdict } from './types';

const STOP_LABEL: Record<StopReason, string> = {
  verdict: 'agent đã kết luận',
  max_tool_calls: 'chạm trần số lời gọi công cụ',
  max_wall: 'chạm trần thời gian',
  max_tokens: 'chạm trần token',
  max_rounds: 'chạm trần số vòng',
  stalled: 'agent treo (2 vòng, 0 lời gọi công cụ thành công)',
  blocked_repeatedly: 'bị chặn trùng 3 lần liên tiếp',
  models_exhausted: 'mọi bậc model đều hỏng',
  invalid_program: 'bài nộp hay gói test không gửi được sang sandbox',
  empty_submission: 'bài nộp không có dòng mã nào',
  unsupported_harness: 'rubric theo câu hỏi chưa hỗ trợ bộ chấm gọi hàm của bài (Java)',
};

function describeRunTests(t: ToolCall, s: Extract<StructuredResult, { kind: 'run_tests' }>): string {
  const scope = typeof t.args.group === 'string' ? `nhóm ${t.args.group}` : 'mọi nhóm';
  if (s.compile && !s.compile.ok) return `- ${t.id} run_tests (${scope}): biên dịch lỗi`;
  const byGroup = new Map<string, { pass: number; total: number }>();
  for (const c of s.cases) {
    const key = c.group ?? '(không nhóm)';
    const e = byGroup.get(key) ?? { pass: 0, total: 0 };
    e.total++;
    if (c.status === 'pass') e.pass++;
    byGroup.set(key, e);
  }
  const pass = s.cases.filter((c) => c.status === 'pass').length;
  const failed = [...byGroup].filter(([, e]) => e.pass < e.total).map(([g, e]) => `${g} ${e.pass}/${e.total}`);
  return (
    `- ${t.id} run_tests (${scope}): ${pass}/${s.cases.length} ca đạt` +
    (failed.length ? ` — trượt: ${failed.join(', ')}` : '') +
    (s.aborted ? ' (dừng giữa chừng vì hết ngân sách của job)' : '')
  );
}

/**
 * Phần liệt kê lời gọi của tóm tắt: dòng đếm, rồi một dòng cho mỗi lời gọi. DÙNG CHUNG cho đường bảng lỗi
 * (`renderSummary`) và rubric theo câu hỏi (`renderQsSummary`) — cả hai đếm từ cùng lời gọi thật.
 */
export function renderCallLines(
  toolCalls: ToolCall[],
  structured: Record<string, StructuredResult>,
  stopReason: StopReason,
): string[] {
  const counts = new Map<string, number>();
  for (const t of toolCalls) counts.set(t.tool, (counts.get(t.tool) ?? 0) + 1);

  const breakdown = counts.size ? ` (${[...counts].map(([k, v]) => `${v} ${k}`).join(', ')})` : '';
  const lines = [`Đã gọi ${toolCalls.length} công cụ${breakdown} · dừng vì ${STOP_LABEL[stopReason]}.`];
  for (const t of toolCalls) {
    if (t.status !== 'ok') {
      lines.push(`- ${t.id} ${t.tool}: ${t.status}`);
      continue;
    }
    const s = t.structuredRef ? structured[t.structuredRef] : undefined;
    if (s?.kind === 'run_tests') lines.push(describeRunTests(t, s));
    if (s?.kind === 'run') {
      lines.push(`- ${t.id} run: ${s.compile && !s.compile.ok ? 'biên dịch lỗi' : `kết cục ${s.status}`}`);
    }
  }
  return lines;
}

/**
 * Đoạn văn giảng viên đọc ở màn lịch sử — render bằng CODE từ lời gọi thật (§5.1). Model
 * chỉ sinh verdict có cấu trúc; `note` và mô tả luật còn thiếu của nó không bao giờ đi
 * thẳng ra đây, vì mọi lớp chống bịa kiểm verdict, không kiểm LỜI KỂ.
 */
export function renderSummary(input: {
  toolCalls: ToolCall[];
  structured: Record<string, StructuredResult>;
  verdict: Verdict | null;
  rules: RuleEntry[];
  stopReason: StopReason;
}): string {
  const { toolCalls, structured, verdict, rules, stopReason } = input;
  const titles = new Map(rules.map((r) => [r.ruleKey, r.title]));
  const lines = renderCallLines(toolCalls, structured, stopReason);
  if (!verdict) {
    lines.push('Không có kết luận.');
  } else if (verdict.errors.length === 0) {
    lines.push('Không kết luận lỗi nào.');
  } else {
    lines.push('Lỗi kết luận:');
    for (const e of verdict.errors) {
      lines.push(
        `- ${e.ruleKey} — ${titles.get(e.ruleKey) ?? '(không có trong bảng)'} (bằng chứng: ${e.toolCallIds.join(', ')})`,
      );
    }
  }
  if (verdict && verdict.missingRules.length > 0) {
    lines.push(`Luật còn thiếu do agent báo: ${verdict.missingRules.length}.`);
  }
  return lines.join('\n');
}

const STEP_VERDICT_LABEL: Record<StepVerdict, string> = { met: 'đạt', partially_met: 'đạt một phần', not_met: 'chưa đạt' };
const EVIDENCE_LABEL: Record<Exclude<QsEvidenceKind, 'none'>, string> = {
  executed: 'bằng chứng chạy mã',
  static: 'bằng chứng đọc mã',
};
const STEP_REJECT_LABEL: Record<QsStepRejectReason, string> = {
  unknown_step: 'bước không thuộc cách giải',
  fabricated_tool_call: 'dẫn mã lời gọi không có thật',
  no_valid_tool_call: 'không dẫn lời gọi thành công nào',
};

/**
 * Tóm tắt của rubric theo câu hỏi: cùng phần liệt kê lời gọi với `renderSummary`, rồi từng cách giải đã xác minh, từng
 * bước (kể cả bước agent không nêu), loại bằng chứng, số bước và cách giải bị từ chối. Như `renderSummary`: chữ của
 * model (ghi chú, lý do chọn, khoá lạ) KHÔNG đi ra đây — chỉ khoá và mô tả của RUBRIC, nhãn do code đặt, mã lời gọi do
 * harness cấp. Nhãn "bị từ chối" của một bước lấy từ `rejected` của bản ghi; số bước bị từ chối đếm theo cặp
 * (cách giải, bước) khác nhau, không theo mục báo cáo — một bước có thể có hai mục.
 */
export function renderQsSummary(input: {
  toolCalls: ToolCall[];
  structured: Record<string, StructuredResult>;
  /** null = không có kết luận chấm được (ungradable). */
  qs: Pick<QsInvestigation, 'approaches' | 'rejectedApproaches' | 'rejectedSteps'> | null;
  /** Rubric đã ghim: tên cách giải và mô tả bước. */
  rubric: QsApproach[];
  stopReason: StopReason;
}): string {
  const { toolCalls, structured, qs, rubric, stopReason } = input;
  const lines = renderCallLines(toolCalls, structured, stopReason);
  if (!qs) {
    lines.push('Không có kết luận.');
    return lines.join('\n');
  }
  const byKey = new Map(rubric.map((a) => [a.key, a]));
  if (qs.approaches.length === 0) lines.push('Không cách giải nào được xác minh.');
  for (const a of qs.approaches) {
    const approach = byKey.get(a.approachKey);
    const steps = approach?.steps ?? [];
    const descriptions = new Map(steps.map((s) => [s.key, s.description]));
    const earned = a.steps.filter((s) => s.verdict !== 'not_met').length;
    lines.push(
      `Cách giải "${approach?.name ?? '(không có trong rubric)'}" (${a.approachKey}): ` +
        `${earned}/${Math.max(steps.length, a.steps.length)} bước có điểm.`,
    );
    for (const s of a.steps) {
      const evidence = s.evidenceKind === 'none' ? '' : ` · ${EVIDENCE_LABEL[s.evidenceKind]} (${s.toolCallIds.join(', ')})`;
      const rejected = s.rejected ? ` · bị từ chối (${STEP_REJECT_LABEL[s.rejected]})` : '';
      lines.push(
        `- ${s.stepKey} — ${descriptions.get(s.stepKey) ?? '(không có trong rubric)'}: ${STEP_VERDICT_LABEL[s.verdict]}${evidence}${rejected}`,
      );
    }
    const mentioned = new Set(a.steps.map((s) => s.stepKey));
    for (const s of steps) {
      if (!mentioned.has(s.key)) lines.push(`- ${s.key} — ${s.description}: ${STEP_VERDICT_LABEL.not_met} · agent không nêu`);
    }
  }
  const rejectedSteps = new Set(qs.rejectedSteps.map((r) => JSON.stringify([r.approachKey, r.stepKey]))).size;
  if (rejectedSteps > 0) lines.push(`Bước bị từ chối: ${rejectedSteps}.`);
  if (qs.rejectedApproaches.length > 0) lines.push(`Cách giải bị từ chối: ${qs.rejectedApproaches.length}.`);
  return lines.join('\n');
}
