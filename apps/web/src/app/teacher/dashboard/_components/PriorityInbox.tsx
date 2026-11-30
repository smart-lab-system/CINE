'use client';

import Link from 'next/link';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type {
  PriorityCategory,
  PriorityFilter,
  PriorityItem,
} from '../dashboard-triage';

interface PriorityInboxProps {
  items: PriorityItem[];
  activeFilter: PriorityFilter;
  onFilterChange: (filter: PriorityFilter) => void;
}

interface FilterTab {
  key: PriorityFilter;
  label: string;
  dotClass: string;
}

const FILTER_TABS: FilterTab[] = [
  { key: 'all', label: 'Tất cả', dotClass: 'bg-primary' },
  { key: 'issues', label: 'Sự cố thu bài', dotClass: 'bg-danger' },
  { key: 'missing_rubric', label: 'Thiếu Rubric', dotClass: 'bg-warning' },
  { key: 'ready_to_grade', label: 'Sẵn sàng chấm', dotClass: 'bg-success' },
];

const CATEGORY_STYLE: Record<
  PriorityCategory,
  { badgeVariant: 'destructive' | 'warning' | 'success'; dotClass: string }
> = {
  issues: { badgeVariant: 'destructive', dotClass: 'bg-danger' },
  missing_rubric: { badgeVariant: 'warning', dotClass: 'bg-warning' },
  ready_to_grade: { badgeVariant: 'success', dotClass: 'bg-success' },
};

const EMPTY_COPY: Record<PriorityFilter, { title: string; description: string }> = {
  all: {
    title: 'Mọi việc đều ổn định',
    description:
      'Không có sự cố thu bài, phiên thiếu Rubric hay phiên chờ chấm điểm nào trong phạm vi lọc hiện tại.',
  },
  issues: {
    title: 'Không có sự cố thu bài',
    description: 'Tất cả phiên thi đang hiển thị đều không ghi nhận bài thiếu hoặc lỗi file nén.',
  },
  missing_rubric: {
    title: 'Các phiên thi đã gắn Rubric',
    description: 'Không có phiên thi nào bị thiếu Rubric trong phạm vi lọc hiện tại.',
  },
  ready_to_grade: {
    title: 'Chưa có phiên sẵn sàng chấm',
    description: 'Các phiên hoàn thành và đã gắn Rubric sẽ xuất hiện tại đây để mở nhanh.',
  },
};

export function PriorityInbox({
  items,
  activeFilter,
  onFilterChange,
}: PriorityInboxProps) {
  const counts: Record<PriorityFilter, number> = {
    all: items.length,
    issues: items.filter((item) => item.category === 'issues').length,
    missing_rubric: items.filter((item) => item.category === 'missing_rubric').length,
    ready_to_grade: items.filter((item) => item.category === 'ready_to_grade').length,
  };

  const filteredItems =
    activeFilter === 'all'
      ? items
      : items.filter((item) => item.category === activeFilter);

  const empty = EMPTY_COPY[activeFilter];

  return (
    <section
      aria-labelledby="priority-inbox-heading"
      className="overflow-hidden rounded-xl border border-border bg-card shadow-sm"
    >
      <div className="flex flex-col gap-3 border-b border-border p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 id="priority-inbox-heading" className="text-h3 text-foreground">
              Việc cần ưu tiên xử lý
            </h2>
            <p className="text-caption text-muted-foreground">
              Mở nhanh đúng phiên thi cần kiểm tra bài nộp, gắn Rubric hoặc chấm điểm
            </p>
          </div>
          <Badge variant="default" className="shrink-0 tabular-nums">
            {filteredItems.length} mục
          </Badge>
        </div>

        <div
          role="tablist"
          aria-label="Lọc danh sách việc cần ưu tiên"
          data-testid="priority-filter-bar"
          className="flex flex-nowrap items-center gap-1 overflow-x-auto whitespace-nowrap pb-0.5"
        >
          {FILTER_TABS.map((tab) => {
            const isActive = activeFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onFilterChange(tab.key)}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-small font-medium transition-colors',
                  isActive
                    ? 'border-primary/35 bg-primary-subtle text-primary shadow-sm'
                    : 'border-transparent bg-surface-2/70 text-muted-foreground hover:bg-surface-2 hover:text-foreground',
                )}
              >
                <span
                  className={cn('h-2 w-2 shrink-0 rounded-full', tab.dotClass)}
                  aria-hidden="true"
                />
                <span>{tab.label}</span>
                <span
                  className={cn(
                    'rounded-full px-1.5 py-0.5 text-caption font-semibold tabular-nums',
                    isActive
                      ? 'bg-card text-primary'
                      : 'bg-card/80 text-muted-foreground',
                  )}
                >
                  {counts[tab.key]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {filteredItems.length === 0 ? (
        <div className="flex flex-col items-center gap-2.5 px-6 py-10 text-center">
          <span className="icon-chip h-11 w-11 bg-success-subtle text-success-strong">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          </span>
          <p className="text-body font-semibold text-foreground">{empty.title}</p>
          <p className="max-w-md text-small text-muted-foreground">{empty.description}</p>
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {filteredItems.map((item) => {
            const style = CATEGORY_STYLE[item.category];
            return (
              <li
                key={item.id}
                className="flex flex-col gap-3 p-4 transition-colors hover:bg-surface-2/50 sm:flex-row sm:items-center sm:justify-between sm:px-5"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <span
                    className={cn('mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full', style.dotClass)}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-body font-semibold text-foreground">
                        {item.title}
                      </span>
                      <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-caption text-muted-foreground">
                        {item.session.code}
                      </span>
                      <Badge variant={style.badgeVariant}>{item.badgeLabel}</Badge>
                    </div>
                    <p className="text-small text-muted-foreground">
                      {[item.session.className, item.session.roomName, item.subtitle]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                </div>

                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="shrink-0 self-start sm:self-center"
                >
                  <Link href={item.href}>
                    {item.ctaLabel}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
