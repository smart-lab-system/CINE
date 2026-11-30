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

  it('matches accented Vietnamese student names when typing without diacritics', async () => {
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
    fireEvent.change(input, { target: { value: 'nguyen khang' } });

    await waitFor(() => {
      expect(useSessionOverviewMock).toHaveBeenLastCalledWith('nguyen khang', true);
    });

    const studentItem = await screen.findByText('Nguyễn Minh Khang');
    fireEvent.click(studentItem);

    expect(push).toHaveBeenCalledWith('/teacher/submissions/ses-1');
  });

  it('keeps student overview query disabled when query has fewer than 2 non-space characters', async () => {
    useSessionOverviewMock.mockReturnValue({ data: undefined, isFetching: false });
    render(<CommandPalette role="teacher" />);

    fireEvent.click(
      screen.getByRole('button', { name: 'Mở tìm kiếm nhanh MSSV, phiên thi và trang' }),
    );
    const input = await screen.findByPlaceholderText(/Nhập MSSV/i);

    fireEvent.change(input, { target: { value: 'a' } });
    expect(useSessionOverviewMock).toHaveBeenLastCalledWith('a', false);

    fireEvent.change(input, { target: { value: '   ' } });
    expect(useSessionOverviewMock).toHaveBeenLastCalledWith('', false);
  });

  it('resets query when closed via Ctrl+K toggle or Escape', async () => {
    useSessionOverviewMock.mockReturnValue({ data: [], isFetching: false });
    render(<CommandPalette role="teacher" />);

    // Open and type
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const input = await screen.findByPlaceholderText(/Nhập MSSV/i);
    fireEvent.change(input, { target: { value: '22641021' } });
    expect(input).toHaveValue('22641021');

    // Close via Ctrl+K toggle -> should reset query
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    await waitFor(() => {
      expect(screen.queryByPlaceholderText(/Nhập MSSV/i)).not.toBeInTheDocument();
    });

    // Re-open -> input must be empty
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const reopenedInput = await screen.findByPlaceholderText(/Nhập MSSV/i);
    expect(reopenedInput).toHaveValue('');

    // Type again and close via Escape
    fireEvent.change(reopenedInput, { target: { value: 'CTDL' } });
    fireEvent.keyDown(reopenedInput, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByPlaceholderText(/Nhập MSSV/i)).not.toBeInTheDocument();
    });
    expect(useSessionOverviewMock).toHaveBeenLastCalledWith('', false);
  });

  it('does not query student overview for admin role and filters Vietnamese nav without diacritics', async () => {
    useSessionOverviewMock.mockReturnValue({ data: undefined, isFetching: false });
    render(<CommandPalette role="admin" />);

    fireEvent.click(screen.getByRole('button', { name: 'Mở tìm kiếm nhanh trang quản trị' }));
    const input = await screen.findByPlaceholderText(/Nhập tên trang quản trị/i);
    fireEvent.change(input, { target: { value: 'giang vien' } });

    expect(useSessionOverviewMock).toHaveBeenLastCalledWith('giang vien', false);
    expect(await screen.findByText('Giảng viên')).toBeInTheDocument();
  });
});
