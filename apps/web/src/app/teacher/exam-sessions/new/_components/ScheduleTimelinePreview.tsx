import { CheckCircle2, Clock, TriangleAlert } from 'lucide-react';
import { formatPeriodClock } from '@/lib/school-periods';
import { LAST_PERIOD_END_MINUTES, type ScheduleInfo } from './create-session-validation';

/** Timeline track: start of Tiết 1 (6h30) to end of Tiết 16 (21h30). */
const TRACK_START = 6 * 60 + 30;
const TRACK_END = LAST_PERIOD_END_MINUTES;
const TRACK_LENGTH = TRACK_END - TRACK_START;

function toPercent(minutes: number): number {
  if (!Number.isFinite(minutes)) return 0;
  const clamped = Math.min(Math.max(minutes, TRACK_START), TRACK_END);
  return ((clamped - TRACK_START) / TRACK_LENGTH) * 100;
}

type Props = {
  scheduleInfo: ScheduleInfo | null;
};

/**
 * Visual schedule box comparing exam countdown (`startClock → examEndClock`)
 * against the booked period window (`Tiết BD–KT`, end time) and showing exact
 * buffer (`dư X phút thu bài`) or shortage (`thiếu Y phút`).
 */
export function ScheduleTimelinePreview({ scheduleInfo }: Props) {
  if (!scheduleInfo) {
    return (
      <div className="flex items-center gap-2.5 rounded-lg border border-dashed border-border bg-surface-2 p-3.5 text-small text-muted-foreground">
        <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Chọn tiết bắt đầu, tiết kết thúc và thời lượng để xem trước khung giờ làm bài.</span>
      </div>
    );
  }

  const examLeft = toPercent(scheduleInfo.startMinutes);
  const examRight = toPercent(scheduleInfo.examEndMinutes);
  const slotLeft = toPercent(scheduleInfo.startMinutes);
  const slotRight = toPercent(scheduleInfo.slotEndMinutes);

  const isShort = scheduleInfo.bufferMinutes < 0 || scheduleInfo.exceedsLastPeriod;
  const isBuffer = !isShort && scheduleInfo.bufferMinutes > 0;

  const statusText = scheduleInfo.exceedsLastPeriod
    ? `vượt Tiết 16 (21h30) ${scheduleInfo.examEndMinutes - LAST_PERIOD_END_MINUTES} phút`
    : scheduleInfo.bufferMinutes < 0
      ? `thiếu ${Math.abs(scheduleInfo.bufferMinutes)} phút`
      : `dư ${scheduleInfo.bufferMinutes} phút thu bài`;

  return (
    <div
      data-testid="schedule-timeline-preview"
      className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4"
    >
      <div aria-hidden="true" className="flex flex-col gap-1.5">
        <div className="relative h-9 overflow-hidden rounded-md bg-surface-2">
          <div
            className="absolute inset-y-0 rounded-md border border-border bg-surface"
            style={{ left: `${slotLeft}%`, width: `${Math.max(slotRight - slotLeft, 1)}%` }}
          />
          <div
            className={
              isShort
                ? 'absolute inset-y-2 rounded-sm bg-destructive'
                : 'absolute inset-y-2 rounded-sm bg-accent-strong'
            }
            style={{ left: `${examLeft}%`, width: `${Math.max(examRight - examLeft, 1)}%` }}
          />
        </div>
        <div className="flex justify-between text-caption text-muted-foreground">
          <span>{formatPeriodClock(TRACK_START)}</span>
          <span>12h30</span>
          <span>18h00</span>
          <span>{formatPeriodClock(TRACK_END)}</span>
        </div>
      </div>

      <dl className="grid gap-x-6 gap-y-3 text-small sm:grid-cols-3">
        <div className="flex flex-col gap-0.5">
          <dt className="flex items-center gap-1.5 text-muted-foreground">
            <span
              aria-hidden="true"
              className={
                isShort
                  ? 'inline-block h-2.5 w-2.5 rounded-sm bg-destructive'
                  : 'inline-block h-2.5 w-2.5 rounded-sm bg-accent-strong'
              }
            />
            Đếm ngược làm bài
          </dt>
          <dd className="font-medium tabular-nums text-foreground">
            {scheduleInfo.startClock} → {scheduleInfo.examEndClock} ({scheduleInfo.durationMinutes}p)
          </dd>
        </div>

        <div className="flex flex-col gap-0.5">
          <dt className="flex items-center gap-1.5 text-muted-foreground">
            <span
              aria-hidden="true"
              className="inline-block h-2.5 w-2.5 rounded-sm border border-border bg-surface-2"
            />
            Khung tiết đã giữ
          </dt>
          <dd className="font-medium tabular-nums text-foreground">
            Tiết {scheduleInfo.startPeriod}–{scheduleInfo.endPeriod} (hết {scheduleInfo.slotEndClock})
          </dd>
        </div>

        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">Quỹ thời gian</dt>
          <dd
            className={
              isShort
                ? 'flex items-center gap-1.5 font-medium text-danger-strong'
                : isBuffer
                  ? 'flex items-center gap-1.5 font-medium text-success-strong'
                  : 'flex items-center gap-1.5 font-medium text-foreground'
            }
          >
            {isShort ? (
              <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success-strong" aria-hidden="true" />
            )}
            <span className="capitalize">{statusText}</span>
          </dd>
        </div>
      </dl>
    </div>
  );
}
