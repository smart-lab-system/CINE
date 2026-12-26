import { describe, expect, it } from 'vitest';
import { previewRequestHeaderValue, stripSessionCookies } from './preview-request-headers';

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

  it('không xoá nhầm cookie có tên chỉ chứa một phần tên phiên', () => {
    expect(stripSessionCookies('access_token_v2=1; xaccount=2; refresh=3')).toBe(
      'access_token_v2=1; xaccount=2; refresh=3',
    );
  });
});

describe('previewRequestHeaderValue', () => {
  it('bỏ Authorization ở mọi kiểu viết hoa', () => {
    expect(previewRequestHeaderValue('Authorization', 'Bearer abc')).toBeNull();
    expect(previewRequestHeaderValue('authorization', 'Bearer abc')).toBeNull();
  });

  it('giữ header khác nguyên văn', () => {
    expect(previewRequestHeaderValue('content-type', 'text/plain')).toBe('text/plain');
    expect(previewRequestHeaderValue('accept', '*/*')).toBe('*/*');
  });

  it('lọc Cookie; bỏ hẳn header nếu chỉ còn cookie phiên', () => {
    expect(previewRequestHeaderValue('Cookie', 'access_token=a; sv=1')).toBe('sv=1');
    expect(previewRequestHeaderValue('cookie', 'access_token=a; refresh_token=b')).toBeNull();
  });
});
