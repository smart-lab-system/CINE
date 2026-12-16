'use client';

import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { DashboardMetrics, PriorityFilter } from '../dashboard-triage';

interface DashboardKpiGridProps {
  metrics: DashboardMetrics;
  activeFilter: PriorityFilter;
  onSelectFilter: (filter: PriorityFilter) => void;
}

export function DashboardKpiGrid({
  metrics,
  activeFilter,
  onSelectFilter,
}: DashboardKpiGridProps) {
  // Thẻ này nhảy tới loại việc đầu tiên còn có mục, theo thứ tự ưu tiên của Hộp ưu tiên; hết cả ba thì ở lại "sự cố".
  const attentionTargetFilter: PriorityFilter =
    metrics.issueSessionCount > 0
      ? 'issues'
      : metrics.missingRubricCount > 0
        ? 'missing_rubric'
        : metrics.missingTestBundleCount > 0
          ? 'missing_test_bundle'
          : 'issues';
  const isAttentionActive = activeFilter === attentionTargetFilter;

  return (
    <section aria-label="Chỉ số tổng quan học kỳ">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => onSelectFilter('all')}
          aria-pressed={activeFilter === 'all'}
          className={cn(
            'card-elevated flex flex-col gap-3 p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70',
            activeFilter === 'all' &&
              'border-primary/50 bg-primary-subtle/35 ring-2 ring-primary/15',
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-small font-medium text-muted-foreground">
              Phiên thi học kỳ
            </span>
            <span className="icon-chip h-9 w-9 bg-primary-subtle text-primary">
              <CalendarClock className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-display tabular-nums text-foreground">
              {metrics.totalSessions}
            </span>
            <span className="text-caption text-muted-foreground">phiên</span>
          </div>
          <p className="text-caption text-muted-foreground">
            {metrics.scheduledCount} phiên đã lên lịch sắp tới
          </p>
        </button>

        <button
          type="button"
          onClick={() => onSelectFilter(attentionTargetFilter)}
          aria-pressed={isAttentionActive}
          className={cn(
            'card-elevated flex flex-col gap-3 p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70',
            isAttentionActive &&
              'border-danger/50 bg-danger-subtle/35 ring-2 ring-danger/15',
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-small font-medium text-muted-foreground">
              Cần xử lý sự cố
            </span>
            <span
              className={cn(
                'icon-chip h-9 w-9',
                metrics.attentionCount > 0
                  ? 'bg-danger-subtle text-danger-strong'
                  : 'bg-surface-2 text-muted-foreground',
              )}
            >
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-display tabular-nums text-foreground">
              {metrics.attentionCount}
            </span>
            <span className="text-caption text-muted-foreground">mục</span>
          </div>
          <p className="text-caption text-muted-foreground">
            {metrics.issueSessionCount} sự cố thu bài · {metrics.missingRubricCount} thiếu Rubric ·{' '}
            {metrics.missingTestBundleCount} thiếu gói test
          </p>
        </button>

        <div className="rounded-lg border border-border bg-card p-4 shadow-sm">
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-small font-medium text-muted-foreground">
                Tỷ lệ thu bài đủ
              </span>
              <span className="icon-chip h-9 w-9 bg-accent-subtle text-accent-strong">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-display tabular-nums text-foreground">
                {metrics.completenessRate !== null ? `${metrics.completenessRate}%` : '—'}
              </span>
            </div>
            <p className="text-caption text-muted-foreground">
              {metrics.expectedTotal > 0
                ? `${metrics.fullySubmittedTotal}/${metrics.expectedTotal} bài ở các phiên đã mở`
                : 'Chưa có phiên đã mở để thống kê'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onSelectFilter('ready_to_grade')}
          aria-pressed={activeFilter === 'ready_to_grade'}
          className={cn(
            'card-elevated flex flex-col gap-3 p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70',
            activeFilter === 'ready_to_grade' &&
              'border-success/50 bg-success-subtle/35 ring-2 ring-success/15',
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-small font-medium text-muted-foreground">
              Sẵn sàng chấm điểm
            </span>
            <span className="icon-chip h-9 w-9 bg-success-subtle text-success-strong">
              <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-display tabular-nums text-foreground">
              {metrics.readyToGradeCount}
            </span>
            <span className="text-caption text-muted-foreground">phiên</span>
          </div>
          <p className="text-caption text-muted-foreground">
            Đã hoàn thành và có Rubric chấm điểm
          </p>
        </button>
      </div>
    </section>
  );
}
