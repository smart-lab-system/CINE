export type SpendPeriod = '7d' | '30d' | 'semester';

export interface InvestigationBudgetConfig {
  maxTokens: number;
  maxToolCalls: number;
  maxRounds: number;
  maxWallMs: number;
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
}

export type AuditSpendStatus = 'ok' | 'capped' | 'unpriced';

export interface AiSpendAuditRecord {
  id: string;
  occurredAt: string;
  targetLabel: string;
  agent: 'Investigator' | 'Advocate' | 'One-Shot' | 'Authoring';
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

export const DEFAULT_INVESTIGATION_BUDGET: InvestigationBudgetConfig = {
  maxTokens: 150_000,
  maxToolCalls: 25,
  maxRounds: 12,
  maxWallMs: 300_000,
};

export const INITIAL_LLM_TIERS: LlmModelTier[] = [
  {
    tier: 'Tier 1 (Primary)',
    model: 'claude-sonnet-4-6',
    provider: 'Anthropic / Gateway',
    inPerMTok: 3.0,
    outPerMTok: 15.0,
  },
  {
    tier: 'Tier 1 (Alt)',
    model: 'gpt-4.1',
    provider: 'OpenAI-Compatible',
    inPerMTok: 2.0,
    outPerMTok: 8.0,
  },
  {
    tier: 'Tier 2 (Fast)',
    model: 'claude-haiku-4-5',
    provider: 'Anthropic / Gateway',
    inPerMTok: 0.8,
    outPerMTok: 4.0,
  },
  {
    tier: 'Tier 2 (Fallback)',
    model: 'gpt-4.1-mini',
    provider: 'OpenAI-Compatible',
    inPerMTok: 0.4,
    outPerMTok: 1.6,
  },
  {
    tier: 'Tier 2 (Economy)',
    model: 'gpt-4.1-nano',
    provider: 'OpenAI-Compatible',
    inPerMTok: 0.1,
    outPerMTok: 0.4,
  },
  {
    tier: 'Tier 3 (Local / Custom)',
    model: 'qwen3-coder-32b',
    provider: 'OpenAI-Compatible',
    inPerMTok: null,
    outPerMTok: null,
  },
];

export const INITIAL_AI_AGENTS: AiAgentConfig[] = [
  {
    id: 'investigator',
    name: 'Investigator Agent',
    role: 'Điều tra mã nguồn, chạy test harness và trích xuất bằng chứng lỗi',
    pipeline: 'investigator',
    enabled: true,
    primaryModel: 'claude-sonnet-4-6',
    fallbackModel: 'gpt-4.1-mini',
    runs: 1120,
    spendUsd: 89.4,
    avgLatencySec: 18.4,
    successRatePct: 98.6,
  },
  {
    id: 'advocate',
    name: 'Advocate Agent',
    role: 'Phản biện bằng chứng lỗi, giảm tỷ lệ trừ điểm oan (false positive)',
    pipeline: 'challenge-phase',
    enabled: true,
    primaryModel: 'claude-haiku-4-5',
    fallbackModel: 'gpt-4.1-nano',
    runs: 418,
    spendUsd: 26.18,
    avgLatencySec: 4.2,
    successRatePct: 99.4,
  },
  {
    id: 'oneshot',
    name: 'One-Shot Grader',
    role: 'Chấm nhanh các bài ngắn, bài lý thuyết và rubric cấu trúc cố định',
    pipeline: 'one_shot',
    enabled: true,
    primaryModel: 'gpt-4.1-mini',
    fallbackModel: 'claude-haiku-4-5',
    runs: 236,
    spendUsd: 16.92,
    avgLatencySec: 2.9,
    successRatePct: 99.1,
  },
  {
    id: 'authoring',
    name: 'Exam Authoring Agent',
    role: 'Hỗ trợ giảng viên soạn đề, chuẩn hoá rubric và sinh gói đáp án mẫu',
    pipeline: 'exam-authoring',
    enabled: true,
    primaryModel: 'claude-sonnet-4-6',
    fallbackModel: 'gpt-4.1',
    runs: 68,
    spendUsd: 10.34,
    avgLatencySec: 11.6,
    successRatePct: 97.8,
  },
];

export const INITIAL_AUDIT_RECORDS: AiSpendAuditRecord[] = [
  {
    id: 'AUD-9021',
    occurredAt: '10/12/2026 11:42',
    targetLabel: 'GK PTUD Web · RES-81A2C4',
    agent: 'Investigator',
    model: 'claude-sonnet-4-6',
    inputTokens: 94_200,
    outputTokens: 12_800,
    costUsd: 0.4746,
    toolCalls: 19,
    rounds: 9,
    wallSec: 48,
    status: 'ok',
    stopReason: 'completed',
  },
  {
    id: 'AUD-9020',
    occurredAt: '10/12/2026 11:36',
    targetLabel: 'GK PTUD Web · RES-7F40D1',
    agent: 'Investigator',
    model: 'claude-sonnet-4-6',
    inputTokens: 151_400,
    outputTokens: 18_900,
    costUsd: 0.7377,
    toolCalls: 25,
    rounds: 12,
    wallSec: 184,
    status: 'capped',
    stopReason: 'maxTokens_exceeded (150,000)',
  },
  {
    id: 'AUD-9019',
    occurredAt: '10/12/2026 11:29',
    targetLabel: 'CK Java OOP · RES-4C12E8',
    agent: 'Advocate',
    model: 'claude-haiku-4-5',
    inputTokens: 21_500,
    outputTokens: 3_400,
    costUsd: 0.0308,
    toolCalls: 0,
    rounds: 1,
    wallSec: 4,
    status: 'ok',
    stopReason: 'completed',
  },
  {
    id: 'AUD-9018',
    occurredAt: '10/12/2026 11:14',
    targetLabel: 'TK CTDL · RES-2B99A0',
    agent: 'One-Shot',
    model: 'qwen3-coder-32b',
    inputTokens: 14_800,
    outputTokens: 2_100,
    costUsd: null,
    toolCalls: 0,
    rounds: 1,
    wallSec: 3,
    status: 'unpriced',
    stopReason: 'missing_tier_price (costOf -> null)',
  },
  {
    id: 'AUD-9017',
    occurredAt: '10/12/2026 10:50',
    targetLabel: 'Soạn đề CNM · EX-112',
    agent: 'Authoring',
    model: 'claude-sonnet-4-6',
    inputTokens: 32_100,
    outputTokens: 8_900,
    costUsd: 0.2298,
    toolCalls: 4,
    rounds: 3,
    wallSec: 12,
    status: 'ok',
    stopReason: 'completed',
  },
];

export const DAILY_SPEND_SERIES: DailySpendPoint[] = [
  { dateLabel: '04/12', investigator: 11.2, advocate: 3.1, other: 2.8 },
  { dateLabel: '05/12', investigator: 14.5, advocate: 4.2, other: 3.9 },
  { dateLabel: '06/12', investigator: 9.8, advocate: 2.9, other: 3.1 },
  { dateLabel: '07/12', investigator: 16.4, advocate: 4.8, other: 4.5 },
  { dateLabel: '08/12', investigator: 12.1, advocate: 3.6, other: 3.8 },
  { dateLabel: '09/12', investigator: 13.8, advocate: 4.1, other: 4.9 },
  { dateLabel: '10/12', investigator: 11.6, advocate: 3.5, other: 4.2 },
];

export const TOP_SPENDING_SESSIONS: TopSessionSpend[] = [
  {
    sessionName: 'GK PTUD Web — DHKTPM18ATT',
    courseName: 'Phát triển ứng dụng Web',
    teacherName: 'TS. Nguyễn Văn An',
    submissions: 62,
    totalTokensM: 11.8,
    totalCostUsd: 41.2,
  },
  {
    sessionName: 'CK Lập trình Java — DHKTPM18BTT',
    courseName: 'Lập trình hướng đối tượng',
    teacherName: 'ThS. Trần Thị Bình',
    submissions: 58,
    totalTokensM: 9.4,
    totalCostUsd: 32.85,
  },
  {
    sessionName: 'TK Cấu trúc dữ liệu — DHKHMT18A',
    courseName: 'Cấu trúc dữ liệu & GT',
    teacherName: 'ThS. Lê Minh Cường',
    submissions: 45,
    totalTokensM: 5.1,
    totalCostUsd: 18.42,
  },
];

export const PERIOD_MULTIPLIER: Record<SpendPeriod, number> = {
  '7d': 0.28,
  '30d': 1,
  semester: 2.65,
};

export function buildAuditCsv(records: AiSpendAuditRecord[]): string {
  const header = [
    'id',
    'occurredAt',
    'target',
    'agent',
    'model',
    'inputTokens',
    'outputTokens',
    'costUsd',
    'toolCalls',
    'rounds',
    'wallSec',
    'status',
    'stopReason',
  ].join(',');

  const escapeCell = (v: string | number | null) => {
    if (v === null) return 'null';
    const str = String(v);
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };

  const rows = records.map((r) =>
    [
      r.id,
      r.occurredAt,
      r.targetLabel,
      r.agent,
      r.model,
      r.inputTokens,
      r.outputTokens,
      r.costUsd === null ? 'null' : r.costUsd.toFixed(4),
      r.toolCalls,
      r.rounds,
      r.wallSec,
      r.status,
      r.stopReason,
    ]
      .map(escapeCell)
      .join(','),
  );

  return [header, ...rows].join('\n');
}
