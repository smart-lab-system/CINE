'use client';

import { LIST_STATUS_LABEL, LIST_STATUS_ORDER, type ListStatus } from '@/lib/session-list';
import { cn } from '@/lib/utils';
import { STATUS_PILL } from './StatusPill';

const TABS: Array<ListStatus | 'all'> = ['all', ...LIST_STATUS_ORDER];

/**
 * Tab trạng thái = bộ lọc chính. Số đếm theo các bộ lọc KHÁC đang bật. Không có số đếm thì không vẽ gì:
 * một tab "Cần bạn xem 0" khi thật ra chưa biết là lời nói dối.
 */
export function StatusTabs({
  counts,
  value,
  onChange,
}: {
  counts: Record<ListStatus | 'all', number> | null;
  value: ListStatus | 'all';
  onChange: (v: ListStatus | 'all') => void;
}) {
  if (counts === null) return null;
  return (
    <div role="group" aria-label="Lọc theo trạng thái chấm" className="flex flex-wrap gap-1.5">
      {TABS.map((tab) => {
        const Icon = tab === 'all' ? null : STATUS_PILL[tab].Icon;
        const label = tab === 'all' ? 'Tất cả' : LIST_STATUS_LABEL[tab];
        const active = value === tab;
        return (
          <button
            key={tab}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(tab)}
            className={cn(
              'inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-full border px-3.5 text-small font-medium transition-colors',
              active
                ? 'border-accent bg-accent-subtle font-semibold text-accent-strong shadow-sm'
                : 'border-border bg-surface text-muted-foreground hover:bg-surface-2 hover:text-foreground',
            )}
          >
            {Icon && <Icon className="h-3.5 w-3.5" aria-hidden="true" />}
            {label}
            <span
              className={cn(
                'grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-caption font-semibold tabular-nums',
                active
                  ? 'bg-accent-strong text-accent-foreground'
                  : tab === 'attention' && counts[tab] > 0
                    ? 'bg-warning-subtle text-warning-strong'
                    : 'bg-surface-2 text-foreground',
              )}
            >
              {counts[tab]}
            </span>
          </button>
        );
      })}
    </div>
  );
}
