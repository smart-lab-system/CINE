import { describe, expect, it } from 'vitest';
import { examCountdownMs, formatClockTime, humanizeLogMessage } from './format';

describe('examCountdownMs', () => {
  const start = '2026-10-23T08:00:00.000Z';
  const end = '2026-10-23T09:00:00.000Z';

  it('không đếm trước giờ bắt đầu', () => {
    const fiveMinEarly = Date.parse(start) - 5 * 60_000;
    expect(examCountdownMs(fiveMinEarly, end, start)).toBeNull();
    expect(examCountdownMs(Date.parse(start) - 1, end, start)).toBeNull();
  });

  it('đếm từ đúng giờ bắt đầu đến giờ kết thúc', () => {
    expect(examCountdownMs(Date.parse(start), end, start)).toBe(60 * 60_000);
    expect(examCountdownMs(Date.parse(start) + 60_000, end, start)).toBe(59 * 60_000);
  });

  it('đếm ngay khi không có mốc bắt đầu (vào sau giờ)', () => {
    const now = Date.parse(start) + 10 * 60_000;
    expect(examCountdownMs(now, end, null)).toBe(50 * 60_000);
  });
});

describe('formatClockTime', () => {
  it('đổi mốc UTC thành giờ Việt Nam', () => {
    expect(formatClockTime('2026-10-23T01:30:00.000Z')).toBe('08:30');
    expect(formatClockTime(null)).toBe('--:--');
  });

  it('thay timestamp trong câu nhật ký bằng giờ tường', () => {
    expect(humanizeLogMessage('Đề thi chưa mở - sẽ mở lúc 2026-10-23T01:30:00.000Z.')).toBe(
      'Đề thi chưa mở - sẽ mở lúc 08:30.',
    );
  });
});
