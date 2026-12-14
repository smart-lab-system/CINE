'use client';

import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  useCreateTeacherAiAgent,
  useTeacherAiAgent,
  useTeacherAiAgentMeta,
} from '@/hooks/useTeacherAiAgents';
import { TeacherAiAgentEditor } from '../_components/TeacherAiAgentEditor';

function NewTeacherAiAgentContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const cloneFrom = searchParams.get('cloneFrom') ?? undefined;

  const meta = useTeacherAiAgentMeta();
  const sourceAgent = useTeacherAiAgent(cloneFrom);
  const createAgent = useCreateTeacherAiAgent();

  if (meta.isLoading || (cloneFrom && sourceAgent.isLoading)) {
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

  if (meta.isError || !meta.data) {
    return (
      <div className="mx-auto w-full max-w-4xl space-y-3">
        <Alert variant="destructive">
          <AlertDescription>
            {meta.error?.message ?? 'Không tải được danh mục model và cấu hình hệ thống.'}
          </AlertDescription>
        </Alert>
        <Button asChild variant="outline">
          <Link href="/teacher/ai-agents">Quay lại danh sách</Link>
        </Button>
      </div>
    );
  }

  return (
    <TeacherAiAgentEditor
      key={sourceAgent.data?.id ?? 'new'}
      mode="create"
      meta={meta.data}
      initialAgent={sourceAgent.data ?? null}
      clonedFromId={cloneFrom ?? null}
      isSubmitting={createAgent.isPending}
      submitError={createAgent.error?.message ?? null}
      onSubmit={(payload) => {
        createAgent.mutate(payload, {
          onSuccess: () => {
            router.push('/teacher/ai-agents');
          },
        });
      }}
    />
  );
}

export default function NewTeacherAiAgentPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-6xl space-y-4">
          <div className="h-16 animate-pulse rounded-xl bg-surface" />
          <div className="h-96 animate-pulse rounded-xl bg-surface" />
        </div>
      }
    >
      <NewTeacherAiAgentContent />
    </Suspense>
  );
}
