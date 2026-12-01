'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  CircleAlert,
  CircleCheckBig,
  Copy,
  Pencil,
  RotateCcw,
  TriangleAlert,
  Users,
} from 'lucide-react';
import { useCreateExamSession } from '@/hooks/useExamSession';
import { useTeachingClasses } from '@/hooks/useTeaching';
import { useRooms } from '@/hooks/useMasterData';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { EXAM_TYPE_LABELS } from '@/lib/exam-session-display';
import {
  EXAM_DURATION_OPTIONS,
  MAX_SCHOOL_PERIOD,
  MIN_SCHOOL_PERIOD,
  periodSelectLabel,
} from '@/lib/school-periods';
import {
  createExamSessionSchema,
  describeCreateError,
  EXAM_TYPES,
  formScheduleToIso,
  type CreateExamSessionFormValues,
} from './schema';
import { CreateValidationRail } from './_components/CreateValidationRail';
import { ScheduleTimelinePreview } from './_components/ScheduleTimelinePreview';
import {
  evaluateCreateSessionValidation,
  SESSION_NAME_MAX_LENGTH,
  type ValidationErrorField,
} from './_components/create-session-validation';

const EMPTY_FORM: CreateExamSessionFormValues = {
  name: '',
  classId: '',
  roomId: '',
  roomName: '',
  semesterId: '',
  semesterName: '',
  examType: '' as CreateExamSessionFormValues['examType'],
  examDate: '',
  startPeriod: 0 as CreateExamSessionFormValues['startPeriod'],
  endPeriod: 0 as CreateExamSessionFormValues['endPeriod'],
  durationMinutes: 0 as CreateExamSessionFormValues['durationMinutes'],
};

const PERIOD_OPTIONS = Array.from(
  { length: MAX_SCHOOL_PERIOD - MIN_SCHOOL_PERIOD + 1 },
  (_, i) => MIN_SCHOOL_PERIOD + i,
);

const SCHEDULE_FIELDS: readonly ValidationErrorField[] = [
  'examDate',
  'startPeriod',
  'endPeriod',
  'durationMinutes',
];

const FOCUS_TARGET: Record<ValidationErrorField, string> = {
  classId: 'exam-session-class',
  semesterName: 'exam-session-class',
  roomId: 'exam-session-room',
  examType: 'exam-session-type-TK',
  name: 'exam-session-name',
  examDate: 'exam-session-date',
  startPeriod: 'exam-session-start-period',
  endPeriod: 'exam-session-end-period',
  durationMinutes: 'exam-session-duration-45',
};

function buildSessionName(parts: {
  examType: string;
  courseName: string;
  className: string;
  semesterName: string;
}): string {
  const typeLabel = EXAM_TYPE_LABELS[parts.examType];
  if (!typeLabel || !parts.courseName || !parts.className || !parts.semesterName) {
    return '';
  }
  return `${typeLabel} ${parts.courseName} ${parts.className} ${parts.semesterName}`;
}

async function copySessionCode(code: string) {
  try {
    if (!navigator.clipboard?.writeText) {
      throw new Error('clipboard-unavailable');
    }
    await navigator.clipboard.writeText(code);
    toast.success(`Đã sao chép mã "${code}"`);
  } catch {
    toast.error('Không sao chép được - hãy đọc mã trực tiếp cho sinh viên.');
  }
}

export default function NewExamSessionPage() {
  const createExamSession = useCreateExamSession();
  const classes = useTeachingClasses();
  const catalogRooms = useRooms({ page: 1, pageSize: 100, status: 'active' });
  const [created, setCreated] = useState<{ id: string; code: string } | null>(null);
  const [nameEditable, setNameEditable] = useState(false);
  const [touched, setTouched] = useState<ReadonlySet<ValidationErrorField>>(() => new Set());
  const [submitAttempted, setSubmitAttempted] = useState(false);

  const form = useForm<CreateExamSessionFormValues>({
    resolver: zodResolver(createExamSessionSchema),
    defaultValues: EMPTY_FORM,
    mode: 'onChange',
    reValidateMode: 'onChange',
  });

  const watched = form.watch();
  const selectedClass = classes.data?.find((c) => c.id === watched.classId);
  const classSemesterId = watched.semesterId ?? '';
  const classSemesterName = watched.semesterName ?? selectedClass?.semesterName ?? '';
  const examType = watched.examType ?? '';

  const selectionComplete = Boolean(
    selectedClass && classSemesterName && examType && EXAM_TYPE_LABELS[examType],
  );

  // Auto-generate session name while in automatic mode
  useEffect(() => {
    if (nameEditable || !selectionComplete || !selectedClass) return;
    const next = buildSessionName({
      examType,
      courseName: selectedClass.courseName,
      className: selectedClass.name,
      semesterName: classSemesterName,
    });
    if (next && form.getValues('name') !== next) {
      form.setValue('name', next, { shouldDirty: true, shouldValidate: true });
      setTouched((prev) => (prev.has('name') ? prev : new Set(prev).add('name')));
    }
  }, [nameEditable, selectionComplete, selectedClass, classSemesterName, examType, form]);

  const validation = evaluateCreateSessionValidation({
    name: watched.name ?? '',
    classId: watched.classId ?? '',
    semesterId: classSemesterId,
    semesterName: classSemesterName,
    studentCount: selectedClass ? selectedClass.studentCount : null,
    className: selectedClass?.name ?? '',
    roomId: watched.roomId ?? '',
    roomName: watched.roomName ?? '',
    examType,
    examDate: watched.examDate ?? '',
    startPeriod: Number(watched.startPeriod) || 0,
    endPeriod: Number(watched.endPeriod) || 0,
    durationMinutes: Number(watched.durationMinutes) || 0,
  });

  const scheduleTouched = SCHEDULE_FIELDS.some((field) => touched.has(field));

  function markTouched(field: ValidationErrorField) {
    setTouched((prev) => (prev.has(field) ? prev : new Set(prev).add(field)));
  }

  function visibleError(field: ValidationErrorField): string | undefined {
    const msg = validation.errors[field];
    if (!msg) return undefined;
    if (submitAttempted || touched.has(field)) return msg;
    if (scheduleTouched && SCHEDULE_FIELDS.includes(field)) {
      // Show cross-field schedule errors immediately once any schedule field is interacted with
      if (field === 'endPeriod' && Number(watched.endPeriod) > 0) return msg;
      if (field === 'examDate' && Boolean(watched.examDate)) return msg;
      if (field === 'durationMinutes' && Number(watched.durationMinutes) > 0) return msg;
    }
    return undefined;
  }

  const classOptions = (classes.data ?? []).map((klass) => {
    const parts = [klass.courseName, klass.name, klass.semesterName].filter(Boolean);
    return {
      value: klass.id,
      label: parts.join(' · '),
      keywords: [klass.courseName, klass.name, klass.semesterName, String(klass.studentCount)]
        .filter(Boolean)
        .join(' '),
    };
  });

  const roomOptions = (catalogRooms.data?.items ?? []).map((room) => ({
    value: room.id,
    label: room.code ? `${room.name} (${room.code})` : room.name,
    keywords: [room.code, room.building, room.floor].filter(Boolean).join(' '),
  }));

  const classError = visibleError('classId');
  const roomError = visibleError('roomId');
  const typeError = visibleError('examType');
  const nameError = visibleError('name');
  const dateError = visibleError('examDate');
  const startError = visibleError('startPeriod');
  const endError = visibleError('endPeriod');
  const durationError = visibleError('durationMinutes');

  const nameLength = (watched.name ?? '').trim().length;
  const showShortSlotFix =
    Boolean(endError) &&
    validation.minRequiredEnd !== null &&
    Number(watched.endPeriod) > 0 &&
    Number(watched.endPeriod) < validation.minRequiredEnd;

  const showBackdateWarning =
    Boolean(validation.warnings.backdate) &&
    !validation.errors.examDate &&
    (submitAttempted || scheduleTouched);
  const showCrossShiftWarning =
    Boolean(validation.warnings.crossShift) && (submitAttempted || scheduleTouched);

  function focusFirstError() {
    const orderedFields: ValidationErrorField[] = [
      'classId',
      'roomId',
      'examType',
      'name',
      'examDate',
      'durationMinutes',
      'startPeriod',
      'endPeriod',
    ];
    const firstField = orderedFields.find((f) => Boolean(validation.errors[f]));
    if (firstField) {
      document.getElementById(FOCUS_TARGET[firstField])?.focus();
    }
  }

  function onValidSubmit(values: CreateExamSessionFormValues) {
    setSubmitAttempted(true);
    const iso = formScheduleToIso(values);
    if (!iso) {
      toast.error('Không xác định được ngày thi và tiết - kiểm tra lại.');
      return;
    }
    createExamSession.mutate(
      {
        name: values.name,
        classId: values.classId,
        ...(values.roomId
          ? { roomId: values.roomId }
          : { roomName: values.roomName?.trim() || undefined }),
        ...(values.semesterId
          ? { semesterId: values.semesterId }
          : { semesterName: values.semesterName?.trim() || undefined }),
        examType: values.examType,
        startTime: iso.startTime,
        endTime: iso.endTime,
        startPeriod: values.startPeriod,
        endPeriod: values.endPeriod,
        durationMinutes: values.durationMinutes,
      },
      {
        onSuccess: (session) => setCreated({ id: session.id, code: session.code }),
      },
    );
  }

  function onInvalidSubmit() {
    setSubmitAttempted(true);
    focusFirstError();
  }

  function handleToggleNameMode() {
    if (nameEditable) {
      setNameEditable(false);
      if (selectionComplete && selectedClass) {
        const autoName = buildSessionName({
          examType,
          courseName: selectedClass.courseName,
          className: selectedClass.name,
          semesterName: classSemesterName,
        });
        if (autoName) {
          form.setValue('name', autoName, { shouldDirty: true, shouldValidate: true });
          markTouched('name');
        }
      }
    } else {
      setNameEditable(true);
      requestAnimationFrame(() => {
        document.getElementById('exam-session-name')?.focus();
      });
    }
  }

  if (created) {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
        <Card data-animate role="status" className="overflow-hidden">
          <div className="h-1 w-full bg-success" aria-hidden="true" />
          <CardHeader className="items-center text-center">
            <span className="icon-chip mb-1 h-12 w-12 rounded-full bg-success-subtle text-success-strong">
              <CircleCheckBig className="h-6 w-6" aria-hidden="true" />
            </span>
            <CardTitle>Đã tạo phiên thi</CardTitle>
            <CardDescription>
              Đọc mã này cho sinh viên hoặc chiếu lên máy chiếu để sinh viên tự nhập vào phòng chờ.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center gap-6">
            <p className="break-all text-center text-beacon text-primary">{created.code}</p>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => copySessionCode(created.code)}
            >
              <Copy className="h-4 w-4" aria-hidden="true" />
              Sao chép mã
            </Button>

            <div className="flex w-full flex-col gap-2 sm:flex-row sm:flex-wrap">
              <Button asChild className="flex-1">
                <Link href={`/teacher/exam-sessions/${created.id}`}>Thiết lập phiên</Link>
              </Button>
              <Button asChild variant="outline" className="flex-1">
                <Link href={`/exam-sessions/${created.id}`}>Vào phòng chờ</Link>
              </Button>
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                onClick={() => {
                  form.reset(EMPTY_FORM);
                  createExamSession.reset();
                  setNameEditable(false);
                  setTouched(new Set());
                  setSubmitAttempted(false);
                  setCreated(null);
                }}
              >
                Tạo phiên thi khác
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-8">
      <PageHeader
        title="Tạo phiên thi mới"
        description="Khai báo lớp, phòng, loại kỳ và khung giờ. Thư mục bài thi và rubric gắn ở bước Thiết lập sau khi tạo."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/teacher/exam-sessions">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Danh sách phiên thi
            </Link>
          </Button>
        }
      />

      <form
        onSubmit={form.handleSubmit(onValidSubmit, onInvalidSubmit)}
        noValidate
        className="grid gap-6 lg:grid-cols-12 lg:items-start"
      >
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-8">
          {/* Card 1: Session identity */}
          <Card>
            <CardHeader>
              <CardTitle>Thông tin phiên thi</CardTitle>
              <CardDescription>
                Chọn lớp thi được phân công, phòng máy và loại kỳ thi. Học kỳ được tự động suy từ lớp thi.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <FormField
                id="exam-session-class"
                label="Lớp thi"
                error={classes.isError ? undefined : classError}
              >
                <Controller
                  control={form.control}
                  name="classId"
                  render={({ field }) => (
                    <SearchableSelect
                      value={field.value}
                      onValueChange={(value) => {
                        field.onChange(value);
                        markTouched('classId');
                        const klass = classes.data?.find((c) => c.id === value);
                        form.setValue('semesterId', klass?.semesterId ?? '', { shouldValidate: true });
                        form.setValue('semesterName', klass?.semesterName ?? '', { shouldValidate: true });
                      }}
                      options={classOptions}
                      disabled={classes.isLoading || classes.isError}
                      placeholder={classes.isLoading ? 'Đang tải…' : 'Chọn lớp thi'}
                      searchPlaceholder="Gõ môn, mã lớp hoặc học kỳ…"
                      emptyText="Không tìm thấy lớp."
                      ariaLabel="Chọn lớp thi"
                    />
                  )}
                />
                {classes.isError && (
                  <p
                    role="alert"
                    className="flex items-center gap-1.5 text-small font-medium text-danger-strong"
                  >
                    <CircleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Không tải được danh sách lớp.
                    <button
                      type="button"
                      onClick={() => classes.refetch()}
                      className="rounded-sm underline underline-offset-2 hover:no-underline"
                    >
                      Thử lại
                    </button>
                  </p>
                )}
              </FormField>

              {selectedClass && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-border bg-surface-2 px-3.5 py-2.5 text-small">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Học kỳ:{' '}
                    <strong className="font-medium text-foreground">
                      {selectedClass.semesterName || 'Chưa gắn học kỳ'}
                    </strong>
                  </span>
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Sĩ số:{' '}
                    <strong className="font-medium tabular-nums text-foreground">
                      {selectedClass.studentCount} sinh viên
                    </strong>
                  </span>
                </div>
              )}

              {!classes.isLoading && !classes.isError && classes.data?.length === 0 && (
                <Alert variant="info">
                  <AlertDescription>
                    Bạn chưa có lớp nào.{' '}
                    <Link href="/teacher/classes" className="font-semibold underline">
                      Xem lớp của tôi
                    </Link>{' '}
                    - một phiên thi luôn thuộc về một lớp được phân công.
                  </AlertDescription>
                </Alert>
              )}

              {validation.warnings.noRoster && (
                <Alert variant="warning">
                  <TriangleAlert />
                  <AlertDescription>{validation.warnings.noRoster}</AlertDescription>
                </Alert>
              )}

              <FormField
                id="exam-session-room"
                label="Phòng thi"
                hint="Chọn từ danh mục. Tên phòng hiện tại sẽ được lưu cố định khi tạo phiên."
                error={roomError}
              >
                <Controller
                  control={form.control}
                  name="roomId"
                  render={({ field }) => (
                    <SearchableSelect
                      value={field.value || ''}
                      onValueChange={(value) => {
                        field.onChange(value);
                        markTouched('roomId');
                      }}
                      options={roomOptions}
                      disabled={catalogRooms.isLoading}
                      placeholder={
                        catalogRooms.isLoading
                          ? 'Đang tải phòng…'
                          : roomOptions.length
                            ? 'Chọn phòng'
                            : 'Chưa có phòng đang hoạt động trong danh mục'
                      }
                      searchPlaceholder="Gõ tên hoặc mã phòng…"
                      emptyText="Không tìm thấy phòng."
                      ariaLabel="Chọn phòng thi"
                    />
                  )}
                />
              </FormField>

              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-small font-medium text-foreground">Loại kỳ thi</legend>
                <Controller
                  control={form.control}
                  name="examType"
                  render={({ field }) => (
                    <div className="grid gap-3 sm:grid-cols-3">
                      {EXAM_TYPES.map((type) => (
                        <label
                          key={type}
                          className="group relative flex cursor-pointer flex-col gap-1 rounded-lg border border-border bg-surface p-3 transition-colors motion-reduce:transition-none hover:bg-surface-2 has-[:checked]:border-accent-strong has-[:checked]:bg-accent-subtle has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
                        >
                          <input
                            type="radio"
                            id={`exam-session-type-${type}`}
                            name={field.name}
                            value={type}
                            checked={field.value === type}
                            onChange={() => {
                              field.onChange(type);
                              markTouched('examType');
                            }}
                            onBlur={field.onBlur}
                            className="sr-only"
                          />
                          <span className="text-body font-semibold text-foreground">{type}</span>
                          <span className="text-small text-muted-foreground">
                            {EXAM_TYPE_LABELS[type]}
                          </span>
                          <CheckCircle2
                            aria-hidden="true"
                            className="absolute right-3 top-3 hidden h-4 w-4 text-accent-strong group-has-[:checked]:block"
                          />
                        </label>
                      ))}
                    </div>
                  )}
                />
                {typeError && (
                  <p
                    role="alert"
                    className="flex items-start gap-1.5 text-small font-medium text-danger-strong"
                  >
                    <CircleAlert className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {typeError}
                  </p>
                )}
              </fieldset>

              <FormField
                id="exam-session-name"
                label="Tên phiên thi"
                hint={
                  nameEditable
                    ? 'Đang ở chế độ sửa tay. Bấm "Tự động" để ghép lại theo lớp và loại kỳ thi.'
                    : selectionComplete
                      ? 'Tự suy từ loại kỳ thi, môn, mã lớp và học kỳ. Bấm "Sửa tay" nếu muốn đổi.'
                      : 'Sẽ tự tạo khi chọn đủ lớp thi và loại kỳ thi.'
                }
                error={nameError}
              >
                <div className="flex gap-2">
                  <Input
                    id="exam-session-name"
                    placeholder="vd: Cuối kỳ Lập trình Web WEB001 HK1 2026-2027"
                    invalid={Boolean(nameError)}
                    readOnly={!nameEditable}
                    className={!nameEditable ? 'bg-surface-2' : undefined}
                    {...form.register('name', { onChange: () => markTouched('name') })}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!selectionComplete && !nameEditable}
                    className="h-10 shrink-0 px-3"
                    onClick={handleToggleNameMode}
                  >
                    {nameEditable ? (
                      <>
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        Tự động
                      </>
                    ) : (
                      <>
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Sửa tay
                      </>
                    )}
                  </Button>
                </div>
                <p
                  aria-live="polite"
                  className={
                    nameLength > SESSION_NAME_MAX_LENGTH
                      ? 'text-caption font-medium tabular-nums text-danger-strong'
                      : 'text-caption tabular-nums text-muted-foreground'
                  }
                >
                  {nameLength}/{SESSION_NAME_MAX_LENGTH}
                </p>
              </FormField>
            </CardContent>
          </Card>

          {/* Card 2: Schedule & duration */}
          <Card>
            <CardHeader>
              <CardTitle>Lịch thi &amp; thời lượng</CardTitle>
              <CardDescription>
                Giờ làm bài bắt đầu ở tiết bắt đầu. Khung tiết đã chọn phải phủ hết thời lượng làm bài.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <FormField id="exam-session-date" label="Ngày thi" error={dateError}>
                <Input
                  id="exam-session-date"
                  type="date"
                  invalid={Boolean(dateError)}
                  {...form.register('examDate', { onChange: () => markTouched('examDate') })}
                />
              </FormField>

              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-small font-medium text-foreground">
                  Thời lượng làm bài
                </legend>
                <Controller
                  control={form.control}
                  name="durationMinutes"
                  render={({ field }) => (
                    <div className="flex flex-wrap gap-2">
                      {EXAM_DURATION_OPTIONS.map((minutes) => (
                        <label key={minutes} className="group cursor-pointer">
                          <input
                            type="radio"
                            id={`exam-session-duration-${minutes}`}
                            name={field.name}
                            value={minutes}
                            checked={field.value === minutes}
                            onChange={() => {
                              field.onChange(minutes);
                              markTouched('durationMinutes');
                            }}
                            onBlur={field.onBlur}
                            className="sr-only"
                          />
                          <span className="inline-flex min-h-10 items-center rounded-full border border-border bg-surface px-4 text-small font-medium text-foreground transition-colors motion-reduce:transition-none group-hover:bg-surface-2 group-has-[:checked]:border-accent-strong group-has-[:checked]:bg-accent-strong group-has-[:checked]:text-accent-foreground group-has-[:focus-visible]:ring-2 group-has-[:focus-visible]:ring-ring">
                            {minutes}p
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                />
                {durationError && (
                  <p
                    role="alert"
                    className="flex items-start gap-1.5 text-small font-medium text-danger-strong"
                  >
                    <CircleAlert className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {durationError}
                  </p>
                )}
              </fieldset>

              <div className="grid gap-5 sm:grid-cols-2">
                <FormField
                  id="exam-session-start-period"
                  label="Tiết bắt đầu"
                  error={startError}
                >
                  <Controller
                    control={form.control}
                    name="startPeriod"
                    render={({ field }) => (
                      <Select
                        value={field.value ? String(field.value) : ''}
                        onValueChange={(value) => {
                          field.onChange(Number(value));
                          markTouched('startPeriod');
                        }}
                      >
                        <SelectTrigger
                          id="exam-session-start-period"
                          aria-invalid={Boolean(startError) || undefined}
                        >
                          <SelectValue placeholder="Chọn tiết bắt đầu" />
                        </SelectTrigger>
                        <SelectContent>
                          {PERIOD_OPTIONS.map((period) => (
                            <SelectItem key={period} value={String(period)}>
                              {periodSelectLabel(period)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </FormField>

                <FormField id="exam-session-end-period" label="Tiết kết thúc">
                  <Controller
                    control={form.control}
                    name="endPeriod"
                    render={({ field }) => (
                      <Select
                        value={field.value ? String(field.value) : ''}
                        onValueChange={(value) => {
                          field.onChange(Number(value));
                          markTouched('endPeriod');
                        }}
                      >
                        <SelectTrigger
                          id="exam-session-end-period"
                          aria-invalid={Boolean(endError) || undefined}
                        >
                          <SelectValue placeholder="Chọn tiết kết thúc" />
                        </SelectTrigger>
                        <SelectContent>
                          {PERIOD_OPTIONS.map((period) => (
                            <SelectItem key={period} value={String(period)}>
                              {periodSelectLabel(period)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {endError && (
                    <div className="flex flex-col gap-2">
                      <p
                        role="alert"
                        className="flex items-start gap-1.5 text-small font-medium text-danger-strong"
                      >
                        <CircleAlert className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        {endError}
                      </p>
                      {showShortSlotFix && validation.minRequiredEnd !== null && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="self-start"
                          onClick={() => {
                            form.setValue('endPeriod', validation.minRequiredEnd!, {
                              shouldDirty: true,
                              shouldValidate: true,
                            });
                            markTouched('endPeriod');
                          }}
                        >
                          Tự chọn Tiết {validation.minRequiredEnd}
                        </Button>
                      )}
                    </div>
                  )}
                </FormField>
              </div>

              <ScheduleTimelinePreview scheduleInfo={validation.scheduleInfo} />

              {showBackdateWarning && validation.warnings.backdate && (
                <Alert variant="warning">
                  <TriangleAlert />
                  <AlertDescription>{validation.warnings.backdate}</AlertDescription>
                </Alert>
              )}

              {showCrossShiftWarning && validation.warnings.crossShift && (
                <Alert variant="warning">
                  <TriangleAlert />
                  <AlertDescription>{validation.warnings.crossShift}</AlertDescription>
                </Alert>
              )}
            </CardContent>
          </Card>

          {createExamSession.isError && (
            <Alert variant="destructive">
              <CircleAlert />
              <AlertDescription>{describeCreateError(createExamSession.error)}</AlertDescription>
            </Alert>
          )}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button asChild variant="outline">
              <Link href="/teacher/exam-sessions">Hủy</Link>
            </Button>
            <Button type="submit" size="lg" loading={createExamSession.isPending}>
              {createExamSession.isPending ? 'Đang tạo…' : 'Tạo phiên thi'}
            </Button>
          </div>
        </div>

        <div className="min-w-0 lg:col-span-4">
          <CreateValidationRail
            checks={validation.checks}
            passedCount={validation.passedCount}
            totalChecks={validation.totalChecks}
          />
        </div>
      </form>
    </div>
  );
}
