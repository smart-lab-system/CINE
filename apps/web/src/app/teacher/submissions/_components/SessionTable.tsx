'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  ClipboardCheck,
  Eye,
  RotateCcw,
} from 'lucide-react';
import type { SessionOverviewItem } from '@/lib/api/submissions';
import { getAttentionReasons, type SessionGroup } from '@/lib/submission-attention';
import { EXAM_TYPE_LABELS } from '@/lib/exam-session-display';
import { NARROW_LIST_QUERY, useMediaQuery } from '@/hooks/useMediaQuery';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { SessionStatusCell, formatShortDateTime } from './SessionStatusCell';
import { SubmissionSessionCards } from './SubmissionSessionCards';

export function computeSubmissionProgress(item: SessionOverviewItem): {
  submitted: number;
  expected: number;
  percent: number;
  barToneClass: string;
} {
  const expected = Math.max(0, item.expectedCount ?? 0);
  const submitted = Math.max(0, item.fullySubmittedCount ?? 0);
  const percent =
    expected > 0
      ? submitted >= expected
        ? 100
        : Math.min(99, Math.round((submitted / expected) * 100))
      : 0;

  let barToneClass = 'bg-success';
  if (item.attendedNoSubmissionCount > 0) {
    barToneClass = 'bg-danger';
  } else if (
    item.partialCount > 0 ||
    item.archiveIssueCount > 0 ||
    (expected > 0 && submitted < expected)
  ) {
    barToneClass = 'bg-warning';
  }

  return { submitted, expected, percent, barToneClass };
}

function IconAction({
  label,
  icon: Icon,
  onClick,
  href,
}: {
  label: string;
  icon: typeof Eye;
  onClick?: () => void;
  href?: string;
}) {
  const body = (
    <span
      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-surface
                 text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </span>
  );
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {href ? (
          <Link href={href} aria-label={label}>
            {body}
          </Link>
        ) : (
          <button type="button" aria-label={label} onClick={onClick}>
            {body}
          </button>
        )}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

interface SessionTableProps {
  groups: SessionGroup[];
  now: number;
  onArchive: (id: string, on: boolean) => void;
  onCloseAttention: (id: string, on: boolean) => void;
}

/**
 * MỘT <table> toàn chiều rộng ở viewport >= 820px với 5 cột thoáng rộng:
 * Phiên thi | Thời gian & Phòng | Tiến độ thu | Tình trạng | Thao tác.
 * Nhóm lớp là <tr> gộp cột có nút bấm thu gọn / mở rộng.
 */
export function SessionTable({
  groups,
  now,
  onArchive,
  onCloseAttention,
}: SessionTableProps) {
  const isNarrow = useMediaQuery(NARROW_LIST_QUERY);
  const [collapsedGroups, setCollapsedGroups] = React.useState<Set<string>>(() => new Set());

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  if (isNarrow) {
    return (
      <SubmissionSessionCards
        groups={groups}
        now={now}
        onArchive={onArchive}
        onCloseAttention={onCloseAttention}
      />
    );
  }

  return (
    <TooltipProvider delayDuration={200}>
      <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="min-w-[18rem]">Phiên thi</TableHead>
              <TableHead className="min-w-[10rem]">Thời gian &amp; Phòng</TableHead>
              <TableHead className="min-w-[9.5rem]">Tiến độ thu</TableHead>
              <TableHead className="min-w-[12rem]">Tình trạng</TableHead>
              <TableHead className="text-right">Thao tác</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {groups.map((group) => {
              const isCollapsed = collapsedGroups.has(group.key);
              const studentCount = group.sessions[0]?.expectedCount ?? 0;

              return (
                <React.Fragment key={group.key}>
                  <TableRow className="bg-surface-2/60 hover:bg-surface-2/80">
                    <TableCell colSpan={5} className="p-0">
                      <button
                        type="button"
                        aria-expanded={!isCollapsed}
                        onClick={() => toggleGroup(group.key)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          {isCollapsed ? (
                            <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                          )}
                          <span className="font-semibold text-foreground">
                            {group.className ?? 'Không gắn lớp'}
                          </span>
                          <span className="text-caption font-normal text-muted-foreground">
                            {group.sessions.length} phiên · {studentCount} sinh viên
                          </span>
                        </div>
                        {group.attentionCount > 0 && (
                          <Badge variant="warning" className="shrink-0">
                            {group.attentionCount} cần chú ý
                          </Badge>
                        )}
                      </button>
                    </TableCell>
                  </TableRow>

                  {!isCollapsed &&
                    group.sessions.map((item) => {
                      const progress = computeSubmissionProgress(item);
                      const hasRed = getAttentionReasons(item, now).some(
                        (r) => r.kind === 'attended-no-submission',
                      );
                      return (
                        <TableRow
                          key={item.id}
                          className={cn(
                            item.attentionClosedAt != null && 'opacity-60',
                            hasRed && 'bg-danger/5',
                          )}
                        >
                          <TableCell className="align-middle">
                            <div className="flex flex-col gap-1">
                              <Link
                                href={`/teacher/submissions/${item.id}`}
                                className="font-medium text-foreground hover:text-accent hover:underline"
                              >
                                {item.name}
                              </Link>
                              <div className="flex flex-wrap items-center gap-1.5 text-caption text-muted-foreground">
                                <Badge variant="outline" className="px-1.5 py-0 text-[11px]">
                                  {EXAM_TYPE_LABELS[item.examType] ?? item.examType}
                                </Badge>
                                <span className="font-mono">{item.code}</span>
                              </div>
                            </div>
                          </TableCell>

                          <TableCell className="whitespace-nowrap align-middle text-small text-muted-foreground">
                            <div className="flex flex-col gap-0.5">
                              <span className="tabular-nums text-foreground">
                                {formatShortDateTime(item.startTime)}
                              </span>
                              <span className="text-caption">Phòng {item.roomName}</span>
                            </div>
                          </TableCell>

                          <TableCell className="align-middle">
                            <div className="flex w-36 flex-col gap-1">
                              <div className="flex items-baseline justify-between text-caption">
                                <span className="font-medium text-foreground tabular-nums">
                                  {progress.submitted}/{progress.expected}
                                </span>
                                <span className="text-muted-foreground tabular-nums">
                                  {progress.percent}%
                                </span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                <div
                                  className={cn(
                                    'h-full rounded-full transition-all',
                                    progress.barToneClass,
                                  )}
                                  style={{ width: `${progress.percent}%` }}
                                />
                              </div>
                            </div>
                          </TableCell>

                          <TableCell className="align-middle">
                            <SessionStatusCell item={item} now={now} />
                          </TableCell>

                          <TableCell className="whitespace-nowrap text-right align-middle">
                            <span className="inline-flex gap-1">
                              <IconAction
                                label="Xem chi tiết phiên"
                                icon={Eye}
                                href={`/teacher/submissions/${item.id}`}
                              />
                              <IconAction
                                label="Chấm điểm"
                                icon={ClipboardCheck}
                                href={`/teacher/grading?sessionId=${item.id}`}
                              />
                              <IconAction
                                label={
                                  item.attentionClosedAt !== null
                                    ? 'Mở lại phiên'
                                    : 'Khép phiên'
                                }
                                icon={item.attentionClosedAt !== null ? RotateCcw : CircleCheck}
                                onClick={() =>
                                  onCloseAttention(item.id, item.attentionClosedAt === null)
                                }
                              />
                              <IconAction
                                label={
                                  item.archivedAt !== null ? 'Bỏ lưu trữ' : 'Lưu trữ phiên'
                                }
                                icon={item.archivedAt !== null ? ArchiveRestore : Archive}
                                onClick={() => onArchive(item.id, item.archivedAt === null)}
                              />
                            </span>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                </React.Fragment>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </TooltipProvider>
  );
}
