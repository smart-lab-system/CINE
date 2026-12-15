import { describe, expect, it } from 'vitest';
import { gradingPreviewRedirectUrl } from './playground-grading-launch';

describe('gradingPreviewRedirectUrl', () => {
  it('chuyển sang preview khi tab mở từ bàn chấm và container đang chạy', () => {
    expect(
      gradingPreviewRedirectUrl(true, { status: 'running', previewUrl: 'http://preview.test/' }),
    ).toBe('http://preview.test/');
  });

  it('chưa có preview, lỗi, hoặc không mở từ bàn chấm thì ở lại tab chờ', () => {
    expect(gradingPreviewRedirectUrl(true, { status: 'running', previewUrl: null })).toBeNull();
    expect(gradingPreviewRedirectUrl(true, { status: 'queued', previewUrl: null })).toBeNull();
    expect(
      gradingPreviewRedirectUrl(true, { status: 'failed', previewUrl: 'http://preview.test/' }),
    ).toBeNull();
    expect(gradingPreviewRedirectUrl(true, { status: 'needs_entry', previewUrl: null })).toBeNull();
    expect(
      gradingPreviewRedirectUrl(false, { status: 'running', previewUrl: 'http://preview.test/' }),
    ).toBeNull();
    expect(gradingPreviewRedirectUrl(true, null)).toBeNull();
  });
});
