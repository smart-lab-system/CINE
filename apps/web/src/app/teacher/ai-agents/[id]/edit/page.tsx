'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  useTeacherAiAgent,
  useTeacherAiAgentMeta,
  useUpdateTeacherAiAgent,
} from '@/hooks/useTeacherAiAgents';
import { TeacherAiAgentEditor } from '../../_components/TeacherAiAgentEditor';

export default function EditTeacherAiAgentPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params?.id;

  const meta = useTeacherAiAgentMeta();
  const agent = useTeacherAiAgent(id);
  const updateAgent = useUpdateTeacherAiAgent();

  if (meta.isLoading || agent.isLoading) {
    return (
      <div className="mx-auto w-full max-w-6xl space-y-4">
        <div className="h-16 animate-pulse rounded-xl bg-surface" />
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="h-96 animate-pulse rounded-xl bg-surface lg:col-span-8" />
          <div className="h-64 animate-pulse rounded-xl bg-surface lg:col-span-4" />
        </div>
      </div>
    );
  }

  if (meta.isError || agent.isError || !meta.data || !agent.data) {
    return (
      <div className="mx-auto w-full max-w-4xl space-y-3">
        <Alert variant="destructive">
          <AlertDescription>
            {agent.error?.message ?? meta.error?.message ?? 'Không tìm thấy AI Agent cần chỉnh sửa.'}
          </AlertDescription>
        </Alert>
        <Button asChild variant="outline">
          <Link href="/teacher/ai-agents">Quay lại danh sách</Link>
        </Button>
      </div>
    );
  }

  if (agent.data.scope === 'system') {
    return (
      <div className="mx-auto w-full max-w-4xl space-y-4">
        <Alert variant="info">
          <AlertDescription>
            <strong>{agent.data.name}</strong> là AI Agent mặc định của hệ thống nên không thể sửa
            trực tiếp. Bạn có thể nhân bản sang phiên bản tùy chỉnh riêng.
          </AlertDescription>
        </Alert>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/teacher/ai-agents">Quay lại danh sách</Link>
          </Button>
          <Button asChild>
            <Link href={`/teacher/ai-agents/new?cloneFrom=${encodeURIComponent(agent.data.id)}`}>
              Nhân bản để tùy chỉnh
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <TeacherAiAgentEditor
      key={agent.data.id}
      mode="edit"
      meta={meta.data}
      initialAgent={agent.data}
      isSubmitting={updateAgent.isPending}
      submitError={updateAgent.error?.message ?? null}
      onSubmit={(payload) => {
        updateAgent.mutate(
          { id: agent.data.id, body: payload },
          {
            onSuccess: () => {
              router.push('/teacher/ai-agents');
            },
          },
        );
      }}
    />
  );
}
