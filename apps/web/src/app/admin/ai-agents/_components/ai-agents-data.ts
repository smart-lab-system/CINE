import type { AiSpendAuditRecord } from '@/lib/api/admin-ai-agents';

export type {
  AdminAiOverviewResponse,
  AiAgentConfig,
  AiSpendAuditFilter,
  AiSpendAuditPage,
  AiSpendAuditRecord,
  AiSpendSummary,
  AuditSpendSource,
  AuditSpendStatus,
  BudgetPolicy,
  DailySpendPoint,
  InvestigationBudgetConfig,
  LlmModelTier,
  ProviderBillingSnapshot,
  ProviderModelStat,
  SpendPeriod,
  TopSessionSpend,
  UpdateAiAgentPatch,
} from '@/lib/api/admin-ai-agents';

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
