import { createHash } from 'node:crypto';
import { INVESTIGATOR_SYSTEM_PROMPT } from './protocol';
import { QS_INVESTIGATOR_SYSTEM_PROMPT } from './qs/protocol';

/**
 * Phiên bản prompt của AGENT ĐIỀU TRA: 12 ký tự đầu của SHA-256 system prompt. Đổi một byte là đổi
 * mã — nên một bản ghi chấm trả lời được "lượt này chạy với prompt nào" mà không cần đoán theo
 * commit. GIỚI HẠN ĐÃ BIẾT: system prompt của bốn lăng kính là hằng cục bộ trong từng file lăng
 * kính, chưa nằm trong băm này; thêm chúng vào là việc riêng khi cần.
 *
 * `mode`: `'rules'` (mặc định, đường bảng lỗi — mã không đổi so với trước khi có rubric theo câu hỏi) hay `'qs'`
 * (prompt của agent xác minh bước, `qs/protocol.ts`).
 */
export function promptVersionOf(mode: 'rules' | 'qs' = 'rules'): string {
  const prompt = mode === 'qs' ? QS_INVESTIGATOR_SYSTEM_PROMPT : INVESTIGATOR_SYSTEM_PROMPT;
  return createHash('sha256').update(prompt).digest('hex').slice(0, 12);
}
