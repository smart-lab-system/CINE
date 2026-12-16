import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { rowsOf, session, summary } from '@/lib/session-list.fixtures';
import { BulkBar } from './BulkBar';

afterEach(cleanup);

/**
 * Phiên chưa chấm có rubric + đề bài nhưng thiếu gói test cho bài code KHÔNG vào danh sách "Bắt đầu chấm" (blocker
 * `no-bundle`). Chú thích của nút phải nói đúng điều kiện đó, không chỉ "rubric và đề bài" - hai điều kiện phiên này đã đạt.
 */
describe('BulkBar - Bắt đầu chấm khi chỉ chọn phiên thiếu gói test', () => {
  const noBundle = rowsOf([session({ id: 'a', testBundleMissingCount: 1 })], [summary('a')]);

  it('nút bị tắt và chú thích nhắc gói test', () => {
    render(<BulkBar selected={noBundle} onRequest={vi.fn()} onClear={vi.fn()} />);
    const start = screen.getByRole('button', { name: /Bắt đầu chấm/ });
    expect(start).toHaveAttribute('aria-disabled', 'true');
    expect(start.getAttribute('title')).toMatch(/gói test/i);
  });

  it('bấm vào nút đang tắt không gửi yêu cầu nào', () => {
    const onRequest = vi.fn();
    render(<BulkBar selected={noBundle} onRequest={onRequest} onClear={vi.fn()} />);
    screen.getByRole('button', { name: /Bắt đầu chấm/ }).click();
    expect(onRequest).not.toHaveBeenCalled();
  });
});
