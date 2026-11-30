'use client';

import { Play } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * Mở tab playground ngay; trang đó tải zip bài nộp, extract workspace, rồi execute.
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
