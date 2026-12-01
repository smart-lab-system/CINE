/** Matches apps/api jplag-exam.constants JPLAG_ERROR_NO_NORMALIZED_SNIPPET. */
export const JPLAG_ERROR_NO_NORMALIZED_SNIPPET = 'no_normalized_snippet';

export const JPLAG_UNSUPPORTED_EXTENSION_FORMAT_LABEL =
  'Chưa hỗ trợ định dạng extension này';

export function isNoNormalizedSnippetError(error: string | null | undefined): boolean {
  if (!error) return false;
  return error.includes(JPLAG_ERROR_NO_NORMALIZED_SNIPPET);
}

/** Teacher-facing message for a stored JPlag run.error. */
export function formatJplagRunError(error: string | null | undefined): string | null {
  if (!error) return null;
  if (isNoNormalizedSnippetError(error)) {
    return JPLAG_UNSUPPORTED_EXTENSION_FORMAT_LABEL;
  }
  return error;
}

export function jplagRunStatusLabel(
  status: 'pending' | 'running' | 'completed' | 'failed' | string,
  error?: string | null,
): string {
  switch (status) {
    case 'pending':
      return 'Chờ chạy';
    case 'running':
      return 'Đang chạy';
    case 'completed':
      return error ? 'Xong (một phần)' : 'Xong';
    case 'failed':
      return isNoNormalizedSnippetError(error) ? JPLAG_UNSUPPORTED_EXTENSION_FORMAT_LABEL : 'Lỗi';
    default:
      return status;
  }
}

/** Extract profile-scoped note from dual error string like `language: SWC… | text: …`. */
export function jplagProfileErrorNote(
  error: string | null | undefined,
  profile: 'text' | 'language',
): string | null {
  if (!error || isNoNormalizedSnippetError(error)) return null;
  const parts = error.split(/\s*\|\s*/);
  for (const part of parts) {
    const m = part.match(/^(text|language)\s*:\s*(.+)$/i);
    if (m && m[1]?.toLowerCase() === profile) {
      return m[2]?.trim() || part;
    }
  }
  if (profile === 'language' && /SWC/i.test(error)) return error;
  return null;
}
