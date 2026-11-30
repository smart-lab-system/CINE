'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Copy, LifeBuoy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';

const SUPPORT_GUIDE_STEPS = [
  'Liên hệ trực tiếp Quản trị viên Khoa phụ trách hệ thống ExamCollect.',
  'Cung cấp họ tên và địa chỉ email công vụ để được đặt lại mật khẩu tạm thời.',
  'Sau khi đăng nhập lại, vào mục Tài khoản để đổi mật khẩu mới của riêng bạn.',
];

export function ForgotPasswordDialog() {
  const [copied, setCopied] = useState(false);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  async function copyGuidance() {
    if (!navigator.clipboard?.writeText) return;
    const text = 'Yêu cầu đặt lại mật khẩu tài khoản ExamCollect (Giảng viên / Quản trị viên).';
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (resetTimerRef.current !== null) {
        clearTimeout(resetTimerRef.current);
      }
      resetTimerRef.current = setTimeout(() => {
        setCopied(false);
        resetTimerRef.current = null;
      }, 2000);
    } catch {
      // Trình duyệt chặn clipboard trong bối cảnh không bảo mật: bỏ qua êm ái.
    }
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className="text-small font-semibold text-accent-strong transition-colors hover:text-accent-stronger hover:underline"
        >
          Quên mật khẩu?
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="mb-1 flex items-center gap-2.5">
            <span className="icon-chip h-9 w-9 bg-primary-subtle text-primary">
              <LifeBuoy className="h-4 w-4" aria-hidden="true" />
            </span>
            <DialogTitle>Hỗ trợ cấp lại mật khẩu</DialogTitle>
          </div>
          <DialogDescription>
            Vì lý do bảo mật đề thi và điểm số, tài khoản nội bộ được Quản trị viên Khoa cấp phát
            và đặt lại trực tiếp.
          </DialogDescription>
        </DialogHeader>

        <ol className="space-y-2.5 text-small text-foreground">
          {SUPPORT_GUIDE_STEPS.map((step, index) => (
            <li key={step} className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-2 font-mono text-caption font-semibold text-primary">
                {index + 1}
              </span>
              <span className="text-muted-foreground">{step}</span>
            </li>
          ))}
        </ol>

        <div className="mt-2 flex items-center justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={copyGuidance}>
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-success-strong" aria-hidden="true" />
                Đã sao chép mẫu yêu cầu
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Sao chép mẫu yêu cầu
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
