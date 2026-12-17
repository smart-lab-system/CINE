'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { JplagComparisonViewer } from '@/components/jplag/jplag-comparison-viewer';
import {
  getJplagRunComparison,
  listSessionJplagRuns,
  retryJplagVsModel,
  type IdeExtensionJplagRun,
  type JplagDemoRunProfile,
  type JplagLanguageBreakdown,
  type JplagRunView,
} from '@/lib/api/ide-utilities';
import {
  formatJplagRunError,
  isNoNormalizedSnippetError,
  jplagProfileErrorNote,
  jplagRunStatusLabel,
} from '@/lib/jplag-run-display';
import { cn } from '@/lib/utils';

/** Tạm ẩn nút "Chạy lại" trên danh sách Extension nghi ngờ vi phạm. */
const SHOW_JPLAG_RETRY_BUTTON = false;

function pct(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return '-';
  return `${(n * 100).toFixed(1)}%`;
}

export function formatLanguageBreakdownLine(
  breakdown: JplagLanguageBreakdown | null | undefined,
): string | null {
  if (!breakdown?.byLanguage) return null;
  const parts = Object.entries(breakdown.byLanguage).map(
    ([lang, entry]) =>
      `${lang} ${(entry.similarity * 100).toFixed(0)}% (${entry.weight})`,
  );
  return parts.length > 0 ? parts.join(' · ') : null;
}

function isSupersededRun(run: IdeExtensionJplagRun): boolean {
  return /superseded/i.test(run.error ?? '');
}

function canViewProfile(run: IdeExtensionJplagRun, profile: JplagDemoRunProfile): boolean {
  if (run.status !== 'completed') return false;
  if (profile === 'text') return run.similarityText != null;
  return run.similarityLanguage != null;
}

function canRetryRun(run: IdeExtensionJplagRun): boolean {
  if (isNoNormalizedSnippetError(run.error)) return false;
  return run.status === 'failed' || run.status === 'completed';
}

function languageKeysOf(run: IdeExtensionJplagRun | undefined): string[] {
  if (!run?.languageBreakdown?.byLanguage) return [];
  return Object.keys(run.languageBreakdown.byLanguage);
}

function maxSimilarity(run: IdeExtensionJplagRun): number | null {
  const vals = [run.similarityText, run.similarityLanguage].filter(
    (n): n is number => n != null && !Number.isNaN(n),
  );
  if (vals.length === 0) return null;
  return Math.max(...vals);
}

function defaultProfile(run: IdeExtensionJplagRun): JplagDemoRunProfile | null {
  if (canViewProfile(run, 'language')) return 'language';
  if (canViewProfile(run, 'text')) return 'text';
  return null;
}

function kindLabel(kind: IdeExtensionJplagRun['kind']): string {
  return kind === 'vs_student' ? 'Bài nộp' : 'Đáp án mẫu';
}

function profileLabel(profile: JplagDemoRunProfile): string {
  return profile === 'text' ? 'Văn bản' : 'Ngôn ngữ';
}

function sortByMaxSimilarity(a: IdeExtensionJplagRun, b: IdeExtensionJplagRun): number {
  const ma = maxSimilarity(a);
  const mb = maxSimilarity(b);
  if (ma == null && mb == null) return 0;
  if (ma == null) return 1;
  if (mb == null) return -1;
  return mb - ma;
}

export function JplagFindingsPanel({ sessionId }: { sessionId: string }) {
  const queryClient = useQueryClient();
  const runsQuery = useQuery({
    queryKey: ['jplag-exam-runs', sessionId],
    queryFn: () => listSessionJplagRuns(sessionId),
    refetchInterval: (q) => {
      const data = q.state.data;
      if (!data) return false;
      return data.some((r) => r.status === 'pending' || r.status === 'running') ? 4000 : false;
    },
  });

  const [selected, setSelected] = useState<{
    runId: string;
    profile: JplagDemoRunProfile;
    lang?: string | null;
  } | null>(null);

  const comparisonQuery = useQuery({
    queryKey: [
      'jplag-exam-comparison',
      selected?.runId,
      selected?.profile,
      selected?.lang ?? null,
    ],
    queryFn: () =>
      getJplagRunComparison(selected!.runId, selected!.profile, selected?.lang),
    enabled: !!selected,
  });

  const retry = useMutation({
    mutationFn: (runId: string) => retryJplagVsModel(sessionId, runId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['jplag-exam-runs', sessionId] });
    },
  });

  const runs = runsQuery.data ?? [];
  const findings = useMemo(
    () =>
      runs
        .filter(
          (r) =>
            (r.kind === 'vs_model' || r.kind === 'vs_student') && !isSupersededRun(r),
        )
        .slice()
        .sort(sortByMaxSimilarity),
    [runs],
  );

  const selectedRun = useMemo(
    () => findings.find((r) => r.id === selected?.runId),
    [findings, selected?.runId],
  );
  const langTabs = languageKeysOf(selectedRun);

  const viewerRun: JplagRunView | null = useMemo(() => {
    const payload = comparisonQuery.data;
    if (!payload || !selected) return null;
    return {
      profile: payload.profile,
      cliLanguage: payload.cliLanguage,
      similarity: payload.similarity,
      firstSubmission: payload.firstSubmission,
      secondSubmission: payload.secondSubmission,
      extensionFileCount: 0,
      compareFileCount: 0,
      reportUrl: payload.reportUrl,
      reportFilename: null,
      viewCommandHint: null,
      comparison: payload.comparison
        ? {
            files: payload.comparison.files,
            matches: payload.comparison.matches,
          }
        : null,
    };
  }, [comparisonQuery.data, selected]);

  function openCompare(run: IdeExtensionJplagRun) {
    const profile = defaultProfile(run);
    if (!profile) return;
    setSelected({
      runId: run.id,
      profile,
      lang:
        profile === 'language'
          ? (run.languageBreakdown?.primaryLanguage ?? run.language)
          : null,
    });
  }

  function selectProfile(run: IdeExtensionJplagRun, profile: JplagDemoRunProfile) {
    setSelected({
      runId: run.id,
      profile,
      lang:
        profile === 'language'
          ? (run.languageBreakdown?.primaryLanguage ?? run.language)
          : null,
    });
  }

  if (runsQuery.isLoading && !runsQuery.data) {
    return (
      <section className="rounded-md border p-4 text-sm text-muted-foreground">
        Đang tải phát hiện JPlag…
      </section>
    );
  }

  if (runsQuery.isError) {
    return (
      <section className="rounded-md border border-destructive/40 p-4 text-sm">
        Không tải được JPlag - {runsQuery.error.message}
      </section>
    );
  }

  if (findings.length === 0) return null;

  return (
    <section className="flex flex-col gap-3 rounded-md border p-4">
      <div>
        <h2 className="text-base font-semibold">Danh sách Extension nghi ngờ vi phạm</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {findings.length} mục · sắp xếp theo độ tương đồng cao nhất
        </p>
      </div>

      <ul className="flex flex-col gap-2">
        {findings.map((run) => {
          const isOpen = selected?.runId === run.id;
          return (
            <li key={run.id} className="rounded-md border border-border/70">
              <FindingRow
                run={run}
                selected={isOpen}
                retryPending={retry.isPending}
                onOpenCompare={() => openCompare(run)}
                onRetry={
                  SHOW_JPLAG_RETRY_BUTTON && run.kind === 'vs_model'
                    ? () => retry.mutate(run.id)
                    : undefined
                }
              />
              {isOpen && selected ? (
                <div className="space-y-2 border-t border-border/60 px-3 pb-3 pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1">
                      {canViewProfile(run, 'text') ? (
                        <Button
                          type="button"
                          size="sm"
                          variant={selected.profile === 'text' ? 'default' : 'outline'}
                          onClick={() => selectProfile(run, 'text')}
                        >
                          Văn bản
                        </Button>
                      ) : null}
                      {canViewProfile(run, 'language') ? (
                        <Button
                          type="button"
                          size="sm"
                          variant={selected.profile === 'language' ? 'default' : 'outline'}
                          onClick={() => selectProfile(run, 'language')}
                        >
                          Ngôn ngữ
                        </Button>
                      ) : null}
                      <span className="ml-1 text-sm text-muted-foreground">
                        {profileLabel(selected.profile)}
                        {selected.profile === 'language' && selected.lang
                          ? ` · ${selected.lang}`
                          : ''}
                        {comparisonQuery.data
                          ? ` · ${(comparisonQuery.data.similarity * 100).toFixed(1)}%`
                          : ''}
                      </span>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setSelected(null)}
                    >
                      Đóng
                    </Button>
                  </div>
                  {selected.profile === 'language' && langTabs.length > 1 ? (
                    <div className="flex flex-wrap gap-1">
                      {langTabs.map((lang) => (
                        <Button
                          key={lang}
                          type="button"
                          size="sm"
                          variant={selected.lang === lang ? 'default' : 'outline'}
                          onClick={() => setSelected({ ...selected, lang })}
                        >
                          {lang}
                        </Button>
                      ))}
                    </div>
                  ) : null}
                  {comparisonQuery.isLoading && (
                    <p className="text-sm text-muted-foreground">Đang tải comparison…</p>
                  )}
                  {comparisonQuery.isError && (
                    <p className="text-sm text-destructive">
                      {comparisonQuery.error.message}
                    </p>
                  )}
                  {viewerRun && <JplagComparisonViewer run={viewerRun} />}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function FindingRow({
  run,
  selected,
  retryPending,
  onOpenCompare,
  onRetry,
}: {
  run: IdeExtensionJplagRun;
  selected: boolean;
  retryPending?: boolean;
  onOpenCompare: () => void;
  onRetry?: () => void;
}) {
  const friendlyError = formatJplagRunError(run.error);
  const languageNote = jplagProfileErrorNote(run.error, 'language');
  const breakdownLine = formatLanguageBreakdownLine(run.languageBreakdown);
  const score = maxSimilarity(run);
  const canCompare = defaultProfile(run) != null;
  const showRawErrorUnderStatus =
    !!friendlyError &&
    run.status === 'failed' &&
    !isNoNormalizedSnippetError(run.error);
  const statusLabel = jplagRunStatusLabel(run.status, run.error);

  return (
    <div
      className={cn(
        'flex flex-wrap items-start gap-3 px-3 py-2.5',
        selected && 'bg-muted/30',
      )}
    >
      <div className="min-w-[4.5rem] shrink-0 pt-0.5">
        <p className="text-lg font-semibold tabular-nums leading-none">{pct(score)}</p>
        <p className="mt-1 text-[10px] uppercase tracking-wide text-muted-foreground">
          tương đồng
        </p>
      </div>

      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-mono text-xs font-medium">
            {run.extensionIdentifier}
            {run.extensionVersion ? `@${run.extensionVersion}` : ''}
          </p>
          <Badge variant="outline" className="rounded-md px-1.5 py-0 text-[10px] font-medium">
            {kindLabel(run.kind)}
          </Badge>
          {run.kind === 'vs_student' ? (
            <span className="font-mono text-xs text-muted-foreground">
              MSSV {run.studentMssv ?? '-'}
            </span>
          ) : null}
          <Badge
            variant={
              run.status === 'failed'
                ? 'destructive'
                : run.status === 'completed' && run.error
                  ? 'warning'
                  : run.status === 'completed'
                    ? 'success'
                    : 'default'
            }
            className="rounded-md px-1.5 py-0 text-[10px] font-medium"
          >
            {statusLabel}
          </Badge>
        </div>

        <p className="text-xs text-muted-foreground">
          <span className="tabular-nums">Văn bản {pct(run.similarityText)}</span>
          <span className="mx-1.5 text-border">·</span>
          <span className="tabular-nums">Ngôn ngữ {pct(run.similarityLanguage)}</span>
        </p>

        {breakdownLine ? (
          <p className="text-xs text-muted-foreground">{breakdownLine}</p>
        ) : null}
        {run.status === 'completed' && run.similarityLanguage == null && languageNote ? (
          <p className="text-xs text-muted-foreground">{languageNote}</p>
        ) : null}
        {showRawErrorUnderStatus ? (
          <p className="max-w-xl text-xs text-destructive">{friendlyError}</p>
        ) : null}
      </div>

      <div className="ml-auto flex shrink-0 flex-wrap gap-1">
        {canCompare ? (
          <Button
            type="button"
            size="sm"
            variant={selected ? 'default' : 'outline'}
            onClick={onOpenCompare}
          >
            Xem so sánh
          </Button>
        ) : null}
        {onRetry && canRetryRun(run) ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={retryPending}
            onClick={onRetry}
          >
            Chạy lại
          </Button>
        ) : null}
      </div>
    </div>
  );
}
