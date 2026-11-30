'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Command } from 'cmdk';
import { ArrowRight, CalendarClock, Loader2, Plus, Search, UserRound } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useSessionOverview } from '@/hooks/useSubmissionOverview';
import { ADMIN_NAV, TEACHER_NAV, flattenNavLeaves } from '@/lib/nav-config';
import { cn } from '@/lib/utils';

interface CommandPaletteProps {
  role: 'admin' | 'teacher';
  className?: string;
}

/** Chuẩn hóa chuỗi tiếng Việt không dấu để bộ lọc cmdk khớp được cả khi gõ không dấu. */
function normalizeVi(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

function vietnameseCommandFilter(value: string, search: string): number {
  const normalizedSearch = normalizeVi(search).trim();
  if (!normalizedSearch) return 1;
  const normalizedValue = normalizeVi(value);
  if (normalizedValue.includes(normalizedSearch)) return 1;
  const tokens = normalizedSearch.split(/\s+/);
  return tokens.every((token) => normalizedValue.includes(token)) ? 0.5 : 0;
}

/**
 * Thanh tìm kiếm hợp nhất toàn cục (`⌘K` / `Ctrl+K`) trên Topbar của AppShell.
 *
 * Với vai trò giảng viên, gõ từ 2 ký tự trở lên sẽ gọi trực tiếp
 * `useSessionOverview(debouncedQuery)` để tra cứu sinh viên theo MSSV/tên
 * (kể cả sinh viên chưa nộp bài) và nhảy thẳng tới phiên thi tương ứng.
 */
export function CommandPalette({ role, className }: CommandPaletteProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query.trim(), 280);

  const navItems = useMemo(
    () => flattenNavLeaves(role === 'admin' ? ADMIN_NAV : TEACHER_NAV),
    [role],
  );

  const shouldSearchStudent = open && role === 'teacher' && debouncedQuery.length >= 2;
  const studentSearch = useSessionOverview(debouncedQuery, shouldSearchStudent);

  const matchedStudentRows = useMemo(() => {
    if (!shouldSearchStudent || !studentSearch.data) return [];
    const rows: Array<{
      key: string;
      sessionId: string;
      sessionCode: string;
      sessionName: string;
      className: string | null;
      mssv: string;
      studentName: string;
    }> = [];
    for (const session of studentSearch.data) {
      const students = session.matchedStudents ?? [];
      for (const st of students) {
        rows.push({
          key: `${session.id}:${st.mssv}`,
          sessionId: session.id,
          sessionCode: session.code,
          sessionName: session.name,
          className: session.className,
          mssv: st.mssv,
          studentName: st.name,
        });
      }
    }
    return rows.slice(0, 8);
  }, [shouldSearchStudent, studentSearch.data]);

  const matchedSessions = useMemo(() => {
    if (!shouldSearchStudent || !studentSearch.data) return [];
    return studentSearch.data.slice(0, 5);
  }, [shouldSearchStudent, studentSearch.data]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((prev) => {
          if (prev) setQuery('');
          return !prev;
        });
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  function navigateTo(href: string) {
    setOpen(false);
    setQuery('');
    router.push(href);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={
          role === 'teacher'
            ? 'Mở tìm kiếm nhanh MSSV, phiên thi và trang'
            : 'Mở tìm kiếm nhanh trang quản trị'
        }
        className={cn(
          'group flex h-9 items-center gap-2 rounded-lg border border-border bg-surface-2/80 px-2.5 text-small text-muted-foreground transition-colors duration-150 hover:border-accent/50 hover:bg-surface hover:text-foreground',
          'w-9 justify-center sm:w-64 sm:justify-between lg:w-80',
          className,
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-accent-strong" aria-hidden="true" />
          <span className="hidden truncate sm:inline">
            {role === 'teacher' ? 'Tra nhanh MSSV, phiên thi, trang...' : 'Tìm nhanh trang quản trị...'}
          </span>
        </span>
        <kbd className="hidden shrink-0 rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted-foreground sm:inline">
          Ctrl K
        </kbd>
      </button>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setQuery('');
        }}
      >
        <DialogContent className="max-w-xl overflow-hidden p-0 gap-0">
          <DialogTitle className="sr-only">Tìm kiếm nhanh</DialogTitle>
          <DialogDescription className="sr-only">
            {role === 'teacher'
              ? 'Tra cứu sinh viên theo MSSV hoặc tên, mở nhanh phiên thi và điều hướng giữa các trang.'
              : 'Tìm kiếm và điều hướng nhanh giữa các trang quản trị.'}
          </DialogDescription>

          <Command
            shouldFilter={true}
            filter={vietnameseCommandFilter}
            className="flex w-full flex-col bg-surface text-foreground"
          >
            <div className="flex items-center gap-2 border-b border-border py-2.5 pl-3.5 pr-11">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <Command.Input
                value={query}
                onValueChange={setQuery}
                placeholder={
                  role === 'teacher'
                    ? 'Nhập MSSV, tên sinh viên, mã phiên hoặc tên trang...'
                    : 'Nhập tên trang quản trị muốn mở...'
                }
                className="flex h-9 w-full bg-transparent text-body text-foreground placeholder:text-muted-foreground outline-none"
              />
              {shouldSearchStudent && studentSearch.isFetching && (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent-strong" aria-hidden="true" />
              )}
            </div>

            <Command.List className="max-h-80 overflow-y-auto p-2">
              <Command.Empty className="py-6 text-center text-small text-muted-foreground">
                {shouldSearchStudent && studentSearch.isFetching
                  ? 'Đang tra cứu dữ liệu...'
                  : 'Không tìm thấy kết quả phù hợp.'}
              </Command.Empty>

              {role === 'teacher' && matchedStudentRows.length > 0 && (
                <Command.Group
                  heading="Sinh viên khớp từ khóa"
                  className="mb-2 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-caption [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground"
                >
                  {matchedStudentRows.map((row) => (
                    <Command.Item
                      key={row.key}
                      value={`${row.mssv} ${row.studentName} ${row.sessionCode} ${row.sessionName}`}
                      onSelect={() => navigateTo(`/teacher/submissions/${row.sessionId}`)}
                      className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-small aria-selected:bg-primary-subtle aria-selected:text-primary"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent-subtle text-accent-strong">
                          <UserRound className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-caption font-semibold text-accent-strong">
                              {row.mssv}
                            </span>
                            <span className="truncate font-semibold text-foreground">
                              {row.studentName}
                            </span>
                          </div>
                          <div className="truncate text-caption text-muted-foreground">
                            {row.sessionCode}
                            {row.className ? ` · ${row.className}` : ''} · {row.sessionName}
                          </div>
                        </div>
                      </div>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              {role === 'teacher' && matchedSessions.length > 0 && matchedStudentRows.length === 0 && (
                <Command.Group
                  heading="Phiên thi liên quan"
                  className="mb-2 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-caption [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground"
                >
                  {matchedSessions.map((session) => (
                    <Command.Item
                      key={session.id}
                      value={`${session.code} ${session.name} ${session.className ?? ''}`}
                      onSelect={() => navigateTo(`/teacher/grading?sessionId=${session.id}`)}
                      className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-small aria-selected:bg-primary-subtle aria-selected:text-primary"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <CalendarClock className="h-4 w-4 shrink-0 text-accent-strong" aria-hidden="true" />
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-foreground">{session.name}</div>
                          <div className="truncate text-caption text-muted-foreground">
                            <span className="font-mono">{session.code}</span>
                            {session.className ? ` · ${session.className}` : ''}
                          </div>
                        </div>
                      </div>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              {role === 'teacher' && (
                <Command.Group
                  heading="Thao tác nhanh"
                  className="mb-2 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-caption [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground"
                >
                  <Command.Item
                    value="Tạo phiên thi mới create exam session"
                    onSelect={() => navigateTo('/teacher/exam-sessions/new')}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-small aria-selected:bg-primary-subtle aria-selected:text-primary"
                  >
                    <span className="flex items-center gap-2.5 font-medium">
                      <Plus className="h-4 w-4 text-accent-strong" aria-hidden="true" />
                      Tạo phiên thi mới
                    </span>
                    <span className="text-caption text-muted-foreground">/teacher/exam-sessions/new</span>
                  </Command.Item>
                </Command.Group>
              )}

              <Command.Group
                heading="Điều hướng trang"
                className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-caption [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground"
              >
                {navItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Command.Item
                      key={item.href}
                      value={`${item.label} ${item.href}`}
                      onSelect={() => navigateTo(item.href)}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-small aria-selected:bg-primary-subtle aria-selected:text-primary"
                    >
                      <span className="flex items-center gap-2.5 font-medium">
                        <Icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                        {item.label}
                      </span>
                      <span className="font-mono text-caption text-muted-foreground">{item.href}</span>
                    </Command.Item>
                  );
                })}
              </Command.Group>
            </Command.List>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  );
}
