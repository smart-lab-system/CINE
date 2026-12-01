'use client';

import Link from 'next/link';
import {
  ChevronRight,
  ClipboardCheck,
  FileCheck2,
  Inbox,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import {
  EXAM_SESSION_STATUS_BADGE_CLASS,
  EXAM_TYPE_LABELS,
  type getDisplaySessionStatus,
} from '@/lib/exam-session-display';

type DisplaySessionStatus = ReturnType<typeof getDisplaySessionStatus>;
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

export interface SubmissionDetailHeaderProps {
  sessionId: string;
  sessionName: string;
  sessionCode?: string | null;
  examType?: string | null;
  courseName?: string | null;
  className?: string | null;
  roomName?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  displayStatus: DisplaySessionStatus | null;
  totalStudents: number;
  fullySubmitted: number;
  issueCount: number;
  pendingOrAbsentCount: number;
  deliverableNames: string[];
  isRechecking: boolean;
  onRecheck: () => void;
}

function formatDateTimeRange(startIso?: string | null, endIso?: string | null): string | null {
  if (!startIso) return null;
  const start = new Date(startIso);
  if (Number.isNaN(start.getTime())) return null;
  const datePart = start.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const startTime = start.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
  });
  if (!endIso) return `${datePart} · ${startTime}`;
  const end = new Date(endIso);
  if (Number.isNaN(end.getTime())) return `${datePart} · ${startTime}`;
  const endTime = end.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${datePart} · ${startTime}–${endTime}`;
}

export function computeDetailCompletionPercent(fullySubmitted: number, totalStudents: number): number {
  const expected = Math.max(0, totalStudents);
  const submitted = Math.max(0, fullySubmitted);
  if (expected === 0) return 0;
  if (submitted >= expected) return 100;
  return Math.min(99, Math.round((submitted / expected) * 100));
}

export function SubmissionDetailHeader({
  sessionId,
  sessionName,
  sessionCode,
  examType,
  courseName,
  className,
  roomName,
  startTime,
  endTime,
  displayStatus,
  totalStudents,
  fullySubmitted,
  issueCount,
  pendingOrAbsentCount,
  deliverableNames,
  isRechecking,
  onRecheck,
}: SubmissionDetailHeaderProps) {
  const completionPercent = computeDetailCompletionPercent(fullySubmitted, totalStudents);
  const timeRange = formatDateTimeRange(startTime, endTime);
  const examTypeLabel = examType ? (EXAM_TYPE_LABELS[examType as keyof typeof EXAM_TYPE_LABELS] ?? examType) : null;

  const progressTone =
    totalStudents > 0 && fullySubmitted >= totalStudents && issueCount === 0
      ? 'bg-success'
      : issueCount > 0
        ? 'bg-danger'
        : 'bg-warning';

  const metaParts = [
    courseName,
    className ? `Lớp ${className}` : null,
    roomName ? `Phòng ${roomName}` : null,
    timeRange,
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Điều hướng phân cấp" className="flex flex-wrap items-center gap-1.5 text-caption text-muted-foreground">
        <Link
          href="/teacher/submissions"
          className="transition-colors hover:text-foreground hover:underline"
        >
          Quản lý bài thu
        </Link>
        <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="font-medium text-foreground">Chi tiết bài thu</span>
      </nav>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="icon-chip mt-0.5 h-10 w-10 shrink-0 bg-gradient-to-br from-primary to-accent text-white shadow-sm">
            <Inbox className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-h1 text-foreground">{sessionName}</h1>
              {displayStatus && (
                <Badge variant={displayStatus.variant} className={EXAM_SESSION_STATUS_BADGE_CLASS}>
                  {displayStatus.label}
                </Badge>
              )}
              {examTypeLabel && (
                <Badge variant="outline" className="text-caption">
                  {examTypeLabel}
                </Badge>
              )}
              {sessionCode && (
                <span className="font-mono text-caption text-muted-foreground">{sessionCode}</span>
              )}
            </div>
            {metaParts.length > 0 && (
              <p className="text-small text-muted-foreground">{metaParts.join(' · ')}</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:shrink-0 sm:gap-2.5">
          <TooltipProvider delayDuration={200}>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isRechecking}
                  onClick={onRecheck}
                >
                  {isRechecking ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  )}
                  Kiểm lại
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                Chạy lại phép kiểm file nén cho các bài lỗi - không đụng bài nộp, không cần sinh
                viên nộp lại.
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
          <Button asChild size="sm">
            <Link href={`/teacher/grading?sessionId=${sessionId}`}>
              <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
              Chấm điểm
            </Link>
          </Button>
        </div>
      </div>

      {/* Dải tóm tắt nhanh 4 chỉ số gọn gàng */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-3.5 shadow-sm">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-caption font-medium text-muted-foreground">Đã nộp đủ</span>
            <span className="text-caption font-semibold tabular-nums text-foreground">
              {completionPercent}%
            </span>
          </div>
          <p className="text-h3 font-bold tabular-nums text-foreground">
            {fullySubmitted}/{totalStudents}
          </p>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={cn('h-full rounded-full transition-all', progressTone)}
              style={{ width: `${completionPercent}%` }}
            />
          </div>
          <span className="text-caption text-muted-foreground">
            sinh viên đã nộp đủ {deliverableNames.length} file bắt buộc
          </span>
        </div>

        <div className="flex flex-col justify-between gap-1 rounded-xl border border-border bg-card p-3.5 shadow-sm">
          <span className="text-caption font-medium text-muted-foreground">Thiếu file / Lỗi nén</span>
          <p
            className={cn(
              'text-h3 font-bold tabular-nums',
              issueCount > 0 ? 'text-danger-strong' : 'text-foreground',
            )}
          >
            {issueCount}
          </p>
          <span className="text-caption text-muted-foreground">sinh viên cần kiểm tra</span>
        </div>

        <div className="flex flex-col justify-between gap-1 rounded-xl border border-border bg-card p-3.5 shadow-sm">
          <span className="text-caption font-medium text-muted-foreground">Chưa nộp / Vắng thi</span>
          <p className="text-h3 font-bold tabular-nums text-foreground">{pendingOrAbsentCount}</p>
          <span className="text-caption text-muted-foreground">chưa có file hợp lệ</span>
        </div>

        <div className="flex flex-col justify-between gap-1 rounded-xl border border-border bg-card p-3.5 shadow-sm">
          <span className="flex items-center gap-1.5 text-caption font-medium text-muted-foreground">
            <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
            File bắt buộc
          </span>
          <p className="text-h3 font-bold tabular-nums text-foreground">
            {deliverableNames.length}
          </p>
          <span
            className="truncate font-mono text-caption text-muted-foreground"
            title={deliverableNames.join(', ')}
          >
            {deliverableNames.length > 0 ? deliverableNames.join(', ') : 'Chưa khai báo'}
          </span>
        </div>
      </div>
    </div>
  );
}
