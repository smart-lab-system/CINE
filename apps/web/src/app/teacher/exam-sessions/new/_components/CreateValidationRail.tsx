import { CheckCircle2, XCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { ValidationCheckItem } from './create-session-validation';

type Props = {
  checks: readonly ValidationCheckItem[];
  passedCount: number;
  totalChecks: number;
};

/**
 * Sticky right-column validation rail displaying live completion (`N/5 đạt`),
 * semantic progress bar, and 5 individual check items with clear Vietnamese status.
 */
export function CreateValidationRail({ checks, passedCount, totalChecks }: Props) {
  const percent = totalChecks > 0 ? Math.round((passedCount / totalChecks) * 100) : 0;
  const complete = passedCount === totalChecks;

  return (
    <aside
      aria-label="Kiểm tra dữ liệu trực tiếp"
      className="flex flex-col gap-4 lg:sticky lg:top-24 lg:self-start"
    >
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-heading">Kiểm tra dữ liệu trực tiếp</CardTitle>
            <span
              className={
                complete
                  ? 'shrink-0 rounded-full bg-success-subtle px-2.5 py-0.5 text-caption font-semibold tabular-nums text-success-strong'
                  : 'shrink-0 rounded-full bg-surface-2 px-2.5 py-0.5 text-caption font-semibold tabular-nums text-muted-foreground'
              }
            >
              {passedCount}/{totalChecks} đạt
            </span>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <div
              role="progressbar"
              aria-label="Tiến độ kiểm tra dữ liệu phiên thi"
              aria-valuemin={0}
              aria-valuemax={totalChecks}
              aria-valuenow={passedCount}
              aria-valuetext={`${passedCount}/${totalChecks} đạt`}
              className="h-2 w-full overflow-hidden rounded-full bg-surface-2"
            >
              <div
                className={
                  complete
                    ? 'h-full rounded-full bg-success transition-[width] duration-300 motion-reduce:transition-none'
                    : 'h-full rounded-full bg-accent-strong transition-[width] duration-300 motion-reduce:transition-none'
                }
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>

          <ul className="flex flex-col gap-3">
            {checks.map((item) => (
              <li key={item.key} className="flex items-start gap-2.5 text-small">
                {item.passed ? (
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-success-strong"
                    aria-hidden="true"
                  />
                ) : (
                  <XCircle
                    className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                )}
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span
                    className={
                      item.passed ? 'font-medium text-foreground' : 'font-medium text-muted-foreground'
                    }
                  >
                    {item.label}
                  </span>
                  <span className="text-caption text-muted-foreground">{item.detail}</span>
                </div>
                <span className="sr-only">{item.passed ? '(đạt)' : '(chưa đạt)'}</span>
              </li>
            ))}
          </ul>

          <p
            className={
              complete
                ? 'rounded-md bg-success-subtle px-3 py-2 text-small font-medium text-success-strong'
                : 'rounded-md bg-surface-2 px-3 py-2 text-small text-muted-foreground'
            }
          >
            {complete
              ? 'Tất cả điều kiện đã đạt. Bấm "Tạo phiên thi" để hoàn tất.'
              : `Còn ${totalChecks - passedCount} mục cần hoàn thiện trước khi tạo phiên.`}
          </p>
        </CardContent>
      </Card>
    </aside>
  );
}
