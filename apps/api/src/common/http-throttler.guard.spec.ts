import type { ExecutionContext } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { HttpThrottlerGuard } from './http-throttler.guard';

describe('HttpThrottlerGuard', () => {
  const makeGuard = () =>
    Object.create(HttpThrottlerGuard.prototype) as HttpThrottlerGuard & {
      getTracker(req: Record<string, unknown>): Promise<string>;
    };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('bypasses non-HTTP execution contexts such as WebSocket gateways', async () => {
    const guard = makeGuard();
    const superSpy = jest.spyOn(ThrottlerGuard.prototype, 'canActivate').mockResolvedValue(false);
    const wsCtx = { getType: () => 'ws' } as unknown as ExecutionContext;

    await expect(guard.canActivate(wsCtx)).resolves.toBe(true);
    expect(superSpy).not.toHaveBeenCalled();
  });

  it('delegates HTTP execution contexts to ThrottlerGuard.canActivate', async () => {
    const guard = makeGuard();
    const superSpy = jest.spyOn(ThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
    const httpCtx = { getType: () => 'http' } as unknown as ExecutionContext;

    await expect(guard.canActivate(httpCtx)).resolves.toBe(true);
    expect(superSpy).toHaveBeenCalledWith(httpCtx);
  });

  it('resolves client tracker from proxied ips first, then req.ip, then socket address', async () => {
    const guard = makeGuard();
    await expect(guard.getTracker({ ips: ['203.0.113.10', '10.0.0.1'], ip: '10.0.0.1' })).resolves.toBe(
      '203.0.113.10',
    );
    await expect(guard.getTracker({ ips: [], ip: '198.51.100.7' })).resolves.toBe('198.51.100.7');
    await expect(guard.getTracker({ socket: { remoteAddress: '127.0.0.1' } })).resolves.toBe('127.0.0.1');
  });
});
