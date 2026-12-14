'use client';

import { CheckCircle2, FileWarning, Scale, Sparkles } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { safeCoveragePercent, type QaBoardSummary } from '@/lib/rubric-board';
import { cn } from '@/lib/utils';

export function RubricKpiStrip({
  summary,
  onOpenProposals,
}: {
  summary: QaBoardSummary;
  onOpenProposals: () => void;
}) {
  const readyPct = safeCoveragePercent(summary.readyRubrics, summary.totalRubrics);
  const hasUnpriced = summary.currentErrorCount > summary.pricedErrorCount;

  return (
    <section aria-label="Tổng quan bảng lỗi" className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Card className="bg-card">
        <CardContent className="flex flex-col gap-2 p-4">
          <div className="flex items-center justify-between text-caption font-medium text-muted-foreground">
            <span>Rubric sẵn sàng</span>
            <CheckCircle2 className="h-4 w-4 text-success-strong" aria-hidden="true" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-h2 font-bold tabular-nums text-foreground">
              {summary.readyRubrics}/{summary.totalRubrics}
            </span>
            <span className="text-caption text-muted-foreground">({readyPct}%)</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-success transition-all"
              style={{ width: `${readyPct}%` }}
            />
          </div>
        </CardContent>
      </Card>

      <Card className="bg-card">
        <CardContent className="flex flex-col gap-1.5 p-4">
          <div className="flex items-center justify-between text-caption font-medium text-muted-foreground">
            <span>Lỗi trong rubric này</span>
            <FileWarning className="h-4 w-4 text-primary" aria-hidden="true" />
          </div>
          <div className="text-h2 font-bold tabular-nums text-foreground">
            {summary.currentErrorCount}
          </div>
          <p className="text-caption text-muted-foreground">
            {summary.autoCount} tự động · {summary.aiCount} AI đọc bài
          </p>
        </CardContent>
      </Card>

      <Card className="bg-card">
        <CardContent className="flex flex-col gap-2 p-4">
          <div className="flex items-center justify-between text-caption font-medium text-muted-foreground">
            <span>Đã đặt điểm trừ</span>
            <Scale
              className={cn('h-4 w-4', hasUnpriced ? 'text-warning-strong' : 'text-accent-strong')}
              aria-hidden="true"
            />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-h2 font-bold tabular-nums text-foreground">
              {summary.pricedErrorCount}/{summary.currentErrorCount}
            </span>
            <span className={cn('text-caption font-medium', hasUnpriced ? 'text-warning-strong' : 'text-muted-foreground')}>
              ({summary.pricedPercent}%)
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
            <div
              className={cn('h-full rounded-full transition-all', hasUnpriced ? 'bg-warning' : 'bg-accent-strong')}
              style={{ width: `${summary.pricedPercent}%` }}
            />
          </div>
        </CardContent>
      </Card>

      <Card className={cn('bg-card', summary.pendingProposals > 0 && 'border-warning/50')}>
        <CardContent className="flex flex-col gap-1.5 p-4">
          <div className="flex items-center justify-between text-caption font-medium text-muted-foreground">
            <span>AI đề xuất chờ duyệt</span>
            <Sparkles
              className={cn('h-4 w-4', summary.pendingProposals > 0 ? 'text-warning-strong' : 'text-muted-foreground')}
              aria-hidden="true"
            />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-h2 font-bold tabular-nums text-foreground">
              {summary.pendingProposals}
            </span>
            {summary.pendingProposals > 0 ? (
              <button
                type="button"
                onClick={onOpenProposals}
                className="text-caption font-semibold text-primary underline-offset-2 hover:underline"
              >
                Xem đề xuất
              </button>
            ) : (
              <span className="text-caption text-muted-foreground">Không có</span>
            )}
          </div>
          <p className="text-caption text-muted-foreground">
            {summary.pendingProposals > 0
              ? 'Đang bị loại khỏi điểm cho tới khi duyệt'
              : 'Mọi đề xuất đã được xử lý'}
          </p>
        </CardContent>
      </Card>
    </section>
  );
}
