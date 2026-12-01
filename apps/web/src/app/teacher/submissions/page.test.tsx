import { describe, expect, it, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { SessionOverviewItem } from '@/lib/api/submissions';

const useSessionOverviewMock = vi.fn();
const archiveMutate = vi.fn();
const closeMutate = vi.fn();

vi.mock('@/hooks/useSubmissionOverview', () => ({
  useSessionOverview: (...args: unknown[]) => useSessionOverviewMock(...args),
  useArchiveSession: () => ({ mutate: archiveMutate }),
  useCloseAttention: () => ({ mutate: closeMutate }),
}));

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

import SubmissionsPage from './page';

const HOUR = 3_600_000;

function make(overrides: Partial<SessionOverviewItem> = {}): SessionOverviewItem {
  return {
    id: 'session-1',
    name: 'Thường kỳ #1 — Ngăn xếp & Hàng đợi',
    code: 'TK1',
    courseName: 'Nhập môn CSDL',
    courseCode: null,
    usesAiGrading: true,
    classId: 'class-1',
    className: 'DHKTPM18ATT',
    roomName: 'A3-01',
    examType: 'TK',
    startTime: new Date(Date.now() - 4 * HOUR).toISOString(),
    endTime: new Date(Date.now() - 2 * HOUR).toISOString(),
    status: 'completed',
    rubricId: null,
    rubricVersion: null,
    requiredDeliverableCount: 3,
    expectedCount: 40,
    rosterKnown: true,
    fullySubmittedCount: 40,
    partialCount: 0,
    attendedNoSubmissionCount: 0,
    neverAttendedCount: 0,
    satElsewhereCount: 0,
    matchedStudents: null,
    invalidFileCount: 0,
    archiveIssueCount: 0,
    semesterName: 'Học kỳ 1 2026-2027',
    archivedAt: null,
    attentionClosedAt: null,
    ...overrides,
  };
}

beforeEach(() => {
  useSessionOverviewMock.mockReset();
  archiveMutate.mockReset();
  closeMutate.mockReset();
  useSessionOverviewMock.mockReturnValue({
    data: [make()],
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  });
});

describe('SubmissionsPage - trạng thái tải, lỗi & rỗng (T1-SUBLIST-09)', () => {
  it('hiện skeleton khi đang tải và vẫn giữ ô tìm kiếm', () => {
    useSessionOverviewMock.mockReturnValue({
      data: undefined,
      isLoading: true,
      error: null,
      refetch: vi.fn(),
    });
    render(<SubmissionsPage />);
    expect(screen.getByLabelText('Đang tải danh sách phiên thi')).toBeInTheDocument();
    expect(screen.getByLabelText('Tìm sinh viên theo MSSV hoặc tên')).toBeInTheDocument();
  });

  it('hiện lỗi kèm nút thử lại', () => {
    const refetch = vi.fn();
    useSessionOverviewMock.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: new Error('boom'),
      refetch,
    });
    render(<SubmissionsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(refetch).toHaveBeenCalled();
  });

  it('hiện empty state khi giảng viên chưa có phiên nào', () => {
    useSessionOverviewMock.mockReturnValue({
      data: [],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<SubmissionsPage />);
    expect(screen.getByText('Chưa có phiên thi nào')).toBeInTheDocument();
  });

  it('hiện empty state khi lọc ra 0 kết quả', () => {
    useSessionOverviewMock.mockReturnValue({
      data: [make()],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<SubmissionsPage />);
    fireEvent.click(screen.getByRole('button', { name: /Nghi mất bài/ }));
    expect(screen.getByText('Không có phiên thi nào khớp bộ lọc')).toBeInTheDocument();
  });
});

describe('SubmissionsPage - bố cục Full-Width & RoomFailureBanner (T1-SUBLIST-01, T1-SUBLIST-06)', () => {
  it('không còn cột lọc dọc <aside> và hiển thị thanh lọc ngang 2 hàng cùng bảng đầy đủ', () => {
    const { container } = render(<SubmissionsPage />);
    expect(container.querySelector('aside')).toBeNull();
    expect(screen.getByRole('region', { name: 'Bộ lọc bài thu' })).toBeInTheDocument();
    expect(screen.getByText('Thường kỳ #1 — Ngăn xếp & Hàng đợi')).toBeInTheDocument();
    expect(screen.getByText('40/40')).toBeInTheDocument();
  });

  it('hiện dải cảnh báo phòng khi >= 2 phiên nghi mất bài cùng 1 phòng ở >= 2 lớp', () => {
    useSessionOverviewMock.mockReturnValue({
      data: [
        make({
          id: 'a',
          classId: 'k1',
          className: 'DHKTPM18ATT',
          roomName: 'A3-01',
          attendedNoSubmissionCount: 2,
          fullySubmittedCount: 38,
        }),
        make({
          id: 'b',
          classId: 'k2',
          className: 'DHKTPM18BTT',
          roomName: 'A3-01',
          attendedNoSubmissionCount: 3,
          fullySubmittedCount: 37,
        }),
      ],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<SubmissionsPage />);
    expect(screen.getByText(/đều ở phòng/)).toBeInTheDocument();
  });

  it('KHÔNG hiện dải cảnh báo khi chỉ cùng 1 lớp hoặc khác phòng', () => {
    useSessionOverviewMock.mockReturnValue({
      data: [
        make({
          id: 'a',
          classId: 'k1',
          roomName: 'A3-01',
          attendedNoSubmissionCount: 2,
          fullySubmittedCount: 38,
        }),
        make({
          id: 'b',
          classId: 'k1',
          roomName: 'A3-01',
          attendedNoSubmissionCount: 1,
          fullySubmittedCount: 39,
        }),
      ],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<SubmissionsPage />);
    expect(screen.queryByText(/đều ở phòng/)).not.toBeInTheDocument();
  });
});

describe('SubmissionsPage - điều hướng & tìm kiếm SV xuyên kỳ (T1-SUBLIST-05)', () => {
  it('mỗi phiên link tới trang chi tiết, không kèm ?student=', () => {
    render(<SubmissionsPage />);
    const links = screen
      .getAllByRole('link')
      .map((el) => el.getAttribute('href'))
      .filter((href) => href?.startsWith('/teacher/submissions/'));
    expect(links).toContain('/teacher/submissions/session-1');
    expect(links.every((href) => !href!.includes('student='))).toBe(true);
  });

  it('gõ MSSV thì gọi useSessionOverview(query, true) sau debounce 300ms và link tới ?student=', async () => {
    useSessionOverviewMock.mockImplementation((student?: string) =>
      student
        ? {
            data: [
              make({
                id: 's2',
                name: 'Cuối kỳ',
                matchedStudents: [{ mssv: '21520123', name: 'Nguyễn Văn A' }],
              }),
            ],
            isLoading: false,
            error: null,
            refetch: vi.fn(),
          }
        : {
            data: [
              make({ id: 's1', name: 'Giữa kỳ #2' }),
              make({ id: 's2', name: 'Cuối kỳ' }),
            ],
            isLoading: false,
            error: null,
            refetch: vi.fn(),
          },
    );

    render(<SubmissionsPage />);
    expect(useSessionOverviewMock).toHaveBeenCalledWith(undefined, false);

    fireEvent.change(screen.getByLabelText('Tìm sinh viên theo MSSV hoặc tên'), {
      target: { value: '21520123' },
    });

    await waitFor(() => {
      expect(screen.getByText(/21520123 - Nguyễn Văn A/)).toBeInTheDocument();
    });
    expect(useSessionOverviewMock).toHaveBeenCalledWith('21520123', true);

    const link = screen
      .getAllByRole('link')
      .find((el) => el.getAttribute('href')?.startsWith('/teacher/submissions/s2'));
    expect(link?.getAttribute('href')).toBe('/teacher/submissions/s2?student=21520123');
  });

  it('empty state tìm kiếm có nút Xoá tìm kiếm', async () => {
    useSessionOverviewMock.mockImplementation((student?: string) =>
      student
        ? { data: [], isLoading: false, error: null, refetch: vi.fn() }
        : { data: [make({ id: 's1' })], isLoading: false, error: null, refetch: vi.fn() },
    );

    render(<SubmissionsPage />);
    fireEvent.change(screen.getByLabelText('Tìm sinh viên theo MSSV hoặc tên'), {
      target: { value: 'khongton' },
    });

    await waitFor(() => {
      expect(screen.getByText(/Không có phiên nào của bạn chứa sinh viên này/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Xoá tìm kiếm' }));
    expect(screen.getByLabelText('Tìm sinh viên theo MSSV hoặc tên')).toHaveValue('');
  });
});
