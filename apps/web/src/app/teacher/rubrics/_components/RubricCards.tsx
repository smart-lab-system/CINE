'use client';

import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import type { QsRubricListRow } from '../filter-qs-rubrics';

interface RubricCardsProps {
  rows: QsRubricListRow[];
}

/**
 * Danh sách thẻ rubric theo câu hỏi ở viewport hẹp (< 820px),
 * thay cho bảng nhiều cột để tránh cắt cột hoặc cuộn ngang trên 390px.
 */
export function RubricCards({ rows }: RubricCardsProps) {
  return (
    <ul role="list" className="flex flex-col gap-3 p-3">
      {rows.map((row) => {
        const isMulti = row.isMultiApproach ?? row.approachCount > 1;
        return (
          <li key={row.id}>
            <Link
              href={`/teacher/rubrics/${row.id}`}
              className="flex flex-col gap-2.5 rounded-xl border border-border bg-surface p-4 shadow-sm transition-colors hover:border-primary/40 hover:bg-surface-2/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 break-words font-semibold leading-snug text-foreground">
                  {row.name}
                  {row.readOnly ? (
                    <Badge variant="outline" className="ml-2 align-middle">
                      Chỉ xem
                    </Badge>
                  ) : null}
                </p>
                <Badge variant={isMulti ? 'primary' : 'outline'} className="shrink-0 tabular-nums">
                  {row.approachCount} cách giải
                </Badge>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-small text-muted-foreground">
                <span className="min-w-0 break-words">{row.courseLabel}</span>
                {typeof row.stepCount === 'number' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{row.stepCount} bước</span>
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2 text-caption text-muted-foreground">
                <span className="min-w-0 break-words">{row.createdByName}</span>
                <span className="shrink-0 tabular-nums">{row.createdTermLabel}</span>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
