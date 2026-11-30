'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  MapPin,
  Radio,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  formatSessionTimeWindow,
  type LiveBannerSession,
  type LiveBannerStage,
} from '../dashboard-triage';

interface LiveActivityBannerProps {
  liveSessions: LiveBannerSession[];
}

const STAGE_META: Record<
  LiveBannerStage,
  {
    badgeVariant: 'warning' | 'accent' | 'info';
    label: string;
    dotClass: string;
    borderClass: string;
    ctaLabel: string;
  }
> = {
  collecting: {
    badgeVariant: 'warning',
    label: 'Đang thu bài',
    dotClass: 'bg-warning',
    borderClass: 'border-warning/40',
    ctaLabel: 'Theo dõi thu bài',
  },
  active: {
    badgeVariant: 'accent',
    label: 'Đang diễn ra',
    dotClass: 'bg-accent',
    borderClass: 'border-accent/40',
    ctaLabel: 'Mở phòng thi',
  },
  starting_soon: {
    badgeVariant: 'info',
    label: 'Sắp mở thi',
    dotClass: 'bg-info',
    borderClass: 'border-info/40',
    ctaLabel: 'Kiểm tra phiên thi',
  },
};

export function LiveActivityBanner({ liveSessions }: LiveActivityBannerProps) {
  const sessionSignature = liveSessions.map((item) => item.session.id).join('|');
  const [selection, setSelection] = useState<{ signature: string; index: number }>({
    signature: sessionSignature,
    index: 0,
  });
  const [copiedState, setCopiedState] = useState<{
    signature: string;
    code: string | null;
  }>({
    signature: sessionSignature,
    code: null,
  });
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, [sessionSignature]);

  if (liveSessions.length === 0) {
    return (
      <section
        aria-label="Hoạt động phiên thi trực tiếp"
        className="overflow-hidden rounded-xl border border-border bg-card shadow-sm"
      >
        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="min-w-0 space-y-1.5">
            <Badge variant="default">
              <span
                className="h-2 w-2 rounded-full bg-muted-foreground/60"
                aria-hidden="true"
              />
              Không có hoạt động trực tiếp
            </Badge>
            <div className="space-y-0.5">
              <h2 className="text-h3 text-foreground">Hiện tại không có hoạt động nào</h2>
              <p className="text-small text-muted-foreground">
                Chưa có phiên thi nào đang thu bài, đang diễn ra hoặc sắp mở trong 60 phút tới.
              </p>
            </div>
          </div>

          <Button
            asChild
            variant="outline"
            size="sm"
            className="shrink-0 self-start sm:self-center"
          >
            <Link href="/teacher/exam-sessions">
              Quản lý kỳ thi
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </section>
    );
  }

  const effectiveIndex = selection.signature === sessionSignature ? selection.index : 0;
  const safeIndex = Math.min(Math.max(effectiveIndex, 0), liveSessions.length - 1);
  const active = liveSessions[safeIndex];
  const { session, stage, totalIssues, minutesUntilStart } = active;
  const meta = STAGE_META[stage];

  const ctaHref =
    stage === 'collecting'
      ? `/teacher/submissions/${session.id}`
      : `/teacher/exam-sessions/${session.id}`;

  const progressPct =
    session.expectedCount > 0
      ? Math.min(100, Math.round((session.fullySubmittedCount / session.expectedCount) * 100))
      : 0;

  const handleCopyCode = async () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      return;
    }
    try {
      await navigator.clipboard.writeText(session.code);
      setCopiedState({ signature: sessionSignature, code: session.code });
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopiedState((prev) =>
          prev.signature === sessionSignature
            ? { signature: sessionSignature, code: null }
            : prev,
        );
      }, 2000);
    } catch {
      // Clipboard write may be blocked in restricted browser contexts.
    }
  };

  const handlePrev = () => {
    const nextIndex = safeIndex <= 0 ? liveSessions.length - 1 : safeIndex - 1;
    setSelection({ signature: sessionSignature, index: nextIndex });
  };

  const handleNext = () => {
    const nextIndex = (safeIndex + 1) % liveSessions.length;
    setSelection({ signature: sessionSignature, index: nextIndex });
  };

  const isCopied =
    copiedState.signature === sessionSignature && copiedState.code === session.code;

  return (
    <section
      aria-label="Hoạt động phiên thi trực tiếp"
      className={cn(
        'overflow-hidden rounded-xl border bg-card shadow-sm',
        meta.borderClass,
      )}
    >
      <div className="flex flex-col gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={meta.badgeVariant}>
              <span
                className={cn('h-2 w-2 rounded-full', meta.dotClass)}
                aria-hidden="true"
              />
              {meta.label}
              {stage === 'starting_soon' && minutesUntilStart !== null
                ? ` · Còn ${minutesUntilStart} phút`
                : ''}
            </Badge>

            <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface-2 px-2.5 py-1 font-mono text-caption font-semibold text-foreground">
              {session.code}
            </span>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void handleCopyCode()}
              aria-label={`Sao chép mã phiên ${session.code}`}
              className="h-7 px-2 text-caption"
            >
              {isCopied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-success-strong" aria-hidden="true" />
                  <span className="text-success-strong">Đã chép</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Chép mã</span>
                </>
              )}
            </Button>
          </div>

          <Badge variant="outline" className="font-mono">
            {session.examType}
          </Badge>
        </div>

        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <h2 className="truncate text-h2 text-foreground">{session.name}</h2>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-small text-muted-foreground">
              {session.className && (
                <span className="inline-flex items-center gap-1.5">
                  <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{session.className}</span>
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{session.roomName}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{formatSessionTimeWindow(session.startTime, session.endTime)}</span>
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Button asChild>
              <Link href={ctaHref}>
                {meta.ctaLabel}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-12 sm:items-center">
          <div className="space-y-1.5 sm:col-span-7">
            <div className="flex items-center justify-between text-caption">
              <span className="text-muted-foreground">Tiến độ thu bài</span>
              <span className="font-semibold tabular-nums text-foreground">
                {session.expectedCount > 0
                  ? `${session.fullySubmittedCount}/${session.expectedCount} bài (${progressPct}%)`
                  : `${session.fullySubmittedCount} bài đã nộp`}
              </span>
            </div>
            <div
              className="h-2 w-full overflow-hidden rounded-full bg-surface-2"
              role="progressbar"
              aria-label="Tiến độ thu bài của phiên hiện tại"
              aria-valuenow={progressPct}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className={cn(
                  'h-full rounded-full transition-[width] duration-300 ease-smooth motion-reduce:transition-none',
                  totalIssues > 0 ? 'bg-warning' : 'bg-accent',
                )}
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          <div className="sm:col-span-5">
            {totalIssues > 0 ? (
              <div className="flex items-center gap-2 rounded-lg border border-danger/25 bg-danger-subtle px-3 py-2 text-caption text-danger-strong">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 truncate font-medium">
                  {totalIssues} sự cố cần kiểm tra (
                  {[
                    session.attendedNoSubmissionCount > 0
                      ? `${session.attendedNoSubmissionCount} chưa nộp`
                      : null,
                    session.invalidFileCount > 0
                      ? `${session.invalidFileCount} file lỗi`
                      : null,
                    session.archiveIssueCount > 0
                      ? `${session.archiveIssueCount} lỗi nén`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                  )
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-lg border border-border bg-surface-2 px-3 py-2 text-caption text-muted-foreground">
                <Radio className="h-4 w-4 shrink-0 text-accent-strong" aria-hidden="true" />
                <span>Chưa ghi nhận sự cố thu bài bất thường</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {liveSessions.length >= 2 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-surface-2/70 px-4 py-2.5 sm:px-5">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="shrink-0 text-caption font-semibold text-muted-foreground">
              Đang hoạt động ({liveSessions.length})
            </span>
            <div
              className="flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto whitespace-nowrap"
              role="tablist"
              aria-label="Chọn phiên thi trực tiếp"
            >
              {liveSessions.map((item, idx) => {
                const isSelected = idx === safeIndex;
                const itemMeta = STAGE_META[item.stage];
                return (
                  <button
                    key={item.session.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() =>
                      setSelection({ signature: sessionSignature, index: idx })
                    }
                    className={cn(
                      'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-caption font-medium transition-colors',
                      isSelected
                        ? 'border-primary/40 bg-card text-primary shadow-sm'
                        : 'border-transparent bg-transparent text-muted-foreground hover:bg-card/70 hover:text-foreground',
                    )}
                  >
                    <span
                      className={cn('h-1.5 w-1.5 rounded-full', itemMeta.dotClass)}
                      aria-hidden="true"
                    />
                    <span className="font-mono">{item.session.code}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={handlePrev}
              aria-label="Phiên trực tiếp trước"
              className="h-7 w-7"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={handleNext}
              aria-label="Phiên trực tiếp tiếp theo"
              className="h-7 w-7"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
