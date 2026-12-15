import Link from 'next/link';
import { FlaskConical } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { RegradeButton } from './RegradeButton';
import type { SessionOverviewItem } from '@/lib/api/submissions';
import { BackToListLink } from './BackToListLink';

/**
 * "32/40 bài nộp" - bài đã thu trên số sinh viên dự kiến. Chưa biết danh sách lớp thì KHÔNG bịa mẫu số.
 */
export function submittedLabel(session: SessionOverviewItem): string {
  const submitted = session.fullySubmittedCount + session.partialCount;
  return session.rosterKnown && session.expectedCount > 0
    ? `${submitted}/${session.expectedCount} bài nộp`
    : `${submitted} bài nộp`;
}

/** Nhãn nút chấm lại duy nhất: bài lỗi hệ thống, bài bị kẹt, hoặc cả hai. */
function regradeLabel(systemFailed: number, stuck: number): string {
  if (stuck === 0) return `Chấm lại ${systemFailed} bài lỗi hệ thống`;
  if (systemFailed === 0) return `Chấm lại ${stuck} bài bị kẹt`;
  return `Chấm lại ${systemFailed + stuck} bài lỗi hoặc bị kẹt`;
}

export type SessionHeaderPhase = 'list' | 'running' | 'prepare';

/**
 * Đầu trang của một phiên (spec §3.3): tên phiên + *Đổi phiên* · lớp, phòng, số bài nộp · *Chốt điểm phiên* (trang
 * riêng, mục 3.10) · *Chấm lại N bài lỗi hệ thống* (chỉ đếm bài lớp system, có hộp xác nhận, §2.3). Không có nút *Xuất điểm* ở
 * đây: ghi điểm ra ngoài chỉ mở sau khi chốt.
 */
export function SessionHeader({
  session,
  sessionId,
  resultCount,
  systemFailed,
  remaining = 0,
  allFinalized = false,
  stuck = 0,
  prepareReviewHref = null,
  phase = 'list',
  evidenceAnomalyCount = 0,
}: {
  session: SessionOverviewItem;
  sessionId: string;
  resultCount: number;
  /** Số bài "không chấm được" do lỗi hệ thống (lớp `system`) - đúng số bài mà nút chấm lại sẽ xử lý. */
  systemFailed: number;
  /** Số bài còn chặn việc chốt (đang chấm, chờ duyệt, chưa xử lý). 0 = chốt được. */
  remaining?: number;
  /** Mọi bài trong phiên đã chốt hết: hạ nút Chốt điểm phiên thành nút phụ (outline). */
  allFinalized?: boolean;
  /** Số bài còn "đang chấm" nhưng không tiến trình nào xử lý: chấm lại chung một nút với bài lỗi hệ thống. */
  stuck?: number;
  /** Có địa chỉ thì hiện lối xem lại bước chuẩn bị. Màn chuẩn bị sửa được và màn đang xem lại thì để null. */
  prepareReviewHref?: string | null;
  /** Trạng thái màn hiện tại: chỉ hiện nút của đúng trạng thái đó. */
  phase?: SessionHeaderPhase;
  /** Số ca kiểm thử bất thường trong phiên để hiển thị nhãn cảnh báo trên nút Kiểm tra kiểm thử. */
  evidenceAnomalyCount?: number;
}) {
  const showFinalize = phase === 'list' && resultCount > 0;

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5 shadow-sm sm:flex-row sm:items-start sm:justify-between">
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
          <BackToListLink />
          {session.className && (
            <span className="rounded-full border border-border bg-surface-2 px-2.5 py-0.5 font-medium text-foreground">
              {[session.className, session.roomName].filter(Boolean).join(' · ')}
            </span>
          )}
          {!session.className && session.roomName && (
            <span className="rounded-full border border-border bg-surface-2 px-2.5 py-0.5 font-medium text-foreground">
              {session.roomName}
            </span>
          )}
        </div>
        <h1 className="text-h1 text-foreground">{session.name}</h1>
        <p className="text-small font-medium tabular-nums text-muted-foreground">{submittedLabel(session)}</p>
      </div>

      {/* items-start để toàn bộ nút luôn thẳng hàng mép trên (không bị lệch khi có dòng phụ dưới nút Chốt điểm phiên). */}
      <div className="flex flex-wrap items-start gap-2">
        {phase !== 'prepare' && resultCount > 0 && (
          <Link
            href={`/teacher/grading/evidence?sessionId=${sessionId}`}
            className={buttonVariants({ variant: 'outline' })}
          >
            <FlaskConical className="h-4 w-4" aria-hidden="true" />
            <span>Kiểm tra kiểm thử</span>
            {evidenceAnomalyCount > 0 && (
              <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-900">
                {evidenceAnomalyCount}
              </span>
            )}
          </Link>
        )}
        {phase !== 'prepare' && prepareReviewHref && (
          <Button asChild variant="outline">
            <Link href={prepareReviewHref}>Xem bước chuẩn bị</Link>
          </Button>
        )}
        {systemFailed + stuck > 0 && (
          <RegradeButton
            scope={{ kind: 'session', sessionId, reason: null, count: systemFailed, ...(stuck > 0 ? { stuck } : {}) }}
            label={regradeLabel(systemFailed, stuck)}
          />
        )}
        {showFinalize && (
          // Chỉ là CTA chính khi thật sự sẵn sàng chốt (remaining = 0 và chưa chốt hết).
          <div className="flex flex-col items-end gap-1">
            <Button asChild variant={remaining > 0 || allFinalized ? 'outline' : 'default'}>
              <Link href={`/teacher/grading/finalize?sessionId=${sessionId}`}>Chốt điểm phiên</Link>
            </Button>
            {remaining > 0 && (
              <span className="text-caption tabular-nums text-muted-foreground">Còn {remaining} bài chưa xong</span>
            )}
          </div>
        )}
        {phase === 'prepare' && systemFailed + stuck === 0 && (
          <span className="inline-flex h-9 items-center rounded-lg border border-border bg-surface-2 px-3 text-caption font-medium text-muted-foreground">
            Chưa bắt đầu chấm
          </span>
        )}
      </div>
    </div>
  );
}
