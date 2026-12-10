'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import {
  useGradingProgress,
  useGradingResults,
} from '@/hooks/useGrading';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useRulesLink } from '@/hooks/useRulesLink';
import { useSessionOverview } from '@/hooks/useSubmissionOverview';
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
  const progress = useGradingProgress(sessionId);
  const online = useOnlineStatus();
  const rulesLink = useRulesLink(session.rubricId);
  const [filter, setFilter] = useState<ResultsFilter>(() => (isFilter(initialState) ? initialState : 'all'));

  const list = results.data ?? [];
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
      />
      <RulerOriginNote sessionId={sessionId} />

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
          {table}
        </>
      )}
    </div>
  );
}
