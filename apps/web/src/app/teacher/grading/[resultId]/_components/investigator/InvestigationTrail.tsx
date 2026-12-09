'use client';

import { useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { toolActionLabel, toolCallStatusLabel } from '@/lib/grading-vocab';
import type { ResultDetail } from '@/lib/api/grading';

/**
 * Đường điều tra (§2.1). Mỗi bước có neo `id` ổn định (`tc-N`) để thẻ lỗi cuộn tới đúng dòng; `citedBy` ghi ngược lại
 * bước này là bằng chứng của lỗi nào. Không hiện tên công cụ nội bộ - chỉ hiện việc đã làm.
 */
export function InvestigationTrail({
  investigation,
  citedBy = {},
}: {
  investigation: NonNullable<ResultDetail['investigation']>;
  citedBy?: Record<string, string[]>;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const calls = investigation.investigation.toolCalls;

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-sm">
      <div className="flex items-baseline justify-between">
        <h2 className="section-label">Các bước hệ thống đã làm</h2>
        <span className="rounded-full bg-surface-2 px-2 py-0.5 text-caption font-semibold tabular-nums text-muted-foreground">
          {calls.length} bước
        </span>
      </div>
      <p className="rounded-lg border border-border border-l-4 border-l-primary bg-surface-2 p-3 text-small">
        {investigation.summary}
      </p>
      <ol className="relative flex flex-col gap-2.5 pl-6 before:absolute before:bottom-3 before:left-2.5 before:top-3 before:w-0.5 before:bg-border">
        {calls.map((call) => {
          const ok = call.status === 'ok';
          const open = openId === call.id;
          const evidenceFor = citedBy[call.id] ?? [];
          const stepNum = call.id.replace('tc-', '');
          return (
            <li key={call.id} id={call.id} className="relative scroll-mt-20 rounded-lg border border-border bg-surface">
              <span
                aria-hidden="true"
                className="absolute -left-6 top-2.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-accent bg-surface text-[10px] font-bold text-accent-strong"
              >
                {stepNum}
              </span>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpenId(open ? null : call.id)}
                className="flex w-full flex-wrap items-center gap-2 px-3 py-2.5 text-left text-small hover:bg-surface-2"
              >
                <span className="sr-only">#{stepNum}</span>
                <span className="flex-grow font-medium text-foreground">{toolActionLabel(call.tool)}</span>
                {evidenceFor.length > 0 && (
                  <span className="rounded-full bg-warning-subtle px-2 py-0.5 text-caption font-medium text-warning-strong">
                    bằng chứng cho {evidenceFor.join(', ')}
                  </span>
                )}
                {ok ? (
                  <CheckCircle2 className="h-4 w-4 text-success-strong" aria-hidden="true" />
                ) : (
                  <XCircle className="h-4 w-4 text-danger-strong" aria-hidden="true" />
                )}
                <span className={`text-caption font-medium ${ok ? 'text-success-strong' : 'text-danger-strong'}`}>
                  {toolCallStatusLabel(call.status)}
                </span>
                <span className="w-16 text-right font-mono text-caption tabular-nums text-muted-foreground">
                  {call.wallMs}ms
                </span>
              </button>
              {open && (
                <div className="border-t border-border bg-surface-2 p-3">
                  <pre className="max-h-64 overflow-y-auto rounded-md bg-foreground p-3 font-mono text-caption text-background">
                    {call.output}
                  </pre>
                  <p className="mt-1.5 text-caption text-muted-foreground">Đầu ra cắt tối đa 8 KB mỗi bước.</p>
                  {call.injectionSuspected && (
                    <p className="mt-1 text-caption font-semibold text-destructive">
                      Bài có chỗ giống lời dặn gửi cho hệ thống chấm.
                    </p>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
