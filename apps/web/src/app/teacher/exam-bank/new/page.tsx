"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useExamBankCourses, useExamBankMutations } from "@/hooks/useExamBank";
import { ExamBankHttpError } from "@/lib/api/exam-bank";
import {
  ExamBankForm,
  parseQuestions,
  parseTotalPoints,
  type ExamBankFormValues,
} from "../_components/ExamBankForm";
import { ExamBankUploadDocxButton } from "../_components/ExamBankDocxActions";

export default function NewExamBankPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <NewExamBankInner />
    </Suspense>
  );
}

function NewExamBankInner() {
  const router = useRouter();
  const search = useSearchParams();
  const courses = useExamBankCourses();
  const mutations = useExamBankMutations();
  const [selectedCourseId, setSelectedCourseId] = useState(
    () => search.get("courseId") ?? "",
  );
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [formKey, setFormKey] = useState(0);
  const [initial, setInitial] = useState<ExamBankFormValues>({
    examType: "GK",
    language: "cpp",
    status: "draft",
    totalPoints: "10",
    description: "",
    title: "",
    questions: [{ statement: "", points: "10", rubricId: null }],
  });

  const courseList = courses.data ?? [];

  const courseOptions = useMemo(
    () =>
      courseList
        .map((c) => ({
          value: c.id,
          label: `${c.code} - ${c.name}`,
          keywords: `${c.code} ${c.name}`,
        }))
        .sort((a, b) => a.label.localeCompare(b.label, "vi")),
    [courseList],
  );

  const course = useMemo(
    () => courseList.find((c) => c.id === selectedCourseId) ?? null,
    [courseList, selectedCourseId],
  );

  if (courses.isLoading) return <Skeleton className="h-64 w-full" />;

  if (courses.isError) {
    return (
      <Alert variant="destructive">
        <AlertDescription>Không tải được danh sách môn.</AlertDescription>
      </Alert>
    );
  }

  if (courseList.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader
          title="Tạo đề"
          description="Bạn cần được phân công dạy ít nhất một môn để tạo đề."
        />
        <Button asChild variant="outline">
          <Link href="/teacher/exam-bank">Quay lại ngân hàng đề</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Tạo đề"
        description="Chọn môn học rồi soạn đề. Có thể tải Word theo mẫu FORMAT-DE-THI rồi kiểm tra trước khi lưu."
        actions={
          <div className="flex flex-wrap gap-2">
            <ExamBankUploadDocxButton
              courseId={selectedCourseId}
              disabled={!course || mutations.create.isPending}
              onError={(msg) => {
                setWarnings([]);
                setError(msg);
              }}
              onParsed={(draft) => {
                setError(null);
                setWarnings(draft.warnings ?? []);
                setInitial({
                  examType: draft.examType,
                  language: draft.language,
                  status: "draft",
                  totalPoints: String(draft.totalPoints),
                  description: draft.description ?? "",
                  title: "",
                  questions: draft.questions.map((q) => ({
                    title: q.title,
                    statement: q.statement,
                    points: String(q.points),
                    rubricId: null,
                  })),
                });
                setFormKey((k) => k + 1);
              }}
            />
            <Button asChild variant="outline" size="sm">
              <Link href="/teacher/exam-bank">Quay lại</Link>
            </Button>
          </div>
        }
      />

      {selectedCourseId && !course ? (
        <Alert variant="destructive">
          <AlertDescription>
            Không tìm thấy môn hoặc bạn không được phân công dạy môn này.
          </AlertDescription>
        </Alert>
      ) : null}

      {warnings.length > 0 ? (
        <Alert>
          <AlertDescription>
            <ul className="list-disc pl-4">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}

      <ExamBankForm
        key={formKey}
        courseName={course?.name ?? ""}
        courseLabel={
          course ? `${course.code} - ${course.name}` : "Chưa chọn môn"
        }
        courseId={selectedCourseId}
        courseOptions={courseOptions}
        onCourseChange={(id) => {
          setSelectedCourseId(id);
          setError(null);
        }}
        submitLabel="Lưu đề"
        busy={mutations.create.isPending}
        error={error}
        initial={initial}
        onSubmit={(values) => {
          if (!course) {
            setError("Vui lòng chọn môn học.");
            return;
          }
          const parsed = parseQuestions(values.questions);
          if (typeof parsed === "string") {
            setError(parsed);
            return;
          }
          const total = parseTotalPoints(values.totalPoints);
          if (typeof total === "string") {
            setError(total);
            return;
          }
          const allocated =
            Math.round(parsed.reduce((s, q) => s + q.points, 0) * 100) / 100;
          if (Math.abs(allocated - total) > 1e-9) {
            setError(
              `Tổng điểm đề (${total}) phải bằng điểm đã phân bổ (${allocated}).`,
            );
            return;
          }
          setError(null);
          mutations.create.mutate(
            {
              courseId: course.id,
              examType: values.examType,
              language: values.language,
              totalPoints: total,
              description: values.description.trim() || undefined,
              title: values.title.trim(),
              questions: parsed,
            },
            {
              onSuccess: (exam) => router.push(`/teacher/exam-bank/${exam.id}`),
              onError: (err) => {
                setError(
                  err instanceof ExamBankHttpError
                    ? err.message
                    : "Không lưu được đề.",
                );
              },
            },
          );
        }}
      />
    </div>
  );
}
