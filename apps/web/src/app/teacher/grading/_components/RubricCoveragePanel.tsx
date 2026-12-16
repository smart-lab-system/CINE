import { Badge } from '@/components/ui/badge';
import type { RubricCoverageEntry } from '@/lib/api/test-bundle';

/**
 * Độ phủ rubric của một gói test: mỗi nhóm test mà một luật máy trong rubric của câu kiểm, gói có bao nhiêu ca ở nhóm đó.
 *
 * Nhóm 0 ca nghĩa là luật của nhóm KHÔNG đo được: hệ thống chấm nhóm vắng là "chưa đo" - không trừ điểm, không gắn cờ - nên
 * giảng viên không có dấu hiệu nào khác để biết luật đó đang bị bỏ qua. Vì vậy nói bằng chữ, không chỉ bằng màu.
 *
 * Không vẽ gì khi `coverage` vắng (máy chủ cũ) hoặc rỗng (rubric không có luật máy nào).
 */
export function RubricCoveragePanel({ coverage }: { coverage: RubricCoverageEntry[] | undefined }) {
  if (!coverage || coverage.length === 0) return null;

  return (
    <section aria-label="Độ phủ rubric" className="flex flex-col gap-2 rounded-lg border border-border p-3">
      <p className="text-small font-medium">Độ phủ rubric</p>
      <p className="text-caption text-muted-foreground">
        Mỗi nhóm dưới đây là một nhóm test mà luật trong rubric kiểm. Nhóm không có ca thì luật của nó không đo được.
      </p>
      <ul className="flex flex-col gap-2">
        {coverage.map((entry) => (
          <li key={entry.group} className="flex flex-col gap-1 border-t border-border pt-2 first:border-t-0 first:pt-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="break-all font-mono text-small">{entry.group}</span>
              {entry.caseCount === 0 ? <Badge variant="warning">Chưa đo</Badge> : <Badge>{entry.caseCount} ca</Badge>}
            </div>
            <p className="break-words text-caption text-muted-foreground">Luật: {entry.ruleKeys.join(', ')}</p>
            {entry.caseCount === 0 && (
              <p className="text-caption">Chưa có ca nào ở nhóm này - luật chưa đo được cho tới khi gói có ca ở nhóm này.</p>
            )}
            {entry.pendingCount > 0 && (
              <p className="text-caption font-medium text-warning-strong">
                {entry.pendingCount} ca chờ xác nhận ở nhóm này - hai đáp án cho output khác nhau, chưa dùng để chấm.
              </p>
            )}
            {entry.caseCount > 0 && entry.agreedCount === 0 && entry.notCheckedCount > 0 && (
              <p className="text-caption text-muted-foreground">Chưa đối chiếu ca nào ở nhóm này.</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
