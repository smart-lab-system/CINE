'use client';

import Link from 'next/link';
import { TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { caseFlagLabel } from '@/lib/grading-vocab';
import { RULES_PATH } from '@/lib/rules-links';

/** Mã cờ có lối gỡ Ở TẦNG LUẬT (đưa sang Bảng lỗi) thay vì cần chấm thủ công. */
const RULE_FIXABLE = new Set(['criterion_without_rules']);

export function CaseFlagsBanner({
  caseFlags,
  errorFlags,
  onManualScore,
  rulesHref = RULES_PATH,
}: {
  caseFlags: { code: string; detail: string }[];
  errorFlags: { ruleKey: string; code: string }[];
  onManualScore: () => void;
  rulesHref?: string;
}) {
  const unpriced = errorFlags.filter((f) => f.code === 'unpriced');
  if (caseFlags.length === 0 && unpriced.length === 0) return null;

  const totalFlags = unpriced.length + caseFlags.length;

  return (
    <section
      role="status"
      className="overflow-hidden rounded-xl border border-warning/60 border-l-4 border-l-warning bg-warning-subtle shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-warning/30 px-4 py-2.5">
        <h2 className="flex items-center gap-2 text-small font-semibold text-warning-strong">
          <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          Cần bạn xem
        </h2>
        <span className="rounded-full bg-surface px-2.5 py-0.5 text-caption font-semibold tabular-nums text-warning-strong">
          {totalFlags} mục cần xử lý
        </span>
      </div>
      <ul className="divide-y divide-warning/20 bg-surface/60">
        {unpriced.map((f) => (
          <li key={f.ruleKey} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-small">
            <span>
              Quy tắc <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-caption font-semibold">{f.ruleKey}</span> chưa có giá
            </span>
            <Button asChild size="sm" variant="outline">
              <Link href={rulesHref}>Đặt giá</Link>
            </Button>
          </li>
        ))}
        {caseFlags.map((flag, i) => (
          <li key={i} className="flex flex-col gap-1 px-4 py-2.5 text-small">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{caseFlagLabel(flag.code, flag.detail)}</span>
              {RULE_FIXABLE.has(flag.code) ? (
                <Button asChild size="sm" variant="outline">
                  <Link href={rulesHref}>Tạo quy tắc cho tiêu chí này</Link>
                </Button>
              ) : (
                <Button size="sm" variant="outline" onClick={onManualScore}>
                  Chấm thủ công bài này
                </Button>
              )}
            </div>
            <span className="font-mono text-caption text-muted-foreground">{flag.detail}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
