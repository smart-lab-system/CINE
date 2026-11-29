import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { GradingInProgressAlert } from './GradingInProgressAlert';

describe('GradingInProgressAlert', () => {
  it('hiện liên kết "Mở phiên để chấm lại" tới đúng phiên khi có sessionId, không thêm nút bấm', () => {
    const started = new Date(Date.now() - 45 * 60_000).toISOString();
    render(<GradingInProgressAlert gradingTriggeredAt={started} status="ai_grading" sessionId="s1" />);

    const link = screen.getByRole('link', { name: 'Mở phiên để chấm lại' });
    expect(link).toHaveAttribute('href', '/teacher/grading?sessionId=s1');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('không hiện liên kết vỡ khi thiếu hoặc rỗng sessionId', () => {
    const { rerender } = render(<GradingInProgressAlert status="ai_grading" />);
    expect(screen.queryByRole('link', { name: 'Mở phiên để chấm lại' })).not.toBeInTheDocument();

    rerender(<GradingInProgressAlert status="ai_grading" sessionId="" />);
    expect(screen.queryByRole('link', { name: 'Mở phiên để chấm lại' })).not.toBeInTheDocument();
  });

  it('từ 1 giờ trở lên không hiện giây trong banner', () => {
    const started = new Date(Date.now() - (2 * 3600_000 + 15 * 60_000 + 30_000)).toISOString();
    render(<GradingInProgressAlert gradingTriggeredAt={started} status="ai_grading" sessionId="s1" />);

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toMatch(/2 giờ 15 phút/);
    expect(alert.textContent).not.toMatch(/giây/);
  });
});
