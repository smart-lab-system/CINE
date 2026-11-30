'use client';

import Link from 'next/link';
import { CalendarClock, Clock, MapPin, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { SessionOverviewItem } from '@/lib/api/submissions';
import {
  formatSessionTimeWindow,
  type SemesterHealthSummary,
} from '../dashboard-triage';

interface SessionTimelineRailProps {
  recentSessions: SessionOverviewItem[];
  semesterHealth: SemesterHealthSummary;
}

const EXAM_TYPE_VARIANT: Record<
  SessionOverviewItem['examType'],
  'default' | 'info' | 'primary'
> = {
  TK: 'default',
  GK: 'info',
  CK: 'primary',
};

export function SessionTimelineRail({
  recentSessions,
  semesterHealth,
}: SessionTimelineRailProps) {
  return (
    <aside className="flex flex-col gap-6" aria-label="Lịch sử phiên gần đây và sức khỏe học kỳ">
      <section
        aria-labelledby="recent-sessions-heading"
        className="rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5"
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-primary" aria-hidden="true" />
            <h2 id="recent-sessions-heading" className="text-h3 text-foreground">
              Phiên thi gần đây
            </h2>
          </div>
          <Link
            href="/teacher/exam-sessions"
            className="text-caption font-medium text-accent-strong hover:underline"
          >
            Xem tất cả
          </Link>
        </div>

        {recentSessions.length === 0 ? (
          <p className="py-4 text-small text-muted-foreground">
            Chưa có phiên thi nào trong học kỳ đang chọn.
          </p>
        ) : (
          <ol className="relative space-y-4 border-l border-border pl-4">
            {recentSessions.map((session) => (
              <li key={session.id} className="relative">
                <span
                  aria-hidden="true"
                  className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-card bg-primary"
                />
                <Link
                  href={`/teacher/exam-sessions/${session.id}`}
                  className="group block rounded-lg p-2 -m-2 transition-colors hover:bg-surface-2/70 focus-visible:outline-none"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-mono text-caption font-semibold text-primary">
                      {session.code}
                    </span>
                    <Badge variant={EXAM_TYPE_VARIANT[session.examType]}>
                      {session.examType}
                    </Badge>
                  </div>
                  <p className="mt-1 truncate text-small font-semibold text-foreground group-hover:text-primary">
                    {session.name}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted-foreground">
                    {session.className && (
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{session.className}</span>
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{session.roomName}</span>
                    </span>
                  </div>
                  <p className="mt-1 inline-flex items-center gap-1 text-caption text-muted-foreground">
                    <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{formatSessionTimeWindow(session.startTime, session.endTime)}</span>
                  </p>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section
        aria-labelledby="semester-health-heading"
        className="rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5"
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 id="semester-health-heading" className="text-h3 text-foreground">
            Phân bổ trạng thái học kỳ
          </h2>
          <span className="text-caption font-semibold tabular-nums text-muted-foreground">
            {semesterHealth.total} phiên
          </span>
        </div>

        <div className="space-y-3">
          {semesterHealth.segments.map((segment) => (
            <div key={segment.key} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-caption">
                <span className="inline-flex items-center gap-1.5 text-foreground">
                  <span
                    className={cn('h-2 w-2 shrink-0 rounded-full', segment.dotClass)}
                    aria-hidden="true"
                  />
                  <span>{segment.label}</span>
                </span>
                <span className="font-semibold tabular-nums text-muted-foreground">
                  {segment.count} ({segment.percentage}%)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-surface-2">
                <div
                  className={cn(
                    'h-full rounded-full transition-[width] duration-300 ease-smooth motion-reduce:transition-none',
                    segment.barClass,
                  )}
                  style={{ width: `${segment.percentage}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>
    </aside>
  );
}
