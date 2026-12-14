'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createTeacherAiAgent,
  deleteTeacherAiAgent,
  dryRunTeacherAiAgent,
  getTeacherAiAgent,
  getTeacherAiAgentMeta,
  listTeacherAiAgents,
  setSessionAiAgent,
  updateTeacherAiAgent,
  type CreateTeacherAiAgentInput,
  type DryRunTeacherAiAgentInput,
  type ListTeacherAiAgentsFilter,
  type UpdateTeacherAiAgentInput,
} from '@/lib/api/teacher-ai-agents';

export const TEACHER_AI_AGENTS_KEY = ['teacher', 'ai-agents'] as const;

export function useTeacherAiAgents(filter: ListTeacherAiAgentsFilter = {}) {
  return useQuery({
    queryKey: [...TEACHER_AI_AGENTS_KEY, 'list', filter],
    queryFn: () => listTeacherAiAgents(filter),
    staleTime: 20_000,
  });
}

export function useTeacherAiAgentMeta() {
  return useQuery({
    queryKey: [...TEACHER_AI_AGENTS_KEY, 'meta'],
    queryFn: () => getTeacherAiAgentMeta(),
    staleTime: 60_000,
  });
}

export function useTeacherAiAgent(id: string | undefined) {
  return useQuery({
    queryKey: [...TEACHER_AI_AGENTS_KEY, 'detail', id],
    queryFn: () => getTeacherAiAgent(id!),
    enabled: Boolean(id),
    retry: false,
  });
}

export function useCreateTeacherAiAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateTeacherAiAgentInput) => createTeacherAiAgent(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: TEACHER_AI_AGENTS_KEY });
    },
  });
}

export function useUpdateTeacherAiAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateTeacherAiAgentInput }) =>
      updateTeacherAiAgent(id, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: TEACHER_AI_AGENTS_KEY });
    },
  });
}

export function useDeleteTeacherAiAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteTeacherAiAgent(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: TEACHER_AI_AGENTS_KEY });
    },
  });
}

export function useDryRunTeacherAiAgent() {
  return useMutation({
    mutationFn: (body: DryRunTeacherAiAgentInput) => dryRunTeacherAiAgent(body),
  });
}

export function useSetSessionAiAgent(examSessionId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (aiAgentId: string | null) => setSessionAiAgent(examSessionId!, aiAgentId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['exam-session', examSessionId] });
      void qc.invalidateQueries({ queryKey: ['submissions', 'overview'] });
      void qc.invalidateQueries({ queryKey: TEACHER_AI_AGENTS_KEY });
    },
  });
}
