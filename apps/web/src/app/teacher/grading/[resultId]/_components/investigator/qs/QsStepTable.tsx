'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { StructuredRunTests, ToolCallView } from '@/lib/api/grading';
import { CallEvidence } from '../ErrorEvidence';
import {
  CHALLENGE_LABEL,
  CLAIMED_TEXT,
  EVIDENCE_LABEL,
  REJECT_CAUSE,
  RESULT_LABEL,
  evidenceCaseOf,
  pointsText,
  type QsEvidenceCase,
} from './qs-labels';
import type { QsApproachView, QsStepView } from './qs-view';

const EVIDENCE_HOW: Record<QsEvidenceCase, string> = {
  executed: 'Bạn kiểm: đối chiếu kết quả chạy và đầu ra ở trên với bài nộp.',
  static:
    'Bạn kiểm: mở bài nộp, đọc đúng các dòng mà nhận định nêu. Đầu ra các lượt “Đọc file” ở trên là phần file hệ thống đã đọc; nếu có dòng “còn tiếp” hoặc “đã cắt” thì phần đó chưa được xem, và nếu bước chỉ dựa trên danh sách file thì cần mở bài nộp để đối chiếu.',
  cited_unscored: 'Bạn kiểm: đối chiếu các lượt ở trên với bài nộp. Nếu bạn thấy bước này đạt, mở bài nộp để kiểm rồi chấm tay.',
  none: 'Chưa có bằng chứng hợp lệ. Nếu bạn thấy bước này đạt, mở bài nộp để kiểm rồi chấm tay.',
};

const EVIDENCE_NOTE: Record<QsEvidenceCase, string> = {
  executed: 'Bước này dựa trên kết quả chạy.',
  static: 'Bước này chỉ dựa trên đọc file (nội dung hoặc danh sách file), chưa chạy thử. Nên đối chiếu với bài nộp.',
  cited_unscored: 'Các lượt bên dưới là lượt hệ thống dẫn. Bước này không có điểm nên chúng không được dùng để tính điểm.',
  none: 'Chưa có bằng chứng kèm theo; đây mới là nhận định của hệ thống.',
};

/** Bước chưa được xét không có nhận định nào, nên không nói "đây mới là nhận định của hệ thống". */
const UNMENTIONED_NOTE = 'Hệ thống không xét bước này nên không có bằng chứng.';

const CHALLENGE_TINT: Record<'confirmed' | 'refuted' | 'unverified', string> = {
  confirmed: 'bg-success-subtle',
  refuted: 'bg-danger-subtle',
  unverified: 'bg-warning-subtle',
};

const callNumber = (id: string) => id.replace('tc-', '');
/** Lượt của lần chấm chính mang mã `tc-N`; lượt của lần kiểm tra lại mang thêm tiền tố (`tinh_dung-tc-N`). */
const isRunId = (id: string) => /^tc-\d+$/.test(id);

/**
 * Danh sách bước của một cách giải dạng accordion (spec B §5.10). Mỗi bước: số, mô tả, nhãn kết quả bằng chữ,
 * điểm đạt trên tối đa, chip loại bằng chứng và cờ "Nên xem kỹ". Thân bước: nhận định của hệ thống, bằng chứng
 * (dùng chung thẻ lượt với bảng lỗi, có chữ "#N" thay vì neo), khối phản biện và dòng "Bạn kiểm".
 */
export function QsStepTable({
  approach,
  calls,
  structuredResults,
  focus,
  onOpenSubmission,
}: {
  approach: QsApproachView;
  calls: ToolCallView[];
  structuredResults?: Record<string, { kind: string } | StructuredRunTests>;
  /** Yêu cầu mở và cuộn tới một bước (từ "Xem bằng chứng bước N" ở thẻ điểm). `nonce` đổi mỗi lần bấm. */
  focus: { index: number; nonce: number } | null;
  onOpenSubmission: () => void;
}) {
  const uid = useId();
  const steps = approach.steps;
  // Bước nên xem kỹ mở sẵn khi có gì để xem (có lượt hoặc bị loại); bước chưa xét không có lượt thì gập.
  const initiallyOpen = useMemo(
    () => new Set(steps.flatMap((s, i) => (s.attention && (s.toolCallIds.length > 0 || s.rejected !== null) ? [i] : []))),
    [steps],
  );
  const [open, setOpen] = useState<Set<number>>(initiallyOpen);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const attentionCount = steps.filter((s) => s.attention !== null).length;

  useEffect(() => {
    if (!focus) return;
    setOpen((prev) => new Set(prev).add(focus.index));
    const el = buttons.current[focus.index];
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
    el?.focus({ preventScroll: true });
  }, [focus]);

  const toggle = (index: number) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-caption text-muted-foreground tabular-nums">{`${steps.length} bước · ${attentionCount} nên xem kỹ`}</span>
        <span className="flex gap-3">
          <Button type="button" variant="link" className="h-auto min-h-8 p-0" onClick={() => setOpen(new Set(steps.map((_, i) => i)))}>
            Mở hết
          </Button>
          <Button type="button" variant="link" className="h-auto min-h-8 p-0" onClick={() => setOpen(new Set())}>
            Thu gọn hết
          </Button>
        </span>
      </div>

      {!approach.stepsKnown && <p className="text-caption text-warning-strong">Không tải được mô tả bước của cách này</p>}

      <ol className="flex flex-col gap-2">
        {steps.map((step, i) => {
          const isOpen = open.has(i);
          const bodyId = `${uid}-body-${i}`;
          const result = RESULT_LABEL[step.result];
          const evidence = EVIDENCE_LABEL[evidenceCaseOf(step)];
          return (
            <li
              key={step.stepKey}
              className={`rounded-lg border bg-surface ${step.attention ? 'border-warning' : 'border-border'}`}
            >
              <button
                ref={(el) => {
                  buttons.current[i] = el;
                }}
                type="button"
                aria-expanded={isOpen}
                aria-controls={bodyId}
                onClick={() => toggle(i)}
                className="flex min-h-[48px] w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg px-3 py-2.5 text-left hover:bg-surface-2"
              >
                <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-surface-2 text-caption font-semibold text-muted-foreground tabular-nums">
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1 basis-[220px] break-words text-small font-medium">
                  {step.description}
                  {step.attention && (
                    <span className="mt-1 flex">
                      <span className="inline-flex items-center gap-1 rounded-md bg-warning-subtle px-2 py-0.5 text-caption font-semibold text-warning-strong">
                        <TriangleAlert className="h-3.5 w-3.5 flex-none" aria-hidden="true" />
                        Nên xem kỹ: {step.attention}
                      </span>
                    </span>
                  )}
                </span>
                <span className={`rounded-md px-2 py-0.5 text-caption font-semibold ${result.className}`}>{result.text}</span>
                <span className="min-w-[52px] text-right text-small font-semibold tabular-nums">
                  {step.maxHundredths === null ? '-' : `${pointsText(step.earnedHundredths)} / ${pointsText(step.maxHundredths)}`}
                </span>
                <span className={`rounded-full px-2 py-0.5 text-caption font-semibold ${evidence.className}`}>{evidence.text}</span>
                <ChevronDown
                  className={`h-4 w-4 flex-none text-muted-foreground transition-transform motion-reduce:transition-none ${isOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>

              {/* Lớp `flex` đè lên thuộc tính `hidden` của trình duyệt, nên bước gập phải dùng lớp `hidden` của Tailwind
                  (jsdom không áp CSS, test chỉ khoá được tên lớp; lỗi này chỉ lộ ra khi chụp ảnh thật). */}
              <div
                id={bodyId}
                hidden={!isOpen}
                className={`${isOpen ? 'flex' : 'hidden'} flex-col gap-3 border-t border-border p-3 text-small`}
              >
                <StepBody step={step} calls={calls} structuredResults={structuredResults} onOpenSubmission={onOpenSubmission} />
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function StepBody({
  step,
  calls,
  structuredResults,
  onOpenSubmission,
}: {
  step: QsStepView;
  calls: ToolCallView[];
  structuredResults?: Record<string, { kind: string } | StructuredRunTests>;
  onOpenSubmission: () => void;
}) {
  const callOf = (id: string) => calls.find((c) => c.id === id);
  const missing = (id: string) => (
    <p key={`missing-${id}`} className="text-caption text-warning-strong">
      Hệ thống trích lượt #{callNumber(id)} làm căn cứ, nhưng hồ sơ chạy thật không có lượt này, nên không dùng làm bằng chứng.
    </p>
  );
  const evidenceCard = (id: string) => {
    const call = callOf(id);
    return call ? (
      <CallEvidence
        key={id}
        call={call}
        qs
        structured={call.structuredRef ? structuredResults?.[call.structuredRef] : undefined}
      />
    ) : (
      missing(id)
    );
  };
  // Lượt mà phản biện dẫn nhưng bước này không dẫn: hiện luôn thẻ trong khối phản biện.
  // Lượt do CHÍNH lần kiểm tra lại chạy (mã có tiền tố) không nằm trong hồ sơ chạy của lần chấm chính, nên không tra được thẻ;
  // máy chủ chỉ giữ mã của chúng. Chỉ mã `tc-N` mới tra được và mới được coi là "thiếu" khi không thấy.
  const challengeIds = step.challenge?.toolCallIds ?? [];
  const runIds = [...new Set(challengeIds.filter(isRunId))];
  // Máy chủ không lưu SỐ lượt lăng kính đã chạy, chỉ các mã nó dẫn: không đếm, chỉ nói có hay không.
  const hasOwnLensCalls = challengeIds.some((id) => !isRunId(id));
  const challengeOnly = runIds.filter((id) => !step.toolCallIds.includes(id));

  return (
    <>
      <div className="flex flex-col gap-1">
        <h3 className="section-label">Hệ thống nhận định</h3>
        {step.rejected !== null ? (
          <p>
            {step.claimedVerdict ? (
              <>
                Hệ thống ghi: <b>{CLAIMED_TEXT[step.claimedVerdict]}</b>, nhưng {REJECT_CAUSE[step.rejected]} nên bước này{' '}
                <b>không được tính</b> (0 điểm).
              </>
            ) : (
              <>
                Bước này <b>không được tính</b> (0 điểm) vì {REJECT_CAUSE[step.rejected]}.
              </>
            )}
            {step.note && <span className="mt-1 block text-muted-foreground">Lời hệ thống: “{step.note}”</span>}
          </p>
        ) : step.note ? (
          <p>{step.note}</p>
        ) : step.result === 'unmentioned' ? (
          <p>Hệ thống không nhận định bước này nên không có điểm. Nếu bạn thấy bước này đạt, mở bài nộp để kiểm rồi chấm tay.</p>
        ) : (
          <p>Hệ thống không ghi lý do bằng lời cho bước này. Xem bằng chứng bên dưới để tự đối chiếu.</p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex flex-col gap-1">
          <h3 className="section-label">Bằng chứng</h3>
          <p className="text-caption text-muted-foreground">
            {step.result === 'unmentioned' ? UNMENTIONED_NOTE : EVIDENCE_NOTE[evidenceCaseOf(step)]}
          </p>
        </div>
        {step.toolCallIds.map((id) => evidenceCard(id))}
      </div>

      {step.challenge && (
        <div className={`flex flex-col gap-1.5 rounded-md p-2.5 ${CHALLENGE_TINT[step.challenge.status]}`}>
          <p>
            <b>Hệ thống tự kiểm tra lại: “Bước này có đạt thật không?”</b>{' '}
            <span className={`rounded-md px-2 py-0.5 text-caption font-semibold ${CHALLENGE_LABEL[step.challenge.status].className}`}>
              {CHALLENGE_LABEL[step.challenge.status].text}
            </span>
          </p>
          {step.challenge.reason && <p className="text-muted-foreground">{step.challenge.reason}</p>}
          {runIds.length > 0 && (
            <p className="text-caption">Căn cứ {runIds.map((id) => `#${callNumber(id)}`).join(', ')}</p>
          )}
          {hasOwnLensCalls && (
            <p className="text-caption text-muted-foreground">
              Căn cứ riêng của lần kiểm tra lại là các lượt do chính nó chạy. Hệ thống không lưu nội dung các lượt này nên không xem lại được ở đây.
            </p>
          )}
          {challengeOnly.map((id) => evidenceCard(id))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-surface-2 p-2.5">
        <span className="min-w-0 flex-1 break-words text-caption">{EVIDENCE_HOW[evidenceCaseOf(step)]}</span>
        <Button type="button" variant="outline" size="sm" onClick={onOpenSubmission}>
          Mở bài nộp
        </Button>
      </div>
    </>
  );
}
