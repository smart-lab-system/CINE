import { getAccessToken } from '@/lib/auth-token';
import type { LlmModelTier } from './admin-ai-agents';
import type { ExamSessionResponse } from './exam-session';

export type TeacherAgentScope = 'system' | 'custom';
export type TeacherAgentScopeFilter = 'all' | 'custom' | 'system';
export type TeacherAgentDeliverableType = 'code_project' | 'document' | 'mixed';
export type TeacherAgentPipeline = 'investigator' | 'advocate' | 'one_shot';
export type TeacherAgentTool = 'sandbox_exec' | 'read_files' | 'static_lint' | 'rubric_check';
export type TeacherAgentSkillId =
  | 'cpp_memory_pointers'
  | 'dsa_overflow_edges'
  | 'dsa_complexity_audit'
  | 'oop_design_principles'
  | 'clean_code_structure'
  | 'web_security_validation'
  | 'technical_report_rigor';

export interface TeacherAiAgentSkillOption {
  id: TeacherAgentSkillId;
  label: string;
  category: string;
  summary: string;
}

export interface TeacherAgentBudget {
  maxTokens: number;
  maxRounds: number;
  maxToolCalls: number;
  maxWallSec: number;
}

export interface TeacherAiAgentView {
  id: string;
  slug: string;
  name: string;
  role: string;
  scope: TeacherAgentScope;
  courseName: string | null;
  deliverableType: TeacherAgentDeliverableType;
  pipeline: TeacherAgentPipeline;
  primaryModel: string;
  fallbackModel: string | null;
  systemPrompt: string;
  confidenceThreshold: number;
  tools: TeacherAgentTool[];
  skills: TeacherAgentSkillId[];
  budget: TeacherAgentBudget;
  enabled: boolean;
  attachedSessions: number;
  clonedFromId: string | null;
  updatedAt: string | null;
}

export interface TeacherAiAgentsListResponse {
  summary: {
    total: number;
    customCount: number;
    systemCount: number;
    activeCount: number;
    attachedSessionsTotal: number;
  };
  items: TeacherAiAgentView[];
}

export interface TeacherAiAgentPromptTemplate {
  key: string;
  label: string;
  prompt: string;
}

export interface TeacherAiAgentMetaResponse {
  models: LlmModelTier[];
  courses: string[];
  budgetCeiling: TeacherAgentBudget;
  allowedTools: TeacherAgentTool[];
  availableSkills: TeacherAiAgentSkillOption[];
  promptTemplates: TeacherAiAgentPromptTemplate[];
}

export interface CreateTeacherAiAgentInput {
  name: string;
  slug?: string;
  role: string;
  courseName?: string | null;
  deliverableType: TeacherAgentDeliverableType;
  pipeline: TeacherAgentPipeline;
  primaryModel: string;
  fallbackModel?: string | null;
  systemPrompt: string;
  confidenceThreshold: number;
  tools: TeacherAgentTool[];
  skills?: TeacherAgentSkillId[];
  budget: TeacherAgentBudget;
  enabled?: boolean;
  clonedFromId?: string | null;
}

export type UpdateTeacherAiAgentInput = Partial<CreateTeacherAiAgentInput>;

export interface DryRunTeacherAiAgentInput {
  name?: string;
  pipeline: TeacherAgentPipeline;
  deliverableType: TeacherAgentDeliverableType;
  primaryModel: string;
  fallbackModel?: string | null;
  systemPrompt: string;
  confidenceThreshold: number;
  tools: TeacherAgentTool[];
  skills?: TeacherAgentSkillId[];
  budget: TeacherAgentBudget;
}

export interface DryRunCheckItem {
  code: string;
  severity: 'ok' | 'warn' | 'error';
  message: string;
}

export interface TeacherAiAgentDryRunResponse {
  valid: boolean;
  checks: DryRunCheckItem[];
  estimatedTokensPerSubmission: number;
  estimatedCostUsdPerSubmission: number | null;
}

export interface ListTeacherAiAgentsFilter {
  scope?: TeacherAgentScopeFilter;
  pipeline?: 'all' | TeacherAgentPipeline;
  search?: string;
}

const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(
  /\/$/,
  '',
);

async function teacherAiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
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
    throw new Error(serverMessage ?? `Yêu cầu tới máy chủ AI Agent thất bại (mã ${res.status}).`);
  }
  return (await res.json()) as T;
}

export function listTeacherAiAgents(
  filter: ListTeacherAiAgentsFilter = {},
): Promise<TeacherAiAgentsListResponse> {
  const params = new URLSearchParams();
  if (filter.scope && filter.scope !== 'all') params.set('scope', filter.scope);
  if (filter.pipeline && filter.pipeline !== 'all') params.set('pipeline', filter.pipeline);
  if (filter.search?.trim()) params.set('search', filter.search.trim());
  const qs = params.toString();
  return teacherAiFetch<TeacherAiAgentsListResponse>(
    `/teacher/ai-agents${qs ? `?${qs}` : ''}`,
  );
}

export function getTeacherAiAgentMeta(): Promise<TeacherAiAgentMetaResponse> {
  return teacherAiFetch<TeacherAiAgentMetaResponse>('/teacher/ai-agents/meta');
}

export function getTeacherAiAgent(id: string): Promise<TeacherAiAgentView> {
  return teacherAiFetch<TeacherAiAgentView>(`/teacher/ai-agents/${encodeURIComponent(id)}`);
}

export function createTeacherAiAgent(
  body: CreateTeacherAiAgentInput,
): Promise<TeacherAiAgentView> {
  return teacherAiFetch<TeacherAiAgentView>('/teacher/ai-agents', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateTeacherAiAgent(
  id: string,
  body: UpdateTeacherAiAgentInput,
): Promise<TeacherAiAgentView> {
  return teacherAiFetch<TeacherAiAgentView>(`/teacher/ai-agents/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function deleteTeacherAiAgent(id: string): Promise<{ deleted: true; id: string }> {
  return teacherAiFetch<{ deleted: true; id: string }>(
    `/teacher/ai-agents/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

export function dryRunTeacherAiAgent(
  body: DryRunTeacherAiAgentInput,
): Promise<TeacherAiAgentDryRunResponse> {
  return teacherAiFetch<TeacherAiAgentDryRunResponse>('/teacher/ai-agents/dry-run', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function setSessionAiAgent(
  sessionId: string,
  aiAgentId: string | null,
): Promise<ExamSessionResponse> {
  return teacherAiFetch<ExamSessionResponse>(
    `/exam-sessions/${encodeURIComponent(sessionId)}/ai-agent`,
    {
      method: 'PATCH',
      body: JSON.stringify({ aiAgentId }),
    },
  );
}
