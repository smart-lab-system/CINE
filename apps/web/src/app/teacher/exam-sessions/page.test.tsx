import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { toast } from 'sonner';
import { TEACHER_GAP_MINUTES } from '@/lib/exam-calendar';
import { mockMatchMedia } from '@/test-utils/match-media';
import ExamSessionsListPage from './page';

const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const useExamSessionsMock = vi.fn();
const useExamSessionsInRangeMock = vi.fn();

vi.mock('@/hooks/useExamSession', () => ({
  useExamSessions: (...args: unknown[]) => useExamSessionsMock(...args),
  useExamSessionsInRange: (...args: unknown[]) => useExamSessionsInRangeMock(...args),
}));

const useTeachingClassesMock = vi.fn();

vi.mock('@/hooks/useTeaching', () => ({
  useTeachingClasses: () => useTeachingClassesMock(),
}));

const useSemesterFilterMock = vi.fn();
const setSemesterName = vi.fn();

vi.mock('@/hooks/useSemesterFilter', async () => {
  const actual = await vi.importActual<typeof import('@/hooks/useSemesterFilter')>(
    '@/hooks/useSemesterFilter',
  );
  return {
    ...actual,
    useSemesterFilter: (...args: unknown[]) => useSemesterFilterMock(...args),
  };
});

const CURRENT_SEMESTER = 'Học kỳ 1 2026-2027';
const OLD_SEMESTER = 'Học kỳ 2 2025-2026';

function semesterState(semesterName: string | null) {
  return { semesterName, setSemesterName };
}

function session(overrides: Record<string, unknown> = {}) {
  return {
    id: 's1',
    name: 'Giữa kỳ Lập trình Web',
    code: 'ABC123',
    courseName: 'Lập trình Web',
    className: 'CTDL001',
    nominalClassCode: 'D21CQCN01',
    roomName: 'Phòng máy 1',
    roomCode: 'A101',
    examType: 'GK',
    startTime: new Date(Date.now() - 60_000).toISOString(),
    endTime: new Date(Date.now() + 3_600_000).toISOString(),
    startPeriod: 1,
    endPeriod: 3,
    durationMinutes: 90,
    status: 'active',
    semesterName: CURRENT_SEMESTER,
    ...overrides,
  };
}

beforeEach(() => {
  push.mockReset();
  setSemesterName.mockReset();
  vi.mocked(toast.success).mockReset();
  vi.mocked(toast.error).mockReset();
  useSemesterFilterMock.mockReset();
  useSemesterFilterMock.mockReturnValue(semesterState(CURRENT_SEMESTER));
  useTeachingClassesMock.mockReset();
  useTeachingClassesMock.mockReturnValue({
    data: [{ id: 'k1', name: 'Nhóm 01', courseName: 'CTDL&GT', studentCount: 30 }],
  });
  useExamSessionsMock.mockReset();
  useExamSessionsMock.mockReturnValue({
    data: { items: [session()], total: 1, semesterNames: [CURRENT_SEMESTER] },
    error: null,
    isLoading: false,
    refetch: vi.fn(),
  });
  useExamSessionsInRangeMock.mockReset();
  useExamSessionsInRangeMock.mockReturnValue({
    data: { items: [], total: 0, semesterNames: [] },
    error: null,
    isLoading: false,
    refetch: vi.fn(),
  });
  window.localStorage.clear();
});

describe('ExamSessionsListPage - T1-LIST-01..08', () => {
  it('T1-LIST-01: thanh lọc trạng thái một hàng dạng tablist, không có KPI trùng lặp, bấm tab lọc đúng và reset trang 1', () => {
    render(<ExamSessionsListPage />);

    const tablist = screen.getByRole('tablist', { name: 'Lọc theo trạng thái' });
    expect(tablist).toBeInTheDocument();
    const allTab = within(tablist).getByRole('tab', { name: 'Tất cả' });
    expect(allTab).toHaveAttribute('aria-selected', 'true');

    const completedTab = within(tablist).getByRole('tab', { name: 'Đã kết thúc' });
    fireEvent.click(completedTab);

    expect(completedTab).toHaveAttribute('aria-selected', 'true');
    expect(allTab).toHaveAttribute('aria-selected', 'false');
    expect(useExamSessionsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'completed', page: 1 }),
    );
    expect(screen.getByTestId('clear-filters-toolbar')).toBeInTheDocument();
  });

  it('T1-LIST-02: tìm kiếm debounce 300ms, không gửi chuỗi rỗng và reset về trang 1', async () => {
    render(<ExamSessionsListPage />);

    expect(useExamSessionsMock).toHaveBeenCalledWith(
      expect.objectContaining({ search: undefined }),
    );

    fireEvent.change(screen.getByRole('textbox', { name: 'Tìm kiếm phiên thi' }), {
      target: { value: 'giữa kỳ' },
    });

    await waitFor(() =>
      expect(useExamSessionsMock).toHaveBeenCalledWith(
        expect.objectContaining({ search: 'giữa kỳ', page: 1 }),
      ),
    );
  });

  it('T1-LIST-03: ẩn lọc lớp khi <= 1 lớp, hiện khi >= 2 lớp, giữ ổn định danh sách học kỳ khi đang refetch', () => {
    const { rerender } = render(<ExamSessionsListPage />);
    expect(screen.queryByRole('combobox', { name: 'Lọc theo lớp' })).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Lọc theo học kỳ' })).toBeInTheDocument();

    useTeachingClassesMock.mockReturnValue({
      data: [
        { id: 'k1', name: 'Nhóm 01', courseName: 'CTDL&GT', studentCount: 30 },
        { id: 'k2', name: 'Nhóm 02', courseName: 'CTDL&GT', studentCount: 28 },
      ],
    });
    useExamSessionsMock.mockReturnValue({
      data: {
        items: [session()],
        total: 2,
        semesterNames: [CURRENT_SEMESTER, OLD_SEMESTER],
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    rerender(<ExamSessionsListPage />);

    expect(useExamSessionsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ classId: undefined }),
    );
    fireEvent.click(screen.getByRole('combobox', { name: 'Lọc theo lớp' }));
    fireEvent.click(screen.getByRole('option', { name: 'Nhóm 02' }));
    expect(useExamSessionsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ classId: 'k2', page: 1 }),
    );

    // Giả lập trạng thái refetch khi data tạm undefined: dropdown học kỳ vẫn giữ OLD_SEMESTER.
    useExamSessionsMock.mockReturnValue({
      data: undefined,
      isLoading: true,
      error: null,
      refetch: vi.fn(),
    });
    rerender(<ExamSessionsListPage />);

    fireEvent.click(screen.getByRole('combobox', { name: 'Lọc theo học kỳ' }));
    fireEvent.click(screen.getByRole('option', { name: OLD_SEMESTER }));
    expect(setSemesterName).toHaveBeenCalledWith(OLD_SEMESTER);
  });

  it('T1-LIST-04: phân trang và chọn pageSize (5/10/20, mặc định 10) reset về trang 1', () => {
    useExamSessionsMock.mockReturnValue({
      data: { items: [session()], total: 25, semesterNames: [CURRENT_SEMESTER] },
      error: null,
      isLoading: false,
      refetch: vi.fn(),
    });
    render(<ExamSessionsListPage />);

    expect(useExamSessionsMock).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, pageSize: 10 }),
    );
    expect(screen.getByText('Hiển thị 1–10 / 25 phiên thi')).toBeInTheDocument();
    expect(screen.getByText('Trang 1 / 3')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Sau' }));
    expect(useExamSessionsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 2, pageSize: 10 }),
    );
    expect(screen.getByText('Hiển thị 11–20 / 25 phiên thi')).toBeInTheDocument();

    const pageSizeSelect = screen.getByRole('combobox', { name: 'Số phiên mỗi trang' });
    fireEvent.change(pageSizeSelect, { target: { value: '20' } });
    expect(useExamSessionsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 1, pageSize: 20 }),
    );
    expect(screen.getByText('Hiển thị 1–20 / 25 phiên thi')).toBeInTheDocument();
    expect(screen.getByText('Trang 1 / 2')).toBeInTheDocument();

    fireEvent.change(pageSizeSelect, { target: { value: '5' } });
    expect(useExamSessionsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 1, pageSize: 5 }),
    );
    expect(screen.getByText('Trang 1 / 5')).toBeInTheDocument();
  });

  it('T1-LIST-05: phân biệt đủ 3 câu chuyện trạng thái rỗng (bộ lọc, học kỳ, chưa tạo bao giờ)', () => {
    // 1. Học kỳ = null, không lọc -> Chưa có phiên thi nào
    useSemesterFilterMock.mockReturnValue(semesterState(null));
    useExamSessionsMock.mockReturnValue({
      data: { items: [], total: 0 },
      error: null,
      isLoading: false,
      refetch: vi.fn(),
    });
    const { rerender } = render(<ExamSessionsListPage />);
    expect(screen.getByText('Chưa có phiên thi nào')).toBeInTheDocument();
    expect(screen.queryByTestId('clear-filters-empty')).not.toBeInTheDocument();

    // 2. Bật bộ lọc -> Không tìm thấy phiên thi phù hợp + Xóa bộ lọc
    fireEvent.click(screen.getByRole('combobox', { name: 'Lọc theo loại kỳ thi' }));
    fireEvent.click(screen.getByRole('option', { name: 'Cuối kỳ' }));
    rerender(<ExamSessionsListPage />);
    expect(screen.getByText('Không tìm thấy phiên thi phù hợp')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('clear-filters-empty'));
    expect(useExamSessionsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        search: undefined,
        status: undefined,
        examType: undefined,
        classId: undefined,
        page: 1,
      }),
    );
    expect(setSemesterName).not.toHaveBeenCalled();

    // 3. Chọn học kỳ cụ thể nhưng kỳ rỗng -> Không có phiên thi nào trong học kỳ này
    useSemesterFilterMock.mockReturnValue(semesterState(CURRENT_SEMESTER));
    rerender(<ExamSessionsListPage />);
    expect(screen.getByText('Không có phiên thi nào trong học kỳ này')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Xem tất cả học kỳ' }));
    expect(setSemesterName).toHaveBeenCalledWith(null);
  });

  it('T1-LIST-06: hiển thị lỗi API và nút Thử lại hoạt động ở cả chế độ Bảng và Lịch tuần', () => {
    const refetchTable = vi.fn();
    const refetchCalendar = vi.fn();
    useExamSessionsMock.mockReturnValue({
      data: undefined,
      error: new Error('Server 500'),
      isLoading: false,
      refetch: refetchTable,
    });
    useExamSessionsInRangeMock.mockReturnValue({
      data: undefined,
      error: new Error('Calendar 500'),
      isLoading: false,
      refetch: refetchCalendar,
    });

    render(<ExamSessionsListPage />);
    expect(screen.getByText(/Không tải được danh sách phiên thi/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(refetchTable).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Lịch tuần' }));
    expect(screen.getByText(/Không tải được lịch phiên thi/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(refetchCalendar).toHaveBeenCalledTimes(1);
  });

  it('T1-LIST-07: sao chép mã an toàn (thành công và fallback khi thiếu navigator.clipboard trên HTTP LAN)', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const originalClipboard = navigator.clipboard;

    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    try {
      render(<ExamSessionsListPage />);
      fireEvent.click(screen.getByRole('button', { name: /Sao chép mã phiên thi ABC123/ }));
      await waitFor(() => expect(writeText).toHaveBeenCalledWith('ABC123'));
      expect(toast.success).toHaveBeenCalledWith('Đã sao chép mã "ABC123"');

      // Fallback khi navigator.clipboard === undefined (HTTP LAN)
      Object.defineProperty(navigator, 'clipboard', {
        value: undefined,
        configurable: true,
      });
      fireEvent.click(screen.getByRole('button', { name: /Sao chép mã phiên thi ABC123/ }));
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          'Không sao chép được - hãy đọc mã trực tiếp cho sinh viên.',
        ),
      );
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        value: originalClipboard,
        configurable: true,
      });
    }
  });

  it('T1-LIST-08: stopPropagation trên sao chép mã & thao tác, điều hướng dòng thông minh, và highlight Vận hành khi active/collecting', () => {
    useExamSessionsMock.mockReturnValue({
      data: {
        items: [
          session({
            id: 'live-1',
            name: 'Phiên đang thi',
            status: 'active',
            startTime: new Date(Date.now() + 10 * 60_000).toISOString(),
          }),
          session({
            id: 'collect-1',
            name: 'Phiên đang thu bài',
            code: 'COL456',
            status: 'collecting',
            startTime: new Date(Date.now() - 30 * 60_000).toISOString(),
          }),
          session({
            id: 'sched-1',
            name: 'Phiên sắp tới',
            code: 'XYZ789',
            status: 'scheduled',
            startTime: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
          }),
        ],
        total: 3,
        semesterNames: [CURRENT_SEMESTER],
      },
      error: null,
      isLoading: false,
      refetch: vi.fn(),
    });

    render(<ExamSessionsListPage />);

    // Subtitle hiển thị lớp, mã phòng, tiết và thời lượng
    expect(screen.getAllByText('CTDL001 - D21CQCN01')[0]).toBeInTheDocument();
    expect(screen.getAllByText('A101')[0]).toBeInTheDocument();
    expect(screen.getAllByText('Tiết 1–3 (90p)')[0]).toBeInTheDocument();
    expect(screen.queryByText('Phòng máy 1')).not.toBeInTheDocument();

    // Bấm sao chép mã hoặc Thiết lập không trigger router.push
    fireEvent.click(screen.getByRole('button', { name: /Sao chép mã phiên thi ABC123/ }));
    const setupLinks = screen.getAllByRole('link', { name: 'Thiết lập' });
    setupLinks[0].addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(setupLinks[0]);
    expect(push).not.toHaveBeenCalled();

    // Highlight Vận hành cho phiên active và collecting, không highlight cho phiên scheduled
    const operateLinks = screen.getAllByRole('link', { name: 'Vận hành' });
    expect(operateLinks[0].className).toContain('bg-accent-strong');
    expect(operateLinks[1].className).toContain('bg-accent-strong');
    expect(operateLinks[2].className).not.toContain('bg-accent-strong');

    // Click dòng sát giờ -> /exam-sessions/:id; dòng còn > 30p -> /teacher/exam-sessions/:id
    fireEvent.click(screen.getByText('Phiên đang thi'));
    expect(push).toHaveBeenCalledWith('/exam-sessions/live-1');

    fireEvent.click(screen.getByText('Phiên sắp tới'));
    expect(push).toHaveBeenCalledWith('/teacher/exam-sessions/sched-1');
  });

  it('sends the selected semester to the API, and omits it for "tất cả học kỳ"', () => {
    render(<ExamSessionsListPage />);
    expect(useExamSessionsMock).toHaveBeenCalledWith(
      expect.objectContaining({ semesterName: CURRENT_SEMESTER }),
    );

    useSemesterFilterMock.mockReturnValue(semesterState(null));
    render(<ExamSessionsListPage />);
    expect(useExamSessionsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ semesterName: undefined }),
    );
  });

  it('"Xóa bộ lọc" trả cả bộ lọc LỚP về mặc định', () => {
    useTeachingClassesMock.mockReturnValue({
      data: [
        { id: 'k1', name: 'Nhóm 01', courseName: 'CTDL&GT', studentCount: 30 },
        { id: 'k2', name: 'Nhóm 02', courseName: 'CTDL&GT', studentCount: 28 },
      ],
    });
    useExamSessionsMock.mockReturnValue({
      data: { items: [], total: 0, semesterNames: [CURRENT_SEMESTER] },
      error: null,
      isLoading: false,
      refetch: vi.fn(),
    });
    render(<ExamSessionsListPage />);

    fireEvent.click(screen.getByRole('combobox', { name: 'Lọc theo lớp' }));
    fireEvent.click(screen.getByRole('option', { name: 'Nhóm 02' }));
    expect(useExamSessionsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ classId: 'k2' }),
    );

    fireEvent.click(screen.getByTestId('clear-filters-toolbar'));
    expect(useExamSessionsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ classId: undefined, page: 1 }),
    );
  });

  it('có nút Bộ lọc trên mobile với aria-expanded, aria-controls và đếm số bộ lọc phụ đang bật', () => {
    render(<ExamSessionsListPage />);
    const toggle = screen.getByRole('button', { name: /^Bộ lọc/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls', 'exam-sessions-extra-filters');
    expect(toggle).toHaveTextContent('Bộ lọc');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(screen.getByRole('combobox', { name: 'Lọc theo loại kỳ thi' }));
    fireEvent.click(screen.getByRole('option', { name: 'Cuối kỳ' }));
    expect(toggle).toHaveTextContent('Bộ lọc (1)');
  });
});

describe('ExamSessionsListPage - T1-LIST-09 & T1-LIST-10 (Lịch tuần & Mobile)', () => {
  function switchToCalendar() {
    render(<ExamSessionsListPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Lịch tuần' }));
  }

  it('T1-LIST-09: bật chế độ Lịch tuần gửi khoảng đúng 7 ngày, chỉ chạy khi bật, đổi tuần đúng 7 ngày và hiện banner cảnh báo giãn cách', async () => {
    const day = new Date();
    day.setHours(8, 0, 0, 0);
    const at = (h: number, m: number) => {
      const d = new Date(day);
      d.setHours(h, m, 0, 0);
      return d.toISOString();
    };

    useExamSessionsInRangeMock.mockReturnValue({
      data: {
        items: [
          session({
            id: 'a',
            name: 'Ca đầu',
            status: 'scheduled',
            startTime: at(8, 0),
            endTime: at(10, 0),
          }),
          session({
            id: 'b',
            name: 'Ca sát nút',
            status: 'scheduled',
            startTime: at(10, 3),
            endTime: at(12, 0),
          }),
        ],
        total: 2,
        semesterNames: [],
      },
      error: null,
      isLoading: false,
      refetch: vi.fn(),
    });

    render(<ExamSessionsListPage />);
    expect(useExamSessionsInRangeMock.mock.calls.at(-1)?.[1]).toEqual({ enabled: false });

    fireEvent.click(screen.getByRole('button', { name: 'Lịch tuần' }));
    expect(useExamSessionsInRangeMock.mock.calls.at(-1)?.[1]).toEqual({ enabled: true });

    const call = useExamSessionsInRangeMock.mock.calls.at(-1)?.[0];
    expect(Date.parse(call.to) - Date.parse(call.from)).toBe(7 * 24 * 60 * 60 * 1000);

    // Banner cảnh báo giãn cách ở đầu lịch + cảnh báo ngay trên thẻ
    expect(screen.getByTestId('calendar-gap-warning')).toBeInTheDocument();
    expect(
      screen.getByText(new RegExp(`dưới ${TEACHER_GAP_MINUTES} phút`, 'i')),
    ).toBeInTheDocument();
    expect(await screen.findByText(/Cách phiên trước 3 phút/)).toBeInTheDocument();

    // Đổi tuần sau -> dịch đúng 7 ngày
    const before = call.from;
    fireEvent.click(screen.getByRole('button', { name: 'Tuần sau' }));
    await waitFor(() => {
      const after = useExamSessionsInRangeMock.mock.calls.at(-1)?.[0].from;
      expect(Date.parse(after) - Date.parse(before)).toBe(7 * 24 * 60 * 60 * 1000);
    });
  });

  it('bộ lọc đang bật vẫn đi kèm truy vấn lịch và mỗi thẻ mang nhãn chữ trạng thái', async () => {
    useExamSessionsInRangeMock.mockReturnValue({
      data: { items: [session()], total: 1, semesterNames: [] },
      error: null,
      isLoading: false,
      refetch: vi.fn(),
    });
    switchToCalendar();

    const grid = await screen.findByRole('table');
    expect(within(grid).getByText('Đang thi')).toBeInTheDocument();
    expect(within(grid).getByText('Giữa kỳ Lập trình Web')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('textbox', { name: 'Tìm kiếm phiên thi' }), {
      target: { value: 'giữa kỳ' },
    });
    await waitFor(() => {
      expect(useExamSessionsInRangeMock.mock.calls.at(-1)?.[0].search).toBe('giữa kỳ');
    });
  });

  it('không còn khối chú giải dưới lịch; chip lọc trạng thái mang chấm đúng màu thẻ lịch', () => {
    switchToCalendar();

    expect(screen.queryByTestId('calendar-legend')).not.toBeInTheDocument();
    expect(screen.queryByText('Chú giải:')).not.toBeInTheDocument();

    // Chấm là span tròn trong chip (chip "đang thi" có thêm vòng ping cùng màu); màu lấy từ bảng màu thẻ lịch.
    const dotOf = (label: string) =>
      screen.getByRole('tab', { name: label }).querySelector('span.rounded-full');
    expect(dotOf('Sắp diễn ra')?.className).toContain('text-info-strong');
    expect(dotOf('Chưa đủ điều kiện')?.className).toContain('text-warning-strong');
    expect(dotOf('Đang thi')?.className).toContain('text-success-strong');
    expect(dotOf('Đã kết thúc')?.className).toContain('text-muted-foreground');
    expect(dotOf('Đã huỷ')?.className).toContain('text-muted-foreground');
    expect(dotOf('Nháp')?.className).toContain('border-dashed');
    // Chip không có khung cố định 12.5rem: nhãn và chấm sát nhau.
    expect(screen.getByRole('tab', { name: 'Sắp diễn ra' }).className).not.toContain('w-[12.5rem]');
  });

  it('T1-LIST-10: dưới 820px vẽ danh sách thẻ <ul role="list"> thay cho <table>, còn từ 820px giữ <table>', () => {
    const mm = mockMatchMedia(true);
    try {
      const { container, unmount } = render(<ExamSessionsListPage />);
      expect(container.querySelector('table')).toBeNull();
      expect(screen.getByRole('list')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Thiết lập' })).toHaveAttribute(
        'href',
        '/teacher/exam-sessions/s1',
      );
      expect(screen.getByRole('link', { name: 'Vận hành' })).toHaveAttribute(
        'href',
        '/exam-sessions/s1',
      );
      unmount();

      mm.setMatches(false);
      const wide = render(<ExamSessionsListPage />);
      expect(wide.container.querySelector('table')).not.toBeNull();
    } finally {
      mm.restore();
    }
  });
});
