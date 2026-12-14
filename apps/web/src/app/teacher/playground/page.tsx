'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  ExternalLink,
  FileArchive,
  FolderUp,
  Globe,
  Play,
  Sparkles,
  Square,
  Terminal,
  Upload,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/page-header';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  createPlaygroundRun,
  createPlaygroundRunFromGradingResult,
  createSampleExpressRun,
  createSampleSpringBootRun,
  createSampleStaticRun,
  createSampleViteReactRun,
  executePlaygroundRun,
  getPlaygroundRun,
  stopPlaygroundRun,
  uploadPlaygroundRun,
  type PlaygroundLanguage,
  type PlaygroundRun,
} from '@/lib/api/playground';
import { gradingPreviewRedirectUrl, openGradingPreview } from '@/lib/playground-grading-launch';
import { cn } from '@/lib/utils';

const WEB_LANGUAGES: { value: PlaygroundLanguage; label: string; sub: string }[] = [
  { value: 'static', label: 'Web tĩnh', sub: 'HTML / CSS / JS' },
  { value: 'vite-react', label: 'Vite + React', sub: 'npm build → nginx' },
  { value: 'express', label: 'Express + EJS', sub: 'Node + AWS env' },
  { value: 'spring-boot', label: 'Spring Boot', sub: 'Maven + MariaDB' },
];

const CONSOLE_LANGUAGES: { value: PlaygroundLanguage; label: string; sub: string }[] = [
  { value: 'c', label: 'C', sub: 'gcc' },
  { value: 'cpp', label: 'C++', sub: 'g++' },
  { value: 'java', label: 'Java', sub: 'javac' },
  { value: 'python', label: 'Python', sub: 'python3' },
];

const SAMPLES: Partial<Record<PlaygroundLanguage, string>> = {
  c: '#include <stdio.h>\nint main(void) {\n  printf("Hello, C\\n");\n  return 0;\n}\n',
  cpp: '#include <iostream>\nint main() {\n  std::cout << "Hello, C++\\n";\n  return 0;\n}\n',
  java: 'public class Main {\n  public static void main(String[] args) {\n    System.out.println("Hello, Java");\n  }\n}\n',
  python: 'print("Hello, Python")\n',
};

function isDone(status: PlaygroundRun['status']) {
  return status === 'finished' || status === 'failed';
}

function statusPill(run: PlaygroundRun | null): {
  label: string;
  variant: 'default' | 'info' | 'success' | 'warning' | 'destructive';
} {
  if (!run) return { label: 'Sẵn sàng', variant: 'default' };
  switch (run.status) {
    case 'queued':
    case 'created':
      return { label: 'Đang xếp hàng', variant: 'info' };
    case 'needs_entry':
      return { label: 'Chờ chọn file entry', variant: 'warning' };
    case 'running':
      return run.previewUrl
        ? { label: 'Preview đang chạy', variant: 'success' }
        : { label: 'Đang build / chạy…', variant: 'info' };
    case 'finished':
      return run.console.exitCode != null && run.console.exitCode !== 0
        ? { label: `Hoàn tất · exit ${run.console.exitCode}`, variant: 'warning' }
        : { label: 'Hoàn tất', variant: 'success' };
    case 'failed':
      return { label: 'Thất bại', variant: 'destructive' };
    default:
      return { label: run.status, variant: 'default' };
  }
}

/**
 * `useSearchParams` đòi ranh giới Suspense khi build / prerender tĩnh.
 */
export default function TeacherPlaygroundPage() {
  return (
    <Suspense fallback={<Skeleton className="h-40 w-full" />}>
      <TeacherPlaygroundPageInner />
    </Suspense>
  );
}

function TeacherPlaygroundPageInner() {
  const searchParams = useSearchParams();
  const runIdParam = searchParams.get('runId');
  const resultIdParam = searchParams.get('resultId');
  const sessionIdParam = searchParams.get('sessionId');
  const fromGrading = searchParams.get('fromGrading') === '1';

  const [language, setLanguage] = useState<PlaygroundLanguage>('static');
  const [source, setSource] = useState('');
  const [files, setFiles] = useState<FileList | null>(null);
  const [run, setRun] = useState<PlaygroundRun | null>(null);
  const [entryChoice, setEntryChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedRunId, setLoadedRunId] = useState<string | null>(null);

  const isStatic = language === 'static';
  const isSpring = language === 'spring-boot';
  const isVite = language === 'vite-react';
  const isExpress = language === 'express';
  const isPreviewLang = isStatic || isSpring || isVite || isExpress;

  const gradingBackHref =
    resultIdParam != null
      ? sessionIdParam
        ? `/teacher/grading/${resultIdParam}?sessionId=${sessionIdParam}`
        : `/teacher/grading/${resultIdParam}`
      : null;

  const applyAndMaybeExecute = async (
    existing: PlaygroundRun,
    opts?: { autoPickEntry?: boolean },
  ) => {
    const autoPickEntry = opts?.autoPickEntry !== false;
    setLanguage(existing.language);
    setSource(SAMPLES[existing.language] ?? '');
    setFiles(null);
    setLoadedRunId(existing.id);

    if (existing.status === 'created') {
      setPhase('Đang xếp hàng chạy (Docker / npm build)…');
      const started = await executePlaygroundRun(existing.id);
      setRun(started);
      setPhase(null);
      return;
    }
    if (existing.status === 'needs_entry') {
      const entry = existing.candidates?.[0] ?? '';
      setEntryChoice(entry);
      if (entry && autoPickEntry) {
        setPhase('Đang xếp hàng chạy (Docker / npm build)…');
        const started = await executePlaygroundRun(existing.id, entry);
        setRun(started);
        setPhase(null);
        return;
      }
      setRun(existing);
      setPhase(null);
      return;
    }
    setRun(existing);
    setPhase(null);
  };

  // Từ bài chấm: mở tab trước, rồi mới tạo run + execute trên trang này.
  // Không dùng state "đã boot" trước await - React Strict Mode unmount sẽ huỷ
  // request rồi chặn lần mount sau → treo mãi ở phase nạp zip.
  useEffect(() => {
    if (!fromGrading || !resultIdParam || runIdParam) return;
    let cancelled = false;
    const boot = async () => {
      setBusy(true);
      setError(null);
      setPhase('Đang tải zip bài nộp và giải nén vào workspace…');
      try {
        const created = await createPlaygroundRunFromGradingResult(resultIdParam);
        if (cancelled) return;
        await applyAndMaybeExecute(created, { autoPickEntry: false });
        if (cancelled) return;
        const qs = new URLSearchParams({
          runId: created.id,
          resultId: resultIdParam,
          fromGrading: '1',
        });
        if (sessionIdParam) qs.set('sessionId', sessionIdParam);
        window.history.replaceState(null, '', `/teacher/playground?${qs.toString()}`);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : String(e));
          setPhase(null);
        }
      } finally {
        if (!cancelled) setBusy(false);
      }
    };
    void boot();
    return () => {
      cancelled = true;
    };
  }, [fromGrading, resultIdParam, runIdParam, sessionIdParam]);

  useEffect(() => {
    if (!runIdParam || loadedRunId === runIdParam) return;
    let cancelled = false;
    const load = async () => {
      setBusy(true);
      setError(null);
      setPhase('Đang tải lượt chạy…');
      try {
        const existing = await getPlaygroundRun(runIdParam);
        if (cancelled) return;
        await applyAndMaybeExecute(existing, { autoPickEntry: !fromGrading });
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) {
          setBusy(false);
          setPhase(null);
        }
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [runIdParam, loadedRunId, fromGrading]);

  const onLanguageChange = (next: PlaygroundLanguage) => {
    setLanguage(next);
    setSource(SAMPLES[next] ?? '');
    setFiles(null);
    setRun(null);
    setError(null);
  };

  useEffect(() => {
    if (!run) return;
    if (isDone(run.status) || run.status === 'needs_entry' || run.status === 'created') {
      if (isDone(run.status)) setPhase(null);
      return;
    }

    const previewLive =
      run.status === 'running' &&
      (run.language === 'static' ||
        run.language === 'spring-boot' ||
        run.language === 'vite-react' ||
        run.language === 'express') &&
      !!run.previewUrl;

    if (!previewLive) {
      setPhase(
        run.language === 'vite-react' || run.language === 'spring-boot' || run.language === 'express'
          ? 'Đang docker build (npm/Maven) - container chỉ hiện sau khi build xong…'
          : 'Đang chạy…',
      );
    } else {
      setPhase(null);
    }

    // Đang chờ build: poll nhanh. Đã có preview: poll chậm để nhận hết hạn / dừng.
    const intervalMs = previewLive ? 10_000 : 800;

    let cancelled = false;
    const tick = async () => {
      try {
        const next = await getPlaygroundRun(run.id);
        if (!cancelled) setRun(next);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    };
    const id = window.setInterval(() => void tick(), intervalMs);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [run]);

  const previewRedirect = gradingPreviewRedirectUrl(fromGrading, run);
  useEffect(() => {
    if (!previewRedirect) return;
    openGradingPreview(previewRedirect);
  }, [previewRedirect]);

  const startExecute = async (created: PlaygroundRun) => {
    setRun(created);
    if (created.status === 'needs_entry') {
      setEntryChoice(created.candidates?.[0] ?? '');
      return;
    }
    if (created.status === 'failed') return;
    const started = await executePlaygroundRun(created.id);
    setRun(started);
  };

  const onRun = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      let created: PlaygroundRun;
      if (files && files.length > 0) {
        created = await uploadPlaygroundRun(language, Array.from(files));
      } else if (isStatic) {
        setError('Web tĩnh: upload zip/thư mục, hoặc bấm «Nạp sample web tĩnh»');
        return;
      } else if (isSpring) {
        setError('Spring Boot: upload project (pom.xml + src), hoặc bấm «Nạp sample Shopping»');
        return;
      } else if (isVite) {
        setError('Vite/React: upload project (package.json + src), hoặc bấm «Nạp sample PTUD»');
        return;
      } else if (isExpress) {
        setError('Express: upload project (app.js + package.json), hoặc bấm «Nạp sample CNM»');
        return;
      } else {
        created = await createPlaygroundRun(language, source);
      }
      await startExecute(created);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [files, isExpress, isSpring, isStatic, isVite, language, source]);

  const onSample = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const created = isSpring
        ? await createSampleSpringBootRun()
        : isVite
          ? await createSampleViteReactRun()
          : isExpress
            ? await createSampleExpressRun()
            : await createSampleStaticRun();
      await startExecute(created);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [isExpress, isSpring, isVite]);

  const onConfirmEntry = useCallback(async () => {
    if (!run || !entryChoice) return;
    setBusy(true);
    setError(null);
    try {
      const started = await executePlaygroundRun(run.id, entryChoice);
      setRun(started);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [entryChoice, run]);

  const onStop = useCallback(async () => {
    if (!run) return;
    setBusy(true);
    try {
      const stopped = await stopPlaygroundRun(run.id);
      setRun(stopped);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [run]);

  const terminalText = [
    run?.console.compileLog ? `$ compile\n${run.console.compileLog}` : null,
    run?.console.stdout != null && run.console.stdout !== '' ? run.console.stdout : null,
    run?.console.stderr ? `stderr:\n${run.console.stderr}` : null,
    run?.error ? `error: ${run.error}` : null,
    run?.console.exitCode != null ? `\n[exit ${run.console.exitCode}]` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const showingPreviewHeading =
    isPreviewLang ||
    run?.language === 'static' ||
    run?.language === 'spring-boot' ||
    run?.language === 'vite-react' ||
    run?.language === 'express';

  const statusInfo = statusPill(run);

  if (fromGrading) {
    return (
      <div className="flex max-w-lg flex-col gap-4">
        {gradingBackHref ? (
          <Link
            href={gradingBackHref}
            className="inline-flex w-fit items-center gap-1.5 rounded-md px-1.5 py-0.5 text-caption font-medium text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Quay lại bài chấm
          </Link>
        ) : null}
        <PageHeader
          title="Đang mở giao diện"
          description="Giải nén bài nộp và khởi động preview. Tab này chuyển sang giao diện bài khi sẵn sàng. Preview tự tắt khi hết hạn."
        />
        {run?.status === 'needs_entry' ? (
          <div className="rounded-xl border border-border bg-surface p-4 shadow-sm">
            <p className="text-sm font-medium">Chọn file HTML để mở</p>
            <select
              className="mt-2 flex h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm"
              value={entryChoice}
              onChange={(e) => setEntryChoice(e.target.value)}
            >
              {(run.candidates ?? []).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <Button
              type="button"
              className="mt-2"
              onClick={() => void onConfirmEntry()}
              disabled={busy || !entryChoice}
            >
              Mở file này
            </Button>
          </div>
        ) : null}
        {phase ? <p className="text-sm text-muted-foreground">{phase}</p> : null}
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        {run?.status === 'failed' && run.error && run.error !== error ? (
          <p className="text-sm text-destructive">{run.error}</p>
        ) : null}
        {previewRedirect ? (
          <p className="text-sm text-muted-foreground">Đang chuyển sang giao diện bài…</p>
        ) : null}
        {!phase && !error && !previewRedirect && run?.status !== 'needs_entry' && run?.status !== 'failed' ? (
          <p className="text-sm text-muted-foreground">Đang khởi động…</p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {gradingBackHref && (
        <Link
          href={gradingBackHref}
          className="inline-flex w-fit items-center gap-1.5 rounded-md px-1.5 py-0.5 text-caption font-medium text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Quay lại bài chấm
        </Link>
      )}

      <PageHeader
        title="Thử nghiệm"
        description="Console, web tĩnh, Vite+React (npm build → nginx), hoặc Spring Boot + MariaDB. Lần đầu build image có thể vài phút."
      />

      {phase && (
        <Alert variant="info" role="status">
          <AlertDescription>{phase}</AlertDescription>
        </Alert>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[440px_minmax(0,1fr)]">
        {/* Cột trái: Cấu hình môi trường & Nguồn chạy */}
        <section className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5 shadow-sm">
          <div className="flex flex-col gap-2">
            <span className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
              Ứng dụng Web (Live Preview)
            </span>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Chọn môi trường Web">
              {WEB_LANGUAGES.map((l) => {
                const active = language === l.value;
                return (
                  <button
                    key={l.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onLanguageChange(l.value)}
                    className={cn(
                      'flex flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors',
                      active
                        ? 'border-accent bg-accent-subtle text-accent-strong shadow-sm'
                        : 'border-border bg-surface text-foreground hover:bg-surface-2',
                    )}
                  >
                    <span className="text-small font-semibold">{l.label}</span>
                    <span className="text-caption text-muted-foreground">{l.sub}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
              Ngôn ngữ Console
            </span>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Chọn ngôn ngữ Console">
              {CONSOLE_LANGUAGES.map((l) => {
                const active = language === l.value;
                return (
                  <button
                    key={l.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onLanguageChange(l.value)}
                    className={cn(
                      'flex flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors',
                      active
                        ? 'border-accent bg-accent-subtle text-accent-strong shadow-sm'
                        : 'border-border bg-surface text-foreground hover:bg-surface-2',
                    )}
                  >
                    <span className="text-small font-semibold">{l.label}</span>
                    <span className="text-caption text-muted-foreground">{l.sub}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {!isPreviewLang ? (
            <div className="flex flex-col gap-2">
              <label htmlFor="playground-source" className="text-small font-semibold text-foreground">
                Dán source
              </label>
              <textarea
                id="playground-source"
                className="min-h-[210px] w-full rounded-lg border border-border bg-foreground p-3 font-mono text-small text-background focus:border-accent focus:outline-none"
                value={source}
                onChange={(e) => setSource(e.target.value)}
                spellCheck={false}
              />
            </div>
          ) : (
            <div className="rounded-lg border border-border bg-surface-2 p-3 text-caption text-muted-foreground">
              {isSpring ? (
                <>
                  Upload zip/thư mục có <code className="font-mono text-foreground">pom.xml</code> +{' '}
                  <code className="font-mono text-foreground">src/</code>. Sample:{' '}
                  <code className="font-mono">sample project/22681861_NguyenGiaBao_Shopping</code>. Compose sẽ tạo
                  MariaDB riêng (user/pass trùng mẫu vẫn OK).
                </>
              ) : isVite ? (
                <>
                  Upload zip/thư mục có <code className="font-mono text-foreground">package.json</code>,{' '}
                  <code className="font-mono text-foreground">src/</code>,{' '}
                  <code className="font-mono text-foreground">index.html</code>. Sample:{' '}
                  <code className="font-mono">sample project/PTUD</code>. Build{' '}
                  <code className="font-mono">npm run build</code> rồi nginx SPA.
                </>
              ) : isExpress ? (
                <>
                  Upload zip/thư mục có <code className="font-mono text-foreground">app.js</code> +{' '}
                  <code className="font-mono text-foreground">package.json</code> + views. Sample:{' '}
                  <code className="font-mono">sample project/CNM</code>. Cần env AWS (DynamoDB/S3) trên API host.
                </>
              ) : (
                <>
                  Upload zip hoặc thư mục (giữ path <code className="font-mono text-foreground">html/css/js/img</code>).
                  Sample: <code className="font-mono">sample project/M18_NguyenThanhHuy_22699781</code>.
                </>
              )}
            </div>
          )}

          {/* Upload Dropzones */}
          {isPreviewLang ? (
            <div className="grid grid-cols-2 gap-2.5">
              <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border bg-surface-2 p-3 text-center transition-colors hover:border-accent hover:bg-accent-subtle">
                <FolderUp className="h-4 w-4 text-accent-strong" aria-hidden="true" />
                <span className="text-caption font-semibold text-foreground">Chọn thư mục dự án</span>
                <span className="text-caption text-muted-foreground">Giữ nguyên cấu trúc path</span>
                <input
                  type="file"
                  multiple
                  {...({ webkitdirectory: '', directory: '' } as object)}
                  className="sr-only"
                  onChange={(e) => setFiles(e.target.files)}
                />
              </label>

              <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border bg-surface-2 p-3 text-center transition-colors hover:border-accent hover:bg-accent-subtle">
                <FileArchive className="h-4 w-4 text-accent-strong" aria-hidden="true" />
                <span className="text-caption font-semibold text-foreground">Hoặc chọn file .zip</span>
                <span className="text-caption text-muted-foreground">Giải nén tự động</span>
                <input
                  type="file"
                  accept=".zip,application/zip"
                  className="sr-only"
                  onChange={(e) => setFiles(e.target.files)}
                />
              </label>
            </div>
          ) : (
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-surface-2 px-3 py-2.5 text-caption font-semibold text-foreground transition-colors hover:border-accent hover:bg-accent-subtle">
              <Upload className="h-4 w-4 text-accent-strong" aria-hidden="true" />
              <span>Upload file / zip (tuỳ chọn)</span>
              <input
                type="file"
                multiple
                className="sr-only"
                onChange={(e) => setFiles(e.target.files)}
              />
            </label>
          )}

          {files && files.length > 0 && (
            <div className="flex items-center justify-between rounded-lg border border-accent/30 bg-accent-subtle px-3 py-2 text-caption text-accent-strong">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Đã chọn {files.length} file
              </span>
              <button
                type="button"
                className="font-semibold underline underline-offset-2"
                onClick={() => setFiles(null)}
              >
                Xoá chọn
              </button>
            </div>
          )}

          {run?.status === 'needs_entry' && (
            <div className="flex flex-col gap-2.5 rounded-xl border border-warning/50 border-l-4 border-l-warning bg-warning-subtle p-3.5">
              <p className="text-small font-semibold text-foreground">Chọn file entry</p>
              <select
                aria-label="Chọn file entry"
                className="flex h-10 w-full rounded-md border border-border bg-surface px-3 text-small text-foreground"
                value={entryChoice}
                onChange={(e) => setEntryChoice(e.target.value)}
              >
                {(run.candidates ?? []).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                size="sm"
                className="self-start"
                onClick={() => void onConfirmEntry()}
                disabled={busy || !entryChoice}
              >
                Chạy với entry này
              </Button>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap gap-2 border-t border-border pt-3">
            <Button type="button" className="flex-1" loading={busy} onClick={() => void onRun()} disabled={busy}>
              {!busy && <Play className="h-4 w-4" aria-hidden="true" />}
              {busy ? 'Đang xử lý…' : 'Chạy'}
            </Button>
            {isPreviewLang && (
              <Button type="button" variant="outline" onClick={() => void onSample()} disabled={busy}>
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                {isSpring
                  ? 'Nạp sample Shopping'
                  : isVite
                    ? 'Nạp sample PTUD'
                    : isExpress
                      ? 'Nạp sample CNM'
                      : 'Nạp sample web tĩnh'}
              </Button>
            )}
            {run?.status === 'running' && run.previewUrl && (
              <Button type="button" variant="outline" onClick={() => void onStop()} disabled={busy}>
                <Square className="h-4 w-4" aria-hidden="true" />
                Dừng preview
              </Button>
            )}
          </div>
        </section>

        {/* Cột phải: Stage Preview Web / Terminal */}
        <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-2 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              {showingPreviewHeading ? (
                <Globe className="h-4 w-4 text-accent-strong" aria-hidden="true" />
              ) : (
                <Terminal className="h-4 w-4 text-accent-strong" aria-hidden="true" />
              )}
              <h2 className="text-small font-semibold text-foreground">
                {showingPreviewHeading ? 'Preview web' : 'Terminal'}
              </h2>
              <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
              {run?.entryPath && (
                <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-caption text-muted-foreground">
                  {run.entryPath}
                </span>
              )}
              {run?.expiresAt && (
                <span className="text-caption tabular-nums text-muted-foreground">
                  hết hạn {run.expiresAt}
                </span>
              )}
            </div>

            {run?.previewUrl && (
              <Button asChild size="sm">
                <a href={run.previewUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  Mở giao diện
                </a>
              </Button>
            )}
          </div>

          {run?.previewUrl ? (
            <div className="flex flex-col">
              <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface px-4 py-2 text-caption text-muted-foreground">
                <span className="font-semibold text-foreground">URL:</span>
                <code className="min-w-0 flex-1 truncate rounded border border-border bg-surface-2 px-2 py-0.5 font-mono text-caption text-foreground">
                  {run.previewUrl}
                </code>
              </div>
              <div className="border-b border-border bg-info-subtle px-4 py-2 text-caption text-foreground">
                Preview đang chạy
                {run.language === 'spring-boot'
                  ? ' (Spring + MariaDB - lần đầu build Maven có thể chậm).'
                  : run.language === 'vite-react'
                    ? ' (Vite + React - lần đầu npm install có thể chậm).'
                    : run.language === 'express'
                      ? ' (Express - cần AWS env; list trống nếu chưa cấu hình bảng/bucket).'
                      : ' - mở tab mới để tương tác.'}
              </div>
              <iframe
                title="static-preview"
                src={run.previewUrl}
                className="min-h-[440px] w-full bg-surface"
              />
            </div>
          ) : (
            <div className="flex flex-col">
              {run && (run.status === 'queued' || (run.status === 'running' && !run.previewUrl)) && (
                <div className="border-b border-border bg-surface-2 px-4 py-2 text-caption text-muted-foreground">
                  Vite/Spring: docker build trước, container chỉ xuất hiện sau khi build xong.
                </div>
              )}
              <pre className="min-h-[440px] flex-1 overflow-auto bg-foreground p-4 font-mono text-small text-background whitespace-pre-wrap">
                {run?.status === 'queued' || (run?.status === 'running' && !run.previewUrl)
                  ? 'Đang khởi động…'
                  : terminalText ||
                    (isPreviewLang
                      ? isSpring
                        ? 'Nạp sample Shopping rồi Chạy (đợi Maven build…).'
                        : isVite
                          ? 'Nạp sample PTUD rồi Chạy (đợi npm build…).'
                          : isExpress
                            ? 'Nạp sample CNM rồi Chạy (cần AWS credentials trên API).'
                            : 'Nạp sample hoặc upload rồi Chạy.'
                      : 'Kết quả console hiện ở đây.')}
              </pre>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
