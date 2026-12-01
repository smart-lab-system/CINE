'use client';

import { useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import type { ReviewCriterion } from '@/lib/api/grading';
import { reducedMotionScrollBehavior, scrollIntoContainer } from './scroll-into-container';

/**
 * Một tiêu chí khi không có điểm AI để hiện (AI hỏng, hoặc môn chấm tay):
 * không verdict/trích dẫn/độ tin cậy từ model. Khác `CriterionCard`.
 */
export function ManualCriterionCard({
  index,
  description,
  maxPoints,
  draft,
  active,
  onActivate,
  onChange,
  badgeLabel = 'AI chưa chấm tiêu chí này',
}: {
  index: number;
  description: string;
  maxPoints: number;
  draft: ReviewCriterion;
  active: boolean;
  onActivate: () => void;
  onChange: (next: Partial<ReviewCriterion>) => void;
  /** Nhãn badge - môn chấm tay dùng câu khác. */
  badgeLabel?: string;
}) {
  const steps = Array.from(new Set([0, Math.round(maxPoints * 50) / 100, maxPoints]));
  const articleRef = useRef<HTMLElement>(null);
  const [typed, setTyped] = useState(String(draft.points));

  useEffect(() => {
    setTyped(String(draft.points));
  }, [draft.points]);

  useEffect(() => {
    if (!active || !articleRef.current) return;
    const container = articleRef.current.closest('[data-criteria-scroll]') as HTMLElement | null;
    if (!container) return;
    scrollIntoContainer(container, articleRef.current, reducedMotionScrollBehavior());
  }, [active]);

  function applyPoints(raw: number) {
    const capped = Math.min(maxPoints, Math.max(0, Math.round(raw * 100) / 100));
    onChange({
      points: capped,
      verdict: capped === maxPoints ? 'met' : capped === 0 ? 'not_met' : 'partially_met',
    });
  }

  return (
    <article
      ref={articleRef}
      data-active={active}
      data-index={index}
      className={[
        'shrink-0 overflow-hidden rounded-lg border bg-surface transition-[border-color,box-shadow] duration-200 ease-smooth',
        active ? 'border-primary/50 shadow-[0_0_0_3px_hsl(var(--primary)/0.12)]' : 'border-border',
      ].join(' ')}
    >
      <button
        type="button"
        onClick={onActivate}
        className="flex w-full items-start gap-3 border-l-[3px] border-l-warning px-4 py-3.5 text-left hover:bg-surface-2"
      >
        <span className="min-w-0">
          <span className="block text-body font-semibold">{description}</span>
          <span className="mt-0.5 block text-caption text-muted-foreground">
            Tối đa {maxPoints} điểm · bấm để xem bài làm
          </span>
        </span>
        <span className="ml-auto shrink-0 text-right">
          <b className="text-h2 tabular-nums">{draft.points}</b>
          <span className="text-caption text-muted-foreground"> / {maxPoints}</span>
        </span>
      </button>

      <div className="flex flex-col gap-3.5 px-4 pb-4">
        <Badge variant="warning">{badgeLabel}</Badge>

        <div className="flex flex-col gap-2">
          <span className="section-label">Chấm tay</span>
          <div className="flex flex-wrap items-center gap-2">
            {steps.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={draft.points === value}
                onClick={() => applyPoints(value)}
                className={[
                  'h-8 rounded-sm border px-3.5 text-small font-semibold tabular-nums transition-colors',
                  draft.points === value
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-surface hover:bg-surface-2',
                ].join(' ')}
              >
                {value}
              </button>
            ))}
            <label className="flex items-center gap-1.5 text-caption text-muted-foreground">
              <span className="sr-only">Điểm tự nhập</span>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                max={maxPoints}
                step="0.25"
                value={typed}
                aria-label={`Điểm tiêu chí ${index + 1}, tối đa ${maxPoints}`}
                onChange={(e) => setTyped(e.target.value)}
                onBlur={() => {
                  const n = Number(typed.replace(',', '.'));
                  if (Number.isFinite(n)) applyPoints(n);
                  else setTyped(String(draft.points));
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                }}
                className="h-8 w-20 rounded-sm border border-border bg-surface px-2 text-small font-semibold tabular-nums"
              />
              <span>/ {maxPoints}</span>
            </label>
          </div>
        </div>
      </div>
    </article>
  );
}
