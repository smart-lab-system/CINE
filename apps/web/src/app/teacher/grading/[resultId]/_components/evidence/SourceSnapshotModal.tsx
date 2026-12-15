'use client';

import { useEffect, useState } from 'react';
import { Check, Code2, Copy, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useResultSourceSnapshot } from '@/hooks/useGradingEvidence';

interface SourceSnapshotModalProps {
  resultId: string;
  activeCaseName: string | null;
  open: boolean;
  onClose: () => void;
}

export function SourceSnapshotModal({ resultId, activeCaseName, open, onClose }: SourceSnapshotModalProps) {
  const snapshot = useResultSourceSnapshot(resultId, open);
  const [selectedFile, setSelectedFile] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const highlight = activeCaseName ? snapshot.data?.highlightsByCase[activeCaseName] : undefined;

  useEffect(() => {
    if (!snapshot.data || snapshot.data.files.length === 0) return;
    if (highlight?.file && snapshot.data.files.some((f) => f.path === highlight.file)) {
      setSelectedFile(highlight.file);
    } else if (!selectedFile || !snapshot.data.files.some((f) => f.path === selectedFile)) {
      setSelectedFile(snapshot.data.files[0].path);
    }
  }, [snapshot.data, highlight?.file, selectedFile]);

  if (!open) return null;

  const activeFile = snapshot.data?.files.find((f) => f.path === selectedFile) ?? snapshot.data?.files[0];
  const highlightedLines = new Set(highlight && highlight.file === activeFile?.path ? highlight.lines : []);

  const handleCopy = () => {
    if (!activeFile) return;
    void navigator.clipboard.writeText(activeFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Mã nguồn đã dùng để chạy kiểm thử"
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="flex items-start gap-2.5">
            <Code2 className="mt-0.5 h-5 w-5 text-accent-strong" />
            <div>
              <h3 className="text-base font-bold text-foreground">Mã nguồn đã biên dịch và chạy kiểm thử</h3>
              <p className="text-caption text-muted-foreground">
                Bản chụp nguyên trạng tại thời điểm máy chấm thực thi
                {activeCaseName ? ` · Đang xem cho ca "${activeCaseName}"` : ''}
                {snapshot.data?.compilerInfo ? ` · ${snapshot.data.compilerInfo}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Đóng"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-surface-2"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex flex-1 flex-col overflow-hidden">
          {snapshot.isLoading ? (
            <div className="p-5">
              <Skeleton className="h-72 w-full" />
            </div>
          ) : snapshot.isError || !snapshot.data ? (
            <div className="p-6 text-small text-rose-700">
              Không tải được bản chụp mã nguồn của bài làm này.
            </div>
          ) : (
            <>
              {/* File tabs + copy */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-slate-50 px-5 py-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {snapshot.data.files.map((f) => (
                    <button
                      key={f.path}
                      type="button"
                      onClick={() => setSelectedFile(f.path)}
                      className={`rounded-md border px-3 py-1 font-mono text-xs font-semibold transition-colors ${
                        activeFile?.path === f.path
                          ? 'border-accent/40 bg-accent-subtle text-accent-strong'
                          : 'border-border bg-surface text-muted-foreground hover:bg-surface-2 hover:text-foreground'
                      }`}
                    >
                      {f.path}
                    </button>
                  ))}
                </div>
                <Button type="button" variant="outline" size="sm" onClick={handleCopy}>
                  {copied ? <Check className="mr-1.5 h-3.5 w-3.5 text-emerald-600" /> : <Copy className="mr-1.5 h-3.5 w-3.5" />}
                  {copied ? 'Đã sao chép' : 'Sao chép tệp'}
                </Button>
              </div>

              {highlight && highlight.file === activeFile?.path && (
                <div className="border-b border-amber-200 bg-amber-50 px-5 py-2 text-caption text-amber-950">
                  <strong>Vị trí liên quan đến ca {activeCaseName}:</strong> {highlight.note} (dòng{' '}
                  {highlight.lines.join(', ')})
                </div>
              )}

              {/* Code lines */}
              <div className="flex-1 overflow-auto bg-white font-mono text-xs leading-6">
                {(activeFile?.content ?? '').split(/\r?\n/).map((line, idx) => {
                  const lineNo = idx + 1;
                  const isHighlighted = highlightedLines.has(lineNo);
                  return (
                    <div
                      key={lineNo}
                      className={`flex px-4 ${
                        isHighlighted ? 'border-l-4 border-amber-500 bg-amber-50/90' : 'hover:bg-slate-50'
                      }`}
                    >
                      <span className="w-11 shrink-0 select-none pr-3 text-right tabular-nums text-slate-400">
                        {lineNo}
                      </span>
                      <pre className="whitespace-pre text-slate-900">{line || ' '}</pre>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="flex justify-end border-t border-border bg-slate-50 px-5 py-3">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Đóng
          </Button>
        </div>
      </div>
    </div>
  );
}
