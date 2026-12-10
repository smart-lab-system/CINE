import { getAccessToken } from '@/lib/auth-token';

export type SpendPeriod = '7d' | '30d' | 'semester';
export type AuditSpendSource = 'local' | 'provider';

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

export type AuditSpendStatus = 'ok' | 'capped' | 'unpriced';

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

export interface ProviderModelStat {
  model: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cost: number;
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
  byModel: ProviderModelStat[];
}

export interface AdminAiOverviewResponse {
  summary: AiSpendSummary;
  budget: BudgetPolicy;
  agents: AiAgentConfig[];
  dailySeries: DailySpendPoint[];
  topSessions: TopSessionSpend[];
  providerBilling?: ProviderBillingSnapshot;
}

export interface AiSpendAuditFilter {
  source?: AuditSpendSource;
  q?: string;
  agent?: string;
  status?: AuditSpendStatus;
  before?: string;
  pageToken?: string;
}

export interface AiSpendAuditPage {
  items: AiSpendAuditRecord[];
  nextBefore: string | null;
  nextPageToken?: string | null;
}

export interface UpdateAiAgentPatch {
  enabled?: boolean;
  primaryModel?: string;
  fallbackModel?: string;
}

const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(
  /\/$/,
  '',
);

async function adminAiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getAccessToken();
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const res = await fetch(`${API_URL}${path}`, { ...init, headers });
  if (!res.ok) {
    let serverMessage: string | undefined;
    try {
      const body = (await res.json()) as { message?: string | string[] };
      if (typeof body.message === 'string') serverMessage = body.message;
      else if (Array.isArray(body.message)) serverMessage = body.message.join('; ');
    } catch {
      /* ignore non-JSON error body */
    }
    throw new Error(serverMessage ?? `Yêu cầu tới máy chủ AI thất bại (mã ${res.status}).`);
  }
  return (await res.json()) as T;
}

export function getAdminAiOverview(
  period: SpendPeriod,
  opts?: { refresh?: boolean },
): Promise<AdminAiOverviewResponse> {
  const params = new URLSearchParams({ period });
  if (opts?.refresh) params.set('refresh', 'true');
  return adminAiFetch<AdminAiOverviewResponse>(`/admin/ai-agents/overview?${params.toString()}`);
}

export function listAdminAiModels(): Promise<LlmModelTier[]> {
  return adminAiFetch<LlmModelTier[]>('/admin/ai-agents/models');
}

export function updateAdminAiAgent(
  agentId: string,
  body: UpdateAiAgentPatch,
): Promise<AiAgentConfig> {
  return adminAiFetch<AiAgentConfig>(`/admin/ai-agents/${encodeURIComponent(agentId)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function updateAdminAiBudget(body: BudgetPolicy): Promise<BudgetPolicy> {
  return adminAiFetch<BudgetPolicy>('/admin/ai-agents/budget', {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function listAdminAiAuditSpend(filter: AiSpendAuditFilter): Promise<AiSpendAuditPage> {
  const params = new URLSearchParams({ limit: '50' });
  if (filter.source) params.set('source', filter.source);
  if (filter.q) params.set('q', filter.q);
  if (filter.agent) params.set('agent', filter.agent);
  if (filter.status) params.set('status', filter.status);
  if (filter.before) params.set('before', filter.before);
  if (filter.pageToken) params.set('pageToken', filter.pageToken);
  return adminAiFetch<AiSpendAuditPage>(`/admin/ai-agents/audit-spend?${params.toString()}`);
}
