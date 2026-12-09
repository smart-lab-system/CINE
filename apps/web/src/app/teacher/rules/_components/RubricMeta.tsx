'use client';

import { Pencil } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { RubricOverview } from '@/lib/api/rubric-errors';
import { formatVnPoints } from '@/lib/format';
const SHOWN = 3;

/** Dòng thông tin dưới ô chọn rubric: điểm tổng, số tiêu chí, nơi dùng, và lối sửa. */
export function RubricMeta({ overview, onEdit }: { overview: RubricOverview; onEdit: () => void }) {
  const shown = overview.sessions.slice(0, SHOWN);
  const more = overview.sessions.length - shown.length;
  const criterionCount = overview.criteria.length;

  return (
    <div className="mt-3.5 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 rounded-lg border border-border bg-surface/60 px-3.5 py-2.5 text-small text-muted-foreground">
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <Badge>Theo tiêu chí</Badge>
        <span>
          <b className="text-foreground">{formatVnPoints(overview.totalPoints)}</b> điểm · {criterionCount} tiêu chí
        </span>
      </span>
      <span className="flex flex-wrap items-center gap-x-1.5">
        Dùng ở:
        {shown.length === 0 && <span>chưa gắn phiên thi nào</span>}
        {shown.map((s, i) => (
          <span key={s.id} className="inline-flex items-center gap-1.5">
            {i > 0 && <span aria-hidden="true">·</span>}
            {s.name}
            {s.state === 'grading' && <Badge variant="primary">đang chấm</Badge>}
            {s.state === 'finalized' && <Badge>đã chốt</Badge>}
          </span>
        ))}
        {more > 0 && <span>và {more} phiên khác</span>}
      </span>
      <Button type="button" variant="ghost" size="sm" className="ml-auto text-primary hover:text-primary" onClick={onEdit}>
        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
        Sửa tiêu chí & điểm tối đa
      </Button>
    </div>
  );
}
