import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { SessionOverviewItem } from '@/lib/api/submissions';
import TeacherDashboardPage from './page';

const invalidateQueriesMock = vi.fn();
const refetchMock = vi.fn();
const useSessionOverviewMock = vi.fn();
const useCurrentAccountMock = vi.fn();

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({
    invalidateQueries: invalidateQueriesMock,
  }),
}));

vi.mock('@/hooks/useSubmissionOverview', () => ({
  useSessionOverview: () => useSessionOverviewMock(),
}));

vi.mock('@/hooks/useCurrentAccount', () => ({
  useCurrentAccount: () => useCurrentAccountMock(),
}));

function makeSession(overrides: Partial<SessionOverviewItem> = {}): SessionOverviewItem {
  return {
    id: 'ses-1',
    name: 'Thực hành Lập trình C',
    code: 'LTC-01',
    courseName: 'Lập trình C',
    classId: 'cls-1',
    className: 'DHKHMT19A',
    roomName: 'H3.01',
    examType: 'GK',
    startTime: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
    endTime: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    status: 'completed',
    rubricId: 'rub-1',
    rubricVersion: 1,
    requiredDeliverableCount: 1,
    expectedCount: 40,
    rosterKnown: true,
    fullySubmittedCount: 38,
    partialCount: 0,
    attendedNoSubmissionCount: 0,
    neverAttendedCount: 2,
    satElsewhereCount: 0,
    matchedStudents: null,
    invalidFileCount: 0,
    archiveIssueCount: 0,
    semesterName: 'HK1 2026-2027',
    archivedAt: null,
    attentionClosedAt: null,
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  invalidateQueriesMock.mockReset();
  refetchMock.mockReset();
  useSessionOverviewMock.mockReset();
  useCurrentAccountMock.mockReset();
});

describe('TeacherDashboardPage', () => {
  it('hides LiveActivityBanner when there are 0 live sessions and renders single-row filter tabs', () => {
    useCurrentAccountMock.mockReturnValue({
      name: 'Nguyễn Văn A',
      email: 'a@example.com',
      role: 'teacher',
    });
    useSessionOverviewMock.mockReturnValue({
      data: [
        makeSession({
          id: 's-ready',
          code: 'RDY-101',
          name: 'Kỳ thi giữa kỳ',
          status: 'completed',
          rubricId: 'rub-1',
        }),
      ],
      isLoading: false,
      isError: false,
      isFetching: false,
      dataUpdatedAt: Date.now(),
      refetch: refetchMock,
    });

    render(<TeacherDashboardPage />);

    expect(screen.getByText('Xin chào, Nguyễn Văn A')).toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'Hoạt động phiên thi trực tiếp' }),
    ).not.toBeInTheDocument();

    const filterBar = screen.getByTestId('priority-filter-bar');
    expect(filterBar).toHaveClass('flex-nowrap', 'whitespace-nowrap', 'overflow-x-auto');
  });

  it('renders LiveActivityBanner switcher for >=2 live sessions and supports KPI click filtering', () => {
    useCurrentAccountMock.mockReturnValue({
      name: 'Trần Thị B',
      email: 'b@example.com',
      role: 'teacher',
    });
    const soonStart = new Date(Date.now() + 20 * 60 * 1000).toISOString();
    const soonEnd = new Date(Date.now() + 110 * 60 * 1000).toISOString();

    useSessionOverviewMock.mockReturnValue({
      data: [
        makeSession({
          id: 's-col',
          code: 'COL-201',
          name: 'Ca thu bài CTDL',
          status: 'collecting',
          attendedNoSubmissionCount: 2,
          rubricId: 'rub-1',
        }),
        makeSession({
          id: 's-act',
          code: 'ACT-202',
          name: 'Ca đang thi OOP',
          status: 'active',
          rubricId: null,
        }),
        makeSession({
          id: 's-soon',
          code: 'SOON-203',
          name: 'Ca sắp mở Java',
          status: 'scheduled',
          startTime: soonStart,
          endTime: soonEnd,
          rubricId: 'rub-2',
        }),
        makeSession({
          id: 's-done',
          code: 'DONE-204',
          name: 'Ca sẵn sàng chấm CSDL',
          status: 'completed',
          rubricId: 'rub-3',
        }),
      ],
      isLoading: false,
      isError: false,
      isFetching: false,
      dataUpdatedAt: Date.now(),
      refetch: refetchMock,
    });

    render(<TeacherDashboardPage />);

    // Collecting session is prioritized first
    expect(screen.getByText('Đang hoạt động (3)')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Ca thu bài CTDL' })).toBeInTheDocument();

    // Switch to next live session via button
    fireEvent.click(screen.getByRole('button', { name: 'Phiên trực tiếp tiếp theo' }));
    expect(screen.getByRole('heading', { name: 'Ca đang thi OOP' })).toBeInTheDocument();

    // Click "Sẵn sàng chấm điểm" KPI card -> filters inbox to ready_to_grade
    fireEvent.click(screen.getByRole('button', { name: /Sẵn sàng chấm điểm/i }));
    expect(screen.getByText('Ca sẵn sàng chấm CSDL')).toBeInTheDocument();
    expect(screen.queryByText('Xử lý bài thu')).not.toBeInTheDocument();

    // Click "Cần xử lý sự cố" KPI card -> filters inbox to issues
    fireEvent.click(screen.getByRole('button', { name: /Cần xử lý sự cố/i }));
    expect(screen.getByText('Xử lý bài thu')).toBeInTheDocument();

    // Click refresh button -> invalidates submissions overview query
    fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));
    expect(invalidateQueriesMock).toHaveBeenCalledWith({
      queryKey: ['submissions', 'overview'],
    });
  });

  it('renders empty state when teacher has 0 sessions', () => {
    useCurrentAccountMock.mockReturnValue(null);
    useSessionOverviewMock.mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      isFetching: false,
      dataUpdatedAt: 0,
      refetch: refetchMock,
    });

    render(<TeacherDashboardPage />);

    expect(screen.getByText('Chưa có phiên thi nào')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Tạo phiên thi đầu tiên' }),
    ).toHaveAttribute('href', '/teacher/exam-sessions/new');
  });

  it('renders error state and triggers refetch on retry click', () => {
    useCurrentAccountMock.mockReturnValue(null);
    useSessionOverviewMock.mockReturnValue({
      data: [],
      isLoading: false,
      isError: true,
      isFetching: false,
      dataUpdatedAt: 0,
      refetch: refetchMock,
    });

    render(<TeacherDashboardPage />);

    expect(
      screen.getByText('Không tải được dữ liệu bảng điều khiển'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(refetchMock).toHaveBeenCalledTimes(1);
  });
});
