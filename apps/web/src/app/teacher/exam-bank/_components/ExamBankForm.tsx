"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AutoTextarea } from "@/components/ui/auto-textarea";
import {
  SearchableSelect,
  type SearchableSelectOption,
} from "@/components/ui/searchable-select";
import { useRubrics } from "@/hooks/useGrading";
import { renameRubric } from "@/lib/api/grading";
import { planRubricRenames } from "../rubric-rename";
import {
  buildCourseExamTitle,
  COURSE_EXAM_LANGUAGE_OPTIONS,
  COURSE_EXAM_TYPE_OPTIONS,
  type CourseExamLanguage,
  type CourseExamStatus,
  type CourseExamType,
} from "@/lib/api/exam-bank";
import { RubricDialog } from "@/app/teacher/rules/_components/RubricDialog";

export interface ExamBankFormQuestion {
  /** Tiêu đề câu đã lưu. Form giữ lại khi lưu, không có ô riêng. */
  title?: string | null;
  statement: string;
  points: string;
  /** Rubric QS gắn câu (id bản active). */
  rubricId: string | null;
  rubricName?: string | null;
  /** Tên rubric trên server lúc gắn hoặc lúc mở đề. */
  rubricNameBaseline?: string | null;
}

export interface ExamBankFormValues {
  examType: CourseExamType;
  language: CourseExamLanguage;
  status: CourseExamStatus;
  totalPoints: string;
  /** Tiêu đề đề. Rỗng thì form điền từ loại đề và tên môn. */
  title: string;
  /** Mô tả dùng chung cho toàn đề (tuỳ chọn). */
  description: string;
  questions: ExamBankFormQuestion[];
}

export function emptyQuestion(): ExamBankFormQuestion {
  return { statement: "", points: "1", rubricId: null, rubricName: null, rubricNameBaseline: null };
}

function sumQuestionPoints(questions: ExamBankFormQuestion[]): number {
  return questions.reduce((s, q) => {
    const n = Number(q.points);
    return s + (Number.isFinite(n) ? n : 0);
  }, 0);
}

function roundPoints(n: number): number {
  return Math.round(n * 100) / 100;
}

function nearlyEqual(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-9;
}

interface Props {
  initial: ExamBankFormValues;
  courseName: string;
  courseLabel: string;
  submitLabel: string;
  allowDelete?: boolean;
  busy?: boolean;
  error?: string | null;
  /** Khi có: hiện select chọn môn (trang tạo đề). */
  courseOptions?: SearchableSelectOption[];
  courseId?: string;
  onCourseChange?: (courseId: string) => void;
  onSubmit: (values: ExamBankFormValues) => void;
  onDelete?: () => void;
}

export function ExamBankForm({
  initial,
  courseName,
  courseLabel,
  submitLabel,
  allowDelete,
  busy,
  error,
  courseOptions,
  courseId,
  onCourseChange,
  onSubmit,
  onDelete,
}: Props) {
  const [examType, setExamType] = useState<CourseExamType>(initial.examType);
  const [language, setLanguage] = useState<CourseExamLanguage>(
    initial.language,
  );
  const [status, setStatus] = useState<CourseExamStatus>(initial.status);
  const [totalPoints, setTotalPoints] = useState(initial.totalPoints);
  const [description, setDescription] = useState(initial.description);
  const [questions, setQuestions] = useState<ExamBankFormQuestion[]>(
    initial.questions,
  );
  const [title, setTitle] = useState(
    () => initial.title.trim() || buildCourseExamTitle(initial.examType, courseName),
  );
  const titleTouched = useRef(
    Boolean(initial.title.trim()) &&
      initial.title.trim() !== buildCourseExamTitle(initial.examType, courseName),
  );
  const [localError, setLocalError] = useState<string | null>(null);
  const [savingNames, setSavingNames] = useState(false);
  const queryClient = useQueryClient();
  /** Điểm câu lúc focus - dùng để hoàn tác khi Cancel confirm vượt tổng. */
  const pointsFocusRef = useRef<Record<number, string>>({});
  const [createQsForIndex, setCreateQsForIndex] = useState<number | null>(null);
  const rubricsQuery = useRubrics();
  const qsRubrics = useMemo(
    () =>
      (rubricsQuery.data ?? []).filter(
        (r) => (r.kind ?? "qa") === "qs" && r.isActive && !r.isArchived,
      ),
    [rubricsQuery.data],
  );

  const titlePreview = useMemo(
    () => buildCourseExamTitle(examType, courseName),
    [examType, courseName],
  );

  useEffect(() => {
    if (titleTouched.current) return;
    setTitle(titlePreview);
  }, [titlePreview]);

  const allocated = useMemo(
    () => roundPoints(sumQuestionPoints(questions)),
    [questions],
  );
  const totalNum = Number(totalPoints);
  const totalValid = Number.isFinite(totalNum) && totalNum >= 0;
  const mismatch = totalValid && !nearlyEqual(allocated, totalNum);
  const hasNonPositive = questions.some((q) => {
    const n = Number(q.points);
    return !Number.isFinite(n) || n <= 0;
  });

  /**
   * Áp điểm câu mới. Nếu tổng câu > tổng đề:
   * - OK → cập nhật tổng đề = tổng câu và giữ điểm mới
   * - Cancel → **không** áp thay đổi (giữ nguyên câu cũ), tránh điểm về 0 / vượt trần
   */
  function commitQuestions(next: ExamBankFormQuestion[]): boolean {
    const sum = roundPoints(sumQuestionPoints(next));
    const currentTotal = Number(totalPoints);
    const hasTotal =
      Number.isFinite(currentTotal) &&
      currentTotal >= 0 &&
      totalPoints.trim() !== "";

    if (hasTotal && sum > currentTotal + 1e-9) {
      const ok = window.confirm(
        `Tổng điểm các câu (${sum}) vượt tổng điểm đề (${currentTotal}).\n\n` +
          `OK: cập nhật tổng điểm đề thành ${sum} và giữ điểm câu vừa nhập.\n` +
          `Cancel: hủy thay đổi điểm câu (giữ nguyên như trước).`,
      );
      if (!ok) return false;
      setTotalPoints(String(sum));
    } else if (!hasTotal) {
      setTotalPoints(String(sum));
    }

    setQuestions(next);
    return true;
  }

  function updateQuestionMeta(
    index: number,
    patch: Partial<ExamBankFormQuestion>,
  ) {
    setQuestions((prev) =>
      prev.map((q, i) => (i === index ? { ...q, ...patch } : q)),
    );
  }

  /** Điểm câu: kiểm tra vượt trần khi blur; Cancel → trả về điểm lúc focus. */
  function commitQuestionPoints(index: number, raw: string) {
    const previous =
      pointsFocusRef.current[index] ?? questions[index]?.points ?? "1";
    const next = questions.map((q, i) =>
      i === index ? { ...q, points: raw } : q,
    );
    if (!commitQuestions(next)) {
      setQuestions((prev) =>
        prev.map((q, i) => (i === index ? { ...q, points: previous } : q)),
      );
    }
  }

  function setRubricName(index: number, name: string) {
    const id = questions[index]?.rubricId;
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i === index || (id && q.rubricId === id)) return { ...q, rubricName: name };
        return q;
      }),
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setLocalError("Nhập tiêu đề đề.");
      return;
    }
    if (trimmedTitle.length > 200) {
      setLocalError("Tiêu đề đề tối đa 200 ký tự.");
      return;
    }
    const plan = planRubricRenames(questions);
    if (typeof plan === "string") {
      setLocalError(plan);
      return;
    }
    setSavingNames(true);
    try {
      for (const item of plan) {
        await renameRubric(item.id, item.name);
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "Không đổi được tên rubric.");
      return;
    } finally {
      setSavingNames(false);
    }
    if (plan.length > 0) {
      setQuestions((prev) =>
        prev.map((q) =>
          q.rubricId && plan.some((item) => item.id === q.rubricId)
            ? { ...q, rubricNameBaseline: q.rubricName?.trim() ?? q.rubricNameBaseline }
            : q,
        ),
      );
      void queryClient.invalidateQueries({ queryKey: ["rubrics"] });
      void queryClient.invalidateQueries({ queryKey: ["rubric-errors"] });
    }
    setLocalError(null);
    onSubmit({
      examType,
      language,
      status,
      totalPoints,
      description,
      title: trimmedTitle,
      questions,
    });
  }

  const needsCourse = Boolean(courseOptions && onCourseChange);
  const missingCourse = needsCourse && !courseId;
  const blockSave = mismatch || hasNonPositive || missingCourse;

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      {localError || error ? (
        <Alert variant="destructive">
          <AlertDescription>{localError || error}</AlertDescription>
        </Alert>
      ) : null}

      {hasNonPositive ? (
        <Alert variant="destructive">
          <AlertDescription>Mỗi câu phải có điểm lớn hơn 0.</AlertDescription>
        </Alert>
      ) : null}

      {mismatch && !hasNonPositive ? (
        <Alert variant="destructive">
          <AlertDescription>
            Tổng điểm đề ({totalValid ? totalNum : "-"}) phải bằng điểm đã phân
            bổ ({allocated}).
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Thông tin đề</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {courseOptions && onCourseChange ? (
            <div className="grid gap-2">
              <Label>Môn học</Label>
              <SearchableSelect
                value={courseId ?? ""}
                onValueChange={onCourseChange}
                options={courseOptions}
                placeholder="Chọn môn học"
                searchPlaceholder="Gõ mã hoặc tên môn…"
                emptyText="Không có môn phù hợp."
                ariaLabel="Chọn môn học"
                disabled={busy}
              />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Môn: {courseLabel}</p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label>Loại đề</Label>
              <Select
                value={examType}
                onValueChange={(v) => setExamType(v as CourseExamType)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {COURSE_EXAM_TYPE_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label>Ngôn ngữ / project</Label>
              <Select
                value={language}
                onValueChange={(v) => setLanguage(v as CourseExamLanguage)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {COURSE_EXAM_LANGUAGE_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="exam-title">Tiêu đề</Label>
            <Input
              id="exam-title"
              required
              maxLength={200}
              value={title}
              onChange={(e) => {
                titleTouched.current = true;
                setTitle(e.target.value);
              }}
            />
            <p className="text-xs text-muted-foreground">
              Đổi loại đề hoặc môn thì ô này đổi theo, cho đến khi bạn sửa tiêu đề.
            </p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="exam-description">Mô tả</Label>
            <AutoTextarea
              id="exam-description"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Hướng dẫn / quy định dùng chung cho toàn bộ câu hỏi (tuỳ chọn)"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col gap-2">
              <Label htmlFor="exam-total">Tổng điểm đề</Label>
              <Input
                id="exam-total"
                type="number"
                min={0}
                max={1000}
                step={0.25}
                required
                value={totalPoints}
                onChange={(e) => setTotalPoints(e.target.value)}
                aria-describedby="exam-points-hint"
              />
            </div>
            <div className="flex min-w-0 flex-col gap-2">
              <Label htmlFor="exam-allocated">Đã phân bổ</Label>
              <Input
                id="exam-allocated"
                value={String(allocated)}
                readOnly
                className={
                  mismatch || hasNonPositive
                    ? "bg-muted text-destructive"
                    : "bg-muted"
                }
                aria-describedby="exam-points-hint"
              />
            </div>
            <div className="flex min-w-0 flex-col gap-2">
              <Label>Trạng thái</Label>
              <Select
                value={status}
                onValueChange={(v) => setStatus(v as CourseExamStatus)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="draft">Nháp</SelectItem>
                  <SelectItem value="ready">Sẵn sàng</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <p id="exam-points-hint" className="text-xs text-muted-foreground">
            Tổng điểm đề phải bằng điểm đã phân bổ khi lưu.
          </p>
        </CardContent>
      </Card>

      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Câu hỏi</h2>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => commitQuestions([...questions, emptyQuestion()])}
          >
            <Plus className="mr-1 h-4 w-4" />
            Thêm câu
          </Button>
        </div>

        {questions.map((q, index) => (
          <Card key={index}>
            <CardHeader className="space-y-0 pb-2">
              <div className="flex flex-wrap items-center gap-3">
                <CardTitle className="shrink-0 text-sm font-medium">
                  Câu {index + 1}
                </CardTitle>
                <div className="flex items-center gap-2">
                  <Label htmlFor={`exam-q-points-${index}`} className="shrink-0">
                    Điểm
                  </Label>
                  <Input
                    id={`exam-q-points-${index}`}
                    type="number"
                    min={0.25}
                    max={100}
                    step={0.25}
                    required
                    className="w-24"
                    value={q.points}
                    onFocus={() => {
                      pointsFocusRef.current[index] = q.points;
                    }}
                    onChange={(e) =>
                      updateQuestionMeta(index, { points: e.target.value })
                    }
                    onBlur={(e) => commitQuestionPoints(index, e.target.value)}
                  />
                </div>
                {questions.length > 1 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="ml-auto"
                    aria-label={`Xóa câu ${index + 1}`}
                    onClick={() =>
                      commitQuestions(questions.filter((_, i) => i !== index))
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                ) : null}
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <div className="grid gap-2">
                <Label>Nội dung</Label>
                <AutoTextarea
                  required
                  rows={6}
                  value={q.statement}
                  onChange={(e) =>
                    updateQuestionMeta(index, { statement: e.target.value })
                  }
                />
              </div>
              <div className="grid gap-2">
                <Label>Rubric QS</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    value={q.rubricId ?? "__none__"}
                    onValueChange={(v) => {
                      if (v === "__none__") {
                        updateQuestionMeta(index, {
                          rubricId: null,
                          rubricName: null,
                          rubricNameBaseline: null,
                        });
                        return;
                      }
                      const r = qsRubrics.find((x) => x.id === v);
                      const shared = questions.find((item) => item.rubricId === v);
                      updateQuestionMeta(index, {
                        rubricId: v,
                        rubricName: shared?.rubricName ?? r?.name ?? null,
                        rubricNameBaseline: shared?.rubricNameBaseline ?? r?.name ?? null,
                      });
                    }}
                  >
                    <SelectTrigger className="min-w-[14rem] max-w-md">
                      <SelectValue placeholder="Chưa gắn" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Chưa gắn</SelectItem>
                      {qsRubrics.map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.name} (v{r.version})
                        </SelectItem>
                      ))}
                      {q.rubricId &&
                      !qsRubrics.some((r) => r.id === q.rubricId) ? (
                        <SelectItem value={q.rubricId}>
                          {q.rubricName ?? q.rubricId} (đã gắn)
                        </SelectItem>
                      ) : null}
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setCreateQsForIndex(index)}
                  >
                    Tạo QS mới
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Chỉ rubric loại QS (theo câu). Tạo mới sẽ gắn ngay vào câu này.
                </p>
                {q.rubricId ? (
                  <div className="grid gap-2">
                    <Label htmlFor={`exam-q-rubric-name-${index}`}>Tên rubric</Label>
                    <Input
                      id={`exam-q-rubric-name-${index}`}
                      required
                      maxLength={200}
                      value={q.rubricName ?? ""}
                      onChange={(e) => setRubricName(index, e.target.value)}
                    />
                    <p className="text-xs text-muted-foreground">
                      Đổi tên áp dụng cho mọi phiên bản của rubric này, kể cả câu khác đang gắn cùng rubric.
                    </p>
                  </div>
                ) : null}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <RubricDialog
        open={createQsForIndex !== null}
        onOpenChange={(open) => {
          if (!open) setCreateQsForIndex(null);
        }}
        existingNames={(rubricsQuery.data ?? []).map((r) => r.name)}
        errorCounts={{}}
        overviews={[]}
        rubrics={rubricsQuery.data ?? []}
        defaultKind="qs"
        onSaved={(saved) => {
          if (createQsForIndex === null) return;
          updateQuestionMeta(createQsForIndex, {
            rubricId: saved.id,
            rubricName: saved.name,
            rubricNameBaseline: saved.name,
          });
          setCreateQsForIndex(null);
        }}
      />

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={busy || blockSave || savingNames}>
          {submitLabel}
        </Button>
        {allowDelete && onDelete ? (
          <Button
            type="button"
            variant="destructive"
            disabled={busy}
            onClick={onDelete}
          >
            Xóa đề
          </Button>
        ) : null}
      </div>
    </form>
  );
}

export function parseQuestions(
  questions: ExamBankFormQuestion[],
): { statement: string; points: number; rubricId?: string | null; title?: string }[] | string {
  const out: { statement: string; points: number; rubricId?: string | null; title?: string }[] =
    [];
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const statement = q.statement.trim();
    if (!statement) return `Câu ${i + 1}: thiếu nội dung.`;
    const points = Number(q.points);
    if (!Number.isFinite(points) || points <= 0) {
      return `Câu ${i + 1}: điểm phải lớn hơn 0.`;
    }
    out.push({
      statement,
      points,
      rubricId: q.rubricId ?? null,
      ...(q.title?.trim() ? { title: q.title.trim() } : {}),
    });
  }
  if (out.length === 0) return "Cần ít nhất một câu.";
  return out;
}

export function parseTotalPoints(raw: string): number | string {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return "Tổng điểm đề phải lớn hơn 0.";
  return n;
}
