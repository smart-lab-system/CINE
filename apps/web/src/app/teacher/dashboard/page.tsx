'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CalendarClock, Plus, RefreshCw } from 'lucide-react';
import { useCurrentAccount } from '@/hooks/useCurrentAccount';
import { semesterOptions, useSemesterFilter } from '@/hooks/useSemesterFilter';
import { useSessionOverview } from '@/hooks/useSubmissionOverview';
import { EmptyState } from '@/components/layout/empty-state';
import { SemesterFilter } from '@/components/layout/semester-filter';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import {
  buildPriorityItems,
  computeDashboardMetrics,
  computeSemesterHealth,
  formatSyncTime,
  selectLiveBannerSessions,
  selectRecentSessions,
  type PriorityFilter,
} from './dashboard-triage';
import { LiveActivityBanner } from './_components/LiveActivityBanner';
import { DashboardKpiGrid } from './_components/DashboardKpiGrid';
import { PriorityInbox } from './_components/PriorityInbox';
import { LifecycleQuickLinks } from './_components/LifecycleQuickLinks';
import { SessionTimelineRail } from './_components/SessionTimelineRail';

function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-label="Đang tải bảng điều khiển giảng viên">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-10 w-44" />
          <Skeleton className="h-10 w-28" />
        </div>
      </div>

      <Skeleton className="h-40 w-full rounded-xl" />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="h-32 w-full rounded-lg" />
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <Skeleton className="h-72 w-full rounded-xl" />
          <div className="grid gap-3 sm:grid-cols-2">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-24 w-full rounded-lg" />
            ))}
          </div>
        </div>
        <div className="space-y-6 lg:col-span-4">
          <Skeleton className="h-64 w-full rounded-xl" />
          <Skeleton className="h-52 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export default function TeacherDashboardPage() {
  const queryClient = useQueryClient();
  const account = useCurrentAccount();
  const { semesterName, setSemesterName } = useSemesterFilter('teacher-dashboard');
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('all');

  const {
    data: allSessions = [],
    isLoading,
    isError,
    isFetching,
    dataUpdatedAt,
    refetch,
  } = useSessionOverview();

  const semesters = useMemo(
    () => semesterOptions(allSessions.map((session) => session.semesterName)),
    [allSessions],
  );

  const visibleSessions = useMemo(
    () =>
      semesterName
        ? allSessions.filter((session) => session.semesterName === semesterName)
        : allSessions,
    [allSessions, semesterName],
  );

  const liveSessions = useMemo(
    () => selectLiveBannerSessions(visibleSessions),
    [visibleSessions],
  );

  const priorityItems = useMemo(
    () => buildPriorityItems(visibleSessions),
    [visibleSessions],
  );

  const metrics = useMemo(
    () => computeDashboardMetrics(visibleSessions),
    [visibleSessions],
  );

  const recentSessions = useMemo(
    () => selectRecentSessions(visibleSessions, 3),
    [visibleSessions],
  );

  const semesterHealth = useMemo(
    () => computeSemesterHealth(visibleSessions),
    [visibleSessions],
  );

  const handleRefresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['submissions', 'overview'] });
  };

  if (isLoading) {
    return <DashboardSkeleton />;
  }

  const greetingTitle = account?.name
    ? `Xin chào, ${account.name}`
    : 'Bảng điều khiển giảng viên';

  const syncedLabel = dataUpdatedAt ? formatSyncTime(dataUpdatedAt) : '';

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 space-y-1.5">
          <h1 className="text-h1 text-foreground">{greetingTitle}</h1>
          <p className="text-body text-muted-foreground">
            {isError
              ? 'Không thể đồng bộ danh sách phiên thi từ máy chủ.'
              : `${metrics.totalSessions} phiên thi · ${metrics.attentionCount} mục cần chú ý · ${metrics.readyToGradeCount} phiên sẵn sàng chấm`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {semesters.length > 0 && (
            <SemesterFilter
              value={semesterName}
              onChange={setSemesterName}
              semesters={semesters}
            />
          )}

          <div className="flex items-center gap-2">
            {syncedLabel && (
              <span className="hidden text-caption text-muted-foreground sm:inline">
                Đồng bộ {syncedLabel}
              </span>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={handleRefresh}
              disabled={isFetching}
            >
              <RefreshCw
                className={cn(
                  'h-4 w-4',
                  isFetching && 'animate-spin motion-reduce:animate-none',
                )}
                aria-hidden="true"
              />
              Làm mới
            </Button>
          </div>

          <Button asChild>
            <Link href="/teacher/exam-sessions/new">
              <Plus className="h-4 w-4" aria-hidden="true" />
              Tạo phiên thi
            </Link>
          </Button>
        </div>
      </header>

      {isError ? (
        <section
          role="alert"
          className="flex flex-col items-center gap-4 rounded-xl border border-danger/30 bg-card px-6 py-12 text-center shadow-sm"
        >
          <span className="icon-chip h-12 w-12 bg-danger-subtle text-danger-strong">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <h2 className="text-h3 text-foreground">Không tải được dữ liệu bảng điều khiển</h2>
            <p className="max-w-md text-body text-muted-foreground">
              Đã xảy ra lỗi khi lấy tổng quan phiên thi và bài nộp. Vui lòng thử tải lại.
            </p>
          </div>
          <Button type="button" onClick={() => void refetch()}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Thử lại
          </Button>
        </section>
      ) : allSessions.length === 0 ? (
        <div className="flex flex-col gap-6">
          <div className="rounded-xl border border-border bg-card shadow-sm">
            <EmptyState
              icon={CalendarClock}
              title="Chưa có phiên thi nào"
              description="Tạo phiên thi đầu tiên để mở phòng thu bài tự động, theo dõi sự cố và chấm điểm bằng AI."
              titleAs="h2"
              action={
                <Button asChild>
                  <Link href="/teacher/exam-sessions/new">
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Tạo phiên thi đầu tiên
                  </Link>
                </Button>
              }
            />
          </div>
          <LifecycleQuickLinks />
        </div>
      ) : (
        <>
          <LiveActivityBanner liveSessions={liveSessions} />

          <DashboardKpiGrid
            metrics={metrics}
            activeFilter={priorityFilter}
            onSelectFilter={setPriorityFilter}
          />

          <div className="grid gap-6 lg:grid-cols-12">
            <div className="flex min-w-0 flex-col gap-6 lg:col-span-8">
              <PriorityInbox
                items={priorityItems}
                activeFilter={priorityFilter}
                onFilterChange={setPriorityFilter}
              />
              <LifecycleQuickLinks />
            </div>

            <div className="min-w-0 lg:col-span-4">
              <SessionTimelineRail
                recentSessions={recentSessions}
                semesterHealth={semesterHealth}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
