import type { GradingPipeline } from './grading-model.types';

/**
 * Chốt chặn tạm thời (spec rubric hợp nhất, D10): rubric theo câu hỏi chưa chấm được bằng đường điều tra.
 *
 * Đường điều tra nạp MỌI tiêu chí của MỌI cách giải, lấy tổng làm điểm tối đa và gắn cờ cho mọi bước
 * (không có luật lỗi nào trỏ vào chúng): bài ra điểm sai thang. Cho tới khi đường điều tra hiểu rubric
 * theo câu hỏi, không cho bài nào đi vào đó.
 *
 * Cờ `QS_INVESTIGATION_ENABLED` (spec rubric theo câu hỏi chấm bằng đường điều tra, D8) nới chốt chặn này:
 * mặc định TẮT, chỉ đúng `true` mới bật. KHÔNG đặt `true` ở môi trường nào cho tới khi đường QS đạt nghiệm thu.
 *
 * Module THUẦN: không import nest hay typeorm, để `grading-run.service` và `regrade.service` dùng chung.
 */

/** Nguyên văn của spec, mục 7. Bản web (`apps/web/src/lib/preflight.ts`) giữ cùng chữ. */
export const QS_ON_INVESTIGATOR_MESSAGE =
  'Rubric theo câu hỏi chưa chấm được bằng đường điều tra bài code. Dùng rubric chung cho câu này, hoặc đợi tính năng này.';

/** Tên biến môi trường của cờ nới chốt chặn D10. */
export const QS_INVESTIGATION_ENV = 'QS_INVESTIGATION_ENABLED';

/**
 * Đường điều tra cho rubric theo câu hỏi có bật không (D8). Mặc định TẮT: không đặt → `false`, không cảnh báo.
 * Chỉ nhận đúng `true`/`false` (sau khi bỏ khoảng trắng). Đặt rỗng, `TRUE`, `1`, `yes`… → TẮT kèm cảnh báo: khác
 * `readAutoNoError` (giá trị dễ dãi là `true`), ở đây giá trị an toàn là TẮT, nên một lần gõ nhầm không được lặng lẽ
 * bật một đường chưa nghiệm thu, cũng không được lặng lẽ bị bỏ qua.
 */
export function readQsInvestigationEnabled(env: NodeJS.ProcessEnv): { enabled: boolean; warning: string | null } {
  const raw = env[QS_INVESTIGATION_ENV];
  if (raw === undefined) return { enabled: false, warning: null };
  const value = raw.trim();
  if (value === 'true') return { enabled: true, warning: null };
  if (value === 'false') return { enabled: false, warning: null };
  return {
    enabled: false,
    warning: `${QS_INVESTIGATION_ENV}=${JSON.stringify(raw)} không phải "true" hay "false" — dùng mặc định false (chốt chặn rubric theo câu hỏi giữ nguyên)`,
  };
}

/**
 * Cờ bật thì luôn `false`. `env` mặc định là `process.env` và được đọc MỖI LẦN gọi (không đệm), nên mọi nơi gọi
 * hiện có giữ nguyên chữ ký và e2e đổi `process.env` giữa các ca được.
 */
export function isQsOnInvestigator(
  x: { pipeline: GradingPipeline; rubricKind: 'qa' | 'qs' },
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (readQsInvestigationEnabled(env).enabled) return false;
  return x.pipeline === 'investigator' && x.rubricKind === 'qs';
}

/** Một ô bị chặn: một câu (hoặc nhãn thay cho câu), một rubric, số bài rơi vào đó. */
export interface BlockedCell {
  problemLabel: string;
  rubricName: string;
  submissions: number;
}

/** Câu thông báo trả cho giảng viên. Chỉ gọi khi có ít nhất một ô bị chặn. */
export function qsOnInvestigatorMessage(blocked: readonly BlockedCell[]): string {
  if (blocked.length === 0) {
    throw new Error('qsOnInvestigatorMessage: không có ô nào bị chặn');
  }
  const cells = blocked
    .map((c) => `${c.problemLabel} (rubric "${c.rubricName}", ${c.submissions} bài)`)
    .join('; ');
  return `${QS_ON_INVESTIGATOR_MESSAGE} Câu bị chặn: ${cells}.`;
}
