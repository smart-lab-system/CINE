'use client';

import { ClipboardCheck, FileCheck2, History, ShieldCheck } from 'lucide-react';

/**
 * Cột phải của màn hình đăng nhập trên Desktop (`lg` trở lên):
 * thể hiện bản sắc thương hiệu ExamCollect (Deep Indigo -> Teal) và giá trị
 * cốt lõi của hệ thống thu bài + chấm điểm có minh chứng.
 *
 * Ẩn hoàn toàn dưới `lg` để màn hình di động (`390px`) tập trung trọn vẹn
 * vào form đăng nhập.
 */
export function LoginShowcasePanel() {
  return (
    <section
      aria-label="Giới thiệu hệ thống ExamCollect"
      className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-primary via-primary-strong to-accent-strong p-8 text-primary-foreground lg:col-span-6 lg:flex xl:col-span-7 xl:p-12"
    >
      <div
        aria-hidden="true"
        className="grid-rule pointer-events-none absolute inset-0 opacity-20"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-accent/25 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -left-24 h-80 w-80 rounded-full bg-primary-foreground/10 blur-3xl"
      />

      {/* Top brand bar */}
      <div className="relative z-10 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="icon-chip h-10 w-10 bg-primary-foreground/15 text-primary-foreground ring-1 ring-primary-foreground/25 backdrop-blur-sm">
            <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <div className="text-h3 font-bold tracking-tight text-primary-foreground">ExamCollect</div>
            <div className="text-caption text-primary-foreground/75">Thu bài &amp; Chấm điểm thông minh</div>
          </div>
        </div>

        <span className="inline-flex items-center gap-2 rounded-full bg-primary-foreground/10 px-3 py-1 text-caption font-semibold text-primary-foreground ring-1 ring-primary-foreground/20 backdrop-blur-sm">
          <span className="h-2 w-2 rounded-full bg-accent" aria-hidden="true" />
          Cổng nội bộ Khoa
        </span>
      </div>

      {/* Center value proposition & live system preview card */}
      <div className="relative z-10 my-10 space-y-6">
        <div className="max-w-lg space-y-3">
          <h2 className="text-display font-bold leading-tight tracking-tight text-primary-foreground">
            Thu bài phòng máy tức thì. Chấm điểm AI có minh chứng.
          </h2>
          <p className="text-body leading-relaxed text-primary-foreground/80">
            Một không gian làm việc thống nhất cho Giảng viên và Quản trị viên — từ tổ chức phiên
            thi, giám sát nộp bài theo thời gian thực đến duyệt điểm theo Rubric và xuất sổ điểm
            chuẩn.
          </p>
        </div>

        <div
          aria-hidden="true"
          className="max-w-lg rounded-2xl border border-primary-foreground/15 bg-primary-foreground/10 p-5 shadow-lg backdrop-blur-md"
        >
          <div className="flex items-center justify-between border-b border-primary-foreground/15 pb-3">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-success" />
              <span className="font-mono text-caption font-semibold tracking-wide text-primary-foreground">
                PHIÊN THI TRỰC TIẾP
              </span>
            </div>
            <span className="rounded-full bg-primary-foreground/15 px-2.5 py-0.5 text-caption font-semibold text-primary-foreground">
              Theo dõi theo thời gian thực
            </span>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-3">
            <div className="rounded-xl bg-primary-foreground/10 p-3 ring-1 ring-primary-foreground/10">
              <div className="text-caption text-primary-foreground/75">Thu bài tự động</div>
              <div className="mt-1 font-mono text-h2 font-bold text-primary-foreground">1 chạm</div>
            </div>
            <div className="rounded-xl bg-primary-foreground/10 p-3 ring-1 ring-primary-foreground/10">
              <div className="text-caption text-primary-foreground/75">Minh chứng chấm</div>
              <div className="mt-1 font-mono text-h2 font-bold text-primary-foreground">Rõ ràng</div>
            </div>
            <div className="rounded-xl bg-primary-foreground/10 p-3 ring-1 ring-primary-foreground/10">
              <div className="text-caption text-primary-foreground/75">Xuất sổ điểm</div>
              <div className="mt-1 font-mono text-h2 font-bold text-primary-foreground">Chuẩn mẫu</div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom 3 trust pillars */}
      <div className="relative z-10 grid grid-cols-3 gap-4 border-t border-primary-foreground/15 pt-5">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-small font-semibold text-primary-foreground">
            <ShieldCheck className="h-4 w-4 shrink-0 text-primary-foreground/90" aria-hidden="true" />
            Phân quyền chuẩn
          </div>
          <p className="text-caption text-primary-foreground/75">
            Tự động đưa Giảng viên và Quản trị viên vào đúng không gian làm việc.
          </p>
        </div>
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-small font-semibold text-primary-foreground">
            <FileCheck2 className="h-4 w-4 shrink-0 text-primary-foreground/90" aria-hidden="true" />
            Kiểm soát file nộp
          </div>
          <p className="text-caption text-primary-foreground/75">
            Cảnh báo mất bài, sai định dạng ngay tại phòng máy.
          </p>
        </div>
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-small font-semibold text-primary-foreground">
            <History className="h-4 w-4 shrink-0 text-primary-foreground/90" aria-hidden="true" />
            Nhật ký minh bạch
          </div>
          <p className="text-caption text-primary-foreground/75">
            Mọi điều chỉnh điểm sau công bố đều được lưu vết đầy đủ.
          </p>
        </div>
      </div>
    </section>
  );
}
