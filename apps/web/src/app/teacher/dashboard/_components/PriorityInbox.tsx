'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, ChevronLeft, ChevronRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type {
  PriorityCategory,
  PriorityFilter,
  PriorityItem,
} from '../dashboard-triage';

const PAGE_SIZE_OPTIONS = [5, 10, 20] as const;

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
  { key: 'missing_test_bundle', label: 'Thiếu gói test', dotClass: 'bg-warning' },
  { key: 'ready_to_grade', label: 'Sẵn sàng chấm', dotClass: 'bg-success' },
  { key: 'other', label: 'Khác', dotClass: 'bg-muted-foreground/60' },
];

const CATEGORY_STYLE: Record<
  PriorityCategory,
  { badgeVariant: 'destructive' | 'warning' | 'success' | 'outline'; dotClass: string }
> = {
  issues: { badgeVariant: 'destructive', dotClass: 'bg-danger' },
  missing_rubric: { badgeVariant: 'warning', dotClass: 'bg-warning' },
  missing_test_bundle: { badgeVariant: 'warning', dotClass: 'bg-warning' },
  ready_to_grade: { badgeVariant: 'success', dotClass: 'bg-success' },
  other: { badgeVariant: 'outline', dotClass: 'bg-muted-foreground/60' },
};

const EMPTY_COPY: Record<PriorityFilter, { title: string; description: string }> = {
  all: {
    title: 'Mọi việc đều ổn định',
    description:
      'Không có sự cố thu bài, phiên thiếu Rubric, phiên thiếu gói test hay phiên chờ chấm điểm nào trong phạm vi lọc hiện tại.',
  },
  issues: {
    title: 'Không có sự cố thu bài',
    description: 'Tất cả phiên thi đang hiển thị đều không ghi nhận bài thiếu hoặc lỗi file nén.',
  },
  missing_rubric: {
    title: 'Các phiên thi đã gắn Rubric',
    description: 'Không có phiên thi nào bị thiếu Rubric trong phạm vi lọc hiện tại.',
  },
  missing_test_bundle: {
    title: 'Mọi phiên đã có gói test',
    description: 'Không có phiên thi nào có bài code mà chưa ghim gói test trong phạm vi lọc hiện tại.',
  },
  ready_to_grade: {
    title: 'Chưa có phiên sẵn sàng chấm',
    description: 'Các phiên hoàn thành và đã gắn Rubric sẽ xuất hiện tại đây để mở nhanh.',
  },
  other: {
    title: 'Không có phiên thi khác',
    description:
      'Các phiên nháp, đã lên lịch có Rubric, đã hủy hoặc trạng thái ổn định khác sẽ hiển thị tại đây.',
  },
};

export function PriorityInbox({
  items,
  activeFilter,
  onFilterChange,
}: PriorityInboxProps) {
  const [pageSize, setPageSize] = useState<number>(5);
  const itemsSignature = `${activeFilter}:${pageSize}:${items.map((item) => item.id).join(',')}`;
  const [pageState, setPageState] = useState<{ signature: string; page: number }>({
    signature: itemsSignature,
    page: 1,
  });

  const counts: Record<PriorityFilter, number> = {
    all: items.length,
    issues: items.filter((item) => item.category === 'issues').length,
    missing_rubric: items.filter((item) => item.category === 'missing_rubric').length,
    missing_test_bundle: items.filter((item) => item.category === 'missing_test_bundle').length,
    ready_to_grade: items.filter((item) => item.category === 'ready_to_grade').length,
    other: items.filter((item) => item.category === 'other').length,
  };

  const filteredItems =
    activeFilter === 'all'
      ? items
      : items.filter((item) => item.category === activeFilter);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const currentPage = pageState.signature === itemsSignature ? pageState.page : 1;
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const visibleItems = filteredItems.slice(startIndex, startIndex + pageSize);
  const rangeStart = startIndex + 1;
  const rangeEnd = Math.min(startIndex + pageSize, filteredItems.length);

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
              Mở nhanh đúng phiên thi cần kiểm tra bài nộp, gắn Rubric, chuẩn bị gói test hoặc chấm điểm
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
          className="flex flex-nowrap items-center gap-1 overflow-x-auto whitespace-nowrap pb-0.5 sm:flex-wrap sm:overflow-visible"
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
        <>
          <ul className="divide-y divide-border">
            {visibleItems.map((item) => {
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

          <div
            data-testid="priority-pagination"
            className="flex flex-col gap-3 border-t border-border bg-surface-2/30 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5"
          >
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-small text-muted-foreground">
              <span className="tabular-nums">
                Hiển thị {rangeStart}–{rangeEnd} / {filteredItems.length} phiên
              </span>
              <label className="inline-flex items-center gap-1.5">
                <span>Hiển thị</span>
                <select
                  aria-label="Số phiên mỗi trang"
                  value={pageSize}
                  onChange={(event) => {
                    const nextSize = Number(event.target.value);
                    setPageSize(nextSize);
                    setPageState({
                      signature: `${activeFilter}:${nextSize}:${items.map((item) => item.id).join(',')}`,
                      page: 1,
                    });
                  }}
                  className="h-8 rounded-lg border border-border bg-surface px-2 text-small font-medium text-foreground transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                >
                  {PAGE_SIZE_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex items-center justify-between gap-2 sm:justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Trang trước"
                disabled={safePage <= 1}
                onClick={() =>
                  setPageState({
                    signature: itemsSignature,
                    page: Math.max(1, safePage - 1),
                  })
                }
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Trước</span>
              </Button>
              <span className="px-1.5 text-small font-medium text-muted-foreground tabular-nums">
                Trang {safePage} / {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Trang sau"
                disabled={safePage >= totalPages}
                onClick={() =>
                  setPageState({
                    signature: itemsSignature,
                    page: Math.min(totalPages, safePage + 1),
                  })
                }
              >
                <span>Sau</span>
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
