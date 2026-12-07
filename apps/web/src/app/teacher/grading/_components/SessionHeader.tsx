import Link from 'next/link';
import { Button } from '@/components/ui/button';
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

/**
 * Đầu trang của một phiên (spec §3.3): *Đổi phiên* (ghost, cột trái) + tên phiên · lớp, phòng, số bài nộp · cụm
 * action phải *Thiết lập* · *Chốt điểm phiên* (trang riêng, mục 3.10) · *Chấm lại N bài lỗi hệ thống* (chỉ đếm bài lớp
 * system, có hộp xác nhận, §2.3). Không có nút *Xuất điểm* ở đây: ghi điểm ra ngoài chỉ mở sau khi chốt.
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
  /** Có địa chỉ thì hiện lối mở lại bước chuẩn bị (*Thiết lập*). Màn chuẩn bị sửa được và màn đang xem lại thì để null. */
  prepareReviewHref?: string | null;
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 flex-1 flex flex-col gap-1.5">
        <BackToListLink />
        <h1 className="text-h1 text-foreground">{session.name}</h1>
        <p className="text-small text-muted-foreground">
          {[session.className, session.roomName].filter(Boolean).join(' · ')}
        </p>
        <p className="text-small font-medium tabular-nums">{submittedLabel(session)}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        {prepareReviewHref && (
          <Button asChild variant="outline">
            <Link href={prepareReviewHref}>Thiết lập</Link>
          </Button>
        )}
        {resultCount > 0 ? (
          // Chỉ là CTA chính khi thật sự sẵn sàng chốt (remaining = 0 và chưa chốt hết).
          // Nhãn "còn N bài" nằm CẠNH nút (không xếp dưới) để không đẩy nút lệch so với Thiết lập / Chấm lại.
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant={remaining > 0 || allFinalized ? 'outline' : 'default'}>
              <Link href={`/teacher/grading/finalize?sessionId=${sessionId}`}>Chốt điểm phiên</Link>
            </Button>
            {remaining > 0 && (
              <span className="text-caption text-muted-foreground whitespace-nowrap">
                Còn {remaining} bài chưa xong
              </span>
            )}
          </div>
        ) : (
          <Button type="button" disabled title="Chưa chấm bài nào - chưa có gì để chốt.">
            Chốt điểm phiên
          </Button>
        )}
        {systemFailed + stuck > 0 && (
          <RegradeButton
            scope={{ kind: 'session', sessionId, reason: null, count: systemFailed, ...(stuck > 0 ? { stuck } : {}) }}
            label={regradeLabel(systemFailed, stuck)}
          />
        )}
      </div>
    </div>
  );
}
