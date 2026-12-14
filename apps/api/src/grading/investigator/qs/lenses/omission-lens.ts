import type { QsInvestigation } from '../../../qs/investigation-types';
import type { QsApproach, QsStep, StepVerdict } from '../../../qs/qs.types';
import type { CaseLensNote } from '../../challenge';
import { LensDeps, runLensLoop } from '../../lens-loop';
import { clampNote, lensArgsFor } from '../../lens-protocol';
import { CASE_NOTE_RULE, CHALLENGER_FRAME, LENS_PROTOCOL_HELP } from '../../lenses/frame';
import type { InvestigationContext, ToolCall } from '../../types';
import type { UsageSink } from '../../usage-sink';
import type { QsCaseLens } from '../challenge-phase';
import { parseQsOmissionReply, QS_LENS_INCONCLUSIVE, QS_OMISSION_JSON_SCHEMA } from '../lens-protocol';

const SYSTEM_PROMPT = [
  'Bạn là lăng kính "Bỏ sót" của một hệ thống phản biện việc chấm bài lập trình theo rubric theo câu hỏi.',
  CHALLENGER_FRAME,
  '',
  'Bạn nhận đề bài, buoc-cham.md (các cách giải và bước chấm), các cách giải agent chấm đã chọn để xác minh, và danh',
  'sách các BƯỚC đang được tính CHƯA ĐẠT — không phải lý lẽ của agent chấm. Việc của bạn: tự gọi công cụ (đọc bài, chạy',
  'thử) rồi xét TỪNG bước trong danh sách đó xem bài thực ra có làm được bước đó không.',
  '',
  LENS_PROTOCOL_HELP,
  '',
  'Kết luận: {"action":"final","calls":[],"conclusion":{"steps":[{"stepKey":"…","verdict":"achieved"}],"note":"…"}}.',
  '- "steps": MỖI bước trong danh sách "đang được tính CHƯA ĐẠT" đúng một mục, "stepKey" chép đúng từ danh sách.',
  '  "verdict" là "achieved" (bài thực ra làm được bước đó, bạn đã tự kiểm bằng công cụ), "not_achieved" (bài không làm',
  '  được) hoặc "unsure" (không kiểm được).',
  '- Không ghi bước đang được tính đạt hay bước không có trong danh sách.',
  CASE_NOTE_RULE,
  'Một bước chỉ tính là bỏ sót khi bạn đã tự kiểm bằng ít nhất một lời gọi công cụ THÀNH CÔNG.',
].join('\n');

interface Standing {
  approach: QsApproach;
  step: QsStep;
  verdict: StepVerdict;
}

/**
 * Mọi bước của các cách giải đã xác minh, theo thứ tự hồ sơ rồi thứ tự rubric, với verdict sau sàn bằng chứng. Bước agent
 * không nêu tính là chưa đạt (spec 5.4), cũng như bước bị từ chối.
 */
function standings(rubric: QsApproach[], qs: QsInvestigation): Standing[] {
  const seen = new Set<string>();
  const out: Standing[] = [];
  for (const record of qs.approaches) {
    const approach = rubric.find((a) => a.key === record.approachKey);
    if (!approach || seen.has(approach.key)) continue;
    seen.add(approach.key);
    for (const step of approach.steps) {
      const rec = record.steps.find((s) => s.stepKey === step.key);
      out.push({ approach, step, verdict: rec && rec.rejected === undefined ? rec.verdict : 'not_met' });
    }
  }
  return out;
}

/** Tên bước cho chữ giảng viên đọc: mô tả trong rubric, không khoá nội bộ. */
const label = (s: Standing) => `bước "${s.step.description}" (cách giải "${s.approach.name}")`;
const VERDICT_TEXT: Record<StepVerdict, string> = { met: 'đạt', partially_met: 'đạt một phần', not_met: 'chưa đạt' };

/**
 * "Bỏ sót" theo bước (spec B §5.7), đổi chiều so với đường bảng lỗi: kiểm các bước đang được tính CHƯA ĐẠT (`not_met`
 * sau sàn bằng chứng, kể cả bước agent không nêu) của các cách giải đã xác minh, xem bài thực ra có làm được không. Bước
 * đạt một phần không vào bảng kiểm. Chỉ gắn cờ (`challenge_suspected`), không đổi điểm. Model trả một BẢNG KIỂM theo
 * `stepKey`; code đối chiếu với các bước đang chưa đạt rồi mới quyết cờ, và hạ cờ về false khi lăng kính không có lấy
 * một lời gọi công cụ thành công.
 */
export class QsOmissionLens implements QsCaseLens {
  readonly name = 'bo_sot';
  constructor(private readonly deps: LensDeps) {}

  async review(ctx: InvestigationContext, qs: QsInvestigation, _toolCalls: ToolCall[], usage?: UsageSink, deadline?: number): Promise<CaseLensNote> {
    if (!ctx.qs) {
      return { lens: this.name, suspected: false, concluded: false, note: 'ngữ cảnh không có rubric theo câu hỏi — không xét được bỏ sót' };
    }
    const all = standings(ctx.qs.approaches, qs);
    const open = all.filter((s) => s.verdict === 'not_met');
    const counted = all.filter((s) => s.verdict !== 'not_met');
    if (open.length === 0) {
      return { lens: this.name, suspected: false, concluded: true, note: 'mọi bước của các cách giải đã xác minh đều được tính đạt — không còn bước nào để xét bỏ sót' };
    }
    const names = [...new Set(all.map((s) => s.approach))].map((a) => `${a.name} (${a.key})`);
    const userMessage = [
      `Cách giải agent chấm đã chọn để xác minh: ${names.join('; ')}`,
      `Bước đang được tính ĐẠT (không cần xét): ${counted.map((s) => `${s.step.key} (${s.step.description}) — ${VERDICT_TEXT[s.verdict]}`).join('; ') || '(không có)'}`,
      `Bước đang được tính CHƯA ĐẠT — xét TỪNG bước: ${open.map((s) => `${s.step.key} (${s.step.description}; cách giải "${s.approach.name}")`).join('; ')}`,
      'Tự kiểm bằng công cụ của chính bạn, rồi trả bảng kiểm cho đủ các bước trên.',
    ].join('\n');
    const r = await runLensLoop(
      ctx,
      this.name,
      SYSTEM_PROMPT,
      userMessage,
      QS_OMISSION_JSON_SCHEMA,
      parseQsOmissionReply,
      lensArgsFor as never,
      (reply) => (reply.action === 'final' ? reply.conclusion : null),
      this.deps,
      usage,
      { deadline },
    );
    // Chi tiết (bad_output, hết bậc, hết giờ) đã được `runLensLoop` ghi vào logger.warn; ghi chú giảng viên đọc chỉ là câu an toàn.
    if (!r.conclusion) return { lens: this.name, suspected: false, concluded: false, note: QS_LENS_INCONCLUSIVE };

    const answered = new Set(r.conclusion.steps.map((s) => s.stepKey));
    const achieved = new Set(r.conclusion.steps.filter((s) => s.verdict === 'achieved').map((s) => s.stepKey));
    const missed = open.filter((s) => achieved.has(s.step.key));
    const unanswered = open.filter((s) => !answered.has(s.step.key));
    const tail = unanswered.length > 0 ? ` (chưa xét: ${unanswered.map(label).join('; ')})` : '';

    if (missed.length === 0) return { lens: this.name, suspected: false, concluded: true, note: clampNote(`${r.conclusion.note}${tail}`) };
    // Không có lấy một lời gọi công cụ thành công thì đó là cảm giác, không phải phát hiện (W4 của đường bảng lỗi).
    if (!r.toolCalls.some((t) => t.status === 'ok')) {
      return { lens: this.name, suspected: false, concluded: true, note: clampNote(`(chưa tự kiểm được) ${r.conclusion.note}${tail}`) };
    }
    return { lens: this.name, suspected: true, concluded: true, note: clampNote(`Có thể bỏ sót: ${missed.map(label).join('; ')}. ${r.conclusion.note}${tail}`) };
  }
}
