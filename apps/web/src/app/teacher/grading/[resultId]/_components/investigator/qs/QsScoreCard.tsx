'use client';

import { Button } from '@/components/ui/button';
import { formatVnPoints } from '@/lib/format';
import { CLAIMED_TEXT, REJECT_CAUSE, RESULT_LABEL, pointsText } from './qs-labels';
import type { QsApproachView, QsStepView, QsView } from './qs-view';

/** Lý do một bước mất điểm, bằng lời. Bước bị loại và bước chưa xét có lời riêng. */
function lossReason(step: QsStepView): string {
  if (step.result === 'rejected') {
    // Lý do theo đúng cách bước bị loại: không dẫn lượt nào ở trạng thái "Xong", hay dẫn tới một lượt không có thật.
    const cause = step.rejected ? REJECT_CAUSE[step.rejected] : null;
    if (step.claimedVerdict) {
      return `hệ thống ghi ${CLAIMED_TEXT[step.claimedVerdict]}${cause ? `, nhưng ${cause}` : ''} nên bước này không được tính.`;
    }
    return cause ? `bước này không được tính vì ${cause}.` : 'bước này không được tính.';
  }
  if (step.result === 'unmentioned') return 'hệ thống chưa xét bước này.';
  if (step.challenge?.status === 'refuted') return step.challenge.reason ?? 'phản biện bác bước này.';
  if (step.note) return step.note;
  return step.result === 'partially_met' ? 'chỉ đạt một phần.' : 'chưa đạt.';
}

/**
 * Thẻ "Điểm tạm tính" của hồ sơ rubric theo câu hỏi (mock-up v3, spec B §5.10): con số lớn, câu tóm tắt, ba mục
 * "Vì sao chấm theo cách …" (so điểm các cách), "Điểm từng bước" (biên lai) và "Quy về thang của câu".
 * Nhánh chấm tay thắng, và biên lai của hệ thống đi vào `<details>`.
 */
export function QsScoreCard({
  currentScore,
  currentScoreSource,
  view,
  caseFlagCodes,
  ungradableReason = null,
  onShowEvidence,
}: {
  currentScore: number | null;
  currentScoreSource: string;
  view: QsView;
  /** Mã cờ ca của hồ sơ (`breakdown.caseFlags`): chỉ dùng hai cờ sát điểm và chưa kiểm. */
  caseFlagCodes: string[];
  /** Có = điều tra chạy xong nhưng hệ thống từ chối công bố điểm (dưới sàn, §4.4). */
  ungradableReason?: string | null;
  /** Mở đúng bước ở khối "Cách giải và bằng chứng" (chỉ số từ 0). */
  onShowEvidence: (stepIndex: number) => void;
}) {
  const selected = view.approaches.find((a) => a.selected);
  if (!selected) return null;
  const manual = currentScoreSource === 'manual';
  // Dưới sàn không có con số: hiện "-" như thẻ điểm của bảng lỗi.
  const shownScore = ungradableReason && !manual ? null : currentScore;

  const earned = selected.earnedHundredths;
  const max = selected.maxHundredths;
  const scale = view.scaleMaxHundredths;
  const lost = max - earned;
  const lostCount = selected.steps.filter((s) => (s.lostHundredths ?? 0) > 0).length;
  const runnerUp = view.approaches.find((a) => !a.selected);
  const ambiguous = caseFlagCodes.includes('approach_ambiguous') && runnerUp !== undefined;
  const unverified = caseFlagCodes.includes('approach_unverified');

  const title = manual
    ? 'Điểm - do bạn chấm tay'
    : currentScoreSource === 'finalized'
      ? 'Điểm - đã chốt'
      : 'Điểm tạm tính';

  return (
    <section aria-label="Điểm của câu" className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h2 className="section-label">{title}</h2>
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-[40px] font-bold leading-none tracking-tight tabular-nums">{formatVnPoints(shownScore)}</span>
            <span className="text-body font-semibold text-muted-foreground tabular-nums">/ {pointsText(scale)} điểm câu</span>
          </div>
        </div>
        {!manual && (
          <span className="rounded-full bg-accent-subtle px-3 py-1 text-caption font-semibold text-accent-strong">
            Cách chọn: {selected.name}
          </span>
        )}
      </div>

      {manual && (
        <p className="text-small text-muted-foreground">Điểm này do bạn chấm, không theo công thức của hệ thống.</p>
      )}
      {ungradableReason && !manual && (
        <p className="text-small text-warning-strong">{ungradableReason}</p>
      )}

      {!manual && (
        <p className="text-small">
          Chấm theo cách <b>{selected.name}</b>: đạt <b className="tabular-nums">{pointsText(earned)}</b> trên{' '}
          <b className="tabular-nums">{pointsText(max)}</b> điểm của cách này.{' '}
          {lost === 0 ? (
            <>
              Đạt đủ cả <b>{selected.steps.length}</b> bước, không mất điểm nào.
            </>
          ) : (
            <>
              Mất <b className="tabular-nums">{pointsText(lost)}</b> điểm ở <b>{lostCount}</b> trong <b>{selected.steps.length}</b>{' '}
              bước. Bảng dưới cho thấy từng bước.
            </>
          )}
        </p>
      )}

      {manual && (
        <p className="rounded-md bg-surface-2 p-2 text-small">
          Hệ thống đã tính <b className="tabular-nums">{pointsText(view.scoreHundredths)}</b> điểm. Điểm đó <b>không còn hiệu lực</b>{' '}
          vì bạn đã chấm tay.
        </p>
      )}

      {manual ? (
        <details className="text-small">
          <summary className="cursor-pointer py-1 text-accent-strong">Xem hệ thống đã tính thế nào (chỉ để đối chiếu)</summary>
          <div className="mt-2">
            <Receipt selected={selected} onShowEvidence={onShowEvidence} />
          </div>
        </details>
      ) : (
        <>
          <section className="flex flex-col gap-2">
            <h3 className="section-label">1. Vì sao chấm theo cách {selected.name}</h3>
            <p className="text-small">
              {view.approaches.length > 1
                ? `Hệ thống đã kiểm tra ${view.approaches.length} cách giải và chọn cách có điểm đạt cao nhất. Điểm đó được tính từ nhận định của AI ở từng bước; bước bị loại vì bằng chứng không hợp lệ (lý do ghi ở từng bước) hoặc bị kiểm tra lại bác bỏ được coi là không đạt (0 điểm). Lời giải thích của AI về việc chọn cách không được dùng để chọn.`
                : 'Hệ thống chỉ kiểm tra một cách giải.'}
            </p>
            <ul className="flex flex-col gap-1.5">
              {view.approaches.map((a) => (
                <ComparisonRow key={a.key} approach={a} selectedEarned={earned} />
              ))}
            </ul>
            {ambiguous && runnerUp && (
              <p className="text-small text-warning-strong">
                Hai cách chỉ cách nhau {pointsText(earned - runnerUp.earnedHundredths)} điểm: cần bạn xem bài khớp cách nào ở khối
                “Cách giải và bằng chứng”.
              </p>
            )}
            {unverified && (
              <p className="text-small text-warning-strong">
                {view.unchecked.length > 0
                  ? `Còn ${view.unchecked.length} cách chưa được kiểm tra (${view.unchecked.map((u) => u.name).join(', ')}). Điểm này có thể thấp hơn thực tế.`
                  : 'Còn cách giải chưa được kiểm tra. Điểm này có thể thấp hơn thực tế.'}
              </p>
            )}
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="section-label">2. Điểm từng bước của cách {selected.name}</h3>
            <Receipt selected={selected} onShowEvidence={onShowEvidence} />
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="section-label">3. Quy về thang của câu</h3>
            <p className="rounded-md bg-surface-2 p-2 text-small">
              Điểm câu = điểm đạt ÷ tổng điểm cao nhất của rubric × điểm của câu = <b className="tabular-nums">{pointsText(earned)}</b> ÷{' '}
              <b className="tabular-nums">{pointsText(scale)}</b> × <b className="tabular-nums">{pointsText(view.problemPointsHundredths)}</b> ={' '}
              <b className="tabular-nums">{pointsText(view.scoreHundredths)}</b>.{' '}
              {max !== scale
                ? `Cách này tối đa ${pointsText(max)} điểm, nhưng thang chung lấy theo cách có tổng điểm cao nhất trong rubric (${pointsText(scale)}) để mọi cách giải được chấm trên cùng một thang.`
                : `${pointsText(scale)} là tổng điểm cao nhất trong rubric.`}
            </p>
          </section>
        </>
      )}
    </section>
  );
}

/** Một dòng so điểm: cách, điểm đạt trên tối đa, và vì sao không được chọn. */
function ComparisonRow({ approach, selectedEarned }: { approach: QsApproachView; selectedEarned: number }) {
  const tail = approach.selected
    ? 'Được chấm: điểm cao nhất'
    : approach.earnedHundredths === selectedEarned
      ? 'Bằng điểm, xếp sau theo thứ tự rubric'
      : `Thấp hơn ${pointsText(selectedEarned - approach.earnedHundredths)} điểm`;
  const ratio = approach.maxHundredths > 0
    ? Math.max(0, Math.min(100, (approach.earnedHundredths / approach.maxHundredths) * 100))
    : 0;
  return (
    <li
      className={`flex flex-col gap-1.5 rounded-lg border px-3.5 py-2.5 text-small ${
        approach.selected ? 'border-primary/50 bg-primary-subtle' : 'border-border bg-surface-2/50'
      }`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <b className="min-w-0 break-words">{approach.name}</b>
        <span className="font-semibold tabular-nums">
          {pointsText(approach.earnedHundredths)} / {pointsText(approach.maxHundredths)}
        </span>
        <span className="ml-auto text-caption text-muted-foreground">{tail}</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
        <div
          className={`h-full rounded-full ${approach.selected ? 'bg-primary' : 'bg-muted-foreground/50'}`}
          style={{ width: `${ratio}%` }}
        />
      </div>
    </li>
  );
}

/** Biên lai điểm từng bước của cách được chấm; bước mất điểm nêu lý do và nhảy tới bằng chứng. */
function Receipt({ selected, onShowEvidence }: { selected: QsApproachView; onShowEvidence: (stepIndex: number) => void }) {
  return (
    <ul className="overflow-hidden rounded-md border border-border text-small" aria-label="Điểm từng bước">
      {selected.steps.map((step, i) => {
        const lostHere = (step.lostHundredths ?? 0) > 0;
        const hasEvidence = step.toolCallIds.length > 0 || step.rejected !== null;
        const label = RESULT_LABEL[step.result];
        return (
          <li
            key={step.stepKey}
            className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 ${lostHere ? 'bg-warning-subtle' : ''} ${i > 0 ? 'border-t border-border' : ''}`}
          >
            <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-surface-2 text-caption font-semibold text-muted-foreground tabular-nums">
              {i + 1}
            </span>
            <span className="min-w-0 flex-1 basis-[calc(100%-2.5rem)] break-words sm:basis-[200px]">{step.description}</span>
            <span className={`rounded-md px-2 py-0.5 text-caption font-semibold ${label.className}`}>{label.text}</span>
            <span className="min-w-[52px] text-right font-semibold tabular-nums">
              {pointsText(step.earnedHundredths)} / {pointsText(step.maxHundredths)}
            </span>
            {lostHere && (
              <div className="w-full min-w-0 break-words pl-9 text-small">
                Mất <b className="tabular-nums">{pointsText(step.lostHundredths)}</b> điểm: {lossReason(step)}
                {hasEvidence && (
                  <Button
                    type="button"
                    variant="link"
                    className="ml-2 h-auto min-h-8 p-0"
                    onClick={() => onShowEvidence(i)}
                  >
                    Xem bằng chứng bước {i + 1}
                  </Button>
                )}
              </div>
            )}
          </li>
        );
      })}
      <li className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-surface-2 px-3 py-2 font-semibold">
        <span>Cộng các bước</span>
        <span className="tabular-nums">
          {pointsText(selected.earnedHundredths)} / {pointsText(selected.maxHundredths)}
        </span>
      </li>
    </ul>
  );
}

