'use client';

import type { SessionOverviewItem } from '@/lib/api/submissions';
import {
  PHASE_LABELS,
  getAttentionReasons,
  getSessionPhase,
  type AttentionReason,
} from '@/lib/submission-attention';
import { EXAM_SESSION_STATUS_BADGE_CLASS } from '@/lib/exam-session-display';
import { cn } from '@/lib/utils';

type ReasonTone = AttentionReason['tone'];
const TONE_DOT: Record<ReasonTone, string> = {
  danger: 'bg-danger',
  warning: 'bg-warning',
  caution: 'bg-warning/60',
  neutral: 'bg-muted-foreground/50',
};
const TONE_TEXT: Record<ReasonTone, string> = {
  danger: 'text-danger-strong',
  warning: 'text-warning-strong',
  caution: 'text-warning-strong/80',
  neutral: 'text-muted-foreground',
};

export function formatShortDateTime(iso: string): string {
  return new Date(iso).toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Cột Tình trạng không bao giờ để trống: ô trống trông giống "chưa tính xong"
 * hơn là tin tốt. Phiên chưa kết thúc hiện tên pha thay vì kết luận - spec §4.2.
 */
export function SessionStatusCell({ item, now }: { item: SessionOverviewItem; now: number }) {
  if (item.attentionClosedAt !== null) {
    return <span className="text-caption text-muted-foreground">Đã khép</span>;
  }
  const phase = getSessionPhase(item, now);
  if (phase !== 'ended') {
    return (
      <span className={cn('inline-flex items-center text-muted-foreground', EXAM_SESSION_STATUS_BADGE_CLASS)}>
        {PHASE_LABELS[phase]}
      </span>
    );
  }
  const reasons = getAttentionReasons(item, now);
  if (reasons.length === 0) {
    return (
      <span className="inline-flex items-center gap-1.5 font-medium text-success-strong">
        <span className="h-2 w-2 shrink-0 rounded-full bg-success" aria-hidden="true" />
        ✓ Đủ
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      {reasons.map((reason, index) => (
        <span
          key={reason.kind}
          className={cn('inline-flex items-center gap-1.5 font-medium', TONE_TEXT[reason.tone])}
        >
          {index === 0 && (
            <span
              className={cn('h-2 w-2 shrink-0 rounded-full', TONE_DOT[reason.tone])}
              aria-hidden="true"
            />
          )}
          {reason.label}
        </span>
      ))}
    </span>
  );
}
