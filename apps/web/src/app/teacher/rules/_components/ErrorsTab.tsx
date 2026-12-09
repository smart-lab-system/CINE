'use client';

import { useEffect, useMemo, useState } from 'react';
import { ChevronsDownUp, ChevronsUpDown, Search, X } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import type { OverviewCriterion, RubricErrorItem, RubricOverview } from '@/lib/api/rubric-errors';
import { detectionOf } from '@/lib/error-form';
import { fold } from '@/lib/rubric-board';
import { cn } from '@/lib/utils';
import { CriterionGroup } from './CriterionGroup';
import { DetectionBadge } from './DetectionBadge';
import { MoveErrorDialog, RemoveErrorDialog } from './ErrorDialogs';
import { ErrorRow } from './ErrorRow';

/** Khoá của nhóm "Chưa có tiêu chí" (lỗi mồ côi) - dùng để cuộn tới nó (`focus`). */
export const DANGLING_KEY = '__dangling';

type ErrorFilter = 'all' | 'auto' | 'ai' | 'unpriced';

/**
 * Tab "Lỗi theo tiêu chí" (chỉ QA): một nhóm cho mỗi tiêu chí của rubric, và - nếu có - một nhóm
 * "Chưa có tiêu chí" ở cuối cho lỗi gắn tiêu chí đã bị xoá. Có thanh tìm kiếm, lọc cách phát hiện /
 * chưa đặt điểm trừ và nút thu gọn / mở rộng toàn bộ tiêu chí.
 */
export function ErrorsTab({
  overview,
  errors,
  loading,
  error,
  focus,
  onAdd,
  onEdit,
  onWaive,
  onUnwaive,
  onOpenRubric,
}: {
  overview: RubricOverview;
  errors: RubricErrorItem[] | undefined;
  loading: boolean;
  error: Error | null;
  focus: { key: string; n: number } | null;
  onAdd: (criterionKey: string | null) => void;
  onEdit: (item: RubricErrorItem) => void;
  onWaive: (criterion: OverviewCriterion) => void;
  onUnwaive: (criterion: OverviewCriterion) => void;
  onOpenRubric: (name: string) => void;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [pricing, setPricing] = useState<string | null>(null);
  const [moving, setMoving] = useState<RubricErrorItem | null>(null);
  const [removing, setRemoving] = useState<RubricErrorItem | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ErrorFilter>('all');

  useEffect(() => {
    if (!focus) return;
    setCollapsed((prev) => ({ ...prev, [focus.key]: false }));
    const el = document.getElementById(`crit-${focus.key}`);
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    if (typeof el.animate === 'function') {
      el.animate([{ boxShadow: '0 0 0 3px hsl(var(--warning))' }, { boxShadow: '0 0 0 0 transparent' }], { duration: 1400 });
    }
  }, [focus]);

  const list = useMemo(() => errors ?? [], [errors]);
  const needle = fold(search.trim());
  const hasFilter = needle !== '' || filter !== 'all';

  const filtered = useMemo(() => {
    return list.filter((e) => {
      if (filter === 'auto' && detectionOf(e.predicate).detection !== 'auto') return false;
      if (filter === 'ai' && detectionOf(e.predicate).detection !== 'ai') return false;
      if (filter === 'unpriced' && e.deduction !== null) return false;
      if (needle && !fold(`${e.name} ${e.description}`).includes(needle)) return false;
      return true;
    });
  }, [list, filter, needle]);

  if (loading) {
    return (
      <div className="mt-4 flex flex-col gap-2">
        <p className="text-small text-muted-foreground">Đang tải…</p>
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (error) {
    return (
      <Alert variant="destructive" className="mt-4">
        <AlertDescription>Không tải được danh sách lỗi - {error.message}. Thử tải lại trang.</AlertDescription>
      </Alert>
    );
  }

  const known = new Set(overview.criteria.map((c) => c.key));
  const dangling = filtered.filter((e) => e.criterionDangling || !known.has(e.criterionKey));
  const allCollapsed =
    overview.criteria.length > 0 && overview.criteria.every((c) => Boolean(collapsed[c.key]));

  function toggleAll() {
    const next = !allCollapsed;
    const map: Record<string, boolean> = {};
    for (const c of overview.criteria) map[c.key] = next;
    setCollapsed(map);
  }

  const row = (item: RubricErrorItem, criterion?: OverviewCriterion) => (
    <ErrorRow
      key={item.id}
      item={item}
      criterion={criterion}
      rubricName={overview.rubricName}
      pricingOpen={pricing === item.id}
      onPricingOpenChange={(open) => setPricing((prev) => (open ? item.id : prev === item.id ? null : prev))}
      onEdit={() => onEdit(item)}
      onMove={() => setMoving(item)}
      onRemove={() => setRemoving(item)}
      onOpenRubric={onOpenRubric}
    />
  );

  const filterPill = (id: ErrorFilter, label: string) => (
    <button
      type="button"
      aria-pressed={filter === id}
      onClick={() => setFilter(id)}
      className={cn(
        'rounded-full border px-3 py-1 text-caption font-semibold transition-colors',
        filter === id
          ? 'border-primary bg-primary-subtle text-primary'
          : 'border-border bg-surface text-muted-foreground hover:text-foreground',
      )}
    >
      {label}
    </button>
  );

  return (
    <div>
      <div className="mx-0.5 mb-1 mt-3.5 flex flex-wrap gap-x-[18px] gap-y-1.5 text-small text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <DetectionBadge predicate={{ kind: 'test_group_failed', group: '' }} /> Máy so kết quả chạy test với đáp án: chắc chắn, không cần bạn xem.
        </span>
        <span className="flex items-center gap-1.5">
          <DetectionBadge predicate={null} /> AI đọc mã rồi kết luận: kém chắc chắn hơn nên có thể cần bạn duyệt.
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm lỗi theo tên, mô tả…"
            aria-label="Tìm lỗi trong rubric"
            className="pl-9"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Lọc lỗi">
          {filterPill('all', 'Tất cả')}
          {filterPill('auto', 'Tự động')}
          {filterPill('ai', 'AI đọc bài')}
          {filterPill('unpriced', 'Chưa đặt điểm trừ')}
        </div>
        {hasFilter && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearch('');
              setFilter('all');
            }}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Xóa lọc
          </Button>
        )}
        {overview.criteria.length > 1 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="ml-auto"
            onClick={toggleAll}
          >
            {allCollapsed ? (
              <>
                <ChevronsUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                Mở rộng tất cả
              </>
            ) : (
              <>
                <ChevronsDownUp className="h-3.5 w-3.5" aria-hidden="true" />
                Thu gọn tất cả
              </>
            )}
          </Button>
        )}
      </div>

      {hasFilter && filtered.length === 0 ? (
        <div className="mt-3.5 flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-surface p-8 text-center">
          <p className="text-body font-medium text-foreground">Không có lỗi khớp bộ lọc</p>
          <p className="text-small text-muted-foreground">Thử đổi từ khóa hoặc xóa bộ lọc để xem lại toàn bộ tiêu chí.</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setSearch('');
              setFilter('all');
            }}
          >
            Xóa lọc
          </Button>
        </div>
      ) : (
        overview.criteria.map((criterion) => {
          const rows = filtered.filter(
            (e) => e.criterionKey === criterion.key && !e.criterionDangling,
          );
          if (hasFilter && rows.length === 0) return null;
          return (
            <CriterionGroup
              key={criterion.key}
              criterion={criterion}
              errors={rows}
              open={!collapsed[criterion.key]}
              onToggle={() =>
                setCollapsed((prev) => ({
                  ...prev,
                  [criterion.key]: !prev[criterion.key],
                }))
              }
              onAdd={() => onAdd(criterion.key)}
              onWaive={() => onWaive(criterion)}
              onUnwaive={() => onUnwaive(criterion)}
            >
              {rows.map((item) => row(item, criterion))}
            </CriterionGroup>
          );
        })
      )}

      {dangling.length > 0 && (
        <section id={`crit-${DANGLING_KEY}`} aria-label="Chưa có tiêu chí" className="mt-3.5 rounded-lg border border-warning/40 bg-surface shadow-sm">
          <div className="flex items-center gap-3 px-4 py-3.5">
            <h3 className="min-w-0 flex-1 text-h3">Chưa có tiêu chí</h3>
            <Badge>{dangling.length} lỗi</Badge>
          </div>
          <p className="px-4 pb-3 text-small text-muted-foreground">
            Các lỗi này gắn với tiêu chí đã bị xoá khỏi rubric nên chưa được tính vào điểm. Chuyển chúng sang tiêu chí khác hoặc gỡ khỏi rubric.
          </p>
          <div className="border-t border-border">{dangling.map((item) => row(item))}</div>
        </section>
      )}

      <MoveErrorDialog
        item={moving}
        criteria={overview.criteria}
        overview={overview}
        onClose={() => setMoving(null)}
      />
      <RemoveErrorDialog item={removing} rubricName={overview.rubricName} onClose={() => setRemoving(null)} />
    </div>
  );
}
