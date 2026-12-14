import {
  Sparkles,
  LayoutDashboard,
  GraduationCap,
  Users,
  ScrollText,
  CalendarClock,
  ClipboardCheck,
  Inbox,
  ListChecks,
  BookOpen,
  CalendarRange,
  School,
  UserRound,
  Building2,
  Monitor,
  Layers,
  Puzzle,
  Terminal,
  BookMarked,
  Bot,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
}

/** Sidebar section that expands to leaf links. Discriminated by `children`. */
export interface NavGroup {
  label: string;
  icon: LucideIcon;
  children: NavItem[];
}

export type NavEntry = NavItem | NavGroup;

export function isNavGroup(entry: NavEntry): entry is NavGroup {
  return 'children' in entry && Array.isArray(entry.children);
}

/** Leaf links only - for tests and “does every href have a page?” checks. */
export function flattenNavLeaves(entries: NavEntry[]): NavItem[] {
  return entries.flatMap((entry) => (isNavGroup(entry) ? entry.children : [entry]));
}

// Matches the master brief's "Menu tối thiểu cần có" list, minus one
// deliberate deviation: no separate "Tạo phiên thi" entry. That item made
// sense when the brief was written (before "Quản lý kỳ thi" had its own
// create action), but once the list page grew a "+ Tạo phiên thi" button
// (header + empty-state CTA), a sibling nav item pointing at the same
// destination was pure redundancy - reported directly against the live
// app. /teacher/exam-sessions/new still exists and is fully reachable,
// just not duplicated at the top level.
//
// Admin (2026-11-18): two accordion groups - Tổ chức học vụ + Cơ sở vật
// chất - so the flat 11-item list matches UC03–UC10 setup order. Nav label
// "Giảng viên" still routes to /admin/accounts (CRUD admin + teacher).
export const ADMIN_NAV: NavEntry[] = [
  { label: 'Trang chủ', href: '/admin/dashboard', icon: LayoutDashboard },
  {
    label: 'Tổ chức học vụ',
    icon: GraduationCap,
    children: [
      { label: 'Giảng viên', href: '/admin/accounts', icon: Users },
      { label: 'Sinh viên', href: '/admin/master-data/students', icon: UserRound },
      { label: 'Năm học', href: '/admin/master-data/academic', icon: CalendarRange },
      { label: 'Môn học', href: '/admin/master-data/courses', icon: BookOpen },
      { label: 'Lớp danh nghĩa', href: '/admin/master-data/nominal-classes', icon: School },
      { label: 'Lớp học phần', href: '/admin/course-sections', icon: Layers },
    ],
  },
  {
    label: 'Cơ sở vật chất',
    icon: Building2,
    children: [
      { label: 'Phòng', href: '/admin/master-data/rooms', icon: Building2 },
      { label: 'Máy tính', href: '/admin/master-data/computers', icon: Monitor },
    ],
  },
  { label: 'Tiện ích IDE', href: '/admin/ide-utilities', icon: Puzzle },
  { label: 'AI Agent & Chi tiêu', href: '/admin/ai-agents', icon: Bot },
  { label: 'Nhật ký thao tác', href: '/admin/audit-log', icon: ScrollText },
];

// DEPARTMENT_NAV đã bỏ ngày 2026-09-21. Vai trò Trưởng khoa biến mất ở đợt
// thu hẹp master data cùng ba bảng nó quản, và cả thư mục `app/department`
// đã bị xoá - nhưng menu của nó thì còn, trỏ vào bốn trang không tồn tại.

export const TEACHER_NAV: NavEntry[] = [
  { label: 'Trang chủ', href: '/teacher/dashboard', icon: LayoutDashboard },
  { label: 'Lớp của tôi', href: '/teacher/classes', icon: GraduationCap },
  // Đề thi đứng trước Kỳ thi: có đề rồi mới mở phiên thi, và thứ tự menu nên
  // đọc ra được vòng đời đó. Gom Soạn đề với Ngân hàng đề vì dashboard cũng gộp
  // hai việc này thành một bước (B1).
  {
    label: 'Đề thi',
    icon: BookMarked,
    children: [
      { label: 'Soạn đề', href: '/teacher/exam-authoring', icon: Sparkles },
      { label: 'Ngân hàng đề', href: '/teacher/exam-bank', icon: BookMarked },
    ],
  },
  // Kỳ thi là đúng các bước B2→B4 trên dashboard: phiên thi, bài thu, chấm điểm.
  {
    label: 'Kỳ thi',
    icon: CalendarClock,
    children: [
      { label: 'Phiên thi', href: '/teacher/exam-sessions', icon: CalendarClock },
      { label: 'Bài thu', href: '/teacher/submissions', icon: Inbox },
      { label: 'Chấm điểm', href: '/teacher/grading', icon: ClipboardCheck },
    ],
  },
  // Cấu hình chấm: thiết lập một lần, không phải việc hằng ngày. Bảng lỗi cũng là
  // nơi tạo rubric. "Rubric chung" đã bỏ: /teacher/rubrics/qa chỉ redirect về
  // dashboard, nên mục menu trỏ tới đó là mục chết.
  {
    label: 'Cấu hình chấm',
    icon: ListChecks,
    children: [
      { label: 'Rubric theo câu hỏi', href: '/teacher/rubrics', icon: BookOpen },
      { label: 'Bảng lỗi', href: '/teacher/rules', icon: ScrollText },
      { label: 'AI Agent chấm bài', href: '/teacher/ai-agents', icon: Bot },
    ],
  },
  {
    label: 'Công cụ',
    icon: Puzzle,
    children: [
      { label: 'Tiện ích IDE', href: '/teacher/ide-utilities', icon: Puzzle },
      { label: 'Thử nghiệm', href: '/teacher/playground', icon: Terminal },
    ],
  },
];
