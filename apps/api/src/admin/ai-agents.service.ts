import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DeliverableType } from '../exam-session/entities/required-deliverable.entity';
import { GradingAttemptEntity } from '../grading/entities/grading-attempt.entity';
import { readInvestigationBudget } from '../grading/investigator/budget';
import { readPrice } from '../grading/investigator/pricing';
import { MAX_TIERS, readTier } from '../grading/ai-provider/select-grading-provider';
import { AuditLogService } from './audit-log.service';
import {
  AuditSpendStatus,
  ListAiAuditSpendQueryDto,
  SpendPeriod,
  UpdateAiAgentDto,
  UpdateAiBudgetDto,
} from './dto/admin-ai-agents.dto';
import { AuditLogEntity } from './entities/audit-log.entity';
import { CostBudgetEntity } from './entities/cost-budget.entity';
import { GradingPipelineConfigEntity } from './entities/grading-pipeline-config.entity';
import {
  VilaoApiError,
  VilaoClientService,
  VilaoModelStat,
} from './vilao/vilao-client.service';

export interface InvestigationBudgetConfig {
  maxTokens: number;
  maxToolCalls: number;
  maxRounds: number;
  maxWallMs: number;
}

export interface BudgetPolicy {
  monthlyCapUsd: number;
  warnPct: number;
  autoPause: boolean;
  investigationBudget: InvestigationBudgetConfig;
}

export interface AiAgentConfig {
  id: string;
  name: string;
  role: string;
  pipeline: string;
  enabled: boolean;
  primaryModel: string;
  fallbackModel: string;
  runs: number;
  spendUsd: number;
  avgLatencySec: number;
  successRatePct: number;
}

export interface LlmModelTier {
  tier: string;
  model: string;
  provider: string;
  inPerMTok: number | null;
  outPerMTok: number | null;
  breakerState?: 'closed' | 'open' | 'probing';
}

export interface AiSpendAuditRecord {
  id: string;
  occurredAt: string;
  targetLabel: string;
  agent: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number | null;
  costCurrency?: string;
  toolCalls: number;
  rounds: number;
  wallSec: number;
  status: AuditSpendStatus;
  stopReason: string;
}

export interface DailySpendPoint {
  dateLabel: string;
  investigator: number;
  advocate: number;
  other: number;
}

export interface TopSessionSpend {
  sessionName: string;
  courseName: string;
  teacherName: string;
  submissions: number;
  totalTokensM: number;
  totalCostUsd: number;
}

export interface AiSpendSummary {
  totalSpendUsd: number;
  periodCapUsd: number;
  totalRuns: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  avgCostPerRunUsd: number;
  alertCount: number;
  cappedCount: number;
  unpricedCount: number;
}

export interface ProviderBillingSnapshot {
  provider: string;
  configured: boolean;
  connected: boolean;
  errorCode: string | null;
  errorMessage: string | null;
  syncedAt: string | null;
  currency: string;
  balance: number | null;
  withdrawableBalance: number | null;
  usedBalance: number | null;
  periodRequests: number;
  periodInputTokens: number;
  periodOutputTokens: number;
  periodSpend: number;
  byModel: VilaoModelStat[];
}

export interface AdminAiOverviewResponse {
  summary: AiSpendSummary;
  budget: BudgetPolicy;
  agents: AiAgentConfig[];
  dailySeries: DailySpendPoint[];
  topSessions: TopSessionSpend[];
  providerBilling: ProviderBillingSnapshot;
}

export interface AiSpendAuditPage {
  items: AiSpendAuditRecord[];
  nextBefore: string | null;
  nextPageToken?: string | null;
}

interface AgentDescriptor {
  id: 'investigator' | 'advocate' | 'one-shot';
  name: string;
  role: string;
  pipeline: string;
  deliverableType: DeliverableType;
}

interface RawAttemptRow {
  id: string;
  outcome: string | null;
  ungradableReason: string | null;
  investigation: Record<string, unknown> | null;
  challenge: Record<string, unknown> | null;
  modelUsed: string | null;
  tokensIn: number | null;
  tokensOut: number | null;
  costUsd: string | null;
  startedAt: Date;
  finishedAt: Date | null;
  studentMssv: string | null;
  sessionName: string | null;
  courseName: string | null;
  teacherName: string | null;
}

const GLOBAL_AI_BUDGET_SCOPE_ID = '00000000-0000-0000-0000-000000000000';
const DEFAULT_MONTHLY_CAP_USD = 250;
const DEFAULT_WARN_PCT = 80;

const AGENT_DESCRIPTORS: readonly AgentDescriptor[] = [
  {
    id: 'investigator',
    name: 'Investigator Agent',
    role: 'Điều tra mã nguồn, chạy test sandbox & tổng hợp bằng chứng',
    pipeline: 'investigator',
    deliverableType: 'code_project',
  },
  {
    id: 'advocate',
    name: 'Advocate Agent',
    role: 'Phản biện mù rubric & đối soát sai lệch chấm điểm',
    pipeline: 'advocate',
    deliverableType: 'document',
  },
  {
    id: 'one-shot',
    name: 'One-Shot Grader',
    role: 'Chấm nhanh một lượt & dự phòng khi pipeline chính vượt ngưỡng',
    pipeline: 'one_shot',
    deliverableType: 'image',
  },
] as const;

function currentYearMonth(now: Date = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function periodDays(period: SpendPeriod): number {
  return period === '7d' ? 7 : period === 'semester' ? 120 : 30;
}

function periodStartDate(period: SpendPeriod, now: Date = new Date()): Date {
  return new Date(now.getTime() - periodDays(period) * 86_400_000);
}

function formatDayLabel(date: Date): string {
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${d}/${m}`;
}

function inferProviderFromUrl(baseUrl: string): string {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    if (host.includes('vilao')) return 'ViLao AI';
    if (host.includes('openrouter')) return 'OpenRouter';
    if (host.includes('anthropic')) return 'Anthropic';
    if (host.includes('googleapis') || host.includes('gemini')) return 'Google';
    if (host.includes('openai')) return 'OpenAI';
    if (host.includes('groq')) return 'Groq';
    if (host.includes('together')) return 'Together';
    return host;
  } catch {
    return 'OpenAI-compatible';
  }
}

function classifyAttemptAgent(row: RawAttemptRow): AgentDescriptor {
  if (row.investigation !== null) return AGENT_DESCRIPTORS[0];
  if (row.challenge !== null) return AGENT_DESCRIPTORS[1];
  return AGENT_DESCRIPTORS[2];
}

function extractInvestigationMeta(row: RawAttemptRow): {
  toolCalls: number;
  rounds: number;
  stopReason: string;
  capped: boolean;
} {
  const inv = row.investigation ?? {};
  const toolCallsRaw = inv['toolCalls'];
  const toolCalls = Array.isArray(toolCallsRaw)
    ? toolCallsRaw.length
    : typeof toolCallsRaw === 'number'
      ? toolCallsRaw
      : 0;
  const roundsRaw = inv['rounds'];
  const rounds = typeof roundsRaw === 'number' ? roundsRaw : row.investigation ? 1 : 0;

  const stopReasonRaw =
    (typeof inv['stopReason'] === 'string' && inv['stopReason']) ||
    (typeof inv['stop_reason'] === 'string' && inv['stop_reason']) ||
    row.ungradableReason ||
    (row.outcome === 'graded' ? 'completed' : row.outcome ?? 'running');

  const lower = stopReasonRaw.toLowerCase();
  const capped =
    lower.includes('budget') ||
    lower.includes('cap') ||
    lower.includes('limit') ||
    lower.includes('deadline') ||
    lower.includes('max_');

  return { toolCalls, rounds, stopReason: stopReasonRaw, capped };
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

@Injectable()
export class AiAgentsService {
  constructor(
    @InjectRepository(CostBudgetEntity)
    private readonly budgets: Repository<CostBudgetEntity>,
    @InjectRepository(GradingPipelineConfigEntity)
    private readonly pipelineConfigs: Repository<GradingPipelineConfigEntity>,
    @InjectRepository(GradingAttemptEntity)
    private readonly attempts: Repository<GradingAttemptEntity>,
    @InjectRepository(AuditLogEntity)
    private readonly auditLogs: Repository<AuditLogEntity>,
    private readonly auditLogService: AuditLogService,
    private readonly vilao: VilaoClientService,
  ) {}

  async getSystemBudgetCeiling(): Promise<InvestigationBudgetConfig> {
    const policy = await this.readBudgetPolicy();
    return policy.investigationBudget;
  }

  async listModels(): Promise<LlmModelTier[]> {
    const models: LlmModelTier[] = [];
    const seen = new Map<string, LlmModelTier>();

    for (let index = 1; index <= MAX_TIERS; index++) {
      const cfg = readTier(index);
      if (!cfg) continue;
      const price = readPrice(process.env, index);
      const entry: LlmModelTier = {
        tier: `Tầng ${index}`,
        model: cfg.model,
        provider: inferProviderFromUrl(cfg.baseUrl),
        inPerMTok: price ? price.inPerMTok : null,
        outPerMTok: price ? price.outPerMTok : null,
        breakerState: 'closed',
      };
      seen.set(cfg.model, entry);
      models.push(entry);
    }

    if (process.env.ANTHROPIC_API_KEY?.trim()) {
      const claudeModel = process.env.CLAUDE_MODEL?.trim() || 'claude-sonnet-4-5';
      if (!seen.has(claudeModel)) {
        const entry: LlmModelTier = {
          tier: 'Tầng Claude',
          model: claudeModel,
          provider: process.env.ANTHROPIC_BASE_URL?.includes('vilao') ? 'ViLao AI' : 'Anthropic',
          inPerMTok: null,
          outPerMTok: null,
          breakerState: 'closed',
        };
        seen.set(claudeModel, entry);
        models.push(entry);
      }
    }

    const [configs, usedRows, vilaoModels, healthMap] = await Promise.all([
      this.pipelineConfigs.find({ where: { scopeType: 'global' } }),
      this.attempts
        .createQueryBuilder('a')
        .select('DISTINCT a.model_used', 'modelUsed')
        .where('a.model_used IS NOT NULL')
        .getRawMany<{ modelUsed: string }>(),
      this.vilao.isConfigured() ? this.vilao.listSubscribedOrMarketplaceModels() : Promise.resolve([]),
      this.vilao.isConfigured() ? this.vilao.getMonitorHealth() : Promise.resolve(new Map()),
    ]);

    for (const vm of vilaoModels) {
      const existing = seen.get(vm.model);
      if (existing) {
        existing.inPerMTok ??= vm.inPerMTok;
        existing.outPerMTok ??= vm.outPerMTok;
      } else {
        const entry: LlmModelTier = {
          tier: 'ViLao AI',
          model: vm.model,
          provider: vm.provider,
          inPerMTok: vm.inPerMTok,
          outPerMTok: vm.outPerMTok,
          breakerState: healthMap.get(vm.model) ?? 'closed',
        };
        seen.set(vm.model, entry);
        models.push(entry);
      }
    }

    const extras = new Set<string>();
    for (const c of configs) {
      if (c.primaryModel) extras.add(c.primaryModel);
      if (c.escalationModel) extras.add(c.escalationModel);
    }
    for (const row of usedRows) {
      if (row.modelUsed) extras.add(row.modelUsed);
    }

    for (const model of extras) {
      if (seen.has(model)) continue;
      const entry: LlmModelTier = {
        tier: 'Đã dùng',
        model,
        provider: 'Cấu hình / Lịch sử',
        inPerMTok: null,
        outPerMTok: null,
        breakerState: healthMap.get(model) ?? 'closed',
      };
      seen.set(model, entry);
      models.push(entry);
    }

    for (const m of models) {
      const health = healthMap.get(m.model);
      if (health) m.breakerState = health;
    }

    return models;
  }

  async getOverview(
    period: SpendPeriod = '30d',
    opts?: { refresh?: boolean },
  ): Promise<AdminAiOverviewResponse> {
    const now = new Date();
    const from = periodStartDate(period, now);

    const [budget, configs, enabledMap, rows, models, providerBilling] = await Promise.all([
      this.readBudgetPolicy(now),
      this.pipelineConfigs.find({ where: { scopeType: 'global' } }),
      this.readAgentEnabledMap(),
      this.queryAttempts({ from }),
      this.listModels(),
      this.readProviderBilling(period, Boolean(opts?.refresh)),
    ]);

    const defaultPrimary = models[0]?.model ?? '';
    const defaultFallback = models[1]?.model ?? defaultPrimary;

    const configByDeliverable = new Map<DeliverableType, GradingPipelineConfigEntity>();
    for (const cfg of configs) {
      configByDeliverable.set(cfg.deliverableType, cfg);
    }

    const agentStats = new Map<
      string,
      { runs: number; spendUsd: number; totalLatencySec: number; succeeded: number }
    >();
    for (const d of AGENT_DESCRIPTORS) {
      agentStats.set(d.id, { runs: 0, spendUsd: 0, totalLatencySec: 0, succeeded: 0 });
    }

    let totalSpendUsd = 0;
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let cappedCount = 0;
    let unpricedCount = 0;

    const dailyMap = new Map<
      string,
      { sortKey: string; dateLabel: string; investigator: number; advocate: number; other: number }
    >();
    const sessionMap = new Map<
      string,
      {
        sessionName: string;
        courseName: string;
        teacherName: string;
        submissions: number;
        totalTokens: number;
        totalCostUsd: number;
      }
    >();

    for (const row of rows) {
      const desc = classifyAttemptAgent(row);
      const stat = agentStats.get(desc.id)!;
      stat.runs += 1;

      const inTok = Number(row.tokensIn ?? 0);
      const outTok = Number(row.tokensOut ?? 0);
      totalInputTokens += inTok;
      totalOutputTokens += outTok;

      const cost = row.costUsd !== null && row.costUsd !== undefined ? Number(row.costUsd) : null;
      const validCost = cost !== null && Number.isFinite(cost) ? cost : null;
      if (validCost === null) {
        unpricedCount += 1;
      } else {
        totalSpendUsd += validCost;
        stat.spendUsd += validCost;
      }

      const meta = extractInvestigationMeta(row);
      if (meta.capped) cappedCount += 1;
      if (row.outcome === 'graded') stat.succeeded += 1;

      if (row.finishedAt && row.startedAt) {
        const diffSec = Math.max(0, (row.finishedAt.getTime() - row.startedAt.getTime()) / 1000);
        stat.totalLatencySec += diffSec;
      }

      const started = row.startedAt;
      const sortKey = started.toISOString().slice(0, 10);
      const dayEntry = dailyMap.get(sortKey) ?? {
        sortKey,
        dateLabel: formatDayLabel(started),
        investigator: 0,
        advocate: 0,
        other: 0,
      };
      if (validCost !== null) {
        if (desc.id === 'investigator') dayEntry.investigator += validCost;
        else if (desc.id === 'advocate') dayEntry.advocate += validCost;
        else dayEntry.other += validCost;
      }
      dailyMap.set(sortKey, dayEntry);

      if (row.sessionName) {
        const key = `${row.sessionName}::${row.courseName ?? ''}`;
        const existing = sessionMap.get(key) ?? {
          sessionName: row.sessionName,
          courseName: row.courseName ?? 'Chưa gắn môn',
          teacherName: row.teacherName ?? '—',
          submissions: 0,
          totalTokens: 0,
          totalCostUsd: 0,
        };
        existing.submissions += 1;
        existing.totalTokens += inTok + outTok;
        if (validCost !== null) existing.totalCostUsd += validCost;
        sessionMap.set(key, existing);
      }
    }

    const totalRuns = rows.length;
    const periodCapUsd =
      period === '7d'
        ? round2((budget.monthlyCapUsd * 7) / 30)
        : period === 'semester'
          ? round2(budget.monthlyCapUsd * 4)
          : budget.monthlyCapUsd;

    const agents: AiAgentConfig[] = AGENT_DESCRIPTORS.map((desc) => {
      const cfg = configByDeliverable.get(desc.deliverableType);
      const stat = agentStats.get(desc.id)!;
      return {
        id: desc.id,
        name: desc.name,
        role: desc.role,
        pipeline: desc.pipeline,
        enabled: enabledMap.get(desc.id) ?? true,
        primaryModel: cfg?.primaryModel ?? defaultPrimary,
        fallbackModel: cfg?.escalationModel ?? defaultFallback,
        runs: stat.runs,
        spendUsd: round4(stat.spendUsd),
        avgLatencySec: stat.runs > 0 ? round2(stat.totalLatencySec / stat.runs) : 0,
        successRatePct: stat.runs > 0 ? round2((stat.succeeded / stat.runs) * 100) : 0,
      };
    });

    const dailySeries: DailySpendPoint[] = [...dailyMap.values()]
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
      .map((d) => ({
        dateLabel: d.dateLabel,
        investigator: round4(d.investigator),
        advocate: round4(d.advocate),
        other: round4(d.other),
      }));

    const topSessions: TopSessionSpend[] = [...sessionMap.values()]
      .sort((a, b) => b.totalCostUsd - a.totalCostUsd || b.totalTokens - a.totalTokens)
      .slice(0, 5)
      .map((s) => ({
        sessionName: s.sessionName,
        courseName: s.courseName,
        teacherName: s.teacherName,
        submissions: s.submissions,
        totalTokensM: round4(s.totalTokens / 1_000_000),
        totalCostUsd: round4(s.totalCostUsd),
      }));

    return {
      summary: {
        totalSpendUsd: round4(totalSpendUsd),
        periodCapUsd,
        totalRuns,
        totalInputTokens,
        totalOutputTokens,
        avgCostPerRunUsd: totalRuns > 0 ? round4(totalSpendUsd / totalRuns) : 0,
        alertCount: cappedCount + unpricedCount,
        cappedCount,
        unpricedCount,
      },
      budget,
      agents,
      dailySeries,
      topSessions,
      providerBilling,
    };
  }

  async updateAgent(
    agentId: string,
    dto: UpdateAiAgentDto,
    actorId: string,
  ): Promise<AiAgentConfig> {
    const desc = AGENT_DESCRIPTORS.find((d) => d.id === agentId);
    if (!desc) {
      throw new NotFoundException(`Không tìm thấy AI Agent "${agentId}".`);
    }

    const existing = await this.pipelineConfigs.findOne({
      where: { scopeType: 'global', deliverableType: desc.deliverableType },
    });
    const enabledMap = await this.readAgentEnabledMap();
    const prevEnabled = enabledMap.get(desc.id) ?? true;

    const oldValue: Record<string, unknown> = {
      agentId: desc.id,
      enabled: prevEnabled,
      primaryModel: existing?.primaryModel ?? null,
      fallbackModel: existing?.escalationModel ?? null,
    };

    const nextEnabled = dto.enabled ?? prevEnabled;
    const nextPrimary = dto.primaryModel?.trim() || existing?.primaryModel || '';
    const nextFallback =
      dto.fallbackModel !== undefined
        ? dto.fallbackModel.trim() || null
        : existing?.escalationModel ?? null;

    const saved = await this.pipelineConfigs.save(
      existing
        ? Object.assign(existing, {
            primaryModel: nextPrimary,
            escalationModel: nextFallback,
            updatedBy: actorId,
          })
        : this.pipelineConfigs.create({
            scopeType: 'global',
            scopeId: null,
            deliverableType: desc.deliverableType,
            primaryModel: nextPrimary,
            escalationModel: nextFallback,
            confidenceThreshold: null,
            updatedBy: actorId,
          }),
    );

    await this.auditLogService.recordUserAction({
      actorId,
      action: 'ai_agent.updated',
      targetType: 'grading_pipeline_config',
      targetId: saved.id,
      oldValue,
      newValue: {
        agentId: desc.id,
        enabled: nextEnabled,
        primaryModel: saved.primaryModel,
        fallbackModel: saved.escalationModel,
      },
    });

    const overview = await this.getOverview('30d');
    const current = overview.agents.find((a) => a.id === desc.id);
    return {
      id: desc.id,
      name: desc.name,
      role: desc.role,
      pipeline: desc.pipeline,
      enabled: nextEnabled,
      primaryModel: saved.primaryModel,
      fallbackModel: saved.escalationModel ?? '',
      runs: current?.runs ?? 0,
      spendUsd: current?.spendUsd ?? 0,
      avgLatencySec: current?.avgLatencySec ?? 0,
      successRatePct: current?.successRatePct ?? 0,
    };
  }

  async updateBudget(dto: UpdateAiBudgetDto, actorId: string): Promise<BudgetPolicy> {
    const period = currentYearMonth();
    const prev = await this.readBudgetPolicy();

    const existing = await this.budgets.findOne({
      where: {
        scopeType: 'department',
        scopeId: GLOBAL_AI_BUDGET_SCOPE_ID,
        period,
      },
    });

    const saved = await this.budgets.save(
      existing
        ? Object.assign(existing, {
            monthlyLimitUsd: dto.monthlyCapUsd.toFixed(2),
          })
        : this.budgets.create({
            scopeType: 'department',
            scopeId: GLOBAL_AI_BUDGET_SCOPE_ID,
            period,
            monthlyLimitUsd: dto.monthlyCapUsd.toFixed(2),
            currentSpendUsd: '0.00',
          }),
    );

    const nextPolicy: BudgetPolicy = {
      monthlyCapUsd: round2(dto.monthlyCapUsd),
      warnPct: dto.warnPct,
      autoPause: dto.autoPause,
      investigationBudget: {
        maxTokens: dto.investigationBudget.maxTokens,
        maxToolCalls: dto.investigationBudget.maxToolCalls,
        maxRounds: dto.investigationBudget.maxRounds,
        maxWallMs: dto.investigationBudget.maxWallMs,
      },
    };

    await this.auditLogService.recordUserAction({
      actorId,
      action: 'ai_budget.updated',
      targetType: 'cost_budget',
      targetId: saved.id,
      oldValue: prev as unknown as Record<string, unknown>,
      newValue: nextPolicy as unknown as Record<string, unknown>,
    });

    return nextPolicy;
  }

  async listAuditSpend(query: ListAiAuditSpendQueryDto): Promise<AiSpendAuditPage> {
    if (query.source === 'provider') {
      return this.listProviderAuditSpend(query);
    }

    const limit = query.limit ?? 50;
    const before = query.before ? new Date(query.before) : undefined;
    const rawRows = await this.queryAttempts({ before, limit: Math.min(limit * 3, 400) });

    const q = query.q?.trim().toLowerCase();
    const matched: AiSpendAuditRecord[] = [];

    for (const row of rawRows) {
      const desc = classifyAttemptAgent(row);
      const meta = extractInvestigationMeta(row);
      const costNum =
        row.costUsd !== null && row.costUsd !== undefined && Number.isFinite(Number(row.costUsd))
          ? round4(Number(row.costUsd))
          : null;

      const status: AuditSpendStatus =
        costNum === null ? 'unpriced' : meta.capped ? 'capped' : 'ok';

      if (query.agent && desc.name !== query.agent && desc.id !== query.agent) continue;
      if (query.status && status !== query.status) continue;

      const targetLabel = [row.studentMssv, row.sessionName].filter(Boolean).join(' · ') || row.id;
      const model = row.modelUsed ?? 'Chưa ghi nhận';

      if (q) {
        const hay = `${targetLabel} ${desc.name} ${model} ${meta.stopReason}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      const wallSec =
        row.finishedAt && row.startedAt
          ? round2(Math.max(0, (row.finishedAt.getTime() - row.startedAt.getTime()) / 1000))
          : 0;

      matched.push({
        id: row.id,
        occurredAt: row.startedAt.toISOString(),
        targetLabel,
        agent: desc.name,
        model,
        inputTokens: Number(row.tokensIn ?? 0),
        outputTokens: Number(row.tokensOut ?? 0),
        costUsd: costNum,
        costCurrency: 'USD',
        toolCalls: meta.toolCalls,
        rounds: meta.rounds,
        wallSec,
        status,
        stopReason: meta.stopReason,
      });

      if (matched.length > limit) break;
    }

    const hasMore = matched.length > limit;
    const items = matched.slice(0, limit);
    return {
      items,
      nextBefore: hasMore && items.length > 0 ? items[items.length - 1].occurredAt : null,
      nextPageToken: null,
    };
  }

  private async listProviderAuditSpend(query: ListAiAuditSpendQueryDto): Promise<AiSpendAuditPage> {
    if (!this.vilao.isConfigured()) {
      return { items: [], nextBefore: null, nextPageToken: null };
    }

    const page = await this.vilao.getUsagePage({
      days: 30,
      pageSize: query.limit ?? 50,
      pageToken: query.pageToken,
    });

    const q = query.q?.trim().toLowerCase();
    const items: AiSpendAuditRecord[] = [];

    for (const item of page.items) {
      const normalizedStatus: AuditSpendStatus =
        item.cost === null
          ? 'unpriced'
          : item.status.toLowerCase().includes('cap') || item.status.toLowerCase().includes('limit')
            ? 'capped'
            : 'ok';

      if (query.status && normalizedStatus !== query.status) continue;
      if (query.agent && item.provider !== query.agent && item.model !== query.agent) continue;

      const targetLabel = item.keyName ? `${item.keyName} · ${item.provider}` : item.provider;
      if (q) {
        const hay = `${targetLabel} ${item.model} ${item.id} ${item.status}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      items.push({
        id: item.id,
        occurredAt: item.occurredAt,
        targetLabel,
        agent: 'ViLao AI Gateway',
        model: item.model,
        inputTokens: item.inputTokens,
        outputTokens: item.outputTokens,
        costUsd: item.cost,
        costCurrency: item.currency,
        toolCalls: 0,
        rounds: 1,
        wallSec: item.latencySec,
        status: normalizedStatus,
        stopReason: item.status,
      });
    }

    return {
      items,
      nextBefore: null,
      nextPageToken: page.nextPageToken,
    };
  }

  private async readProviderBilling(
    period: SpendPeriod,
    refresh: boolean,
  ): Promise<ProviderBillingSnapshot> {
    if (!this.vilao.isConfigured()) {
      return {
        provider: 'ViLao AI',
        configured: false,
        connected: false,
        errorCode: 'auth/missing-token',
        errorMessage: 'Chưa cấu hình VILAO_PAT_TOKEN trên máy chủ API.',
        syncedAt: null,
        currency: 'VND',
        balance: null,
        withdrawableBalance: null,
        usedBalance: null,
        periodRequests: 0,
        periodInputTokens: 0,
        periodOutputTokens: 0,
        periodSpend: 0,
        byModel: [],
      };
    }

    try {
      const days = periodDays(period);
      const [balance, summary, byModel, firstUsagePage] = await Promise.all([
        this.vilao.getBalance({ bypassCache: refresh }),
        this.vilao.getLlmSummary({ bypassCache: refresh }).catch(() => null),
        this.vilao.getUsageModels({ bypassCache: refresh }).catch(() => []),
        this.vilao.getUsagePage({ days, pageSize: 100, bypassCache: refresh }).catch(() => ({
          items: [],
          nextPageToken: null,
          totalCount: 0,
        })),
      ]);

      let periodRequests = 0;
      let periodInputTokens = 0;
      let periodOutputTokens = 0;
      let periodSpend = 0;

      if (firstUsagePage.items.length > 0) {
        periodRequests = firstUsagePage.totalCount ?? firstUsagePage.items.length;
        for (const u of firstUsagePage.items) {
          periodInputTokens += u.inputTokens;
          periodOutputTokens += u.outputTokens;
          if (u.cost !== null) periodSpend += u.cost;
        }
      } else if (byModel.length > 0) {
        for (const m of byModel) {
          periodRequests += m.requests;
          periodInputTokens += m.inputTokens;
          periodOutputTokens += m.outputTokens;
          periodSpend += m.cost;
        }
      } else if (summary) {
        periodRequests = summary.requests;
        periodInputTokens = summary.inputTokens;
        periodOutputTokens = summary.outputTokens;
        periodSpend = summary.cost;
      }

      return {
        provider: 'ViLao AI',
        configured: true,
        connected: true,
        errorCode: null,
        errorMessage: null,
        syncedAt: new Date().toISOString(),
        currency: balance.currency,
        balance: balance.balance,
        withdrawableBalance: balance.withdrawableBalance,
        usedBalance: balance.usedBalance,
        periodRequests,
        periodInputTokens,
        periodOutputTokens,
        periodSpend: round2(periodSpend),
        byModel,
      };
    } catch (err) {
      const code = err instanceof VilaoApiError ? err.code : 'provider/unreachable';
      const message =
        err instanceof VilaoApiError
          ? err.retryAfterSec
            ? `${err.message} (thử lại sau ${err.retryAfterSec}s)`
            : err.message
          : (err as Error).message || 'Không thể kết nối tới ViLao AI API v2.';
      return {
        provider: 'ViLao AI',
        configured: true,
        connected: false,
        errorCode: code,
        errorMessage: message,
        syncedAt: null,
        currency: 'VND',
        balance: null,
        withdrawableBalance: null,
        usedBalance: null,
        periodRequests: 0,
        periodInputTokens: 0,
        periodOutputTokens: 0,
        periodSpend: 0,
        byModel: [],
      };
    }
  }

  private async readBudgetPolicy(now: Date = new Date()): Promise<BudgetPolicy> {
    const period = currentYearMonth(now);
    const [budgetRow, latestLog] = await Promise.all([
      this.budgets.findOne({
        where: {
          scopeType: 'department',
          scopeId: GLOBAL_AI_BUDGET_SCOPE_ID,
          period,
        },
      }),
      this.auditLogs.findOne({
        where: { action: 'ai_budget.updated' },
        order: { occurredAt: 'DESC' },
      }),
    ]);

    const envBudget = readInvestigationBudget(process.env).budget;
    const stored = (latestLog?.newValue ?? {}) as Partial<BudgetPolicy>;
    const storedInv = (stored.investigationBudget ?? {}) as Partial<InvestigationBudgetConfig>;

    const monthlyCapUsd = budgetRow
      ? Number(budgetRow.monthlyLimitUsd)
      : typeof stored.monthlyCapUsd === 'number'
        ? stored.monthlyCapUsd
        : DEFAULT_MONTHLY_CAP_USD;

    return {
      monthlyCapUsd: Number.isFinite(monthlyCapUsd)
        ? round2(monthlyCapUsd)
        : DEFAULT_MONTHLY_CAP_USD,
      warnPct: typeof stored.warnPct === 'number' ? stored.warnPct : DEFAULT_WARN_PCT,
      autoPause: typeof stored.autoPause === 'boolean' ? stored.autoPause : false,
      investigationBudget: {
        maxTokens:
          typeof storedInv.maxTokens === 'number' ? storedInv.maxTokens : envBudget.maxTokens,
        maxToolCalls:
          typeof storedInv.maxToolCalls === 'number'
            ? storedInv.maxToolCalls
            : envBudget.maxToolCalls,
        maxRounds:
          typeof storedInv.maxRounds === 'number' ? storedInv.maxRounds : envBudget.maxRounds,
        maxWallMs:
          typeof storedInv.maxWallMs === 'number' ? storedInv.maxWallMs : envBudget.maxWallMs,
      },
    };
  }

  private async readAgentEnabledMap(): Promise<Map<string, boolean>> {
    const logs = await this.auditLogs.find({
      where: { action: 'ai_agent.updated' },
      order: { occurredAt: 'DESC' },
      take: 100,
    });
    const map = new Map<string, boolean>();
    for (const log of logs) {
      const nv = log.newValue as { agentId?: unknown; enabled?: unknown } | null;
      if (typeof nv?.agentId === 'string' && typeof nv.enabled === 'boolean') {
        if (!map.has(nv.agentId)) map.set(nv.agentId, nv.enabled);
      }
    }
    return map;
  }

  private async queryAttempts(opts: {
    from?: Date;
    before?: Date;
    limit?: number;
  }): Promise<RawAttemptRow[]> {
    const qb = this.attempts
      .createQueryBuilder('a')
      .leftJoin('grading_result', 'gr', 'gr.id = a.grading_result_id')
      .leftJoin('submission', 's', 's.id = gr.submission_id')
      .leftJoin('exam_session', 'es', 'es.id = s.exam_session_id')
      .leftJoin('account', 't', 't.id = es.teacher_id')
      .select([
        'a.id AS "id"',
        'a.outcome AS "outcome"',
        'a.ungradable_reason AS "ungradableReason"',
        'a.investigation AS "investigation"',
        'a.challenge AS "challenge"',
        'a.model_used AS "modelUsed"',
        'a.tokens_in AS "tokensIn"',
        'a.tokens_out AS "tokensOut"',
        'a.cost_usd AS "costUsd"',
        'a.started_at AS "startedAt"',
        'a.finished_at AS "finishedAt"',
        's.student_mssv AS "studentMssv"',
        'es.name AS "sessionName"',
        'es.course_name AS "courseName"',
        't.name AS "teacherName"',
      ])
      .orderBy('a.started_at', 'DESC')
      .addOrderBy('a.id', 'DESC');

    if (opts.from) qb.andWhere('a.started_at >= :from', { from: opts.from });
    if (opts.before) qb.andWhere('a.started_at < :before', { before: opts.before });
    if (opts.limit) qb.limit(opts.limit);

    const raw = await qb.getRawMany<RawAttemptRow>();
    return raw.map((r) => ({
      ...r,
      startedAt: r.startedAt instanceof Date ? r.startedAt : new Date(r.startedAt),
      finishedAt: r.finishedAt
        ? r.finishedAt instanceof Date
          ? r.finishedAt
          : new Date(r.finishedAt)
        : null,
    }));
  }
}
