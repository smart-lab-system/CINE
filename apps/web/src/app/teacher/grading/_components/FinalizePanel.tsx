'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, FileSpreadsheet, Info, Lock, ShieldCheck } from 'lucide-react';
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
import { useFinalizeGrades } from '@/hooks/useGrading';
import { blockers, finalizeCounts } from '@/lib/session-triage';
import type { GradingResult } from '@/lib/api/grading';
import { ExportCsvButton } from './ExportCsvButton';
import { ReapplyPricesPanel } from './ReapplyPricesPanel';

/**
 * Chốt điểm phiên (spec §3.10) - MỘT thao tác riêng, không gộp vào việc ghi file. Ba tình huống: còn bài chưa xong ·
 * sẵn sàng · đã chốt.
 *
 * - Chốt là mốc CÔNG BỐ (nói ngay ở đầu): không ghi file nào; tên người bấm ghi lên từng bài.
 * - Chưa chốt được: từng nhóm đang chặn (đúng tập `BLOCKS_FINALIZE`), mỗi nhóm một con số và một lối đi.
 * - Hộp xác nhận nói đúng HAI con số - bài theo điểm hệ thống tự quyết mà bạn chưa mở, và bài bạn đã xem - cộng lại
 *   bằng số bài của phiên (T-UI-16), kèm hậu quả.
 * - Xuất điểm chỉ mở SAU khi chốt: ghi ra ngoài một con số chưa công bố là sai thứ tự.
 */
export function FinalizePanel({
  sessionId,
  session,
  results,
  rulesHref,
}: {
  sessionId: string;
  session: { name: string; code: string };
  results: GradingResult[];
  rulesHref?: string;
}) {
  const finalize = useFinalizeGrades(sessionId);
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState<{ reviewedByHand: number; acceptedAsProposed: number; finalizedDirectly: number } | null>(null);

  const list = `/teacher/grading?sessionId=${sessionId}`;
  const claim = (
    <div className="flex items-start gap-3 rounded-xl border border-info/30 border-l-4 border-l-info bg-info-subtle p-4 text-small text-foreground shadow-sm">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-info-strong" aria-hidden="true" />
      <p>
        <strong>Chốt là mốc công bố</strong> - chốt không ghi file nào. Tên bạn được ghi lên từng bài đã chốt, kể cả bài
        hệ thống tự quyết mà không ai mở.
      </p>
    </div>
  );

  if (results.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        {claim}
        <div className="rounded-xl border border-border bg-surface p-5 text-small text-muted-foreground shadow-sm">
          Chưa chấm bài nào - chưa có gì để chốt.{' '}
          <Link href={list} className="font-semibold text-accent-strong underline underline-offset-2">
            Về danh sách bài
          </Link>
        </div>
      </div>
    );
  }

  const block = blockers(results);
  const counts = finalizeCounts(results);
  const allFinal = counts.alreadyFinal === results.length;

  const groups = [
    {
      key: 'needsYou',
      n: block.needsYou,
      label: `${block.needsYou} bài cần bạn xem`,
      hint: 'Độ chắc chắn dưới ngưỡng hoặc có cờ cần giảng viên xác nhận.',
      stripe: 'border-l-warning',
      state: 'needsYou',
    },
    {
      key: 'audit',
      n: block.audit,
      label: `${block.audit} bài kiểm mẫu chưa kiểm`,
      hint: 'Cần kiểm mù để đo độ khớp giữa hệ thống và giảng viên.',
      stripe: 'border-l-warning',
      state: 'audit',
    },
    {
      key: 'ungradable',
      n: block.ungradable,
      label: `${block.ungradable} bài không chấm được`,
      hint: 'Cần chấm tay hoặc chạy chấm lại nếu là lỗi hệ thống.',
      stripe: 'border-l-danger',
      state: 'ungradable',
    },
    {
      key: 'grading',
      n: block.grading,
      label: `${block.grading} bài đang chấm`,
      hint: 'Hệ thống vẫn đang xử lý — tự động mở khoá khi hoàn tất.',
      stripe: 'border-l-info',
      state: 'grading',
    },
  ].filter((g) => g.n > 0);

  return (
    <div className="flex flex-col gap-5">
      {claim}

      {/* Dải 4 thẻ KPI tổng quan mức sẵn sàng chốt điểm */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="flex flex-col gap-1 rounded-xl border border-border bg-surface p-4 shadow-sm">
          <span className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
            Tổng bài trong phiên
          </span>
          <span className="text-h2 font-bold tabular-nums text-foreground">{results.length}</span>
          <span className="text-caption text-muted-foreground">Đã thu &amp; có kết quả chấm</span>
        </div>
        <div className="flex flex-col gap-1 rounded-xl border border-border border-l-4 border-l-info bg-surface p-4 shadow-sm">
          <span className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
            Hệ thống tự quyết
          </span>
          <span className="text-h2 font-bold tabular-nums text-foreground">{counts.acceptedUnopened}</span>
          <span className="text-caption text-muted-foreground">Đạt ngưỡng, chưa mở trực tiếp</span>
        </div>
        <div className="flex flex-col gap-1 rounded-xl border border-border border-l-4 border-l-success bg-surface p-4 shadow-sm">
          <span className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
            Bạn đã xem
          </span>
          <span className="text-h2 font-bold tabular-nums text-foreground">{counts.reviewed}</span>
          <span className="text-caption text-muted-foreground">Đã duyệt hoặc chấm tay</span>
        </div>
        <div
          className={`flex flex-col gap-1 rounded-xl border border-border border-l-4 bg-surface p-4 shadow-sm ${
            allFinal ? 'border-l-success' : block.remaining > 0 ? 'border-l-warning' : 'border-l-success'
          }`}
        >
          <span className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
            {allFinal ? 'Đã chốt công bố' : 'Đang chặn việc chốt'}
          </span>
          <span className="text-h2 font-bold tabular-nums text-foreground">
            {allFinal ? `${counts.alreadyFinal}/${results.length}` : block.remaining}
          </span>
          <span className="text-caption text-muted-foreground">
            {allFinal
              ? 'Ghi nhật ký mọi sửa đổi'
              : block.remaining > 0
                ? 'Cần xử lý hết trước khi chốt'
                : 'Tất cả bài đã sẵn sàng'}
          </span>
        </div>
      </div>

      {done && (
        <Alert variant="success" role="status">
          <AlertDescription>
            Đã chốt: {done.acceptedAsProposed + done.finalizedDirectly} bài theo điểm hệ thống, {done.reviewedByHand} bài bạn đã
            xem.
          </AlertDescription>
        </Alert>
      )}

      {allFinal ? (
        <div className="flex flex-col gap-5">
          <div className="flex items-start gap-3 rounded-xl border border-success/30 border-l-4 border-l-success bg-success-subtle p-4 shadow-sm">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success-strong" aria-hidden="true" />
            <div className="flex flex-col gap-0.5">
              <p className="text-small font-semibold text-foreground">
                Điểm của phiên này đã chốt. Sửa điểm từ giờ sẽ được ghi vào nhật ký.
              </p>
              <p className="text-caption text-muted-foreground">
                Bạn có thể ghi điểm trực tiếp vào file sổ điểm Excel (.xlsx), xuất CSV, hoặc chủ động áp bảng giá lỗi mới bên dưới.
              </p>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <section
              aria-label="Ghi điểm vào sổ điểm"
              className="flex flex-col justify-between gap-4 rounded-xl border border-border border-t-2 border-t-accent bg-surface p-5 shadow-sm"
            >
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="h-4 w-4 text-accent-strong" aria-hidden="true" />
                  <h2 className="text-body font-semibold text-foreground">Ghi điểm vào sổ điểm</h2>
                </div>
                <p className="text-small text-muted-foreground">
                  Tải file sổ điểm của bạn (.xlsx), chọn cột, xem trước rồi ghi. Hệ thống chỉ điền các ô bạn chọn - mọi ô khác
                  giữ nguyên.
                </p>
              </div>
              <Button asChild size="sm" className="self-start">
                <Link href={`/teacher/grading/export?sessionId=${sessionId}`}>Tiến hành điền điểm</Link>
              </Button>
            </section>

            <section className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-surface p-5 shadow-sm">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <Badge variant="default">Xuất nhanh</Badge>
                  <h2 className="text-body font-semibold text-foreground">Xuất bảng điểm CSV</h2>
                </div>
                <p className="text-small text-muted-foreground">
                  Tải về file bảng điểm định dạng CSV cho toàn bộ {results.length} bài đã chốt của phiên {session.code || session.name}.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <ExportCsvButton sessionName={session.name} sessionCode={session.code} results={results} />
              </div>
            </section>
          </div>

          <ReapplyPricesPanel sessionId={sessionId} rulesHref={rulesHref} />
        </div>
      ) : block.remaining > 0 ? (
        <div className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <h2 className="text-body font-semibold text-foreground">Các nhóm bài đang chặn việc chốt</h2>
              <p className="text-caption text-muted-foreground">
                Xử lý hết từng nhóm bên dưới rồi quay lại đây để công bố điểm của phiên.
              </p>
            </div>
            <Badge variant="warning" className="tabular-nums">
              {block.remaining} bài đang chặn
            </Badge>
          </div>

          <ul aria-label="Đang chặn việc chốt" className="flex flex-col gap-2.5">
            {groups.map((g) => (
              <li
                key={g.key}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border border-l-4 bg-surface p-3.5 ${g.stripe}`}
              >
                <div className="flex flex-col gap-0.5">
                  <span className="text-small font-semibold text-foreground">{g.label}</span>
                  <span className="text-caption text-muted-foreground">{g.hint}</span>
                </div>
                <Button asChild variant="outline" size="sm">
                  <Link href={`${list}&state=${g.state}`}>
                    Xem {g.label}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </Button>
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <p className="flex items-center gap-1.5 text-caption text-muted-foreground">
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Còn {block.remaining} bài chưa xong - xử lý hết rồi mới chốt được.
            </p>
            <Button type="button" disabled title={`Còn ${block.remaining} bài chưa xong.`}>
              Chốt điểm phiên
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4 rounded-xl border border-border border-l-4 border-l-success bg-surface p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex flex-col gap-1.5">
              <Badge variant="success" className="w-fit">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Đủ điều kiện chốt
              </Badge>
              <h2 className="text-h3 text-foreground">Không còn bài nào chặn. Chốt để công bố điểm của cả phiên.</h2>
              <p className="text-small text-muted-foreground">
                Sau khi chốt, bảng giá lỗi hiện tại sẽ được ghim cho phiên này và bạn có thể xuất CSV hoặc ghi điểm vào sổ điểm (.xlsx).
              </p>
            </div>
            <Button type="button" className="shrink-0" onClick={() => setConfirming(true)}>
              Chốt điểm phiên
            </Button>
          </div>
        </div>
      )}

      <Dialog open={confirming} onOpenChange={(open) => !open && setConfirming(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Chốt điểm cả phiên?</DialogTitle>
            <DialogDescription>
              Bạn đang chốt <strong>{counts.acceptedUnopened} bài</strong> theo điểm hệ thống tự quyết mà bạn chưa mở, và{' '}
              <strong>{counts.reviewed} bài</strong> bạn đã xem.
              {counts.alreadyFinal > 0 && <> {counts.alreadyFinal} bài đã chốt từ trước.</>}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg border border-border bg-surface-2 p-3">
              <div className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
                Hệ thống tự quyết
              </div>
              <div className="mt-0.5 text-h3 font-bold tabular-nums text-foreground">
                {counts.acceptedUnopened} bài
              </div>
            </div>
            <div className="rounded-lg border border-border bg-surface-2 p-3">
              <div className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
                Bạn đã xem
              </div>
              <div className="mt-0.5 text-h3 font-bold tabular-nums text-foreground">
                {counts.reviewed} bài
              </div>
            </div>
          </div>
          <p className="text-small text-muted-foreground">
            Từ lúc chốt, mọi thay đổi điểm đều được ghi vào nhật ký - khi bạn sửa tay, và khi bạn chủ động áp giá mới cho
            phiên đã chốt. Đổi giá ở Bảng lỗi không tự đổi điểm phiên đã chốt.
          </p>
          {finalize.isError && (
            <Alert variant="destructive">
              <AlertDescription>{finalize.error.message}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirming(false)}>
              Huỷ
            </Button>
            <Button
              type="button"
              loading={finalize.isPending}
              onClick={() =>
                finalize.mutate(undefined, {
                  onSuccess: (data) => {
                    setDone(data);
                    setConfirming(false);
                  },
                })
              }
            >
              Chốt điểm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
