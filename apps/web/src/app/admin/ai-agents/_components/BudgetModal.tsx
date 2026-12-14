'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { BudgetPolicy } from './ai-agents-data';

interface BudgetModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: BudgetPolicy | null;
  isSaving?: boolean;
  errorMessage?: string | null;
  onSave: (next: BudgetPolicy) => void;
}

export function BudgetModal({
  open,
  onOpenChange,
  value,
  isSaving = false,
  errorMessage = null,
  onSave,
}: BudgetModalProps) {
  const [monthlyCapUsd, setMonthlyCapUsd] = useState('');
  const [warnPct, setWarnPct] = useState('');
  const [autoPause, setAutoPause] = useState(true);
  const [maxTokens, setMaxTokens] = useState('');
  const [maxToolCalls, setMaxToolCalls] = useState('');
  const [maxRounds, setMaxRounds] = useState('');
  const [maxWallMs, setMaxWallMs] = useState('');

  useEffect(() => {
    if (!open || !value) return;
    setMonthlyCapUsd(String(value.monthlyCapUsd));
    setWarnPct(String(value.warnPct));
    setAutoPause(value.autoPause);
    setMaxTokens(String(value.investigationBudget.maxTokens));
    setMaxToolCalls(String(value.investigationBudget.maxToolCalls));
    setMaxRounds(String(value.investigationBudget.maxRounds));
    setMaxWallMs(String(value.investigationBudget.maxWallMs));
  }, [open, value]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!value) return;
    const positiveOr = (raw: string, fallback: number) => {
      const n = Number(raw);
      return Number.isFinite(n) && n > 0 ? n : fallback;
    };
    onSave({
      monthlyCapUsd: positiveOr(monthlyCapUsd, value.monthlyCapUsd),
      warnPct: Math.min(99, Math.max(50, positiveOr(warnPct, value.warnPct))),
      autoPause,
      investigationBudget: {
        maxTokens: Math.round(positiveOr(maxTokens, value.investigationBudget.maxTokens)),
        maxToolCalls: Math.round(positiveOr(maxToolCalls, value.investigationBudget.maxToolCalls)),
        maxRounds: Math.round(positiveOr(maxRounds, value.investigationBudget.maxRounds)),
        maxWallMs: Math.round(positiveOr(maxWallMs, value.investigationBudget.maxWallMs)),
      },
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Cấu hình ngân sách &amp; trần InvestigationBudget</DialogTitle>
          <DialogDescription>
            Thiết lập hạn mức chi tiêu tháng, ngưỡng cảnh báo và các trần an toàn cho mỗi lượt điều tra AI.
          </DialogDescription>
        </DialogHeader>

        {errorMessage && (
          <Alert variant="destructive">
            <AlertDescription>{errorMessage}</AlertDescription>
          </Alert>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ai-monthly-cap">Hạn mức tháng (USD)</Label>
              <Input
                id="ai-monthly-cap"
                type="number"
                min={50}
                step={10}
                value={monthlyCapUsd}
                onChange={(e) => setMonthlyCapUsd(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ai-warn-pct">Ngưỡng cảnh báo (%)</Label>
              <Input
                id="ai-warn-pct"
                type="number"
                min={50}
                max={99}
                value={warnPct}
                onChange={(e) => setWarnPct(e.target.value)}
              />
            </div>
          </div>

          <div className="rounded-lg border border-border bg-surface-2/60 p-3.5">
            <p className="mb-3 text-caption font-semibold text-foreground">
              Trần mỗi lượt Investigator (<code className="font-mono">InvestigationBudget</code>)
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="ai-max-tokens" className="font-mono text-caption">
                  maxTokens
                </Label>
                <Input
                  id="ai-max-tokens"
                  type="number"
                  step={10000}
                  value={maxTokens}
                  onChange={(e) => setMaxTokens(e.target.value)}
                  className="font-mono tabular-nums"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="ai-max-tools" className="font-mono text-caption">
                  maxToolCalls
                </Label>
                <Input
                  id="ai-max-tools"
                  type="number"
                  value={maxToolCalls}
                  onChange={(e) => setMaxToolCalls(e.target.value)}
                  className="font-mono tabular-nums"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="ai-max-rounds" className="font-mono text-caption">
                  maxRounds
                </Label>
                <Input
                  id="ai-max-rounds"
                  type="number"
                  value={maxRounds}
                  onChange={(e) => setMaxRounds(e.target.value)}
                  className="font-mono tabular-nums"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="ai-max-wall" className="font-mono text-caption">
                  maxWallMs (ms)
                </Label>
                <Input
                  id="ai-max-wall"
                  type="number"
                  step={10000}
                  value={maxWallMs}
                  onChange={(e) => setMaxWallMs(e.target.value)}
                  className="font-mono tabular-nums"
                />
              </div>
            </div>
          </div>

          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-border p-3">
            <span className="flex flex-col gap-0.5">
              <span className="text-small font-semibold text-foreground">
                Tự động tạm dừng Agent khi vượt 100% hạn mức
              </span>
              <span className="text-caption text-muted-foreground">
                Ngăn phát sinh chi phí ngoài dự kiến cho tới khi quản trị viên mở lại
              </span>
            </span>
            <input
              type="checkbox"
              checked={autoPause}
              onChange={(e) => setAutoPause(e.target.checked)}
              className="h-4 w-4 cursor-pointer accent-accent-strong"
            />
          </label>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Huỷ
            </Button>
            <Button type="submit" loading={isSaving} disabled={!value || isSaving}>
              Lưu cấu hình
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
