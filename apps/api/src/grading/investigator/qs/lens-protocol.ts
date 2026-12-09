import { z } from 'zod';
import { clampNote, parsePerErrorReply, PER_ERROR_JSON_SCHEMA, PerErrorReply } from '../lens-protocol';
import { readSingleJson } from '../verdict-reader';

/**
 * Giao thức lăng kính của rubric theo câu hỏi (spec B §5.7). Lăng kính Tính đúng theo bước đọc trả lời bằng NGUYÊN
 * `parsePerErrorReply` (kết luận status/toolCallIds/reason), nhưng gửi model `QS_STEP_CHALLENGE_JSON_SCHEMA` — khuôn
 * per-error CÓ THÊM `reason`. Bỏ sót có khuôn riêng: một BẢNG KIỂM theo `stepKey` cho các bước đang được tính chưa
 * đạt — cùng lý do với bảng kiểm luật của `OMISSION_JSON_SCHEMA`: model không tự khai cờ, code đối chiếu với hồ sơ
 * bước rồi mới quyết.
 */

export const QS_OMISSION_VERDICTS = ['achieved', 'not_achieved', 'unsure'] as const;
export type QsOmissionVerdict = (typeof QS_OMISSION_VERDICTS)[number];

const perErrorProperties = PER_ERROR_JSON_SCHEMA.properties as Record<string, unknown>;

/**
 * Câu giảng viên đọc khi một lăng kính QS không kết luận được (fix round 1, mục 4). Chi tiết kỹ thuật (bad_output, tên
 * bậc model, loại hết giờ) đã nằm trong `logger.warn` của `runLensLoop` — không đi vào lý do bước hay ghi chú.
 */
export const QS_LENS_INCONCLUSIVE = 'lăng kính không kết luận được trong giới hạn lượt và thời gian';

/** Nhánh object của `conclusion` trong khuôn per-error (nhánh còn lại là `{type:'null'}`). */
function perErrorConclusionObject(): Record<string, unknown> {
  const anyOf = (perErrorProperties.conclusion as { anyOf: Record<string, unknown>[] }).anyOf;
  const object = anyOf.find((branch) => branch.type === 'object');
  if (!object) throw new Error('PER_ERROR_JSON_SCHEMA: thiếu nhánh object của conclusion');
  return object;
}

/**
 * Khuôn gửi model của lăng kính Tính đúng theo bước (fix round 1, mục 2): y hệt `PER_ERROR_JSON_SCHEMA` nhưng
 * `conclusion` có thêm `reason` — chuỗi hay null. Prompt bước đòi lý do, và với `additionalProperties:false` một provider
 * ép khuôn sẽ gạt mất (hay từ chối) khoá không khai báo. `reason` NẰM TRONG `required` (fix round 2, mục 1): request gửi
 * `strict: true`, và strict đòi mọi khoá của `properties` có trong `required` (luật "required = mọi khoá" của repo; xem
 * `advocate-schema.ts` về HTTP 400). "Không có lý do" viết bằng `null`, bộ đọc `parsePerErrorReply` đổi null thành vắng.
 * Không sửa `PER_ERROR_JSON_SCHEMA`: hai lăng kính per-error cũ dùng chung nó và nằm ngoài phạm vi.
 */
export const QS_STEP_CHALLENGE_JSON_SCHEMA: Record<string, unknown> = (() => {
  const object = perErrorConclusionObject();
  const properties = object.properties as Record<string, unknown>;
  return {
    ...PER_ERROR_JSON_SCHEMA,
    properties: {
      ...perErrorProperties,
      conclusion: {
        anyOf: [
          { type: 'null' },
          {
            ...object,
            required: [...(object.required as string[]), 'reason'],
            properties: { ...properties, reason: { anyOf: [{ type: 'string' }, { type: 'null' }] } },
          },
        ],
      },
    },
  };
})();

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
