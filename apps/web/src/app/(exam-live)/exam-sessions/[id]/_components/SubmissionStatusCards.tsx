'use client';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type {
  DeliverableColumn,
  DeliverableState,
  SubmissionRowStudent,
} from '@/lib/submission-rows';
import { cn } from '@/lib/utils';
import {
  STATE_PRESENTATION,
  describeArchiveCheck,
  formatDeliverableColumnLabel,
  formatSubmissionTime,
} from './deliverable-display';

interface SubmissionStatusCardsProps {
  deliverables: DeliverableColumn[];
  students: SubmissionRowStudent[];
  focusStudentMssv?: string;
  rowDomId: (mssv: string) => string;
  viewButtonDomId: (mssv: string) => string;
  onSelectStudent: (mssv: string) => void;
}

/**
 * Danh sách thẻ trạng thái nộp bài cho viewport hẹp (< 820px), thay cho bảng ma trận
 * nhiều cột trên màn 390px nhưng vẫn giữ đúng `id` dòng, `aria-current` và `id` nút
 * "Xem bài nộp" để luồng focus từ tìm kiếm và trả focus sau khi đóng Dialog hoạt động y hệt desktop.
 */
export function SubmissionStatusCards({
  deliverables,
  students,
  focusStudentMssv,
  rowDomId,
  viewButtonDomId,
  onSelectStudent,
}: SubmissionStatusCardsProps) {
  return (
    <ul role="list" className="flex flex-col gap-3 p-1">
      {students.map((student) => {
        const isFocused = Boolean(
          focusStudentMssv &&
            student.studentMssv.toLowerCase() === focusStudentMssv.toLowerCase(),
        );
        const hasAnyDownload = deliverables.some((deliverable) =>
          Boolean(student.byDeliverable[deliverable.id]?.downloadUrl),
        );

        return (
          <li
            key={student.studentMssv}
            id={rowDomId(student.studentMssv)}
            aria-current={isFocused ? 'true' : undefined}
            className={cn(
              'flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-sm',
              isFocused && 'bg-info-subtle',
            )}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold leading-snug text-foreground">{student.fullName}</p>
                <p className="font-mono text-caption text-muted-foreground">
                  {student.studentMssv}
                </p>
              </div>
              {student.makeupFromClass && (
                <Badge variant="info" className="shrink-0">
                  Thi bù - {student.makeupFromClass}
                </Badge>
              )}
            </div>

            <div className="flex flex-col gap-2 border-t border-border/60 pt-2.5">
              {deliverables.map((deliverable) => {
                const cell = student.byDeliverable[deliverable.id];
                const state: DeliverableState = cell?.state ?? 'pending';
                const presentation = STATE_PRESENTATION[state];
                const time = formatSubmissionTime(cell?.submittedAt);
                const archiveCheck = cell ? describeArchiveCheck(cell) : null;
                const label = formatDeliverableColumnLabel(deliverable.requiredFilename);

                return (
                  <div key={deliverable.id} className="flex flex-col gap-1 text-small">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className="font-medium text-muted-foreground"
                        title={deliverable.requiredFilename}
                      >
                        {label}
                      </span>
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 font-medium',
                          presentation.text,
                        )}
                      >
                        <span
                          className={cn('h-2 w-2 shrink-0 rounded-full', presentation.dot)}
                          aria-hidden="true"
                        />
                        <span aria-hidden="true">{presentation.symbol}</span>
                        {presentation.label}
                        {time && (
                          <span className="ml-1 tabular-nums text-caption font-normal text-muted-foreground">
                            {time}
                          </span>
                        )}
                      </span>
                    </div>
                    {cell?.filename && cell.filename !== deliverable.requiredFilename && (
                      <p className="break-all font-mono text-caption text-muted-foreground">
                        {cell.filename}
                      </p>
                    )}
                    {archiveCheck && (
                      <p className={cn('text-caption', archiveCheck.tone)}>{archiveCheck.text}</p>
                    )}
                  </div>
                );
              })}
            </div>

            <Button
              id={viewButtonDomId(student.studentMssv)}
              type="button"
              variant="outline"
              size="sm"
              className="min-h-10 w-full"
              onClick={() => onSelectStudent(student.studentMssv)}
              disabled={!hasAnyDownload}
            >
              Xem bài nộp
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
