'use client';

import { ChevronLeft, ChevronRight, Download, ExternalLink, X } from 'lucide-react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatPreviewFileSize } from './submission-preview-utils';
import {
  defaultFetchBlob,
  type SubmissionPreviewItem,
} from './submission-browse-types';
import { TreeList } from './submission-browse-viewers';
import { useSubmissionBrowse } from './use-submission-browse';

export type { SubmissionPreviewItem } from './submission-browse-types';

export interface SubmissionPreviewModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: SubmissionPreviewItem[];
  activeIndex: number;
  onActiveIndexChange?: (nextIndex: number) => void;
  onCloseAutoFocus?: (event: Event) => void;
  fetchBlob?: (url: string) => Promise<Blob>;
}

export function SubmissionPreviewModal({
  open,
  onOpenChange,
  items,
  activeIndex,
  onActiveIndexChange,
  onCloseAutoFocus,
  fetchBlob = defaultFetchBlob,
}: SubmissionPreviewModalProps) {
  const safeIndex = Math.max(0, Math.min(activeIndex, Math.max(0, items.length - 1)));
  const item = items[safeIndex] ?? null;

  const browse = useSubmissionBrowse({ item, active: open, fetchBlob });

  if (!item) return null;

  const canNavigate = items.length > 1 && Boolean(onActiveIndexChange);
  const canPrev = canNavigate && safeIndex > 0;
  const canNext = canNavigate && safeIndex < items.length - 1;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-foreground/45 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onCloseAutoFocus={onCloseAutoFocus}
          className="fixed left-1/2 top-1/2 z-50 flex h-[88vh] w-[96vw] max-w-6xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl focus:outline-none"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-4 py-3">
            <div className="flex min-w-0 flex-wrap items-center gap-3">
              {canNavigate && (
                <div className="flex items-center gap-1 rounded-md border border-border bg-surface p-0.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-caption"
                    disabled={!canPrev}
                    onClick={() => onActiveIndexChange?.(safeIndex - 1)}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    SV trước
                  </Button>
                  <span
                    className="px-1.5 text-caption font-medium text-muted-foreground tabular-nums"
                    data-testid="preview-nav-counter"
                  >
                    {safeIndex + 1}/{items.length}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-caption"
                    disabled={!canNext}
                    onClick={() => onActiveIndexChange?.(safeIndex + 1)}
                  >
                    SV sau
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              )}

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <DialogPrimitive.Title className="truncate text-h3 font-semibold text-foreground">
                    {item.studentName}
                  </DialogPrimitive.Title>
                  <span className="font-mono text-caption text-muted-foreground">
                    {item.studentMssv}
                  </span>
                  {item.statusLabel && (
                    <Badge variant={item.statusVariant ?? 'default'}>{item.statusLabel}</Badge>
                  )}
                </div>
                <p className="mt-0.5 truncate text-caption text-muted-foreground">
                  <span className="font-mono text-foreground/90">
                    {browse.resolvedFileName || item.fileName || 'Chưa rõ tên tệp'}
                  </span>
                  {browse.resolvedSize != null && ` · ${formatPreviewFileSize(browse.resolvedSize)}`}
                  {item.submittedAtLabel && ` · Nộp ${item.submittedAtLabel}`}
                  {item.currentScore != null && ` · Điểm ${item.currentScore}`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!browse.resolvedUrl}
                onClick={browse.downloadPrimary}
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Tải về máy
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!browse.resolvedUrl}
                onClick={browse.openNewTab}
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                Mở tab mới
              </Button>
              <DialogPrimitive.Close asChild>
                <Button type="button" size="icon" variant="ghost" aria-label="Đóng trình xem bài nộp">
                  <X className="h-4 w-4" aria-hidden="true" />
                </Button>
              </DialogPrimitive.Close>
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
            {browse.archiveMode !== 'none' && (
              <aside
                aria-label="Cây thư mục bài nộp"
                className="flex max-h-48 w-full shrink-0 flex-col border-b border-border bg-surface md:max-h-none md:w-64 md:border-b-0 md:border-r"
              >
                <div className="flex items-center justify-between border-b border-border/70 px-3 py-2">
                  <span className="text-caption font-semibold text-foreground">Cấu trúc gói nộp</span>
                  <span className="text-caption text-muted-foreground tabular-nums">
                    {browse.archiveMode === 'zip' ? `${browse.zipEntryCount} tệp` : 'RAR'}
                  </span>
                </div>
                {browse.missingRequired.length > 0 && (
                  <div className="border-b border-border/70 bg-danger/10 px-3 py-2 text-caption text-danger-strong">
                    <p className="font-medium">Thiếu tệp bắt buộc:</p>
                    <ul className="mt-1 space-y-0.5 font-mono">
                      {browse.missingRequired.map((req) => (
                        <li key={req} className="flex items-center gap-1 truncate">
                          <X className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">{req}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
                  <TreeList
                    nodes={browse.treeNodes}
                    depth={0}
                    expanded={browse.expandedDirs}
                    selectedPath={browse.selectedPath}
                    onToggleDir={browse.toggleDir}
                    onSelectFile={browse.setSelectedPath}
                  />
                </div>
              </aside>
            )}

            <div className="min-h-0 min-w-0 flex-1 overflow-hidden">{browse.renderLeafPane()}</div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
