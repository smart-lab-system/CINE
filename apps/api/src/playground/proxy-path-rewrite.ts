/**
 * Rewrite absolute root paths so Express/Vite apps under `/pg/{slug}/`
 * keep links, redirects, and assets on the public prefix.
 */

export function publicPgPrefix(slug: string): string {
  return `/pg/${slug}`;
}

/**
 * Map an absolute or local-preview URL onto `/pg/{slug}/...`.
 * Leaves relative, hash, data:, and external URLs unchanged.
 */
export function rewriteAbsoluteUrl(
  slug: string,
  url: string,
  localHostPort?: number | null,
): string {
  const trimmed = url.trim();
  if (!trimmed) return url;
  if (
    trimmed.startsWith('#') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('javascript:') ||
    trimmed.startsWith('blob:')
  ) {
    return url;
  }
  // Protocol-relative CDN: //cdn.example.com/...
  if (trimmed.startsWith('//')) return url;

  const prefix = publicPgPrefix(slug);
  if (trimmed.startsWith('/')) {
    if (trimmed === prefix || trimmed.startsWith(`${prefix}/`)) return url;
    return `${prefix}${trimmed}`;
  }

  try {
    const u = new URL(trimmed);
    const isLocal =
      u.hostname === '127.0.0.1' ||
      u.hostname === 'localhost' ||
      u.hostname === '[::1]';
    if (!isLocal) return url;
    if (
      localHostPort != null &&
      u.port &&
      u.port !== String(localHostPort)
    ) {
      return url;
    }
    return `${prefix}${u.pathname}${u.search}${u.hash}`;
  } catch {
    return url;
  }
}

/** Rewrite Location / Refresh target for the browser. */
export function rewriteLocationHeader(
  slug: string,
  location: string,
  localHostPort?: number | null,
): string {
  return rewriteAbsoluteUrl(slug, location, localHostPort);
}

/** Path=/ → Path=/pg/{slug} so cookies stay under the preview prefix. */
export function rewriteSetCookieHeader(slug: string, cookie: string): string {
  const prefix = publicPgPrefix(slug);
  if (/;\s*Path=/i.test(cookie)) {
    return cookie.replace(/;\s*Path=\/?(?=[;,]|$)/gi, `; Path=${prefix}`);
  }
  return `${cookie}; Path=${prefix}`;
}

const ATTR_URL_RE =
  /\b((?:href|src|action|poster|formaction|data-src|data-href)\s*=\s*)(["'])([^"']*)\2/gi;
const CSS_URL_RE = /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi;

/** Bust CDN entries that cached Nest 404 before the catch-all route was fixed. */
const PG_ASSET_BUST = 'pg=1';

function withCacheBust(url: string): string {
  if (!url.startsWith('/pg/')) return url;
  if (/[?&]pg=/.test(url)) return url;
  return url.includes('?') ? `${url}&${PG_ASSET_BUST}` : `${url}?${PG_ASSET_BUST}`;
}

export function rewriteHtmlBody(
  html: string,
  slug: string,
  localHostPort?: number | null,
): string {
  return html
    .replace(ATTR_URL_RE, (_m, attr: string, quote: string, value: string) => {
      const next = withCacheBust(rewriteAbsoluteUrl(slug, value, localHostPort));
      return `${attr}${quote}${next}${quote}`;
    })
    .replace(CSS_URL_RE, (_m, quote: string, value: string) => {
      const next = withCacheBust(rewriteAbsoluteUrl(slug, value.trim(), localHostPort));
      return `url(${quote}${next}${quote})`;
    });
}

export function rewriteCssBody(
  css: string,
  slug: string,
  localHostPort?: number | null,
): string {
  return css.replace(CSS_URL_RE, (_m, quote: string, value: string) => {
    const next = rewriteAbsoluteUrl(slug, value.trim(), localHostPort);
    return `url(${quote}${next}${quote})`;
  });
}

/**
 * React Router (minified) defaults `basename` to `"/"`. Under `/pg/{slug}` the
 * SPA must use that prefix or every route (`/Home`, …) fails to match → blank root.
 */
export function rewriteJsBody(js: string, slug: string): string {
  const prefix = publicPgPrefix(slug);
  // Router default: basename:i="/"  (and similar single-letter minified bindings)
  return js.replace(/basename:([A-Za-z_$][\w$]*)="\/"/g, `basename:$1="${prefix}"`);
}

export function shouldRewriteBody(
  contentType: string | undefined,
): 'html' | 'css' | 'js' | null {
  if (!contentType) return null;
  const ct = contentType.toLowerCase();
  if (ct.includes('text/html')) return 'html';
  if (ct.includes('text/css')) return 'css';
  if (ct.includes('javascript') || ct.includes('ecmascript')) return 'js';
  return null;
}
