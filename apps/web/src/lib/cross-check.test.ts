import { describe, expect, it } from 'vitest';
import { crossCheckLabel, pendingBlockReason, resolvedChoiceLabel, withDropPrefix } from './cross-check';

describe('lib/cross-check - nhãn trạng thái đối chiếu hai đáp án (đợt 2)', () => {
  it('mỗi trạng thái có một nhãn BẰNG CHỮ; ca không qua đối chiếu (null/undefined) không có nhãn', () => {
    expect(crossCheckLabel('agreed')).toBe('Khớp');
    expect(crossCheckLabel('pending')).toBe('Chờ xác nhận');
    expect(crossCheckLabel('resolved')).toBe('Đã xác nhận');
    expect(crossCheckLabel('not_checked')).toBe('Chưa đối chiếu');
    expect(crossCheckLabel(null)).toBeNull();
    expect(crossCheckLabel(undefined)).toBeNull();
  });

  it('lựa chọn đã ghi ở một ca đã xác nhận được nói thành lời; null thì không nói gì', () => {
    expect(resolvedChoiceLabel('main')).toBe('giữ đáp án chính');
    expect(resolvedChoiceLabel('check')).toBe('chọn đáp án kiểm');
    expect(resolvedChoiceLabel('typed')).toBe('tự nhập');
    expect(resolvedChoiceLabel('dropped')).toBe('đã bỏ ca');
    expect(resolvedChoiceLabel(null)).toBeNull();
  });

  it('lý do chặn duyệt: chỉ có khi còn ca chờ, và nói rõ số ca', () => {
    expect(pendingBlockReason(0)).toBeNull();
    expect(pendingBlockReason(undefined)).toBeNull();
    expect(pendingBlockReason(1)).toBe('Còn 1 ca chờ xác nhận');
    expect(pendingBlockReason(3)).toBe('Còn 3 ca chờ xác nhận');
  });

  it('lý do bỏ ca: ca hệ thống tự bỏ giữ tiền tố "hệ thống", ca giảng viên bỏ khi xác nhận KHÔNG mang tiền tố đó', () => {
    expect(withDropPrefix('Hệ thống đã bỏ ca này: ', 'đề không ràng buộc', null)).toBe('Hệ thống đã bỏ ca này: đề không ràng buộc');
    expect(withDropPrefix('Hệ thống đã bỏ ca này: ', 'đề không ràng buộc', undefined)).toBe('Hệ thống đã bỏ ca này: đề không ràng buộc');
    expect(withDropPrefix('Hệ thống đã bỏ ca này: ', 'Giảng viên bỏ ca này khi xác nhận', 'dropped')).toBe('Giảng viên bỏ ca này khi xác nhận');
  });
});
