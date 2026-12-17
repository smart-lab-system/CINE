/** Small formatting helpers shared by ConfirmedBadge and DetailView. */

/** Giờ tường Việt Nam - phòng thi không đọc mốc UTC. */
const EXAM_TIME_ZONE = 'Asia/Ho_Chi_Minh';

const ISO_UTC = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z/g;

export function formatClockTime(iso: string | null): string {
  if (!iso) {
    return '--:--';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '--:--';
  }
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: EXAM_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date);
}

/** Đổi mốc ISO trong câu nhật ký thành giờ tường, ví dụ 08:30. */
export function humanizeLogMessage(message: string): string {
  return message.replace(ISO_UTC, (iso) => formatClockTime(iso));
}

/**
 * Thời gian còn lại của phiên, tính từ `now`.
 * Trả `null` khi chưa tới `startsAt`: đồng hồ "Còn ..." chỉ chạy sau giờ bắt đầu.
 * Không có `startsAt` nghĩa là phiên đã mở (vào sau giờ) - đếm ngay.
 */
export function examCountdownMs(
  now: number,
  endTime: string | null,
  startsAt: string | null,
): number | null {
  if (!endTime) return null;
  const end = new Date(endTime).getTime();
  if (Number.isNaN(end)) return null;
  if (startsAt) {
    const start = new Date(startsAt).getTime();
    if (!Number.isNaN(start) && now < start) return null;
  }
  return end - now;
}

/** "1:14:22" - h:mm:ss, dropping the hour digit only once it's actually
 *  zero, so a countdown never jumps from "1:14:22" to "14:22" and back. */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}
