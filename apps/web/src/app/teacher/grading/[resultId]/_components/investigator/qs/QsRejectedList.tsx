'use client';

import { AlertTriangle } from 'lucide-react';
import type { QsRejectedItems } from './qs-rejected';

/**
 * Danh sách mục hệ thống bỏ qua khi chấm (cách giải và bước bị từ chối bằng chứng). Không có mục nào thì không hiện gì.
 * Bước có bản ghi bị loại cũng hiện ở bảng bước với nhãn "Không được tính" và lý do của nó. Danh sách này là chỗ DUY NHẤT
 * nói lý do một cách giải bị bỏ (cách thứ ba chỉ hiện ở khối cách giải như "chưa được kiểm tra", không lý do) và là chỗ
 * duy nhất thấy khoá lạ, khoá bước lạ và lần nêu thêm. Thu gọn mặc định nhưng dòng tóm tắt luôn thấy, nên cờ "Bằng chứng
 * không khớp lượt kiểm tra thật" có chỗ để đối chiếu.
 */
export function QsRejectedList({ items }: { items: QsRejectedItems }) {
  const total = items.approaches.length + items.steps.length;
  if (total === 0) return null;
  return (
    <details className="rounded-md border border-warning bg-warning-subtle p-3">
      <summary className="flex min-h-[32px] cursor-pointer items-center gap-2 text-small font-semibold text-warning-strong">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
        {`Hệ thống đã bỏ qua ${total} mục khi chấm bài này`}
      </summary>
      <div className="mt-2 flex flex-col gap-3 text-small">
        <p className="text-muted-foreground">
          Các lần nêu dưới đây không được dùng để tính điểm. Nếu bạn thấy bài nộp làm đúng phần nào trong đó, mở bài nộp để kiểm rồi chấm tay.
        </p>
        {items.approaches.length > 0 && (
          <div className="flex flex-col gap-1">
            <h3 className="section-label">Cách giải bị bỏ qua</h3>
            <ul className="flex flex-col gap-1">
              {items.approaches.map((a) => (
                <li key={JSON.stringify(['approach', a.key])} className="break-words">
                  Cách “{a.name}”: {a.cause}.
                </li>
              ))}
            </ul>
          </div>
        )}
        {items.steps.length > 0 && (
          <div className="flex flex-col gap-1">
            <h3 className="section-label">Bước bị bỏ qua</h3>
            <ul className="flex flex-col gap-1">
              {items.steps.map((s) => (
                <li key={JSON.stringify(['step', s.approachKey, s.stepKey])} className="break-words">
                  Bước “{s.label}” của cách “{s.approachName}”: {s.cause}. {s.effect}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </details>
  );
}
