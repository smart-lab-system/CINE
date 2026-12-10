'use client';

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { AiAgentConfig, DailySpendPoint, TopSessionSpend } from './ai-agents-data';

interface SpendChartsProps {
  dailySeries: DailySpendPoint[];
  agents: AiAgentConfig[];
  topSessions: TopSessionSpend[];
}

const AGENT_BAR_TONE: Record<string, string> = {
  investigator: 'bg-primary',
  advocate: 'bg-accent',
  oneshot: 'bg-info',
  authoring: 'bg-warning',
};

export function SpendCharts({ dailySeries, agents, topSessions }: SpendChartsProps) {
  const maxDayTotal = Math.max(
    1,
    ...dailySeries.map((d) => d.investigator + d.advocate + d.other),
  );
  const totalAgentSpend = agents.reduce((sum, a) => sum + a.spendUsd, 0);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-border bg-surface p-5 shadow-sm lg:col-span-8">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-body font-semibold text-foreground">Xu hướng chi tiêu theo ngày (USD)</h2>
              <p className="text-caption text-muted-foreground">
                Phân tách theo Investigator, Advocate và nhóm One-Shot / Exam Authoring
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-caption text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-primary" aria-hidden="true" />
                Investigator
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-accent" aria-hidden="true" />
                Advocate
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-info" aria-hidden="true" />
                One-Shot &amp; Authoring
              </span>
            </div>
          </div>

          {dailySeries.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-small text-muted-foreground">
              Chưa có dữ liệu chi tiêu theo ngày trong khoảng thời gian đã chọn.
            </p>
          ) : (
            <div
              role="img"
              aria-label="Biểu đồ cột xếp chồng chi tiêu AI theo ngày"
              className="grid h-60 items-end gap-3 overflow-x-auto rounded-lg border border-border bg-surface-2/50 px-4 pb-3 pt-6"
              style={{ gridTemplateColumns: `repeat(${dailySeries.length}, minmax(3.5rem, 1fr))` }}
            >
              {dailySeries.map((d) => {
                const total = d.investigator + d.advocate + d.other;
                const invPct = (d.investigator / maxDayTotal) * 100;
                const advPct = (d.advocate / maxDayTotal) * 100;
                const othPct = (d.other / maxDayTotal) * 100;
                return (
                  <div key={d.dateLabel} className="flex h-full flex-col items-center justify-end gap-1.5">
                    <span className="text-caption font-medium tabular-nums text-muted-foreground">
                      ${total.toFixed(1)}
                    </span>
                    <div className="flex h-40 w-full max-w-[3rem] flex-col-reverse overflow-hidden rounded-t-md bg-border/40">
                      <div
                        className="w-full bg-primary transition-all"
                        style={{ height: `${invPct}%` }}
                        title={`Investigator: $${d.investigator.toFixed(2)}`}
                      />
                      <div
                        className="w-full bg-accent transition-all"
                        style={{ height: `${advPct}%` }}
                        title={`Advocate: $${d.advocate.toFixed(2)}`}
                      />
                      <div
                        className="w-full bg-info transition-all"
                        style={{ height: `${othPct}%` }}
                        title={`One-Shot & Authoring: $${d.other.toFixed(2)}`}
                      />
                    </div>
                    <span className="text-caption tabular-nums text-muted-foreground">{d.dateLabel}</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-border bg-surface p-5 shadow-sm lg:col-span-4">
          <h2 className="text-body font-semibold text-foreground">Tỷ trọng theo AI Agent</h2>
          <p className="mt-0.5 text-caption text-muted-foreground">
            Phần trăm ngân sách tiêu thụ theo từng pipeline
          </p>

          {agents.length === 0 ? (
            <p className="mt-4 rounded-lg border border-dashed border-border px-4 py-8 text-center text-small text-muted-foreground">
              Chưa có dữ liệu phân bổ theo Agent.
            </p>
          ) : (
            <div className="mt-5 flex flex-col gap-4">
              {agents.map((a) => {
                const pct = totalAgentSpend > 0 ? (a.spendUsd / totalAgentSpend) * 100 : 0;
                return (
                  <div key={a.id} className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2 text-small">
                      <span className="font-medium text-foreground">{a.name}</span>
                      <span className="tabular-nums text-muted-foreground">
                        <strong className="font-semibold text-foreground">${a.spendUsd.toFixed(2)}</strong> ({pct.toFixed(1)}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-surface-2">
                      <div
                        className={`h-full rounded-full ${AGENT_BAR_TONE[a.id] ?? 'bg-primary'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="font-mono text-caption text-muted-foreground">
                      {a.primaryModel} · {a.runs.toLocaleString('vi-VN')} lượt
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <section className="rounded-xl border border-border bg-surface p-5 shadow-sm">
        <div className="mb-4">
          <h2 className="text-body font-semibold text-foreground">Top phiên thi tiêu tốn ngân sách AI cao nhất</h2>
          <p className="text-caption text-muted-foreground">
            Phát hiện nhanh các phiên có số vòng lặp tool dài hoặc đề cần tối ưu rubric
          </p>
        </div>

        {topSessions.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-small text-muted-foreground">
            Chưa có phiên thi nào phát sinh chi phí AI trong kỳ này.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Phiên thi</TableHead>
                  <TableHead>Học phần</TableHead>
                  <TableHead>Giảng viên</TableHead>
                  <TableHead className="text-right">Số bài</TableHead>
                  <TableHead className="text-right">Tổng Token</TableHead>
                  <TableHead className="text-right">Tổng chi phí</TableHead>
                  <TableHead className="text-right">TB / bài</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {topSessions.map((s) => {
                  const perSubmission = s.totalCostUsd / Math.max(1, s.submissions);
                  return (
                    <TableRow key={s.sessionName}>
                      <TableCell className="font-semibold text-foreground">{s.sessionName}</TableCell>
                      <TableCell className="text-muted-foreground">{s.courseName}</TableCell>
                      <TableCell className="text-muted-foreground">{s.teacherName}</TableCell>
                      <TableCell className="text-right tabular-nums">{s.submissions}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums">{s.totalTokensM.toFixed(1)}M</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        ${s.totalCostUsd.toFixed(2)}
                      </TableCell>
                      <TableCell
                        className={`text-right font-semibold tabular-nums ${
                          perSubmission >= 0.6 ? 'text-warning-strong' : 'text-success-strong'
                        }`}
                      >
                        ${perSubmission.toFixed(3)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </div>
  );
}
