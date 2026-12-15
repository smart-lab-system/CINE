'use client';

import { useState } from 'react';
import { ChevronDown, ShieldQuestion } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { pointsForVerdict } from '@/lib/grading-triage';
import type { AdvocateOpinion } from '@/lib/api/grading';
import { GRADING_TOP_PANEL } from './AnswerPane';

const VERDICT_LABEL = {
  met: 'Đạt',
  partially_met: 'Đạt một phần',
  not_met: 'Chưa đạt',
} as const;

export type AdvocateSuggestionApply = {
  criterionId: string;
  suggestedVerdict: 'met' | 'partially_met' | 'not_met';
  maxPoints: number;
  /** Nhãn ngắn trên nút (mô tả tiêu chí đã cắt). */
  label?: string;
};

/**
 * Phản biện bài làm (cấp BÀI, hiện một lần, thu gọn được).
 *
 * Khối này nêu Ý KIẾN cả bài, không bao giờ nêu điểm. Mỗi nút "theo phản
 * biện" là do GIẢNG VIÊN bấm; nó chỉ đặt sẵn điểm quy từ verdict kiến nghị
 * cho đúng một tiêu chí.
 */
export function AdvocatePanel({
  opinion,
  suggestions,
  hasQuestion,
  onApply,
  expanded: expandedProp,
  onExpandedChange,
}: {
  opinion: AdvocateOpinion | null;
  /** Kiến nghị đã khớp rubric + maxPoints - page lọc từ suggestedVerdicts. */
  suggestions: AdvocateSuggestionApply[];
  hasQuestion: boolean;
  onApply: (
    criterionId: string,
    next: { verdict: 'met' | 'partially_met' | 'not_met'; points: number },
  ) => void;
  /** Đồng bộ với Ghi chú trên page - controlled. */
  expanded?: boolean;
  onExpandedChange?: (next: boolean) => void;
}) {
  // Mặc định thu gọn. Page truyền controlled để mở/đóng cùng hàng Ghi chú.
  const [uncontrolled, setUncontrolled] = useState(false);
  const controlled = expandedProp !== undefined;
  const expanded = controlled ? expandedProp : uncontrolled;
  function setExpanded(next: boolean) {
    if (!controlled) setUncontrolled(next);
    onExpandedChange?.(next);
  }

  if (!opinion) {
    // KHÔNG render một khối rỗng. `null` nghĩa là cổng không kích hoạt, và
    // lý do phổ biến nhất là phiên chưa có đề bài - thứ giảng viên sửa được
    // trong hai phút nếu có ai nói cho họ biết.
    return (
      <p className="border-l-2 border-border pl-2.5 text-caption leading-relaxed text-muted-foreground">
        {hasQuestion
          ? 'Phản biện bài làm không chạy - chỉ chạy khi lượt chấm kết luận chưa đạt.'
          : 'Phiên này chưa có đề bài nên phần phản biện không chạy.'}
      </p>
    );
  }

  return (
    <section
      className={[
        'overflow-hidden rounded-lg border border-info/45 bg-info-subtle',
        expanded ? GRADING_TOP_PANEL : '',
      ].join(' ')}
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        className={[
          'flex w-full shrink-0 items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-info/10',
          expanded ? 'border-b border-info/30' : '',
        ].join(' ')}
      >
        <span className="flex min-w-0 items-center gap-2">
          <ShieldQuestion className="h-3.5 w-3.5 shrink-0 text-info-strong" aria-hidden="true" />
          <span className="text-small font-semibold text-info-strong">Phản biện bài làm</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {suggestions.length > 0 && (
            <Badge variant="info">{suggestions.length} kiến nghị tiêu chí</Badge>
          )}
          <ChevronDown
            aria-hidden="true"
            className={[
              'h-4 w-4 text-info-strong transition-transform duration-200',
              expanded ? 'rotate-180' : '',
            ].join(' ')}
          />
        </span>
      </button>

      {expanded && (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3 text-small leading-relaxed">
          <p className="text-justify">{opinion.reasoning}</p>

          {opinion.evidence.length > 0 && (
            <div className="flex flex-col gap-1.5">
              {opinion.evidence.map((quote, index) => (
                <pre
                  key={index}
                  className="m-0 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-r-sm border-l-[3px] border-info bg-surface-2 px-2.5 py-1.5 font-mono text-caption leading-relaxed"
                >
                  {`“${quote}”`}
                </pre>
              ))}
            </div>
          )}

          {suggestions.length > 0 && (
            <div className="flex flex-col gap-2">
              {suggestions.map((s) => {
                const points = pointsForVerdict(s.suggestedVerdict, s.maxPoints);
                const tip = s.label?.trim() || s.criterionId;
                return (
                  <div key={s.criterionId} className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="border-info text-info-strong"
                      onClick={() =>
                        onApply(s.criterionId, {
                          verdict: s.suggestedVerdict,
                          points,
                        })
                      }
                    >
                      theo phản biện · {VERDICT_LABEL[s.suggestedVerdict]} · {points}
                    </Button>
                    <span className="min-w-0 truncate text-caption text-muted-foreground" title={tip}>
                      {tip}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
