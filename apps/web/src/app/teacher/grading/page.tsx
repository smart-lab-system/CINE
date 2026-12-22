'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import {
  useGradingProgress,
  useGradingResults,
} from '@/hooks/useGrading';
import {
  useSaveReconcileDecision,
  useSessionEvidenceMatrix,
  useSessionReconciliation,
  useToggleEvidenceFlag,
} from '@/hooks/useGradingEvidence';
import type { MatrixStudentRow } from '@/lib/api/grading-evidence';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useRulesLink } from '@/hooks/useRulesLink';
import { useSessionOverview } from '@/hooks/useSubmissionOverview';
import { useSessionRoster } from '@/hooks/useExamSession';
import { STATE_ORDER, blockers, countStates, leverageOf, stateOf, type SessionState } from '@/lib/session-triage';
import type { SessionOverviewItem } from '@/lib/api/submissions';
import { countSystemUngradable } from '@/lib/regrade-triage';
import { BulkAcceptEssays } from './_components/BulkAcceptEssays';
import { JplagFindingsPanel } from './_components/JplagFindingsPanel';
import { LeverageLine } from './_components/LeverageLine';
import { OverviewBar } from './_components/OverviewBar';
import { PreparePanel } from './_components/PreparePanel';
import { RulerOriginNote } from './_components/RulerOriginNote';
import { ResultsTable, type ResultsFilter } from './_components/ResultsTable';
import { TestEvidenceMatrix } from './_components/TestEvidenceMatrix';
import { GradingReconciliationView } from './_components/GradingReconciliationView';
import { ReviewGroupsPanel } from './_components/ReviewGroupsPanel';
import { RunningPanel } from './_components/RunningPanel';
import { SessionIncidents, aiServiceIncident } from './_components/SessionIncidents';
import { SessionHeader } from './_components/SessionHeader';
import { stuckCountOf } from './_components/stuck';
import { SessionList } from './_components/session-list/SessionList';

/**
 * Chấm điểm - MỘT route, ba trạng thái (spec §1): chuẩn bị chấm → đang chấm → danh sách bài. Trang tự chọn màn theo
 * dữ liệu, nên giảng viên không phải nhớ mình đang ở bước nào.
 *
 * Nó vẫn là màn RIÊNG, tới bằng việc chọn một phiên: thu bài và chấm điểm là hai đường nối với nhau bằng đúng một
 * thao tác tường minh của giảng viên (CLAUDE.md), nên không có nút "chấm ngay" nào ở nơi thu bài.
 */
export default function GradingPage() {
  // `useSearchParams` đòi ranh giới Suspense trong App Router - phần còn lại của trang không có lý do chờ gì.
  return (
    <Suspense>
      <GradingPageContent />
    </Suspense>
  );
}

function GradingPageContent() {
  const params = useSearchParams();
  const sessionId = params.get('sessionId') ?? '';
  const overview = useSessionOverview();

  if (!sessionId) {
    return <SessionList sessions={overview.data ?? []} loading={overview.isLoading} error={overview.isError ? overview.error : null} />;
  }

  const session = overview.data?.find((s) => s.id === sessionId);
  if (!session) {
    if (overview.isLoading) return <Skeleton className="h-40 w-full" />;
    return (
      <Alert variant="destructive">
        <AlertDescription>
          Không tìm thấy phiên thi này.{' '}
          <Link href="/teacher/grading" className="font-semibold underline underline-offset-2">
            Chọn phiên khác
          </Link>
        </AlertDescription>
      </Alert>
    );
  }
  return (
    <SessionScreen
      sessionId={sessionId}
      session={session}
      initialState={params.get('state')}
      viewPrepare={params.get('view') === 'prepare'}
    />
  );
}

function gradingSessionHref(sessionId: string, extra: { view?: 'prepare'; state?: string | null }): string {
  const query = new URLSearchParams();
  query.set('sessionId', sessionId);
  if (extra.state && isFilter(extra.state)) query.set('state', extra.state);
  if (extra.view) query.set('view', extra.view);
  return `/teacher/grading?${query.toString()}`;
}

function isFilter(value: string | null): value is SessionState {
  return value !== null && (STATE_ORDER as string[]).includes(value);
}

function SessionScreen({
  sessionId,
  session,
  initialState,
  viewPrepare,
}: {
  sessionId: string;
  session: SessionOverviewItem;
  initialState: string | null;
  viewPrepare: boolean;
}) {
  const results = useGradingResults(sessionId);
  const roster = useSessionRoster(sessionId);
  const progress = useGradingProgress(sessionId);
  const online = useOnlineStatus();
  const rulesLink = useRulesLink(session.rubricId);
  const [filter, setFilter] = useState<ResultsFilter>(() => (isFilter(initialState) ? initialState : 'all'));
  const [sessionViewTab, setSessionViewTab] = useState<'list' | 'matrix' | 'reconcile'>('list');
  const [excludeFlagged, setExcludeFlagged] = useState(false);

  const evidenceMatrix = useSessionEvidenceMatrix(sessionId);
  const reconciliation = useSessionReconciliation(sessionId, excludeFlagged);
  const toggleFlag = useToggleEvidenceFlag(sessionId);
  const saveDecision = useSaveReconcileDecision(sessionId);

  const evidenceByResultId = useMemo(() => {
    const map: Record<string, MatrixStudentRow> = {};
    for (const row of evidenceMatrix.data?.rows ?? []) {
      map[row.resultId] = row;
    }
    return map;
  }, [evidenceMatrix.data?.rows]);

  const list = results.data ?? [];
  const studentsWithResults = new Set(list.map((result) => result.studentMssv.toLowerCase()));
  const rosterStudentsWithoutResults = (roster.data?.students ?? []).filter(
    (student) => !studentsWithResults.has(student.mssv.toLowerCase()),
  );
  const counts = countStates(list);
  const needsYou = list.filter((r) => stateOf(r) === 'needsYou');

  const running = (progress.data?.pending ?? 0) > 0;
  const allUngradable = list.length > 0 && counts.ungradable === list.length;
  const allFinalized = list.length > 0 && counts.finalised === list.length;
  const loading = (results.isLoading && !results.data) || (progress.isLoading && !progress.data);

  // Danh sách chỉ được làm mới khi lượt chấm KẾT THÚC (useGradingProgress). Giữa chừng, mỗi lần đọc được tiến độ
  // thì đọc lại danh sách, để bài vừa xong hiện ra và mở được ngay (spec §3.8).
  const refetchResults = results.refetch;
  useEffect(() => {
    if (running) void refetchResults();
  }, [running, progress.dataUpdatedAt, refetchResults]);

  const editablePrepare = !running && (list.length === 0 || allUngradable);
  const showReview = !loading && viewPrepare && !editablePrepare;
  const showPrepareLink = !loading && !showReview && !editablePrepare;
  // Khi `RunningPanel` hiện, chính nó vẽ thông báo sự cố (lỗi dịch vụ AI cùng bài kẹt, bài dừng): không vẽ lần hai ở đây.
  const runningPanelShown = !loading && !showReview && running;
  const headerPhase = loading
    ? 'list'
    : running
      ? 'running'
      : editablePrepare
        ? 'prepare'
        : 'list';
  const listHref = gradingSessionHref(sessionId, { state: initialState });
  const prepareHref = gradingSessionHref(sessionId, { view: 'prepare', state: initialState });

  const table = (
    <ResultsTable
      sessionId={sessionId}
      sessionClassId={session.classId}
      results={list}
      filter={filter}
      onFilterChange={setFilter}
      usesAiGrading={session.usesAiGrading}
      evidenceByResultId={evidenceByResultId}
    />
  );

  return (
    <div className="flex flex-col gap-6">
      <SessionHeader
        session={session}
        sessionId={sessionId}
        resultCount={list.length}
        systemFailed={countSystemUngradable(list)}
        remaining={blockers(list).remaining}
        allFinalized={allFinalized}
        stuck={progress.data ? stuckCountOf(progress.data, online, progress.isError ? progress.error : null) : 0}
        prepareReviewHref={showPrepareLink ? prepareHref : null}
        phase={headerPhase}
        evidenceAnomalyCount={evidenceMatrix.data?.anomalies.length ?? 0}
      />
      <RulerOriginNote sessionId={sessionId} />

      {results.isSuccess && rosterStudentsWithoutResults.length > 0 && (
        <section className="rounded-lg border border-border p-4" aria-label="Sinh viên chưa có kết quả chấm">
          <h2 className="font-semibold">
            Sinh viên chưa có kết quả chấm ({rosterStudentsWithoutResults.length})
          </h2>
          <ul className="mt-2 space-y-1 text-small">
            {rosterStudentsWithoutResults.map((student) => (
              <li key={student.mssv}>
                <Link className="underline" href={`/teacher/submissions/${sessionId}?student=${encodeURIComponent(student.mssv)}`}>
                  {student.name} · {student.mssv}
                </Link>
                {student.source === 'manual' ? ' · Bổ sung vào danh sách thi' : ''}
              </li>
            ))}
          </ul>
        </section>
      )}

      {results.isError && (
        <Alert variant="destructive">
          <AlertDescription>
            Không tải được kết quả chấm mới nhất - {results.error?.message}. Bảng dưới đây (nếu có) là dữ liệu cũ, có
            thể không còn đúng. Thử tải lại trang.
          </AlertDescription>
        </Alert>
      )}

      {!runningPanelShown && <SessionIncidents aiService={aiServiceIncident(list)} />}

      <JplagFindingsPanel sessionId={sessionId} />

      {!running && !showReview && <ReviewGroupsPanel sessionId={sessionId} />}

      {loading ? (
        <Skeleton className="h-64 w-full" />
      ) : showReview ? (
        <>
          {running ? (
            <p role="status">
              Việc chấm vẫn chạy trên máy chủ.{' '}
              <Link href={listHref} className="font-semibold underline underline-offset-2">
                Quay lại tiến độ chấm
              </Link>
            </p>
          ) : (
            <p>
              <Link href={listHref} className="font-semibold underline underline-offset-2">
                Quay lại danh sách bài
              </Link>
            </p>
          )}
          <PreparePanel mode="review" sessionId={sessionId} session={session} />
        </>
      ) : running ? (
        <>
          <RunningPanel
            progress={progress.data}
            progressError={progress.isError ? progress.error : null}
            lastReadAt={progress.dataUpdatedAt || null}
            onRetry={() => void progress.refetch()}
            results={list}
            online={online}
          />
          {list.length > 0 && table}
        </>
      ) : list.length === 0 || allUngradable ? (
        <>
          <PreparePanel mode="edit" sessionId={sessionId} session={session} allUngradable={allUngradable} />
          {allUngradable && table}
        </>
      ) : (
        <>
          <OverviewBar counts={counts} />
          <LeverageLine leverage={leverageOf(needsYou)} rulesHref={rulesLink} />
          <BulkAcceptEssays sessionId={sessionId} results={list} />

          {/* Thanh chuyển 3 góc nhìn: Danh sách bài | Ma trận Ca kiểm thử × Sinh viên | Đối chiếu điểm chấm ↔ Kiểm thử */}
          <div
            role="tablist"
            aria-label="Góc nhìn phiên chấm điểm"
            className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-surface p-1.5 shadow-sm"
          >
            <button
              type="button"
              role="tab"
              aria-selected={sessionViewTab === 'list'}
              onClick={() => setSessionViewTab('list')}
              className={`rounded-lg px-3.5 py-2 text-small font-semibold transition-colors ${
                sessionViewTab === 'list'
                  ? 'bg-accent-subtle text-accent-strong'
                  : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'
              }`}
            >
              Danh sách bài ({list.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sessionViewTab === 'matrix'}
              onClick={() => setSessionViewTab('matrix')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-small font-semibold transition-colors ${
                sessionViewTab === 'matrix'
                  ? 'bg-accent-subtle text-accent-strong'
                  : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'
              }`}
            >
              <span>Ma trận Ca kiểm thử × Sinh viên</span>
              {(evidenceMatrix.data?.anomalies.length ?? 0) > 0 && (
                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-900">
                  {evidenceMatrix.data!.anomalies.length} bất thường
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sessionViewTab === 'reconcile'}
              onClick={() => setSessionViewTab('reconcile')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-small font-semibold transition-colors ${
                sessionViewTab === 'reconcile'
                  ? 'bg-accent-subtle text-accent-strong'
                  : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'
              }`}
            >
              <span>Đối chiếu điểm chấm ↔ Kiểm thử</span>
              {(reconciliation.data?.counts.mismatched ?? 0) > 0 && (
                <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[11px] font-bold text-rose-800">
                  {reconciliation.data!.counts.mismatched} cần rà soát
                </span>
              )}
            </button>
          </div>

          {sessionViewTab === 'list' && table}
          {sessionViewTab === 'matrix' &&
            (evidenceMatrix.isLoading ? (
              <Skeleton className="h-72 w-full" />
            ) : evidenceMatrix.data ? (
              <TestEvidenceMatrix
                sessionId={sessionId}
                matrix={evidenceMatrix.data}
                togglingCase={toggleFlag.isPending ? (toggleFlag.variables?.caseName ?? null) : null}
                onToggleFlag={(caseName, reason) => toggleFlag.mutate({ caseName, reason })}
              />
            ) : (
              <Alert variant="destructive">
                <AlertDescription>Không tải được ma trận kiểm thử của phiên này.</AlertDescription>
              </Alert>
            ))}
          {sessionViewTab === 'reconcile' &&
            (reconciliation.isLoading ? (
              <Skeleton className="h-72 w-full" />
            ) : reconciliation.data ? (
              <GradingReconciliationView
                sessionId={sessionId}
                data={reconciliation.data}
                excludeFlagged={excludeFlagged}
                onToggleExcludeFlagged={setExcludeFlagged}
                savingResultId={saveDecision.isPending ? (saveDecision.variables?.resultId ?? null) : null}
                onDecide={(resultId, decision) => saveDecision.mutate({ resultId, decision })}
              />
            ) : (
              <Alert variant="destructive">
                <AlertDescription>Không tải được bảng đối chiếu điểm chấm và kết quả kiểm thử.</AlertDescription>
              </Alert>
            ))}
        </>
      )}
    </div>
  );
}
