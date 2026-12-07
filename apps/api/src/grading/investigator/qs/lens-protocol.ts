import { z } from 'zod';
import { clampNote, parsePerErrorReply, PER_ERROR_JSON_SCHEMA, PerErrorReply } from '../lens-protocol';
import { readSingleJson } from '../verdict-reader';

/**
 * Giao thức lăng kính của rubric theo câu hỏi (spec B §5.7). Lăng kính Tính đúng theo bước dùng lại NGUYÊN
 * `PER_ERROR_JSON_SCHEMA` / `parsePerErrorReply` (kết luận cùng khuôn status/toolCallIds/reason). Chỉ Bỏ sót có khuôn
 * riêng: một BẢNG KIỂM theo `stepKey` cho các bước đang được tính chưa đạt — cùng lý do với bảng kiểm luật của
 * `OMISSION_JSON_SCHEMA`: model không tự khai cờ, code đối chiếu với hồ sơ bước rồi mới quyết.
 */

export const QS_OMISSION_VERDICTS = ['achieved', 'not_achieved', 'unsure'] as const;
export type QsOmissionVerdict = (typeof QS_OMISSION_VERDICTS)[number];

const perErrorProperties = PER_ERROR_JSON_SCHEMA.properties as Record<string, unknown>;

/** Cùng khung `action`/`calls` với lăng kính per-error; chỉ `conclusion` là bảng kiểm bước. */
export const QS_OMISSION_JSON_SCHEMA: Record<string, unknown> = {
  ...PER_ERROR_JSON_SCHEMA,
  properties: {
    ...perErrorProperties,
    conclusion: {
      anyOf: [
        { type: 'null' },
        {
          type: 'object',
          additionalProperties: false,
          required: ['steps', 'note'],
          properties: {
            steps: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['stepKey', 'verdict'],
                properties: { stepKey: { type: 'string' }, verdict: { type: 'string', enum: [...QS_OMISSION_VERDICTS] } },
              },
            },
            note: { type: 'string' },
          },
        },
      ],
    },
  },
};

const qsOmissionConclusion = z.object({
  steps: z
    .array(
      z.object({
        stepKey: z.string().max(64),
        verdict: z.preprocess((v) => (typeof v === 'string' ? v.trim().toLowerCase() : v), z.enum(QS_OMISSION_VERDICTS)),
      }),
    )
    .max(60)
    .default([]),
  note: z.string().transform(clampNote),
});
const qsOmissionFinalSchema = z.object({ action: z.literal('final'), calls: z.array(z.unknown()), conclusion: qsOmissionConclusion });

export type QsOmissionConclusion = z.infer<typeof qsOmissionConclusion>;
export type QsOmissionReply = Extract<PerErrorReply, { action: 'call' }> | z.infer<typeof qsOmissionFinalSchema>;

/**
 * Qua bộ đọc §5.2 (`readSingleJson`) rồi zod. Lượt "call" đọc bằng chính `parsePerErrorReply` để khuôn lời gọi công cụ
 * của mọi lăng kính là MỘT (trường vắng là null, `conclusion` null hay vắng mặt đều được); lượt "final" đọc bảng kiểm.
 */
export function parseQsOmissionReply(content: string): QsOmissionReply | null {
  const read = readSingleJson(content);
  if (!read.ok) return null;
  const action = typeof read.value === 'object' && read.value !== null ? (read.value as { action?: unknown }).action : undefined;
  if (action === 'call') {
    const call = parsePerErrorReply(content);
    return call?.action === 'call' ? call : null;
  }
  const parsed = qsOmissionFinalSchema.safeParse(read.value);
  return parsed.success ? parsed.data : null;
}
