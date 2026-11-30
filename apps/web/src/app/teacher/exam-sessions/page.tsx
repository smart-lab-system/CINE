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
  Settings2,
  SlidersHorizontal,
} from 'lucide-react';
import { useExamSessions, useExamSessionsInRange } from '@/hooks/useExamSession';
import { useSessionViewMode } from '@/hooks/useSessionViewMode';
import { NARROW_LIST_QUERY, useMediaQuery } from '@/hooks/useMediaQuery';
import { ExamSessionCards, formatSessionDateTime } from './_components/ExamSessionCards';
import { SessionCalendar } from './_components/session-calendar';
import { examSessionRowHref } from './_components/session-row-href';
import { addDays, shortDate, startOfWeek, weekRange } from '@/lib/exam-calendar';
import { cn } from '@/lib/utils';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { EmptyState } from '@/components/layout/empty-state';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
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

const VIEW_OPTIONS = [
  { value: 'table' as const, label: 'Bảng', icon: List },
  { value: 'calendar' as const, label: 'Lịch', icon: CalendarDays },
];

async function copySessionCode(code: string) {
  try {
    await navigator.clipboard.writeText(code);
    toast.success(`Đã sao chép mã "${code}"`);
  } catch {
    // Clipboard access can be denied (permissions, non-HTTPS context) -
    // the code is still right there in the table for the teacher to read
    // out loud, so this is a degraded-but-usable failure, not a dead end.
    toast.error('Không sao chép được - hãy đọc mã trực tiếp cho sinh viên.');
  }
}

const PAGE_SIZE = 20;

/**
 * Lọc theo học kỳ, mặc định là kỳ hợp lý nhất hôm nay (tính từ ngày, xem
 * `useSemesterFilter` - cùng định nghĩa mà badge trên topbar, "Lớp của
 * tôi" và trang Bài thu đang đọc). Thêm 2026-09-15: yêu cầu QA "Tạo filter
 * cho cả trang quản lý kỳ thi và bài thu" lần đầu chỉ làm ba bộ lọc
 * tên/trạng thái/loại, nên một giảng viên dạy qua nhiều kỳ phải lật từng
 * trang 20 dòng mới tìm lại được phiên của kỳ cũ.
 *
 * "Tất cả học kỳ" luôn nằm trong dropdown: phiên của kỳ cũ vẫn phải mở
 * lại được để tra bài thi bù (CLAUDE.md §1.2 - học kỳ không bao giờ chặn
 * một thao tác).
 */
export default function ExamSessionsListPage() {
  const router = useRouter();
  const teachingClasses = useTeachingClasses();
  // MỌI lớp của giảng viên, không chỉ những lớp có phiên trên trang đang
  // xem - cùng lý do với danh sách học kỳ bên dưới.
  const classChoices = teachingClasses.data ?? [];

  const [view, setView] = useSessionViewMode();
  // Tuần đang xem, luôn là một thứ Hai. Khởi tạo bằng tuần chứa hôm nay.
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));

  const [page, setPage] = useState(1);
  const [classId, setClassId] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<ExamSessionStatusFilter | 'all'>('all');
  const [examType, setExamType] = useState<ExamType | 'all'>('all');
  const debouncedSearch = useDebouncedValue(search, 300);
  const semesterFilter = useSemesterFilter('teacher-exam-sessions');

  const { data, error, isLoading, refetch } = useExamSessions({
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch.trim() || undefined,
    status: status === 'all' ? undefined : status,
    examType: examType === 'all' ? undefined : examType,
    // `?? undefined`: null nghĩa là "tất cả kỳ", và cách nói điều đó với
    // API là KHÔNG gửi tham số - xem doc của SearchExamSessionsParams.
    semesterName: semesterFilter.semesterName ?? undefined,
    classId: classId === 'all' ? undefined : classId,
  });

  // Lịch có truy vấn RIÊNG, và chỉ chạy khi đang ở chế độ lịch. Hai truy vấn
  // chứ không một: trang danh sách phân trang 20 dòng, còn lưới tuần phải có
  // ĐỦ phiên của tuần - gộp chúng lại thì một trong hai phải nói dối.
  const calendarRange = weekRange(weekStart);
  const calendarQuery = useExamSessionsInRange(
    {
      page: 1,
      pageSize: PAGE_SIZE,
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

  // Danh sách kỳ đến từ SERVER, tính trên toàn bộ phiên của giảng viên và
  // cố ý không chịu ảnh hưởng của bộ lọc đang bật.
  //
  // Bản trước tự gom danh sách này từ những trang đã tải, nên một kỳ chỉ
  // xuất hiện ở trang 3 thì không chọn được cho tới khi người dùng lật tới
  // trang 3 - trong khi phép lọc lại chạy trên TOÀN BỘ dữ liệu.
  //
  // Vẫn giữ lại danh sách cũ trong lúc tải: mỗi lần đổi bộ lọc là một
  // queryKey mới nên `data` về `undefined`, và dropdown sẽ chớp mất hết lựa
  // chọn giữa hai lần fetch.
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

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const activeExtraFilterCount =
    (classId !== 'all' ? 1 : 0) + (status !== 'all' ? 1 : 0) + (examType !== 'all' ? 1 : 0);
  const hasActiveFilters = search.trim() !== '' || activeExtraFilterCount > 0;

  function handleSearchChange(value: string) {
    setSearch(value);
    setPage(1);
  }

  function handleStatusChange(value: string) {
    setStatus(value as typeof status);
    setPage(1);
  }

  function handleExamTypeChange(value: string) {
    setExamType(value as typeof examType);
    setPage(1);
  }

  function handleClassChange(value: string) {
    setClassId(value);
    // Cùng lý do với đổi học kỳ: trang 3 của lớp này có thể không tồn tại
    // ở lớp kia, và bảng hiện ra rỗng như thể lớp đó chưa từng thi.
    setPage(1);
  }

  function handleSemesterChange(value: string | null) {
    semesterFilter.setSemesterName(value);
    // Đang ở trang 3 của kỳ này mà đổi kỳ thì trang 3 của kỳ kia có thể
    // không tồn tại, và bảng hiện ra rỗng như thể kỳ đó không có phiên nào.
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
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Quản lý kỳ thi"
        description="Các phiên thi bạn đã tạo, mã để sinh viên tham gia và trạng thái theo thời gian thực."
        actions={
          <Button asChild>
            <Link href="/teacher/exam-sessions/new">
              <Plus className="h-4 w-4" aria-hidden="true" />
              Tạo phiên thi
            </Link>
          </Button>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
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
                // aria-pressed, không phải chỉ đổi màu: nút đang bật phải nói
                // được ra trạng thái của mình cho trình đọc màn hình.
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
                className="px-2.5 py-2 text-foreground transition-colors hover:bg-surface-2"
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
                className="px-2.5 py-2 text-foreground transition-colors hover:bg-surface-2"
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
        <div className="flex items-center gap-2 sm:contents">
          <Input
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder="Tìm theo tên hoặc mã phiên thi..."
            className="flex-1 sm:order-3 sm:max-w-xs"
            aria-label="Tìm kiếm phiên thi"
          />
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
          className={cn(filtersOpen ? 'flex flex-col gap-3 sm:contents' : 'hidden sm:contents')}
        >
          <div className="sm:order-1">
            <SemesterFilter
              value={semesterFilter.semesterName}
              onChange={handleSemesterChange}
              semesters={semesterChoices}
            />
          </div>
          {/* Chỉ một lớp thì ô này là nhiễu - cùng luật với Phòng và Loại
              kỳ thi ở màn Bài thu. Học kỳ thì cố ý KHÔNG theo luật đó. */}
          {classChoices.length > 1 && (
            <Select value={classId} onValueChange={handleClassChange}>
              <SelectTrigger className="sm:order-2 sm:w-56" aria-label="Lọc theo lớp">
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
          <Select value={status} onValueChange={handleStatusChange}>
            <SelectTrigger className="sm:order-4 sm:w-56" aria-label="Lọc theo trạng thái">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tất cả trạng thái</SelectItem>
              {STATUS_FILTER_OPTIONS.map((value) => (
                <SelectItem key={value} value={value}>
                  {STATUS_FILTER_LABELS[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={examType} onValueChange={handleExamTypeChange}>
            <SelectTrigger className="sm:order-5 sm:w-40" aria-label="Lọc theo loại kỳ thi">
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
              {/* Lưới vẽ KỂ CẢ khi tuần rỗng: một tuần trống là một câu trả
                  lời hợp lệ ("tuần này bạn không có ca nào"), và thay nó bằng
                  một khối rỗng sẽ giấu mất chính cái lưới mà người dùng đang
                  dùng để điều hướng sang tuần khác. */}
              <SessionCalendar
                sessions={calendarQuery.data?.items ?? []}
                weekStart={weekStart}
              />
              <p className="text-small text-muted-foreground">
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
            {/* Ba câu chuyện khác nhau, không được nói chung một câu.
                "Bộ lọc không khớp" thì xoá bộ lọc; "kỳ này bạn không có
                phiên nào" thì đổi kỳ - và chỉ khi KHÔNG lọc gì cả thì mới
                thật sự là "bạn chưa tạo phiên nào bao giờ" và mới nên mời
                họ tạo. Cùng khuôn với "Lớp của tôi". */}
            {hasActiveFilters ? (
              <EmptyState
                icon={CalendarClock}
                title="Không tìm thấy phiên thi phù hợp"
                description="Thử đổi từ khoá tìm kiếm hoặc bộ lọc trạng thái/loại kỳ thi."
                action={
                  <Button type="button" variant="outline" onClick={clearFilters}>
                    Xoá bộ lọc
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
              <Card className="overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="min-w-[22rem]">Tên phiên thi</TableHead>
                      <TableHead>Mã phiên thi</TableHead>
                      <TableHead className="whitespace-nowrap">Lớp</TableHead>
                      <TableHead>Phòng</TableHead>
                      <TableHead>Loại</TableHead>
                      <TableHead>Bắt đầu</TableHead>
                      <TableHead className="whitespace-nowrap text-center">Trạng thái</TableHead>
                      <TableHead className="text-right">Thao tác</TableHead>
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
                      return (
                        <TableRow
                          key={session.id}
                          className="h-28 cursor-pointer"
                          onClick={() => router.push(rowHref)}
                        >
                          <TableCell
                            className="min-w-[22rem] max-w-[36rem] font-medium text-foreground"
                            title={session.name}
                          >
                            <span className="line-clamp-2 whitespace-normal">{session.name}</span>
                          </TableCell>
                          <TableCell>
                            {/* The code is the one value a teacher reads out
                                loud; make it monospaced, wide-tracked and
                                one click from the clipboard. */}
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                void copySessionCode(session.code);
                              }}
                              className="group inline-flex items-center gap-2 rounded-md border border-border bg-surface-2 px-2.5 py-1 font-mono text-body font-semibold tracking-[0.12em] text-primary transition-colors duration-150 hover:border-accent hover:bg-accent-subtle"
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
                          <TableCell className="whitespace-nowrap text-muted-foreground">
                            {classLabel || String.fromCharCode(8212)}
                          </TableCell>
                          <TableCell className="whitespace-nowrap font-mono">
                            {session.roomCode || String.fromCharCode(8212)}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            {EXAM_TYPE_LABELS[session.examType] ?? session.examType}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-muted-foreground">
                            {formatSessionDateTime(session.startTime)}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-center">
                            <Badge variant={displayStatus.variant} className={EXAM_SESSION_STATUS_BADGE_CLASS}>
                              {displayStatus.label}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right" onClick={(event) => event.stopPropagation()}>
                            <div className="flex flex-nowrap items-center justify-end gap-1">
                              <Button asChild variant="outline" size="sm">
                                <Link href={`/teacher/exam-sessions/${session.id}`}>
                                  <Settings2 className="h-4 w-4" aria-hidden="true" />
                                  Thiết lập
                                </Link>
                              </Button>
                              <Button asChild variant="outline" size="sm">
                                <Link href={`/exam-sessions/${session.id}`}>
                                  <DoorOpen className="h-4 w-4" aria-hidden="true" />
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

            <div className="flex items-center justify-between gap-4 text-small text-muted-foreground">
              <span>
                Trang {page}/{totalPages} • {total} phiên thi
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Trước
                </Button>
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
