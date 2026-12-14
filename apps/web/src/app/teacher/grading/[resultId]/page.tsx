'use client';

import { use, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, ChevronDown, FolderOpen } from 'lucide-react';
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
import { AnswerPane, GRADING_COLUMN_SCROLL, GRADING_TOP_PANEL } from './_components/AnswerPane';
import { CriterionCard } from './_components/CriterionCard';
import { ManualCriterionCard } from './_components/ManualCriterionCard';
import { AdvocatePanel } from './_components/AdvocatePanel';
import { InvestigatorDossier } from './_components/investigator/InvestigatorDossier';
import { reducedMotionScrollBehavior, scrollIntoContainer } from './_components/scroll-into-container';
import { useMarkResultOpened } from '@/hooks/useReviewGroups';
import { getSubmissionDownload } from '@/lib/api/audit';
import {
  SubmissionPreviewModal,
  type SubmissionPreviewItem,
} from '@/components/submissions/SubmissionPreviewModal';
import { AuditReview } from './_components/AuditReview';
import {
  ManualContentColumn,
  ManualCourseBrowseProvider,
  ManualStructureColumn,
} from './_components/ManualCourseBrowse';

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
  const overview = useSessionOverview();
  const session = (overview.data ?? []).find((item) => item.id === sessionId);
  const manualCourse = session?.usesAiGrading === false;
  // Bài đi đường điều tra / môn chấm thủ công: không cần văn bản inline (zip project
  // hoặc mở qua «Mở bài nộp»). Hỏi text chỉ khiến backend đọc kho (review I4).
  const text = useSubmissionText(
    result?.pipeline === 'investigator' || manualCourse ? undefined : resultId,
  );
  const rubrics = useRubrics();
  // Theo id của rubric ghim cho phiên: `version` chỉ duy nhất trong một bộ (giảng viên, tên), mà rubric nào
  // cũng bắt đầu ở v1 - tra theo nó có thể đưa nhầm tiêu chí của rubric khác vào form duyệt (review I6).
  const rubric = session?.rubricId ? rubrics.data?.find((item) => item.id === session.rubricId) : undefined;

  const submit = useSubmitReview(sessionId || undefined);

  const [draft, setDraft] = useState<ReviewCriterion[] | null>(null);
  /** Tiêu chí đang chọn để gán minh chứng / tô highlight (một cái). */
  const [activeCriterionId, setActive] = useState<string | null>(null);
  /** Ép AnswerPane cuộn lại highlight khi bấm tiêu đề cùng một tiêu chí. */
  const [highlightScrollSignal, setHighlightScrollSignal] = useState(0);
  /** Nhiều tiêu chí có thể mở cùng lúc - không accordion. Mặc định mở hết lần đầu có dữ liệu. */
  const [expandedCriterionIds, setExpandedCriterionIds] = useState<Set<string>>(() => new Set());
  const criteriaExpandInitialized = useRef(false);
  const [privateNote, setPrivateNote] = useState('');
  const [studentFeedback, setStudentFeedback] = useState('');
  /** Hàng trên (Cấu trúc|Ghi chú hoặc Advocate|Ghi chú) mở/đóng cùng lúc. */
  const [topPanelsOpen, setTopPanelsOpen] = useState(false);

  function toggleCriterionExpanded(criterionId: string) {
    // Chỉ mở/thu - không đổi tiêu chí đang chọn. Đổi active ở đây sẽ khiến
    // vùng giao trên bài làm nhảy sang màu tiêu chí vừa bấm chevron.
    setExpandedCriterionIds((prev) => {
      const next = new Set(prev);
      if (next.has(criterionId)) next.delete(criterionId);
      else next.add(criterionId);
      return next;
    });
  }

  /** Bấm tiêu đề: nhảy highlight trong bài, không đổi trạng thái mở/thu. */
  function focusCriterionHighlight(criterionId: string) {
    setActive(criterionId);
    setHighlightScrollSignal((n) => n + 1);
  }

  function selectCriterion(criterionId: string) {
    setActive(criterionId);
    setExpandedCriterionIds((prev) => {
      const next = new Set(prev);
      next.add(criterionId);
      return next;
    });
    // Chỉ cuộn khi chọn từ highlight bài làm - không cuộn khi mở hết tiêu chí lúc tải trang.
    queueMicrotask(() => {
      const card = document.querySelector(
        `[data-criterion-card="${CSS.escape(criterionId)}"]`,
      ) as HTMLElement | null;
      const container = card?.closest('[data-criteria-scroll]') as HTMLElement | null;
      if (!card || !container) return;
      scrollIntoContainer(container, card, reducedMotionScrollBehavior());
    });
  }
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

  // Chấm thủ công theo rubric: AI hỏng (`ungradableReason`) HOẶC môn không AI
  // (flagged, chưa có điểm/tiêu chí AI). `criterionResults` rỗng - dựng từ
  // rubric, mỗi tiêu chí bắt đầu 0đ.
  const needsManualRubric =
    result != null &&
    (result.ungradableReason != null ||
      (result.status === 'flagged_for_review' &&
        result.aiTotalScore === null &&
        (result.criterionResults?.length ?? 0) === 0));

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

  useEffect(() => {
    if (criteriaExpandInitialized.current || rows.length === 0) return;
    criteriaExpandInitialized.current = true;
    setExpandedCriterionIds(new Set(rows.map((row) => row.criterionId)));
    // Mở hết tiêu chí không được kéo khung cuộn xuống cuối.
    queueMicrotask(() => {
      const pane = document.querySelector('[data-criteria-scroll]') as HTMLElement | null;
      if (!pane) return;
      pane.scrollTop = 0;
    });
  }, [rows]);

  // Tổng LUÔN tính từ các ô, không cho nhập tay - khớp với việc server cũng
  // tính bằng tổng và bỏ qua mọi tổng client gửi lên.
  const total = Math.round(rows.reduce((sum, row) => sum + row.points, 0) * 100) / 100;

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
  /** QS: chỉ hiện bước của cách giải đã chọn; vẫn giữ đủ `rows` khi Duyệt bài. */
  const visibleRows =
    qsMode && selectedApproachKey && rubric
      ? rows.filter((row) => {
          const spec = rubric.criteria.find((c) => c.id === row.criterionId);
          return spec?.approachKey === selectedApproachKey;
        })
      : rows;

  function expandAllCriteria() {
    setExpandedCriterionIds(new Set(visibleRows.map((row) => row.criterionId)));
  }

  function collapseAllCriteria() {
    setExpandedCriterionIds(new Set());
  }

  const criteriaToolbar = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="section-label mb-0">Tiêu chí</h3>
      <div className="flex items-center gap-1">
        <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-caption" onClick={expandAllCriteria}>
          Mở tất cả
        </Button>
        <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-caption" onClick={collapseAllCriteria}>
          Thu gọn tất cả
        </Button>
      </div>
    </div>
  );

  /** Màu tô: theo thứ tự thẻ đang hiện (QS = bước cách giải), không theo list rubric xen kẽ. */
  const visibleCriterionIds = new Set(visibleRows.map((row) => row.criterionId));
  const criterionIndexOf = (criterionId: string) => {
    const inVisible = visibleRows.findIndex((row) => row.criterionId === criterionId);
    return inVisible >= 0 ? inVisible : -1;
  };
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
          {!manualCourse && readsCode && (
            <Badge variant="info">Chấm bằng đọc mã, không chạy</Badge>
          )}
          {!manualCourse && readiness.data && (
            <Badge variant={readiness.data.hasQuestion ? 'accent' : 'warning'}>
              {readiness.data.hasQuestion ? 'Có đề bài' : 'Chỉ có thang chấm'}
            </Badge>
          )}
          {/* Nói về BẬC MODEL đã trả lời, không về cấu hình phiên: provider
              sàn khai `false` trung thực vì nó chỉ đếm từ khoá. Dùng tông
              trung tính, không phải tông lỗi. */}
          {!manualCourse &&
            result.contextUsedQuestion === false &&
            readiness.data?.hasQuestion && (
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
            courseCode: session?.courseCode,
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
          {!frozen && (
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
              {published ? 'Lưu và ghi nhật ký' : 'Duyệt bài'}
            </Button>
          )}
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

      {!manualCourse && readsCode && (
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
              ? `AI không chấm được bài này - ${result.ungradableReason}. Chấm thủ công các tiêu chí bên dưới.`
              : 'Môn này chấm thủ công theo rubric - nhập điểm từng tiêu chí bên dưới rồi Duyệt bài.'}
          </AlertDescription>
        </Alert>
      )}

      {/* Hàng trên: môn AI = Phản biện | Ghi chú; môn chấm thủ công = Cấu trúc | Ghi chú.
          Hàng dưới: Nội dung (file chọn) | Chấm điểm. Provider chỉ khi môn chấm thủ công. */}
      {(() => {
        const sections = (
          <>
      {((!waitingForCriteria && !manualRubricEntry) || !frozen || manualCourse) && (
        <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
          <div className="min-w-0">
            {manualCourse ? (
              <ManualStructureColumn expanded={topPanelsOpen} onExpandedChange={setTopPanelsOpen} />
            ) : (
              !waitingForCriteria &&
              !manualRubricEntry && (
                <AdvocatePanel
                  opinion={result.advocateOpinion}
                  hasQuestion={readiness.data?.hasQuestion ?? false}
                  expanded={topPanelsOpen}
                  onExpandedChange={setTopPanelsOpen}
                  suggestions={(result.advocateOpinion?.suggestedVerdicts ?? [])
                    .map((s) => {
                      const spec = rubric?.criteria.find((c) => c.id === s.criterionId);
                      if (!spec) return null;
                      return {
                        criterionId: s.criterionId,
                        suggestedVerdict: s.suggestedVerdict,
                        maxPoints: spec.maxPoints,
                        label: spec.description,
                      };
                    })
                    .filter((s): s is NonNullable<typeof s> => s !== null)}
                  onApply={(criterionId, next) => update(criterionId, next)}
                />
              )
            )}
          </div>
          <div className="min-w-0">
            {!frozen && (
              <section
                className={[
                  'overflow-hidden rounded-lg border border-border bg-card shadow-sm',
                  topPanelsOpen ? GRADING_TOP_PANEL : '',
                ].join(' ')}
              >
                <button
                  type="button"
                  aria-expanded={topPanelsOpen}
                  onClick={() => setTopPanelsOpen((v) => !v)}
                  className={[
                    'flex w-full shrink-0 items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-surface-2',
                    topPanelsOpen ? 'border-b border-border' : '',
                  ].join(' ')}
                >
                  <span className="text-small font-semibold">Ghi chú · tuỳ chọn</span>
                  <ChevronDown
                    aria-hidden="true"
                    className={[
                      'h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200',
                      topPanelsOpen ? 'rotate-180' : '',
                    ].join(' ')}
                  />
                </button>
                {topPanelsOpen && (
                  <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3">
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
                      <p className="text-caption text-muted-foreground">Không gửi cho sinh viên.</p>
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
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2 lg:items-stretch">
        {manualCourse ? (
          <ManualContentColumn className="max-h-[min(80vh,42rem)]" />
        ) : (
          <Card className="flex h-full min-h-0 max-h-[min(80vh,42rem)] flex-col overflow-hidden">
            <CardHeader className="shrink-0 border-b border-border/70 px-4 py-4">
              <CardTitle className="text-h3">Bài làm</CardTitle>
            </CardHeader>
            <CardContent className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden px-4 py-4">
              {text.data ? (
                <AnswerPane
                  text={text.data}
                  layout={readsCode ? 'code' : 'essay'}
                  criterionIndexOf={criterionIndexOf}
                  visibleCriterionIds={visibleCriterionIds}
                  activeCriterionId={activeCriterionId}
                  highlightScrollSignal={highlightScrollSignal}
                  onSelectCriterion={selectCriterion}
                  onPin={frozen ? undefined : pinEvidence}
                />
              ) : (
                <p className="text-small text-muted-foreground">Chưa tải được nội dung bài làm.</p>
              )}
              {!frozen && (
                <p className="shrink-0 border-l-2 border-border pl-2.5 text-caption text-muted-foreground">
                  Bôi đen một đoạn trong bài làm để gán nó làm minh chứng cho tiêu chí đang chọn.
                </p>
              )}
            </CardContent>
          </Card>
        )}

        <Card className="flex h-full min-h-0 max-h-[min(80vh,42rem)] flex-col overflow-hidden">
          <CardHeader className="shrink-0 gap-2 border-b border-border/70 px-4 py-4">
            <div className="flex items-baseline justify-between gap-3">
              <CardTitle className="text-h3">Chấm điểm</CardTitle>
              {!waitingForCriteria && (
                <p className="shrink-0 text-right">
                  <span className="text-h3 tabular-nums">{total}</span>
                  <span className="text-caption text-muted-foreground">
                    {' '}
                    / {rubric?.totalPoints ?? '-'}
                    {!manualCourse && (
                      <>
                        {' '}
                        · AI đề xuất{' '}
                        <span className="tabular-nums">{result.aiTotalScore ?? '-'}</span>
                      </>
                    )}
                  </span>
                </p>
              )}
            </div>
            {qsMode && selectedApproach && (
              <p className="text-small text-muted-foreground">
                Cách giải đã chọn:{' '}
                <span className="font-medium text-foreground">{selectedApproach.name}</span>
              </p>
            )}
            {qsMode && selectedApproachKey && !selectedApproach && (
              <p className="text-small text-muted-foreground">
                Cách giải đã chọn: <span className="font-medium text-foreground">{selectedApproachKey}</span>
              </p>
            )}
          </CardHeader>

          <CardContent
            data-criteria-scroll
            className={`flex flex-col gap-3 px-4 py-4 ${GRADING_COLUMN_SCROLL}`}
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
              ? (
                <>
                  {criteriaToolbar}
                  {visibleRows.map((row) => {
                    const spec = rubric?.criteria.find((item) => item.id === row.criterionId);
                    return (
                      <ManualCriterionCard
                        key={row.criterionId}
                        index={criterionIndexOf(row.criterionId)}
                        description={spec?.description ?? 'Tiêu chí'}
                        maxPoints={spec?.maxPoints ?? 0}
                        draft={row}
                        active={expandedCriterionIds.has(row.criterionId)}
                        onActivate={() => toggleCriterionExpanded(row.criterionId)}
                        onSelectTitle={
                          manualCourse
                            ? undefined
                            : () => focusCriterionHighlight(row.criterionId)
                        }
                        onChange={(patch) => update(row.criterionId, patch)}
                        badgeLabel={
                          aiFailedToGrade ? 'AI chưa chấm tiêu chí này' : 'Nhập điểm theo rubric'
                        }
                      />
                    );
                  })}
                </>
              )
              : (
                <>
                  {criteriaToolbar}
                  {visibleRows.map((row) => {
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
                        active={expandedCriterionIds.has(row.criterionId)}
                        onActivate={() => toggleCriterionExpanded(row.criterionId)}
                        onSelectTitle={() => focusCriterionHighlight(row.criterionId)}
                        onChange={(patch) => update(row.criterionId, patch)}
                      />
                    );
                  })}
                </>
              )}
          </CardContent>
        </Card>
      </div>
          </>
        );
        return manualCourse && previewItems[0] ? (
          <ManualCourseBrowseProvider item={previewItems[0]}>{sections}</ManualCourseBrowseProvider>
        ) : (
          sections
        );
      })()}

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
    </div>
  );
}
