'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  CalendarClock,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Copy,
  DoorOpen,
  List,
  Plus,
  Search,
  Settings2,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useExamSessions, useExamSessionsInRange } from '@/hooks/useExamSession';
import { useSessionViewMode } from '@/hooks/useSessionViewMode';
import { NARROW_LIST_QUERY, useMediaQuery } from '@/hooks/useMediaQuery';
import {
  EXAM_TYPE_BADGE_VARIANT,
  ExamSessionCards,
  formatSessionDate,
  formatSessionPeriodInfo,
  isLiveSessionStatus,
} from './_components/ExamSessionCards';
import { SessionCalendar } from './_components/session-calendar';
import { examSessionRowHref } from './_components/session-row-href';
import {
  addDays,
  formatTimeRange,
  sessionVisual,
  shortDate,
  startOfWeek,
  weekRange,
} from '@/lib/exam-calendar';
import { cn } from '@/lib/utils';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { EmptyState } from '@/components/layout/empty-state';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useTeachingClasses } from '@/hooks/useTeaching';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  EXAM_SESSION_STATUS_BADGE_CLASS,
  EXAM_TYPE_LABELS,
  getDisplaySessionStatus,
} from '@/lib/exam-session-display';
import { useStatusClock } from '@/lib/use-status-clock';
import { formatSectionAndNominalClass } from './[id]/_components/section-class-label';
import { semesterOptions, useSemesterFilter } from '@/hooks/useSemesterFilter';
import { SemesterFilter } from '@/components/layout/semester-filter';
import type { ExamSessionStatusFilter, ExamType } from '@/lib/api/exam-session';

const STATUS_FILTER_LABELS: Record<ExamSessionStatusFilter, string> = {
  draft: 'Nháp',
  scheduled: 'Sắp diễn ra',
  not_ready: 'Chưa đủ điều kiện',
  missed: 'Không diễn ra',
  active: 'Đang thi',
  collecting: 'Đang thu bài',
  completed: 'Đã kết thúc',
  cancelled: 'Đã huỷ',
};
const STATUS_FILTER_OPTIONS = Object.keys(STATUS_FILTER_LABELS) as ExamSessionStatusFilter[];
const EXAM_TYPE_OPTIONS: ExamType[] = ['TK', 'GK', 'CK'];

/**
 * Chấm của chip lọc trạng thái. Chip đóng vai chú giải nên chấm lấy đúng màu
 * của thẻ trên lịch (`sessionVisual`), không có bảng màu riêng để lệch nhau.
 * Mốc giờ để trống: chip không phụ thuộc giờ thi, và "active" luôn ra "Đang thi".
 */
function statusTabDot(value: ExamSessionStatusFilter | 'all'): string {
  const accent = value === 'all' ? 'text-primary' : sessionVisual(value, '', '').accent;
  const shape =
    value === 'draft' ? 'border border-dashed border-current bg-transparent' : 'bg-current';
  return cn(accent, shape);
}

const VIEW_OPTIONS = [
  { value: 'table' as const, label: 'Bảng', icon: List },
  { value: 'calendar' as const, label: 'Lịch tuần', icon: CalendarDays },
];

const PAGE_SIZE_OPTIONS = [5, 10, 20] as const;
const DEFAULT_PAGE_SIZE = 10;
const CALENDAR_PAGE_SIZE = 50;

async function copySessionCode(code: string) {
  try {
    if (!navigator.clipboard?.writeText) {
      throw new Error('Clipboard API unavailable');
    }
    await navigator.clipboard.writeText(code);
    toast.success(`Đã sao chép mã "${code}"`);
  } catch {
    // Clipboard access can be denied (permissions, non-HTTPS HTTP LAN context) -
    // the code is still right there in the table for the teacher to read
    // out loud, so this is a degraded-but-usable failure, not a dead end.
    toast.error('Không sao chép được - hãy đọc mã trực tiếp cho sinh viên.');
  }
}

export default function ExamSessionsListPage() {
  const router = useRouter();
  const teachingClasses = useTeachingClasses();
  const classChoices = teachingClasses.data ?? [];

  const [view, setView] = useSessionViewMode();
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const [classId, setClassId] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<ExamSessionStatusFilter | 'all'>('all');
  const [examType, setExamType] = useState<ExamType | 'all'>('all');
  const debouncedSearch = useDebouncedValue(search, 300);
  const semesterFilter = useSemesterFilter('teacher-exam-sessions');

  const { data, error, isLoading, refetch } = useExamSessions({
    page,
    pageSize,
    search: debouncedSearch.trim() || undefined,
    status: status === 'all' ? undefined : status,
    examType: examType === 'all' ? undefined : examType,
    semesterName: semesterFilter.semesterName ?? undefined,
    classId: classId === 'all' ? undefined : classId,
  });

  const calendarRange = weekRange(weekStart);
  const calendarQuery = useExamSessionsInRange(
    {
      page: 1,
      pageSize: CALENDAR_PAGE_SIZE,
      ...calendarRange,
      search: debouncedSearch.trim() || undefined,
      status: status === 'all' ? undefined : status,
      examType: examType === 'all' ? undefined : examType,
      semesterName: semesterFilter.semesterName ?? undefined,
      classId: classId === 'all' ? undefined : classId,
    },
    { enabled: view === 'calendar' },
  );
  const statusNow = useStatusClock([...(data?.items ?? []), ...(calendarQuery.data?.items ?? [])]);

  const [knownSemesters, setKnownSemesters] = useState<string[]>([]);
  useEffect(() => {
    if (data?.semesterNames) {
      setKnownSemesters(data.semesterNames);
    }
  }, [data]);
  const semesterChoices = semesterOptions([
    ...knownSemesters,
    semesterFilter.semesterName,
  ]);

  const total = data?.total ?? 0;
  const isNarrow = useMediaQuery(NARROW_LIST_QUERY);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, total);

  const activeExtraFilterCount = (classId !== 'all' ? 1 : 0) + (examType !== 'all' ? 1 : 0);
  const activeFilterCount =
    (search.trim() !== '' ? 1 : 0) + (status !== 'all' ? 1 : 0) + activeExtraFilterCount;
  const hasActiveFilters = activeFilterCount > 0;

  function handleSearchChange(value: string) {
    setSearch(value);
    setPage(1);
  }

  function handleStatusChange(value: ExamSessionStatusFilter | 'all') {
    setStatus(value);
    setPage(1);
  }

  function handleExamTypeChange(value: string) {
    setExamType(value as typeof examType);
    setPage(1);
  }

  function handleClassChange(value: string) {
    setClassId(value);
    setPage(1);
  }

  function handleSemesterChange(value: string | null) {
    semesterFilter.setSemesterName(value);
    setPage(1);
  }

  function handlePageSizeChange(nextSize: number) {
    setPageSize(nextSize);
    setPage(1);
  }

  function goToWeek(offsetDays: number) {
    setWeekStart((current) => addDays(current, offsetDays));
  }

  function clearFilters() {
    setSearch('');
    setStatus('all');
    setExamType('all');
    setClassId('all');
    setPage(1);
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Quản lý kỳ thi"
        description="Các phiên thi bạn đã tạo, mã để sinh viên tham gia và trạng thái theo thời gian thực."
        actions={
          <div className="flex shrink-0 items-center gap-2.5">
            <SemesterFilter
              value={semesterFilter.semesterName}
              onChange={handleSemesterChange}
              semesters={semesterChoices}
            />
            <Button asChild>
              <Link href="/teacher/exam-sessions/new">
                <Plus className="h-4 w-4" aria-hidden="true" />
                Tạo phiên thi
              </Link>
            </Button>
          </div>
        }
      />

      {/* Single Unified 2-Row Control Card */}
      <Card className="overflow-hidden border-border bg-card shadow-sm">
        {/* Row 1: Single-row non-wrapping status filter pills + active filter reset */}
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
          <div
            role="tablist"
            aria-label="Lọc theo trạng thái"
            data-testid="status-filter-tabs"
            className="flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto whitespace-nowrap"
          >
            {(['all', ...STATUS_FILTER_OPTIONS] as const).map((value) => {
              const selected = status === value;
              const isLive = value === 'active' || value === 'collecting';
              const label = value === 'all' ? 'Tất cả' : STATUS_FILTER_LABELS[value];
              return (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => handleStatusChange(value)}
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-small font-medium transition-colors duration-150',
                    selected
                      ? 'border-primary/35 bg-primary-subtle text-primary shadow-sm'
                      : 'border-transparent bg-surface-2/70 text-muted-foreground hover:bg-surface-2 hover:text-foreground',
                  )}
                >
                  {isLive ? (
                    <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                      <span
                        className={cn(
                          'absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 motion-reduce:animate-none motion-reduce:hidden',
                          statusTabDot(value),
                        )}
                      />
                      <span
                        className={cn(
                          'relative inline-flex h-2 w-2 rounded-full',
                          statusTabDot(value),
                        )}
                      />
                    </span>
                  ) : (
                    <span
                      className={cn('h-2 w-2 shrink-0 rounded-full', statusTabDot(value))}
                      aria-hidden="true"
                    />
                  )}
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {hasActiveFilters && (
            <div className="flex shrink-0 items-center gap-2">
              <span className="hidden rounded-full bg-surface-2 px-2 py-0.5 text-caption font-semibold tabular-nums text-muted-foreground sm:inline-flex">
                {activeFilterCount} bộ lọc
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-testid="clear-filters-toolbar"
                onClick={clearFilters}
                className="h-8 shrink-0 gap-1 px-2 text-small text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Xóa bộ lọc
              </Button>
            </div>
          )}
        </div>

        {/* Row 2: View toggle, Week Navigator, Search, Class & Exam Type */}
        <div className="flex flex-col gap-2.5 bg-surface-2/30 px-4 py-3 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Kiểu hiển thị"
              className="inline-flex rounded-lg border border-border bg-surface-2 p-0.5"
            >
              {VIEW_OPTIONS.map((option) => {
                const Icon = option.icon;
                const selected = view === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setView(option.value)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-small font-semibold transition-colors duration-150',
                      selected
                        ? 'bg-surface text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {option.label}
                  </button>
                );
              })}
            </div>

            {view === 'calendar' && (
              <div className="flex items-center gap-2">
                <div className="inline-flex items-center overflow-hidden rounded-lg border border-border bg-surface">
                  <button
                    type="button"
                    aria-label="Tuần trước"
                    onClick={() => goToWeek(-7)}
                    className="px-2.5 py-1.5 text-foreground transition-colors hover:bg-surface-2"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <span className="border-x border-border px-3 py-1.5 text-small font-semibold tabular-nums">
                    {shortDate(weekStart)} – {shortDate(addDays(weekStart, 6))}
                  </span>
                  <button
                    type="button"
                    aria-label="Tuần sau"
                    onClick={() => goToWeek(7)}
                    className="px-2.5 py-1.5 text-foreground transition-colors hover:bg-surface-2"
                  >
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setWeekStart(startOfWeek(new Date()))}
                >
                  Tuần này
                </Button>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center lg:justify-end">
            <div className="flex items-center gap-2 sm:contents">
              <div className="relative flex-1 sm:w-64 sm:flex-none">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  value={search}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  placeholder="Tìm theo tên hoặc mã phiên thi..."
                  className="bg-surface pl-9"
                  aria-label="Tìm kiếm phiên thi"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                aria-expanded={filtersOpen}
                aria-controls="exam-sessions-extra-filters"
                onClick={() => setFiltersOpen((v) => !v)}
                className="min-h-10 shrink-0 sm:hidden"
              >
                <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                Bộ lọc{activeExtraFilterCount > 0 ? ` (${activeExtraFilterCount})` : ''}
              </Button>
            </div>

            <div
              id="exam-sessions-extra-filters"
              className={cn(filtersOpen ? 'flex flex-col gap-2 sm:contents' : 'hidden sm:contents')}
            >
              {classChoices.length > 1 && (
                <Select value={classId} onValueChange={handleClassChange}>
                  <SelectTrigger className="bg-surface sm:w-52" aria-label="Lọc theo lớp">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Tất cả lớp</SelectItem>
                    {classChoices.map((klass) => (
                      <SelectItem key={klass.id} value={klass.id}>
                        {klass.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              <Select value={examType} onValueChange={handleExamTypeChange}>
                <SelectTrigger className="bg-surface sm:w-40" aria-label="Lọc theo loại kỳ thi">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tất cả loại</SelectItem>
                  {EXAM_TYPE_OPTIONS.map((value) => (
                    <SelectItem key={value} value={value}>
                      {EXAM_TYPE_LABELS[value] ?? value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
      </Card>

      <div data-animate className="flex flex-col gap-4">
        {view === 'calendar' ? (
          calendarQuery.isLoading ? (
            <Card>
              <CardContent className="flex flex-col gap-3 p-6">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-24 w-full" />
                ))}
              </CardContent>
            </Card>
          ) : calendarQuery.error ? (
            <Alert variant="destructive">
              <AlertDescription className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
                <span>Không tải được lịch phiên thi. Hãy thử lại.</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => calendarQuery.refetch()}
                >
                  Thử lại
                </Button>
              </AlertDescription>
            </Alert>
          ) : (
            <>
              <SessionCalendar
                sessions={calendarQuery.data?.items ?? []}
                weekStart={weekStart}
              />
              <p className="text-small text-muted-foreground tabular-nums">
                {calendarQuery.data?.total ?? 0} phiên thi trong tuần này.
              </p>
            </>
          )
        ) : isLoading ? (
          <Card>
            <CardContent className="flex flex-col gap-3 p-6">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </CardContent>
          </Card>
        ) : error ? (
          <Alert variant="destructive">
            <AlertDescription className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
              <span>Không tải được danh sách phiên thi. Hãy thử lại.</span>
              <Button type="button" variant="outline" size="sm" onClick={() => refetch()}>
                Thử lại
              </Button>
            </AlertDescription>
          </Alert>
        ) : data && data.items.length === 0 ? (
          <Card>
            {hasActiveFilters ? (
              <EmptyState
                icon={CalendarClock}
                title="Không tìm thấy phiên thi phù hợp"
                description="Thử đổi từ khoá tìm kiếm hoặc bộ lọc trạng thái/loại kỳ thi."
                action={
                  <Button
                    type="button"
                    variant="outline"
                    data-testid="clear-filters-empty"
                    onClick={clearFilters}
                  >
                    Xóa bộ lọc
                  </Button>
                }
              />
            ) : semesterFilter.semesterName !== null ? (
              <EmptyState
                icon={CalendarClock}
                title="Không có phiên thi nào trong học kỳ này"
                description="Bạn có thể chọn học kỳ khác, hoặc xem toàn bộ phiên thi đã từng tạo."
                tone="muted"
                action={
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleSemesterChange(null)}
                  >
                    Xem tất cả học kỳ
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon={CalendarClock}
                title="Chưa có phiên thi nào"
                description="Tạo phiên thi đầu tiên để lấy mã cho sinh viên và bắt đầu thu bài."
                action={
                  <Button asChild>
                    <Link href="/teacher/exam-sessions/new">
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      Tạo phiên thi
                    </Link>
                  </Button>
                }
              />
            )}
          </Card>
        ) : (
          <>
            {isNarrow ? (
              <ExamSessionCards
                sessions={data?.items ?? []}
                statusNow={statusNow}
                onCopyCode={(code) => void copySessionCode(code)}
              />
            ) : (
              <Card className="overflow-hidden border-border bg-card shadow-sm">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-surface-2/50 hover:bg-surface-2/50">
                      <TableHead className="min-w-[18rem]">Phiên thi &amp; Lớp học phần</TableHead>
                      <TableHead className="whitespace-nowrap">Mã phiên</TableHead>
                      <TableHead className="whitespace-nowrap">Loại</TableHead>
                      <TableHead className="whitespace-nowrap">Thời gian</TableHead>
                      <TableHead className="whitespace-nowrap text-center">Trạng thái</TableHead>
                      <TableHead className="whitespace-nowrap text-right">Thao tác</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data?.items.map((session) => {
                      const displayStatus = getDisplaySessionStatus(
                        session.status,
                        session.startTime,
                        session.endTime,
                        statusNow,
                      );
                      const rowHref = examSessionRowHref(session.id, session.startTime);
                      const classLabel =
                        formatSectionAndNominalClass(session.className, session.nominalClassCode) ??
                        session.className;
                      const periodInfo = formatSessionPeriodInfo(
                        session.startPeriod,
                        session.endPeriod,
                        session.durationMinutes,
                      );
                      const isLive = isLiveSessionStatus(session.status);

                      return (
                        <TableRow
                          key={session.id}
                          className="cursor-pointer transition-colors hover:bg-surface-2/50"
                          onClick={() => router.push(rowHref)}
                        >
                          <TableCell
                            className="min-w-[18rem] max-w-[28rem] py-2"
                            title={session.name}
                          >
                            <div className="line-clamp-2 whitespace-normal text-small font-medium leading-snug text-foreground">
                              {session.name}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 truncate text-caption text-muted-foreground">
                              <span className="truncate">{classLabel || String.fromCharCode(8212)}</span>
                              {session.roomCode && (
                                <>
                                  <span aria-hidden="true" className="shrink-0">·</span>
                                  <span className="shrink-0 font-mono">{session.roomCode}</span>
                                </>
                              )}
                              {periodInfo && (
                                <>
                                  <span aria-hidden="true" className="shrink-0">·</span>
                                  <span className="shrink-0 tabular-nums">{periodInfo}</span>
                                </>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="py-2">
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                void copySessionCode(session.code);
                              }}
                              className="group inline-flex items-center gap-1.5 rounded-md border border-border bg-surface-2 px-2.5 py-1 font-mono text-small font-semibold tracking-[0.12em] text-primary transition-colors duration-150 hover:border-accent hover:bg-accent-subtle"
                              aria-label={`Sao chép mã phiên thi ${session.code}`}
                              title="Sao chép mã phiên thi để gửi cho sinh viên"
                            >
                              {session.code}
                              <Copy
                                className="h-3.5 w-3.5 text-muted-foreground transition-colors group-hover:text-accent-strong"
                                aria-hidden="true"
                              />
                            </button>
                          </TableCell>
                          <TableCell className="whitespace-nowrap py-2">
                            <Badge variant={EXAM_TYPE_BADGE_VARIANT[session.examType] ?? 'default'}>
                              {EXAM_TYPE_LABELS[session.examType] ?? session.examType}
                            </Badge>
                          </TableCell>
                          <TableCell className="whitespace-nowrap py-2 tabular-nums">
                            <div className="text-small font-medium leading-snug text-foreground">
                              {formatSessionDate(session.startTime)}
                            </div>
                            <div className="text-caption text-muted-foreground">
                              {formatTimeRange(session.startTime, session.endTime)}
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap py-2 text-center">
                            <Badge
                              variant={displayStatus.variant}
                              className={EXAM_SESSION_STATUS_BADGE_CLASS}
                            >
                              {displayStatus.label}
                            </Badge>
                          </TableCell>
                          <TableCell
                            className="py-2 text-right"
                            onClick={(event) => event.stopPropagation()}
                          >
                            <div className="flex flex-nowrap items-center justify-end gap-1.5">
                              <Button asChild variant="outline" size="sm">
                                <Link href={`/teacher/exam-sessions/${session.id}`}>
                                  <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  Thiết lập
                                </Link>
                              </Button>
                              <Button
                                asChild
                                variant={isLive ? 'default' : 'outline'}
                                size="sm"
                              >
                                <Link href={`/exam-sessions/${session.id}`}>
                                  <DoorOpen className="h-3.5 w-3.5" aria-hidden="true" />
                                  Vận hành
                                </Link>
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </Card>
            )}

            <div
              data-testid="exam-sessions-pagination"
              className="flex flex-col gap-3 rounded-xl border border-border bg-card px-4 py-3 text-small text-muted-foreground shadow-sm sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="tabular-nums">
                  Hiển thị {rangeStart}–{rangeEnd} / {total} phiên thi
                </span>
                <label className="inline-flex items-center gap-1.5">
                  <span>Mỗi trang</span>
                  <select
                    aria-label="Số phiên mỗi trang"
                    value={pageSize}
                    onChange={(event) => handlePageSizeChange(Number(event.target.value))}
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
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Trước
                </Button>
                <span className="min-w-[6.5rem] text-center text-small font-medium tabular-nums text-foreground">
                  Trang {page} / {totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Sau
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
