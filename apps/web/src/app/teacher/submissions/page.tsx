'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Inbox, Search } from 'lucide-react';
import {
  useArchiveSession,
  useCloseAttention,
  useSessionOverview,
} from '@/hooks/useSubmissionOverview';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import {
  PHASE_LABELS,
  PHASE_VARIANTS,
  getAttentionReasons,
  getSessionPhase,
  groupByClass,
} from '@/lib/submission-attention';
import {
  EXAM_SESSION_STATUS_BADGE_CLASS,
  EXAM_TYPE_LABELS,
} from '@/lib/exam-session-display';
import { useStatusClock } from '@/lib/use-status-clock';
import {
  EMPTY_FILTERS,
  applyFilters,
  buildFacets,
  detectRoomFailure,
  type FilterState,
} from '@/lib/submission-filters';
import type { SessionOverviewItem } from '@/lib/api/submissions';
import { EmptyState } from '@/components/layout/empty-state';
import { PageHeader } from '@/components/layout/page-header';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { SubmissionsFilterBar } from './_components/SubmissionsFilterBar';
import { RoomFailureBanner } from './_components/RoomFailureBanner';
import { SessionTable } from './_components/SessionTable';

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function SearchResultRow({ item, now }: { item: SessionOverviewItem; now: number }) {
  const phase = getSessionPhase(item, now);
  const matched = item.matchedStudents ?? [];
  const primary = matched[0];

  return (
    <Link
      href={
        primary
          ? `/teacher/submissions/${item.id}?student=${encodeURIComponent(primary.mssv)}`
          : `/teacher/submissions/${item.id}`
      }
      className="flex flex-col gap-2 rounded-lg border border-border bg-card px-4 py-3 transition-colors hover:bg-surface-2/60"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-foreground">{item.name}</span>
        <Badge variant="outline">{EXAM_TYPE_LABELS[item.examType] ?? item.examType}</Badge>
        <Badge variant={PHASE_VARIANTS[phase]} className={EXAM_SESSION_STATUS_BADGE_CLASS}>
          {PHASE_LABELS[phase]}
        </Badge>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-muted-foreground">
        <span className="text-foreground">{item.className ?? 'Không gắn lớp'}</span>
        <span>{formatDateTime(item.startTime)}</span>
        <span>Phòng {item.roomName}</span>
      </div>

      <span className="text-caption text-muted-foreground">
        {primary
          ? `${primary.mssv} - ${primary.name}${
              matched.length > 1 ? ` và ${matched.length - 1} sinh viên khác` : ''
            }`
          : 'Có sinh viên khớp trong phiên này'}
      </span>
    </Link>
  );
}

export default function SubmissionsPage() {
  const { data, isLoading, error, refetch } = useSessionOverview();

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const trimmedSearch = debouncedSearch.trim();
  const isSearching = trimmedSearch !== '';

  const searchResults = useSessionOverview(trimmedSearch || undefined, isSearching);
  const now = useStatusClock([...(data ?? []), ...(searchResults.data ?? [])]);

  const searchGroups = useMemo(() => {
    if (!isSearching) return [];
    return [...(searchResults.data ?? [])].sort(
      (a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime(),
    );
  }, [isSearching, searchResults.data]);

  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const items = useMemo(() => data ?? [], [data]);

  const facets = useMemo(() => buildFacets(items, filters, now), [items, filters, now]);
  const visible = useMemo(() => applyFilters(items, filters, now), [items, filters, now]);
  const groups = useMemo(() => groupByClass(visible, now), [visible, now]);
  const roomFailure = useMemo(() => detectRoomFailure(visible, now), [visible, now]);
  const attentionTotal = useMemo(
    () => visible.filter((i) => getAttentionReasons(i, now).length > 0).length,
    [visible, now],
  );

  const totalInScope = useMemo(() => {
    const scopeFilters: FilterState = { ...filters, kinds: [], complete: false };
    return applyFilters(items, scopeFilters, now).length;
  }, [items, filters, now]);

  const partialOrArchiveCount = useMemo(() => {
    const scopeFilters: FilterState = {
      ...filters,
      kinds: ['partial', 'archive-issue'],
      complete: false,
    };
    return applyFilters(items, scopeFilters, now).length;
  }, [items, filters, now]);

  const overallRate = useMemo(() => {
    const totalExpected = visible.reduce((acc, s) => acc + Math.max(0, s.expectedCount), 0);
    const totalSubmitted = visible.reduce(
      (acc, s) => acc + Math.max(0, s.fullySubmittedCount),
      0,
    );
    return totalExpected > 0
      ? Math.min(100, Math.round((totalSubmitted / totalExpected) * 100))
      : 0;
  }, [visible]);

  const archive = useArchiveSession();
  const close = useCloseAttention();

  const header = (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex flex-col gap-2">
        <PageHeader
          title="Quản lý bài thu"
          description="Theo dõi tiến độ thu bài từng phiên, xử lý sự cố và tra cứu bài nộp sinh viên xuyên suốt các học kỳ."
        />
        {!isLoading && !error && items.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="tabular-nums">
              {visible.length} phiên · Đã thu {overallRate}%
            </Badge>
            {attentionTotal > 0 && (
              <Badge variant="warning" className="tabular-nums">
                {attentionTotal} phiên cần chú ý
              </Badge>
            )}
          </div>
        )}
      </div>

      <div className="relative w-full sm:w-80">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Tìm sinh viên theo MSSV hoặc tên..."
          aria-label="Tìm sinh viên theo MSSV hoặc tên"
          className="pl-9"
        />
      </div>
    </div>
  );

  if (isLoading) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Card>
          <CardContent
            className="flex flex-col gap-3 p-6"
            aria-label="Đang tải danh sách phiên thi"
          >
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {header}

      {error ? (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span>Không tải được danh sách phiên thi. Hãy thử lại.</span>
            <Button type="button" variant="outline" size="sm" onClick={() => refetch()}>
              Thử lại
            </Button>
          </AlertDescription>
        </Alert>
      ) : isSearching ? (
        searchResults.isLoading ? (
          <Card>
            <CardContent className="flex flex-col gap-3 p-6">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-14 w-full" />
              ))}
            </CardContent>
          </Card>
        ) : searchGroups.length === 0 ? (
          <Card>
            <EmptyState
              icon={Inbox}
              title={`Không tìm thấy sinh viên nào khớp «${trimmedSearch}»`}
              description="Không có phiên nào của bạn chứa sinh viên này - kiểm tra lại MSSV, hoặc lớp đó do giảng viên khác phụ trách."
              action={
                <Button type="button" variant="outline" onClick={() => setSearch('')}>
                  Xoá tìm kiếm
                </Button>
              }
            />
          </Card>
        ) : (
          <div data-animate className="flex flex-col gap-2">
            {searchGroups.map((item) => (
              <SearchResultRow key={item.id} item={item} now={now} />
            ))}
          </div>
        )
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={Inbox}
            title="Chưa có phiên thi nào"
            description="Bài nộp sẽ xuất hiện ở đây sau khi bạn tạo phiên thi và sinh viên bắt đầu nộp bài."
          />
        </Card>
      ) : (
        <div data-animate className="flex flex-col gap-4">
          <SubmissionsFilterBar
            facets={facets}
            filters={filters}
            onChange={setFilters}
            totalInScope={totalInScope}
            partialOrArchiveCount={partialOrArchiveCount}
          />
          {roomFailure && <RoomFailureBanner {...roomFailure} />}
          {groups.length === 0 ? (
            <Card>
              <EmptyState
                icon={Inbox}
                title="Không có phiên thi nào khớp bộ lọc"
                description="Thử bỏ bớt bộ lọc ở thanh phía trên, hoặc đổi sang học kỳ khác."
              />
            </Card>
          ) : (
            <SessionTable
              groups={groups}
              now={now}
              onArchive={(id, on) => archive.mutate({ id, on })}
              onCloseAttention={(id, on) => close.mutate({ id, on })}
            />
          )}
        </div>
      )}
    </div>
  );
}
