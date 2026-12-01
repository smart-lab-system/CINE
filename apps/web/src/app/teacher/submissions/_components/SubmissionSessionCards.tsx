'use client';

import Link from 'next/link';
import { Archive, ArchiveRestore, CircleCheck, ClipboardCheck, Eye, RotateCcw } from 'lucide-react';
import type { SessionGroup } from '@/lib/submission-attention';
import { EXAM_TYPE_LABELS } from '@/lib/exam-session-display';
import { cn } from '@/lib/utils';
import { SessionStatusCell, formatShortDateTime } from './SessionStatusCell';
import { computeSubmissionProgress } from './SessionTable';

interface SubmissionSessionCardsProps {
  groups: SessionGroup[];
  now: number;
  onArchive: (id: string, on: boolean) => void;
  onCloseAttention: (id: string, on: boolean) => void;
}

const ACTION_CLASS =
  'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md border border-border bg-surface px-3 py-2 text-small font-medium text-foreground transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

/**
 * Danh sách thẻ bài thu nhóm theo lớp cho viewport hẹp (< 820px), giữ đủ
 * tiến độ thu, tình trạng và bốn thao tác với vùng chạm >= 40px.
 */
export function SubmissionSessionCards({
  groups,
  now,
  onArchive,
  onCloseAttention,
}: SubmissionSessionCardsProps) {
  return (
    <div className="flex flex-col gap-5">
      {groups.map((group) => (
        <section key={group.key} className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg bg-surface-2/70 px-3 py-2">
            <h2 className="font-semibold text-foreground">{group.className ?? 'Không gắn lớp'}</h2>
            <span className="text-caption text-muted-foreground">
              {group.sessions.length} phiên
              {group.sessions[0] ? ` · ${group.sessions[0].expectedCount} sinh viên` : ''}
              {group.attentionCount > 0 ? ` · ${group.attentionCount} cần chú ý` : ''}
            </span>
          </div>

          <ul role="list" className="flex flex-col gap-2.5">
            {group.sessions.map((item) => {
              const closed = item.attentionClosedAt !== null;
              const archived = item.archivedAt !== null;
              const CloseIcon = closed ? RotateCcw : CircleCheck;
              const ArchiveIcon = archived ? ArchiveRestore : Archive;
              const progress = computeSubmissionProgress(item);

              return (
                <li
                  key={item.id}
                  className={cn(
                    'flex flex-col gap-2.5 rounded-xl border border-border bg-card p-4 shadow-sm',
                    closed && 'opacity-60',
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium leading-snug text-foreground">{item.name}</span>
                    <span className="shrink-0 text-caption text-muted-foreground">
                      {EXAM_TYPE_LABELS[item.examType] ?? item.examType}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
                    <span className="tabular-nums">{formatShortDateTime(item.startTime)}</span>
                    <span aria-hidden="true">·</span>
                    <span>Phòng {item.roomName}</span>
                  </div>

                  <div className="flex flex-col gap-1">
                    <div className="flex items-baseline justify-between text-caption">
                      <span className="font-medium text-foreground tabular-nums">
                        {progress.submitted}/{progress.expected}
                      </span>
                      <span className="text-muted-foreground tabular-nums">{progress.percent}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={cn('h-full rounded-full', progress.barToneClass)}
                        style={{ width: `${progress.percent}%` }}
                      />
                    </div>
                  </div>

                  <div className="text-small">
                    <SessionStatusCell item={item} now={now} />
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <Link
                      href={`/teacher/submissions/${item.id}`}
                      aria-label="Xem chi tiết phiên"
                      className={ACTION_CLASS}
                    >
                      <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Chi tiết</span>
                    </Link>
                    <Link
                      href={`/teacher/grading?sessionId=${item.id}`}
                      aria-label="Chấm điểm"
                      className={ACTION_CLASS}
                    >
                      <ClipboardCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Chấm điểm</span>
                    </Link>
                    <button
                      type="button"
                      aria-label={closed ? 'Mở lại phiên' : 'Khép phiên'}
                      onClick={() => onCloseAttention(item.id, !closed)}
                      className={ACTION_CLASS}
                    >
                      <CloseIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{closed ? 'Mở lại' : 'Khép phiên'}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={archived ? 'Bỏ lưu trữ' : 'Lưu trữ phiên'}
                      onClick={() => onArchive(item.id, !archived)}
                      className={ACTION_CLASS}
                    >
                      <ArchiveIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{archived ? 'Bỏ lưu trữ' : 'Lưu trữ'}</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
