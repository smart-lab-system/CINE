'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { ChevronLeft, ChevronRight, Inbox, Search, X } from 'lucide-react';
import {
  useArchiveRecheck,
  useAttendance,
  useExamSessionDetail,
  useSubmissions,
} from '@/hooks/useExamSession';
import { useGradingResults } from '@/hooks/useGrading';
import {
  buildSubmissionRows,
  countFullySubmitted,
  type DeliverableColumn,
  type SubmissionRowStudent,
} from '@/lib/submission-rows';
import { getDisplaySessionStatus } from '@/lib/exam-session-display';
import { useStatusClock } from '@/lib/use-status-clock';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/layout/empty-state';
import { SubmissionStatusTable } from '@/app/(exam-live)/exam-sessions/[id]/_components/SubmissionStatusTable';
import { cn } from '@/lib/utils';
import { SubmissionDetailHeader } from './_components/SubmissionDetailHeader';

type DetailStatusFilter = 'all' | 'complete' | 'issues' | 'absent' | 'pending';

const PAGE_SIZE = 25;

function classifySubmissionRow(
  row: SubmissionRowStudent,
  deliverables: DeliverableColumn[],
): Exclude<DetailStatusFilter, 'all'> {
  if (deliverables.length === 0) return 'pending';

  const cells = deliverables.map((d) => row.byDeliverable[d.id]);
  const hasInvalidOrArchiveError = cells.some(
    (c) =>
      c?.state === 'invalid' ||
      c?.archiveCheckStatus === 'failed' ||
      c?.archiveCheckStatus === 'unreadable',
  );
  if (hasInvalidOrArchiveError) return 'issues';

  const collectedCount = cells.filter((c) => c?.state === 'collected').length;
  if (collectedCount === deliverables.length) return 'complete';
  if (collectedCount > 0) return 'issues';

  const hasAbsent = cells.some((c) => c?.state === 'absent');
  if (hasAbsent) return 'absent';

  return 'pending';
}

export default function SubmissionSessionDetailPage() {
  return (
    <Suspense>
      <SubmissionSessionDetailContent />
    </Suspense>
  );
}

function SubmissionSessionDetailContent() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = params.sessionId;
  const focusStudentMssv = useSearchParams().get('student') ?? undefined;

  const sessionDetail = useExamSessionDetail(sessionId);
  const attendance = useAttendance(sessionId);
  const submissions = useSubmissions(sessionId);
  const gradingResults = useGradingResults(sessionId);
  const archiveRecheck = useArchiveRecheck(sessionId);

  const [statusFilter, setStatusFilter] = useState<DetailStatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  function handleArchiveRecheck() {
    archiveRecheck.mutate(undefined, {
      onSuccess: (result) => {
        toast.success(
          result.requeued > 0
            ? `Đã xếp lại ${result.requeued} bài vào danh sách chờ kiểm tra file nén.`
            : 'Không có bài nào cần kiểm lại.',
        );
      },
      onError: () => toast.error('Không kiểm lại được. Vui lòng thử lại.'),
    });
  }

  const gradingByMssv = useMemo(() => {
    const map: Record<string, { score: number | null; status: string }> = {};
    for (const result of gradingResults.data ?? []) {
      map[result.studentMssv] = {
        score: result.currentScore ?? null,
        status: result.status,
      };
    }
    return map;
  }, [gradingResults.data]);

  const deliverables = useMemo(
    () =>
      (sessionDetail.data?.requiredDeliverables ?? []).map((d) => ({
        id: d.id,
        requiredFilename: d.requiredFilename,
      })),
    [sessionDetail.data],
  );

  const requiredEntriesByDeliverable = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const d of sessionDetail.data?.requiredDeliverables ?? []) {
      if (d.entries && d.entries.length > 0) {
        map[d.id] = d.entries;
      }
    }
    return map;
  }, [sessionDetail.data]);

  const rows = useMemo(
    () => buildSubmissionRows(attendance.data, submissions.data?.items),
    [attendance.data, submissions.data],
  );

  const fullySubmitted = useMemo(() => countFullySubmitted(rows, deliverables), [rows, deliverables]);

  const statusCounts = useMemo(() => {
    const counts = { complete: 0, issues: 0, absent: 0, pending: 0 };
    for (const row of rows) {
      counts[classifySubmissionRow(row, deliverables)] += 1;
    }
    return counts;
  }, [rows, deliverables]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter !== 'all' && classifySubmissionRow(row, deliverables) !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        row.studentMssv.toLowerCase().includes(q) ||
        row.fullName.toLowerCase().includes(q) ||
        (row.makeupFromClass?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [rows, deliverables, statusFilter, searchQuery]);

  // Nếu đi từ ?student=<mssv>, nhảy sẵn ĐÚNG MỘT LẦN tới trang chứa sinh viên đó
  const appliedPageFocusRef = useRef<string | null>(null);
  useEffect(() => {
    if (!focusStudentMssv) return;
    if (appliedPageFocusRef.current === focusStudentMssv) return;
    const idx = filteredRows.findIndex(
      (r) => r.studentMssv.toLowerCase() === focusStudentMssv.toLowerCase(),
    );
    if (idx >= 0) {
      appliedPageFocusRef.current = focusStudentMssv;
      const targetPage = Math.floor(idx / PAGE_SIZE) + 1;
      if (targetPage !== 1) {
        setPage(targetPage);
      }
    }
  }, [focusStudentMssv, filteredRows]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [filteredRows, safePage]);

  const statusNow = useStatusClock(
    sessionDetail.data
      ? [{ status: sessionDetail.data.status, startTime: sessionDetail.data.startTime }]
      : [],
  );
  const displayStatus = sessionDetail.data
    ? getDisplaySessionStatus(
        sessionDetail.data.status,
        sessionDetail.data.startTime,
        sessionDetail.data.endTime,
        statusNow,
      )
    : null;

  if (sessionDetail.isLoading) {
    return (
      <div className="flex flex-col gap-6">
        <Card>
          <CardContent className="flex flex-col gap-3 p-6">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </CardContent>
        </Card>
      </div>
    );
  }

  if (sessionDetail.isError || !sessionDetail.data) {
    return (
      <div className="flex flex-col gap-6">
        <Alert variant="destructive">
          <AlertDescription className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span>Không tải được thông tin phiên thi. Hãy thử lại.</span>
            <Button type="button" variant="outline" size="sm" onClick={() => sessionDetail.refetch()}>
              Thử lại
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const filterPills: { key: DetailStatusFilter; label: string; count: number; dot?: string }[] = [
    { key: 'all', label: 'Tất cả', count: rows.length },
    { key: 'complete', label: 'Đã nộp đủ', count: statusCounts.complete, dot: 'bg-success' },
    { key: 'issues', label: 'Thiếu / Lỗi', count: statusCounts.issues, dot: 'bg-danger' },
    { key: 'absent', label: 'Vắng thi', count: statusCounts.absent, dot: 'bg-warning/70' },
    { key: 'pending', label: 'Chưa nộp', count: statusCounts.pending, dot: 'bg-muted-foreground/60' },
  ];

  const hasActiveFilter = statusFilter !== 'all' || searchQuery.trim() !== '';
  const rangeStart = filteredRows.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(filteredRows.length, safePage * PAGE_SIZE);

  return (
    <div className="flex flex-col gap-6">
      <SubmissionDetailHeader
        sessionId={sessionId}
        sessionName={sessionDetail.data.name}
        sessionCode={sessionDetail.data.code}
        examType={sessionDetail.data.examType}
        courseName={sessionDetail.data.courseName}
        className={attendance.data?.className}
        roomName={sessionDetail.data.roomName}
        startTime={sessionDetail.data.startTime}
        endTime={sessionDetail.data.endTime}
        displayStatus={displayStatus}
        totalStudents={rows.length}
        fullySubmitted={fullySubmitted}
        issueCount={statusCounts.issues}
        pendingOrAbsentCount={statusCounts.pending + statusCounts.absent}
        deliverableNames={deliverables.map((d) => d.requiredFilename)}
        isRechecking={archiveRecheck.isPending}
        onRecheck={handleArchiveRecheck}
      />

      <Card className="overflow-hidden">
        {/* Thanh công cụ lọc nhanh & tìm kiếm trong phiên */}
        <div className="flex flex-col gap-3 border-b border-border bg-surface-2/40 px-4 py-3 sm:px-5">
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div
              role="group"
              aria-label="Lọc sinh viên theo trạng thái nộp bài"
              className="flex flex-wrap items-center gap-1.5"
            >
              {filterPills.map((pill) => {
                const active = statusFilter === pill.key;
                return (
                  <button
                    key={pill.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setStatusFilter(pill.key);
                      setPage(1);
                    }}
                    className={cn(
                      'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-caption font-medium whitespace-nowrap transition-colors',
                      active
                        ? 'border-accent-strong bg-accent-strong text-accent-foreground shadow-sm'
                        : 'border-border bg-surface text-foreground hover:bg-surface-2',
                    )}
                  >
                    {pill.dot && (
                      <span className={cn('h-2 w-2 rounded-full', pill.dot)} aria-hidden="true" />
                    )}
                    <span>{pill.label}</span>
                    <span className="tabular-nums opacity-80">{pill.count}</span>
                  </button>
                );
              })}
            </div>

            <div className="relative w-full lg:w-72">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={searchQuery}
                onChange={(event) => {
                  setSearchQuery(event.target.value);
                  setPage(1);
                }}
                placeholder="Tìm MSSV hoặc họ tên..."
                aria-label="Tìm sinh viên trong phiên"
                className="h-8 pl-9 pr-8 text-small"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Xoá từ khoá tìm kiếm"
                  onClick={() => {
                    setSearchQuery('');
                    setPage(1);
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>

        <CardContent className="p-0">
          {rows.length > 0 && filteredRows.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={Inbox}
                title="Không có sinh viên nào khớp bộ lọc"
                description="Thử chuyển về trạng thái Tất cả hoặc xoá từ khoá tìm kiếm."
                action={
                  hasActiveFilter ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setStatusFilter('all');
                        setSearchQuery('');
                        setPage(1);
                      }}
                    >
                      Xoá bộ lọc
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <SubmissionStatusTable
              deliverables={deliverables}
              students={paginatedRows}
              previewStudents={filteredRows}
              emptyStudentsDescription="Chưa có sinh viên nào nộp bài trong phiên này."
              focusStudentMssv={focusStudentMssv}
              gradingByMssv={gradingByMssv}
              enableInlinePreview
              requiredEntriesByDeliverable={requiredEntriesByDeliverable}
            />
          )}
        </CardContent>

        {filteredRows.length > PAGE_SIZE && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-surface-2/30 px-4 py-2.5 text-caption text-muted-foreground sm:px-5">
            <span className="tabular-nums">
              Hiển thị {rangeStart}–{rangeEnd} / {filteredRows.length} sinh viên
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 px-2.5"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                Trước
              </Button>
              <span className="px-2 font-medium tabular-nums text-foreground">
                Trang {safePage} / {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 px-2.5"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Sau
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
