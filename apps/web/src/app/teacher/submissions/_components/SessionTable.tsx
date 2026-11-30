'use client';

import * as React from 'react';
import Link from 'next/link';
import { Archive, ArchiveRestore, CircleCheck, ClipboardCheck, Eye, RotateCcw } from 'lucide-react';
import type { SessionGroup } from '@/lib/submission-attention';
import { EXAM_TYPE_LABELS } from '@/lib/exam-session-display';
import { NARROW_LIST_QUERY, useMediaQuery } from '@/hooks/useMediaQuery';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { SessionStatusCell, formatShortDateTime } from './SessionStatusCell';
import { SubmissionSessionCards } from './SubmissionSessionCards';

/** Icon một mình không phải nhãn đọc được - mỗi nút có aria-label VÀ tooltip. */
function IconAction({
  label, icon: Icon, onClick, href,
}: {
  label: string;
  icon: typeof Eye;
  onClick?: () => void;
  href?: string;
}) {
  const body = (
    <span
      className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border
                 text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </span>
  );
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {href ? (
          <Link href={href} aria-label={label}>{body}</Link>
        ) : (
          <button type="button" aria-label={label} onClick={onClick}>{body}</button>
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
 * MỘT <table> cho cả trang ở viewport >= 820px - tiêu đề nhóm là <tr> gộp cột BÊN TRONG bảng đó.
 * Dưới 820px chuyển sang `SubmissionSessionCards` để không cắt mất cột Tình trạng và Thao tác.
 */
export function SessionTable({ groups, now, onArchive, onCloseAttention }: SessionTableProps) {
  const isNarrow = useMediaQuery(NARROW_LIST_QUERY);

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
      <div className="overflow-x-auto rounded-xl border border-border bg-surface">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="min-w-[15rem]">Phiên thi</TableHead>
              <TableHead>Loại</TableHead>
              <TableHead>Thời gian</TableHead>
              <TableHead>Phòng</TableHead>
              <TableHead>Tình trạng</TableHead>
              <TableHead className="text-right">Thao tác</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {groups.map((group) => (
              // Fragment PHẢI mang key: hai <TableRow> anh em trong một vòng map.
              <React.Fragment key={group.key}>
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={6} className="bg-surface-2/60 font-semibold text-foreground">
                    {group.className ?? 'Không gắn lớp'}
                    <span className="ml-2 font-normal text-caption text-muted-foreground">
                      {group.sessions.length} phiên
                      {group.sessions[0] ? ` · ${group.sessions[0].expectedCount} sinh viên` : ''}
                      {group.attentionCount > 0 ? ` · ${group.attentionCount} cần chú ý` : ''}
                    </span>
                  </TableCell>
                </TableRow>
                {group.sessions.map((item) => (
                  <TableRow
                    key={item.id}
                    className={cn(item.attentionClosedAt !== null && 'opacity-60')}
                  >
                    <TableCell className="font-medium text-foreground">{item.name}</TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {EXAM_TYPE_LABELS[item.examType] ?? item.examType}
                    </TableCell>
                    <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">
                      {formatShortDateTime(item.startTime)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {item.roomName}
                    </TableCell>
                    <TableCell><SessionStatusCell item={item} now={now} /></TableCell>
                    <TableCell className="whitespace-nowrap text-right">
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
                          label={item.attentionClosedAt !== null ? 'Mở lại phiên' : 'Khép phiên'}
                          icon={item.attentionClosedAt !== null ? RotateCcw : CircleCheck}
                          onClick={() => onCloseAttention(item.id, item.attentionClosedAt === null)}
                        />
                        <IconAction
                          label={item.archivedAt !== null ? 'Bỏ lưu trữ' : 'Lưu trữ phiên'}
                          icon={item.archivedAt !== null ? ArchiveRestore : Archive}
                          onClick={() => onArchive(item.id, item.archivedAt === null)}
                        />
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </React.Fragment>
            ))}
          </TableBody>
        </Table>
      </div>
    </TooltipProvider>
  );
}
