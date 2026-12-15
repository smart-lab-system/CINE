'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import type { SubmissionPreviewItem } from '@/components/submissions/SubmissionPreviewModal';
import { SubmissionContentPane, SubmissionTreePane } from '@/components/submissions/submission-browse-panes';
import { useSubmissionBrowse, type UseSubmissionBrowseResult } from '@/components/submissions/use-submission-browse';
import { GRADING_TOP_PANEL } from './AnswerPane';

const BrowseCtx = createContext<UseSubmissionBrowseResult | null>(null);

export function ManualCourseBrowseProvider({
  item,
  children,
}: {
  item: SubmissionPreviewItem;
  children: ReactNode;
}) {
  const browse = useSubmissionBrowse({ item, active: true });
  return <BrowseCtx.Provider value={browse}>{children}</BrowseCtx.Provider>;
}

function useManualBrowse(): UseSubmissionBrowseResult {
  const ctx = useContext(BrowseCtx);
  if (!ctx) {
    throw new Error('ManualCourseBrowse panes cần ManualCourseBrowseProvider');
  }
  return ctx;
}

export function ManualStructureColumn({
  expanded,
  onExpandedChange,
}: {
  expanded: boolean;
  onExpandedChange: (open: boolean) => void;
}) {
  const browse = useManualBrowse();
  const countLabel =
    browse.archiveMode === 'zip'
      ? `${browse.zipEntryCount} tệp`
      : browse.archiveMode === 'rar'
        ? 'RAR'
        : '';

  return (
    <section
      className={[
        'overflow-hidden rounded-lg border border-border bg-card shadow-sm',
        expanded ? GRADING_TOP_PANEL : '',
      ].join(' ')}
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => onExpandedChange(!expanded)}
        className={[
          'flex w-full shrink-0 items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-surface-2',
          expanded ? 'border-b border-border' : '',
        ].join(' ')}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="text-small font-semibold">Cấu trúc bài làm</span>
          {countLabel ? (
            <span className="text-caption text-muted-foreground tabular-nums">{countLabel}</span>
          ) : null}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={[
            'h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200',
            expanded ? 'rotate-180' : '',
          ].join(' ')}
        />
      </button>
      {expanded && (
        <SubmissionTreePane browse={browse} hideChrome className="min-h-0 flex-1" />
      )}
    </section>
  );
}

export function ManualContentColumn({ className }: { className?: string }) {
  const browse = useManualBrowse();
  return (
    <div
      className={[
        'flex h-full min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-card shadow-sm',
        className,
      ].join(' ')}
    >
      <div className="flex shrink-0 flex-col gap-2 border-b border-border/70 px-4 py-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-h3 leading-none">Nội dung</h2>
        </div>
      </div>
      <SubmissionContentPane browse={browse} className="min-h-0 flex-1" />
    </div>
  );
}
