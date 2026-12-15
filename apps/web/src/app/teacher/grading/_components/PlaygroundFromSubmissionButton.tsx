'use client';

import { Play } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * Mở tab mới. Tab đó giải nén bài, khởi động preview, rồi chuyển sang giao diện bài.
 * Container tự tắt khi hết hạn.
 */
export function PlaygroundFromSubmissionButton({
  resultId,
  sessionId,
}: {
  resultId: string;
  sessionId?: string;
}) {
  const onClick = () => {
    const qs = new URLSearchParams({ resultId, fromGrading: '1' });
    if (sessionId) qs.set('sessionId', sessionId);
    window.open(`/teacher/playground?${qs.toString()}`, '_blank');
  };

  return (
    <Button type="button" variant="outline" size="sm" onClick={onClick}>
      <Play className="h-4 w-4" aria-hidden="true" />
      Chạy thử
    </Button>
  );
}
