'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Eye, GitBranch, Layers, ListChecks, Plus, Search, Waypoints, X } from 'lucide-react';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState } from '@/components/layout/empty-state';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { RubricDialog } from '@/app/teacher/rules/_components/RubricDialog';
import { useCurrentAccount } from '@/hooks/useCurrentAccount';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useQuestionRubrics } from '@/hooks/useGrading';
import { useAcademicYears, useSemesters } from '@/hooks/useMasterData';
import { NARROW_LIST_QUERY, useMediaQuery } from '@/hooks/useMediaQuery';
import { useTeachingClasses } from '@/hooks/useTeaching';
import { cn } from '@/lib/utils';
import { RubricCards } from './_components/RubricCards';
import {
  buildQsRubricRows,
  courseIdsForTerm,
  filterQsRubricRows,
  qsRubricsSummary,
  type QsTypeFilter,
} from './filter-qs-rubrics';

export default function QsRubricsPage() {
  const router = useRouter();
  const isNarrow = useMediaQuery(NARROW_LIST_QUERY);
  const rubrics = useQuestionRubrics();
  const teaching = useTeachingClasses();
  const account = useCurrentAccount();
  const years = useAcademicYears({ page: 1, pageSize: 100 });
  /** Toàn bộ kỳ - dùng suy thời điểm tạo + map năm; filter dropdown lọc client. */
  const allSemestersQuery = useSemesters({ page: 1, pageSize: 100 });
  const [academicYearId, setAcademicYearId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const [search, setSearch] = useState('');
  const [courseId, setCourseId] = useState<string | null>(null);
  const [semesterId, setSemesterId] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<QsTypeFilter>('all');
  const debouncedSearch = useDebouncedValue(search, 300);

  const classes = teaching.data ?? [];
  const yearItems = years.data?.items ?? [];
  const allSemesters = allSemestersQuery.data?.items ?? [];
  const semesterItems = useMemo(
    () =>
      academicYearId
        ? allSemesters.filter((s) => s.academicYearId === academicYearId)
        : allSemesters,
    [allSemesters, academicYearId],
  );

  const courseLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const klass of classes) {
      if (!klass.courseId) continue;
      if (!map.has(klass.courseId)) {
        map.set(klass.courseId, klass.courseName);
      }
    }
    return map;
  }, [classes]);

  const courseOptions = useMemo(() => {
    const fromTeaching = [...courseLabelById.entries()].map(([id, label]) => ({
      value: id,
      label,
      keywords: label,
    }));
    const fromRubrics = (rubrics.data ?? [])
      .filter((r) => (r.kind ?? 'qa') === 'qs' && r.courseId)
      .map((r) => r.courseId!)
      .filter((id) => !courseLabelById.has(id));
    for (const id of new Set(fromRubrics)) {
      fromTeaching.push({ value: id, label: id, keywords: id });
    }
    return fromTeaching.sort((a, b) => a.label.localeCompare(b.label, 'vi'));
  }, [courseLabelById, rubrics.data]);

  const semesterYearById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of allSemesters) map.set(s.id, s.academicYearId);
    return map;
  }, [allSemesters]);

  const allowedCourseIds = useMemo(
    () =>
      courseIdsForTerm(classes, {
        academicYearId,
        semesterId,
        semesterYearById,
      }),
    [classes, academicYearId, semesterId, semesterYearById],
  );

  const rows = useMemo(
    () =>
      buildQsRubricRows(
        rubrics.data ?? [],
        courseLabelById,
        account?.name?.trim() || account?.email || '-',
        allSemesters,
      ),
    [rubrics.data, courseLabelById, account, allSemesters],
  );

  const summary = useMemo(() => qsRubricsSummary(rows), [rows]);

  const visible = useMemo(
    () =>
      filterQsRubricRows(rows, {
        search: debouncedSearch,
        courseId,
        allowedCourseIds,
        typeFilter,
      }),
    [rows, debouncedSearch, courseId, allowedCourseIds, typeFilter],
  );

  const hasActiveFilters =
    search.trim() !== '' ||
    courseId !== null ||
    academicYearId !== null ||
    semesterId !== null ||
    typeFilter !== 'all';

  function clearFilters() {
    setSearch('');
    setCourseId(null);
    setAcademicYearId(null);
    setSemesterId(null);
    setTypeFilter('all');
  }

  function onYearChange(value: string) {
    const next = value === 'all' ? null : value;
    setAcademicYearId(next);
    setSemesterId(null);
  }

  const ownRubrics = useMemo(
    () => (rubrics.data ?? []).filter((r) => r.owned !== false),
    [rubrics.data],
  );
  const existingNames = useMemo(
    () => [...new Set(ownRubrics.map((r) => r.name).filter(Boolean))],
    [ownRubrics],
  );

  const typePill = (id: QsTypeFilter, label: string) => (
    <button
      type="button"
      aria-pressed={typeFilter === id}
      onClick={() => setTypeFilter(id)}
      className={cn(
        'rounded-full border px-3 py-1 text-caption font-semibold transition-colors',
        typeFilter === id
          ? 'border-primary bg-primary-subtle text-primary'
          : 'border-border bg-surface text-muted-foreground hover:text-foreground',
      )}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Rubric theo câu hỏi"
        description="Rubric theo câu hỏi của bạn và của giảng viên khác cùng môn. Rubric của người khác chỉ xem. Lọc theo môn, năm học và học kỳ."
        actions={
          <Button type="button" variant="primary" onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" aria-hidden="true" />
            Tạo rubric
          </Button>
        }
      />

      <section aria-label="Tổng quan rubric theo câu hỏi" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="bg-card">
          <CardContent className="flex flex-col gap-1.5 p-4">
            <div className="flex items-center justify-between text-caption font-medium text-muted-foreground">
              <span>Tổng rubric câu hỏi</span>
              <ListChecks className="h-4 w-4 text-primary" aria-hidden="true" />
            </div>
            <div className="text-h2 font-bold tabular-nums text-foreground">
              {summary.total} rubric
            </div>
            <p className="text-caption text-muted-foreground">Đang hoạt động trong thư viện</p>
          </CardContent>
        </Card>

        <Card className="bg-card">
          <CardContent className="flex flex-col gap-1.5 p-4">
            <div className="flex items-center justify-between text-caption font-medium text-muted-foreground">
              <span>Nhiều cách giải</span>
              <GitBranch className="h-4 w-4 text-accent-strong" aria-hidden="true" />
            </div>
            <div className="text-h2 font-bold tabular-nums text-foreground">
              {summary.multiCount} rubric
            </div>
            <p className="text-caption text-muted-foreground">AI tự chọn hướng giải phù hợp nhất</p>
          </CardContent>
        </Card>

        <Card className="bg-card">
          <CardContent className="flex flex-col gap-1.5 p-4">
            <div className="flex items-center justify-between text-caption font-medium text-muted-foreground">
              <span>Một cách giải</span>
              <Layers className="h-4 w-4 text-primary" aria-hidden="true" />
            </div>
            <div className="text-h2 font-bold tabular-nums text-foreground">
              {summary.singleCount} rubric
            </div>
            <p className="text-caption text-muted-foreground">Chấm theo một khung tiêu chí cố định</p>
          </CardContent>
        </Card>

        <Card className="bg-card">
          <CardContent className="flex flex-col gap-1.5 p-4">
            <div className="flex items-center justify-between text-caption font-medium text-muted-foreground">
              <span>Tổng số bước chấm</span>
              <Waypoints className="h-4 w-4 text-success-strong" aria-hidden="true" />
            </div>
            <div className="text-h2 font-bold tabular-nums text-foreground">
              {summary.totalSteps} bước
            </div>
            <p className="text-caption text-muted-foreground">Trên toàn bộ cách giải hiện có</p>
          </CardContent>
        </Card>
      </section>

      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative flex-1 sm:max-w-xs">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo tên rubric…"
              aria-label="Tìm theo tên rubric"
              className="pl-9"
            />
          </div>
          <SearchableSelect
            className="sm:w-56"
            value={courseId ?? ''}
            onValueChange={(value) => setCourseId(value || null)}
            options={courseOptions}
            placeholder="Môn học"
            searchPlaceholder="Gõ tên môn…"
            allowClear
            clearLabel="Tất cả môn"
            ariaLabel="Lọc theo môn"
          />
          <Select value={academicYearId ?? 'all'} onValueChange={onYearChange}>
            <SelectTrigger className="sm:w-52" aria-label="Lọc theo năm học">
              <SelectValue placeholder="Năm học" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tất cả năm học</SelectItem>
              {yearItems.map((y) => (
                <SelectItem key={y.id} value={y.id}>
                  {y.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={semesterId ?? 'all'}
            onValueChange={(v) => setSemesterId(v === 'all' ? null : v)}
          >
            <SelectTrigger className="sm:w-56" aria-label="Lọc theo học kỳ">
              <SelectValue placeholder="Học kỳ" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tất cả học kỳ</SelectItem>
              {semesterItems.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {hasActiveFilters ? (
            <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
              <X className="size-4" aria-hidden="true" />
              Xóa lọc
            </Button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Lọc theo dạng cách giải">
          {typePill('all', 'Tất cả')}
          {typePill('multi', 'Nhiều cách giải')}
          {typePill('single', 'Một cách giải')}
        </div>
      </div>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {rubrics.isLoading || teaching.isLoading ? (
            <div className="flex flex-col gap-3 p-6">
              <Skeleton className="h-5 w-1/3" />
              <Skeleton className="h-5 w-1/2" />
              <Skeleton className="h-5 w-2/5" />
            </div>
          ) : rubrics.isError ? (
            <div className="p-6">
              <Alert variant="destructive">
                <AlertDescription>
                  {rubrics.error instanceof Error
                    ? rubrics.error.message
                    : 'Không tải được danh sách rubric.'}
                </AlertDescription>
              </Alert>
            </div>
          ) : rows.length === 0 ? (
            <EmptyState
              icon={ListChecks}
              title="Chưa có rubric theo câu hỏi"
              description="Tạo rubric theo câu hỏi với nhiều cách giải hoặc một cách giải."
              tone="muted"
              action={
                <Button type="button" onClick={() => setCreateOpen(true)}>
                  <Plus className="size-4" aria-hidden="true" />
                  Tạo rubric
                </Button>
              }
            />
          ) : visible.length === 0 ? (
            <EmptyState
              icon={ListChecks}
              title="Không có rubric khớp bộ lọc"
              description="Thử đổi tên, môn, năm học hoặc học kỳ - hoặc xóa lọc để xem lại toàn bộ."
              tone="muted"
              action={
                <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
                  Xóa lọc
                </Button>
              }
            />
          ) : isNarrow ? (
            <RubricCards rows={visible} />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead scope="col">Tên rubric</TableHead>
                    <TableHead scope="col">Môn</TableHead>
                    <TableHead scope="col">Dạng</TableHead>
                    <TableHead scope="col" className="text-center">
                      Cách giải
                    </TableHead>
                    <TableHead scope="col" className="text-center">
                      Số bước
                    </TableHead>
                    <TableHead scope="col">Người tạo</TableHead>
                    <TableHead scope="col">Thời điểm tạo</TableHead>
                    <TableHead scope="col" className="text-right">
                      <span className="sr-only">Thao tác</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visible.map((row) => {
                    const isMulti = row.isMultiApproach ?? row.approachCount > 1;
                    return (
                      <TableRow
                        key={row.id}
                        className="cursor-pointer"
                        tabIndex={0}
                        aria-label={`Mở chi tiết ${row.name}`}
                        onClick={() => router.push(`/teacher/rubrics/${row.id}`)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            router.push(`/teacher/rubrics/${row.id}`);
                          }
                        }}
                      >
                        <TableCell className="font-medium">
                          <Link
                            href={`/teacher/rubrics/${row.id}`}
                            className="hover:underline"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {row.name}
                          </Link>
                          {row.readOnly ? (
                            <Badge variant="outline" className="ml-2">
                              Chỉ xem
                            </Badge>
                          ) : null}
                        </TableCell>
                        <TableCell>{row.courseLabel}</TableCell>
                        <TableCell>
                          <Badge variant={isMulti ? 'primary' : 'default'}>
                            {isMulti ? 'Nhiều cách giải' : 'Một cách giải'}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-center tabular-nums">
                          {row.approachCount}
                        </TableCell>
                        <TableCell className="text-center tabular-nums text-muted-foreground">
                          {row.stepCount ?? 0}
                        </TableCell>
                        <TableCell>
                          {row.createdByName}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">
                          {row.createdTermLabel}
                        </TableCell>
                        <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                          <Button asChild size="sm" variant="ghost" className="text-primary hover:text-primary">
                            <Link href={`/teacher/rubrics/${row.id}`}>
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              Xem
                            </Link>
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <RubricDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        existingNames={existingNames}
        errorCounts={{}}
        overviews={[]}
        rubrics={ownRubrics}
        defaultKind="qs-multi"
        allowedCreateKinds={['qs-multi', 'qs-single']}
        onSaved={(saved) => {
          setCreateOpen(false);
          router.push(`/teacher/rubrics/${saved.id}`);
        }}
      />
    </div>
  );
}
