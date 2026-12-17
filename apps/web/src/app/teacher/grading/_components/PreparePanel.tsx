'use client';

import { useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useConfirmBlueprint, useExamSessionDetail } from '@/hooks/useExamSession';
import { useAttachableRubrics, useGradingReadiness, useRubric, useRubrics, useStartGrading } from '@/hooks/useGrading';
import { useTeachingClasses } from '@/hooks/useTeaching';
import { useRubricOverview } from '@/hooks/useRubricErrors';
import { useTestBundles } from '@/hooks/useTestBundle';
import { preflightOf } from '@/lib/preflight';
import type { SessionOverviewItem } from '@/lib/api/submissions';
import { QsStructurePanels } from '@/app/teacher/rules/_components/QsStructurePanels';
import { isQsRubric } from '@/lib/qs-rubric-display';
import { DeliverableLanguages } from './DeliverableLanguages';
import { AiAgentSelectorCard } from './AiAgentSelectorCard';
import { PreflightColumn } from './PreflightColumn';
import { ReferenceForm } from './ReferenceForm';
import { RubricRow } from './RubricRow';
import { TestBundleCard } from './TestBundleCard';
import { TestBundleReview } from './TestBundleReview';

/**
 * Chuẩn bị chấm (spec §3.7) - khi phiên chưa có bài nào được chấm (hoặc mọi bài đều "không chấm được" và tài liệu
 * mở khoá lại). Thay `GradingReferenceDialog`, `SessionRubricCard` và nút bắt đầu cũ.
 *
 * Bắt đầu chấm KHOÁ tài liệu và rubric (server: `isGradingLocked`), nên nút chỉ bật khi không dòng nào của cột
 * "Trước khi bắt đầu" chặn - kể cả "còn thay đổi chưa lưu" - và khi bị chặn thì KHÔNG request nào được gửi
 * (T-UI-11). Server vẫn là bên quyết định: nếu nó từ chối, câu của nó hiện nguyên văn.
 */
export function PreparePanel({
  sessionId,
  session,
  allUngradable = false,
  mode = 'edit',
}: {
  sessionId: string;
  session: SessionOverviewItem;
  /** Mọi kết quả hiện có đều là "không chấm được" - màn này được mở lại để sửa thước rồi chấm lại. */
  allUngradable?: boolean;
  /** `review`: sau khi đã bắt đầu chấm - chỉ đọc, không nút bắt đầu. */
  mode?: 'edit' | 'review';
}) {
  const classes = useTeachingClasses();
  const courseId = classes.data?.find((item) => item.id === session.classId)?.courseId ?? null;
  const ownRubrics = useRubrics();
  const sharedRubrics = useAttachableRubrics(courseId);
  const rubricList = courseId ? sharedRubrics : ownRubrics;
  const listed = session.rubricId ? rubricList.data?.find((item) => item.id === session.rubricId) : undefined;
  const fetched = useRubric(session.rubricId && !rubricList.isLoading && !listed ? session.rubricId : undefined);
  const rubric = listed ?? fetched.data;
  const readiness = useGradingReadiness(sessionId);
  const detail = useExamSessionDetail(sessionId);
  const overviews = useRubricOverview();
  const bundles = useTestBundles(sessionId);
  const start = useStartGrading(sessionId);
  const confirmBlueprint = useConfirmBlueprint(sessionId);
  const [dirty, setDirty] = useState(false);

  const board = rubric ? overviews.data?.find((o) => o.rubricName === rubric.name) : undefined;

  const deliverables = detail.data?.requiredDeliverables ?? [];
  const needsBlueprint = deliverables.length > 1;
  const blueprintConfirmed = Boolean(detail.data?.blueprintConfirmedAt) || confirmBlueprint.isSuccess === true;
  const hasCode = deliverables.some((d) => d.deliverableType === 'code_project');
  const bundleList = bundles.data ?? [];
  const review = mode === 'review';

  const usesAi = session.usesAiGrading !== false;
  const preflight = preflightOf({
    counts: {
      fullySubmitted: session.fullySubmittedCount,
      partial: session.partialCount,
      attendedNoSubmission: session.attendedNoSubmissionCount,
      neverAttended: session.neverAttendedCount,
    },
    hasRubricId: Boolean(session.rubricId),
    rubric,
    readiness: readiness.data,
    deliverables: deliverables.map((d) => ({ deliverableType: d.deliverableType, language: d.language, pipeline: d.pipeline })),
    bundle: {
      pinned: Boolean(detail.data?.testBundleId),
      total: bundleList.length,
      approved: bundleList.filter((b) => b.approvedAt).length,
    },
    board,
    dirty,
    blueprintConfirmed: needsBlueprint ? blueprintConfirmed : null,
    mode: review ? 'review' : 'prepare',
    usesAiGrading: usesAi,
    qsInvestigationEnabled: session.qsInvestigationEnabled === true,
  });

  return (
    <div className="flex flex-col gap-6">
      {!review && allUngradable && (
        <Alert variant="info" role="status">
          <AlertDescription>
            Mọi bài đều không chấm được. Bạn có thể sửa tài liệu chấm rồi chấm lại; nếu phiên chưa mở khoá cho việc
            đó, máy chủ sẽ nói lý do khi bạn lưu.
          </AlertDescription>
        </Alert>
      )}

      {review && (
        <Alert variant="info" role="status">
          <AlertDescription>
            Phiên đã bắt đầu chấm. Tài liệu chấm và rubric đã khoá - màn này chỉ để xem lại. Phiên thi này đã có bài
            mang điểm hoặc đang chấm.
          </AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
        <div className="flex flex-col gap-5">
          <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
            <div className="flex items-center gap-2.5 border-b border-border bg-surface-2 px-4 py-2.5">
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-caption font-bold text-accent-strong">1</span>
              <span className="text-small font-semibold text-foreground">Thang chấm (Rubric)</span>
            </div>
            <div className="p-4">
              <RubricRow sessionId={sessionId} rubricId={session.rubricId} readOnly={review} courseId={courseId} />
            </div>
          </div>

          {isQsRubric(rubric) && (rubric?.approaches?.length ?? 0) > 0 ? (
            <section
              aria-label="Cấu trúc cách giải"
              className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-sm"
            >
              <div>
                <h2 className="text-h3">Cách giải (QS)</h2>
                <p className="text-caption text-muted-foreground">
                  Checklist theo cách giải. Khi chấm, AI gán đúng một cách giải rồi chỉ lấy điểm các bước của cách đó.
                </p>
              </div>
              <QsStructurePanels approaches={rubric!.approaches!} />
            </section>
          ) : null}

          <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
            <div className="flex items-center gap-2.5 border-b border-border bg-surface-2 px-4 py-2.5">
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-caption font-bold text-accent-strong">2</span>
              <span className="text-small font-semibold text-foreground">Đề bài &amp; Đáp án mẫu</span>
            </div>
            <div className="p-4">
              <ReferenceForm
                sessionId={sessionId}
                readiness={readiness.data}
                onDirtyChange={setDirty}
                hasPinnedBundle={Boolean(detail.data?.testBundleId)}
                readOnly={review}
              />
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
            <div className="flex items-center gap-2.5 border-b border-border bg-surface-2 px-4 py-2.5">
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-caption font-bold text-accent-strong">3</span>
              <span className="text-small font-semibold text-foreground">Bài nộp &amp; Ngôn ngữ thực thi</span>
            </div>
            <div className="p-4">
              <DeliverableLanguages sessionId={sessionId} deliverables={deliverables} hasResults={allUngradable} readOnly={review} />
            </div>
          </div>

          {usesAi && (
            <AiAgentSelectorCard
              sessionId={sessionId}
              aiAgentId={detail.data?.aiAgentId ?? null}
              readOnly={review}
            />
          )}

          {hasCode && (
            <section aria-label="Gói test" className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
              <div className="flex items-center gap-2.5 border-b border-border bg-surface-2 px-4 py-2.5">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-caption font-bold text-accent-strong">4</span>
                <span className="text-small font-semibold text-foreground">Gói test tự động</span>
              </div>
              <div className="p-4">
                {review ? (
                  <TestBundleReview sessionId={sessionId} pinnedBundleId={detail.data?.testBundleId ?? null} />
                ) : (
                  <TestBundleCard sessionId={sessionId} pinnedBundleId={detail.data?.testBundleId ?? null} />
                )}
              </div>
            </section>
          )}
        </div>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-6">
          <PreflightColumn rows={preflight.rows} label={review ? 'Đã dùng để chấm' : 'Trước khi bắt đầu'} />

          {!review && <div className="flex flex-col gap-3 rounded-xl border border-accent/40 bg-surface p-4 shadow-sm">
            {needsBlueprint && !blueprintConfirmed && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={dirty}
                  loading={confirmBlueprint.isPending}
                  onClick={() => confirmBlueprint.mutate()}
                >
                  Xác nhận đề cương
                </Button>
                <p className="text-caption text-muted-foreground">
                  Phiên có {deliverables.length} file bắt buộc. Đã chọn đề và đáp án mẫu vẫn chưa xác nhận đề
                  cương - đáp án mẫu phải đã lưu, rồi bấm nút này trước khi bắt đầu chấm.
                </p>
                {confirmBlueprint.isError && (
                  <Alert variant="destructive">
                    <AlertDescription>{confirmBlueprint.error.message}</AlertDescription>
                  </Alert>
                )}
              </>
            )}
            <Button
              type="button"
              disabled={!preflight.canStart}
              loading={start.isPending}
              onClick={() => start.mutate()}
            >
              {usesAi
                ? preflight.collected > 0
                  ? `Bắt đầu chấm ${preflight.collected} bài`
                  : 'Bắt đầu chấm'
                : preflight.collected > 0
                  ? `Bắt đầu chấm thủ công ${preflight.collected} bài`
                  : 'Bắt đầu chấm thủ công'}
            </Button>
            {!preflight.canStart && (
              <p data-testid="start-reason" className="text-caption font-medium text-danger-strong">
                {preflight.reason}
              </p>
            )}
            <p className="text-caption text-muted-foreground">
              {usesAi
                ? 'Từ lúc bấm, tài liệu chấm và rubric khoá lại; đóng trang không dừng việc chấm - nó chạy tiếp trên máy chủ.'
                : 'Từ lúc bấm, tài liệu chấm và rubric khoá lại. Môn này không dùng AI - mở từng bài để nhập điểm theo rubric.'}
            </p>
            {start.isSuccess && (
              <Alert variant="success" role="status">
                <AlertDescription>
                  {start.data.mode === 'manual' || (!usesAi && start.data.queued === 0)
                    ? `Đã mở chấm thủ công ${preflight.collected} bài (rubric phiên bản ${start.data.rubricVersion})${
                        start.data.alreadyGraded > 0
                          ? `; bỏ qua ${start.data.alreadyGraded} bài đã có kết quả trước đó.`
                          : '.'
                      }`
                    : `Đã xếp ${start.data.queued} bài vào danh sách chờ chấm (rubric phiên bản ${start.data.rubricVersion})${
                        start.data.alreadyGraded > 0
                          ? `; bỏ qua ${start.data.alreadyGraded} bài đã chấm trước đó.`
                          : '.'
                      }`}
                </AlertDescription>
              </Alert>
            )}
            {start.isError && (
              <Alert variant="destructive">
                <AlertDescription>{start.error.message}</AlertDescription>
              </Alert>
            )}
          </div>}
        </aside>
      </div>
    </div>
  );
}
