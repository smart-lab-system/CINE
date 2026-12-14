'use client';

import { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { ReviewCriterion } from '@/lib/api/grading';
import { hueFor } from './AnswerPane';

/**
 * Một tiêu chí khi không có điểm AI để hiện (AI hỏng, hoặc môn chấm thủ công):
 * không verdict/trích dẫn/độ tin cậy từ model. Khác `CriterionCard`.
 */
export function ManualCriterionCard({
  index,
  description,
  maxPoints,
  draft,
  active,
  onActivate,
  onSelectTitle,
  onChange,
  badgeLabel = 'AI chưa chấm tiêu chí này',
}: {
  index: number;
  description: string;
  maxPoints: number;
  draft: ReviewCriterion;
  active: boolean;
  /** Mũi tên: mở / thu gọn. */
  onActivate: () => void;
  /** Tiêu đề: nhảy tới highlight trong bài làm (nếu có). */
  onSelectTitle?: () => void;
  onChange: (next: Partial<ReviewCriterion>) => void;
  /** Nhãn badge - môn chấm thủ công dùng câu khác. */
  badgeLabel?: string;
}) {
  const steps = Array.from(new Set([0, Math.round(maxPoints * 50) / 100, maxPoints]));
  const [typed, setTyped] = useState(String(draft.points));

  useEffect(() => {
    setTyped(String(draft.points));
  }, [draft.points]);

  function applyPoints(raw: number) {
    const capped = Math.min(maxPoints, Math.max(0, Math.round(raw * 100) / 100));
    onChange({
      points: capped,
      verdict: capped === maxPoints ? 'met' : capped === 0 ? 'not_met' : 'partially_met',
    });
  }

  return (
    <article
      data-active={active}
      data-criterion-card={draft.criterionId}
      data-index={index}
      className={[
        'shrink-0 overflow-hidden rounded-lg border bg-surface transition-[border-color,box-shadow] duration-200 ease-smooth',
        active ? 'border-primary/50 shadow-[0_0_0_3px_hsl(var(--primary)/0.12)]' : 'border-border',
      ].join(' ')}
    >
      <div
        style={{ borderLeftColor: hueFor(index) }}
        className="flex w-full items-start gap-3 border-l-[3px] px-4 py-3.5"
      >
        <div className="min-w-0 flex-1">
          {onSelectTitle ? (
            <button
              type="button"
              onClick={onSelectTitle}
              className="block w-full text-left text-body font-semibold hover:underline"
            >
              {description}
            </button>
          ) : (
            <p className="text-body font-semibold">{description}</p>
          )}
          {!active && (
            <span className="mt-1.5 inline-flex">
              <Badge variant="warning">{badgeLabel}</Badge>
            </span>
          )}
        </div>
        <div className="ml-auto flex shrink-0 items-start gap-2">
          <span className="text-right">
            <b className="text-h2 tabular-nums">{draft.points}</b>
            <span className="text-caption text-muted-foreground"> / {maxPoints}</span>
          </span>
          <button
            type="button"
            aria-expanded={active}
            aria-label={active ? `Thu gọn: ${description}` : `Mở rộng: ${description}`}
            onClick={onActivate}
            className="rounded-sm p-1 text-muted-foreground hover:bg-surface-2 hover:text-foreground"
          >
            <ChevronDown
              aria-hidden="true"
              className={[
                'h-4 w-4 transition-transform duration-200',
                active ? 'rotate-180' : '',
              ].join(' ')}
            />
          </button>
        </div>
      </div>

      {active && (
        <div className="flex flex-col gap-3.5 px-4 pb-4">
          <Badge variant="warning">{badgeLabel}</Badge>

          <div className="flex flex-col gap-2">
            <span className="section-label">Chấm thủ công</span>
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
      )}
    </article>
  );
}
