'use client';

import { Circle, CircleCheckBig } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { SetupChecklistResult } from './SetupChecklist';
import type { SetupInfoDraft, SetupStepId } from './setup-draft';
import { infoDraftToLocalRange } from './setup-info-schedule';

export type ReadinessKey = 'schedule' | 'folder' | 'roster' | 'materials' | 'rubric';

export type ReadinessItem = {
  key: ReadinessKey;
  label: string;
  /** Bước sẽ mở khi bấm mục này. */
  step: SetupStepId;
  ok: boolean;
  /**
   * Dữ liệu nguồn chưa nạp xong (null), nên chưa biết mục đạt hay không.
   * Khi đó `ok` là false nhưng không được hiện "Chưa đạt" hay kết luận sẵn sàng.
   */
  unknown: boolean;
};

export type ReadinessInput = {
  info: SetupInfoDraft;
  deliverableCount: number;
  studentCount: number | null;
  materialCount: number | null;
  hasRubric: boolean;
  /** Mốc thời gian để kiểm "chưa qua". Mặc định là bây giờ. */
  now?: number;
};

/**
 * Năm mục sẵn sàng hiển thị ở cột phải. Dùng cùng dữ liệu với
 * `evaluateSetupChecklist` (SetupChecklist.tsx): mục lịch và thư mục là điều kiện
 * chặn mở phiên; các mục còn lại chỉ là cảnh báo. Cổng mở phiên vẫn là `canOpen`.
 */
export function buildReadinessItems(input: ReadinessInput): ReadinessItem[] {
  const now = input.now ?? Date.now();
  const range = infoDraftToLocalRange(input.info);
  const start = range ? Date.parse(range.startLocal) : Number.NaN;
  const end = range ? Date.parse(range.endLocal) : Number.NaN;
  const scheduleOk = Number.isFinite(start) && Number.isFinite(end) && end > start && end > now;

  // null = nguồn chưa nạp (lớp, đề phát). Không suy ra "0 sinh viên" từ null.
  const rosterUnknown = input.studentCount === null;
  const materialsUnknown = input.materialCount === null;

  return [
    {
      key: 'schedule',
      label: 'Lịch thi hợp lệ và chưa qua',
      step: 'info',
      ok: scheduleOk,
      unknown: false,
    },
    {
      key: 'folder',
      label: 'Đã khai thư mục bài thi',
      step: 'folder',
      ok: input.deliverableCount >= 1,
      unknown: false,
    },
    {
      key: 'roster',
      label: 'Lớp đã có sinh viên',
      step: 'roster',
      ok: !rosterUnknown && (input.studentCount ?? 0) > 0,
      unknown: rosterUnknown,
    },
    {
      key: 'materials',
      label: 'Đã có đề phát cho sinh viên',
      step: 'exam',
      ok: !materialsUnknown && (input.materialCount ?? 0) > 0,
      unknown: materialsUnknown,
    },
    {
      key: 'rubric',
      label: 'Đã gắn rubric',
      step: 'exam',
      ok: input.hasRubric,
      unknown: false,
    },
  ];
}

type Props = {
  /** null khi phiên không còn sửa được: rail chỉ ghi chú, không liệt kê mục. */
  items: readonly ReadinessItem[] | null;
  checklist: SetupChecklistResult | null;
  onJump: (step: SetupStepId) => void;
};

/**
 * Cột phải của trang thiết lập: tiến độ đạt/tổng và từng mục. Bấm một mục để
 * nhảy tới bước tương ứng (đi qua `requestLeave`, nên bản nháp chưa lưu vẫn được hỏi).
 * Trạng thái không chỉ dựa vào màu: có chữ "Đạt" / "Chưa đạt".
 */
export function SetupReadinessRail({ items, checklist, onJump }: Props) {
  if (!items || !checklist) {
    return (
      <aside aria-label="Sẵn sàng mở phiên" className="lg:sticky lg:top-24 lg:self-start">
        <Card>
          <CardContent className="text-small text-muted-foreground">
            Phiên này không còn sửa thiết lập nên không cần kiểm tra sẵn sàng.
          </CardContent>
        </Card>
      </aside>
    );
  }

  const total = items.length;
  const done = items.filter((item) => item.ok).length;
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;

  return (
    <aside
      aria-label="Sẵn sàng mở phiên"
      className="flex flex-col gap-4 lg:sticky lg:top-24 lg:self-start"
    >
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-h3">Sẵn sàng mở phiên</CardTitle>
            <span className="shrink-0 tabular-nums text-caption font-semibold text-muted-foreground">
              {`${done}/${total} đạt`}
            </span>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div
            role="progressbar"
            aria-label="Tiến độ sẵn sàng mở phiên"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={done}
            aria-valuetext={`${done} trên ${total} mục đạt`}
            className="h-2 w-full overflow-hidden rounded-full bg-surface-2"
          >
            <div
              className="h-full rounded-full bg-accent-strong transition-[width] duration-300 motion-reduce:transition-none"
              style={{ width: `${percent}%` }}
            />
          </div>

          <ul className="flex flex-col gap-1">
            {items.map((item) => (
              <li key={item.key}>
                <button
                  type="button"
                  onClick={() => onJump(item.step)}
                  className="flex min-h-10 w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-small transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
                >
                  {item.ok ? (
                    <CircleCheckBig className="h-4 w-4 shrink-0 text-success-strong" aria-hidden="true" />
                  ) : (
                    <Circle className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  )}
                  <span className={item.ok ? 'min-w-0 flex-1 text-foreground' : 'min-w-0 flex-1 font-medium text-foreground'}>
                    {item.label}
                  </span>
                  <span className="shrink-0 text-caption text-muted-foreground">
                    {item.unknown ? 'Chưa xác định' : item.ok ? 'Đạt' : 'Chưa đạt'}
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {checklist.blockReason ? (
            // Không lặp lại nguyên văn lý do: lý do đầy đủ đã hiện ở đúng bước.
            <Alert variant="destructive">
              <AlertDescription>Chưa đủ điều kiện mở phiên. Bấm mục chưa đạt để sửa.</AlertDescription>
            </Alert>
          ) : items.some((item) => item.unknown) ? (
            // Checklist coi null là "không cảnh báo", nên không được kết luận "đủ điều kiện" khi còn thiếu dữ liệu.
            <Alert variant="info">
              <AlertDescription>Đang chờ dữ liệu lớp và đề phát để kết luận sẵn sàng.</AlertDescription>
            </Alert>
          ) : checklist.warnings.length > 0 ? (
            <Alert variant="warning">
              <AlertDescription>
                <ul className="list-disc space-y-1 pl-4">
                  {checklist.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : (
            <Alert variant="success">
              <AlertDescription>Đủ điều kiện mở phiên.</AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>
    </aside>
  );
}
