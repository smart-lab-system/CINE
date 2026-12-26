import type { NextRequest } from 'next/server';
import { previewRequestHeaderValue } from '@/lib/preview-request-headers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function apiBase(): string {
  return (
    process.env.PLAYGROUND_API_URL ??
    process.env.API_URL ??
    process.env.NEXT_PUBLIC_API_URL ??
    'http://localhost:4000'
  ).replace(/\/$/, '');
}

function publicPgPrefix(slug: string): string {
  return `/pg/${slug}`;
}

/** Safety net: Nest already rewrites; keep browser on `/pg/{slug}/...`. */
function rewriteLocation(slug: string, location: string): string {
  const trimmed = location.trim();
  if (!trimmed) return location;
  if (trimmed.startsWith('//')) return location;
  const prefix = publicPgPrefix(slug);
  if (trimmed.startsWith('/')) {
    if (trimmed === prefix || trimmed.startsWith(`${prefix}/`)) return location;
    return `${prefix}${trimmed}`;
  }
  try {
    const u = new URL(trimmed);
    if (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]') {
      return `${prefix}${u.pathname}${u.search}${u.hash}`;
    }
  } catch {
    /* ignore */
  }
  return location;
}

function rewriteSetCookie(slug: string, cookie: string): string {
  const prefix = publicPgPrefix(slug);
  if (/;\s*Path=/i.test(cookie)) {
    return cookie.replace(/;\s*Path=\/?(?=[;,]|$)/gi, `; Path=${prefix}`);
  }
  return `${cookie}; Path=${prefix}`;
}

async function proxyToApi(
  req: NextRequest,
  ctx: { params: Promise<{ slug: string; path?: string[] }> },
): Promise<Response> {
  const { slug: slugRaw, path: segments } = await ctx.params;
  const slug = slugRaw.trim().toLowerCase();
  const rest = (segments ?? []).map(encodeURIComponent).join('/');
  const url = new URL(req.url);
  const target = `${apiBase()}/playground/proxy/${encodeURIComponent(slug)}${rest ? `/${rest}` : ''}${url.search}`;

  const headers = new Headers();
  req.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (lower === 'host' || lower === 'connection' || lower === 'content-length') return;
    const forwarded = previewRequestHeaderValue(lower, value);
    if (forwarded !== null) headers.set(key, forwarded);
  });

  const init: RequestInit = {
    method: req.method,
    headers,
    redirect: 'manual',
  };
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    init.body = await req.arrayBuffer();
  }

  const upstream = await fetch(target, init);
  const outHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (lower === 'transfer-encoding' || lower === 'connection') return;
    if (lower === 'location' || lower === 'content-location') {
      outHeaders.set(key, rewriteLocation(slug, value));
      return;
    }
    if (lower === 'set-cookie') {
      // Headers.forEach splits set-cookie incorrectly in some runtimes; getSetCookie when available.
      return;
    }
    outHeaders.set(key, value);
  });

  const getSetCookie = (
    upstream.headers as Headers & { getSetCookie?: () => string[] }
  ).getSetCookie?.();
  if (getSetCookie && getSetCookie.length > 0) {
    for (const c of getSetCookie) {
      outHeaders.append('set-cookie', rewriteSetCookie(slug, c));
    }
  } else {
    const single = upstream.headers.get('set-cookie');
    if (single) outHeaders.set('set-cookie', rewriteSetCookie(slug, single));
  }

  outHeaders.set('cache-control', 'no-store');
  outHeaders.delete('etag');
  outHeaders.delete('expires');
  // CSP của API chặn script CDN và ảnh ngoài origin - bài làm mất giao diện.
  for (const name of [
    'content-security-policy',
    'content-security-policy-report-only',
    'x-content-security-policy',
    'cross-origin-embedder-policy',
    'cross-origin-opener-policy',
  ]) {
    outHeaders.delete(name);
  }

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: outHeaders,
  });
}

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ slug: string; path?: string[] }> },
) {
  return proxyToApi(req, ctx);
}

export async function HEAD(
  req: NextRequest,
  ctx: { params: Promise<{ slug: string; path?: string[] }> },
) {
  return proxyToApi(req, ctx);
}

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ slug: string; path?: string[] }> },
) {
  return proxyToApi(req, ctx);
}

export async function PUT(
  req: NextRequest,
  ctx: { params: Promise<{ slug: string; path?: string[] }> },
) {
  return proxyToApi(req, ctx);
}

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ slug: string; path?: string[] }> },
) {
  return proxyToApi(req, ctx);
}

export async function DELETE(
  req: NextRequest,
  ctx: { params: Promise<{ slug: string; path?: string[] }> },
) {
  return proxyToApi(req, ctx);
}
