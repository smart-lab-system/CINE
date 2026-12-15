import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Global HTTP rate-limit guard powered by `@nestjs/throttler`.
 * Bypasses non-HTTP contexts (e.g. Socket.IO WebSocket gateways, which manage their own rate limits)
 * and resolves the real client IP behind reverse proxies (Railway / Nginx / Cloudflare).
 */
@Injectable()
export class HttpThrottlerGuard extends ThrottlerGuard {
  override async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') {
      return true;
    }
    return super.canActivate(context);
  }

  protected override async getTracker(req: Record<string, any>): Promise<string> {
    if (Array.isArray(req.ips) && req.ips.length > 0) {
      return String(req.ips[0]);
    }
    if (typeof req.ip === 'string' && req.ip.length > 0) {
      return req.ip;
    }
    return String(req.socket?.remoteAddress ?? 'unknown');
  }
}
