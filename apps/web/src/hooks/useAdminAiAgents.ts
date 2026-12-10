'use client';

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getAdminAiOverview,
  listAdminAiAuditSpend,
  listAdminAiModels,
  updateAdminAiAgent,
  updateAdminAiBudget,
  type AiSpendAuditFilter,
  type BudgetPolicy,
  type SpendPeriod,
  type UpdateAiAgentPatch,
} from '@/lib/api/admin-ai-agents';

export const ADMIN_AI_QUERY_KEY = ['admin', 'ai-agents'] as const;

export function useAdminAiOverview(period: SpendPeriod) {
  return useQuery({
    queryKey: [...ADMIN_AI_QUERY_KEY, 'overview', period],
    queryFn: () => getAdminAiOverview(period),
    staleTime: 30_000,
    retry: false,
  });
}

export function useAdminAiModels() {
  return useQuery({
    queryKey: [...ADMIN_AI_QUERY_KEY, 'models'],
    queryFn: () => listAdminAiModels(),
    staleTime: 60_000,
    retry: false,
  });
}

export function useAdminAiAuditSpend(filter: AiSpendAuditFilter) {
  return useInfiniteQuery({
    queryKey: [...ADMIN_AI_QUERY_KEY, 'audit-spend', filter],
    queryFn: ({ pageParam }) =>
      filter.source === 'provider'
        ? listAdminAiAuditSpend({ ...filter, pageToken: pageParam ?? undefined })
        : listAdminAiAuditSpend({ ...filter, before: pageParam ?? undefined }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) =>
      filter.source === 'provider' ? (last.nextPageToken ?? null) : last.nextBefore,
    staleTime: 30_000,
    retry: false,
  });
}

export function useUpdateAdminAiAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ agentId, body }: { agentId: string; body: UpdateAiAgentPatch }) =>
      updateAdminAiAgent(agentId, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ADMIN_AI_QUERY_KEY });
    },
  });
}

export function useUpdateAdminAiBudget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: BudgetPolicy) => updateAdminAiBudget(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ADMIN_AI_QUERY_KEY });
    },
  });
}
