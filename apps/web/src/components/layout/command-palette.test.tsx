import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { CommandPalette } from './command-palette';

const push = vi.fn();
const useSessionOverviewMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
}));

vi.mock('@/hooks/useDebouncedValue', () => ({
  useDebouncedValue: <T,>(value: T) => value,
}));

vi.mock('@/hooks/useSubmissionOverview', () => ({
  useSessionOverview: (...args: unknown[]) => useSessionOverviewMock(...args),
}));

afterEach(() => {
  cleanup();
  push.mockReset();
  useSessionOverviewMock.mockReset();
});

describe('CommandPalette', () => {
  it('opens via Ctrl+K and navigates to teacher route on selection', async () => {
    useSessionOverviewMock.mockReturnValue({ data: [], isFetching: false });
    render(<CommandPalette role="teacher" />);

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });

    const item = await screen.findByText('Tạo phiên thi mới');
    fireEvent.click(item);

    expect(push).toHaveBeenCalledWith('/teacher/exam-sessions/new');
  });

  it('queries student overview when teacher types >= 2 characters and navigates to submission session', async () => {
    useSessionOverviewMock.mockImplementation((student: string, enabled: boolean) => {
      if (!enabled) return { data: undefined, isFetching: false };
      return {
        isFetching: false,
        data: [
          {
            id: 'ses-1',
            code: 'CTDL-2026-02',
            name: 'Thực hành CTDL',
            className: 'DHKHMT19B',
            attendedNoSubmissionCount: 0,
            invalidFileCount: 0,
            archiveIssueCount: 0,
            matchedStudents: [{ mssv: '22641021', name: 'Nguyễn Minh Khang' }],
          },
        ],
      };
    });

    render(<CommandPalette role="teacher" />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Mở tìm kiếm nhanh MSSV, phiên thi và trang' }),
    );

    const input = await screen.findByPlaceholderText(/Nhập MSSV/i);
    fireEvent.change(input, { target: { value: '22641021' } });

    await waitFor(() => {
      expect(useSessionOverviewMock).toHaveBeenLastCalledWith('22641021', true);
    });

    const studentItem = await screen.findByText('Nguyễn Minh Khang');
    fireEvent.click(studentItem);

    expect(push).toHaveBeenCalledWith('/teacher/submissions/ses-1');
  });

  it('does not query student overview for admin role', async () => {
    useSessionOverviewMock.mockReturnValue({ data: undefined, isFetching: false });
    render(<CommandPalette role="admin" />);

    fireEvent.click(screen.getByRole('button', { name: 'Mở tìm kiếm nhanh trang quản trị' }));
    const input = await screen.findByPlaceholderText(/Nhập tên trang quản trị/i);
    fireEvent.change(input, { target: { value: 'Giảng viên' } });

    expect(useSessionOverviewMock).toHaveBeenLastCalledWith('Giảng viên', false);
  });
});
