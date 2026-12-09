import Link from 'next/link';
import { CheckCircle2, CircleX, TriangleAlert } from 'lucide-react';
import type { PreflightRow, PreflightStatus } from '@/lib/preflight';

const STATUS: Record<PreflightStatus, { word: string; icon: typeof CheckCircle2; tone: string; pill: string }> = {
  ok: { word: 'Ổn', icon: CheckCircle2, tone: 'text-success-strong', pill: 'bg-success-subtle text-success-strong' },
  warn: { word: 'Lưu ý', icon: TriangleAlert, tone: 'text-warning-strong', pill: 'bg-warning-subtle text-warning-strong' },
  block: { word: 'Chặn', icon: CircleX, tone: 'text-danger-strong', pill: 'bg-danger-subtle text-danger-strong' },
};

/** Cột chuẩn bị (spec §3.7) hoặc cột xem lại. Mỗi dòng có biểu tượng VÀ chữ - không truyền tin chỉ bằng màu. */
export function PreflightColumn({ rows, label = 'Trước khi bắt đầu' }: { rows: PreflightRow[]; label?: string }) {
  const hasBlock = rows.some((r) => r.status === 'block');
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-2 px-4 py-3">
        <span className="text-caption font-bold uppercase tracking-wider text-foreground">{label}</span>
        <span
          className={`rounded-full px-2.5 py-0.5 text-caption font-semibold ${
            hasBlock ? 'bg-danger-subtle text-danger-strong' : 'bg-success-subtle text-success-strong'
          }`}
        >
          {hasBlock ? 'Cần hoàn tất' : 'Đủ điều kiện'}
        </span>
      </div>
      <ul aria-label={label} className="flex flex-col divide-y divide-border">
        {rows.map((row) => {
          const { word, icon: Icon, tone, pill } = STATUS[row.status];
          return (
            <li key={row.key} className="flex flex-col gap-1.5 px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Icon className={`h-4 w-4 shrink-0 ${tone}`} aria-hidden="true" />
                  <span className="text-small font-semibold text-foreground">{row.label}</span>
                </div>
                <span className={`rounded-full px-2 py-0.5 text-caption font-semibold ${pill}`}>{word}</span>
              </div>
              <p className="text-caption text-muted-foreground">{row.text}</p>
              {row.link && (
                <Link href={row.link.href} className="text-caption font-semibold text-accent-strong hover:underline">
                  {row.link.label}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
