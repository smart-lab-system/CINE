/**
 * Cookie phiên của hệ thống. Không được chuyển vào container preview, vì mã
 * của sinh viên chạy ở đó và đọc được mọi header của yêu cầu.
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

type HeaderMap = Record<string, string | string[] | undefined>;

/**
 * Lọc header trước khi chuyển tiếp tới container preview:
 * - bỏ Authorization (Bearer token của hệ thống);
 * - Cookie chỉ giữ các cookie không phải của phiên, và bị bỏ hẳn nếu không còn gì.
 */
export function previewRequestHeaders(headers: HeaderMap): HeaderMap {
  const out: HeaderMap = {};
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (lower === 'authorization') continue;
    if (lower === 'cookie') {
      const raw = Array.isArray(value) ? value.join('; ') : (value ?? '');
      const kept = stripSessionCookies(raw);
      if (kept !== '') out[key] = kept;
      continue;
    }
    out[key] = value;
  }
  return out;
}
