'use client';

import Link from 'next/link';
import { Bot } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useSetSessionAiAgent, useTeacherAiAgents } from '@/hooks/useTeacherAiAgents';

export function AiAgentSelectorCard({
  sessionId,
  aiAgentId,
  readOnly = false,
}: {
  sessionId: string;
  aiAgentId: string | null;
  readOnly?: boolean;
}) {
  const agents = useTeacherAiAgents({ scope: 'custom' });
  const setAgent = useSetSessionAiAgent(sessionId);

  const enabledCustomAgents = (agents.data?.items ?? []).filter(
    (a) => a.scope === 'custom' && (a.enabled || a.id === aiAgentId),
  );
  const selected = enabledCustomAgents.find((a) => a.id === aiAgentId);

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-2 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-accent-strong" aria-hidden="true" />
          <span className="text-small font-semibold text-foreground">
            AI Agent chấm bài (tùy chọn)
          </span>
        </div>
        <Link
          href="/teacher/ai-agents"
          className="text-caption font-medium text-accent-strong hover:underline"
        >
          Quản lý Agent →
        </Link>
      </div>
      <div className="space-y-2.5 p-4">
        <label htmlFor="session-ai-agent-select" className="block text-caption text-muted-foreground">
          Chọn AI Agent tùy chỉnh cho phiên thi này hoặc giữ mặc định hệ thống của Admin.
        </label>
        <select
          id="session-ai-agent-select"
          value={aiAgentId ?? ''}
          disabled={readOnly || setAgent.isPending || agents.isLoading}
          onChange={(e) => {
            const val = e.target.value || null;
            setAgent.mutate(val);
          }}
          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-small text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
        >
          <option value="">Mặc định hệ thống (Investigator / Advocate chuẩn)</option>
          {enabledCustomAgents.map((agent) => (
            <option key={agent.id} value={agent.id}>
              {agent.name} · {agent.primaryModel}
              {!agent.enabled ? ' (đang tạm tắt)' : ''}
            </option>
          ))}
        </select>

        {selected && (
          <p className="text-caption text-muted-foreground">
            Pipeline <strong className="text-foreground">{selected.pipeline}</strong> · trần{' '}
            <span className="font-mono">{selected.budget.maxTokens.toLocaleString('vi-VN')}</span>{' '}
            token · ngưỡng tin cậy{' '}
            <span className="font-mono">{selected.confidenceThreshold.toFixed(2)}</span>.
          </p>
        )}

        {setAgent.isError && (
          <Alert variant="destructive">
            <AlertDescription>{setAgent.error.message}</AlertDescription>
          </Alert>
        )}
      </div>
    </div>
  );
}
