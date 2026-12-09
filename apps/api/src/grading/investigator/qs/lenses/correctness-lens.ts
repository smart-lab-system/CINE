import { LensDeps, runLensLoop } from '../../lens-loop';
import { lensArgsFor, parsePerErrorReply } from '../../lens-protocol';
import { QS_LENS_INCONCLUSIVE, QS_STEP_CHALLENGE_JSON_SCHEMA } from '../lens-protocol';
import { CHALLENGER_FRAME, LENS_PROTOCOL_HELP } from '../../lenses/frame';
import type { ToolCall } from '../../types';
import type { QsStepChallengeInput, QsStepChallenger } from '../challenge-phase';

const SYSTEM_PROMPT = [
  'Bạn là lăng kính "Tính đúng" của một hệ thống phản biện việc chấm bài lập trình theo rubric theo câu hỏi.',
  CHALLENGER_FRAME,
  '',
  'Bạn nhận MỘT BƯỚC của checklist chấm (step_key trong buoc-cham.md) mà agent chấm đã khẳng định bài làm được',
  '(đạt hoặc đạt một phần), cùng đề bài và buoc-cham.md trong workspace — nhưng KHÔNG nhận lý lẽ agent chấm đã dùng.',
  'Việc của bạn: tự gọi lại công cụ (run, run_tests, read_file, list_files) để kiểm xem bài CÓ THẬT làm được bước đó không.',
  '',
  LENS_PROTOCOL_HELP,
  '',
  'Kết luận: {"action":"final","calls":[],"conclusion":{"status":"confirmed"|"refuted","toolCallIds":["tinh_dung-tc-N"],"reason":"…"}}.',
  '"confirmed" nghĩa là bạn tự kiểm và thấy bài làm được bước đó. "refuted" nghĩa là bạn tự kiểm và thấy bài KHÔNG làm',
  'được bước đó, kể cả một phần — không phải "tôi nghĩ có thể sai". "reason" là một hai câu nêu điều bạn đã thấy.',
  'Bằng chứng: tin nhắn nêu loại bằng chứng gốc của bước. Bước có bằng chứng CHẠY MÃ thì bạn phải tự chạy (run hoặc',
  'run_tests). Bước CẤU TRÚC (ví dụ "khởi tạo biến") có bằng chứng ĐỌC MÃ thì tự đọc file bằng read_file là đủ, vì chạy',
  'mã không chứng minh được cấu trúc. Dù kết luận "confirmed" hay "refuted", nếu không kèm ít nhất một lời gọi đúng loại',
  'đó THÀNH CÔNG của chính bạn, hệ thống sẽ bỏ qua kết luận đó, dù bạn viết gì trong toolCallIds.',
].join('\n');

const runs = (t: ToolCall) => t.tool === 'run' || t.tool === 'run_tests';

/**
 * "Tính đúng" theo bước (spec B §5.7): bước agent chấm khẳng định đạt có thật không, kiểm bằng lời gọi CỦA CHÍNH lăng
 * kính trên workspace riêng (có `buoc-cham.md`).
 *
 * Quy tắc bằng chứng (diễn giải spec 5.7, "Điểm lệch" 4 của kế hoạch): kết luận — `confirmed` lẫn `refuted` — chỉ được
 * tin khi lăng kính có ít nhất một lời gọi `ok` của chính nó, đúng loại: bằng chứng gốc `executed` đòi `run`/`run_tests`
 * (`none` cũng vậy, phía chặt, dù sàn bằng chứng không bao giờ đưa bước như thế tới đây); bằng chứng gốc `static` (bước
 * cấu trúc) chấp `read_file` hoặc một lần chạy — không
 * chấp `list_files` suông, vì liệt kê thư mục không phải đọc mã. Không đủ → NÉM, như `correctness-lens.ts`, để pha phản
 * biện ghi `unverified`. Mức trừ (`SeverityLens`) không dùng cho rubric theo câu hỏi.
 *
 * Lỗi ném ra là lý do giảng viên đọc (cờ `challenge_incomplete`): không chứa tên trạng thái hay loại bằng chứng.
 */
export class QsCorrectnessLens implements QsStepChallenger {
  readonly name = 'tinh_dung';
  constructor(private readonly deps: LensDeps) {}

  async review(i: QsStepChallengeInput): Promise<{ status: 'confirmed' | 'refuted'; toolCallIds: string[]; reason?: string }> {
    const structural = i.evidenceKind === 'static';
    const userMessage = [
      `Cách giải: ${i.approach.name} (${i.approach.key})`,
      `Bước cần kiểm: ${i.step.key} — ${i.step.description}`,
      `Agent chấm khẳng định: ${i.claimed === 'partially_met' ? 'đạt một phần' : 'đạt'}`,
      structural
        ? 'Loại bằng chứng gốc: đọc mã (bước cấu trúc) — tự đọc file bằng read_file là đủ.'
        : 'Loại bằng chứng gốc: chạy mã — bạn phải tự chạy run hoặc run_tests.',
      `Mã bằng chứng gốc của agent chấm (đọc để biết công cụ nào từng chạy, KHÔNG được trích lại): ${i.evidence.map((t) => t.id).join(', ') || '(không có)'}`,
      'Hãy tự kiểm bằng công cụ của chính bạn.',
    ].join('\n');
    const r = await runLensLoop(
      i.ctx,
      this.name,
      SYSTEM_PROMPT,
      userMessage,
      QS_STEP_CHALLENGE_JSON_SCHEMA,
      parsePerErrorReply,
      lensArgsFor as never,
      (reply) => (reply.action === 'final' ? reply.conclusion : null),
      this.deps,
      i.usage,
      { deadline: i.deadline },
    );
    // Chi tiết (bad_output, hết bậc, hết giờ) đã được `runLensLoop` ghi vào logger.warn; giảng viên chỉ đọc câu an toàn.
    if (!r.conclusion) throw new Error(QS_LENS_INCONCLUSIVE);
    const verb = r.conclusion.status === 'confirmed' ? 'xác nhận' : 'bác';
    const qualifies = structural ? (t: ToolCall) => t.tool === 'read_file' || runs(t) : runs;
    const qualifying = r.toolCalls.filter((t) => t.status === 'ok' && qualifies(t));
    if (qualifying.length === 0) {
      throw new Error(
        structural
          ? `lăng kính Tính đúng ${verb} bước này mà không tự đọc mã hay chạy thử lần nào — không được tin`
          : `lăng kính Tính đúng ${verb} bước này mà không tự chạy thử lần nào — không được tin`,
      );
    }
    // Chỉ giữ mã trích dẫn là lời gọi ĐỦ CHUẨN (ok, đúng loại) CỦA CHÍNH lăng kính (fix round 2, mục 3): bước chạy mã
    // không được dẫn chứng bằng list_files của chính nó. Lọc xong mà rỗng (model trích sai, trích mã của agent chấm, trích
    // lời gọi không đủ chuẩn, hay không trích) thì dùng các lời gọi đủ chuẩn của chính nó — luôn ít nhất một mã của mình.
    const qualifyingIds = new Set(qualifying.map((t) => t.id));
    const cited = r.conclusion.toolCallIds.filter((id) => qualifyingIds.has(id));
    const toolCallIds = cited.length > 0 ? cited : qualifying.map((t) => t.id);
    return { status: r.conclusion.status, toolCallIds, ...(r.conclusion.reason === undefined ? {} : { reason: r.conclusion.reason }) };
  }
}
