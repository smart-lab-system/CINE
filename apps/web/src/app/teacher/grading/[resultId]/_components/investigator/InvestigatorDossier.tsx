'use client';

import { useEffect, useState, type MouseEvent } from 'react';
import Link from 'next/link';
import { ListTree } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import { useGradingResults, useResultInvestigation, useRubrics } from '@/hooks/useGrading';
import { useSessionOverview } from '@/hooks/useSubmissionOverview';
import { groupByUngradableReason } from '@/lib/regrade-triage';
import { AUTO_THETA_DEFAULT } from '@/lib/auto-threshold';
import type { ResultDetailError } from '@/lib/api/grading';
import { RulerOriginNote } from '@/app/teacher/grading/_components/RulerOriginNote';
import { GradingInProgressAlert } from '@/app/teacher/grading/_components/GradingInProgressAlert';
import { DossierHeader } from './DossierHeader';
import { CaseFlagsBanner } from './CaseFlagsBanner';
import { ScoreCard } from './ScoreCard';
import { ErrorList } from './ErrorList';
import { CertaintyHero, sumAgreement } from './CertaintyHero';
import { ConfidenceBreakdown } from './ConfidenceBreakdown';
import { TestBundleMap } from './TestBundleMap';
import { SandboxEvidenceInspector } from '../evidence/SandboxEvidenceInspector';
import { DecisionBlock } from './DecisionBlock';
import { QsDossier } from './qs/QsDossier';
import { ChallengeNotes } from './ChallengeNotes';
import { CriteriaTable } from './CriteriaTable';
import { CoverageSection } from './CoverageSection';
import { InvestigationTrail } from './InvestigationTrail';
import { UngradableView } from './UngradableView';
import { ManualScoreDialog } from './ManualScoreDialog';
import { rulesHref } from '@/lib/rules-links';

/** Mỗi bước điều tra là bằng chứng của những lỗi nào - để bước cuộn tới ghi ngược lại được (§5.8, mục 3). */
function citedByOf(errors: ResultDetailError[]): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const e of errors) for (const id of e.toolCallIds) map[id] = [...(map[id] ?? []), e.ruleKey];
  return map;
}

/**
 * Đúng MỘT `ManualScoreDialog` cho cả trang - cả `DossierHeader`, cả
 * `UngradableView`, cả `CaseFlagsBanner` chỉ gọi `setOpenManual(true)`,
 * không component con nào tự giữ hộp thoại của riêng nó.
 */
type WorkbenchTab = 'errors' | 'confidence' | 'testmap' | 'trail';

export function InvestigatorDossier({ resultId, sessionId }: { resultId: string; sessionId: string }) {
  const [openManual, setOpenManual] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkbenchTab>('errors');
  const [showAllSections, setShowAllSections] = useState(false);

  useEffect(() => {
    const syncHash = () => {
      if (typeof window !== 'undefined' && window.location.hash.startsWith('#tc-')) {
        setActiveTab('trail');
      }
    };
    syncHash();
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  }, []);
  const results = useGradingResults(sessionId || undefined);
  const detail = useResultInvestigation(resultId);
  const overview = useSessionOverview();
  const session = (overview.data ?? []).find((item) => item.id === sessionId);
  const rubrics = useRubrics();
  // Trần điểm của RUBRIC GHIM CHO PHIÊN, tìm theo id - `version` chỉ duy nhất trong một bộ (giảng viên, tên), mà
  // rubric nào cũng bắt đầu ở v1 (review I6). Chưa biết thì để null: server kiểm trần, client không bịa.
  const rubric = session?.rubricId ? rubrics.data?.find((r) => r.id === session.rubricId) : undefined;
  const maxTotal = rubric?.totalPoints ?? null;

  const result = results.data?.find((r) => r.id === resultId);

  if (results.isLoading || detail.isLoading) return <Skeleton className="h-64 w-full" />;

  if (results.isError) {
    return (
      <Alert variant="destructive">
        <AlertDescription>Không tải được kết quả chấm - {results.error.message}. Thử tải lại trang.</AlertDescription>
      </Alert>
    );
  }

  // Lỗi tải chi tiết KHÔNG được rơi xuống nhánh "AI đang chấm": nhánh đó bảo giảng viên chờ một thứ sẽ không
  // bao giờ tới (review I5).
  if (detail.isError) {
    return (
      <Alert variant="destructive">
        <AlertDescription>Không tải được hồ sơ bài này - {detail.error?.message}. Thử tải lại trang.</AlertDescription>
      </Alert>
    );
  }

  if (!result) {
    return (
      <Alert variant="destructive">
        <AlertDescription>
          Không tìm thấy bài này.{' '}
          <Link href={`/teacher/grading?sessionId=${sessionId}`} className="font-semibold underline underline-offset-2">
            Về phiên chấm
          </Link>{' '}
          và chọn lại.
        </AlertDescription>
      </Alert>
    );
  }

  const header = (
    status: string,
    ungradableReason: string | null,
    showManualScore: boolean,
    showEvidenceButton = false,
  ) => (
    <DossierHeader
      resultId={resultId}
      sessionId={sessionId}
      sessionName={session?.name ?? '-'}
      roomName={session?.roomName ?? null}
      mssv={result.studentMssv}
      studentName={result.studentName}
      status={status}
      ungradableReason={ungradableReason}
      onOpenManualScore={showManualScore ? () => setOpenManual(true) : undefined}
      onOpenEvidence={
        showEvidenceButton
          ? () => {
              setShowAllSections(false);
              setActiveTab('testmap');
              setTimeout(() => {
                document.getElementById('sandbox-evidence-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }, 50);
            }
          : undefined
      }
      courseCode={session?.courseCode}
      deliverableType={result.deliverableType ?? 'code_project'}
      deliverableLanguage={result.deliverableLanguage ?? null}
    />
  );
  const dialog = (currentScore: number | null, status: string) => (
    <ManualScoreDialog
      resultId={resultId}
      sessionId={sessionId}
      currentScore={currentScore}
      maxTotal={maxTotal}
      status={status}
      open={openManual}
      onOpenChange={setOpenManual}
    />
  );

  const d = detail.data;
  if (!d || (d.breakdown === null && d.ungradableClass === null && d.investigation === null)) {
    // Điều tra chưa xong (ai_grading/ai_graded), hoặc chưa có bản ghi nào - Review Focus #4:
    // KHÔNG đọc breakdown.errors trên null, chỉ nói đang chấm.
    return (
      <div className="flex flex-col gap-4">
        {header(result.status, result.ungradableReason, true)}
        <GradingInProgressAlert
          gradingTriggeredAt={result.gradingTriggeredAt}
          status={result.status}
          sessionId={sessionId || undefined}
        />
        {dialog(null, result.status)}
      </div>
    );
  }

  // Không chấm được VÀ chưa ai chấm thủ công → màn "không chấm được". Đã chấm thủ công thì bài CÓ điểm: setManualScore
  // không xoá ungradable_class, nên nếu chỉ nhìn cột đó, trang sẽ vẫn nói "chưa có điểm nào" ngay dưới nhãn
  // "Đã duyệt" (review I2). Bài đó đi tiếp xuống bố cục thường, kèm một dòng nhắc vì sao hệ thống không tự chấm.
  const handGraded = d.ungradableClass !== null && d.currentScoreSource === 'manual';
  if (d.ungradableClass && !handGraded) {
    // Bao nhiêu bài lớp system của phiên mang ĐÚNG câu lý do này - cho nút "chấm lại cả … bài cùng lý do".
    const sameReasonCount =
      groupByUngradableReason(results.data ?? []).find((g) => g.reason === (d.ungradableReason ?? ''))?.count ?? 1;
    return (
      <div className="flex flex-col gap-4">
        {header(d.status, d.ungradableReason, false)}
        <UngradableView
          sessionId={sessionId}
          resultId={resultId}
          sameReasonCount={sameReasonCount}
          ungradableClass={d.ungradableClass as 'system' | 'submission'}
          ungradableReason={d.ungradableReason ?? ''}
          investigation={d.investigation}
          onOpenManualScore={() => setOpenManual(true)}
        />
        {dialog(null, d.status)}
      </div>
    );
  }

  // Độ khớp: bài có lỗi thì cộng dồn độ khớp của các lỗi; bài không lỗi thì dùng độ khớp của lớp không lỗi.
  const errors = d.breakdown?.errors ?? [];
  const ruleNames: Record<string, string> = {};
  for (const e of errors) {
    const trimmed = e.ruleName?.trim();
    if (trimmed && !ruleNames[e.ruleKey]) ruleNames[e.ruleKey] = trimmed;
  }
  const agreement = errors.length > 0 ? sumAgreement(errors.map((e) => e.agreement)) : d.noErrorAgreement;
  const toolCalls = d.investigation?.investigation.toolCalls ?? [];
  // Bài rubric theo câu hỏi: cần CẢ hồ sơ bước lẫn số đo của máy chủ; thiếu một trong hai thì giữ bố cục cũ.
  const qsDetail = d.qs ?? null;
  const qsBreakdown = d.breakdown?.qs ?? null;

  const availableTabs: WorkbenchTab[] = [
    ...(d.breakdown ? (['errors', 'confidence'] as const) : []),
    ...(d.testBundle || d.investigation ? (['testmap'] as const) : []),
    ...(d.investigation ? (['trail'] as const) : []),
  ];
  const effectiveTab: WorkbenchTab | null = availableTabs.includes(activeTab)
    ? activeTab
    : !d.breakdown && !d.testBundle && availableTabs.includes('trail')
      ? 'trail'
      : (availableTabs[0] ?? null);

  const handleWorkbenchClick = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const anchor = target?.closest('a[href^="#tc-"]');
    const href = anchor?.getAttribute('href');
    if (!href || !d.investigation) return;
    if (!showAllSections && effectiveTab !== 'trail') {
      e.preventDefault();
      setActiveTab('trail');
      const targetId = href.slice(1);
      requestAnimationFrame(() => {
        document.getElementById(targetId)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      });
    }
  };

  const hasEvidenceSection = Boolean(qsDetail && qsBreakdown) || Boolean(d.testBundle || d.investigation);

  return (
    <div className="flex flex-col gap-4">
      {header(d.status, d.ungradableReason, false, hasEvidenceSection)}
      <RulerOriginNote sessionId={sessionId} />
      {handGraded && (
        <Alert variant="info">
          <AlertDescription>
            Hệ thống không tự chấm được bài này ({d.ungradableReason}). Điểm bên dưới do bạn chấm thủ công.
          </AlertDescription>
        </Alert>
      )}
      {d.breakdown && (
        <CaseFlagsBanner
          caseFlags={d.breakdown.caseFlags}
          errorFlags={d.breakdown.errorFlags}
          onManualScore={() => setOpenManual(true)}
          rulesHref={rulesHref(rubric?.name)}
        />
      )}
      {/* Giữ đúng MỘT DecisionBlock trong DOM cho cả 390px và 1280px bằng `contents lg:flex` + `order-1..4`
          (đánh đổi nhẹ thứ tự Tab của CriteriaTable/CoverageSection trên < lg để không nhân đôi node hay rẽ nhánh JS). */}
      {qsDetail && qsBreakdown ? (
        <div className="flex flex-col gap-5">
          <QsDossier
            sessionId={sessionId}
            resultId={resultId}
            studentMssv={result.studentMssv}
            studentName={result.studentName}
            detail={d}
            qs={qsDetail}
            breakdownQs={qsBreakdown}
            rubric={rubric?.approaches}
            paused={agreement.paused}
            onOpenManualScore={() => setOpenManual(true)}
          />
          <section id="sandbox-evidence-section" className="scroll-mt-4">
            <SandboxEvidenceInspector resultId={resultId} />
          </section>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className="order-1 grid gap-4 md:grid-cols-2 lg:order-none lg:col-start-1 lg:row-start-1">
            <ScoreCard currentScore={d.currentScore} currentScoreSource={d.currentScoreSource} breakdown={d.breakdown} />
            {d.breakdown && (
              <CertaintyHero
                confidence={d.breakdown.confidence}
                theta={AUTO_THETA_DEFAULT}
                terms={d.confidenceTerms}
                agreement={agreement}
                ruleNames={ruleNames}
              />
            )}
          </div>
          <div className="contents lg:sticky lg:top-4 lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:flex lg:flex-col lg:gap-4 lg:self-start">
            <DecisionBlock
              sessionId={sessionId}
              resultId={resultId}
              status={d.status}
              currentScore={d.currentScore}
              confidence={d.breakdown?.confidence ?? null}
              paused={agreement.paused}
              className="order-2 lg:order-none"
              onOpenManualScore={() => setOpenManual(true)}
              qs={d.qs != null}
            />
            <div className="order-4 flex flex-col gap-4 lg:order-none">
              {d.breakdown && <CriteriaTable perCriterion={d.breakdown.perCriterion} />}
              {d.investigation && <CoverageSection investigation={d.investigation} />}
            </div>
          </div>
          <div
            onClick={handleWorkbenchClick}
            className="order-3 flex flex-col gap-4 lg:order-none lg:col-start-1 lg:row-start-2"
          >
            {/* Thanh tab bàn làm việc: chuyển nhanh giữa 4 khu vực hoặc mở gộp tất cả (giữ 100% thành phần trong DOM). */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface p-1.5 shadow-sm">
              <div role="tablist" aria-label="Phân khu hồ sơ chấm bài" className="flex flex-wrap items-center gap-1">
                {d.breakdown && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={!showAllSections && effectiveTab === 'errors'}
                    onClick={() => {
                      setShowAllSections(false);
                      setActiveTab('errors');
                    }}
                    className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-small font-semibold transition-colors ${
                      !showAllSections && effectiveTab === 'errors'
                        ? 'bg-accent-subtle text-accent-strong'
                        : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'
                    }`}
                  >
                    <span>Lỗi &amp; Phản biện</span>
                    <span className="rounded-full bg-surface-2 px-1.5 py-0.5 text-caption tabular-nums text-foreground">
                      {errors.length}
                    </span>
                  </button>
                )}
                {d.breakdown && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={!showAllSections && effectiveTab === 'confidence'}
                    onClick={() => {
                      setShowAllSections(false);
                      setActiveTab('confidence');
                    }}
                    className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-small font-semibold transition-colors ${
                      !showAllSections && effectiveTab === 'confidence'
                        ? 'bg-accent-subtle text-accent-strong'
                        : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'
                    }`}
                  >
                    <span>Tính độ chắc chắn</span>
                  </button>
                )}
                {(d.testBundle || d.investigation) && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={!showAllSections && effectiveTab === 'testmap'}
                    onClick={() => {
                      setShowAllSections(false);
                      setActiveTab('testmap');
                    }}
                    className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-small font-semibold transition-colors ${
                      !showAllSections && effectiveTab === 'testmap'
                        ? 'bg-accent-subtle text-accent-strong'
                        : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'
                    }`}
                  >
                    <span>Bằng chứng kiểm thử</span>
                    {d.testBundle && (
                      <span className="rounded-full bg-surface-2 px-1.5 py-0.5 text-caption tabular-nums text-foreground">
                        {d.testBundle.caseCount}
                      </span>
                    )}
                  </button>
                )}
                {d.investigation && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={!showAllSections && effectiveTab === 'trail'}
                    onClick={() => {
                      setShowAllSections(false);
                      setActiveTab('trail');
                    }}
                    className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-small font-semibold transition-colors ${
                      !showAllSections && effectiveTab === 'trail'
                        ? 'bg-accent-subtle text-accent-strong'
                        : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'
                    }`}
                  >
                    <span>Nhật ký điều tra</span>
                    <span className="rounded-full bg-surface-2 px-1.5 py-0.5 text-caption tabular-nums text-foreground">
                      {toolCalls.length}
                    </span>
                  </button>
                )}
              </div>
              <button
                type="button"
                aria-pressed={showAllSections}
                onClick={() => setShowAllSections((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-caption font-semibold transition-colors ${
                  showAllSections
                    ? 'border-primary/40 bg-primary-subtle text-primary'
                    : 'border-border bg-surface-2 text-muted-foreground hover:text-foreground'
                }`}
              >
                <ListTree className="h-3.5 w-3.5" aria-hidden="true" />
                Xem gộp tất cả
              </button>
            </div>

            <div className={`flex flex-col gap-4 ${showAllSections || effectiveTab === 'errors' ? '' : 'hidden'}`}>
              {d.breakdown && (
                <ErrorList
                  resultId={resultId}
                  sessionId={sessionId}
                  status={d.status}
                  errors={d.breakdown.errors}
                  errorFlags={d.breakdown.errorFlags}
                  verdicts={d.challengeVerdicts}
                  investigationNotes={d.investigation?.verdict?.errors ?? []}
                  toolCalls={toolCalls}
                  structuredResults={d.investigation?.investigation.structuredResults}
                  perCriterion={d.breakdown.perCriterion}
                  rulesHref={rulesHref(rubric?.name)}
                />
              )}
              <ChallengeNotes notes={d.challengeNotes} qs={d.qs != null} />
            </div>

            {d.breakdown && (
              <div className={showAllSections || effectiveTab === 'confidence' ? '' : 'hidden'}>
                <ConfidenceBreakdown
                  terms={d.confidenceTerms}
                  confidence={d.breakdown.confidence}
                  theta={AUTO_THETA_DEFAULT}
                  ruleNames={ruleNames}
                />
              </div>
            )}

            {(d.testBundle || d.investigation) && (
              <div
                id="sandbox-evidence-section"
                className={`flex scroll-mt-4 flex-col gap-5 ${showAllSections || effectiveTab === 'testmap' ? '' : 'hidden'}`}
              >
                {(showAllSections || effectiveTab === 'testmap') && <SandboxEvidenceInspector resultId={resultId} />}
                {d.testBundle && <TestBundleMap bundle={d.testBundle} rulesHref={rulesHref(rubric?.name)} />}
              </div>
            )}

            {d.investigation && (
              <div className={showAllSections || effectiveTab === 'trail' ? '' : 'hidden'}>
                <InvestigationTrail investigation={d.investigation} citedBy={citedByOf(errors)} />
              </div>
            )}
          </div>
        </div>
      )}
      {dialog(d.currentScore, d.status)}
    </div>
  );
}
