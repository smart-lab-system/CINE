import { previewRequestHeaders, stripSessionCookies } from './preview-request-headers';

describe('stripSessionCookies', () => {
  it('bỏ access_token, refresh_token, account và giữ cookie của app sinh viên', () => {
    expect(
      stripSessionCookies('access_token=a; refresh_token=b; account=c; sv_session=x'),
    ).toBe('sv_session=x');
  });

  it('giữ nguyên giá trị có dấu "=" và thứ tự cookie', () => {
    expect(stripSessionCookies('app=a=b; access_token=t; theme=dark')).toBe('app=a=b; theme=dark');
  });

  it('trả về chuỗi rỗng khi chỉ có cookie phiên', () => {
    expect(stripSessionCookies('access_token=a; refresh_token=b')).toBe('');
  });

  it('chịu được phần rỗng và khoảng trắng thừa', () => {
    expect(stripSessionCookies(';  ;access_token=x;;theme=dark ')).toBe('theme=dark');
  });

  it('không xoá nhầm cookie có tên chỉ chứa một phần tên phiên', () => {
    expect(stripSessionCookies('access_token_v2=1; xaccount=2; refresh=3')).toBe(
      'access_token_v2=1; xaccount=2; refresh=3',
    );
  });

  it('giữ cookie không có dấu "="', () => {
    expect(stripSessionCookies('flag; access_token=t')).toBe('flag');
  });
});

describe('previewRequestHeaders', () => {
  it('bỏ Authorization ở mọi kiểu viết hoa và giữ header khác', () => {
    const out = previewRequestHeaders({
      Authorization: 'Bearer abc',
      'content-type': 'text/plain',
      'x-custom': ['1', '2'],
    });
    expect(out).toEqual({ 'content-type': 'text/plain', 'x-custom': ['1', '2'] });
  });

  it('thay Cookie bằng bản đã lọc, hoặc bỏ hẳn nếu chỉ có cookie phiên', () => {
    expect(previewRequestHeaders({ cookie: 'access_token=a; sv=1' })).toEqual({ cookie: 'sv=1' });
    expect(previewRequestHeaders({ cookie: 'access_token=a; refresh_token=b' })).toEqual({});
  });

  it('xử lý Cookie dạng mảng', () => {
    expect(previewRequestHeaders({ Cookie: ['access_token=a', 'sv=1'] })).toEqual({ Cookie: 'sv=1' });
  });

  it('không đổi object đầu vào', () => {
    const input = { cookie: 'access_token=a; sv=1' };
    previewRequestHeaders(input);
    expect(input).toEqual({ cookie: 'access_token=a; sv=1' });
  });
});
