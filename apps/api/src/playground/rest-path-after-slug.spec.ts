import type { Request } from 'express';
import { restPathAfterSlug } from './playground-proxy.controller';

function req(originalUrl: string): Request {
  return { originalUrl, url: originalUrl } as Request;
}

describe('restPathAfterSlug', () => {
  const slug = '22691861-nguyen-gia-bao-19';

  it('returns empty at slug root', () => {
    expect(restPathAfterSlug(req(`/playground/proxy/${slug}`), slug)).toBe('');
    expect(restPathAfterSlug(req(`/playground/proxy/${slug}/`), slug)).toBe('');
  });

  it('returns nested asset path', () => {
    expect(
      restPathAfterSlug(req(`/playground/proxy/${slug}/assets/index.js`), slug),
    ).toBe('assets/index.js');
    expect(restPathAfterSlug(req(`/playground/proxy/${slug}/Home`), slug)).toBe('Home');
  });
});
