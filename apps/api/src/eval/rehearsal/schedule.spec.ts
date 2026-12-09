import { examScheduleCoherenceError } from '../../exam-session/school-periods';
import { scheduleOf } from './schedule';

function coherenceOf(s: ReturnType<typeof scheduleOf>): string | null {
  return examScheduleCoherenceError(
    new Date(s.startTime),
    new Date(s.endTime),
    s.startPeriod,
    s.endPeriod,
    s.durationMinutes,
  );
}

describe('scheduleOf — khung giờ diễn tập khớp luật lịch của API', () => {
  it('thời điểm bắt đầu bình thường: qua examScheduleCoherenceError (trả null)', () => {
    expect(coherenceOf(scheduleOf(Date.UTC(2026, 11, 9, 3, 0, 0)))).toBeNull();
  });

  it('bắt đầu trước thời điểm hiện tại một phút (như runQsSession): vẫn hợp lệ', () => {
    const now = Date.UTC(2026, 11, 9, 3, 0, 0);
    expect(coherenceOf(scheduleOf(now - 60_000))).toBeNull();
  });

  it('đối chứng: thời lượng 61 phút không qua kiểm tra (chứng minh kiểm tra có thể trượt)', () => {
    const s = { ...scheduleOf(0), durationMinutes: 61 };
    expect(coherenceOf(s)).not.toBeNull();
  });

  it('đối chứng: endTime lệch 45 phút so với durationMinutes 60 không qua kiểm tra', () => {
    const s = scheduleOf(0);
    const bad = { ...s, endTime: new Date(Date.parse(s.startTime) + 45 * 60_000).toISOString() };
    expect(coherenceOf(bad)).not.toBeNull();
  });

  it('có đủ startPeriod, endPeriod và durationMinutes mà API bắt buộc', () => {
    const s = scheduleOf(0);
    expect(s.startPeriod).toBe(1);
    expect(s.endPeriod).toBe(2);
    expect(s.durationMinutes).toBe(60);
  });

  it('endTime - startTime đúng 60 phút', () => {
    const s = scheduleOf(Date.UTC(2026, 11, 9, 3, 0, 0));
    expect(Date.parse(s.endTime) - Date.parse(s.startTime)).toBe(60 * 60_000);
  });

  it('giữ phần mili giây trong chuỗi ISO của startTime', () => {
    const s = scheduleOf(Date.UTC(2026, 11, 9, 3, 0, 0, 500));
    expect(s.startTime).toBe('2026-12-09T03:00:00.500Z');
  });
});
