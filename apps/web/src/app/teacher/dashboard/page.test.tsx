import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
    courseCode: null,
    usesAiGrading: true,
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
  it('renders idle LiveActivityBanner when there are 0 live sessions and renders single-row filter tabs', () => {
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
      screen.getByRole('region', { name: 'Hoạt động phiên thi trực tiếp' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Không có hoạt động trực tiếp')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Hiện tại không có hoạt động nào' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Chưa có phiên thi nào đang thu bài, đang diễn ra hoặc sắp mở trong 60 phút tới.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Phiên thi' })).toHaveAttribute(
      'href',
      '/teacher/exam-sessions',
    );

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
    const inbox = screen.getByRole('region', { name: 'Việc cần ưu tiên xử lý' });
    fireEvent.click(screen.getByRole('button', { name: /Sẵn sàng chấm điểm/i }));
    expect(within(inbox).getByText('Ca sẵn sàng chấm CSDL')).toBeInTheDocument();
    expect(within(inbox).queryByText('Xử lý bài thu')).not.toBeInTheDocument();

    // Click "Cần xử lý sự cố" KPI card -> filters inbox to issues
    fireEvent.click(screen.getByRole('button', { name: /Cần xử lý sự cố/i }));
    expect(within(inbox).getByText('Xử lý bài thu')).toBeInTheDocument();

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

  it('resets LiveActivityBanner to the highest-priority session when liveSessions shrinks or swaps IDs and cycles Next/Prev cleanly', () => {
    useCurrentAccountMock.mockReturnValue({
      name: 'Lê Văn C',
      email: 'c@example.com',
      role: 'teacher',
    });

    const initialSessions = [
      makeSession({
        id: 's-1',
        code: 'LIVE-1',
        name: 'Ca thu bài 1',
        status: 'collecting',
        attendedNoSubmissionCount: 3,
      }),
      makeSession({
        id: 's-2',
        code: 'LIVE-2',
        name: 'Ca đang thi 2',
        status: 'active',
        startTime: new Date(Date.now() - 40 * 60 * 1000).toISOString(),
      }),
      makeSession({
        id: 's-3',
        code: 'LIVE-3',
        name: 'Ca đang thi 3',
        status: 'active',
        startTime: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
      }),
    ];

    useSessionOverviewMock.mockReturnValue({
      data: initialSessions,
      isLoading: false,
      isError: false,
      isFetching: false,
      dataUpdatedAt: Date.now(),
      refetch: refetchMock,
    });

    const { rerender } = render(<TeacherDashboardPage />);
    expect(screen.getByRole('heading', { name: 'Ca thu bài 1' })).toBeInTheDocument();

    // Advance to index 2 (Ca đang thi 3)
    fireEvent.click(screen.getByRole('button', { name: 'Phiên trực tiếp tiếp theo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Phiên trực tiếp tiếp theo' }));
    expect(screen.getByRole('heading', { name: 'Ca đang thi 3' })).toBeInTheDocument();

    // Shrink liveSessions from 3 -> 2: should reset cleanly to highest-priority (index 0)
    useSessionOverviewMock.mockReturnValue({
      data: [initialSessions[0], initialSessions[1]],
      isLoading: false,
      isError: false,
      isFetching: false,
      dataUpdatedAt: Date.now(),
      refetch: refetchMock,
    });
    rerender(<TeacherDashboardPage />);
    expect(screen.getByRole('heading', { name: 'Ca thu bài 1' })).toBeInTheDocument();

    // Next/Prev cycle cleanly on the shrunken list
    fireEvent.click(screen.getByRole('button', { name: 'Phiên trực tiếp tiếp theo' }));
    expect(screen.getByRole('heading', { name: 'Ca đang thi 2' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Phiên trực tiếp trước' }));
    expect(screen.getByRole('heading', { name: 'Ca thu bài 1' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Phiên trực tiếp trước' }));
    expect(screen.getByRole('heading', { name: 'Ca đang thi 2' })).toBeInTheDocument();

    // Swap IDs (same length 2, new session IDs) while index 1 is selected: should reset to index 0
    useSessionOverviewMock.mockReturnValue({
      data: [
        makeSession({
          id: 's-new-1',
          code: 'NEW-1',
          name: 'Ca thu bài mới nhất',
          status: 'collecting',
          attendedNoSubmissionCount: 1,
        }),
        makeSession({
          id: 's-new-2',
          code: 'NEW-2',
          name: 'Ca đang thi mới',
          status: 'active',
        }),
      ],
      isLoading: false,
      isError: false,
      isFetching: false,
      dataUpdatedAt: Date.now(),
      refetch: refetchMock,
    });
    rerender(<TeacherDashboardPage />);
    expect(
      screen.getByRole('heading', { name: 'Ca thu bài mới nhất' }),
    ).toBeInTheDocument();
  });

  it('falls back KPI Card 2 to missing_rubric when issueSessionCount is 0 and missingRubricCount > 0', () => {
    useCurrentAccountMock.mockReturnValue({
      name: 'Phạm Thị D',
      email: 'd@example.com',
      role: 'teacher',
    });

    useSessionOverviewMock.mockReturnValue({
      data: [
        makeSession({
          id: 's-no-rubric',
          code: 'NR-301',
          name: 'Ca thiếu Rubric',
          status: 'scheduled',
          startTime: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(),
          endTime: new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString(),
          rubricId: null,
        }),
        makeSession({
          id: 's-ready',
          code: 'RDY-302',
          name: 'Ca đã sẵn sàng',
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

    const attentionCard = screen.getByRole('button', { name: /Cần xử lý sự cố/i });
    expect(attentionCard).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(attentionCard);

    expect(attentionCard).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Gắn Rubric')).toBeInTheDocument();
    expect(screen.queryByText('Chấm điểm')).not.toBeInTheDocument();
  });

  it('hiện tab và dòng Thiếu gói test với liên kết tới màn chấm, thay cho Sẵn sàng chấm', () => {
    useCurrentAccountMock.mockReturnValue({ name: 'Lê Văn G', email: 'g@example.com', role: 'teacher' });
    useSessionOverviewMock.mockReturnValue({
      data: [
        makeSession({
          id: 's-bundle',
          code: 'TB-401',
          name: 'Ca thiếu gói test',
          status: 'completed',
          rubricId: 'rub-1',
          testBundleMissingCount: 1,
        }),
      ],
      isLoading: false,
      isError: false,
      isFetching: false,
      dataUpdatedAt: Date.now(),
      refetch: refetchMock,
    });

    render(<TeacherDashboardPage />);

    expect(screen.getByRole('tab', { name: /Thiếu gói test/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Chuẩn bị gói test/ })).toHaveAttribute(
      'href',
      '/teacher/grading?sessionId=s-bundle',
    );
    expect(screen.getByText('1 bài code chưa có gói test — chưa bắt đầu chấm được', { exact: false })).toBeInTheDocument();
    // Nhãn nút của dòng "Sẵn sàng chấm": phiên này không còn là dòng đó.
    expect(screen.queryByText('Chấm điểm')).not.toBeInTheDocument();
  });

  it('KPI Card 2 rơi về Thiếu gói test khi không có sự cố và không thiếu Rubric', () => {
    useCurrentAccountMock.mockReturnValue({ name: 'Lê Văn H', email: 'h@example.com', role: 'teacher' });
    useSessionOverviewMock.mockReturnValue({
      data: [
        makeSession({ id: 's-bundle', code: 'TB-402', name: 'Ca thiếu gói', status: 'completed', testBundleMissingCount: 2 }),
        makeSession({ id: 's-ready', code: 'RDY-403', name: 'Ca đã sẵn sàng', status: 'completed' }),
      ],
      isLoading: false,
      isError: false,
      isFetching: false,
      dataUpdatedAt: Date.now(),
      refetch: refetchMock,
    });

    render(<TeacherDashboardPage />);

    const attentionCard = screen.getByRole('button', { name: /Cần xử lý sự cố/i });
    expect(attentionCard).toHaveTextContent('1 thiếu gói test');
    fireEvent.click(attentionCard);

    expect(attentionCard).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('tab', { name: /Thiếu gói test/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('paginates PriorityInbox with default 5 items, page navigation, page-size selector, and resets to page 1 on filter change', () => {
    useCurrentAccountMock.mockReturnValue({
      name: 'Hoàng Văn E',
      email: 'e@example.com',
      role: 'teacher',
    });

    const baseTime = Date.now() - 2 * 60 * 60 * 1000;
    const sessions: SessionOverviewItem[] = [
      makeSession({
        id: 'p-issue-1',
        code: 'ISS-01',
        name: 'Phiên sự cố 1',
        status: 'completed',
        attendedNoSubmissionCount: 2,
        rubricId: 'rub-1',
        startTime: new Date(baseTime - 1 * 60 * 1000).toISOString(),
      }),
      ...Array.from({ length: 6 }, (_, index) =>
        makeSession({
          id: `p-ready-${index + 1}`,
          code: `RDY-0${index + 1}`,
          name: `Phiên sẵn sàng ${index + 1}`,
          status: 'completed',
          rubricId: 'rub-1',
          startTime: new Date(baseTime - (index + 2) * 60 * 1000).toISOString(),
        }),
      ),
    ];

    useSessionOverviewMock.mockReturnValue({
      data: sessions,
      isLoading: false,
      isError: false,
      isFetching: false,
      dataUpdatedAt: Date.now(),
      refetch: refetchMock,
    });

    render(<TeacherDashboardPage />);

    const inbox = screen.getByRole('region', { name: 'Việc cần ưu tiên xử lý' });
    const prevButton = within(inbox).getByRole('button', { name: 'Trang trước' });
    const nextButton = within(inbox).getByRole('button', { name: 'Trang sau' });
    const pageSizeSelect = within(inbox).getByRole('combobox', {
      name: 'Số phiên mỗi trang',
    });

    // Initially renders 5 rows on page 1 of 2
    expect(within(inbox).getAllByRole('listitem')).toHaveLength(5);
    expect(within(inbox).getByText('Hiển thị 1–5 / 7 phiên')).toBeInTheDocument();
    expect(within(inbox).getByText('Trang 1 / 2')).toBeInTheDocument();
    expect(prevButton).toBeDisabled();
    expect(nextButton).toBeEnabled();

    // Clicking "Trang sau" renders remaining 2 rows
    fireEvent.click(nextButton);
    expect(within(inbox).getAllByRole('listitem')).toHaveLength(2);
    expect(within(inbox).getByText('Hiển thị 6–7 / 7 phiên')).toBeInTheDocument();
    expect(within(inbox).getByText('Trang 2 / 2')).toBeInTheDocument();
    expect(prevButton).toBeEnabled();
    expect(nextButton).toBeDisabled();

    // Changing page size to 10 resets to page 1 and renders all 7 rows
    fireEvent.change(pageSizeSelect, { target: { value: '10' } });
    expect(within(inbox).getAllByRole('listitem')).toHaveLength(7);
    expect(within(inbox).getByText('Hiển thị 1–7 / 7 phiên')).toBeInTheDocument();
    expect(within(inbox).getByText('Trang 1 / 1')).toBeInTheDocument();
    expect(prevButton).toBeDisabled();
    expect(nextButton).toBeDisabled();

    // Switch back to 5/page, navigate to page 2, then switch filter tab -> resets to page 1
    fireEvent.change(pageSizeSelect, { target: { value: '5' } });
    fireEvent.click(nextButton);
    expect(within(inbox).getByText('Trang 2 / 2')).toBeInTheDocument();

    fireEvent.click(within(inbox).getByRole('tab', { name: /Sẵn sàng chấm/i }));
    expect(within(inbox).getAllByRole('listitem')).toHaveLength(5);
    expect(within(inbox).getByText('Hiển thị 1–5 / 6 phiên')).toBeInTheDocument();
    expect(within(inbox).getByText('Trang 1 / 2')).toBeInTheDocument();
  });

  it('keeps KPI totalSessions and PriorityInbox All count in 1-to-1 parity and renders Khác tab sessions', () => {
    useCurrentAccountMock.mockReturnValue({
      name: 'Võ Thị F',
      email: 'f@example.com',
      role: 'teacher',
    });

    const sessions: SessionOverviewItem[] = [
      makeSession({
        id: 's-issue',
        code: 'ISS-01',
        name: 'Phiên có sự cố',
        status: 'collecting',
        attendedNoSubmissionCount: 1,
        rubricId: 'rub-1',
      }),
      makeSession({
        id: 's-missing',
        code: 'MR-01',
        name: 'Phiên thiếu rubric',
        status: 'scheduled',
        rubricId: null,
      }),
      makeSession({
        id: 's-ready',
        code: 'RDY-01',
        name: 'Phiên sẵn sàng chấm',
        status: 'completed',
        rubricId: 'rub-1',
      }),
      makeSession({
        id: 's-draft',
        code: 'DRF-01',
        name: 'Phiên nháp cuối kỳ',
        status: 'draft',
        rubricId: null,
      }),
      makeSession({
        id: 's-cancelled',
        code: 'CNL-01',
        name: 'Phiên đã hủy',
        status: 'cancelled',
        rubricId: null,
      }),
      makeSession({
        id: 's-missed',
        code: 'MSD-01',
        name: 'Phiên bị bỏ lỡ',
        status: 'missed',
        rubricId: null,
      }),
      makeSession({
        id: 's-sched-ok',
        code: 'SCH-01',
        name: 'Phiên đã lên lịch có rubric',
        status: 'scheduled',
        startTime: new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString(),
        endTime: new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString(),
        rubricId: 'rub-2',
      }),
      makeSession({
        id: 's-archived',
        code: 'ARC-01',
        name: 'Phiên đã lưu trữ',
        status: 'draft',
        archivedAt: '2026-11-30T10:00:00.000Z',
      }),
    ];

    useSessionOverviewMock.mockReturnValue({
      data: sessions,
      isLoading: false,
      isError: false,
      isFetching: false,
      dataUpdatedAt: Date.now(),
      refetch: refetchMock,
    });

    render(<TeacherDashboardPage />);

    // KPI "Phiên thi học kỳ" displays 7 active sessions (excluding archived)
    const totalKpiButton = screen.getByRole('button', { name: /Phiên thi học kỳ/i });
    expect(within(totalKpiButton).getByText('7')).toBeInTheDocument();

    // PriorityInbox "Tất cả" tab matches KPI total 1-to-1 (7)
    const inbox = screen.getByRole('region', { name: 'Việc cần ưu tiên xử lý' });
    const allTab = within(inbox).getByRole('tab', { name: /Tất cả/i });
    expect(within(allTab).getByText('7')).toBeInTheDocument();

    // "Khác" tab displays 4 sessions (draft, cancelled, missed, scheduled-with-rubric)
    const otherTab = within(inbox).getByRole('tab', { name: /Khác/i });
    expect(within(otherTab).getByText('4')).toBeInTheDocument();

    fireEvent.click(otherTab);
    expect(within(inbox).getAllByRole('listitem')).toHaveLength(4);
    expect(within(inbox).getByText('Phiên nháp cuối kỳ')).toBeInTheDocument();
    expect(within(inbox).getByText('Phiên đã hủy')).toBeInTheDocument();
    expect(within(inbox).getByText('Phiên bị bỏ lỡ')).toBeInTheDocument();
    expect(within(inbox).getByText('Phiên đã lên lịch có rubric')).toBeInTheDocument();

    // Clean Vietnamese status badges and CTA links
    expect(within(inbox).getByText('Nháp')).toBeInTheDocument();
    expect(within(inbox).getByText('Đã hủy')).toBeInTheDocument();
    expect(within(inbox).getByText('Bỏ lỡ')).toBeInTheDocument();
    expect(within(inbox).getByText('Đã lên lịch')).toBeInTheDocument();
    expect(within(inbox).getAllByRole('link', { name: /Xem phiên/i })).toHaveLength(4);
  });
});
