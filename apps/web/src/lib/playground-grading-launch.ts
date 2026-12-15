/**
 * Tab mở từ bàn chấm (4 môn web) chuyển sang URL preview khi container đã chạy.
 * Hết hạn do API tắt container - tab preview không có nút Dừng.
 */
export function gradingPreviewRedirectUrl(
  fromGrading: boolean,
  run: { status: string; previewUrl: string | null } | null | undefined,
): string | null {
  if (!fromGrading || !run) return null;
  if (run.status !== 'running' || !run.previewUrl) return null;
  return run.previewUrl;
}

export function openGradingPreview(url: string) {
  window.location.replace(url);
}
