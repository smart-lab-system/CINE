'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  DollarSign,
  Download,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  TrendingDown,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import {
  buildAuditCsv,
  DAILY_SPEND_SERIES,
  DEFAULT_INVESTIGATION_BUDGET,
  INITIAL_AI_AGENTS,
  INITIAL_AUDIT_RECORDS,
  INITIAL_LLM_TIERS,
  PERIOD_MULTIPLIER,
  TOP_SPENDING_SESSIONS,
  type AiAgentConfig,
  type AiSpendAuditRecord,
  type AuditSpendStatus,
  type SpendPeriod,
} from './_components/ai-agents-data';
import { AuditDetailDialog } from './_components/AuditDetailDialog';
import { BudgetModal, type BudgetPolicyState } from './_components/BudgetModal';
import { SpendCharts } from './_components/SpendCharts';

type AgentTab = 'fleet' | 'analytics' | 'audit';

export default function AdminAiAgentsPage() {
  const [activeTab, setActiveTab] = useState<AgentTab>('fleet');
  const [period, setPeriod] = useState<SpendPeriod>('30d');
  const [agents, setAgents] = useState<AiAgentConfig[]>(INITIAL_AI_AGENTS);
  const [policy, setPolicy] = useState<BudgetPolicyState>({
    monthlyCapUsd: 250,
    warnPct: 80,
    autoPause: true,
    investigationBudget: DEFAULT_INVESTIGATION_BUDGET,
  });
  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const [selectedAudit, setSelectedAudit] = useState<AiSpendAuditRecord | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Audit filters
  const [auditQuery, setAuditQuery] = useState('');
  const [auditAgentFilter, setAuditAgentFilter] = useState<string>('all');
  const [auditStatusFilter, setAuditStatusFilter] = useState<'all' | AuditSpendStatus>('all');

  const tiersByModel = useMemo(
    () => new Map(INITIAL_LLM_TIERS.map((t) => [t.model, t])),
    [],
  );

  const periodMult = PERIOD_MULTIPLIER[period];
  const baseTotalSpend = useMemo(
    () => agents.reduce((sum, a) => sum + a.spendUsd, 0),
    [agents],
  );
  const totalSpend = Number((baseTotalSpend * periodMult).toFixed(2));
  const periodCap = period === 'semester' ? policy.monthlyCapUsd * 3 : policy.monthlyCapUsd;
  const spendPct = Math.min(100, Number(((totalSpend / Math.max(1, periodCap)) * 100).toFixed(1)));
  const totalRuns = Math.round(agents.reduce((sum, a) => sum + a.runs, 0) * periodMult);
  const totalTokensM = Number((38.4 * periodMult).toFixed(1));
  const avgPerRun = totalRuns > 0 ? totalSpend / totalRuns : 0;

  const alertCount = useMemo(
    () => INITIAL_AUDIT_RECORDS.filter((r) => r.status !== 'ok').length,
    [],
  );

  const filteredAuditRecords = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    return INITIAL_AUDIT_RECORDS.filter((r) => {
      if (auditAgentFilter !== 'all' && r.agent !== auditAgentFilter) return false;
      if (auditStatusFilter !== 'all' && r.status !== auditStatusFilter) return false;
      if (
        q &&
        !`${r.id} ${r.targetLabel} ${r.model} ${r.agent}`.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [auditQuery, auditAgentFilter, auditStatusFilter]);

  function toggleAgent(agentId: string) {
    setAgents((prev) =>
      prev.map((a) => {
        if (a.id !== agentId) return a;
        const nextEnabled = !a.enabled;
        setNotice(`${a.name}: ${nextEnabled ? 'Đã kích hoạt lại' : 'Đã tạm dừng'}.`);
        return { ...a, enabled: nextEnabled };
      }),
    );
  }

  function updateAgentModel(
    agentId: string,
    field: 'primaryModel' | 'fallbackModel',
    nextModel: string,
  ) {
    setAgents((prev) =>
      prev.map((a) => {
        if (a.id !== agentId) return a;
        const roleLabel = field === 'primaryModel' ? 'Model chính' : 'Model dự phòng';
        setNotice(`Đã đổi ${roleLabel} của ${a.name} sang ${nextModel}.`);
        return { ...a, [field]: nextModel };
      }),
    );
  }

  function handleExportCsv() {
    const csv = buildAuditCsv(filteredAuditRecords);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `cine-ai-audit-spend-${period}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    setNotice(`Đã xuất ${filteredAuditRecords.length} bản ghi chi tiêu AI ra file CSV.`);
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 space-y-1">
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-caption">
            <Link href="/admin/dashboard" className="text-muted-foreground hover:text-foreground">
              Trang chủ
            </Link>
            <span className="text-muted-foreground" aria-hidden="true">/</span>
            <span className="font-semibold text-primary">AI Agent &amp; Chi tiêu Audit</span>
            <Badge variant="info">Dữ liệu mô phỏng cục bộ</Badge>
          </nav>
          <h1 className="text-h1 text-foreground">Quản lý AI Agent &amp; Chi tiêu Audit</h1>
          <p className="text-body text-muted-foreground">
            Điều phối pipeline chấm thi AI, chọn model LLM theo tier, đặt trần{' '}
            <code className="font-mono text-small">InvestigationBudget</code> và kiểm toán chi phí token.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Chọn khoảng thời gian thống kê"
            value={period}
            onChange={(e) => setPeriod(e.target.value as SpendPeriod)}
            className="h-9 rounded-md border border-border bg-surface px-3 text-small font-medium text-foreground shadow-sm focus:border-accent focus:outline-none"
          >
            <option value="7d">7 ngày qua</option>
            <option value="30d">30 ngày qua</option>
            <option value="semester">Học kỳ hiện tại</option>
          </select>
          <Button type="button" variant="outline" size="sm" onClick={handleExportCsv}>
            <Download className="h-4 w-4" aria-hidden="true" />
            Xuất CSV
          </Button>
          <Button type="button" size="sm" onClick={() => setBudgetModalOpen(true)}>
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            Cấu hình ngân sách
          </Button>
        </div>
      </header>

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-lg border border-accent/40 bg-accent-subtle px-4 py-2.5 text-small font-medium text-accent-strong"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-caption font-semibold underline underline-offset-2"
          >
            Đóng
          </button>
        </div>
      )}

      {/* 4-Card KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex flex-col gap-1 rounded-xl border border-border border-l-4 border-l-primary bg-surface p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
              Tổng chi tiêu kỳ này
            </span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
              <DollarSign className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <div className="mt-1 flex items-baseline gap-2 tabular-nums">
            <span className="text-h2 font-bold text-foreground">${totalSpend.toFixed(2)}</span>
            <span className="text-caption text-muted-foreground">/ ${periodCap.toFixed(2)}</span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
            <div
              className={cn(
                'h-full rounded-full transition-all',
                spendPct >= policy.warnPct ? 'bg-warning' : 'bg-primary',
              )}
              style={{ width: `${spendPct}%` }}
            />
          </div>
          <span className="text-caption tabular-nums text-muted-foreground">
            {spendPct}% hạn mức · Cảnh báo ở {policy.warnPct}%
          </span>
        </div>

        <div className="flex flex-col gap-1 rounded-xl border border-border border-l-4 border-l-info bg-surface p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
              Lượt chạy &amp; Token
            </span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-info-subtle text-info-strong">
              <Activity className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <span className="mt-1 text-h2 font-bold tabular-nums text-foreground">{totalTokensM}M</span>
          <span className="text-caption tabular-nums text-muted-foreground">
            {totalRuns.toLocaleString('vi-VN')} lượt · {(totalTokensM * 0.81).toFixed(1)}M in /{' '}
            {(totalTokensM * 0.19).toFixed(1)}M out
          </span>
        </div>

        <div className="flex flex-col gap-1 rounded-xl border border-border border-l-4 border-l-success bg-surface p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
              Chi phí TB / lượt
            </span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-success-subtle text-success-strong">
              <TrendingDown className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <span className="mt-1 text-h2 font-bold tabular-nums text-foreground">${avgPerRun.toFixed(4)}</span>
          <span className="text-caption font-medium text-success-strong">
            Trần token: {policy.investigationBudget.maxTokens.toLocaleString('vi-VN')}
          </span>
        </div>

        <div className="flex flex-col gap-1 rounded-xl border border-border border-l-4 border-l-warning bg-surface p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
              Cảnh báo Audit
            </span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-warning-subtle text-warning-strong">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <span className="mt-1 text-h2 font-bold tabular-nums text-foreground">{alertCount} mục</span>
          <span className="text-caption font-medium text-warning-strong">
            1 vượt trần token · 1 thiếu bảng giá
          </span>
        </div>
      </div>

      {/* Tabs Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div
          role="tablist"
          aria-label="Phân mục quản lý AI Agent"
          className="inline-flex flex-wrap rounded-lg border border-border bg-surface-2 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'fleet'}
            onClick={() => setActiveTab('fleet')}
            className={cn(
              'rounded-md px-3.5 py-1.5 text-small transition-colors',
              activeTab === 'fleet'
                ? 'bg-surface font-semibold text-foreground shadow-sm'
                : 'font-medium text-muted-foreground hover:text-foreground',
            )}
          >
            AI Agent &amp; Tier Model
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'analytics'}
            onClick={() => setActiveTab('analytics')}
            className={cn(
              'rounded-md px-3.5 py-1.5 text-small transition-colors',
              activeTab === 'analytics'
                ? 'bg-surface font-semibold text-foreground shadow-sm'
                : 'font-medium text-muted-foreground hover:text-foreground',
            )}
          >
            Phân tích chi tiêu
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'audit'}
            onClick={() => setActiveTab('audit')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-small transition-colors',
              activeTab === 'audit'
                ? 'bg-surface font-semibold text-foreground shadow-sm'
                : 'font-medium text-muted-foreground hover:text-foreground',
            )}
          >
            <span>Nhật ký Audit chi tiêu</span>
            <Badge variant="warning" className="tabular-nums">
              {alertCount}
            </Badge>
          </button>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1 text-caption text-muted-foreground">
          <ShieldCheck className="h-3.5 w-3.5 text-success" aria-hidden="true" />
          <span>
            Auto-pause khi vượt trần:{' '}
            <strong className="font-semibold text-foreground">
              {policy.autoPause ? 'Bật' : 'Tắt'}
            </strong>
          </span>
        </span>
      </div>

      {/* TAB 1: AGENT FLEET & LLM MODEL SWITCHER */}
      {activeTab === 'fleet' && (
        <div className="flex flex-col gap-6">
          <div className="grid gap-4 md:grid-cols-2">
            {agents.map((agent) => {
              const primaryTier = tiersByModel.get(agent.primaryModel);
              const unpricedPrimary =
                primaryTier !== undefined &&
                (primaryTier.inPerMTok === null || primaryTier.outPerMTok === null);
              const duplicateModels = agent.primaryModel === agent.fallbackModel;

              return (
                <article
                  key={agent.id}
                  className={cn(
                    'flex flex-col justify-between gap-4 rounded-xl border border-border border-l-4 bg-surface p-5 shadow-sm',
                    agent.enabled ? 'border-l-accent' : 'border-l-border opacity-80',
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-body font-semibold text-foreground">{agent.name}</h2>
                        <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-caption text-muted-foreground">
                          {agent.pipeline}
                        </span>
                      </div>
                      <p className="mt-1 text-caption text-muted-foreground">{agent.role}</p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={agent.enabled ? 'outline' : 'default'}
                      aria-pressed={agent.enabled}
                      onClick={() => toggleAgent(agent.id)}
                    >
                      {agent.enabled ? 'Đang chạy' : 'Đã dừng'}
                    </Button>
                  </div>

                  {/* LLM Model Switcher */}
                  <div className="flex flex-col gap-2.5 rounded-lg border border-border bg-surface-2/60 p-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="flex flex-col gap-1">
                        <label
                          htmlFor={`primary-model-${agent.id}`}
                          className="text-caption font-semibold text-muted-foreground"
                        >
                          Model chính (LLM)
                        </label>
                        <select
                          id={`primary-model-${agent.id}`}
                          aria-label={`Model chính của ${agent.name}`}
                          value={agent.primaryModel}
                          onChange={(e) =>
                            updateAgentModel(agent.id, 'primaryModel', e.target.value)
                          }
                          className="h-9 w-full rounded-md border border-border bg-surface px-2.5 font-mono text-caption font-semibold text-foreground focus:border-accent focus:outline-none"
                        >
                          {INITIAL_LLM_TIERS.map((tier) => (
                            <option key={tier.model} value={tier.model}>
                              {tier.model} (
                              {tier.inPerMTok !== null && tier.outPerMTok !== null
                                ? `$${tier.inPerMTok.toFixed(2)}/$${tier.outPerMTok.toFixed(2)}`
                                : 'Thiếu giá'}
                              )
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex flex-col gap-1">
                        <label
                          htmlFor={`fallback-model-${agent.id}`}
                          className="text-caption font-semibold text-muted-foreground"
                        >
                          Model dự phòng (Fallback)
                        </label>
                        <select
                          id={`fallback-model-${agent.id}`}
                          aria-label={`Model dự phòng của ${agent.name}`}
                          value={agent.fallbackModel}
                          onChange={(e) =>
                            updateAgentModel(agent.id, 'fallbackModel', e.target.value)
                          }
                          className="h-9 w-full rounded-md border border-border bg-surface px-2.5 font-mono text-caption font-medium text-foreground focus:border-accent focus:outline-none"
                        >
                          {INITIAL_LLM_TIERS.map((tier) => (
                            <option key={tier.model} value={tier.model}>
                              {tier.model} (
                              {tier.inPerMTok !== null && tier.outPerMTok !== null
                                ? `$${tier.inPerMTok.toFixed(2)}/$${tier.outPerMTok.toFixed(2)}`
                                : 'Thiếu giá'}
                              )
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {unpricedPrimary && (
                      <p className="rounded-md bg-danger-subtle px-2.5 py-1.5 text-caption font-medium text-danger-strong">
                        Cảnh báo: {agent.primaryModel} chưa khai báo đơn giá — báo cáo chi phí sẽ trả về null.
                      </p>
                    )}

                    {duplicateModels && (
                      <p className="rounded-md bg-warning-subtle px-2.5 py-1.5 text-caption font-medium text-warning-strong">
                        Lưu ý: Model chính và dự phòng đang trùng nhau — nên chọn khác tier để dự phòng lỗi.
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 text-caption">
                    <div className="flex flex-wrap items-center gap-3 tabular-nums">
                      <span>
                        <strong className="text-foreground">{agent.runs}</strong>{' '}
                        <span className="text-muted-foreground">lượt</span>
                      </span>
                      <span className="font-semibold text-foreground">${agent.spendUsd.toFixed(2)}</span>
                      <span className="text-muted-foreground">TB {agent.avgLatencySec}s</span>
                      <span className="font-semibold text-success-strong">{agent.successRatePct}%</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setBudgetModalOpen(true)}
                      className="inline-flex items-center gap-1 font-semibold text-accent-strong hover:underline"
                    >
                      Trần thực thi
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {/* LLM Tier Pricing Table */}
          <section className="rounded-xl border border-border bg-surface p-5 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-body font-semibold text-foreground">
                  Danh mục LLM hiện có &amp; Bảng giá theo Tier
                </h2>
                <p className="text-caption text-muted-foreground">
                  Đơn giá USD / 1 triệu token. Model thiếu đơn giá In hoặc Out sẽ trả về{' '}
                  <code className="font-mono">cost = null</code> để tránh báo cáo thấp hơn thực tế.
                </p>
              </div>
              <Badge variant="default" className="font-mono">
                pricing.ts · costOf()
              </Badge>
            </div>

            <div className="overflow-x-auto rounded-lg border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tier</TableHead>
                    <TableHead>Model ID</TableHead>
                    <TableHead>Provider</TableHead>
                    <TableHead className="text-right">Giá Input (/1M)</TableHead>
                    <TableHead className="text-right">Giá Output (/1M)</TableHead>
                    <TableHead>Agent đang dùng</TableHead>
                    <TableHead>Trạng thái</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {INITIAL_LLM_TIERS.map((tier) => {
                    const primaryCount = agents.filter((a) => a.primaryModel === tier.model).length;
                    const fallbackCount = agents.filter((a) => a.fallbackModel === tier.model).length;
                    const hasPrice = tier.inPerMTok !== null && tier.outPerMTok !== null;

                    return (
                      <TableRow key={tier.model}>
                        <TableCell className="font-semibold text-foreground">{tier.tier}</TableCell>
                        <TableCell className="font-mono text-foreground">{tier.model}</TableCell>
                        <TableCell className="text-muted-foreground">{tier.provider}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {tier.inPerMTok !== null ? (
                            `$${tier.inPerMTok.toFixed(2)}`
                          ) : (
                            <span className="text-danger-strong">Chưa đặt</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {tier.outPerMTok !== null ? (
                            `$${tier.outPerMTok.toFixed(2)}`
                          ) : (
                            <span className="text-danger-strong">Chưa đặt</span>
                          )}
                        </TableCell>
                        <TableCell className="tabular-nums text-caption">
                          {primaryCount + fallbackCount === 0 ? (
                            <span className="text-muted-foreground">Chưa gán</span>
                          ) : (
                            <span>
                              <strong className="font-semibold text-foreground">{primaryCount} chính</strong>
                              <span className="text-muted-foreground"> · {fallbackCount} dự phòng</span>
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant={hasPrice ? 'success' : 'destructive'}>
                            {hasPrice ? 'Đủ đơn giá' : 'Thiếu giá (cost=null)'}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: COST ANALYTICS */}
      {activeTab === 'analytics' && (
        <SpendCharts
          dailySeries={DAILY_SPEND_SERIES}
          agents={agents}
          topSessions={TOP_SPENDING_SESSIONS}
        />
      )}

      {/* TAB 3: AUDIT SPENDING LOG */}
      {activeTab === 'audit' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface p-4 shadow-sm">
            <div className="relative min-w-[14rem] flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                type="search"
                aria-label="Tìm bản ghi audit chi tiêu AI"
                placeholder="Tìm theo mã audit, phiên thi, model..."
                value={auditQuery}
                onChange={(e) => setAuditQuery(e.target.value)}
                className="pl-9"
              />
            </div>

            <select
              aria-label="Lọc theo AI Agent"
              value={auditAgentFilter}
              onChange={(e) => setAuditAgentFilter(e.target.value)}
              className="h-10 rounded-md border border-border bg-surface px-3 text-small text-foreground focus:border-accent focus:outline-none"
            >
              <option value="all">Tất cả Agent</option>
              <option value="Investigator">Investigator</option>
              <option value="Advocate">Advocate</option>
              <option value="One-Shot">One-Shot</option>
              <option value="Authoring">Authoring</option>
            </select>

            <select
              aria-label="Lọc theo trạng thái audit"
              value={auditStatusFilter}
              onChange={(e) => setAuditStatusFilter(e.target.value as 'all' | AuditSpendStatus)}
              className="h-10 rounded-md border border-border bg-surface px-3 text-small text-foreground focus:border-accent focus:outline-none"
            >
              <option value="all">Tất cả trạng thái</option>
              <option value="ok">Hợp lệ</option>
              <option value="capped">Vượt trần Budget</option>
              <option value="unpriced">Thiếu bảng giá (null)</option>
            </select>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Thời điểm</TableHead>
                  <TableHead>Phiên / Đối tượng</TableHead>
                  <TableHead>Agent</TableHead>
                  <TableHead>Model</TableHead>
                  <TableHead className="text-right">In / Out Tokens</TableHead>
                  <TableHead className="text-right">Chi phí (USD)</TableHead>
                  <TableHead>Trần thực thi</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  <TableHead className="text-right">Kiểm toán</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredAuditRecords.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="py-8 text-center text-muted-foreground">
                      Không có bản ghi audit nào khớp bộ lọc.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredAuditRecords.map((record) => (
                    <TableRow key={record.id}>
                      <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">
                        {record.occurredAt}
                      </TableCell>
                      <TableCell className="font-medium text-foreground">{record.targetLabel}</TableCell>
                      <TableCell>
                        <Badge variant="primary">{record.agent}</Badge>
                      </TableCell>
                      <TableCell className="font-mono text-caption text-muted-foreground">
                        {record.model}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right font-mono text-caption tabular-nums">
                        {(record.inputTokens / 1000).toFixed(1)}k / {(record.outputTokens / 1000).toFixed(1)}k
                      </TableCell>
                      <TableCell
                        className={cn(
                          'whitespace-nowrap text-right font-mono font-semibold tabular-nums',
                          record.costUsd === null ? 'text-danger-strong' : 'text-foreground',
                        )}
                      >
                        {record.costUsd === null ? 'null' : `$${record.costUsd.toFixed(4)}`}
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-caption tabular-nums text-muted-foreground">
                        {record.toolCalls} tools · {record.rounds}r · {record.wallSec}s
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <Badge
                          variant={
                            record.status === 'ok'
                              ? 'success'
                              : record.status === 'capped'
                                ? 'warning'
                                : 'destructive'
                          }
                        >
                          {record.status === 'ok'
                            ? 'Hợp lệ'
                            : record.status === 'capped'
                              ? 'Vượt trần'
                              : 'Thiếu giá'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setSelectedAudit(record)}
                        >
                          Chi tiết
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      <BudgetModal
        open={budgetModalOpen}
        onOpenChange={setBudgetModalOpen}
        value={policy}
        onSave={(next) => {
          setPolicy(next);
          setNotice(
            `Đã cập nhật hạn mức tháng $${next.monthlyCapUsd} và trần maxTokens=${next.investigationBudget.maxTokens.toLocaleString('vi-VN')}.`,
          );
        }}
      />

      <AuditDetailDialog
        record={selectedAudit}
        budget={policy.investigationBudget}
        onClose={() => setSelectedAudit(null)}
      />
    </div>
  );
}
