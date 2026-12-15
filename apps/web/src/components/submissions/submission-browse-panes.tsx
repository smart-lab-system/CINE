'use client';

import { Loader2, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { UseSubmissionBrowseResult } from './use-submission-browse';
import { TreeList } from './submission-browse-viewers';

export function SubmissionTreePane({
  browse,
  title = 'Cấu trúc bài làm',
  className,
  hideChrome = false,
}: {
  browse: UseSubmissionBrowseResult;
  title?: string;
  className?: string;
  /** Header tiêu đề do cột ngoài đảm nhiệm (thu gọn / mở). */
  hideChrome?: boolean;
}) {
  const showTree = browse.archiveMode !== 'none' && browse.treeNodes.length > 0;
  const countLabel =
    browse.archiveMode === 'zip'
      ? `${browse.zipEntryCount} tệp`
      : browse.archiveMode === 'rar'
        ? 'RAR'
        : '';

  return (
    <div className={cn('flex h-full min-h-0 flex-col overflow-hidden', className)}>
      {!hideChrome && (
        <div className="flex shrink-0 items-center justify-between border-b border-border/70 px-3 py-2">
          <span className="text-caption font-semibold text-foreground">{title}</span>
          <span className="text-caption text-muted-foreground tabular-nums">{countLabel}</span>
        </div>
      )}
      {browse.missingRequired.length > 0 && (
        <div className="shrink-0 border-b border-border/70 bg-danger/10 px-3 py-2 text-caption text-danger-strong">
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
        {browse.loadingRoot ? (
          <div className="flex items-center gap-2 px-2 py-3 text-caption text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            Đang tải cấu trúc...
          </div>
        ) : showTree ? (
          <TreeList
            nodes={browse.treeNodes}
            depth={0}
            expanded={browse.expandedDirs}
            selectedPath={browse.selectedPath}
            onToggleDir={browse.toggleDir}
            onSelectFile={browse.setSelectedPath}
          />
        ) : (
          <p className="px-2 py-3 text-caption text-muted-foreground">
            {browse.loadError ||
              (browse.leafContent?.kind === 'fallback'
                ? browse.leafContent.reason
                : 'Không có cây thư mục (file đơn hoặc chưa giải nén được).')}
          </p>
        )}
      </div>
    </div>
  );
}

export function SubmissionContentPane({
  browse,
  className,
}: {
  browse: UseSubmissionBrowseResult;
  className?: string;
}) {
  return (
    <div className={cn('flex h-full min-h-0 min-w-0 flex-col overflow-hidden', className)}>
      {browse.renderLeafPane()}
    </div>
  );
}
