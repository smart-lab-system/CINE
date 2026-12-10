'use client';
import { Table } from '@/components/ui/table';

import { Badge } from '@/components/ui/badge';
import { formatVnPoints } from '@/lib/format';
import { SOURCE_LABEL } from '@/lib/grading-vocab';
import type { ConfidenceTerm } from '@/lib/api/grading';
import { percentOf } from './percent';

export { percentOf };

/** Sai số cho phép khi so trung bình tính lại với giá trị đã lưu - cùng ngưỡng với `AUTO_THETA_EPSILON` ở backend. */
const EPSILON = 1e-9;

/**
 * Trung bình có trọng số theo mức trừ - đúng công thức `caseConfidence` ở backend (§4.2). Không có lỗi có giá thì null.
 */
export function weightedConfidence(terms: ConfidenceTerm[]): number | null {
  const weight = terms.reduce((sum, t) => sum + t.deductionHundredths, 0);
  if (weight === 0) return null;
  return terms.reduce((sum, t) => sum + t.cap * t.deductionHundredths, 0) / weight;
}

/**
 * Bảng đóng góp vào mức chắc chắn của bài (§5.8, mục 6): từng lỗi, nguồn, trần, mức trừ; trung bình có trọng số; và
 * dòng "giới hạn khác kéo xuống" khi giá trị đã lưu khác phép tính lại. So với ngưỡng tự chốt θ.
 */
export function ConfidenceBreakdown({
  terms,
  confidence,
  theta,
  ruleNames,
}: {
  terms: ConfidenceTerm[];
  confidence: number | null;
  theta: number;
  ruleNames?: Record<string, string>;
}) {
  const average = weightedConfidence(terms);
  const lowerBy = confidence !== null && average !== null && Math.abs(average - confidence) > EPSILON ? confidence : null;

  const lowestCap = terms.reduce<number | null>((min, t) => (min === null || t.cap < min ? t.cap : min), null);

  return (
    <section aria-label="Mức chắc chắn tính từ đâu" className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="section-label">Mức chắc chắn tính từ đâu</h3>
        <span className="text-caption tabular-nums text-muted-foreground">Ngưỡng tự chốt: {percentOf(theta)}</span>
      </div>
      {terms.length === 0 ? (
        <p className="rounded-lg border border-border bg-surface-2 p-3 text-small text-muted-foreground">Không có lỗi nào có điểm để đo, nên mức chắc chắn không lấy từ lỗi nào mà lấy từ mức kiểm tra bài: kiểm tra đủ thì bài có mức cao nhất; chưa đủ thì bài bị gắn cờ cho bạn xem.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table className="text-small">
            <thead>
              <tr className="bg-surface-2 text-left text-caption text-muted-foreground">
                <th className="px-3 py-2 font-semibold">Lỗi</th>
                <th className="px-3 py-2 font-semibold">Cách hệ thống tìm ra lỗi</th>
                <th className="px-3 py-2 text-right font-semibold">Trần</th>
                <th className="px-3 py-2 text-right font-semibold">Điểm bị trừ</th>
              </tr>
            </thead>
            <tbody>
              {terms.map((t) => {
                const name = ruleNames?.[t.ruleKey]?.trim() || t.ruleKey;
                const isLowest = lowestCap !== null && t.cap === lowestCap && t.cap < theta;
                const pct = Math.max(0, Math.min(100, Math.round(t.cap * 100)));
                return (
                  <tr key={t.ruleKey} className={`border-t border-border ${isLowest ? 'bg-warning-subtle/60' : ''}`}>
                    <td className="px-3 py-2.5">
                      <span className="font-medium text-foreground">{name}</span>
                      {name !== t.ruleKey && (
                        <span className="ml-1.5 font-mono text-caption text-muted-foreground">{t.ruleKey}</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge variant={SOURCE_LABEL[t.source].variant}>{SOURCE_LABEL[t.source].label}</Badge>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      <div className="flex flex-col items-end gap-1">
                        <span className={isLowest ? 'font-semibold text-warning-strong' : 'font-medium'}>
                          {percentOf(t.cap)}
                        </span>
                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-surface-2">
                          <div
                            className={`h-full rounded-full ${isLowest ? 'bg-warning' : 'bg-success'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                      {formatVnPoints(-t.deductionHundredths / 100)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </div>
      )}
      <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-surface-2 px-3 py-2.5">
        {average !== null && (
          <p className="text-small">
            Trung bình có trọng số theo điểm bị trừ: <span className="font-semibold tabular-nums">{percentOf(average)}</span>
          </p>
        )}
        {lowerBy !== null && (
          <p className="text-caption font-medium text-warning-strong">giới hạn khác kéo xuống {percentOf(lowerBy)}</p>
        )}
        <p className="text-caption text-muted-foreground">Cần từ {percentOf(theta)} mới tự chốt.</p>
      </div>
    </section>
  );
}
