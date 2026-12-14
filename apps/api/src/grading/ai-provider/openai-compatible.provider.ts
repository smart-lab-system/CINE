import { Logger } from '@nestjs/common';
import { z } from 'zod';
import {
  AIGradingProvider,
  GradingOutcome,
  GradingRequest,
  GradingRubricCriterion,
  CriterionVerdict,
} from './ai-grading-provider';
import { SYSTEM_DELIMITER_RULE, wrapSubmission } from '../harness/submission-envelope';
import { badOutputError } from './provider-failure';
import { isDeepSeekBaseUrl, postChatJson } from './openai-chat';

/**
 * Một adapter cho MỌI endpoint nói giao thức OpenAI
 * (`POST {baseUrl}/chat/completions`).
 *
 * Hai bậc dự phòng hiện tại — qwen3.8-flash ở api.b.ai và GLM ở gateway —
 * cùng một giao thức, nên một class cấu hình bằng env phục vụ cả hai, và
 * thêm bậc thứ ba sau này là thêm ba dòng `.env` chứ không phải một file.
 *
 * VÌ SAO KHÔNG DÙNG LẠI `ClaudeGradingProvider` VỚI `baseURL` KHÁC —
 * đã thử và đã BÁC, có số đo (2026-09-15):
 *
 * api.b.ai khai `supported_endpoint_types: ["openai","anthropic"]`, và
 * `/v1/messages` kiểu Anthropic nhận hết `output_config`, `thinking:
 * adaptive`, trả usage đúng hình dạng Anthropic. Rất hấp dẫn: đổi mỗi
 * `baseURL` là xong.
 *
 * Nhưng nó NHẬN RỒI BỎ QUA. Ra prompt thù địch ("viết văn xuôi ít nhất 4
 * câu, TUYỆT ĐỐI không dùng JSON"):
 *
 *   /chat/completions + response_format strict → JSON đúng schema ✅
 *   /v1/messages      + output_config          → VĂN XUÔI        ❌
 *
 * Đi đường shim sẽ trông như chạy tốt — không lỗi, usage đúng dạng — trong
 * khi âm thầm mất guard mạnh nhất của cả thiết kế: "model không được phép
 * trả về con số nào". Schema thành đồ trang trí.
 *
 * KHÔNG dùng SDK `openai`: ta chỉ cần đúng một endpoint, và buộc phải tự
 * phân loại `error.code` nên lợi ích chính của SDK không dùng tới — trong
 * khi retry nội bộ của nó lại đá nhau với retry của BullMQ.
 */

export interface OpenAICompatibleConfig {
  /** Nhãn cho log và cho `modelUsed` — phải đủ để truy sau sáu tháng. */
  tier: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  /**
   * Trần tin cậy. Thuộc tính của PHƯƠNG PHÁP, không phải của bài làm.
   *
   * Mặc định 0.5, thấp hơn `AUTO_APPROVE_CONFIDENCE` (0.85) — nghĩa là
   * **không bài nào tự duyệt**. Có chủ ý: chưa ai đo được các model này
   * chấm tốt tới đâu, và §12 đã ghi rằng đặt model yếu ở điểm quyết định
   * sự công bằng là hướng ngược. Nâng nó lên là việc của calibration
   * (§11), không phải của một lần đoán.
   */
  ceiling: number;
}

const GraderOutputSchema = z.object({
  criterionResults: z.array(
    z.object({
      criterionId: z.string(),
      verdict: z.enum(['met', 'partially_met', 'not_met']),
      evidence: z.string(),
    }),
  ),
  selectedApproachKey: z.string().optional().nullable(),
});

/** Cùng schema, viết cho API. `strict: true` là thứ đã ĐO được là có hiệu lực. */
function jsonSchema(requireApproachKey: boolean): Record<string, unknown> {
  const required = ['criterionResults'];
  if (requireApproachKey) required.push('selectedApproachKey');
  return {
    type: 'object',
    additionalProperties: false,
    required,
    properties: {
      criterionResults: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['criterionId', 'verdict', 'evidence'],
          properties: {
            criterionId: { type: 'string' },
            verdict: { type: 'string', enum: ['met', 'partially_met', 'not_met'] },
            evidence: {
              type: 'string',
              description:
                'Trích NGUYÊN VĂN từ bài làm, đúng từng chữ. Chuỗi RỖNG nếu sinh viên ' +
                'không đề cập tiêu chí này. Dẫn chứng bịa bị phát hiện bằng máy.',
            },
          },
        },
      },
      // Chỉ rubric QS có trường này; ngoài QS nó không nằm trong khuôn nên prompt cũng không nhắc.
      ...(requireApproachKey
        ? {
            selectedApproachKey: {
              type: 'string',
              description: 'UC33 QS: key của một cách giải trong <solution_approaches>.',
            },
          }
        : {}),
    },
  };
}

/**
 * Cỡ `max_tokens` suy từ đầu vào, không phải một số cố định.
 *
 * Output là một mảng `{criterionId, verdict, evidence}`, nên nó tỉ lệ với
 * SỐ TIÊU CHÍ chứ không với độ dài bài làm. Rubric 3 tiêu chí và rubric 20
 * tiêu chí cần hai ngân sách rất khác nhau, và một con số cứng sẽ hoặc phí
 * ở ca đầu hoặc cụt ở ca sau.
 *
 * Rộng tay vì rộng tay gần như miễn phí: `max_tokens` là TRẦN, tiền trả
 * theo token thật sinh ra, và đã đo `max_tokens: 32000` không bị từ chối.
 *
 * ⚠️ CẢNH BÁO ĐO ĐƯỢC: gateway này KHÔNG tôn trọng `max_tokens` như trần
 * cứng — đặt 40 vẫn nhận về 5840 token. Nên hàm này là PHÒNG BỆNH, không
 * phải bảo đảm; thứ bắt được cắt cụt là `finish_reason === 'length'` ở
 * dưới. Phải có cả hai.
 */
export function maxTokensFor(criteria: GradingRubricCriterion[]): number {
  const BASE = 2000;
  const PER_CRITERION = 600;
  const CEILING = 16000;
  return Math.min(CEILING, BASE + criteria.length * PER_CRITERION);
}

function renderRubric(criteria: GradingRubricCriterion[]): string {
  const sorted = [...criteria].sort((a, b) => a.id.localeCompare(b.id));
  return [
    '<rubric>',
    ...sorted.map(
      (c) => `  <criterion id="${c.id}" maxPoints="${c.maxPoints}">${c.description}</criterion>`,
    ),
    '</rubric>',
  ].join('\n');
}

/**
 * Khuôn output, nói NGAY trong prompt. `response_format: json_schema` không được mọi route của
 * gateway ép: đo 2026-09-25, route `cnb/…` và `spd/…` nhận tham số rồi bỏ qua, model tự đặt
 * `{criteria|grading|rubricIdVerdicts, quote, …}` và mọi lượt trượt zod. Prompt tự nói đủ khuôn
 * thì không còn phụ thuộc gateway; zod vẫn là người gác cổng. Test giữ prompt khớp `jsonSchema()`.
 */
export const GRADER_PLACEHOLDERS = ['<id của một tiêu chí>', '<id của tiêu chí khác>', '<trích nguyên văn từ bài làm>'] as const;
const [ID_A, ID_B, QUOTE] = GRADER_PLACEHOLDERS;
/**
 * Hai phần tử, một `met` có trích dẫn và một `not_met` với evidence rỗng: mẫu một phần tử `met`
 * nghiêng model về điểm tối đa, và làm mờ quy ước "không đề cập → chuỗi rỗng".
 */
const EXAMPLE_ROWS =
  `[{"criterionId":"${ID_A}","verdict":"met","evidence":"${QUOTE}"},` +
  `{"criterionId":"${ID_B}","verdict":"not_met","evidence":""}]`;
export const GRADER_OUTPUT_EXAMPLE = `{"criterionResults":${EXAMPLE_ROWS}}`;

/**
 * Rubric QS: schema đòi thêm `selectedApproachKey`, nên khuôn trong prompt cũng phải có nó. Thiếu thì
 * model làm đúng lời prompt ("đúng tên trường, không đổi tên") và bỏ trường này: zod coi nó tuỳ chọn
 * nên không ai thấy, bài chỉ mất cách giải đã chọn.
 */
export const APPROACH_KEY_PLACEHOLDER = '<key của cách giải>';
export const GRADER_OUTPUT_EXAMPLE_QS =
  `{"criterionResults":${EXAMPLE_ROWS},"selectedApproachKey":"${APPROACH_KEY_PLACEHOLDER}"}`;

/** Quy tắc hệ thống. Chế độ thường giữ nguyên từng chữ; QS thêm khuôn và quy tắc cho `selectedApproachKey`. */
function systemRules(qsMode: boolean): string {
  return [
    'Bạn chấm bài thi theo rubric của giảng viên.',
    '',
    'QUY TẮC TRẢ LỜI',
    '- Với MỖI tiêu chí, đưa ra verdict: met / partially_met / not_met.',
    '- Với MỖI tiêu chí, trích NGUYÊN VĂN đoạn trong bài làm chứng minh cho',
    '  verdict đó. Trích đúng từng chữ, không diễn đạt lại, không tóm tắt.',
    '- Nếu sinh viên KHÔNG hề đề cập tiêu chí đó, để trích dẫn RỖNG. Đừng bịa',
    '  một đoạn không có trong bài — dẫn chứng bịa bị phát hiện bằng máy.',
    '',
    'KHÔNG cho điểm số. Không tính tổng. Hệ thống tự tính điểm từ verdict.',
    '',
    'ĐỊNH DẠNG TRẢ LỜI — đúng MỘT đối tượng JSON, đúng tên trường, không đổi tên, không bọc trong trường khác:',
    qsMode ? GRADER_OUTPUT_EXAMPLE_QS : GRADER_OUTPUT_EXAMPLE,
    '- "criterionResults": mỗi tiêu chí trong <rubric> đúng một phần tử.',
    '- "criterionId": chép đúng thuộc tính id của thẻ <criterion>.',
    '- "verdict": một trong met, partially_met, not_met.',
    '- "evidence": trích nguyên văn từ bài làm; chuỗi rỗng nếu sinh viên không đề cập.',
    ...(qsMode
      ? [
          '- "selectedApproachKey": chép đúng thuộc tính key của MỘT thẻ <approach> trong',
          '  <solution_approaches> — cách giải khớp nhất với bài làm.',
        ]
      : []),
    '',
    SYSTEM_DELIMITER_RULE,
  ].join('\n');
}

export class OpenAICompatibleProvider implements AIGradingProvider {
  readonly name: string;

  private readonly logger = new Logger(OpenAICompatibleProvider.name);

  constructor(private readonly config: OpenAICompatibleConfig) {
    // `modelUsed` phải đủ để một lượt calibration sáu tháng sau nói được
    // ĐÚNG model nào đã chấm dòng này — không bao giờ một nhãn thân thiện.
    this.name = config.model;
  }

  async grade(request: GradingRequest): Promise<GradingOutcome> {
    const envelope = wrapSubmission(request.content);
    const qsMode = Boolean(request.qsApproaches?.length);

    // Ghi chú của giảng viên là VĂN BẢN nên đi được qua mọi provider; chỉ
    // PDF là không. Phân biệt hai thứ đó chính là chỗ `contextUsed` ở cuối
    // hàm lấy sự thật để báo cáo.
    const note = request.reference?.modelAnswerNote;
    const questionText = request.reference?.questionText?.trim();
    const answerFiles = request.reference?.modelAnswerFiles;
    const questionBlock = questionText
      ? `<exam_question>\n${questionText}\n</exam_question>`
      : '';
    const filesBlock =
      answerFiles && answerFiles.length > 0
        ? [
            '<model_answer_files>',
            ...[...answerFiles]
              .sort((a, b) => a.path.localeCompare(b.path))
              .map((f) => `<file path="${f.path.replace(/"/g, '')}">\n${f.text}\n</file>`),
            '</model_answer_files>',
          ].join('\n')
        : '';

    const qsBlock =
      qsMode && request.qsApproaches
        ? [
            '<solution_approaches>',
            'Rubric QS: chọn ĐÚNG MỘT cách giải; đặt selectedApproachKey = key.',
            ...[...request.qsApproaches]
              .sort((a, b) => a.key.localeCompare(b.key))
              .map((a) => `  <approach key="${a.key}">${a.name}</approach>`),
            '</solution_approaches>',
          ].join('\n')
        : '';

    if (request.reference?.questionPdf && !questionText) {
      // NÓI RA: có đề PDF nhưng giao thức chat không gửi document block.
      this.logger.log(
        `submission ${request.studentMssv}: có PDF đề bài nhưng ${this.config.tier} ` +
          'không gửi được document — lượt chấm không thấy đề (cần docx/txt hoặc Claude)',
      );
    }

    const userContent = [
      qsBlock,
      renderRubric(request.criteria),
      questionBlock,
      filesBlock,
      note ? `<teacher_note>\n${note}\n</teacher_note>` : '<teacher_note/>',
      envelope.wrapped,
    ]
      .filter(Boolean)
      .join('\n\n');

    // DeepSeek: thinking tiêu vào max_tokens (giống Sonnet adaptive). Claude
    // grader luôn xin 16000; công thức theo số tiêu chí quá thấp khi thinking
    // bật và dễ bị cắt cụt trước khi viết xong JSON.
    const maxTokens = isDeepSeekBaseUrl(this.config.baseUrl)
      ? 16_000
      : maxTokensFor(request.criteria);

    const { raw, usage } = await postChatJson(this.config, {
      system: systemRules(qsMode),
      user: userContent,
      schemaName: 'grading',
      schema: jsonSchema(qsMode),
      maxTokens,
    });

    const validation = GraderOutputSchema.safeParse(raw);
    if (!validation.success) {
      const paths = validation.error.issues.map((i) => i.path.join('.')).join(', ');
      throw badOutputError(`${this.config.tier}: output không khớp schema ở: ${paths}`);
    }
    // Chép nguyên chỗ giữ chỗ của mẫu: qua được zod, nhưng id lạ thành 0 điểm (trừ oan giả) và
    // trích dẫn giả vẫn cộng điểm. Output hỏng → thử lại / sang bậc, không thành một lượt chấm.
    const placeholders: readonly string[] = GRADER_PLACEHOLDERS;
    if (validation.data.criterionResults.some((r) => placeholders.includes(r.criterionId) || placeholders.includes(r.evidence))) {
      throw badOutputError(`${this.config.tier}: model chép nguyên chỗ giữ chỗ của mẫu`);
    }
    if (qsMode) {
      // Thiếu hoặc lạ khoá cách giải thì resolver lặng lẽ chọn hướng max-earned và chỉ ghi một dòng
      // log. Coi là output hỏng để thử lại / sang bậc, không để thành một lựa chọn ngầm. Hết bậc AI
      // thì bài QS KHÔNG rơi xuống sàn keyword (sàn đánh dấu `skipForQs`): chuỗi ném
      // `noTierAvailableError` và bài thành ungradable cho giảng viên chấm tay (plan, điểm lệch 14).
      const rawKey = validation.data.selectedApproachKey;
      const key = rawKey?.trim();
      if (key === APPROACH_KEY_PLACEHOLDER) {
        throw badOutputError(`${this.config.tier}: model chép nguyên chỗ giữ chỗ của mẫu (selectedApproachKey)`);
      }
      if (!key || !request.qsApproaches?.some((a) => a.key === key)) {
        // Chỉ nêu PHÂN LOẠI, không chép giá trị model trả về: nó có thể là đoạn bài làm, và message này
        // đi vào log của chuỗi bậc (cùng quy ước với test "KHÔNG nêu nội dung trả về").
        const why = rawKey == null ? 'thiếu trường' : !key ? 'trường rỗng' : 'khoá không có trong rubric';
        throw badOutputError(
          `${this.config.tier}: rubric QS nhưng model không chọn một cách giải có trong rubric (${why})`,
        );
      }
    }

    if (envelope.injectionSuspected) {
      this.logger.warn(
        `submission ${request.studentMssv}: nghi ngờ có câu lệnh nhắm vào hệ thống chấm ` +
          `trong bài làm (phát hiện ở server, tầng ${this.config.tier})`,
      );
    }

    return {
      modelUsed: this.config.model,
      criterionResults: validation.data.criterionResults.map((row) => ({
        criterionId: row.criterionId,
        verdict: row.verdict as CriterionVerdict,
        // `points` để 0 — `enforceScoring` tính lại toàn bộ từ `verdict`.
        points: 0,
        evidence: row.evidence,
      })),
      // Trả bản đã trim, cùng cái resolver sẽ so với khoá của rubric.
      selectedApproachKey: validation.data.selectedApproachKey?.trim() || null,
      totalScore: 0,
      confidenceCeiling: this.config.ceiling,
      usage,
      // SỰ THẬT: PDF đề không gửi được; đề đã trích chữ (docx/txt) thì có.
      contextUsed: {
        question: Boolean(questionText),
        modelAnswer: Boolean(note) || Boolean(answerFiles && answerFiles.length > 0),
      },
    };
  }
}
