'use client';

import { AlertTriangle, Trash2, X } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { TeacherAiAgentView } from '@/lib/api/teacher-ai-agents';

interface DeleteAgentModalProps {
  agent: TeacherAiAgentView | null;
  isDeleting: boolean;
  errorMessage: string | null;
  onCancel: () => void;
  onConfirm: (agent: TeacherAiAgentView) => void;
}

export function DeleteAgentModal({
  agent,
  isDeleting,
  errorMessage,
  onCancel,
  onConfirm,
}: DeleteAgentModalProps) {
  if (!agent) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-agent-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4 backdrop-blur-[1px]"
    >
      <div className="w-full max-w-md rounded-xl border border-border bg-surface p-5 shadow-lg">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 id="delete-agent-title" className="text-base font-semibold text-foreground">
                Xóa AI Agent tùy chỉnh
              </h2>
              <p className="text-caption text-muted-foreground">
                Thao tác này không thể hoàn tác.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isDeleting}
            aria-label="Đóng hộp thoại"
            className="rounded-lg p-1 text-muted-foreground hover:bg-surface-2 hover:text-foreground"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 space-y-3 text-small text-muted-foreground">
          <p>
            Bạn sắp xóa vĩnh viễn AI Agent{' '}
            <span className="font-semibold text-foreground">{agent.name}</span>{' '}
            (<code className="rounded bg-surface-2 px-1.5 py-0.5 text-caption">{agent.slug}</code>).
          </p>

          {agent.attachedSessions > 0 && (
            <Alert variant="warning">
              <AlertDescription>
                Agent này hiện đang gắn với <strong>{agent.attachedSessions} phiên thi</strong>. Hệ
                thống sẽ chặn xóa để tránh ảnh hưởng tới phiên đang dùng — bạn nên gỡ khỏi phiên
                hoặc chuyển sang <strong>Tạm tắt</strong>.
              </AlertDescription>
            </Alert>
          )}

          {errorMessage && (
            <Alert variant="destructive">
              <AlertDescription>{errorMessage}</AlertDescription>
            </Alert>
          )}
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCancel} disabled={isDeleting}>
            Hủy
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => onConfirm(agent)}
            disabled={isDeleting}
          >
            <Trash2 className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {isDeleting ? 'Đang xóa…' : 'Xác nhận xóa'}
          </Button>
        </div>
      </div>
    </div>
  );
}
