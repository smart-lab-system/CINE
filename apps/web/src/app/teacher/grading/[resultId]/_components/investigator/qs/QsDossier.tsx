'use client';

import { useId, useMemo, useState } from 'react';
import {
  SubmissionPreviewModal,
  type SubmissionPreviewItem,
} from '@/components/submissions/SubmissionPreviewModal';
import { getSubmissionDownload } from '@/lib/api/audit';
import type { QsBreakdown, ResultDetail, ResultDetailQs } from '@/lib/api/grading';
import { CallEvidence } from '../ErrorEvidence';
import { ChallengeNotes } from '../ChallengeNotes';
import { CoverageSection } from '../CoverageSection';
import { DecisionBlock } from '../DecisionBlock';
import { QsApproachPanel, qsPanelId, qsTabId } from './QsApproachPanel';
import { QsRejectedList } from './QsRejectedList';
import { QsScoreCard } from './QsScoreCard';
import { QsStepTable } from './QsStepTable';
import { rejectedItemsOf } from './qs-rejected';
import { buildQsView, type RubricApproachLite } from './qs-view';

/**
 * Ráp trang hồ sơ của bài rubric theo câu hỏi (spec B §5.10, mock-up đã duyệt). Cột trái: thẻ điểm, khối "Cách giải
 * và bằng chứng", ghi chú phản biện. Cột phải (dính ở lg): quyết định của giảng viên và phạm vi đã kiểm.
 * Banner cờ và hộp chấm tay do `InvestigatorDossier` giữ; trang này không dựng thêm hộp nào.
 */
export function QsDossier({
  sessionId,
  resultId,
  studentMssv,
  studentName,
  detail,
  qs,
  breakdownQs,
  rubric,
  paused,
  onOpenManualScore,
}: {
  sessionId: string;
  resultId: string;
  studentMssv: string;
  studentName: string;
  detail: ResultDetail;
  qs: ResultDetailQs;
  breakdownQs: QsBreakdown;
  /** Các cách của rubric ghim cho phiên; `undefined` khi chưa tải được. */
  rubric: RubricApproachLite[] | undefined;
  paused: boolean;
  onOpenManualScore: () => void;
}) {
  const uid = useId();
  const view = useMemo(() => buildQsView({ qs, breakdown: breakdownQs, rubric }), [qs, breakdownQs, rubric]);
  const rejectedItems = useMemo(
    () => rejectedItemsOf(qs, rubric, breakdownQs.selectedApproachKey),
    [qs, rubric, breakdownQs.selectedApproachKey],
  );
  const [active, setActive] = useState(view.selectedKey);
  const [focus, setFocus] = useState<{ key: string; index: number; nonce: number } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  const previewItems = useMemo<SubmissionPreviewItem[]>(
    () => [
      {
        id: resultId,
        resultId,
        studentMssv,
        studentName,
        resolveDownload: () => getSubmissionDownload(resultId),
      },
    ],
    [resultId, studentMssv, studentName],
  );

  const activeApproach = view.approaches.find((a) => a.key === active) ?? view.approaches.find((a) => a.selected);
  if (!activeApproach) return null;

  const calls = detail.investigation?.investigation.toolCalls ?? [];
  const structured = detail.investigation?.investigation.structuredResults;

  // Lượt không gắn với bước nào của cách đang hiện (kể cả lượt chỉ phản biện dẫn tới).
  const cited = new Set(
    activeApproach.steps.flatMap((s) => [...s.toolCallIds, ...(s.challenge?.toolCallIds ?? [])]),
  );
  const otherCalls = calls.filter((c) => !cited.has(c.id));

  const selectApproach = (key: string) => {
    setActive(key);
    setFocus(null);
  };
  // "Xem bằng chứng bước N" luôn nhảy vào cách được chấm.
  const showEvidence = (index: number) => {
    setActive(view.selectedKey);
    setFocus((prev) => ({ key: view.selectedKey, index, nonce: (prev?.nonce ?? 0) + 1 }));
  };

  return (
    // `grid-cols-1` (= minmax(0,1fr)) cả ở màn hẹp: cột mặc định là `auto` nên một dòng diff dài làm cả trang tràn ngang.
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="order-1 flex flex-col gap-4 lg:order-none lg:col-start-1 lg:row-start-1">
        <QsScoreCard
          currentScore={detail.currentScore}
          currentScoreSource={detail.currentScoreSource}
          view={view}
          caseFlagCodes={(detail.breakdown?.caseFlags ?? []).map((f) => f.code)}
          ungradableReason={detail.breakdown?.ungradable?.reason ?? null}
          onShowEvidence={showEvidence}
        />
      </div>

      <div className="contents lg:sticky lg:top-4 lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:flex lg:flex-col lg:gap-4 lg:self-start">
        <DecisionBlock
          sessionId={sessionId}
          resultId={resultId}
          status={detail.status}
          currentScore={detail.currentScore}
          confidence={detail.breakdown?.confidence ?? null}
          paused={paused}
          qs
          className="order-2 lg:order-none"
          onOpenManualScore={onOpenManualScore}
        />
        <div className="order-4 flex flex-col gap-4 lg:order-none">
          {detail.investigation && <CoverageSection investigation={detail.investigation} />}
        </div>
      </div>

      <div className="order-3 flex flex-col gap-4 lg:order-none lg:col-start-1 lg:row-start-2">
        <section
          aria-labelledby={`${uid}-evidence`}
          className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5 shadow-sm"
        >
          <h2 id={`${uid}-evidence`} className="section-label">
            Cách giải và bằng chứng
          </h2>
          <p className="text-small text-muted-foreground">
            Mở từng bước để xem hệ thống dựa vào đâu. Bước có nhãn “Nên xem kỹ” là chỗ nên đối chiếu với bài nộp trước.
          </p>
          <QsApproachPanel view={view} activeKey={activeApproach.key} onSelect={selectApproach} idPrefix={uid} />
          <div role="tabpanel" id={qsPanelId(uid)} aria-labelledby={qsTabId(uid, activeApproach.key)}>
            <QsStepTable
              key={activeApproach.key}
              approach={activeApproach}
              calls={calls}
              structuredResults={structured}
              focus={focus && focus.key === activeApproach.key ? focus : null}
              onOpenSubmission={() => setPreviewOpen(true)}
            />
          </div>
          <QsRejectedList items={rejectedItems} />
          {otherCalls.length > 0 && (
            <details className="border-t border-border pt-2">
              <summary className="min-h-[32px] cursor-pointer py-1.5 text-small font-semibold">
                {`Các lượt kiểm tra khác (${otherCalls.length}): không gắn với bước nào của cách giải này`}
              </summary>
              <div className="mt-2 flex flex-col gap-2">
                {otherCalls.map((call) => (
                  <CallEvidence
                    key={call.id}
                    call={call}
                    qs
                    structured={call.structuredRef ? structured?.[call.structuredRef] : undefined}
                  />
                ))}
              </div>
            </details>
          )}
        </section>
        <ChallengeNotes notes={detail.challengeNotes} qs />
      </div>

      <SubmissionPreviewModal open={previewOpen} onOpenChange={setPreviewOpen} items={previewItems} activeIndex={0} />
    </div>
  );
}
