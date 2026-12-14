'use client';

import Link from 'next/link';
import { CheckCircle2, Flag, Scale, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { ReconciliationItemView, SessionReconciliationView } from '@/lib/api/grading-evidence';

interface GradingReconciliationViewProps {
  sessionId: string;
  data: SessionReconciliationView;
  excludeFlagged: boolean;
  onToggleExcludeFlagged: (next: boolean) => void;
  onDecide: (resultId: string, decision: 'review' | 'kept') => void;
  savingResultId?: string | null;
}

function statusBadgeStyle(status: ReconciliationItemView['reconcileStatus']): string {
  switch (status) {
    case 'match':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700';
    case 'match_warn':
      return 'border-amber-200 bg-amber-50 text-amber-800';
    case 'flagged_impact':
      return 'border-amber-300 bg-amber-100/80 text-amber-950';
    case 'mismatch':
    case 'missing_rule':
      return 'border-rose-200 bg-rose-50 text-rose-700';
  }
}

export function GradingReconciliationView({
  sessionId,
  data,
  excludeFlagged,
  onToggleExcludeFlagged,
  onDecide,
  savingResultId,
}: GradingReconciliationViewProps) {
  return (
    <div className="flex flex-col gap-4">
      {/* Thanh tóm tắt đối chiếu + nút mô phỏng bỏ qua ca đang gắn cờ */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-surface p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <Scale className="h-5 w-5 text-accent-strong" />
            <div>
              <h3 className="text-small font-semibold text-foreground">
                Đối chiếu Điểm chấm ↔ Kết quả chạy kiểm thử
              </h3>
              <p className="text-caption text-muted-foreground">
                Khớp: <strong className="text-emerald-700">{data.counts.matched}</strong> · Cần rà soát lệch:{' '}
                <strong className="text-rose-700">{data.counts.mismatched}</strong>
                {data.counts.flaggedImpacted > 0 && (
                  <>
                    {' '}
                    · Ảnh hưởng bởi ca gắn cờ:{' '}
                    <strong className="text-amber-800">{data.counts.flaggedImpacted}</strong>
                  </>
                )}
              </p>
            </div>
          </div>
        </div>

        <label
          className={`inline-flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-small font-medium transition-colors ${
            excludeFlagged
              ? 'border-amber-400 bg-amber-50 text-amber-950'
              : 'border-border bg-surface-2/50 text-foreground hover:bg-surface-2'
          }`}
        >
          <input
            type="checkbox"
            checked={excludeFlagged}
            onChange={(e) => onToggleExcludeFlagged(e.target.checked)}
            className="h-4 w-4 rounded border-border"
          />
          <span>
            Mô phỏng bỏ qua ca đang gắn cờ
            {data.flaggedCases.length > 0 ? ` (${data.flaggedCases.length} ca)` : ''}
          </span>
        </label>
      </div>

      {data.flaggedCases.length > 0 && excludeFlagged && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-caption text-amber-950">
          <Flag className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            Đang mô phỏng loại trừ {data.flaggedCases.length} ca gắn cờ ({data.flaggedCases.join(', ')}). Điểm thật của
            sinh viên không bị thay đổi cho đến khi giảng viên xác nhận rà soát.
          </span>
        </div>
      )}

      {/* Bảng 2 vế đặt cạnh nhau */}
      <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
        <table className="w-full border-collapse text-left text-small">
          <thead>
            <tr className="border-b border-border bg-slate-50/90 text-caption font-semibold uppercase tracking-wide text-muted-foreground">
              <th className="px-4 py-3">Sinh viên</th>
              <th className="border-l border-border bg-blue-50/40 px-4 py-3 text-blue-950">
                Vế 1: Phiên chấm điểm (Điểm &amp; Lỗi trừ)
              </th>
              <th className="border-l border-border bg-emerald-50/40 px-4 py-3 text-emerald-950">
                Vế 2: Kết quả chạy kiểm thử
              </th>
              <th className="border-l border-border px-4 py-3">Kết luận đối chiếu</th>
              <th className="border-l border-border px-4 py-3 text-right">Quyết định giảng viên</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((item) => (
              <tr key={item.resultId} className="border-b border-border/70 last:border-b-0 hover:bg-slate-50/40">
                <td className="px-4 py-3 align-top">
                  <Link
                    href={`/teacher/grading/${item.resultId}?sessionId=${sessionId}`}
                    className="font-semibold text-foreground hover:text-accent-strong hover:underline"
                  >
                    {item.studentName || item.studentMssv}
                  </Link>
                  <div className="text-caption tabular-nums text-muted-foreground">{item.studentMssv}</div>
                </td>

                {/* Vế 1: Phiên chấm điểm */}
                <td className="border-l border-border/60 bg-blue-50/15 px-4 py-3 align-top">
                  <div className="text-base font-bold tabular-nums text-foreground">
                    {item.score !== null ? `${item.score.toFixed(1)}đ` : 'Chưa có điểm'}
                  </div>
                  {item.rubricErrors.length === 0 ? (
                    <p className="mt-1 text-caption text-muted-foreground">Không bị trừ lỗi rubric</p>
                  ) : (
                    <ul className="mt-1 space-y-0.5 text-caption text-muted-foreground">
                      {item.rubricErrors.slice(0, 3).map((err, i) => (
                        <li key={`${err.ruleKey}-${i}`}>
                          <span className="font-mono font-semibold text-foreground">{err.ruleKey}</span>
                          {err.note ? ` — ${err.note}` : ''}
                        </li>
                      ))}
                    </ul>
                  )}
                </td>

                {/* Vế 2: Kết quả chạy kiểm thử */}
                <td className="border-l border-border/60 bg-emerald-50/15 px-4 py-3 align-top">
                  {!item.compileOk ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-caption font-semibold text-red-700">
                      <ShieldAlert className="h-3.5 w-3.5" />
                      Biên dịch thất bại
                    </span>
                  ) : (
                    <div>
                      <div className="font-semibold tabular-nums text-foreground">
                        {item.effectivePass}/{item.effectiveTotal} ca đạt
                        {item.effectiveTotal > 0 && (
                          <span className="ml-1.5 text-caption font-normal text-muted-foreground">
                            ({Math.round((item.effectivePass / item.effectiveTotal) * 100)}%)
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-caption text-muted-foreground">
                        {item.probeCount > 0 ? `+${item.probeCount} ca AI tự tạo thêm · ` : ''}
                        Tổng {item.totalWallMs} ms
                      </p>
                    </div>
                  )}
                </td>

                {/* Kết luận đối chiếu */}
                <td className="max-w-[280px] border-l border-border/60 px-4 py-3 align-top">
                  <span
                    className={`inline-flex rounded-full border px-2.5 py-0.5 text-caption font-semibold ${statusBadgeStyle(
                      item.reconcileStatus,
                    )}`}
                  >
                    {item.badge}
                  </span>
                  <p className="mt-1 text-caption text-muted-foreground">{item.detail}</p>
                </td>

                {/* Quyết định giảng viên */}
                <td className="border-l border-border/60 px-4 py-3 text-right align-top">
                  <div className="flex flex-col items-end gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant={item.decision === 'review' ? 'default' : 'outline'}
                        disabled={savingResultId === item.resultId}
                        onClick={() => onDecide(item.resultId, 'review')}
                      >
                        Rà soát điểm
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={item.decision === 'kept' ? 'outline' : 'ghost'}
                        disabled={savingResultId === item.resultId}
                        onClick={() => onDecide(item.resultId, 'kept')}
                      >
                        Giữ nguyên
                      </Button>
                    </div>
                    {item.decision && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                        <CheckCircle2 className="h-3 w-3" />
                        {item.decision === 'review' ? 'Đã đánh dấu rà soát điểm' : 'Đã xác nhận giữ nguyên'}
                      </span>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
