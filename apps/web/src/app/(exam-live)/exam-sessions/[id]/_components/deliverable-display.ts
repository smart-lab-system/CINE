import type { RoomStatus } from '@/lib/lobby-roster';
import type { DeliverableState } from '@/lib/submission-rows';

export const ROOM_BADGE_VARIANT: Record<
  RoomStatus,
  'success' | 'warning' | 'info' | 'destructive' | 'default'
> = {
  not_joined: 'warning',
  present: 'success',
  disconnected: 'destructive',
  absent: 'destructive',
  makeup: 'info',
  unknown: 'default',
};

/**
 * Mỗi trạng thái có một CHỮ và một HÌNH, không bao giờ chỉ có màu: bảng
 * này được nhìn từ xa qua máy chiếu, nơi khác biệt đỏ/xanh là thứ mất đầu
 * tiên.
 */
export const STATE_PRESENTATION: Record<
  DeliverableState,
  { label: string; text: string; dot: string; symbol: string }
> = {
  collected: {
    label: 'Đã nộp',
    text: 'text-success-strong',
    dot: 'bg-success',
    symbol: '✓',
  },
  invalid: {
    label: 'Không hợp lệ',
    text: 'text-danger-strong',
    dot: 'bg-danger',
    symbol: '✕',
  },
  absent: {
    label: 'Vắng thi',
    text: 'text-warning-strong',
    dot: 'bg-warning',
    symbol: '○',
  },
  pending: {
    label: 'Chưa nộp',
    text: 'text-muted-foreground',
    dot: 'bg-border',
    symbol: '-',
  },
};

export function formatSubmissionTime(iso: string | null | undefined): string | null {
  if (!iso) {
    return null;
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

// Đuôi file lấy từ tên đã render khi có (SV001.cpp), không thì từ mẫu
// trên cột ({MSSV}.cpp). Hai cái cùng đuôi; mẫu không token thì trùng hẳn.
export function formatFileExtension(requiredFilename: string): string | null {
  const dot = requiredFilename.lastIndexOf('.');
  if (dot === -1 || dot === requiredFilename.length - 1) {
    return null;
  }
  return requiredFilename.slice(dot + 1).toUpperCase();
}

export function describeArchiveCheck(cell: {
  archiveCheckStatus?: 'not_applicable' | 'pending' | 'passed' | 'failed' | 'unreadable';
  archiveMissingEntries?: string[] | null;
  archiveCheckError?: string | null;
}): { text: string; tone: string } | null {
  switch (cell.archiveCheckStatus) {
    case 'pending':
      return { text: 'Đang kiểm', tone: 'text-muted-foreground' };
    case 'passed':
      return { text: 'Đủ nội dung', tone: 'text-success-strong' };
    case 'failed':
      return {
        text: `Thiếu: ${(cell.archiveMissingEntries ?? []).join(', ')}`,
        tone: 'text-danger-strong',
      };
    case 'unreadable':
      return { text: `Không mở được: ${cell.archiveCheckError ?? ''}`, tone: 'text-danger-strong' };
    case 'not_applicable':
    case undefined:
      return null;
  }
}

export function formatFileSize(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes < 0) {
    return value;
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Biến mẫu đặt tên kỹ thuật (ví dụ `{MSSV}_*.ZIP`, `{MSSV}_ERD.PNG`, `{MSSV}.cpp`)
 * thành nhãn cột gọn, dễ đọc cho giảng viên. Tên file cố định không chứa placeholder
 * hay wildcard (ví dụ `Cau1.docx`, `bai.zip`) được giữ nguyên.
 */
export function formatDeliverableColumnLabel(requiredFilename: string): string {
  const trimmed = requiredFilename.trim();
  if (!trimmed) {
    return 'File nộp';
  }
  if (!/\{[^}]+\}|\*/.test(trimmed)) {
    return trimmed;
  }

  const rawExt = formatFileExtension(trimmed);
  const ext = rawExt && !/\{[^}]+\}|\*/.test(rawExt) ? rawExt : null;
  const dot = trimmed.lastIndexOf('.');
  const rawStem = dot > 0 ? trimmed.slice(0, dot) : trimmed;
  const cleanStem = rawStem
    .replace(/\{[^}]+\}/g, '')
    .replace(/\*/g, '')
    .replace(/^[\s._-]+|[\s._-]+$/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleanStem && ext) {
    return `${cleanStem} (${ext})`;
  }
  if (cleanStem) {
    return cleanStem;
  }
  if (ext) {
    return `File nộp (${ext})`;
  }
  return 'File nộp';
}
