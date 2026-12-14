import { createHash } from 'node:crypto';
import { promptVersionOf } from './prompt-version';
import { QS_INVESTIGATOR_SYSTEM_PROMPT } from './qs/protocol';

describe('promptVersionOf()', () => {
  it('12 ký tự hex, ổn định giữa các lần gọi', () => {
    expect(promptVersionOf()).toMatch(/^[0-9a-f]{12}$/);
    expect(promptVersionOf()).toBe(promptVersionOf());
  });

  it('không tham số: giữ đúng mã đã chụp trước khi có rubric theo câu hỏi (8884e453)', () => {
    expect(promptVersionOf()).toBe('91b3c8c35c4d');
  });

  it('"rules" là mặc định: cùng mã với lời gọi không tham số', () => {
    expect(promptVersionOf('rules')).toBe(promptVersionOf());
  });

  it('"qs": 12 ký tự đầu SHA-256 của prompt QS — khác đường bảng lỗi, ổn định giữa các lần gọi', () => {
    const qs = promptVersionOf('qs');
    expect(qs).toMatch(/^[0-9a-f]{12}$/);
    expect(qs).not.toBe(promptVersionOf());
    expect(qs).toBe(promptVersionOf('qs'));
    expect(qs).toBe(createHash('sha256').update(QS_INVESTIGATOR_SYSTEM_PROMPT).digest('hex').slice(0, 12));
  });
});
