import { Table } from '@/components/ui/table';
import { formatVnPoints } from '@/lib/format';

export function CriteriaTable({
  perCriterion,
}: {
  perCriterion: { key: string; maxHundredths: number; deductedHundredths: number; capped: boolean }[];
}) {
  const totalMax = perCriterion.reduce((sum, c) => sum + c.maxHundredths, 0);
  const totalDeducted = perCriterion.reduce((sum, c) => sum + c.deductedHundredths, 0);
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="section-label">Theo tiêu chí</h2>
        <span className="text-caption tabular-nums text-muted-foreground">{perCriterion.length} tiêu chí</span>
      </div>
      <div className="overflow-x-auto rounded-lg border border-border">
        <Table className="text-small">
          <thead>
            <tr className="bg-surface-2 text-caption text-muted-foreground">
              <th className="px-2.5 py-2 text-left font-semibold">Tiêu chí</th>
              <th className="px-2 py-2 text-right font-semibold">Trần</th>
              <th className="px-2 py-2 text-right font-semibold">Bị trừ</th>
              <th className="px-2.5 py-2 text-right font-semibold">Còn</th>
            </tr>
          </thead>
          <tbody>
            {perCriterion.map((c) => {
              const remaining = Math.max(0, c.maxHundredths - c.deductedHundredths);
              const ratio = c.maxHundredths > 0 ? Math.max(0, Math.min(100, (remaining / c.maxHundredths) * 100)) : 0;
              return (
                <tr key={c.key} className="border-t border-border/70">
                  <td className="px-2.5 py-2">
                    <div className="flex flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="font-medium text-foreground">{c.key}</span>
                        {c.capped && (
                          <span className="rounded bg-danger-subtle px-1.5 py-0.5 text-[10.5px] font-semibold text-danger-strong">
                            · chạm trần
                          </span>
                        )}
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                        <div
                          className={`h-full rounded-full ${c.capped ? 'bg-warning' : c.deductedHundredths === 0 ? 'bg-success' : 'bg-accent'}`}
                          style={{ width: `${ratio}%` }}
                        />
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{formatVnPoints(c.maxHundredths / 100)}</td>
                  <td className="px-2 py-2 text-right tabular-nums text-danger-strong">−{formatVnPoints(c.deductedHundredths / 100)}</td>
                  <td className="px-2.5 py-2 text-right font-semibold tabular-nums text-foreground">
                    {formatVnPoints((c.maxHundredths - c.deductedHundredths) / 100)}
                  </td>
                </tr>
              );
            })}
            <tr className="border-t border-border bg-surface-2 font-semibold">
              <td className="px-2.5 py-2">Tổng</td>
              <td className="px-2 py-2 text-right tabular-nums">{formatVnPoints(totalMax / 100)}</td>
              <td className="px-2 py-2 text-right tabular-nums text-danger-strong">−{formatVnPoints(totalDeducted / 100)}</td>
              <td className="px-2.5 py-2 text-right tabular-nums">{formatVnPoints((totalMax - totalDeducted) / 100)}</td>
            </tr>
          </tbody>
        </Table>
      </div>
    </section>
  );
}
