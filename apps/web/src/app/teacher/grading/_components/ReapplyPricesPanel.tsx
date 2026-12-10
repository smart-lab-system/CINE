'use client';

import { useState } from 'react';
import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useReapplyPreview, useReapplyPrices } from '@/hooks/useGrading';
import { formatVnPoints } from '@/lib/format';
import { formatDeductionString } from '@/lib/rules-vocab';
import { RULES_PATH } from '@/lib/rules-links';

/** Mức trừ dạng chuỗi thập phân theo ĐIỂM ("1.50") → "−1,5"; chưa có giá thì nói "chưa giá", không "-". */
const deduction = (d: string | null) => (d === null ? 'chưa giá' : formatDeductionString(d));

/**
 * "Cập nhật mức trừ cho phiên đã chốt" (spec §3.1, §3.10, T-UI-21).
 *
 * Đổi giá ở Bảng lỗi KHÔNG tự đổi điểm phiên đã chốt - bảng giá đã ghim lúc chốt. Muốn áp giá hiện hành phải làm
 * một thao tác riêng: xem trước (bài nào đổi điểm, luật nào đổi mức trừ), rồi xác nhận, và mỗi bài đổi điểm có một
 * dòng nhật ký. Server từ chối CẢ LƯỢT khi còn bài dính luật lúc chốt có giá mà nay chưa có giá - nên nút áp chỉ
 * bật khi bản xem trước không có bài nào "không áp được".
 */
export function ReapplyPricesPanel({ sessionId, rulesHref = RULES_PATH }: { sessionId: string; rulesHref?: string }) {
  const preview = useReapplyPreview(sessionId);
  const apply = useReapplyPrices(sessionId);
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState<number | null>(null);

  const plan = preview.data;
  const changes = plan?.changes ?? [];
  const skipped = plan?.skipped ?? [];
  const canApply = plan !== undefined && changes.length > 0 && skipped.length === 0 && !apply.isPending;

  return (
    <section
      aria-label="Cập nhật mức trừ cho phiên đã chốt"
      className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <RefreshCw className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-h3 text-foreground">Cập nhật mức trừ cho phiên đã chốt</h2>
          </div>
          <p className="max-w-2xl text-small text-muted-foreground">
            Đổi giá ở Bảng lỗi không tự đổi điểm phiên đã chốt - bảng giá đã ghim lúc chốt. Muốn áp giá hiện hành, xem
            trước rồi áp: mỗi bài đổi điểm có một dòng nhật ký.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button type="button" variant="outline" loading={preview.isPending} onClick={() => preview.mutate()}>
            Xem trước
          </Button>
          {preview.isPending && <span className="text-small text-muted-foreground">Đang tính…</span>}
          <Button type="button" disabled={!canApply} onClick={() => setConfirming(true)}>
            {changes.length > 0 ? `Cập nhật mức trừ cho ${changes.length} bài` : 'Cập nhật mức trừ cho phiên đã chốt'}
          </Button>
        </div>
      </div>

      {done !== null && (
        <Alert variant="success" role="status">
          <AlertDescription>Đã áp giá mới cho {done} bài.</AlertDescription>
        </Alert>
      )}

      {preview.isError && (
        <Alert variant="destructive">
          <AlertDescription>{preview.error.message}</AlertDescription>
        </Alert>
      )}

      {plan && changes.length === 0 && skipped.length === 0 && (
        <p className="rounded-lg border border-border bg-surface-2 px-3.5 py-2.5 text-small text-muted-foreground">
          Giá hiện hành không làm đổi điểm bài nào.
        </p>
      )}

      {skipped.length > 0 && (
        <Alert variant="warning">
          <AlertDescription className="flex flex-col gap-1.5">
            <span className="font-semibold">{skipped.length} bài không áp được</span>
            <span>
              Luật lúc chốt có giá nay chưa có giá - công bố như vậy là công bố một lỗi miễn phí, nên máy chủ từ chối cả
              lượt. Đặt giá trước.
            </span>
            <span>
              Luật:{' '}
              {[...new Set(skipped.flatMap((s) => s.ruleKeys))].sort().map((key, i) => (
                <span key={key}>
                  {i > 0 && ', '}
                  <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-caption">{key}</span>
                </span>
              ))}
            </span>
            <Link href={rulesHref} className="w-fit font-semibold underline underline-offset-2">
              Đặt giá ở Bảng lỗi
            </Link>
          </AlertDescription>
        </Alert>
      )}

      {changes.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Bài</TableHead>
                <TableHead>Điểm</TableHead>
                <TableHead>Chiều</TableHead>
                <TableHead>Luật đổi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {changes.map((c) => {
                const before = Number(c.oldScore);
                const after = Number(c.newScore);
                return (
                  <TableRow key={c.resultId}>
                    <TableCell>
                      <Link
                        href={`/teacher/grading/${c.resultId}?sessionId=${sessionId}`}
                        className="font-mono text-caption font-semibold text-accent-strong hover:underline"
                      >
                        {c.resultId.slice(0, 8)}
                      </Link>
                    </TableCell>
                    <TableCell className="tabular-nums">
                      <span>{formatVnPoints(before)}</span> → <span className="font-semibold">{formatVnPoints(after)}</span>
                    </TableCell>
                    <TableCell>
                      <Badge variant={after < before ? 'destructive' : after > before ? 'success' : 'default'}>
                        {after < before ? '↓ Giảm' : after > before ? '↑ Tăng' : '= Không đổi'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-small">
                      <ul className="flex flex-col gap-1">
                        {c.changedRules.map((r) => (
                          <li key={r.ruleId} className="flex flex-wrap items-baseline gap-2">
                            <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-caption">{r.ruleKey}</span>
                            <span className="tabular-nums text-foreground">
                              {deduction(r.oldDeduction)} → {deduction(r.newDeduction)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={confirming} onOpenChange={(open) => !open && setConfirming(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cập nhật mức trừ cho {changes.length} bài?</DialogTitle>
            <DialogDescription>
              {changes.length} bài đã công bố sẽ đổi điểm theo bảng giá hiện hành. Mỗi bài đổi điểm có một dòng nhật ký
              mang tên bạn: điểm cũ, điểm mới, luật và mức trừ đã đổi.
            </DialogDescription>
          </DialogHeader>
          {apply.isError && (
            <Alert variant="destructive">
              <AlertDescription>{apply.error.message}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirming(false)}>
              Huỷ
            </Button>
            <Button
              type="button"
              loading={apply.isPending}
              onClick={() =>
                apply.mutate(undefined, {
                  onSuccess: (data) => {
                    setDone(data.changed);
                    setConfirming(false);
                    preview.reset();
                  },
                })
              }
            >
              Cập nhật mức trừ
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
