'use client';

import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  BookOpen,
  Bot,
  Building2,
  CalendarRange,
  Cpu,
  Layers,
  Monitor,
  Puzzle,
  RefreshCw,
  School,
  ScrollText,
  UserPlus,
  UserRound,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAccounts } from '@/hooks/useAccounts';
import { ADMIN_AI_QUERY_KEY, useAdminAiOverview } from '@/hooks/useAdminAiAgents';
import { useCourseSections } from '@/hooks/useAdminCourseSections';
import { useAuditLog } from '@/hooks/useAuditLog';
import { useCurrentAccount } from '@/hooks/useCurrentAccount';
import { useComputers, useRooms } from '@/hooks/useMasterData';
import { actionLabel, targetLabel } from '@/lib/audit-labels';

interface QuickLink {
  href: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  highlight?: boolean;
}

const ACADEMIC_LINKS: QuickLink[] = [
  { href: '/admin/accounts', label: 'Giảng viên & Tài khoản', hint: 'Cấp mới, khoá và phân quyền', icon: Users },
  { href: '/admin/master-data/students', label: 'Sinh viên', hint: 'Quản lý danh mục hồ sơ sinh viên', icon: UserRound },
  { href: '/admin/course-sections', label: 'Lớp học phần', hint: 'Phân công giảng viên và danh sách lớp', icon: Layers },
  { href: '/admin/master-data/courses', label: 'Môn học', hint: 'Danh mục học phần, đề thi và rubric', icon: BookOpen },
  { href: '/admin/master-data/academic', label: 'Năm học & Học kỳ', hint: 'Thiết lập khung thời gian đào tạo', icon: CalendarRange },
  { href: '/admin/master-data/nominal-classes', label: 'Lớp danh nghĩa', hint: 'Quản lý lớp niên chế theo khoá', icon: School },
];

const SYSTEM_LINKS: QuickLink[] = [
  {
    href: '/admin/ai-agents',
    label: 'AI Agent & Chi tiêu Audit',
    hint: 'Chọn model LLM, ngân sách và nhật ký token',
    icon: Bot,
    highlight: true,
  },
  { href: '/admin/master-data/rooms', label: 'Phòng & Máy tính', hint: 'Quản lý phòng lab và máy trạm thi', icon: Building2 },
  { href: '/admin/ide-utilities', label: 'Tiện ích IDE', hint: 'Duyệt danh mục và xử lý vi phạm', icon: Puzzle },
  { href: '/admin/audit-log', label: 'Nhật ký thao tác', hint: 'Truy vết thay đổi quyền, luật và điểm', icon: ScrollText },
];

export default function AdminDashboardPage() {
  const queryClient = useQueryClient();
  const account = useCurrentAccount();

  const accounts = useAccounts({ page: 1, pageSize: 1 });
  const sections = useCourseSections({ page: 1, pageSize: 1 });
  const unassignedSections = useCourseSections({ page: 1, pageSize: 1, unassigned: true });
  const rooms = useRooms({ page: 1, pageSize: 1 });
  const computers = useComputers({ page: 1, pageSize: 1 });
  const recentAudit = useAuditLog({});
  const aiOverview = useAdminAiOverview('30d');

  const auditItems = (recentAudit.data?.pages.flatMap((p) => p.items) ?? []).slice(0, 5);
  const aiSummary = aiOverview.data?.summary;
  const aiAgents = aiOverview.data?.agents ?? [];
  const activeAgentsCount = aiAgents.filter((a) => a.enabled).length;
  const aiPct =
    aiSummary && aiSummary.periodCapUsd > 0
      ? Math.min(100, Number(((aiSummary.totalSpendUsd / aiSummary.periodCapUsd) * 100).toFixed(1)))
      : 0;
  const unassignedCount = unassignedSections.data?.total ?? 0;

  function handleRefresh() {
    void queryClient.invalidateQueries({ queryKey: ['accounts'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'course-sections'] });
    void queryClient.invalidateQueries({ queryKey: ['md-rooms'] });
    void queryClient.invalidateQueries({ queryKey: ['md-computers'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-log'] });
    void queryClient.invalidateQueries({ queryKey: ADMIN_AI_QUERY_KEY });
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="primary">Quản trị hệ thống</Badge>
            <span className="text-caption text-muted-foreground">CINE Control Center</span>
          </div>
          <h1 className="text-h1 text-foreground">
            {account?.name ? `Xin chào, ${account.name}` : 'Trang chủ quản trị'}
          </h1>
          <p className="text-body text-muted-foreground">
            Tổng quan tài khoản, tổ chức học vụ, hạ tầng phòng máy và giám sát AI Agent.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={handleRefresh}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Làm mới
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/admin/ai-agents">
              <Bot className="h-4 w-4" aria-hidden="true" />
              Trung tâm AI Agent
            </Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/admin/accounts">
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              Quản lý tài khoản
            </Link>
          </Button>
        </div>
      </header>

      {/* 4-Card KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex flex-col gap-1 rounded-xl border border-border border-l-4 border-l-primary bg-surface p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
              Tổng số tài khoản
            </span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-primary-subtle text-primary">
              <Users className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <span className="mt-1 text-h2 font-bold tabular-nums text-foreground">
            {accounts.isLoading ? '…' : accounts.isError ? '-' : (accounts.data?.total ?? '-')}
          </span>
          <span className="text-caption text-muted-foreground">Gồm quản trị viên và giảng viên</span>
        </div>

        <div className="flex flex-col gap-1 rounded-xl border border-border border-l-4 border-l-info bg-surface p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
              Lớp học phần
            </span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-info-subtle text-info-strong">
              <Layers className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <span className="mt-1 text-h2 font-bold tabular-nums text-foreground">
            {sections.isLoading ? '…' : sections.isError ? '-' : (sections.data?.total ?? '-')}
          </span>
          <span
            className={`text-caption ${
              unassignedCount > 0 ? 'font-medium text-warning-strong' : 'text-muted-foreground'
            }`}
          >
            {unassignedSections.isLoading
              ? 'Đang kiểm tra phân công…'
              : unassignedCount > 0
                ? `${unassignedCount} lớp chưa phân công GV`
                : 'Tất cả lớp đã có giảng viên'}
          </span>
        </div>

        <div className="flex flex-col gap-1 rounded-xl border border-border border-l-4 border-l-success bg-surface p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
              Hạ tầng phòng máy
            </span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-success-subtle text-success-strong">
              <Monitor className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <span className="mt-1 text-h2 font-bold tabular-nums text-foreground">
            {rooms.isLoading ? '…' : rooms.isError ? '-' : `${rooms.data?.total ?? 0} phòng`}
          </span>
          <span className="text-caption tabular-nums text-muted-foreground">
            {computers.isLoading
              ? 'Đang đếm máy trạm…'
              : computers.isError
                ? 'Không tải được số máy'
                : `${computers.data?.total ?? 0} máy tính đã đăng ký`}
          </span>
        </div>

        <Link
          href="/admin/ai-agents"
          className="group flex flex-col gap-1 rounded-xl border border-border border-l-4 border-l-accent bg-surface p-4 shadow-sm transition-colors hover:border-accent"
        >
          <div className="flex items-center justify-between">
            <span className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
              Chi tiêu AI tháng này
            </span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-accent-subtle text-accent-strong">
              <Wallet className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <div className="mt-1 flex items-baseline gap-2 tabular-nums">
            <span className="text-h2 font-bold text-foreground">
              {aiOverview.isLoading
                ? '…'
                : aiSummary
                  ? `$${aiSummary.totalSpendUsd.toFixed(2)}`
                  : '-'}
            </span>
            {aiSummary && (
              <span className="text-caption text-muted-foreground">
                / ${aiSummary.periodCapUsd.toFixed(2)}
              </span>
            )}
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
            <div className="h-full rounded-full bg-accent" style={{ width: `${aiPct}%` }} />
          </div>
          <span className="flex items-center justify-between text-caption font-medium text-accent-strong">
            <span>
              {aiOverview.isError
                ? 'Chưa kết nối API chi tiêu AI'
                : aiOverview.data?.providerBilling?.connected &&
                    aiOverview.data.providerBilling.balance !== null
                  ? `Số dư ViLao: ${aiOverview.data.providerBilling.balance.toLocaleString('vi-VN')} ${aiOverview.data.providerBilling.currency} · ${aiOverview.data.providerBilling.periodRequests.toLocaleString('vi-VN')} req`
                  : aiSummary
                    ? `${aiPct}% hạn mức`
                    : 'Đang tải…'}
            </span>
            <span className="inline-flex items-center gap-0.5">
              Chi tiết
              <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
            </span>
          </span>
        </Link>
      </div>

      {/* Main 12-Col Grid */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left 8 Cols */}
        <div className="flex flex-col gap-6 lg:col-span-8">
          <section
            aria-labelledby="admin-quick-links-title"
            className="flex flex-col gap-5 rounded-xl border border-border bg-surface p-5 shadow-sm"
          >
            <div>
              <h2 id="admin-quick-links-title" className="text-body font-semibold text-foreground">
                Khu quản trị hệ thống
              </h2>
              <p className="text-caption text-muted-foreground">
                Truy cập nhanh theo quy trình thiết lập học vụ và kiểm soát vận hành
              </p>
            </div>

            <div className="flex flex-col gap-2.5">
              <p className="section-label">Tổ chức học vụ</p>
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {ACADEMIC_LINKS.map(({ href, label, hint, icon: Icon }) => (
                  <li key={href}>
                    <Link
                      href={href}
                      className="group flex h-full items-start gap-3 rounded-lg border border-border bg-surface p-3.5 transition-colors hover:border-primary/40 hover:bg-surface-2"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="text-small font-semibold text-foreground group-hover:text-primary">
                          {label}
                        </span>
                        <span className="text-caption text-muted-foreground">{hint}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-col gap-2.5">
              <p className="section-label">Hạ tầng, AI &amp; Kiểm soát</p>
              <ul className="grid gap-3 sm:grid-cols-2">
                {SYSTEM_LINKS.map(({ href, label, hint, icon: Icon, highlight }) => (
                  <li key={href}>
                    <Link
                      href={href}
                      className={
                        highlight
                          ? 'group flex h-full items-start gap-3 rounded-lg border border-accent/40 bg-accent-subtle/50 p-3.5 transition-colors hover:border-accent hover:bg-accent-subtle'
                          : 'group flex h-full items-start gap-3 rounded-lg border border-border bg-surface p-3.5 transition-colors hover:border-primary/40 hover:bg-surface-2'
                      }
                    >
                      <span
                        className={
                          highlight
                            ? 'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-strong text-accent-foreground'
                            : 'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-foreground'
                        }
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="flex items-center gap-1.5 text-small font-semibold text-foreground group-hover:text-primary">
                          <span>{label}</span>
                          {highlight && <Badge variant="info">Mới</Badge>}
                        </span>
                        <span className="text-caption text-muted-foreground">{hint}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* Recent Audit Log Activity */}
          <section className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-body font-semibold text-foreground">Hoạt động hệ thống gần đây</h2>
                <p className="text-caption text-muted-foreground">
                  5 thao tác mới nhất từ nhật ký kiểm toán hệ thống
                </p>
              </div>
              <Link
                href="/admin/audit-log"
                className="inline-flex items-center gap-1 text-caption font-semibold text-accent-strong hover:underline"
              >
                Xem toàn bộ nhật ký
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            {recentAudit.isError ? (
              <p role="alert" className="text-small text-danger-strong">
                Không tải được nhật ký thao tác gần đây.
              </p>
            ) : auditItems.length === 0 && !recentAudit.isLoading ? (
              <p className="rounded-lg border border-dashed border-border px-4 py-3 text-small text-muted-foreground">
                Chưa có thao tác nào được ghi nhận.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Thời điểm</TableHead>
                      <TableHead>Người làm</TableHead>
                      <TableHead>Hành động</TableHead>
                      <TableHead>Đối tượng</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {auditItems.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">
                          {new Date(item.occurredAt).toLocaleString('vi-VN')}
                        </TableCell>
                        <TableCell className="font-medium text-foreground">
                          {item.actorName ?? 'Hệ thống'}
                        </TableCell>
                        <TableCell>
                          <Badge variant="default">
                            {actionLabel(item.action) ?? item.action}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-caption text-muted-foreground">
                          {targetLabel(item.targetType)} ·{' '}
                          <span className="font-mono">{item.targetId.slice(0, 8)}</span>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </section>
        </div>

        {/* Right 4 Cols */}
        <div className="flex flex-col gap-6 lg:col-span-4">
          <section className="flex flex-col gap-4 rounded-xl border border-border border-t-2 border-t-accent bg-surface p-5 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-subtle text-accent-strong">
                  <Cpu className="h-4 w-4" aria-hidden="true" />
                </span>
                <h2 className="text-small font-semibold text-foreground">Trạng thái AI Agent</h2>
              </div>
              {aiAgents.length > 0 && (
                <Badge variant="success">
                  {activeAgentsCount}/{aiAgents.length} hoạt động
                </Badge>
              )}
            </div>

            {aiOverview.isLoading ? (
              <div className="flex flex-col gap-2">
                {Array.from({ length: 3 }).map((_, i) => (
                  <Skeleton key={i} className="h-14 w-full rounded-lg" />
                ))}
              </div>
            ) : aiOverview.isError ? (
              <p className="rounded-lg border border-dashed border-border px-3 py-4 text-caption text-muted-foreground">
                Chưa tải được trạng thái AI Agent từ máy chủ.
              </p>
            ) : aiAgents.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border px-3 py-4 text-caption text-muted-foreground">
                Chưa có AI Agent nào được cấu hình trên máy chủ.
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {aiAgents.map((agent) => (
                  <li
                    key={agent.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface-2/60 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-small font-semibold text-foreground">{agent.name}</p>
                      <p className="truncate font-mono text-caption text-muted-foreground">
                        {agent.primaryModel}
                      </p>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="text-small font-semibold text-foreground">
                        ${agent.spendUsd.toFixed(2)}
                      </p>
                      <p className="text-caption text-muted-foreground">{agent.runs} lượt</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <Button asChild size="sm" className="w-full">
              <Link href="/admin/ai-agents">
                Mở quản lý AI Agent &amp; Chi tiêu
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
          </section>

          <section className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5 shadow-sm">
            <div>
              <h2 className="text-small font-semibold text-foreground">Cần chú ý nhanh</h2>
              <p className="text-caption text-muted-foreground">
                Kiểm tra nhanh các hạng mục vận hành trước ca thi
              </p>
            </div>
            <ul className="flex flex-col gap-2.5">
              <li className="flex items-start justify-between gap-2 rounded-lg border border-border border-l-4 border-l-warning bg-surface p-3">
                <div className="min-w-0">
                  <p className="text-small font-semibold text-foreground">
                    {unassignedCount > 0
                      ? `${unassignedCount} lớp học phần chưa phân công GV`
                      : 'Phân công lớp học phần đã đầy đủ'}
                  </p>
                  <p className="text-caption text-muted-foreground">
                    Kiểm tra danh sách lớp trước khi mở phiên thi
                  </p>
                </div>
                <Link
                  href="/admin/course-sections"
                  className="shrink-0 text-caption font-semibold text-accent-strong hover:underline"
                >
                  Xem
                </Link>
              </li>

              <li className="flex items-start justify-between gap-2 rounded-lg border border-border border-l-4 border-l-danger bg-surface p-3">
                <div className="min-w-0">
                  <p className="text-small font-semibold text-foreground">
                    {aiSummary && aiSummary.unpricedCount > 0
                      ? `${aiSummary.unpricedCount} lượt chạy thiếu đơn giá LLM`
                      : 'Kiểm tra đơn giá model LLM'}
                  </p>
                  <p className="text-caption text-muted-foreground">
                    Đảm bảo mọi model đều có đơn giá In/Out cho báo cáo audit
                  </p>
                </div>
                <Link
                  href="/admin/ai-agents"
                  className="shrink-0 text-caption font-semibold text-danger-strong hover:underline"
                >
                  Mở
                </Link>
              </li>

              <li className="flex items-start justify-between gap-2 rounded-lg border border-border border-l-4 border-l-info bg-surface p-3">
                <div className="min-w-0">
                  <p className="text-small font-semibold text-foreground">
                    Rà soát tiện ích IDE máy thi
                  </p>
                  <p className="text-caption text-muted-foreground">
                    Duyệt danh mục cho phép và kiểm tra vi phạm mới
                  </p>
                </div>
                <Link
                  href="/admin/ide-utilities"
                  className="shrink-0 text-caption font-semibold text-info-strong hover:underline"
                >
                  Duyệt
                </Link>
              </li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
