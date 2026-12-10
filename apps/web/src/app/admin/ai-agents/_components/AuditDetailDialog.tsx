'use client';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { AiSpendAuditRecord, InvestigationBudgetConfig } from './ai-agents-data';

interface AuditDetailDialogProps {
  record: AiSpendAuditRecord | null;
  budget: InvestigationBudgetConfig;
  onClose: () => void;
}

export function AuditDetailDialog({ record, budget, onClose }: AuditDetailDialogProps) {
  return (
    <Dialog open={record !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        {record && (
          <>
            <DialogHeader>
              <DialogTitle>Chi tiết bản ghi Audit AI</DialogTitle>
              <DialogDescription className="font-mono">
                {record.id} · {record.occurredAt}
              </DialogDescription>
            </DialogHeader>

            <div className="flex flex-col gap-4 text-small">
              <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface-2/60 p-3.5">
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Đối tượng</span>
                  <span className="font-semibold text-foreground">{record.targetLabel}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">AI Agent</span>
                  <span className="font-semibold text-primary">{record.agent}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Model thực thi</span>
                  <span className="font-mono text-foreground">{record.model}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Chi phí tính toán</span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      record.costUsd === null ? 'text-danger-strong' : 'text-foreground'
                    }`}
                  >
                    {record.costUsd === null ? 'null (thiếu đơn giá)' : `$${record.costUsd.toFixed(4)} USD`}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Lý do kết thúc</span>
                  <span className="font-mono text-caption text-foreground">{record.stopReason}</span>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <p className="text-caption font-semibold text-foreground">
                  Mức tiêu thụ so với trần InvestigationBudget
                </p>
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-border p-3 text-caption">
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Tokens</span>
                    <span className="font-mono tabular-nums text-foreground">
                      {(record.inputTokens + record.outputTokens).toLocaleString('vi-VN')} /{' '}
                      {budget.maxTokens.toLocaleString('vi-VN')}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Tool calls</span>
                    <span className="font-mono tabular-nums text-foreground">
                      {record.toolCalls} / {budget.maxToolCalls}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Rounds</span>
                    <span className="font-mono tabular-nums text-foreground">
                      {record.rounds} / {budget.maxRounds}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Wall time</span>
                    <span className="font-mono tabular-nums text-foreground">
                      {record.wallSec}s / {Math.round(budget.maxWallMs / 1000)}s
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <p className="text-caption font-semibold text-foreground">Payload usage_by_model</p>
                <pre className="overflow-x-auto rounded-lg border border-border bg-surface-2 p-3 font-mono text-caption text-foreground">
                  {JSON.stringify(
                    {
                      [record.model]: {
                        inputTokens: record.inputTokens,
                        outputTokens: record.outputTokens,
                        cachedTokens: 0,
                      },
                      computedCostUsd: record.costUsd,
                      stopReason: record.stopReason,
                    },
                    null,
                    2,
                  )}
                </pre>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
