'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Play, ShieldCheck, X, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useRunEvidencePlayground } from '@/hooks/useGradingEvidence';

interface EvidencePlaygroundModalProps {
  resultId: string;
  studentLabel: string;
  initialCaseName?: string;
  initialInput?: string;
  initialExpected?: string;
  open: boolean;
  onClose: () => void;
}

const EDGE_PRESETS = [
  { label: 'Danh sách rỗng (n = 0)', stdin: '0\n', expected: '' },
  { label: 'Số lượng âm (n = -3)', stdin: '-3\n', expected: '' },
  { label: '1 phần tử duy nhất', stdin: '1\n22120001 8.5\n', expected: '22120001 8.5\n' },
];

export function EvidencePlaygroundModal({
  resultId,
  studentLabel,
  initialCaseName,
  initialInput = '',
  initialExpected = '',
  open,
  onClose,
}: EvidencePlaygroundModalProps) {
  const [stdin, setStdin] = useState(initialInput);
  const [expected, setExpected] = useState(initialExpected);
  const runMutation = useRunEvidencePlayground(resultId);

  useEffect(() => {
    if (open) {
      setStdin(initialInput);
      setExpected(initialExpected);
      runMutation.reset();
    }
  }, [open, initialInput, initialExpected]);

  if (!open) return null;

  const out = runMutation.data;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Chạy thử bài làm trực tiếp"
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div>
            <h3 className="text-base font-bold text-foreground">Chạy thử bài làm trực tiếp</h3>
            <p className="text-caption text-muted-foreground">
              Bài làm của <strong>{studentLabel}</strong>
              {initialCaseName ? ` · Đã điền sẵn dữ liệu từ ca "${initialCaseName}"` : ''}
            </p>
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

        {/* 2-column body */}
        <div className="grid flex-1 gap-5 overflow-auto p-5 md:grid-cols-2">
          {/* Left column: inputs & presets */}
          <div className="flex flex-col gap-3">
            <div>
              <p className="mb-1.5 text-caption font-semibold text-muted-foreground">Mẫu dữ liệu biên nhanh</p>
              <div className="flex flex-wrap gap-1.5">
                {EDGE_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setStdin(p.stdin);
                      setExpected(p.expected);
                    }}
                    className="rounded-full border border-border bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="playground-stdin" className="text-caption font-semibold text-foreground">
                Dữ liệu đầu vào
              </label>
              <textarea
                id="playground-stdin"
                rows={7}
                value={stdin}
                onChange={(e) => setStdin(e.target.value)}
                placeholder="Nhập dữ liệu đầu vào cần thử..."
                className="w-full rounded-xl border border-border bg-white p-3 font-mono text-xs text-foreground focus:border-accent focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="playground-expected" className="text-caption font-semibold text-foreground">
                Đáp án kỳ vọng (không bắt buộc — để hệ thống tự đối chiếu Khớp / Lệch)
              </label>
              <textarea
                id="playground-expected"
                rows={4}
                value={expected}
                onChange={(e) => setExpected(e.target.value)}
                placeholder="Bỏ trống nếu chỉ muốn xem chương trình in ra gì..."
                className="w-full rounded-xl border border-border bg-white p-3 font-mono text-xs text-foreground focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          {/* Right column: live execution output */}
          <div className="flex flex-col gap-3 rounded-xl border border-border bg-slate-50/70 p-4">
            <div className="flex items-center justify-between">
              <span className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
                Kết quả chạy trực tiếp
              </span>
              {out && out.matchedExpected !== null && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-caption font-semibold ${
                    out.matchedExpected
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {out.matchedExpected ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" /> Khớp đáp án kỳ vọng
                    </>
                  ) : (
                    <>
                      <XCircle className="h-3.5 w-3.5" /> Lệch đáp án kỳ vọng
                    </>
                  )}
                </span>
              )}
            </div>

            {runMutation.isPending ? (
              <div className="flex flex-1 items-center justify-center text-small text-muted-foreground">
                Đang biên dịch và chạy bài làm trong môi trường cách ly...
              </div>
            ) : runMutation.isError ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-small text-rose-800">
                {runMutation.error instanceof Error ? runMutation.error.message : 'Không thể chạy thử bài làm.'}
              </div>
            ) : !out ? (
              <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-white/70 p-6 text-center text-small text-muted-foreground">
                <p>Chỉnh sửa dữ liệu đầu vào ở cột bên trái rồi nhấn <strong>Chạy kiểm chứng ngay</strong>.</p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2 text-caption">
                  <span className="rounded-md bg-white px-2.5 py-1 font-semibold text-foreground shadow-xs">
                    {out.statusLabel}
                  </span>
                  <span className="text-muted-foreground">Thời gian: {out.wallMs} ms</span>
                  {out.exitCode !== null && (
                    <span className="text-muted-foreground">Mã thoát: {out.exitCode}</span>
                  )}
                </div>

                <div>
                  <p className="mb-1 text-caption font-semibold text-muted-foreground">Đầu ra chương trình</p>
                  <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-white p-3 font-mono text-xs text-slate-900">
                    {out.stdout || '(không in ra gì)'}
                  </pre>
                </div>

                {out.stderr && (
                  <div>
                    <p className="mb-1 text-caption font-semibold text-rose-700">Thông báo lỗi</p>
                    <pre className="max-h-36 overflow-auto whitespace-pre-wrap rounded-lg border border-rose-200 bg-rose-50 p-3 font-mono text-xs text-rose-900">
                      {out.stderr}
                    </pre>
                  </div>
                )}
              </div>
            )}

            <div className="mt-auto flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>Lượt chạy thử hoàn toàn cách ly, không làm thay đổi điểm đã chấm hay bằng chứng gốc.</span>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-border bg-slate-50 px-5 py-3">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Đóng
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={runMutation.isPending}
            onClick={() => runMutation.mutate({ stdin, expected: expected.trim() ? expected : undefined })}
          >
            <Play className="mr-1.5 h-3.5 w-3.5" />
            {runMutation.isPending ? 'Đang chạy...' : 'Chạy kiểm chứng ngay'}
          </Button>
        </div>
      </div>
    </div>
  );
}
