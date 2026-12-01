'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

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
  const vsModel = useMemo(
    () => runs.filter((r) => r.kind === 'vs_model' && !isSupersededRun(r)),
    [runs],
  );
  const vsStudent = useMemo(
    () => runs.filter((r) => r.kind === 'vs_student' && !isSupersededRun(r)),
    [runs],
  );

  const selectedRun = useMemo(
    () => runs.find((r) => r.id === selected?.runId),
    [runs, selected?.runId],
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

  if (runs.length === 0) return null;

  return (
    <section className="flex flex-col gap-4 rounded-md border p-4">
      <div>
        <h2 className="text-base font-semibold">Danh sách Extension nghi ngờ vi phạm</h2>
      </div>

      {vsModel.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Đối chiếu với đáp án mẫu</h3>
          <Table className="w-full text-left text-sm">
            <TableHeader>
              <TableRow className="text-muted-foreground">
                <TableHead className="py-1.5 pr-2 font-medium">Extension</TableHead>
                <TableHead className="py-1.5 pr-2 font-medium">Trạng thái</TableHead>
                <TableHead className="py-1.5 pr-2 font-medium">Text</TableHead>
                <TableHead className="py-1.5 pr-2 font-medium">Language</TableHead>
                <TableHead className="py-1.5 pr-2 font-medium" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {vsModel.map((r) => (
                <RunRow
                  key={r.id}
                  run={r}
                  showRetry
                  retryPending={retry.isPending}
                  onRetry={() => retry.mutate(r.id)}
                  onSelect={(profile) =>
                    setSelected({
                      runId: r.id,
                      profile,
                      lang:
                        profile === 'language'
                          ? (r.languageBreakdown?.primaryLanguage ?? r.language)
                          : null,
                    })
                  }
                />
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {vsStudent.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Đối chiếu với bài nộp</h3>
          <Table className="w-full text-left text-sm">
            <TableHeader>
              <TableRow className="text-muted-foreground">
                <TableHead className="py-1.5 pr-2 font-medium">MSSV</TableHead>
                <TableHead className="py-1.5 pr-2 font-medium">Extension</TableHead>
                <TableHead className="py-1.5 pr-2 font-medium">Trạng thái</TableHead>
                <TableHead className="py-1.5 pr-2 font-medium">Text</TableHead>
                <TableHead className="py-1.5 pr-2 font-medium">Language</TableHead>
                <TableHead className="py-1.5 pr-2 font-medium" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {vsStudent.map((r) => (
                <RunRow
                  key={r.id}
                  run={r}
                  showMssv
                  onSelect={(profile) =>
                    setSelected({
                      runId: r.id,
                      profile,
                      lang:
                        profile === 'language'
                          ? (r.languageBreakdown?.primaryLanguage ?? r.language)
                          : null,
                    })
                  }
                />
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {selected && (
        <div className="space-y-2 border-t pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">
              So sánh · {selected.profile}
              {selected.profile === 'language' && selected.lang ? ` · ${selected.lang}` : ''}
              {comparisonQuery.data
                ? ` · ${(comparisonQuery.data.similarity * 100).toFixed(1)}%`
                : ''}
            </p>
            <Button type="button" size="sm" variant="ghost" onClick={() => setSelected(null)}>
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
            <p className="text-sm text-destructive">{comparisonQuery.error.message}</p>
          )}
          {viewerRun && <JplagComparisonViewer run={viewerRun} />}
        </div>
      )}
    </section>
  );
}

function RunRow({
  run,
  showMssv,
  showRetry,
  retryPending,
  onRetry,
  onSelect,
}: {
  run: IdeExtensionJplagRun;
  showMssv?: boolean;
  showRetry?: boolean;
  retryPending?: boolean;
  onRetry?: () => void;
  onSelect: (profile: JplagDemoRunProfile) => void;
}) {
  const friendlyError = formatJplagRunError(run.error);
  const languageNote = jplagProfileErrorNote(run.error, 'language');
  const breakdownLine = formatLanguageBreakdownLine(run.languageBreakdown);
  const showRawErrorUnderStatus =
    !!friendlyError &&
    run.status === 'failed' &&
    !isNoNormalizedSnippetError(run.error);

  return (
    <TableRow className="border-border/60 align-top">
      {showMssv ? (
        <TableCell className="py-2 pr-2 font-mono text-xs">{run.studentMssv ?? '-'}</TableCell>
      ) : null}
      <TableCell className="py-2 pr-2 font-mono text-xs">
        {run.extensionIdentifier}
        {run.extensionVersion ? `@${run.extensionVersion}` : ''}
      </TableCell>
      <TableCell className="py-2 pr-2">
        {jplagRunStatusLabel(run.status, run.error)}
        {showRawErrorUnderStatus ? (
          <p className="mt-0.5 max-w-xs text-xs text-destructive">{friendlyError}</p>
        ) : null}
      </TableCell>
      <TableCell className="py-2 pr-2 tabular-nums">{pct(run.similarityText)}</TableCell>
      <TableCell className="py-2 pr-2">
        <span className="tabular-nums">{pct(run.similarityLanguage)}</span>
        {breakdownLine ? (
          <p className="mt-0.5 max-w-[16rem] text-xs text-muted-foreground">{breakdownLine}</p>
        ) : null}
        {run.status === 'completed' && run.similarityLanguage == null && languageNote ? (
          <p className="mt-0.5 max-w-[12rem] text-xs text-muted-foreground">{languageNote}</p>
        ) : null}
      </TableCell>
      <TableCell className="py-2 pr-2">
        <div className="flex flex-wrap gap-1">
          {canViewProfile(run, 'text') && (
            <Button type="button" size="sm" variant="outline" onClick={() => onSelect('text')}>
              Xem text
            </Button>
          )}
          {canViewProfile(run, 'language') && (
            <Button type="button" size="sm" variant="outline" onClick={() => onSelect('language')}>
              Xem language
            </Button>
          )}
          {showRetry && canRetryRun(run) && onRetry ? (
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
      </TableCell>
    </TableRow>
  );
}
