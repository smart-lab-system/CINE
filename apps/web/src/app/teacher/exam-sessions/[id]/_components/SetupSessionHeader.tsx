'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Copy, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { getDisplaySessionStatus } from '@/lib/exam-session-display';

/**
 * Sao chép mã phiên. Trang hay mở qua LAN HTTP, khi đó `navigator.clipboard`
 * không có sẵn: báo lỗi có chữ, không ném ra ngoài.
 */
export async function copySessionCode(code: string): Promise<boolean> {
  if (!navigator.clipboard?.writeText) {
    toast.error('Trình duyệt không cho sao chép - hãy đọc mã trực tiếp.');
    return false;
  }
  try {
    await navigator.clipboard.writeText(code);
    toast.success(`Đã sao chép mã "${code}"`);
    return true;
  } catch {
    toast.error('Không sao chép được - hãy đọc mã trực tiếp.');
    return false;
  }
}

type Props = {
  name: string;
  code: string;
  status: string;
  startTime: string;
  endTime: string;
  canCancel: boolean;
  cancelPending: boolean;
  onConfirmCancel: () => void;
};

/**
 * Thẻ ngữ cảnh gọn của phiên: tên, trạng thái, mã. Huỷ phiên đi qua hộp thoại
 * xác nhận thay cho `window.confirm`.
 */
export function SetupSessionHeader({
  name,
  code,
  status,
  startTime,
  endTime,
  canCancel,
  cancelPending,
  onConfirmCancel,
}: Props) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const display = getDisplaySessionStatus(status, startTime, endTime);

  return (
    <section
      aria-label="Thông tin phiên thi"
      className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex min-w-0 flex-col gap-2">
        <h2 className="truncate text-h2 text-foreground" title={name}>
          {name}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={display.variant}>{display.label}</Badge>
          <span className="inline-flex items-center gap-1 rounded-md bg-surface-2 py-0.5 pl-2.5 pr-1 text-small text-muted-foreground">
            Mã phiên
            <span className="font-mono font-semibold tracking-wider text-foreground">{code}</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Sao chép mã phiên thi"
              className="h-8 w-8 px-0"
              onClick={() => void copySessionCode(code)}
            >
              <Copy className="h-4 w-4" aria-hidden="true" />
            </Button>
          </span>
        </div>
      </div>

      {canCancel ? (
        <Button
          type="button"
          variant="outline"
          className="self-start sm:self-center"
          disabled={cancelPending}
          onClick={() => setConfirmOpen(true)}
        >
          <XCircle className="h-4 w-4 text-danger-strong" aria-hidden="true" />
          Huỷ phiên
        </Button>
      ) : null}

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Huỷ phiên thi này?</DialogTitle>
            <DialogDescription>
              Phiên “{name}” sẽ chuyển sang trạng thái Đã huỷ.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirmOpen(false)}>
              Giữ phiên
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={cancelPending}
              onClick={() => {
                setConfirmOpen(false);
                onConfirmCancel();
              }}
            >
              Xác nhận huỷ
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
