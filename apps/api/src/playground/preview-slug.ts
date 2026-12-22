/**
 * Slug công khai cho preview: `{mssv}-{ten-khong-dau}` → dùng dưới `/pg/{slug}/`.
 */

export function slugifyPreviewName(name: string): string {
  const slug = name
    .replace(/[đĐ]/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
  return slug === '' ? 'sv' : slug;
}

export function buildPreviewSlug(mssv: string, studentName: string | null | undefined): string {
  const id = String(mssv ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  const base = id || 'sv';
  return `${base}-${slugifyPreviewName(studentName ?? '')}`.slice(0, 160);
}

/** Base URL công khai (vd. https://examcine.site) - không có slash cuối. */
export function playgroundPublicBase(): string | null {
  const raw = process.env.PLAYGROUND_PUBLIC_BASE?.trim();
  if (!raw) return null;
  return raw.replace(/\/+$/, '');
}

/**
 * Prefix Vite `base` khi preview đi qua `/pg/{slug}/`.
 * Không có `PLAYGROUND_PUBLIC_BASE` thì trả null - container vẫn phục vụ ở `/`.
 */
export function playgroundAssetBase(slug: string | null | undefined): string | null {
  if (!slug || !playgroundPublicBase()) return null;
  return `/pg/${slug}/`;
}

/**
 * URL công khai từ URL local của container.
 * `entryPath` kiểu `html/index.html` được giữ. `pom.xml` / `app.js` không phải path web.
 * Path trong local URL (`/home`) được nối sau slug để không mở nhầm `/` (404 JSON).
 */
export function publicPreviewUrlFromLocal(
  slug: string,
  localUrl: string,
  entryPath?: string | null,
): string | null {
  const fileEntry =
    entryPath && !/^(pom\.xml|package\.json|app\.js|server\.js|index\.js)$/i.test(entryPath)
      ? entryPath
      : null;
  if (fileEntry) return buildPublicPreviewUrl(slug, fileEntry);
  let suffix = '';
  try {
    const path = new URL(localUrl).pathname;
    if (path && path !== '/') suffix = path.replace(/^\/+/, '');
  } catch {
    suffix = '';
  }
  return buildPublicPreviewUrl(slug, suffix);
}

export function buildPublicPreviewUrl(slug: string, entryPath?: string | null): string | null {
  const base = playgroundPublicBase();
  if (!base || !slug) return null;
  const entry = (entryPath ?? '').replace(/^\/+/, '');
  if (!entry || entry === 'index.html') {
    return `${base}/pg/${slug}/`;
  }
  return `${base}/pg/${slug}/${entry}`;
}
