'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Calculator, Pencil } from 'lucide-react';
import { PageHeader } from '@/components/layout/page-header';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { QsStructurePanels } from '@/app/teacher/rules/_components/QsStructurePanels';
import { RubricDialog } from '@/app/teacher/rules/_components/RubricDialog';
import { useCurrentAccount } from '@/hooks/useCurrentAccount';
import { useExamsLinkingRubric } from '@/hooks/useExamBank';
import { useRubric } from '@/hooks/useGrading';
import { useSemesters } from '@/hooks/useMasterData';
import { useTeachingClasses } from '@/hooks/useTeaching';
import { formatVnPoints } from '@/lib/format';
import { formatCreatedTermLabel } from '../filter-qs-rubrics';

export default function QsRubricDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const detail = useRubric(id);
  const teaching = useTeachingClasses();
  const account = useCurrentAccount();
  const allSemestersQuery = useSemesters({ page: 1, pageSize: 100 });
  const [editOpen, setEditOpen] = useState(false);

  const rubric = detail.data;
  const exams = useExamsLinkingRubric(rubric?.courseId ?? null, rubric?.id ?? null);

  const courseLabel = useMemo(() => {
    if (!rubric?.courseId) return '-';
    const hit = (teaching.data ?? []).find((k) => k.courseId === rubric.courseId);
    return hit?.courseName ?? '-';
  }, [rubric?.courseId, teaching.data]);

  const createdTermLabel = useMemo(() => {
    if (!rubric) return '-';
    return formatCreatedTermLabel(
      rubric.createdAt,
      rubric.updatedAt,
      allSemestersQuery.data?.items ?? [],
    );
  }, [rubric, allSemestersQuery.data?.items]);

  if (detail.isLoading) {
    return (
      <div className="flex flex-col gap-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (detail.isError || !rubric) {
    return (
      <div className="flex flex-col gap-4">
        <Button asChild variant="ghost" size="sm" className="w-fit">
          <Link href="/teacher/rubrics">
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Quay lại danh sách
          </Link>
        </Button>
        <PageHeader title="Chi tiết rubric" />
        <Alert variant="destructive">
          <AlertDescription>
            {detail.error instanceof Error
              ? detail.error.message
              : 'Không tải được rubric.'}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if ((rubric.kind ?? 'qa') !== 'qs') {
    return (
      <div className="flex flex-col gap-4">
        <Button asChild variant="ghost" size="sm" className="w-fit">
          <Link href="/teacher/rubrics">
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Quay lại danh sách
          </Link>
        </Button>
        <PageHeader title={rubric.name} />
        <Alert>
          <AlertDescription>
            Rubric này không phải rubric theo câu hỏi. Xem cấu trúc chung ở Bảng lỗi.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const approaches = rubric.approaches ?? [];
  const approachCount = approaches.length;
  const stepCount = approaches.reduce((n, a) => n + a.steps.length, 0);
  const maxCap = approaches.reduce((m, a) => Math.max(m, a.maxPoints), 0);
  const readOnly = rubric.owned === false;
  const createdBy =
    rubric.teacherName?.trim() ||
    (readOnly ? 'Giảng viên khác' : account?.name?.trim() || account?.email || '-');

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <Button asChild variant="ghost" size="sm" className="-ml-2 w-fit">
          <Link href="/teacher/rubrics">
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Quay lại danh sách
          </Link>
        </Button>
        <PageHeader
          title={rubric.name}
          description={
            readOnly
              ? 'Rubric của giảng viên khác. Bạn xem cấu trúc, không sửa cách giải hay bước.'
              : 'Chi tiết rubric theo câu hỏi - thông tin chung, công thức quy đổi và cấu trúc cách giải.'
          }
          actions={
            readOnly ? null : (
            <Button type="button" variant="primary" onClick={() => setEditOpen(true)}>
              <Pencil className="h-4 w-4" aria-hidden="true" />
              Sửa cách giải & bước
            </Button>
            )
          }
        />
      </div>

      <section aria-label="Thông tin rubric">
        <h2 className="mb-3 text-small font-semibold text-foreground">Thông tin</h2>
        <dl className="grid gap-3 rounded-lg border border-border bg-surface/50 p-4 text-small sm:grid-cols-2">
          <InfoItem label="Tên" value={rubric.name} />
          <InfoItem label="Môn học" value={courseLabel} />
          <InfoItem label="Số cách giải" value={String(approachCount)} />
          <InfoItem label="Tổng số bước" value={String(stepCount)} />
          <InfoItem
            label="Điểm tối đa"
            value={`${formatVnPoints(rubric.totalPoints)} điểm`}
          />
          <InfoItem label="Người tạo" value={createdBy} />
          <InfoItem label="Thời điểm tạo" value={createdTermLabel} />
          <div className="sm:col-span-2">
            <dt className="text-caption text-muted-foreground">Đề thi</dt>
            <dd className="mt-1 text-foreground">
              {exams.isLoading ? (
                <Skeleton className="h-5 w-48" />
              ) : exams.isError ? (
                <span className="text-destructive">Không tải được đề thi.</span>
              ) : (exams.data ?? []).length === 0 ? (
                <span className="text-muted-foreground">Chưa gắn đề thi nào</span>
              ) : (
                <ul className="flex flex-col gap-1">
                  {(exams.data ?? []).map((exam) => (
                    <li key={exam.id}>
                      <Link
                        href={`/teacher/exam-bank/${exam.id}`}
                        className="font-medium text-primary underline-offset-2 hover:underline"
                      >
                        {exam.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </dd>
          </div>
        </dl>
      </section>

      <Card className="border-primary/20 bg-primary-subtle/40">
        <CardContent className="flex items-start gap-3 p-4">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary-subtle text-primary">
            <Calculator className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-1 text-small">
            <h2 className="font-semibold text-foreground">Công thức quy đổi điểm</h2>
            <p className="text-muted-foreground">
              AI chọn cách giải phù hợp nhất với bài làm (không cộng dồn các cách giải), sau đó quy đổi theo công thức:{' '}
              <code className="rounded bg-surface px-1.5 py-0.5 text-caption font-semibold text-foreground">
                điểm đạt / M × điểm câu
              </code>{' '}
              với <b className="text-foreground">M = {formatVnPoints(maxCap > 0 ? maxCap : rubric.totalPoints)}</b> (tổng điểm của cách giải cao nhất).
            </p>
          </div>
        </CardContent>
      </Card>

      <section aria-label="Cấu trúc cách giải" className="flex flex-col gap-3">
        <h2 className="text-small font-semibold text-foreground">
          Cấu trúc cách giải ({approachCount} cách giải)
        </h2>
        <Alert>
          <AlertDescription>
            Rubric theo câu hỏi chấm theo từng <b>cách giải → bước</b> (AI chọn cách giải phù hợp
            nhất với bài làm).
          </AlertDescription>
        </Alert>
        <QsStructurePanels approaches={approaches} />
      </section>

      {editOpen && !readOnly ? (
        <RubricDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          rubric={rubric}
          existingNames={[rubric.name]}
          errorCounts={{}}
          overviews={[]}
          onSaved={() => {
            setEditOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

function InfoItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-foreground">{value}</dd>
    </div>
  );
}
