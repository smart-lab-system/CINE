import { ForbiddenException } from '@nestjs/common';

/**
 * Chạy bài nộp của sinh viên trong playground (đường "Chạy thử" ở bàn chấm).
 *
 * Tắt mặc định. Preview được phục vụ cùng origin với web app, nên mã của sinh
 * viên chạy trong phiên của giảng viên. Chỉ bật khi origin preview đã được
 * tách riêng. Bật ở web phải đi kèm NEXT_PUBLIC_PLAYGROUND_STUDENT_CODE_PREVIEW=true.
 */
export const STUDENT_CODE_PREVIEW_ENV = 'PLAYGROUND_STUDENT_CODE_PREVIEW';

export function isStudentCodePreviewEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[STUDENT_CODE_PREVIEW_ENV] === 'true';
}

export function assertStudentCodePreviewEnabled(env: NodeJS.ProcessEnv = process.env): void {
  if (!isStudentCodePreviewEnabled(env)) {
    throw new ForbiddenException(
      'Chạy bài nộp của sinh viên trong playground đang tắt vì lý do an toàn.',
    );
  }
}
