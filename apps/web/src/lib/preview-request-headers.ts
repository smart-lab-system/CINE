/**
 * Cookie phiên của hệ thống. Không được chuyển tới container preview: mã của
 * sinh viên chạy ở đó và đọc được mọi header của yêu cầu. Bản sao của tập này
 * ở API (apps/api/src/playground/preview-request-headers.ts) phải giữ khớp.
 */
export const SESSION_COOKIE_NAMES: ReadonlySet<string> = new Set([
  'access_token',
  'refresh_token',
  'account',
]);

/** Cookie header đã bỏ cookie phiên; chuỗi rỗng nếu không còn cookie nào. */
export function stripSessionCookies(cookieHeader: string): string {
  return cookieHeader
    .split(';')
    .map((part) => part.trim())
    .filter((part) => {
      if (part === '') return false;
      const eq = part.indexOf('=');
      const name = (eq === -1 ? part : part.slice(0, eq)).trim();
      return !SESSION_COOKIE_NAMES.has(name);
    })
    .join('; ');
}

/**
 * Giá trị header được phép đi tiếp tới preview, hoặc null để bỏ hẳn header.
 * Authorization luôn bị bỏ; Cookie chỉ giữ cookie không phải của phiên.
 */
export function previewRequestHeaderValue(name: string, value: string): string | null {
  const lower = name.toLowerCase();
  if (lower === 'authorization') return null;
  if (lower === 'cookie') {
    const kept = stripSessionCookies(value);
    return kept === '' ? null : kept;
  }
  return value;
}
