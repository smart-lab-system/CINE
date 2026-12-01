'use client';

import { use, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, FolderOpen } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  useGradingReadiness,
  useGradingResults,
  useRubrics,
  useSubmissionText,
  useSubmitReview,
} from '@/hooks/useGrading';
import { useSessionOverview } from '@/hooks/useSubmissionOverview';
import type { ReviewCriterion } from '@/lib/api/grading';
import { isQsRubric } from '@/lib/qs-rubric-display';
import { canOfferPlaygroundFromResult } from '@/lib/playground-offer';
import { isReadingCode } from '@/lib/session-triage';
import { PlaygroundFromSubmissionButton } from '../_components/PlaygroundFromSubmissionButton';
import { RegradeButton } from '../_components/RegradeButton';
import { GradingInProgressAlert } from '../_components/GradingInProgressAlert';
import { AnswerPane } from './_components/AnswerPane';
import { CriterionCard } from './_components/CriterionCard';
import { ManualCriterionCard } from './_components/ManualCriterionCard';
import { AdvocatePanel } from './_components/AdvocatePanel';
import { InvestigatorDossier } from './_components/investigator/InvestigatorDossier';
import { useMarkResultOpened } from '@/hooks/useReviewGroups';
import { getSubmissionDownload } from '@/lib/api/audit';
import {
  SubmissionPreviewModal,
  type SubmissionPreviewItem,
} from '@/components/submissions/SubmissionPreviewModal';
import { AuditReview } from './_components/AuditReview';

/** AI còn đang làm việc - chưa duyệt được. */
const IN_PROGRESS = ['ai_grading', 'ai_graded'];
/** Điểm đã CÔNG BỐ - sửa từ đây trở đi để lại dấu vết trong nhật ký. */
const PUBLISHED = ['finalized', 'exported'];

/**
 * Bàn chấm một bài.
 *
 * Route RIÊNG chứ không phải panel: split-view cần hai cột 50-50, và một
 * đường dẫn trỏ thẳng vào một bài là thứ cần thật khi sinh viên phúc khảo.
 */
export default function GradingDetailPage({
  params,
}: {
  params: Promise<{ resultId: string }>;
}) {
  const { resultId } = use(params);
  const searchParams = useSearchParams();
  const sessionId = searchParams.get('sessionId') ?? '';
  // Mốc "đã mở bài" (spec §5.5): ghi một lần khi trang mở, không chặn gì nếu lỗi.
  useMarkResultOpened(resultId);

  const results = useGradingResults(sessionId || undefined);
  const readiness = useGradingReadiness(sessionId || undefined);
  const result = results.data?.find((item) => item.id === resultId);
  // Bài đi đường điều tra là code_project - chưa có bộ đọc nội dung cho nó, nên hỏi chỉ khiến backend đọc kho
  // file rồi ghi cảnh báo mỗi lần mở trang (review I4).
  const text = useSubmissionText(result?.pipeline === 'investigator' ? undefined : resultId);
  const overview = useSessionOverview();
  const session = (overview.data ?? []).find((item) => item.id === sessionId);
  const rubrics = useRubrics();
  // Theo id của rubric ghim cho phiên: `version` chỉ duy nhất trong một bộ (giảng viên, tên), mà rubric nào
  // cũng bắt đầu ở v1 - tra theo nó có thể đưa nhầm tiêu chí của rubric khác vào form duyệt (review I6).
  const rubric = session?.rubricId ? rubrics.data?.find((item) => item.id === session.rubricId) : undefined;

  const submit = useSubmitReview(sessionId || undefined);

  const [draft, setDraft] = useState<ReviewCriterion[] | null>(null);
  const [activeCriterionId, setActive] = useState<string | null>(null);
  const [privateNote, setPrivateNote] = useState('');
  const [studentFeedback, setStudentFeedback] = useState('');
  // Đã ghi nhận xét kiểm mẫu trong lần xem này: giữ bản tiết lộ trên màn hình dù danh sách làm mới đổi trạng thái bài
  // sang teacher_reviewed - tới khi giảng viên bấm "Mở hồ sơ" (D19).
  const [audited, setAudited] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const openSubmissionBtnRef = useRef<HTMLButtonElement | null>(null);

  const previewItems = useMemo<SubmissionPreviewItem[]>(
    () =>
      result
        ? [
            {
              id: result.id,
              resultId: result.id,
              studentMssv: result.studentMssv,
              studentName: result.studentName,
              currentScore: result.finalScore ?? result.aiTotalScore,
              resolveDownload: () => getSubmissionDownload(result.id),
            },
          ]
        : [],
    [result],
  );

  // Chấm tay theo rubric: AI hỏng (`ungradableReason`) HOẶC môn không AI
  // (flagged, chưa có điểm/tiêu chí AI). `criterionResults` rỗng - dựng từ
  // rubric, mỗi tiêu chí bắt đầu 0đ.
  const needsManualRubric =
    result != null &&
    (result.ungradableReason != null ||
      (result.status === 'flagged_for_review' &&
        result.aiTotalScore === null &&
        (result.criterionResults?.length ?? 0) === 0));
  const manualCourse = session?.usesAiGrading === false;

  // Điểm khởi đầu: bản giảng viên đã sửa nếu có; nếu cần form tay thì dựng
  // từ RUBRIC; còn lại dựng từ bản AI đề xuất.
  const initial = useMemo<ReviewCriterion[]>(() => {
    if (result?.editedCriteria) {
      return result.editedCriteria;
    }
    if (needsManualRubric) {
      return (rubric?.criteria ?? []).map((criterion) => ({
        criterionId: criterion.id,
        verdict: 'not_met' as const,
        points: 0,
      }));
    }
    return (result?.criterionResults ?? []).map((criterion) => ({
      criterionId: criterion.criterionId,
      verdict: criterion.verdict,
      points: criterion.points,
    }));
  }, [result, rubric, needsManualRubric]);
  const rows = draft ?? initial;

  // Tổng LUÔN tính từ các ô, không cho nhập tay - khớp với việc server cũng
  // tính bằng tổng và bỏ qua mọi tổng client gửi lên.
  const total = Math.round(rows.reduce((sum, row) => sum + row.points, 0) * 100) / 100;

  const criterionIndexOf = (criterionId: string) =>
    rubric?.criteria.findIndex((criterion) => criterion.id === criterionId) ?? 0;

  function update(criterionId: string, patch: Partial<ReviewCriterion>) {
    setDraft(rows.map((row) => (row.criterionId === criterionId ? { ...row, ...patch } : row)));
  }

  /**
   * Gán một đoạn bôi đen làm minh chứng.
   *
   * Ghi vào bản nháp của tiêu chí ĐANG CHỌN. Payload lưu vẫn là toàn bộ tiêu
   * chí - server đòi phủ đủ, nên không có ca "gán minh chứng mà quên cập
   * nhật đánh giá".
   */
  function pinEvidence(selected: string) {
    if (!activeCriterionId) return;
    update(activeCriterionId, { pinnedEvidence: selected });
  }

  // Bài kiểm mẫu chưa kiểm: che mù (parent spec §8.1) - KHÔNG dựng hồ sơ, vì hồ sơ chính là thứ đang bị che.
  // Đặt SAU mọi hook và TRƯỚC nhánh điều tra, theo trạng thái chứ không theo pipeline.
  if (result && (result.status === 'audit_pending' || audited)) {
    return (
      <AuditReview
        resultId={resultId}
        sessionId={sessionId}
        studentMssv={result.studentMssv}
        studentName={result.studentName}
        onRecorded={() => setAudited(true)}
        onOpenDossier={() => setAudited(false)}
      />
    );
  }

  // Bài chấm theo đường điều tra (§3.11 spec UI): hồ sơ riêng, không đi qua bàn chấm theo tiêu chí.
  // Đặt SAU mọi hook (không vi phạm luật hook) và TRƯỚC chỗ chờ `text.isLoading` - hồ sơ điều tra
  // không cần văn bản bài làm để hiện, nên không bắt nó đợi.
  if (result?.pipeline === 'investigator') {
    return <InvestigatorDossier resultId={resultId} sessionId={sessionId} />;
  }

  if (results.isLoading || text.isLoading) {
    return <Skeleton className="h-64 w-full" />;
  }

  // Phải kiểm TRƯỚC `!result`: React Query giữ nguyên `data` thành công gần
  // nhất khi một refetch lỗi, nên nếu chỉ kiểm `!result` thì một lỗi mạng
  // thoáng qua đọc y hệt "bài này không tồn tại" - sai thông báo cho giảng
  // viên đi tìm nhầm hướng.
  if (results.isError) {
    return (
      <Alert variant="destructive">
        <AlertDescription>
          Không tải được kết quả chấm - {results.error.message}. Thử tải lại trang.
        </AlertDescription>
      </Alert>
    );
  }

  if (!result) {
    return (
      <Alert variant="destructive">
        <AlertDescription>
          Không tìm thấy bài này. Quay lại{' '}
          <Link href="/teacher/grading" className="font-semibold underline underline-offset-2">
            phiên chấm
          </Link>{' '}
          và chọn lại.
        </AlertDescription>
      </Alert>
    );
  }

  const readOnly = IN_PROGRESS.includes(result.status);
  const published = PUBLISHED.includes(result.status);
  const readsCode = isReadingCode(result);
  // Bài code chấm bằng đọc mã, đã chốt: không có bằng chứng chạy nào để sửa theo (T-UI-19) - không nút sửa nào.
  // Bài tự luận đã chốt thì KHÁC: sửa sau chốt là đường khiếu nại và có nhật ký.
  const frozen = readOnly || (published && readsCode);
  // Form tay: AI hỏng hoặc môn/chế độ không có điểm AI. Khác `readOnly`
  // (đang chấm). `criterionResults` rỗng - không phải "chưa xong".
  const aiFailedToGrade = result.ungradableReason !== null;
  const manualRubricEntry = needsManualRubric;
  const canForceRegradeAi =
    !readOnly &&
    !published &&
    !manualCourse &&
    result.aiTotalScore !== null &&
    (result.status === 'flagged_for_review' || result.status === 'auto_approved');

  const qsMode = isQsRubric(rubric);
  const selectedApproachKey = result.selectedApproachKey ?? null;
  const selectedApproach =
    qsMode && selectedApproachKey
      ? rubric?.approaches?.find((a) => a.key === selectedApproachKey) ?? null
      : null;
  /** QS: chỉ hiện bước của cách giải đã chọn; vẫn giữ đủ `rows` khi Lưu duyệt. */
  const visibleRows =
    qsMode && selectedApproachKey && rubric
      ? rows.filter((row) => {
          const spec = rubric.criteria.find((c) => c.id === row.criterionId);
          return spec?.approachKey === selectedApproachKey;
        })
      : rows;
  const waitingForCriteria = readOnly && !manualRubricEntry && visibleRows.length === 0;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <Link
            href={`/teacher/grading?sessionId=${sessionId}`}
            className="flex w-fit items-center gap-1.5 text-caption text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Về phiên chấm
          </Link>
          <h1 className="text-h1">{result.studentName}</h1>
          <p className="text-caption text-muted-foreground">
            <span className="font-mono">{result.studentMssv}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {readsCode && <Badge variant="info">Chấm bằng đọc mã, không chạy</Badge>}
          {readiness.data && (
            <Badge variant={readiness.data.hasQuestion ? 'accent' : 'warning'}>
              {readiness.data.hasQuestion ? 'Có đề bài' : 'Chỉ có thang chấm'}
            </Badge>
          )}
          {/* Nói về BẬC MODEL đã trả lời, không về cấu hình phiên: provider
              sàn khai `false` trung thực vì nó chỉ đếm từ khoá. Dùng tông
              trung tính, không phải tông lỗi. */}
          {result.contextUsedQuestion === false && readiness.data?.hasQuestion && (
            <Badge variant="default">lượt chấm không dùng đề bài</Badge>
          )}
          {canForceRegradeAi && sessionId && (
            <RegradeButton
              scope={{ kind: 'force-ai', sessionId, resultId: result.id }}
              label="Chấm lại bằng AI"
              variant="outline"
              size="sm"
            />
          )}
          {canOfferPlaygroundFromResult({
            deliverableType: result.deliverableType,
            deliverableLanguage: result.deliverableLanguage,
          }) && (
            <PlaygroundFromSubmissionButton resultId={result.id} sessionId={sessionId || undefined} />
          )}
          <Button
            ref={openSubmissionBtnRef}
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setPreviewOpen(true)}
          >
            <FolderOpen className="h-4 w-4" aria-hidden="true" />
            Mở bài nộp
          </Button>
        </div>
      </div>

      <SubmissionPreviewModal
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        items={previewItems}
        activeIndex={0}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          openSubmissionBtnRef.current?.focus();
        }}
      />

      {readOnly && (
        <GradingInProgressAlert
          gradingTriggeredAt={result.gradingTriggeredAt}
          status={result.status}
          sessionId={sessionId || undefined}
        />
      )}

      {readsCode && (
        <Alert variant="info">
          <AlertDescription>
            Bài code này được chấm bằng cách đọc mã, không chạy thử: không có kết quả chạy thử hay bằng chứng tự động.
            {published && ' Điểm đã chốt - hồ sơ chỉ để xem, không sửa được.'}
          </AlertDescription>
        </Alert>
      )}

      {manualRubricEntry && (
        <Alert variant="warning">
          <AlertDescription>
            {aiFailedToGrade
              ? `AI không chấm được bài này - ${result.ungradableReason}. Chấm tay các tiêu chí bên dưới.`
              : 'Môn này chấm tay theo rubric - nhập điểm từng tiêu chí bên dưới rồi Lưu duyệt.'}
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="overflow-hidden">
          <CardHeader className="border-b border-border/70">
            <CardTitle className="text-h3">Bài làm</CardTitle>
          </CardHeader>
          <CardContent className="p-4">
            {text.data ? (
              <AnswerPane
                text={text.data}
                layout={readsCode ? 'code' : 'essay'}
                criterionIndexOf={criterionIndexOf}
                activeCriterionId={activeCriterionId}
                onSelectCriterion={setActive}
                onPin={frozen ? undefined : pinEvidence}
              />
            ) : (
              <p className="text-small text-muted-foreground">Chưa tải được nội dung bài làm.</p>
            )}
            {!frozen && (
              <p className="mt-3 border-l-2 border-border pl-2.5 text-caption text-muted-foreground">
                Bôi đen một đoạn trong bài làm để gán nó làm minh chứng cho tiêu chí đang chọn.
              </p>
            )}
          </CardContent>
        </Card>

        <Card className="flex min-h-0 flex-col overflow-hidden">
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 border-b border-border/70">
            <div className="flex min-w-0 flex-col gap-1">
              <CardTitle className="text-h3">Thang chấm &amp; giải trình</CardTitle>
              {qsMode && selectedApproach && (
                <p className="text-small text-muted-foreground">
                  Cách giải đã chọn:{' '}
                  <span className="font-medium text-foreground">{selectedApproach.name}</span>
                  <span className="font-mono text-caption"> ({selectedApproach.key})</span>
                </p>
              )}
              {qsMode && selectedApproachKey && !selectedApproach && (
                <p className="text-small text-muted-foreground">
                  Cách giải đã chọn: <span className="font-mono">{selectedApproachKey}</span>
                </p>
              )}
            </div>
            {result.confidence !== null && (
              <Badge variant="warning">
                độ tin cậy {result.confidence.toFixed(2).replace('.', ',')}
              </Badge>
            )}
          </CardHeader>

          <CardContent
            data-criteria-scroll
            className="flex min-h-0 max-h-[80vh] flex-col gap-3 overflow-y-auto p-4 [scroll-padding-top:0.75rem]"
          >
            {waitingForCriteria ? (
              <div className="flex flex-col gap-3">
                <p role="status" className="text-small text-muted-foreground">
                  AI đang chấm bài này; kết quả hiện ở đây khi xong.
                </p>
                <Skeleton aria-hidden="true" className="h-20 w-full" />
                <Skeleton aria-hidden="true" className="h-20 w-full" />
                <Skeleton aria-hidden="true" className="h-16 w-4/5" />
              </div>
            ) : manualRubricEntry
              ? visibleRows.map((row) => {
                  const spec = rubric?.criteria.find((item) => item.id === row.criterionId);
                  return (
                    <ManualCriterionCard
                      key={row.criterionId}
                      index={criterionIndexOf(row.criterionId)}
                      description={spec?.description ?? 'Tiêu chí'}
                      maxPoints={spec?.maxPoints ?? 0}
                      draft={row}
                      active={activeCriterionId === row.criterionId}
                      onActivate={() => setActive(row.criterionId)}
                      onChange={(patch) => update(row.criterionId, patch)}
                      badgeLabel={
                        aiFailedToGrade ? 'AI chưa chấm tiêu chí này' : 'Nhập điểm theo rubric'
                      }
                    />
                  );
                })
              : visibleRows.map((row) => {
                  const criterion = result.criterionResults.find(
                    (item) => item.criterionId === row.criterionId,
                  );
                  const spec = rubric?.criteria.find((item) => item.id === row.criterionId);
                  if (!criterion) return null;
                  return (
                    <CriterionCard
                      key={row.criterionId}
                      criterion={criterion}
                      index={criterionIndexOf(row.criterionId)}
                      description={spec?.description ?? 'Tiêu chí'}
                      maxPoints={spec?.maxPoints ?? 0}
                      confidence={result.confidence}
                      showConfidence={false}
                      draft={row}
                      active={activeCriterionId === row.criterionId}
                      onActivate={() => setActive(row.criterionId)}
                      onChange={(patch) => update(row.criterionId, patch)}
                    >
                      <AdvocatePanel
                        opinion={result.advocateOpinion}
                        criterionId={row.criterionId}
                        maxPoints={spec?.maxPoints ?? 0}
                        hasQuestion={readiness.data?.hasQuestion ?? false}
                        onApply={(next) => update(row.criterionId, next)}
                      />
                    </CriterionCard>
                  );
                })}
          </CardContent>

          {!frozen && (
            <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-surface px-5 py-3.5">
              <div>
                <span className="text-h1 tabular-nums">{total}</span>
                <span className="text-caption text-muted-foreground">
                  {' '}
                  / {rubric?.totalPoints ?? '-'} · AI đề xuất{' '}
                  <span className="tabular-nums">{result.aiTotalScore ?? '-'}</span>
                </span>
              </div>
              <Button
                size="sm"
                loading={submit.isPending}
                onClick={() =>
                  submit.mutate(
                    { gradingResultId: result.id, criteria: rows, privateNote, studentFeedback },
                    { onSuccess: () => setDraft(null) },
                  )
                }
              >
                {published ? 'Lưu và ghi nhật ký' : 'Lưu duyệt'}
              </Button>
            </div>
          )}
        </Card>
      </div>

      {published && !frozen && (
        <Alert variant="warning">
          <AlertDescription>
            Điểm đã chốt - thay đổi này sẽ được ghi vào nhật ký.
          </AlertDescription>
        </Alert>
      )}

      {submit.isError && (
        <Alert variant="destructive">
          <AlertDescription>{submit.error.message}</AlertDescription>
        </Alert>
      )}

      {!frozen && (
        <Card>
          <CardHeader>
            <CardTitle className="text-h3">Ghi chú</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="private-note">Ghi chú riêng của bạn</Label>
              <textarea
                id="private-note"
                rows={3}
                maxLength={4000}
                value={privateNote}
                onChange={(event) => setPrivateNote(event.target.value)}
                placeholder="Ví dụ: đã châm chước 0,5đ lỗi diễn đạt."
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-small"
              />
              <p className="text-caption text-muted-foreground">
                Không gửi cho sinh viên.
              </p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="student-feedback">Nhận xét gửi sinh viên</Label>
              <textarea
                id="student-feedback"
                rows={3}
                maxLength={4000}
                value={studentFeedback}
                onChange={(event) => setStudentFeedback(event.target.value)}
                placeholder="Ví dụ: bài tốt, thiếu ví dụ minh hoạ cho phần nhất quán dữ liệu."
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-small"
              />
              <p className="text-caption text-muted-foreground">
                Xuất ra phiếu phúc khảo kèm trích dẫn đã cho điểm.
              </p>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
