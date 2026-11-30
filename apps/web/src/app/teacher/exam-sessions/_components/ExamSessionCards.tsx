'use client';

import Link from 'next/link';
import { Copy, DoorOpen, Settings2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  EXAM_SESSION_STATUS_BADGE_CLASS,
  EXAM_TYPE_LABELS,
  getDisplaySessionStatus,
} from '@/lib/exam-session-display';
import type { ExamSessionListItem } from '@/lib/api/exam-session';
import { examSessionRowHref } from './session-row-href';
import { formatSectionAndNominalClass } from '../[id]/_components/section-class-label';

export function formatSessionDateTime(iso: string): string {
  return new Date(iso).toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface ExamSessionCardsProps {
  sessions: ExamSessionListItem[];
  statusNow: number;
  onCopyCode: (code: string) => void;
}

/**
 * Danh sách thẻ phiên thi cho viewport hẹp (< 820px), thay cho bảng 8 cột để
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

        return (
          <li
            key={session.id}
            className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-sm"
          >
            <div className="flex items-start justify-between gap-2">
              <Link
                href={rowHref}
                className="min-w-0 flex-1 font-semibold leading-snug text-foreground hover:underline"
              >
                {session.name}
              </Link>
              <Badge
                variant={displayStatus.variant}
                className={`${EXAM_SESSION_STATUS_BADGE_CLASS} shrink-0`}
              >
                {displayStatus.label}
              </Badge>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-small text-muted-foreground">
              <button
                type="button"
                onClick={() => onCopyCode(session.code)}
                className="group inline-flex min-h-10 items-center gap-2 rounded-md border border-border bg-surface-2 px-3 py-1.5 font-mono text-body font-semibold tracking-[0.12em] text-primary transition-colors duration-150 hover:border-accent hover:bg-accent-subtle"
                aria-label={`Sao chép mã phiên thi ${session.code}`}
                title="Sao chép mã phiên thi để gửi cho sinh viên"
              >
                {session.code}
                <Copy
                  className="h-3.5 w-3.5 text-muted-foreground transition-colors group-hover:text-accent-strong"
                  aria-hidden="true"
                />
              </button>
              <span>{EXAM_TYPE_LABELS[session.examType] ?? session.examType}</span>
              <span className="tabular-nums">{formatSessionDateTime(session.startTime)}</span>
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
              <span>{classLabel || '—'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{session.roomCode || '—'}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button asChild variant="outline" size="sm" className="min-h-10 flex-1">
                <Link href={`/teacher/exam-sessions/${session.id}`}>
                  <Settings2 className="h-4 w-4" aria-hidden="true" />
                  Thiết lập
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm" className="min-h-10 flex-1">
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
