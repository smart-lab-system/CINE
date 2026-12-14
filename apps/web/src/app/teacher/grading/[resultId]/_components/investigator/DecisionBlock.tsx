'use client';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useConfirmReviewGroup, useReviewGroups } from '@/hooks/useReviewGroups';
import { formatVnPoints } from '@/lib/format';
import type { ConfirmSkipReason } from '@/lib/api/review-groups';
import { percentOf } from './percent';

/** Trạng thái mà bài đã được giảng viên ghi nhận - không còn quyết định nào để đưa ra. */
const RECORDED = new Set(['teacher_reviewed', 'finalized', 'exported']);

const SKIP_TEXT: Record<ConfirmSkipReason, string> = {
  not_flagged: 'bài không còn cờ cần duyệt',
  has_manual: 'bài đã được chấm thủ công',
  ungradable: 'bài không chấm được',
  no_computation: 'bài chưa có lượt tính điểm',
  not_investigator: 'bài không thuộc luồng điều tra',
};

/**
 * Khối "Quyết định của bạn" (§5.8, mục 7), dính khi cuộn cột phải. "Chấp nhận" đi qua cùng endpoint xác nhận của
 * nhóm (§5.4) với đúng một bài; bài không nằm trong nhóm duyệt nhanh nào thì không có nút đó.
 *
 * Bài rubric theo câu hỏi (`qs`, spec B §5.9) không bao giờ thuộc nhóm lỗi nào: máy chủ coi nó là nhóm một bài của khoá
 * `qs:<resultId>`. Nút "Chấp nhận" của nó vì vậy không đợi và không hỏi danh sách nhóm; nó chỉ cần bài đang chờ duyệt
 * và có điểm.
 */
export function DecisionBlock({
  sessionId,
  resultId,
  status,
  currentScore,
  confidence,
  paused = false,
  qs = false,
  className = '',
  onOpenManualScore,
}: {
  sessionId: string;
  resultId: string;
  status: string;
  currentScore: number | null;
  confidence?: number | null;
  paused?: boolean;
  /** Bài chấm theo rubric theo câu hỏi (`ResultDetail.qs != null`). Vắng = rubric chung, hành vi cũ. */
  qs?: boolean;
  className?: string;
  onOpenManualScore: () => void;
}) {
  // `undefined` tắt query (useReviewGroups: `enabled: Boolean(id)`): bài QS không cần danh sách nhóm.
  const groups = useReviewGroups(qs ? undefined : sessionId);
  const confirm = useConfirmReviewGroup(sessionId);
  const group = qs ? undefined : groups.data?.find((g) => g.resultIds.includes(resultId));
  const confirmKey = qs ? (status === 'flagged_for_review' ? `qs:${resultId}` : null) : (group?.key ?? null);
  const recorded = RECORDED.has(status);
  const outcome = confirm.data;
  const skipped = outcome?.skipped[0]?.reason;

  return (
    <aside
      aria-label="Quyết định của bạn"
      className={`flex flex-col gap-3 rounded-xl border border-accent/50 bg-surface p-5 shadow-sm ${className}`.trim()}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="section-label text-accent-strong">Quyết định của bạn</h2>
        {confidence !== undefined && (
          <span className="rounded-full bg-surface-2 px-2 py-0.5 text-caption text-muted-foreground">
            Mức chắc chắn:{' '}
            <span className="font-semibold text-foreground tabular-nums">
              {paused || confidence === null || !Number.isFinite(confidence) ? 'Chưa đo được' : percentOf(confidence)}
            </span>
          </span>
        )}
      </div>

      {recorded && (
        <p className="rounded-lg border border-success/30 bg-success-subtle px-3 py-2 text-small font-medium text-success-strong">
          Bạn đã ghi nhận bài này.
        </p>
      )}

      {!recorded && currentScore !== null && confirmKey !== null && (
        <Button
          className="w-full"
          disabled={confirm.isPending}
          onClick={() => confirm.mutate({ key: confirmKey, resultIds: [resultId] })}
        >
          Chấp nhận điểm {formatVnPoints(currentScore)}
        </Button>
      )}

      {!qs && !recorded && !group && groups.isSuccess && (
        <p className="text-caption text-muted-foreground">
          Bài này không nằm trong nhóm duyệt nhanh nào. Muốn đổi điểm thì chấm thủ công.
        </p>
      )}

      <Button className="w-full" variant="outline" onClick={onOpenManualScore}>
        Chấm thủ công…
      </Button>

      {confirm.isError && (
        <Alert variant="destructive">
          <AlertDescription>{confirm.error.message}</AlertDescription>
        </Alert>
      )}
      {outcome && outcome.confirmed > 0 && <p className="text-caption font-medium text-success-strong">Đã ghi nhận bài này.</p>}
      {outcome && outcome.confirmed === 0 && skipped && (
        <p className="text-caption text-warning-strong">Chưa ghi nhận: {SKIP_TEXT[skipped]}.</p>
      )}
    </aside>
  );
}
