import {
  All,
  Controller,
  NotFoundException,
  Param,
  Req,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { PlaygroundService } from './playground.service';
import { previewRequestHeaders } from './preview-request-headers';
import {
  rewriteCssBody,
  rewriteHtmlBody,
  rewriteJsBody,
  rewriteLocationHeader,
  rewriteSetCookieHeader,
  shouldRewriteBody,
} from './proxy-path-rewrite';

/**
 * Proxy công khai (không JWT): `/playground/proxy/:slug/...` → `127.0.0.1:hostPort`.
 * Trình duyệt tải CSS/JS qua examcine.site/pg/... không gửi Bearer.
 *
 * Express/Vite app thường dùng path tuyệt đối (`/Home`, `/assets/...`). Qua prefix
 * `/pg/{slug}/` phải rewrite Location + HTML/CSS/JS + cookie Path, nếu không trình
 * duyệt sẽ gọi sai path và ra trang trắng.
 */
@ApiTags('playground')
@Controller('playground/proxy')
export class PlaygroundProxyController {
  constructor(private readonly playground: PlaygroundService) {}

  /**
   * Nest 10 + Express: `:slug/*` bắt nested path; `:slug` bắt đúng root slug.
   * `(.*)` không match trên stack hiện tại → asset `/assets/...` từng 404.
   */
  @All([':slug', ':slug/*'])
  async proxyAll(
    @Param('slug') slug: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const cleaned = (slug ?? '').trim().toLowerCase();
    if (!cleaned) {
      throw new NotFoundException('Thiếu slug preview.');
    }
    const rest = restPathAfterSlug(req, cleaned);
    return this.forward(cleaned, rest, req, res);
  }

  private async forward(slug: string, restPath: string, req: Request, res: Response) {
    const target = await this.playground.resolveProxyTarget(slug);
    if (!target) {
      throw new NotFoundException('Preview không tồn tại hoặc đã hết hạn.');
    }

    const rest = restPath.replace(/^\/+/, '');
    const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    const upstreamPath = `/${rest}${qs}`;

    await new Promise<void>((resolve) => {
      const headers = {
        ...previewRequestHeaders(
          stripHopByHop(req.headers as Record<string, string | string[] | undefined>),
        ),
        host: `127.0.0.1:${target.hostPort}`,
        // Uncompressed so we can rewrite HTML/CSS/JS absolute paths.
        'accept-encoding': 'identity',
      };

      const upstream = httpRequest(
        {
          hostname: '127.0.0.1',
          port: target.hostPort,
          path: upstreamPath,
          method: req.method,
          headers,
        },
        (upRes) => {
          void this.handleUpstream(slug, target.hostPort, upRes, res).then(resolve, resolve);
        },
      );
      upstream.on('error', (err) => {
        if (!res.headersSent) {
          res.status(502).json({
            message: `Không nối được preview local: ${err.message}`,
          });
        }
        resolve();
      });
      if (req.method === 'GET' || req.method === 'HEAD') {
        upstream.end();
      } else {
        req.pipe(upstream);
      }
    });
  }

  private async handleUpstream(
    slug: string,
    hostPort: number,
    upRes: IncomingMessage,
    res: Response,
  ): Promise<void> {
    const contentType = headerValue(upRes.headers['content-type']);
    const rewriteKind = shouldRewriteBody(contentType);

    res.status(upRes.statusCode ?? 502);

    for (const [key, value] of Object.entries(upRes.headers)) {
      if (value == null) continue;
      const lower = key.toLowerCase();
      if (HOP_BY_HOP.has(lower)) continue;
      if (rewriteKind && (lower === 'content-length' || lower === 'content-encoding')) {
        continue;
      }

      if (lower === 'location' || lower === 'content-location') {
        const raw = Array.isArray(value) ? value[0] : value;
        res.setHeader(key, rewriteLocationHeader(slug, raw, hostPort));
        continue;
      }

      if (lower === 'set-cookie') {
        const cookies = Array.isArray(value) ? value : [value];
        res.setHeader(
          key,
          cookies.map((c) => rewriteSetCookieHeader(slug, c)),
        );
        continue;
      }

      // Preview TTL is short; never let CDN keep a Nest 404 or stale asset.
      if (lower === 'cache-control' || lower === 'etag' || lower === 'expires') {
        continue;
      }

      res.setHeader(key, value);
    }

    res.setHeader('cache-control', 'no-store');
    // Helmet gắn CSP của API (`script-src 'self'`, `img-src 'self'`). Trang bài làm
    // dùng Tailwind/Daisy qua CDN và ảnh S3. Giữ CSP thì local đẹp, preview trắng.
    for (const name of PREVIEW_DOC_HEADERS) {
      res.removeHeader(name);
    }

    if (reqIsHead(res)) {
      upRes.resume();
      res.end();
      return;
    }

    if (!rewriteKind) {
      await pipeUpstream(upRes, res);
      return;
    }

    const raw = await readUpstreamBody(upRes);
    const text = raw.toString('utf8');
    const rewritten =
      rewriteKind === 'html'
        ? rewriteHtmlBody(text, slug, hostPort)
        : rewriteKind === 'css'
          ? rewriteCssBody(text, slug, hostPort)
          : rewriteJsBody(text, slug);
    const out = Buffer.from(rewritten, 'utf8');
    res.setHeader('content-length', out.byteLength);
    res.end(out);
  }
}

/** Phần path sau `/playground/proxy/:slug`. */
export function restPathAfterSlug(req: Request, slug: string): string {
  const pathOnly = (req.originalUrl || req.url || '').split('?')[0] ?? '';
  const markers = [
    `/playground/proxy/${slug}/`,
    `/playground/proxy/${encodeURIComponent(slug)}/`,
  ];
  for (const marker of markers) {
    const idx = pathOnly.toLowerCase().indexOf(marker.toLowerCase());
    if (idx >= 0) {
      return pathOnly.slice(idx + marker.length);
    }
  }
  // Exact `/playground/proxy/:slug` or trailing slash only → upstream `/`
  return '';
}

const PREVIEW_DOC_HEADERS = [
  'content-security-policy',
  'content-security-policy-report-only',
  'x-content-security-policy',
  'cross-origin-embedder-policy',
  'cross-origin-opener-policy',
];

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
]);

function stripHopByHop(
  headers: Record<string, string | string[] | undefined>,
): Record<string, string | string[] | undefined> {
  const out: Record<string, string | string[] | undefined> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (HOP_BY_HOP.has(key.toLowerCase())) continue;
    if (key.toLowerCase() === 'accept-encoding') continue;
    out[key] = value;
  }
  return out;
}

function headerValue(value: string | string[] | undefined): string | undefined {
  if (value == null) return undefined;
  return Array.isArray(value) ? value[0] : value;
}

function reqIsHead(res: Response): boolean {
  return res.req?.method === 'HEAD';
}

function readUpstreamBody(upRes: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    upRes.on('data', (chunk: Buffer) => chunks.push(chunk));
    upRes.on('end', () => resolve(Buffer.concat(chunks)));
    upRes.on('error', reject);
  });
}

function pipeUpstream(upRes: IncomingMessage, res: Response): Promise<void> {
  return new Promise((resolve) => {
    upRes.pipe(res);
    upRes.on('end', () => resolve());
    upRes.on('error', () => resolve());
  });
}
