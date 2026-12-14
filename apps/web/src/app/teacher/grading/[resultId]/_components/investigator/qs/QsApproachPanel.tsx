'use client';

import { useRef, type KeyboardEvent } from 'react';
import { pointsText } from './qs-labels';
import type { QsView } from './qs-view';

export const qsTabId = (prefix: string, approachKey: string): string => `${prefix}-tab-${approachKey}`;
export const qsPanelId = (prefix: string): string => `${prefix}-panel`;

/**
 * Thẻ chuyển cách giải (role="tablist"): mỗi cách đã kiểm tra một thẻ, cách được chấm ghi "Được chấm", các cách còn
 * lại ghi "Đã kiểm tra". Chọn bằng chuột, bằng mũi tên trái/phải, Home và End. Mục gập liệt kê cách của rubric chưa
 * được kiểm tra, và trích lý do hệ thống nêu (để tham khảo: điểm do phép so điểm của code).
 */
export function QsApproachPanel({
  view,
  activeKey,
  onSelect,
  idPrefix,
}: {
  view: QsView;
  activeKey: string;
  onSelect: (key: string) => void;
  /** Tiền tố id: thẻ có id `${idPrefix}-tab-${key}` và điều khiển vùng `${idPrefix}-panel` (xem `qsTabId`, `qsPanelId`). */
  idPrefix: string;
}) {
  // Cách được chấm đứng đầu, các cách còn lại giữ thứ tự điểm.
  const tabs = [...view.approaches].sort((a, b) => Number(b.selected) - Number(a.selected));
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({});

  const focusAndSelect = (index: number) => {
    const next = tabs[(index + tabs.length) % tabs.length];
    onSelect(next.key);
    buttons.current[next.key]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === 'ArrowRight') focusAndSelect(index + 1);
    else if (event.key === 'ArrowLeft') focusAndSelect(index - 1);
    else if (event.key === 'Home') focusAndSelect(0);
    else if (event.key === 'End') focusAndSelect(tabs.length - 1);
    else return;
    event.preventDefault();
  };

  return (
    <div className="flex flex-col gap-3">
      <div role="tablist" aria-label="Cách giải đã kiểm tra" className="flex flex-wrap gap-2">
        {tabs.map((approach, index) => {
          const active = approach.key === activeKey;
          return (
            <button
              key={approach.key}
              ref={(el) => {
                buttons.current[approach.key] = el;
              }}
              id={qsTabId(idPrefix, approach.key)}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={qsPanelId(idPrefix)}
              tabIndex={active ? 0 : -1}
              onClick={() => onSelect(approach.key)}
              onKeyDown={(event) => onKeyDown(event, index)}
              className={`flex min-h-[44px] min-w-0 flex-1 basis-full flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left text-small font-semibold transition-colors motion-reduce:transition-none sm:basis-auto sm:flex-none ${
                active ? 'border-primary bg-primary-subtle' : 'border-border bg-surface hover:bg-surface-2'
              }`}
            >
              <span className="min-w-0 break-words">{approach.name}</span>
              <span className="text-caption font-normal tabular-nums text-muted-foreground">
                {pointsText(approach.earnedHundredths)} / {pointsText(approach.maxHundredths)} · {approach.selected ? 'Được chấm' : 'Đã kiểm tra'}
              </span>
            </button>
          );
        })}
      </div>

      {view.unchecked.length > 0 && (
        <details className="text-small text-muted-foreground">
          <summary className="min-h-[32px] cursor-pointer py-1.5">{view.unchecked.length} cách giải chưa được kiểm tra</summary>
          <p className="mb-1.5 break-words">
            {view.unchecked.map((u) => `${u.name} (tối đa ${pointsText(u.maxHundredths)})`).join(' · ')}. Hệ thống chưa xem các cách này nên
            không có điểm của chúng. Mẫu số của điểm câu là tổng điểm cao nhất trong cả rubric, nên cách chưa kiểm chỉ ảnh hưởng
            điểm khi tổng của nó là cao nhất.
          </p>
        </details>
      )}

      {view.selectionReason && (
        <blockquote className="break-words border-l-[3px] border-border pl-2.5 text-small">
          <span className="block text-caption font-semibold text-muted-foreground">
            Lý do hệ thống nêu (để tham khảo, điểm do hệ thống tính)
          </span>
          {view.selectionReason}
        </blockquote>
      )}
    </div>
  );
}
