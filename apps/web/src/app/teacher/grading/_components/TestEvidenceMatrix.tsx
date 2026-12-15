'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, Flag, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type {
  MatrixCaseColumn,
  MatrixCell,
  MatrixStudentRow,
  SessionEvidenceMatrixView,
} from '@/lib/api/grading-evidence';
import { CASE_STATUS_BADGE_CLASS, CASE_STATUS_FULL_LABEL, CASE_STATUS_LABEL, groupLabelVi } from '@/lib/evidence-labels';

interface TestEvidenceMatrixProps {
  sessionId: string;
  matrix: SessionEvidenceMatrixView;
  onToggleFlag: (caseName: string, reason?: string) => void;
  togglingCase?: string | null;
}

export function TestEvidenceMatrix({
  sessionId,
  matrix,
  onToggleFlag,
  togglingCase,
}: TestEvidenceMatrixProps) {
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [highlightErrorsOnly, setHighlightErrorsOnly] = useState(false);
  const [quickCell, setQuickCell] = useState<{ row: MatrixStudentRow; col: MatrixCaseColumn; cell: MatrixCell } | null>(
    null,
  );

  const groups = useMemo(() => {
    const set = new Set<string>();
    for (const c of matrix.columns) set.add(c.group);
    return Array.from(set);
  }, [matrix.columns]);

  const visibleColumns = useMemo(() => {
    if (groupFilter === 'all') return matrix.columns;
    return matrix.columns.filter((c) => c.group === groupFilter);
  }, [matrix.columns, groupFilter]);

  if (matrix.columns.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-surface p-8 text-center text-small text-muted-foreground">
        Chưa có dữ liệu chạy kiểm thử trong máy chấm cho phiên này.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Cảnh báo bất thường bộ ca kiểm thử (>= 80% bài biên dịch được bị sai) */}
      {matrix.anomalies.map((an) => {
        const isFlagged = matrix.flaggedCases.includes(an.caseName);
        return (
          <div
            key={an.caseName}
            role="status"
            className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
              isFlagged
                ? 'border-emerald-300 bg-emerald-50/70 text-emerald-950'
                : 'border-amber-300 bg-amber-50 text-amber-950'
            }`}
          >
            <div className="flex items-start gap-3">
              {isFlagged ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              ) : (
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              )}
              <div>
                <p className="text-small font-semibold">
                  {isFlagged ? `Đã gắn cờ rà soát ca "${an.caseName}"` : `Bất thường ở ca "${an.caseName}"`}{' '}
                  <span className="ml-1 rounded-full bg-amber-200/70 px-2 py-0.5 text-caption font-medium text-amber-950">
                    {an.failCount}/{an.compiledCount} bài sai
                  </span>
                </p>
                <p className="mt-0.5 text-caption opacity-90">{an.message}</p>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              variant={isFlagged ? 'default' : 'outline'}
              disabled={togglingCase === an.caseName}
              onClick={() => onToggleFlag(an.caseName, an.message)}
            >
              <Flag className="mr-1.5 h-3.5 w-3.5" />
              {isFlagged ? 'Đã gắn cờ rà soát' : 'Gắn cờ rà soát cột này'}
            </Button>
          </div>
        );
      })}

      {/* Thanh bộ lọc nhóm + chỉ làm nổi bật ô lỗi */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-caption font-medium text-muted-foreground">Nhóm kiểm thử:</span>
          <button
            type="button"
            onClick={() => setGroupFilter('all')}
            className={`rounded-full border px-3 py-1 text-caption font-semibold transition-colors ${
              groupFilter === 'all'
                ? 'border-accent/40 bg-accent-subtle text-accent-strong'
                : 'border-border bg-surface text-muted-foreground hover:bg-surface-2 hover:text-foreground'
            }`}
          >
            Tất cả ({matrix.columns.length})
          </button>
          {groups.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setGroupFilter(g)}
              className={`rounded-full border px-3 py-1 text-caption font-semibold transition-colors ${
                groupFilter === g
                  ? 'border-accent/40 bg-accent-subtle text-accent-strong'
                  : 'border-border bg-surface text-muted-foreground hover:bg-surface-2 hover:text-foreground'
              }`}
            >
              {groupLabelVi(g)}
            </button>
          ))}
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-caption text-muted-foreground">
          <input
            type="checkbox"
            checked={highlightErrorsOnly}
            onChange={(e) => setHighlightErrorsOnly(e.target.checked)}
            className="h-4 w-4 rounded border-border"
          />
          Chỉ làm nổi bật ô lỗi
        </label>
      </div>

      {/* Bảng ma trận Sinh viên × Ca kiểm thử (highlight toàn bộ cột khi gắn cờ rà soát) */}
      <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
        <table className="w-full border-collapse text-left text-small">
          <thead>
            <tr className="border-b border-border bg-slate-50/80">
              <th className="sticky left-0 z-10 min-w-[200px] border-r border-border bg-slate-50 px-4 py-3 text-caption font-semibold uppercase tracking-wide text-muted-foreground">
                Sinh viên
              </th>
              {visibleColumns.map((col) => {
                const flagged = col.isFlagged;
                return (
                  <th
                    key={col.name}
                    data-flagged-col={flagged ? 'true' : 'false'}
                    className={`min-w-[116px] border-r border-border px-2.5 py-2.5 text-center align-top transition-colors ${
                      flagged ? 'bg-amber-100/80 ring-2 ring-inset ring-amber-400/80' : ''
                    }`}
                  >
                    <div className="flex flex-col items-center gap-1">
                      <span className="font-mono text-xs font-semibold text-foreground">{col.name}</span>
                      <span className="text-[11px] font-normal text-muted-foreground">{groupLabelVi(col.group)}</span>
                      <button
                        type="button"
                        onClick={() => onToggleFlag(col.name)}
                        disabled={togglingCase === col.name}
                        className={`mt-0.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                          flagged
                            ? 'bg-amber-500 text-white hover:bg-amber-600'
                            : 'bg-slate-200/70 text-slate-700 hover:bg-amber-200/80'
                        }`}
                      >
                        <Flag className="h-3 w-3" />
                        {flagged ? 'Cần rà soát' : 'Gắn cờ'}
                      </button>
                    </div>
                  </th>
                );
              })}
              <th className="min-w-[120px] px-3 py-3 text-center text-caption font-semibold uppercase tracking-wide text-muted-foreground">
                AI kiểm tra thêm
              </th>
            </tr>
          </thead>

          <tbody>
            {matrix.rows.map((row) => (
              <tr key={row.resultId} className="border-b border-border/70 last:border-b-0 hover:bg-slate-50/40">
                <td className="sticky left-0 z-10 border-r border-border bg-surface px-4 py-2.5">
                  <div className="flex flex-col">
                    <div className="flex items-center gap-1.5">
                      <Link
                        href={`/teacher/grading/${row.resultId}?sessionId=${sessionId}`}
                        className="font-semibold text-foreground hover:text-accent-strong hover:underline"
                      >
                        {row.studentName || row.studentMssv}
                      </Link>
                      {row.aborted && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                          Dừng sớm
                        </span>
                      )}
                    </div>
                    <span className="text-caption tabular-nums text-muted-foreground">
                      {row.studentMssv} · {row.score !== null ? `${row.score.toFixed(1)}đ` : 'Chưa có điểm'}
                    </span>
                  </div>
                </td>

                {visibleColumns.map((col) => {
                  const cell = row.cells[col.name] ?? {
                    caseName: col.name,
                    status: row.compileOk ? 'unrun' : 'compile_error',
                    ms: 0,
                    captureId: null,
                    diff: null,
                  };
                  const isDimmed = highlightErrorsOnly && cell.status === 'pass';
                  return (
                    <td
                      key={col.name}
                      data-flagged-cell={col.isFlagged ? 'true' : 'false'}
                      className={`border-r border-border/60 p-1.5 text-center transition-colors ${
                        col.isFlagged ? 'bg-amber-50/90' : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setQuickCell({ row, col, cell })}
                        className={`flex w-full flex-col items-center justify-center rounded-lg border px-2 py-1.5 text-xs transition-all hover:shadow-sm ${
                          CASE_STATUS_BADGE_CLASS[cell.status]
                        } ${col.isFlagged ? 'ring-1 ring-amber-400' : ''} ${isDimmed ? 'opacity-25' : ''}`}
                      >
                        <span className="font-semibold">{CASE_STATUS_LABEL[cell.status]}</span>
                        <span className="text-[10px] tabular-nums opacity-80">
                          {cell.ms > 0 ? `${cell.ms}ms` : '—'}
                        </span>
                      </button>
                    </td>
                  );
                })}

                <td className="px-3 py-2 text-center">
                  {row.probeCount > 0 ? (
                    <Link
                      href={`/teacher/grading/${row.resultId}?sessionId=${sessionId}`}
                      className={`inline-flex flex-col items-center rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                        row.probeIssues > 0
                          ? 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span>+{row.probeCount} ca</span>
                      <span className="text-[10px] font-normal">
                        {row.probeIssues > 0 ? `${row.probeIssues} phát hiện lỗi` : 'Đạt hết'}
                      </span>
                    </Link>
                  ) : (
                    <span className="text-caption text-muted-foreground">Không có</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>

          <tfoot>
            <tr className="border-t-2 border-border bg-slate-50/90 font-semibold">
              <td className="sticky left-0 z-10 border-r border-border bg-slate-50 px-4 py-2.5 text-caption text-muted-foreground">
                Tỉ lệ đạt (trên {matrix.summary.compiledSubmissions} bài biên dịch được)
              </td>
              {visibleColumns.map((col) => (
                <td
                  key={col.name}
                  data-flagged-footer={col.isFlagged ? 'true' : 'false'}
                  className={`border-r border-border px-2 py-2.5 text-center text-caption tabular-nums ${
                    col.isFlagged
                      ? 'bg-amber-100/90 text-amber-950 ring-1 ring-inset ring-amber-400'
                      : col.passRatePct <= 20
                        ? 'text-rose-700'
                        : 'text-foreground'
                  }`}
                >
                  {col.passRatePct}%{' '}
                  <span className="font-normal text-muted-foreground">
                    ({col.passCount}/{col.compiledCount})
                  </span>
                </td>
              ))}
              <td className="px-3 py-2.5 text-center text-caption text-indigo-700">
                {matrix.summary.totalProbes} lượt chạy
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Modal xem nhanh ô ma trận */}
      {quickCell && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Xem nhanh kết quả kiểm thử"
        >
          <div className="w-full max-w-lg rounded-2xl border border-border bg-surface p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-caption text-muted-foreground">
                  {quickCell.row.studentName} ({quickCell.row.studentMssv})
                </p>
                <h3 className="mt-0.5 font-mono text-base font-bold text-foreground">{quickCell.col.name}</h3>
              </div>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setQuickCell(null)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-surface-2"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full border px-2.5 py-0.5 text-caption font-semibold ${
                  CASE_STATUS_BADGE_CLASS[quickCell.cell.status]
                }`}
              >
                {CASE_STATUS_FULL_LABEL[quickCell.cell.status]}
              </span>
              <span className="text-caption text-muted-foreground">
                Thời gian chạy: {quickCell.cell.ms > 0 ? `${quickCell.cell.ms} ms` : 'Không ghi nhận'}
              </span>
              {quickCell.col.isFlagged && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-caption font-semibold text-amber-900">
                  Cột đang gắn cờ rà soát
                </span>
              )}
            </div>

            {quickCell.cell.diff && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50/50 p-3">
                <p className="text-caption font-semibold text-rose-800">Sai lệch đầu ra ghi nhận</p>
                <pre className="mt-1.5 max-h-48 overflow-auto whitespace-pre-wrap font-mono text-xs text-rose-950">
                  {quickCell.cell.diff}
                </pre>
              </div>
            )}

            <div className="mt-5 flex items-center justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setQuickCell(null)}>
                Đóng
              </Button>
              <Link
                href={`/teacher/grading/${quickCell.row.resultId}?sessionId=${sessionId}`}
                className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-caption font-semibold text-primary-foreground hover:bg-primary/90"
              >
                Mở chi tiết bài &amp; Ảnh chụp máy chấm
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
