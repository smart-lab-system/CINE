'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  Bot,
  Copy,
  Edit3,
  LayoutGrid,
  List,
  Plus,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  useDeleteTeacherAiAgent,
  useTeacherAiAgents,
  useUpdateTeacherAiAgent,
} from '@/hooks/useTeacherAiAgents';
import type {
  TeacherAgentPipeline,
  TeacherAgentScopeFilter,
  TeacherAiAgentView,
} from '@/lib/api/teacher-ai-agents';
import { DeleteAgentModal } from './_components/DeleteAgentModal';

const PIPELINE_BADGE: Record<TeacherAgentPipeline, string> = {
  investigator: 'Investigator',
  advocate: 'Advocate',
  one_shot: 'One-Shot',
};

const SKILL_SHORT_LABELS: Record<string, string> = {
  cpp_memory_pointers: 'Bộ nhớ & Con trỏ',
  dsa_overflow_edges: 'Tràn số & Biên',
  dsa_complexity_audit: 'Độ phức tạp',
  oop_design_principles: 'Thiết kế OOP',
  clean_code_structure: 'Clean Code',
  web_security_validation: 'Bảo mật Web',
  technical_report_rigor: 'Báo cáo / Tự luận',
};

export default function TeacherAiAgentsPage() {
  const [scope, setScope] = useState<TeacherAgentScopeFilter>('all');
  const [pipeline, setPipeline] = useState<'all' | TeacherAgentPipeline>('all');
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [deleteTarget, setDeleteTarget] = useState<TeacherAiAgentView | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const query = useTeacherAiAgents({ scope, pipeline, search });
  const updateAgent = useUpdateTeacherAiAgent();
  const deleteAgent = useDeleteTeacherAiAgent();

  const summary = query.data?.summary;
  const items = query.data?.items ?? [];

  function handleToggleEnabled(agent: TeacherAiAgentView) {
    setActionError(null);
    updateAgent.mutate(
      { id: agent.id, body: { enabled: !agent.enabled } },
      {
        onError: (err) => setActionError(err.message),
      },
    );
  }

  function handleConfirmDelete(agent: TeacherAiAgentView) {
    setDeleteError(null);
    deleteAgent.mutate(agent.id, {
      onSuccess: () => {
        setDeleteTarget(null);
        setDeleteError(null);
      },
      onError: (err) => {
        setDeleteError(err.message);
      },
    });
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-h1 text-foreground">Quản lý AI Agent chấm bài</h1>
          <p className="mt-1 text-small text-muted-foreground">
            Tạo, nhân bản và tinh chỉnh AI Agent riêng theo từng học phần. Agent mặc định hệ thống chỉ đọc và có thể nhân bản để tùy chỉnh.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            <RefreshCw
              className={`mr-1.5 h-4 w-4 ${query.isFetching ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Làm mới
          </Button>
          <Button asChild>
            <Link href="/teacher/ai-agents/new">
              <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Tạo AI Agent mới
            </Link>
          </Button>
        </div>
      </div>

      {/* KPI Row */}
      <section aria-label="Tổng quan AI Agent" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-surface p-4 shadow-sm">
          <div className="text-caption font-medium text-muted-foreground">Tổng AI Agent khả dụng</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-foreground">
            {summary?.total ?? '—'}
          </div>
          <div className="mt-1 text-caption text-muted-foreground">
            {summary ? `${summary.customCount} tùy chỉnh · ${summary.systemCount} hệ thống` : 'Đang tải…'}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface p-4 shadow-sm">
          <div className="text-caption font-medium text-muted-foreground">Agent của tôi (Tùy chỉnh)</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-foreground">
            {summary?.customCount ?? '—'}
          </div>
          <div className="mt-1 text-caption text-muted-foreground">
            Có thể chỉnh sửa, bật/tắt hoặc xóa
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface p-4 shadow-sm">
          <div className="text-caption font-medium text-muted-foreground">Đang kích hoạt</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-foreground">
            {summary?.activeCount ?? '—'}
          </div>
          <div className="mt-1 text-caption text-muted-foreground">
            Sẵn sàng gắn vào phiên chấm bài
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface p-4 shadow-sm">
          <div className="text-caption font-medium text-muted-foreground">Phiên thi đang gắn</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-foreground">
            {summary?.attachedSessionsTotal ?? '—'}
          </div>
          <div className="mt-1 text-caption text-muted-foreground">
            Agent đang gắn phiên sẽ được bảo vệ khỏi xóa nhầm
          </div>
        </div>
      </section>

      {/* Toolbar */}
      <section className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-3.5 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Phân loại AI Agent"
            className="inline-flex rounded-lg border border-border bg-surface-2 p-0.5 text-caption"
          >
            {(
              [
                ['all', 'Tất cả'],
                ['custom', 'Của tôi (Tùy chỉnh)'],
                ['system', 'Mặc định hệ thống'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={scope === key}
                onClick={() => setScope(key)}
                className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                  scope === key
                    ? 'bg-surface font-semibold text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative min-w-[13rem] flex-1 sm:max-w-xs">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo tên, slug, môn học, model…"
              className="w-full rounded-lg border border-border bg-background py-1.5 pl-9 pr-3 text-small text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <select
            aria-label="Lọc theo pipeline"
            value={pipeline}
            onChange={(e) => setPipeline(e.target.value as 'all' | TeacherAgentPipeline)}
            className="rounded-lg border border-border bg-background px-3 py-1.5 text-small text-foreground focus:border-primary focus:outline-none"
          >
            <option value="all">Mọi pipeline</option>
            <option value="investigator">Investigator (Sandbox)</option>
            <option value="advocate">Advocate (Phản biện)</option>
            <option value="one_shot">One-Shot (Chấm nhanh)</option>
          </select>
        </div>

        <div
          role="group"
          aria-label="Chế độ hiển thị"
          className="inline-flex self-end rounded-lg border border-border bg-surface-2 p-0.5 lg:self-auto"
        >
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-caption font-medium ${
              viewMode === 'grid'
                ? 'bg-surface font-semibold text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
            Thẻ
          </button>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-caption font-medium ${
              viewMode === 'table'
                ? 'bg-surface font-semibold text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <List className="h-3.5 w-3.5" aria-hidden="true" />
            Bảng
          </button>
        </div>
      </section>

      {actionError && (
        <Alert variant="destructive">
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      )}

      {/* Loading / Error / Empty / Data States */}
      {query.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-44 animate-pulse rounded-xl border border-border bg-surface p-5"
            />
          ))}
        </div>
      ) : query.isError ? (
        <Alert variant="destructive">
          <AlertDescription className="flex items-center justify-between gap-3">
            <span>{query.error.message}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void query.refetch()}>
              Thử lại
            </Button>
          </AlertDescription>
        </Alert>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-surface px-6 py-12 text-center">
          <Bot className="h-10 w-10 text-muted-foreground" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-foreground">
            Chưa tìm thấy AI Agent phù hợp
          </h2>
          <p className="mt-1 max-w-md text-small text-muted-foreground">
            Hãy thử đổi bộ lọc tìm kiếm hoặc tạo mới một AI Agent tùy chỉnh theo học phần của bạn.
          </p>
          <Button asChild className="mt-4">
            <Link href="/teacher/ai-agents/new">
              <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Tạo AI Agent mới
            </Link>
          </Button>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((agent) => {
            const isSystem = agent.scope === 'system';
            return (
              <article
                key={agent.id}
                className="flex flex-col justify-between rounded-xl border border-border bg-surface p-5 shadow-sm"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate text-base font-semibold text-foreground">
                          {agent.name}
                        </h2>
                        <code className="rounded bg-surface-2 px-1.5 py-0.5 text-caption text-muted-foreground">
                          {agent.slug}
                        </code>
                      </div>
                      <p className="mt-1 text-small text-muted-foreground">{agent.role}</p>
                    </div>

                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-caption font-medium ${
                        isSystem
                          ? 'bg-surface-2 text-muted-foreground'
                          : agent.enabled
                            ? 'bg-accent-subtle text-accent-strong'
                            : 'bg-surface-2 text-muted-foreground'
                      }`}
                    >
                      {isSystem ? (
                        <>
                          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                          Hệ thống
                        </>
                      ) : agent.enabled ? (
                        'Đang bật'
                      ) : (
                        'Tạm tắt'
                      )}
                    </span>
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-2 rounded-lg border border-border bg-surface-2/60 p-3 text-caption">
                    <div>
                      <dt className="text-muted-foreground">Model chính</dt>
                      <dd className="truncate font-mono font-medium text-foreground">
                        {agent.primaryModel}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Pipeline</dt>
                      <dd className="font-medium text-foreground">
                        {PIPELINE_BADGE[agent.pipeline]}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Học phần</dt>
                      <dd className="truncate font-medium text-foreground">
                        {agent.courseName ?? 'Tất cả môn của tôi'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Ngân sách / bài</dt>
                      <dd className="font-mono text-foreground">
                        {(agent.budget.maxTokens / 1000).toFixed(0)}k tok · {agent.budget.maxRounds}v
                      </dd>
                    </div>
                  </dl>

                  {agent.skills && agent.skills.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {agent.skills.map((skillId) => (
                        <span
                          key={skillId}
                          className="rounded-md border border-primary/20 bg-accent-subtle/60 px-2 py-0.5 text-[11px] font-medium text-accent-strong"
                        >
                          {SKILL_SHORT_LABELS[skillId] ?? skillId}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                  <span className="text-caption text-muted-foreground">
                    {isSystem
                      ? 'Chỉ đọc · Nhân bản để tùy chỉnh'
                      : `Đang gắn ${agent.attachedSessions} phiên thi`}
                  </span>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button type="button" size="sm" variant="outline" asChild>
                      <Link href={`/teacher/ai-agents/new?cloneFrom=${encodeURIComponent(agent.id)}`}>
                        <Copy className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                        Nhân bản
                      </Link>
                    </Button>

                    {!isSystem && (
                      <>
                        <Button type="button" size="sm" variant="outline" asChild>
                          <Link href={`/teacher/ai-agents/${encodeURIComponent(agent.id)}/edit`}>
                            <Edit3 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                            Chỉnh sửa
                          </Link>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => handleToggleEnabled(agent)}
                          disabled={updateAgent.isPending}
                          aria-label={agent.enabled ? 'Tạm tắt AI Agent' : 'Bật AI Agent'}
                        >
                          <Power className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setDeleteError(null);
                            setDeleteTarget(agent);
                          }}
                          aria-label={`Xóa ${agent.name}`}
                          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
          <table className="w-full text-left text-small">
            <thead className="border-b border-border bg-surface-2 text-caption font-semibold text-muted-foreground">
              <tr>
                <th className="px-4 py-3">AI Agent</th>
                <th className="px-4 py-3">Phạm vi</th>
                <th className="px-4 py-3">Pipeline &amp; Model</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((agent) => {
                const isSystem = agent.scope === 'system';
                return (
                  <tr key={agent.id} className="hover:bg-surface-2/40">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-foreground">{agent.name}</div>
                      <div className="font-mono text-caption text-muted-foreground">{agent.slug}</div>
                    </td>
                    <td className="px-4 py-3 text-caption text-foreground">
                      <div>{agent.courseName ?? 'Tất cả môn của tôi'}</div>
                      <div className="text-muted-foreground">
                        {isSystem ? 'Mặc định hệ thống' : `${agent.attachedSessions} phiên đang gắn`}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-caption">
                      <div className="font-medium text-foreground">
                        {PIPELINE_BADGE[agent.pipeline]}
                      </div>
                      <div className="font-mono text-muted-foreground">{agent.primaryModel}</div>
                    </td>
                    <td className="px-4 py-3 text-caption">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 font-medium ${
                          agent.enabled
                            ? 'bg-accent-subtle text-accent-strong'
                            : 'bg-surface-2 text-muted-foreground'
                        }`}
                      >
                        {agent.enabled ? 'Đang bật' : 'Tạm tắt'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button type="button" size="sm" variant="outline" asChild>
                          <Link href={`/teacher/ai-agents/new?cloneFrom=${encodeURIComponent(agent.id)}`}>
                            Nhân bản
                          </Link>
                        </Button>
                        {!isSystem && (
                          <>
                            <Button type="button" size="sm" variant="outline" asChild>
                              <Link href={`/teacher/ai-agents/${encodeURIComponent(agent.id)}/edit`}>
                                Sửa
                              </Link>
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setDeleteError(null);
                                setDeleteTarget(agent);
                              }}
                              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                            >
                              Xóa
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <DeleteAgentModal
        agent={deleteTarget}
        isDeleting={deleteAgent.isPending}
        errorMessage={deleteError}
        onCancel={() => {
          setDeleteTarget(null);
          setDeleteError(null);
        }}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
