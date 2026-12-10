import { getAccessToken } from '@/lib/auth-token';

export type SpendPeriod = '7d' | '30d' | 'semester';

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

export interface AdminAiOverviewResponse {
  summary: AiSpendSummary;
  budget: BudgetPolicy;
  agents: AiAgentConfig[];
  dailySeries: DailySpendPoint[];
  topSessions: TopSessionSpend[];
}

export interface AiSpendAuditFilter {
  q?: string;
  agent?: string;
  status?: AuditSpendStatus;
  before?: string;
}

export interface AiSpendAuditPage {
  items: AiSpendAuditRecord[];
  nextBefore: string | null;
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

export function getAdminAiOverview(period: SpendPeriod): Promise<AdminAiOverviewResponse> {
  const params = new URLSearchParams({ period });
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
  if (filter.q) params.set('q', filter.q);
  if (filter.agent) params.set('agent', filter.agent);
  if (filter.status) params.set('status', filter.status);
  if (filter.before) params.set('before', filter.before);
  return adminAiFetch<AiSpendAuditPage>(`/admin/ai-agents/audit-spend?${params.toString()}`);
}
