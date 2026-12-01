'use client';

import Link from 'next/link';
import { Copy, DoorOpen, Settings2 } from 'lucide-react';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  EXAM_SESSION_STATUS_BADGE_CLASS,
  EXAM_TYPE_LABELS,
  getDisplaySessionStatus,
} from '@/lib/exam-session-display';
import { formatTimeRange } from '@/lib/exam-calendar';
import type { ExamSessionListItem } from '@/lib/api/exam-session';
import { cn } from '@/lib/utils';
import { examSessionRowHref } from './session-row-href';
import { formatSectionAndNominalClass } from '../[id]/_components/section-class-label';

export const EXAM_TYPE_BADGE_VARIANT: Record<string, NonNullable<BadgeProps['variant']>> = {
  TK: 'default',
  GK: 'info',
  CK: 'warning',
};

export function isLiveSessionStatus(status: string): boolean {
  return status === 'active' || status === 'collecting';
}

export function formatSessionDate(iso: string): string {
  return new Date(iso).toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function formatSessionDateTime(iso: string): string {
  return new Date(iso).toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatSessionPeriodInfo(
  startPeriod?: number | null,
  endPeriod?: number | null,
  durationMinutes?: number | null,
): string | null {
  const hasPeriods = startPeriod != null && endPeriod != null;
  const hasDuration = durationMinutes != null;
  if (hasPeriods && hasDuration) {
    return `Tiết ${startPeriod}–${endPeriod} (${durationMinutes}p)`;
  }
  if (hasPeriods) {
    return `Tiết ${startPeriod}–${endPeriod}`;
  }
  if (hasDuration) {
    return `${durationMinutes}p`;
  }
  return null;
}

interface ExamSessionCardsProps {
  sessions: ExamSessionListItem[];
  statusNow: number;
  onCopyCode: (code: string) => void;
}

/**
 * Danh sách thẻ phiên thi cho viewport hẹp (< 820px), thay cho bảng 6 cột để
 * không bị cắt trạng thái, mã phiên và hai nút thao tác trên màn 390px.
 */
export function ExamSessionCards({ sessions, statusNow, onCopyCode }: ExamSessionCardsProps) {
  return (
    <ul role="list" className="flex flex-col gap-3">
      {sessions.map((session) => {
        const displayStatus = getDisplaySessionStatus(
          session.status,
          session.startTime,
          session.endTime,
          statusNow,
        );
        const rowHref = examSessionRowHref(session.id, session.startTime);
        const classLabel =
          formatSectionAndNominalClass(session.className, session.nominalClassCode) ??
          session.className;
        const periodInfo = formatSessionPeriodInfo(
          session.startPeriod,
          session.endPeriod,
          session.durationMinutes,
        );
        const isLive = isLiveSessionStatus(session.status);

        return (
          <li
            key={session.id}
            className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-sm"
          >
            <div className="flex items-start justify-between gap-2">
              <Link
                href={rowHref}
                className="line-clamp-2 min-w-0 flex-1 font-semibold leading-snug text-foreground hover:underline"
              >
                {session.name}
              </Link>
              <Badge
                variant={displayStatus.variant}
                className={cn(EXAM_SESSION_STATUS_BADGE_CLASS, 'shrink-0')}
              >
                {displayStatus.label}
              </Badge>
            </div>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2 text-small text-muted-foreground">
              <button
                type="button"
                onClick={() => onCopyCode(session.code)}
                className="group inline-flex min-h-9 items-center gap-2 rounded-md border border-border bg-surface-2 px-2.5 py-1 font-mono text-small font-semibold tracking-[0.12em] text-primary transition-colors duration-150 hover:border-accent hover:bg-accent-subtle"
                aria-label={`Sao chép mã phiên thi ${session.code}`}
                title="Sao chép mã phiên thi để gửi cho sinh viên"
              >
                {session.code}
                <Copy
                  className="h-3.5 w-3.5 text-muted-foreground transition-colors group-hover:text-accent-strong"
                  aria-hidden="true"
                />
              </button>
              <Badge variant={EXAM_TYPE_BADGE_VARIANT[session.examType] ?? 'default'}>
                {EXAM_TYPE_LABELS[session.examType] ?? session.examType}
              </Badge>
              <span className="tabular-nums text-foreground">
                {formatSessionDate(session.startTime)} ·{' '}
                {formatTimeRange(session.startTime, session.endTime)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
              <span>{classLabel || '—'}</span>
              {session.roomCode && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{session.roomCode}</span>
                </>
              )}
              {periodInfo && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{periodInfo}</span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button asChild variant="outline" size="sm" className="min-h-10 flex-1">
                <Link href={`/teacher/exam-sessions/${session.id}`}>
                  <Settings2 className="h-4 w-4" aria-hidden="true" />
                  Thiết lập
                </Link>
              </Button>
              <Button
                asChild
                variant={isLive ? 'default' : 'outline'}
                size="sm"
                className={cn(
                  'min-h-10 flex-1',
                  isLive && 'border-accent bg-accent text-white hover:bg-accent-strong',
                )}
              >
                <Link href={`/exam-sessions/${session.id}`}>
                  <DoorOpen className="h-4 w-4" aria-hidden="true" />
                  Vận hành
                </Link>
              </Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
