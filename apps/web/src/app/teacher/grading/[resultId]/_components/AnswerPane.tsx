'use client';

import { useEffect, useRef } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import type { SubmissionText, SubmissionTextSpan } from '@/lib/api/grading';
import { reducedMotionScrollBehavior, scrollIntoContainer } from './scroll-into-container';

/**
 * Vùng cuộn trong cột Bài làm / Chấm điểm.
 * Parent card dùng `flex flex-col` + `max-h`/`h-full`; class này `flex-1` để hai cột cao bằng nhau.
 */
export const GRADING_COLUMN_SCROLL =
  'min-h-0 flex-1 overflow-y-auto [scroll-padding-top:0.75rem]';

/** Chiều cao cố định hàng Phản biện | Ghi chú (hai cột bằng nhau). */
export const GRADING_TOP_PANEL = 'flex h-[min(36vh,20rem)] min-h-0 flex-col overflow-hidden';

/** Một màu cho mỗi tiêu chí đang hiện. Token --ev-N, dùng thẳng làm giá trị CSS (nền mark / viền thẻ). */
const HUES = [
  'hsl(var(--ev-1))',
  'hsl(var(--ev-2))',
  'hsl(var(--ev-3))',
  'hsl(var(--ev-4))',
  'hsl(var(--ev-5))',
  'hsl(var(--ev-6))',
  'hsl(var(--ev-7))',
  'hsl(var(--ev-8))',
];

export function hueFor(index: number): string {
  // findIndex âm → `%` vẫn âm trong JS; HUES[-1] là undefined và mark rơi về vàng UA.
  if (!Number.isFinite(index) || index < 0) return HUES[0];
  return HUES[Math.trunc(index) % HUES.length];
}

/**
 * Gán mỗi đoạn chữ cho đúng một tiêu chí khi các span chồng nhau.
 *
 * Không bỏ nguyên span dài vì nó "đụng" span ngắn: phần riêng của mỗi span
 * vẫn được tô đúng màu. Chỉ vùng giao mới chọn một chủ - ưu tiên tiêu chí
 * đang chọn, không thì span ngắn hơn (dẫn chứng cụ thể hơn).
 */
function pickOwner(
  covering: SubmissionTextSpan[],
  preferCriterionId: string | null,
): SubmissionTextSpan {
  if (preferCriterionId) {
    const preferred = covering.find((span) => span.criterionId === preferCriterionId);
    if (preferred) return preferred;
  }
  return [...covering].sort(
    (a, b) => a.end - a.start - (b.end - b.start) || a.start - b.start,
  )[0];
}

/**
 * Span cần tô trong một đoạn, đã tách vùng chồng thành các đoạn không giao.
 *
 * Khi tiêu chí 1 bao trùm cả dòng 1+2 còn tiêu chí 2 chỉ trích dòng 1, tách
 * theo biên span thì dòng 1 nhận màu tiêu chí 2, dòng 2 giữ màu tiêu chí 1.
 * Chọn một tiêu chí chỉ đổi chủ vùng giao - phần riêng của tiêu chí khác
 * vẫn được tô.
 *
 * Việc này ở client vì nó là quyết định TRÌNH BÀY, không phải quyết định
 * đối chiếu. Phép đối chiếu đã xong ở server và không bao giờ chạy lại ở đây.
 */
export function marksFor(
  spans: SubmissionTextSpan[],
  paragraph: number,
  preferCriterionId: string | null = null,
): SubmissionTextSpan[] {
  const inParagraph = spans
    .filter((span) => span.paragraph === paragraph && span.start < span.end)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  if (inParagraph.length === 0) return [];

  const bounds = new Set<number>();
  for (const span of inParagraph) {
    bounds.add(span.start);
    bounds.add(span.end);
  }
  const points = [...bounds].sort((a, b) => a - b);

  const segments: SubmissionTextSpan[] = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const start = points[i];
    const end = points[i + 1];
    if (start >= end) continue;
    const covering = inParagraph.filter((span) => span.start <= start && span.end >= end);
    if (covering.length === 0) continue;
    const owner = pickOwner(covering, preferCriterionId);
    const last = segments[segments.length - 1];
    if (last && last.criterionId === owner.criterionId && last.end === start) {
      last.end = end;
    } else {
      segments.push({
        criterionId: owner.criterionId,
        paragraph,
        start,
        end,
      });
    }
  }

  return segments;
}

/** Xuống dòng - không tô nền (tránh khối màu phủ cả khoảng trống giữa hai dòng). */
function isBreakChar(ch: string): boolean {
  return ch === '\n' || ch === '\r';
}

function isHorizontalSpace(ch: string): boolean {
  return ch === ' ' || ch === '\t';
}

/**
 * Chỉ giữ phần chữ trong mark: bỏ xuống dòng và khoảng trắng sát hai đầu mỗi
 * mảnh (thụt lề / trailing trước `\n`). Khoảng trắng giữa các từ vẫn tô.
 */
export function marksWithoutLineBreakWhitespace(
  paragraph: string,
  marks: SubmissionTextSpan[],
): SubmissionTextSpan[] {
  const out: SubmissionTextSpan[] = [];
  for (const mark of marks) {
    let i = Math.max(0, mark.start);
    const end = Math.min(paragraph.length, mark.end);
    while (i < end) {
      while (i < end && (isBreakChar(paragraph[i]) || isHorizontalSpace(paragraph[i]))) {
        i += 1;
      }
      if (i >= end) break;
      let j = i;
      while (j < end && !isBreakChar(paragraph[j])) {
        j += 1;
      }
      let pieceEnd = j;
      while (pieceEnd > i && isHorizontalSpace(paragraph[pieceEnd - 1])) {
        pieceEnd -= 1;
      }
      if (pieceEnd > i) {
        out.push({
          criterionId: mark.criterionId,
          paragraph: mark.paragraph,
          start: i,
          end: pieceEnd,
        });
      }
      i = j;
    }
  }
  return out;
}

/**
 * Bài làm của sinh viên, tô theo TOẠ ĐỘ server trả về.
 *
 * KHÔNG có `indexOf` nào trong file này, và đó là quyết định thiết kế chứ
 * không phải sự lười. Phép đối chiếu chạy trên cả bài ĐÃ LÀM PHẲNG ở server
 * - dòng trống giữa hai đoạn thành một dấu cách - nên chỉ phía đó định vị
 * đúng được, kể cả trích dẫn vắt qua ranh giới đoạn. Tự so lại ở client sẽ
 * trượt đúng những ca đó và hiện "không tìm thấy" cho câu mà hệ thống đã xác
 * nhận có thật.
 */
export function AnswerPane({
  text,
  criterionIndexOf,
  visibleCriterionIds,
  activeCriterionId,
  onSelectCriterion,
  onPin,
  /** Tăng khi bấm tiêu đề tiêu chí - cuộn lại highlight dù cùng criterionId. */
  highlightScrollSignal = 0,
  /** Bài code (one_shot code_project): giữ xuống dòng / thụt lề như file nguồn. */
  layout = 'essay',
}: {
  text: SubmissionText;
  /** Thứ tự tiêu chí trong rubric, để chọn màu tô. */
  criterionIndexOf: (criterionId: string) => number;
  /** Chỉ tô span thuộc tiêu chí đang hiện (QS: ẩn span cách giải khác). */
  visibleCriterionIds?: ReadonlySet<string>;
  activeCriterionId: string | null;
  onSelectCriterion: (criterionId: string) => void;
  onPin?: (selected: string) => void;
  highlightScrollSignal?: number;
  layout?: 'essay' | 'code';
}) {
  const paneRef = useRef<HTMLDivElement>(null);

  // Cuộn tới dẫn chứng của tiêu chí đang chọn (trong khung bài làm, không kéo cả trang).
  useEffect(() => {
    if (!activeCriterionId || !paneRef.current) return;
    const container = paneRef.current;
    const target = container.querySelector(
      `[data-criterion="${CSS.escape(activeCriterionId)}"]`,
    ) as HTMLElement | null;
    if (!target) return;
    scrollIntoContainer(container, target, reducedMotionScrollBehavior());
  }, [activeCriterionId, highlightScrollSignal]);

  const empty = text.paragraphs.every((paragraph) => paragraph.trim() === '');

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {text.truncatedByGrading && (
        <Alert variant="warning">
          <AlertDescription>
            Bài này dài quá giới hạn chấm tự động -{' '}
            <span className="font-semibold">phần cuối bài không được chấm</span>. Đoạn không
            hiển thị ở đây cũng là đoạn AI chưa bao giờ đọc.
          </AlertDescription>
        </Alert>
      )}

      {empty ? (
        <p className="rounded-md border border-dashed border-border px-4 py-3 text-small text-muted-foreground">
          Hệ thống <span className="font-semibold">chưa đọc được nội dung</span> bài làm này -
          định dạng chưa đọc được (ví dụ <span className="font-mono">.pdf</span>,{' '}
          <span className="font-mono">.rar</span>, ảnh, hoặc zip không có file mã nguồn). Tải
          file gốc về để chấm thủ công.
        </p>
      ) : (
        <div
          ref={paneRef}
          onMouseUp={() => {
            if (!onPin) return;
            const selected = window.getSelection()?.toString().trim() ?? '';
            if (selected.length >= 10) {
              onPin(selected);
            }
          }}
          className={
            layout === 'code'
              ? `${GRADING_COLUMN_SCROLL} overflow-auto rounded-md bg-surface-2 px-3 py-3`
              : `${GRADING_COLUMN_SCROLL} rounded-md bg-surface px-1 text-body leading-[1.8]`
          }
        >
          {text.paragraphs.map((paragraph, index) => {
            const scopedSpans = visibleCriterionIds
              ? text.spans.filter((span) => visibleCriterionIds.has(span.criterionId))
              : text.spans;
            const marks = marksWithoutLineBreakWhitespace(
              paragraph,
              marksFor(scopedSpans, index, activeCriterionId),
            );
            return layout === 'code' ? (
              <pre
                key={index}
                data-testid={`paragraph-${index}`}
                className="m-0 whitespace-pre-wrap break-words font-mono text-small leading-relaxed text-foreground"
              >
                {renderParagraph(paragraph, marks, {
                  criterionIndexOf,
                  activeCriterionId,
                  onSelectCriterion,
                })}
              </pre>
            ) : (
              <p
                key={index}
                data-testid={`paragraph-${index}`}
                className="mt-3.5 text-justify first:mt-0"
              >
                {renderParagraph(paragraph, marks, {
                  criterionIndexOf,
                  activeCriterionId,
                  onSelectCriterion,
                })}
              </p>
            );
          })}
        </div>
      )}
    </div>
  );
}

function renderParagraph(
  paragraph: string,
  marks: SubmissionTextSpan[],
  options: {
    criterionIndexOf: (criterionId: string) => number;
    activeCriterionId: string | null;
    onSelectCriterion: (criterionId: string) => void;
  },
) {
  if (marks.length === 0) {
    return paragraph;
  }

  const out: React.ReactNode[] = [];
  let at = 0;
  marks.forEach((span, i) => {
    if (span.start > at) {
      out.push(paragraph.slice(at, span.start));
    }
    const colorIndex = options.criterionIndexOf(span.criterionId);
    if (colorIndex < 0) {
      // Không tô span lạ (cách giải khác / id lệch) - tránh rơi về màu tiêu chí 1.
      out.push(paragraph.slice(span.start, span.end));
      at = span.end;
      return;
    }
    const active = options.activeCriterionId === span.criterionId;
    const fill = hueFor(colorIndex);
    out.push(
      // Không dùng <mark>: UA tô vàng sẵn - nếu style lỗi sẽ trùng màu tiêu chí 1.
      <span
        key={`${span.criterionId}-${i}`}
        role="mark"
        data-testid="evidence-mark"
        data-criterion={span.criterionId}
        data-ev-index={colorIndex}
        data-active={active}
        onClick={() => options.onSelectCriterion(span.criterionId)}
        style={{ background: fill, backgroundColor: fill }}
        className={[
          'cursor-pointer rounded-[3px] px-0.5 text-foreground transition-shadow duration-200 ease-smooth',
          'scroll-mt-4',
          active ? 'shadow-[0_0_0_2px_hsl(var(--foreground))]' : '',
        ].join(' ')}
      >
        {paragraph.slice(span.start, span.end)}
      </span>,
    );
    at = span.end;
  });
  if (at < paragraph.length) {
    out.push(paragraph.slice(at));
  }
  return out;
}
