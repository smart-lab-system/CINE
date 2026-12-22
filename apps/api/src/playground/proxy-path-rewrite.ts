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
const SRCSET_RE = /\b(srcset\s*=\s*)(["'])([^"']*)\2/gi;
const CSS_URL_RE = /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi;
const CSS_IMPORT_RE = /@import\s+(['"])([^'"]+)\1/gi;

/** Bust CDN entries that cached Nest 404 before the catch-all route was fixed. */
const PG_ASSET_BUST = 'pg=1';

function withCacheBust(url: string): string {
  if (!url.startsWith('/pg/')) return url;
  if (/[?&]pg=/.test(url)) return url;
  return url.includes('?') ? `${url}&${PG_ASSET_BUST}` : `${url}?${PG_ASSET_BUST}`;
}

function rewriteSrcsetValue(
  value: string,
  slug: string,
  localHostPort?: number | null,
): string {
  return value
    .split(',')
    .map((part) => {
      const trimmed = part.trim();
      if (!trimmed) return part;
      const match = trimmed.match(/^(\S+)(.*)$/);
      if (!match) return part;
      const next = withCacheBust(rewriteAbsoluteUrl(slug, match[1], localHostPort));
      return `${next}${match[2]}`;
    })
    .join(', ');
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
    .replace(SRCSET_RE, (_m, attr: string, quote: string, value: string) => {
      const next = rewriteSrcsetValue(value, slug, localHostPort);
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
  const withImports = css.replace(CSS_IMPORT_RE, (_m, quote: string, value: string) => {
    const next = rewriteAbsoluteUrl(slug, value.trim(), localHostPort);
    return `@import ${quote}${next}${quote}`;
  });
  return withImports.replace(CSS_URL_RE, (_m, quote: string, value: string) => {
    const next = rewriteAbsoluteUrl(slug, value.trim(), localHostPort);
    return `url(${quote}${next}${quote})`;
  });
}

/**
 * Đường dẫn file tĩnh trong chuỗi JS (`"/assets/index.js"`, `"/css/app.css"`).
 * Không đụng route không đuôi (`"/Home"`) - basename của router xử lý phần đó.
 */
export function isRewritableAssetPath(path: string): boolean {
  if (!path.startsWith('/') || path.startsWith('//') || path.startsWith('/pg/')) return false;
  if (/^\/(assets|static|css|js|img|images|image|fonts|font|media|public|dist|uploads)\//i.test(path)) {
    return true;
  }
  return /\.(?:css|js|mjs|cjs|png|jpe?g|gif|svg|webp|ico|avif|woff2?|ttf|otf|eot|mp4|webm|json|map|html?)(?:[?#]|$)/i.test(
    path,
  );
}

/**
 * React Router mặc định `basename` là `"/"`. Dưới `/pg/{slug}` route không khớp
 * nên trang trắng hoặc mất layout. Asset tuyệt đối trong bundle cũng phải cùng prefix.
 */
export function rewriteJsBody(js: string, slug: string): string {
  const prefix = publicPgPrefix(slug);
  let out = js.replace(
    /basename:([A-Za-z_$][\w$]*)=(["'])\/\2/g,
    (_m, ident: string, quote: string) => `basename:${ident}=${quote}${prefix}${quote}`,
  );
  out = out.replace(
    /basename\s*:\s*(["'])\/\1/g,
    (_m, quote: string) => `basename:${quote}${prefix}${quote}`,
  );
  out = out.replace(
    /(["'`])(\/(?!\/|pg\/)[^"'`\\\r\n]+)\1/g,
    (full, quote: string, path: string) => {
      if (!isRewritableAssetPath(path)) return full;
      if (path === prefix || path.startsWith(`${prefix}/`)) return full;
      return `${quote}${prefix}${path}${quote}`;
    },
  );
  return out;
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
