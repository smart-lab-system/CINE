import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import AdminAiAgentsPage from './page';

afterEach(cleanup);

describe('AdminAiAgentsPage', () => {
  it('hiển thị 4 AI Agent và cho phép đổi model LLM kèm cảnh báo thiếu giá / trùng model', () => {
    render(<AdminAiAgentsPage />);

    expect(screen.getByRole('heading', { name: 'Quản lý AI Agent & Chi tiêu Audit' })).toBeInTheDocument();
    expect(screen.getByText('Investigator Agent')).toBeInTheDocument();
    expect(screen.getByText('Advocate Agent')).toBeInTheDocument();
    expect(screen.getByText('One-Shot Grader')).toBeInTheDocument();
    expect(screen.getByText('Exam Authoring Agent')).toBeInTheDocument();

    const primarySelect = screen.getByLabelText('Model chính của Investigator Agent');
    fireEvent.change(primarySelect, { target: { value: 'qwen3-coder-32b' } });

    expect(
      screen.getByText(/Đã đổi Model chính của Investigator Agent sang qwen3-coder-32b/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Cảnh báo: qwen3-coder-32b chưa khai báo đơn giá/),
    ).toBeInTheDocument();

    // Đổi về trùng với fallback (gpt-4.1-mini)
    fireEvent.change(primarySelect, { target: { value: 'gpt-4.1-mini' } });
    expect(
      screen.getByText(/Model chính và dự phòng đang trùng nhau/),
    ).toBeInTheDocument();
  });

  it('lọc Nhật ký Audit chi tiêu và mở hộp thoại chi tiết payload usage_by_model', () => {
    render(<AdminAiAgentsPage />);

    fireEvent.click(screen.getByRole('tab', { name: /Nhật ký Audit chi tiêu/ }));
    fireEvent.change(screen.getByLabelText('Lọc theo trạng thái audit'), {
      target: { value: 'unpriced' },
    });

    expect(screen.getByText('TK CTDL · RES-2B99A0')).toBeInTheDocument();
    expect(screen.queryByText('GK PTUD Web · RES-81A2C4')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Chi tiết' }));
    expect(screen.getByText('Chi tiết bản ghi Audit AI')).toBeInTheDocument();
    expect(screen.getByText(/computedCostUsd/)).toBeInTheDocument();
  });

  it('cập nhật hạn mức tháng qua modal Cấu hình ngân sách', () => {
    render(<AdminAiAgentsPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Cấu hình ngân sách' }));
    const capInput = screen.getByLabelText('Hạn mức tháng (USD)');
    fireEvent.change(capInput, { target: { value: '500' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));

    expect(screen.getByText('/ $500.00')).toBeInTheDocument();
  });
});
