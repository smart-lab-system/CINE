'use client';

import { useMemo, useState } from 'react';
import {
  Camera,
  Check,
  Code2,
  Copy,
  Download,
  FileText,
  Maximize2,
  Play,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useCapturePngObjectUrl, useCaptureRaw, useResultEvidence } from '@/hooks/useGradingEvidence';
import type { ResultEvidenceCaseView, ResultEvidenceView } from '@/lib/api/grading-evidence';
import {
  CASE_STATUS_BADGE_CLASS,
  CASE_STATUS_FULL_LABEL,
  CASE_STATUS_LABEL,
  formatVisibleWhitespace,
  groupLabelVi,
} from '@/lib/evidence-labels';
import { SourceSnapshotModal } from './SourceSnapshotModal';
import { EvidencePlaygroundModal } from './EvidencePlaygroundModal';

type CaseFilter = 'all' | 'fail' | 'error' | 'pass' | 'unrun';
type DiffMode = 'line' | 'columns';
type CaptureViewMode = 'png' | 'text';

function summarizeDiffVi(c: ResultEvidenceCaseView): string | null {
  if (c.status === 'pass') return null;
  if (c.status === 'compile_error') return 'Bài làm không biên dịch được nên máy chấm không thể chạy ca kiểm thử này.';
  if (c.status === 'timeout') return `Chương trình chạy vượt quá thời gian cho phép (${c.ms} ms) và bị máy chấm dừng.`;
  if (c.status === 'runtime_crash') return 'Chương trình gặp lỗi đột ngột trong lúc chạy.';
  if (c.status === 'unrun') return 'Ca kiểm thử này chưa được chạy (bỏ qua do các ca trước đã dừng sớm).';
  const exp = (c.expected ?? '').trim();
  const act = (c.actual ?? '').trim();
  if (!exp && act) {
    return `Bài làm in thừa "${act.slice(0, 60)}" trong khi đáp án chuẩn yêu cầu không in gì.`;
  }
  if (exp && !act) {
    return 'Bài làm không in ra dữ liệu nào trong khi đáp án chuẩn có yêu cầu đầu ra.';
  }
  if (exp && act && exp !== act) {
    return 'Đầu ra bài làm khác với đáp án chuẩn (xem chi tiết từng dòng bên dưới).';
  }
  return 'Kết quả thực thi không khớp với yêu cầu của ca kiểm thử.';
}

function buildLineDiffRows(expected: string | null, actual: string) {
  const expLines = expected === null ? [] : expected.replace(/\r\n/g, '\n').split('\n');
  const actLines = actual.replace(/\r\n/g, '\n').split('\n');
  const maxLen = Math.max(expLines.length, actLines.length);
  const rows: { lineNo: number; expected: string | null; actual: string | null; equal: boolean }[] = [];
  for (let i = 0; i < maxLen; i++) {
    const e = i < expLines.length ? expLines[i] : null;
    const a = i < actLines.length ? actLines[i] : null;
    rows.push({ lineNo: i + 1, expected: e, actual: a, equal: e === a });
  }
  return rows;
}

export function SandboxEvidenceInspector({
  resultId,
  initialEvidence,
}: {
  resultId: string;
  initialEvidence?: ResultEvidenceView;
}) {
  const query = useResultEvidence(initialEvidence ? undefined : resultId);
  const evidence = initialEvidence ?? query.data;

  const [filter, setFilter] = useState<CaseFilter>('all');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [diffMode, setDiffMode] = useState<DiffMode>('line');
  const [showWhitespace, setShowWhitespace] = useState(true);
  const [copiedInput, setCopiedInput] = useState(false);
  const [captureView, setCaptureView] = useState<CaptureViewMode>('png');
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [playgroundOpen, setPlaygroundOpen] = useState(false);

  const cases = evidence?.cases ?? [];

  const counts = useMemo(() => {
    let fail = 0;
    let error = 0;
    let pass = 0;
    let unrun = 0;
    for (const c of cases) {
      if (c.status === 'fail') fail++;
      else if (c.status === 'timeout' || c.status === 'runtime_crash' || c.status === 'compile_error') error++;
      else if (c.status === 'pass' || c.status === 'ran') pass++;
      else unrun++;
    }
    return { all: cases.length, fail, error, pass, unrun };
  }, [cases]);

  const filteredCases = useMemo(() => {
    return cases.filter((c) => {
      if (filter === 'all') return true;
      if (filter === 'fail') return c.status === 'fail';
      if (filter === 'error') return c.status === 'timeout' || c.status === 'runtime_crash' || c.status === 'compile_error';
      if (filter === 'pass') return c.status === 'pass' || c.status === 'ran';
      return c.status === 'unrun';
    });
  }, [cases, filter]);

  const bundleCases = filteredCases.filter((c) => c.origin === 'bundle');
  const adHocCases = filteredCases.filter((c) => c.origin === 'ad_hoc');

  const selectedCase = useMemo(() => {
    if (selectedKey) {
      const found = cases.find((c) => c.key === selectedKey);
      if (found) return found;
    }
    return filteredCases[0] ?? cases[0] ?? null;
  }, [cases, filteredCases, selectedKey]);

  const captureId = selectedCase?.capture?.id ?? null;
  const pngState = useCapturePngObjectUrl(captureId, Boolean(captureId) && captureView === 'png');
  const rawState = useCaptureRaw(captureId, Boolean(captureId) && captureView === 'text');

  if (!initialEvidence && query.isLoading) {
    return <Skeleton className="h-96 w-full rounded-2xl" />;
  }

  if (!evidence || cases.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-surface p-8 text-center text-small text-muted-foreground">
        Bài làm này chưa có kết quả chạy kiểm thử trong máy chấm.
      </div>
    );
  }

  const diffRows = selectedCase ? buildLineDiffRows(selectedCase.expected, selectedCase.actual) : [];
  const diffSummary = selectedCase ? summarizeDiffVi(selectedCase) : null;
  const linkedVerdictErrors = selectedCase
    ? evidence.verdictErrors.filter((err) => selectedCase.linkedRules.includes(err.ruleKey))
    : [];

  const renderText = (val: string | null) => {
    if (val === null) return '';
    return showWhitespace ? formatVisibleWhitespace(val) : val;
  };

  const handleCopyInput = () => {
    if (!selectedCase) return;
    void navigator.clipboard.writeText(selectedCase.input);
    setCopiedInput(true);
    setTimeout(() => setCopiedInput(false), 1600);
  };

  const handleDownloadPng = () => {
    if (!pngState.url || !selectedCase) return;
    const a = document.createElement('a');
    a.href = pngState.url;
    a.download = `bang-chung-${evidence.studentMssv}-${selectedCase.name}.png`;
    a.click();
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(280px,35%)_minmax(0,65%)]">
      {/* CỘT TRÁI (35%): Bộ lọc + 2 nhóm ca kiểm thử */}
      <aside className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-3.5 shadow-sm">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['all', `Tất cả (${counts.all})`],
              ['fail', `Sai (${counts.fail})`],
              ['error', `Quá giờ / Lỗi (${counts.error})`],
              ['pass', `Đạt (${counts.pass})`],
              ['unrun', `Chưa chạy (${counts.unrun})`],
            ] as [CaseFilter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                filter === id
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-border bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-4 overflow-y-auto pr-0.5" style={{ maxHeight: '760px' }}>
          {/* Nhóm 1: Bộ kiểm thử chuẩn của đề */}
          <div>
            <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              <span>Bộ kiểm thử chuẩn của đề</span>
              <span>{bundleCases.length} ca</span>
            </div>
            <div className="flex flex-col gap-1.5">
              {bundleCases.map((c) => {
                const active = selectedCase?.key === c.key;
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setSelectedKey(c.key)}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-all ${
                      active
                        ? 'border-emerald-500 bg-emerald-50/40 ring-1 ring-emerald-400'
                        : 'border-border/80 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-mono text-xs font-semibold text-foreground">{c.name}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span>{groupLabelVi(c.group)}</span>
                        {c.linkedRules.map((r) => (
                          <span key={r} className="rounded bg-rose-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-800">
                            {r}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end">
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                          CASE_STATUS_BADGE_CLASS[c.status]
                        }`}
                      >
                        {CASE_STATUS_LABEL[c.status]}
                      </span>
                      <span className="mt-0.5 text-[10px] tabular-nums text-muted-foreground">
                        {c.ms > 0 ? `${c.ms}ms` : '—'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Nhóm 2: Ca kiểm tra AI tự tạo thêm */}
          {adHocCases.length > 0 && (
            <div>
              <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] font-bold uppercase tracking-wider text-indigo-700">
                <span className="inline-flex items-center gap-1">
                  <Sparkles className="h-3.5 w-3.5" /> Ca kiểm tra AI tự tạo thêm
                </span>
                <span>{adHocCases.length} ca</span>
              </div>
              <div className="flex flex-col gap-1.5">
                {adHocCases.map((c) => {
                  const active = selectedCase?.key === c.key;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => setSelectedKey(c.key)}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-all ${
                        active
                          ? 'border-indigo-500 bg-indigo-50/40 ring-1 ring-indigo-400'
                          : 'border-indigo-100 bg-white hover:bg-indigo-50/30'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-mono text-xs font-semibold text-foreground">{c.name}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
                          <span>Kiểm tra biên bổ sung</span>
                          {c.linkedRules.map((r) => (
                            <span key={r} className="rounded bg-rose-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-800">
                              {r}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end">
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                            CASE_STATUS_BADGE_CLASS[c.status]
                          }`}
                        >
                          {CASE_STATUS_LABEL[c.status]}
                        </span>
                        <span className="mt-0.5 text-[10px] tabular-nums text-muted-foreground">
                          {c.ms > 0 ? `${c.ms}ms` : '—'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* CỘT PHẢI (65%): Chi tiết ca kiểm thử + So sánh đầu ra + Bằng chứng chạy thực INLINE */}
      {selectedCase && (
        <section className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5 shadow-sm">
          {/* Header ca kiểm thử */}
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-mono text-lg font-bold text-foreground">{selectedCase.name}</h3>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-caption font-semibold ${
                    CASE_STATUS_BADGE_CLASS[selectedCase.status]
                  }`}
                >
                  {CASE_STATUS_FULL_LABEL[selectedCase.status]}
                </span>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-caption text-slate-700">
                  Nhóm {groupLabelVi(selectedCase.group)}
                </span>
              </div>
              <p className="mt-1 text-caption text-muted-foreground">
                Thời gian chạy: <strong>{selectedCase.ms > 0 ? `${selectedCase.ms} ms` : 'Không ghi nhận'}</strong>
                {selectedCase.capture && (
                  <span className="ml-2 inline-flex items-center gap-1 font-medium text-emerald-700">
                    <ShieldCheck className="h-3.5 w-3.5" /> Đã chụp console nguyên bản từ máy chấm (không chỉnh sửa)
                  </span>
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {evidence.hasSourceSnapshot && (
                <Button type="button" variant="outline" size="sm" onClick={() => setSourceOpen(true)}>
                  <Code2 className="mr-1.5 h-3.5 w-3.5" />
                  Xem mã nguồn đã chạy
                </Button>
              )}
              <Button type="button" size="sm" onClick={() => setPlaygroundOpen(true)}>
                <Play className="mr-1.5 h-3.5 w-3.5" />
                Chạy thử với dữ liệu khác
              </Button>
            </div>
          </div>

          {/* Thanh chuyển chế độ so sánh + dấu cách/xuống dòng */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-border bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => setDiffMode('line')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  diffMode === 'line' ? 'bg-white text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                So sánh từng dòng
              </button>
              <button
                type="button"
                onClick={() => setDiffMode('columns')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  diffMode === 'columns' ? 'bg-white text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Xem song song 3 cột
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={showWhitespace}
                  onChange={(e) => setShowWhitespace(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-border"
                />
                Hiện dấu cách &amp; xuống dòng (· / ↵)
              </label>
              <Button type="button" variant="outline" size="sm" onClick={handleCopyInput}>
                {copiedInput ? <Check className="mr-1 h-3.5 w-3.5 text-emerald-600" /> : <Copy className="mr-1 h-3.5 w-3.5" />}
                {copiedInput ? 'Đã chép' : 'Sao chép đầu vào'}
              </Button>
            </div>
          </div>

          {/* Tóm tắt sai lệch bằng tiếng Việt */}
          {diffSummary && (
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-2.5 text-small text-rose-900">
              <strong>Tóm tắt sai lệch:</strong> {diffSummary}
            </div>
          )}

          {/* Chế độ 1: So sánh từng dòng (nền sáng dễ đọc) */}
          {diffMode === 'line' ? (
            <div className="flex flex-col gap-3">
              <div className="rounded-xl border border-border bg-slate-50/60">
                <div className="flex items-center justify-between border-b border-border px-3.5 py-2 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                  <span>Dữ liệu đầu vào</span>
                  <span>{selectedCase.input.length} ký tự</span>
                </div>
                <pre className="max-h-36 overflow-auto whitespace-pre-wrap p-3 font-mono text-xs text-slate-800">
                  {selectedCase.input ? renderText(selectedCase.input) : '(trống)'}
                </pre>
              </div>

              <div className="overflow-hidden rounded-xl border border-border bg-white">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-slate-50 px-3.5 py-2">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                    Đối chiếu từng dòng đầu ra
                  </span>
                  <div className="flex items-center gap-3 text-[11px] font-medium">
                    <span className="inline-flex items-center gap-1 text-emerald-700">
                      <span className="h-2.5 w-2.5 rounded-xs border border-emerald-400 bg-emerald-100" /> Đáp án chuẩn
                    </span>
                    <span className="inline-flex items-center gap-1 text-rose-700">
                      <span className="h-2.5 w-2.5 rounded-xs border border-rose-400 bg-rose-100" /> Bài làm in ra (lệch)
                    </span>
                  </div>
                </div>
                <div className="divide-y divide-border/60 font-mono text-xs">
                  {diffRows.length === 0 ? (
                    <div className="p-3 text-muted-foreground">(Không có dữ liệu đầu ra)</div>
                  ) : (
                    diffRows.map((row) => (
                      <div key={row.lineNo} className="flex flex-col">
                        {row.equal ? (
                          <div className="flex items-start px-3 py-1.5 text-slate-800">
                            <span className="w-8 shrink-0 text-right pr-3 text-slate-400">{row.lineNo}</span>
                            <span className="w-20 shrink-0 text-[11px] font-sans font-medium text-emerald-700">Khớp</span>
                            <span className="whitespace-pre-wrap break-all">{renderText(row.actual)}</span>
                          </div>
                        ) : (
                          <>
                            {row.expected !== null && (
                              <div className="flex items-start bg-emerald-50/70 px-3 py-1.5 text-emerald-950">
                                <span className="w-8 shrink-0 text-right pr-3 text-emerald-600">{row.lineNo}</span>
                                <span className="w-20 shrink-0 text-[11px] font-sans font-semibold text-emerald-700">Đáp án</span>
                                <span className="whitespace-pre-wrap break-all">{renderText(row.expected) || '(trống)'}</span>
                              </div>
                            )}
                            {row.actual !== null && (
                              <div className="flex items-start bg-rose-50/80 px-3 py-1.5 text-rose-950">
                                <span className="w-8 shrink-0 text-right pr-3 text-rose-500">{row.lineNo}</span>
                                <span className="w-20 shrink-0 text-[11px] font-sans font-semibold text-rose-700">Bài làm</span>
                                <span className="whitespace-pre-wrap break-all">{renderText(row.actual) || '(trống)'}</span>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* Chế độ 2: Xem song song 3 cột */
            <div className="grid gap-3 md:grid-cols-3">
              <div className="rounded-xl border border-border bg-slate-50/60">
                <div className="border-b border-border px-3 py-2 text-[11px] font-bold uppercase text-muted-foreground">
                  Dữ liệu đầu vào
                </div>
                <pre className="max-h-56 overflow-auto whitespace-pre-wrap p-3 font-mono text-xs text-slate-800">
                  {selectedCase.input ? renderText(selectedCase.input) : '(trống)'}
                </pre>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/40">
                <div className="border-b border-emerald-200 px-3 py-2 text-[11px] font-bold uppercase text-emerald-800">
                  Đáp án chuẩn
                </div>
                <pre className="max-h-56 overflow-auto whitespace-pre-wrap p-3 font-mono text-xs text-emerald-950">
                  {selectedCase.expected !== null ? renderText(selectedCase.expected) || '(không in gì)' : '(ca tự tạo)'}
                </pre>
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50/40">
                <div className="border-b border-rose-200 px-3 py-2 text-[11px] font-bold uppercase text-rose-800">
                  Bài làm in ra
                </div>
                <pre className="max-h-56 overflow-auto whitespace-pre-wrap p-3 font-mono text-xs text-rose-950">
                  {selectedCase.actual ? renderText(selectedCase.actual) : '(không in gì)'}
                </pre>
              </div>
            </div>
          )}

          {/* Liên kết lỗi rubric */}
          {linkedVerdictErrors.length > 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
              <p className="text-caption font-semibold text-amber-950">Lỗi trừ điểm liên quan đến ca kiểm thử này</p>
              <ul className="mt-1.5 space-y-1 text-caption text-amber-900">
                {linkedVerdictErrors.map((err) => (
                  <li key={err.ruleKey}>
                    <span className="font-mono font-bold">{err.ruleKey}</span>: {err.note}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="rounded-xl border border-border bg-slate-50/60 px-3.5 py-2.5 text-caption text-muted-foreground">
              Ca kiểm thử này hiện không làm trừ điểm nào trong bảng điểm của sinh viên.
            </div>
          )}

          {/* BẰNG CHỨNG CHẠY THỰC TỪ MÁY CHẤM (HIỂN THỊ TRỰC TIẾP INLINE NGAY BÊN DƯỚI) */}
          <div className="overflow-hidden rounded-2xl border border-slate-300 bg-slate-950 text-slate-100 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-4 py-3">
              <div className="flex items-center gap-2">
                <Camera className="h-4 w-4 text-emerald-400" />
                <div>
                  <h4 className="text-small font-semibold text-white">
                    Bằng chứng chạy thực từ máy chấm (Console nguyên bản)
                  </h4>
                  {selectedCase.capture && (
                    <p className="text-[11px] text-slate-400">
                      Máy chấm: {selectedCase.capture.workerNode} · Chụp lúc{' '}
                      {new Date(selectedCase.capture.capturedAt).toLocaleString('vi-VN')} · Mã niêm phong:{' '}
                      <span className="font-mono text-emerald-300">{selectedCase.capture.sealId}</span>
                    </p>
                  )}
                </div>
              </div>

              {selectedCase.capture && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="inline-flex rounded-lg border border-slate-700 bg-slate-800 p-0.5">
                    <button
                      type="button"
                      onClick={() => setCaptureView('png')}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
                        captureView === 'png' ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <Camera className="h-3.5 w-3.5" /> Ảnh chụp (.png)
                    </button>
                    <button
                      type="button"
                      onClick={() => setCaptureView('text')}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
                        captureView === 'text' ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <FileText className="h-3.5 w-3.5" /> Văn bản gốc
                    </button>
                  </div>

                  {captureView === 'png' && pngState.url && (
                    <>
                      <button
                        type="button"
                        onClick={() => setLightboxOpen(true)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                      >
                        <Maximize2 className="h-3.5 w-3.5" /> Phóng to
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadPng}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                      >
                        <Download className="h-3.5 w-3.5" /> Tải ảnh
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {selectedCase.capture && !selectedCase.capture.integrityValid && (
              <div className="flex items-center gap-2 border-b border-rose-800 bg-rose-950/90 px-4 py-2 text-xs text-rose-200">
                <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
                <span>Cảnh báo toàn vẹn: Dữ liệu bản chụp không khớp mã niêm phong gốc.</span>
              </div>
            )}

            <div className="p-4">
              {!selectedCase.capture ? (
                <p className="text-xs text-slate-400">
                  Lượt chấm này được thực hiện trước khi bật tính năng chụp ảnh console nguyên bản từ máy chấm.
                </p>
              ) : captureView === 'png' ? (
                pngState.loading ? (
                  <div className="h-48 animate-pulse rounded-lg bg-slate-800" />
                ) : pngState.error ? (
                  <p className="text-xs text-rose-300">{pngState.error}</p>
                ) : pngState.url ? (
                  <img
                    src={pngState.url}
                    alt={`Ảnh chụp console nguyên bản của máy chấm cho ca ${selectedCase.name}`}
                    className="w-full rounded-lg border border-slate-800 bg-slate-900"
                  />
                ) : null
              ) : rawState.isLoading ? (
                <div className="h-40 animate-pulse rounded-lg bg-slate-800" />
              ) : rawState.data ? (
                <pre className="max-h-72 overflow-auto whitespace-pre-wrap font-mono text-xs leading-5 text-slate-200">
                  {[
                    `[CINE WORKER CAPTURE] ${rawState.data.capturedAt} | Node: ${rawState.data.workerNode}`,
                    rawState.data.compilerCmd ? `$ ${rawState.data.compilerCmd}` : null,
                    rawState.data.runCmd ? `$ ${rawState.data.runCmd}` : null,
                    `--- stdin ---\n${rawState.data.stdinText || '(empty)'}`,
                    `--- stdout (raw) ---\n${rawState.data.rawStdout || '(empty)'}`,
                    rawState.data.rawStderr ? `--- stderr ---\n${rawState.data.rawStderr}` : null,
                    `[EXIT=${rawState.data.exitCode ?? '?'} | WALL=${rawState.data.wallMs}ms | SEAL=${rawState.data.sealId}]`,
                  ]
                    .filter(Boolean)
                    .join('\n')}
                </pre>
              ) : (
                <p className="text-xs text-rose-300">Không tải được nhật ký console nguyên bản.</p>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Lightbox phóng to ảnh PNG */}
      {lightboxOpen && pngState.url && selectedCase && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Phóng to ảnh chụp console máy chấm"
          onClick={() => setLightboxOpen(false)}
        >
          <div className="relative max-h-[92vh] max-w-6xl overflow-auto rounded-2xl border border-slate-700 bg-slate-950 p-3" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              aria-label="Đóng phóng to"
              onClick={() => setLightboxOpen(false)}
              className="absolute right-4 top-4 rounded-full bg-slate-800 p-2 text-white hover:bg-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={pngState.url}
              alt={`Ảnh chụp console phóng to cho ca ${selectedCase.name}`}
              className="max-h-[85vh] w-auto rounded-lg"
            />
          </div>
        </div>
      )}

      {/* Modal xem mã nguồn đã biên dịch */}
      <SourceSnapshotModal
        resultId={resultId}
        activeCaseName={selectedCase?.name ?? null}
        open={sourceOpen}
        onClose={() => setSourceOpen(false)}
      />

      {/* Modal chạy thử trực tiếp 2 cột */}
      <EvidencePlaygroundModal
        resultId={resultId}
        studentLabel={`${evidence.studentName} (${evidence.studentMssv})`}
        initialCaseName={selectedCase?.name}
        initialInput={selectedCase?.input ?? ''}
        initialExpected={selectedCase?.expected ?? ''}
        open={playgroundOpen}
        onClose={() => setPlaygroundOpen(false)}
      />
    </div>
  );
}
