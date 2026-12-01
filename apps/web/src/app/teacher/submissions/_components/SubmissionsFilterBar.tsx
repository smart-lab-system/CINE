'use client';

import { X } from 'lucide-react';
import type { AttentionKind } from '@/lib/submission-attention';
import { EMPTY_FILTERS, type FacetOption, type FilterState } from '@/lib/submission-filters';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

export interface SubmissionsFilterBarProps {
  facets: {
    semesters: FacetOption[];
    kinds: FacetOption[];
    examTypes: FacetOption[];
    rooms: FacetOption[];
    classes: FacetOption[];
    archivedCount: number;
    closedCount: number;
  };
  filters: FilterState;
  onChange: (next: FilterState) => void;
  totalInScope: number;
  partialOrArchiveCount?: number;
}

function toggleValue<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export function SubmissionsFilterBar({
  facets,
  filters,
  onChange,
  totalInScope,
  partialOrArchiveCount: partialOrArchiveCountProp,
}: SubmissionsFilterBarProps) {
  const countOf = (kind: string) => facets.kinds.find((k) => k.value === kind)?.count ?? 0;

  const missingCount = countOf('attended-no-submission');
  const partialOrArchiveCount =
    partialOrArchiveCountProp ?? countOf('partial') + countOf('archive-issue');
  const absentCount = countOf('never-attended');
  const completeCount = countOf('complete');

  const isAllActive = filters.kinds.length === 0 && !filters.complete;
  const isMissingActive = filters.kinds.includes('attended-no-submission');
  const isPartialOrArchiveActive =
    filters.kinds.includes('partial') || filters.kinds.includes('archive-issue');
  const isAbsentActive = filters.kinds.includes('never-attended');
  const isCompleteActive = filters.complete;

  const hasActive =
    filters.kinds.length > 0 ||
    filters.complete ||
    filters.examTypes.length > 0 ||
    filters.rooms.length > 0 ||
    filters.classIds.length > 0 ||
    filters.showArchived ||
    !filters.showClosed;

  const togglePartialAndArchive = () => {
    const active = isPartialOrArchiveActive;
    const without = filters.kinds.filter((k) => k !== 'partial' && k !== 'archive-issue');
    const nextKinds: AttentionKind[] = active ? without : [...without, 'partial', 'archive-issue'];
    onChange({
      ...filters,
      complete: nextKinds.length > 0 ? false : filters.complete,
      kinds: nextKinds,
    });
  };

  const toggleKind = (kind: AttentionKind) => {
    const nextKinds = toggleValue(filters.kinds, kind);
    onChange({
      ...filters,
      complete: nextKinds.length > 0 ? false : filters.complete,
      kinds: nextKinds,
    });
  };

  const pillClass = (active: boolean) =>
    cn(
      'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-caption font-medium whitespace-nowrap transition-colors',
      active
        ? 'border-accent-strong bg-accent-strong text-accent-foreground shadow-sm'
        : 'border-border bg-surface text-foreground hover:bg-surface-2',
    );

  const hasRow2Dropdowns =
    facets.semesters.length > 0 ||
    facets.classes.length > 1 ||
    facets.rooms.length > 1 ||
    facets.examTypes.length > 1;

  return (
    <section
      aria-label="Bộ lọc bài thu"
      className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3.5 shadow-sm"
    >
      {/* Hàng 1: Pill lọc nhanh 1 hàng ngang + 2 toggle gọn bên phải */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Lọc nhanh tình trạng"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            aria-pressed={isAllActive}
            onClick={() => onChange({ ...filters, kinds: [], complete: false })}
            className={pillClass(isAllActive)}
          >
            <span>Tất cả</span>
            <span className="tabular-nums opacity-80">{totalInScope}</span>
          </button>

          <button
            type="button"
            aria-pressed={isMissingActive}
            onClick={() => toggleKind('attended-no-submission')}
            className={pillClass(isMissingActive)}
          >
            <span className="h-2 w-2 rounded-full bg-danger" aria-hidden="true" />
            <span>Nghi mất bài</span>
            <span className="tabular-nums opacity-80">{missingCount}</span>
          </button>

          <button
            type="button"
            aria-pressed={isPartialOrArchiveActive}
            onClick={togglePartialAndArchive}
            className={pillClass(isPartialOrArchiveActive)}
          >
            <span className="h-2 w-2 rounded-full bg-warning" aria-hidden="true" />
            <span>Nộp dở / Lỗi nén</span>
            <span className="tabular-nums opacity-80">{partialOrArchiveCount}</span>
          </button>

          <button
            type="button"
            aria-pressed={isAbsentActive}
            onClick={() => toggleKind('never-attended')}
            className={pillClass(isAbsentActive)}
          >
            <span className="h-2 w-2 rounded-full bg-warning/60" aria-hidden="true" />
            <span>Vắng thi</span>
            <span className="tabular-nums opacity-80">{absentCount}</span>
          </button>

          <button
            type="button"
            aria-pressed={isCompleteActive}
            onClick={() =>
              onChange({
                ...filters,
                complete: !filters.complete,
                kinds: !filters.complete ? [] : filters.kinds,
              })
            }
            className={pillClass(isCompleteActive)}
          >
            <span className="h-2 w-2 rounded-full bg-success" aria-hidden="true" />
            <span>Đã thu đủ</span>
            <span className="tabular-nums opacity-80">{completeCount}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={filters.showClosed}
            onClick={() => onChange({ ...filters, showClosed: !filters.showClosed })}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-caption font-medium transition-colors',
              filters.showClosed
                ? 'border-border bg-surface-2 text-foreground'
                : 'border-border bg-surface text-muted-foreground hover:bg-surface-2',
            )}
          >
            <span>Hiện đã khép</span>
            <span className="tabular-nums opacity-75">{facets.closedCount}</span>
          </button>

          <button
            type="button"
            aria-pressed={filters.showArchived}
            onClick={() => onChange({ ...filters, showArchived: !filters.showArchived })}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-caption font-medium transition-colors',
              filters.showArchived
                ? 'border-border bg-surface-2 text-foreground'
                : 'border-border bg-surface text-muted-foreground hover:bg-surface-2',
            )}
          >
            <span>Lưu trữ</span>
            <span className="tabular-nums opacity-75">{facets.archivedCount}</span>
          </button>
        </div>
      </div>

      {/* Hàng 2: Dropdown gọn + Xoá bộ lọc */}
      {(hasRow2Dropdowns || hasActive) && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-2.5">
          {facets.semesters.length > 0 && (
            <div className="w-full sm:w-48">
              <Select
                value={filters.semesterName ?? 'all'}
                onValueChange={(v) =>
                  onChange({ ...filters, semesterName: v === 'all' ? null : v })
                }
              >
                <SelectTrigger aria-label="Học kỳ" className="h-8 text-caption">
                  <SelectValue placeholder="Tất cả học kỳ" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tất cả học kỳ</SelectItem>
                  {facets.semesters.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {facets.classes.length > 1 && (
            <div className="w-full sm:w-44">
              <Select
                value={filters.classIds[0] ?? 'all'}
                onValueChange={(v) =>
                  onChange({ ...filters, classIds: v === 'all' ? [] : [v] })
                }
              >
                <SelectTrigger aria-label="Lớp học phần" className="h-8 text-caption">
                  <SelectValue placeholder="Tất cả lớp" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tất cả lớp</SelectItem>
                  {facets.classes.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label} ({c.count})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {facets.rooms.length > 1 && (
            <div className="w-full sm:w-40">
              <Select
                value={filters.rooms[0] ?? 'all'}
                onValueChange={(v) =>
                  onChange({ ...filters, rooms: v === 'all' ? [] : [v] })
                }
              >
                <SelectTrigger aria-label="Phòng máy" className="h-8 text-caption">
                  <SelectValue placeholder="Tất cả phòng" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tất cả phòng</SelectItem>
                  {facets.rooms.map((r) => (
                    <SelectItem key={r.value} value={r.value}>
                      {r.label} ({r.count})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {facets.examTypes.length > 1 && (
            <div className="w-full sm:w-40">
              <Select
                value={filters.examTypes[0] ?? 'all'}
                onValueChange={(v) =>
                  onChange({ ...filters, examTypes: v === 'all' ? [] : [v] })
                }
              >
                <SelectTrigger aria-label="Loại thi" className="h-8 text-caption">
                  <SelectValue placeholder="Tất cả loại thi" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tất cả loại thi</SelectItem>
                  {facets.examTypes.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label} ({t.count})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {hasActive && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="ml-auto h-8 px-2.5 text-caption text-muted-foreground hover:text-foreground"
              onClick={() =>
                onChange({ ...EMPTY_FILTERS, semesterName: filters.semesterName })
              }
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Xoá bộ lọc
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
