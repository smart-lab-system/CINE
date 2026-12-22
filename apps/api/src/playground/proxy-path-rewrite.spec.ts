import {
  rewriteAbsoluteUrl,
  rewriteCssBody,
  rewriteHtmlBody,
  rewriteJsBody,
  rewriteLocationHeader,
  rewriteSetCookieHeader,
  shouldRewriteBody,
} from './proxy-path-rewrite';

describe('proxy-path-rewrite', () => {
  const slug = '22691861-nguyen-gia-bao-16';

  it('prefixes absolute root paths once', () => {
    expect(rewriteAbsoluteUrl(slug, '/Home')).toBe(`/pg/${slug}/Home`);
    expect(rewriteAbsoluteUrl(slug, `/pg/${slug}/Home`)).toBe(`/pg/${slug}/Home`);
    expect(rewriteAbsoluteUrl(slug, '//cdn.example.com/x.js')).toBe('//cdn.example.com/x.js');
    expect(rewriteAbsoluteUrl(slug, 'css/app.css')).toBe('css/app.css');
  });

  it('rewrites local preview absolute URLs', () => {
    expect(rewriteAbsoluteUrl(slug, 'http://127.0.0.1:32771/Home', 32771)).toBe(
      `/pg/${slug}/Home`,
    );
    expect(rewriteAbsoluteUrl(slug, 'http://127.0.0.1:9999/Home', 32771)).toBe(
      'http://127.0.0.1:9999/Home',
    );
  });

  it('rewrites Location header', () => {
    expect(rewriteLocationHeader(slug, '/Home')).toBe(`/pg/${slug}/Home`);
  });

  it('rewrites Set-Cookie Path', () => {
    expect(rewriteSetCookieHeader(slug, 'sid=1; Path=/; HttpOnly')).toBe(
      `sid=1; Path=/pg/${slug}; HttpOnly`,
    );
    expect(rewriteSetCookieHeader(slug, 'sid=1')).toBe(`sid=1; Path=/pg/${slug}`);
  });

  it('rewrites HTML absolute href/src', () => {
    const html = `<a href="/Home">x</a><script src="/js/app.js"></script><img src="//cdn/x.png">`;
    expect(rewriteHtmlBody(html, slug)).toBe(
      `<a href="/pg/${slug}/Home?pg=1">x</a><script src="/pg/${slug}/js/app.js?pg=1"></script><img src="//cdn/x.png">`,
    );
  });

  it('rewrites CSS url()', () => {
    expect(rewriteCssBody(`body{background:url("/img/bg.png")}`, slug)).toBe(
      `body{background:url("/pg/${slug}/img/bg.png")}`,
    );
  });


  it('detects rewritable content types', () => {
    expect(shouldRewriteBody('text/html; charset=utf-8')).toBe('html');
    expect(shouldRewriteBody('text/css')).toBe('css');
    expect(shouldRewriteBody('application/javascript')).toBe('js');
    expect(shouldRewriteBody('image/png')).toBeNull();
  });

  it('rewrites React Router default basename in JS', () => {
    const js = `function sv(l){let{basename:i="/",children:u}=l`;
    expect(rewriteJsBody(js, slug)).toBe(
      `function sv(l){let{basename:i="/pg/${slug}",children:u}=l`,
    );
  });

  it('rewrites basename property and asset strings, leaves routes', () => {
    const js = `createBrowserRouter(routes,{basename:"/"});import("/assets/page.js");fetch("/Home")`;
    expect(rewriteJsBody(js, slug)).toBe(
      `createBrowserRouter(routes,{basename:"/pg/${slug}"});import("/pg/${slug}/assets/page.js");fetch("/Home")`,
    );
  });

  it('rewrites srcset and css @import', () => {
    expect(rewriteHtmlBody(`<img srcset="/img/a.png 1x, /img/b.png 2x">`, slug)).toBe(
      `<img srcset="/pg/${slug}/img/a.png?pg=1 1x, /pg/${slug}/img/b.png?pg=1 2x">`,
    );
    expect(rewriteCssBody(`@import "/css/extra.css";`, slug)).toBe(
      `@import "/pg/${slug}/css/extra.css";`,
    );
  });
});
