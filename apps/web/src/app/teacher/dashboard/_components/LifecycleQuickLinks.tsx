'use client';

import Link from 'next/link';
import {
  ArrowUpRight,
  CalendarClock,
  ClipboardCheck,
  Inbox,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';

interface LifecycleStep {
  step: string;
  title: string;
  description: string;
  href: string;
  icon: LucideIcon;
  chipClass: string;
}

const LIFECYCLE_STEPS: LifecycleStep[] = [
  {
    step: 'B1',
    title: 'Soạn đề & Ngân hàng đề',
    description: 'Soạn đề mới với trợ lý AI hoặc tái sử dụng đề thi từ ngân hàng đề.',
    href: '/teacher/exam-authoring',
    icon: Sparkles,
    chipClass: 'bg-primary-subtle text-primary',
  },
  {
    step: 'B2',
    title: 'Quản lý kỳ thi',
    description: 'Tạo phiên thi, gắn Rubric và theo dõi phòng máy trực tiếp.',
    href: '/teacher/exam-sessions',
    icon: CalendarClock,
    chipClass: 'bg-info-subtle text-info-strong',
  },
  {
    step: 'B3',
    title: 'Quản lý bài thu',
    description: 'Kiểm tra tiến độ nộp bài, xử lý bài thiếu và lỗi file nén.',
    href: '/teacher/submissions',
    icon: Inbox,
    chipClass: 'bg-warning-subtle text-warning-strong',
  },
  {
    step: 'B4',
    title: 'Chấm điểm AI',
    description: 'Rà soát nhận xét của AI theo tiêu chí Rubric và chốt điểm.',
    href: '/teacher/grading',
    icon: ClipboardCheck,
    chipClass: 'bg-success-subtle text-success-strong',
  },
];

export function LifecycleQuickLinks() {
  return (
    <section aria-labelledby="lifecycle-quick-links-heading" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id="lifecycle-quick-links-heading" className="section-label">
          Quy trình tổ chức thi (4 bước)
        </h2>
        <Link
          href="/teacher/exam-bank"
          className="text-caption font-medium text-accent-strong hover:underline"
        >
          Mở Ngân hàng đề
        </Link>
      </div>

      <ul className="grid gap-3 sm:grid-cols-2">
        {LIFECYCLE_STEPS.map(({ step, title, description, href, icon: Icon, chipClass }) => (
          <li key={step}>
            <Link
              href={href}
              className="card-elevated group flex h-full items-start gap-3 p-4 hover:border-primary/35 focus-visible:outline-none"
            >
              <span className={`icon-chip h-10 w-10 ${chipClass}`}>
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>

              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-small font-semibold text-foreground group-hover:text-primary">
                    <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-caption text-muted-foreground">
                      {step}
                    </span>
                    <span className="truncate">{title}</span>
                  </span>
                  <ArrowUpRight
                    className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary motion-reduce:transition-none"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-caption text-muted-foreground">{description}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
