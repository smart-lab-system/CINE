import type { EvidenceCaseStatus } from '@/lib/api/grading-evidence';

export const CASE_STATUS_LABEL: Record<EvidenceCaseStatus, string> = {
  pass: 'Đạt',
  fail: 'Sai',
  timeout: 'Quá giờ',
  runtime_crash: 'Lỗi chạy',
  compile_error: 'Lỗi dịch',
  unrun: 'Bỏ qua',
  ran: 'Đã chạy',
};

export const CASE_STATUS_FULL_LABEL: Record<EvidenceCaseStatus, string> = {
  pass: 'Đạt kết quả',
  fail: 'Sai kết quả',
  timeout: 'Quá giới hạn thời gian',
  runtime_crash: 'Lỗi khi chạy chương trình',
  compile_error: 'Biên dịch thất bại',
  unrun: 'Chưa chạy (bỏ qua)',
  ran: 'Đã chạy kiểm tra',
};

export const CASE_STATUS_BADGE_CLASS: Record<EvidenceCaseStatus, string> = {
  pass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  fail: 'border-rose-200 bg-rose-50 text-rose-700',
  timeout: 'border-amber-200 bg-amber-50 text-amber-800',
  runtime_crash: 'border-purple-200 bg-purple-50 text-purple-700',
  compile_error: 'border-red-200 bg-red-50 text-red-700',
  unrun: 'border-slate-200 bg-slate-50 text-slate-600',
  ran: 'border-indigo-200 bg-indigo-50 text-indigo-700',
};

export function groupLabelVi(group: string): string {
  const g = (group || '').toLowerCase();
  if (g === 'basic' || g === 'core' || g === 'co_ban') return 'Cơ bản';
  if (g === 'edge' || g === 'boundary' || g === 'bien') return 'Biên';
  if (g === 'perf' || g === 'performance' || g === 'stress' || g === 'hieu_nang') return 'Hiệu năng';
  if (g === 'ad_hoc' || g === 'probe' || g === 'custom') return 'AI tự tạo thêm';
  return group || 'Khác';
}

export function formatVisibleWhitespace(text: string): string {
  return text.replace(/ /g, '·').replace(/\t/g, '→').replace(/\r?\n/g, '↵\n');
}
