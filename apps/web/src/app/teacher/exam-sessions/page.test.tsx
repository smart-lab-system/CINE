import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { mockMatchMedia } from '@/test-utils/match-media';
import ExamSessionsListPage from './page';

const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
}));

// QA-reported gap: "Tạo filter cho cả trang quản lý kỳ thi và bài thu" -
// this page previously took only page/pageSize. This page had no test
// coverage at all before (no page.test.tsx existed); mocks the hook
// (CLAUDE.md's frontend rule 1) the same way admin/accounts/page.test.tsx
// does. The debounce (useDebouncedValue) is the REAL hook, not mocked -
// asserted with `waitFor`'s real-timer polling rather than faking timers,
// since nothing else in this codebase fakes timers for this hook either.
const useExamSessionsMock = vi.fn();
// Chế độ LỊCH có truy vấn riêng. Phải mock ở đây dù mặc định trang mở ra ở
// chế độ Bảng: hook của React chạy ở MỌI lượt render bất kể `enabled`, nên
// thiếu nó thì cả file đỏ với "is not a function" - không phải lỗi logic mà
// là lỗi factory mock thiếu một export.
const useExamSessionsInRangeMock = vi.fn();

vi.mock('@/hooks/useExamSession', () => ({
  useExamSessions: (...args: unknown[]) => useExamSessionsMock(...args),
  useExamSessionsInRange: (...args: unknown[]) => useExamSessionsInRangeMock(...args),
}));

// Bộ lọc LỚP đọc danh sách lớp của giảng viên, không đọc các phiên đã
// tải: một lớp chưa từng có phiên thi nào vẫn phải chọn được, nếu không
// thì bộ lọc chỉ trả lời được câu hỏi mà người dùng đã biết đáp án.
const useTeachingClassesMock = vi.fn();

vi.mock('@/hooks/useTeaching', () => ({
  useTeachingClasses: () => useTeachingClassesMock(),
}));

// Bộ lọc học kỳ đọc `useSemesterFilter`. Hook đó không còn gọi API nào -
// học kỳ là một chuỗi trên chính phiên thi từ đợt thu hẹp master data - nên
// mock chỉ cần điều khiển kỳ đang chọn. Danh sách lựa chọn đến từ
// `semesterNames` mà API trả về, KHÔNG suy từ các phiên trên trang: một kỳ
// chỉ có ở trang sau thì vẫn phải chọn được.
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
    status: 'active',
    semesterName: CURRENT_SEMESTER,
    ...overrides,
  };
}

beforeEach(() => {
  push.mockReset();
  setSemesterName.mockReset();
  useSemesterFilterMock.mockReset();
  useSemesterFilterMock.mockReturnValue(semesterState(CURRENT_SEMESTER));
  useTeachingClassesMock.mockReset();
  // Một lớp là mặc định: ô lọc lớp bị ẩn, nên mọi test cũ không đổi hành vi.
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

describe('ExamSessionsListPage - filters', () => {
  it('cột thao tác chỉ còn Thiết lập và Vận hành', () => {
    useExamSessionsMock.mockReturnValue({
      data: {
        items: [session({ status: 'scheduled', rosterFrozen: false })],
        total: 1,
        semesterNames: [CURRENT_SEMESTER],
      },
      error: null,
      isLoading: false,
      refetch: vi.fn(),
    });

    render(<ExamSessionsListPage />);

    expect(screen.getByText('CTDL001 - D21CQCN01')).toBeInTheDocument();
    expect(screen.getByText('A101')).toBeInTheDocument();
    expect(screen.queryByText('Phòng máy 1')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Thiết lập' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Vận hành' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sửa lịch/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Huỷ phiên/ })).not.toBeInTheDocument();
  });

  it('bấm dòng còn hơn 30 phút thì vào thiết lập, đã gần giờ thì vào vận hành', () => {
    const later = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
    useExamSessionsMock.mockReturnValue({
      data: {
        items: [session({ id: 'soon', name: 'Sắp tới', startTime: later })],
        total: 1,
        semesterNames: [CURRENT_SEMESTER],
      },
      error: null,
      isLoading: false,
      refetch: vi.fn(),
    });

    const { unmount } = render(<ExamSessionsListPage />);
    fireEvent.click(screen.getByText('Sắp tới'));
    expect(push).toHaveBeenCalledWith('/teacher/exam-sessions/soon');

    unmount();
    push.mockReset();
    useExamSessionsMock.mockReturnValue({
      data: {
        items: [session({ id: 'now', name: 'Sát giờ', startTime: new Date(Date.now() + 10 * 60_000).toISOString() })],
        total: 1,
        semesterNames: [CURRENT_SEMESTER],
      },
      error: null,
      isLoading: false,
      refetch: vi.fn(),
    });
    render(<ExamSessionsListPage />);
    fireEvent.click(screen.getByText('Sát giờ'));
    expect(push).toHaveBeenCalledWith('/exam-sessions/now');
  });

  it('bấm sao chép mã hoặc nút thao tác không điều hướng cả dòng', () => {
    render(<ExamSessionsListPage />);
    fireEvent.click(screen.getByRole('button', { name: /Sao chép mã phiên thi/ }));
    const setup = screen.getByRole('link', { name: 'Thiết lập' });
    setup.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(setup);
    expect(push).not.toHaveBeenCalled();
  });

  it('calls the hook with the debounced search term, resetting to page 1', async () => {
    render(<ExamSessionsListPage />);

    fireEvent.change(screen.getByRole('textbox', { name: 'Tìm kiếm phiên thi' }), {
      target: { value: 'giữa kỳ' },
    });

    await waitFor(() =>
      expect(useExamSessionsMock).toHaveBeenCalledWith(
        expect.objectContaining({ search: 'giữa kỳ', page: 1 }),
      ),
    );
  });

  it('does not send an empty-string search - undefined, so the API sees no filter at all', () => {
    render(<ExamSessionsListPage />);

    expect(useExamSessionsMock).toHaveBeenCalledWith(
      expect.objectContaining({ search: undefined }),
    );
  });

  it('filters by status, resetting to page 1', () => {
    render(<ExamSessionsListPage />);

    fireEvent.click(screen.getByRole('combobox', { name: 'Lọc theo trạng thái' }));
    fireEvent.click(screen.getByRole('option', { name: 'Đã kết thúc' }));

    expect(useExamSessionsMock).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'completed', page: 1 }),
    );
  });

  it('filters by exam type', () => {
    render(<ExamSessionsListPage />);

    fireEvent.click(screen.getByRole('combobox', { name: 'Lọc theo loại kỳ thi' }));
    fireEvent.click(screen.getByRole('option', { name: 'Cuối kỳ' }));

    expect(useExamSessionsMock).toHaveBeenCalledWith(
      expect.objectContaining({ examType: 'CK', page: 1 }),
    );
  });

  it('shows a distinct empty state, with a clear-filters action, only once a filter is active', () => {
    // Học kỳ = "tất cả": tách riêng hai câu chuyện "chưa có phiên nào" và
    // "kỳ này không có phiên nào" - xem test ngay dưới.
    useSemesterFilterMock.mockReturnValue(semesterState(null));
    useExamSessionsMock.mockReturnValue({
      data: { items: [], total: 0 },
      error: null,
      isLoading: false,
      refetch: vi.fn(),
    });

    const { rerender } = render(<ExamSessionsListPage />);

    // No filter active - the true-empty state, with the "create" CTA.
    expect(screen.getByText('Chưa có phiên thi nào')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Xoá bộ lọc' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('combobox', { name: 'Lọc theo loại kỳ thi' }));
    fireEvent.click(screen.getByRole('option', { name: 'Cuối kỳ' }));
    rerender(<ExamSessionsListPage />);

    expect(screen.getByText('Không tìm thấy phiên thi phù hợp')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xoá bộ lọc' })).toBeInTheDocument();
  });

  it('sends the selected semester to the API, and omits it for "tất cả học kỳ"', () => {
    render(<ExamSessionsListPage />);
    expect(useExamSessionsMock).toHaveBeenCalledWith(
      expect.objectContaining({ semesterName: CURRENT_SEMESTER }),
    );

    // `null` phải đi ra ngoài thành `undefined`, không phải chuỗi "null":
    // query param rỗng là "không lọc", và một `semesterName=` gửi lên sẽ bị
    // @Length từ chối bằng 400.
    useSemesterFilterMock.mockReturnValue(semesterState(null));
    render(<ExamSessionsListPage />);
    expect(useExamSessionsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ semesterName: undefined }),
    );
  });

  it('chọn học kỳ khác thì đổi kỳ và quay về trang 1', () => {
    // Danh sách kỳ đến từ `semesterNames` - server tính trên TOÀN BỘ phiên
    // của giảng viên. Ở đây cố ý chỉ để MỘT phiên trong `items` mà vẫn khai
    // hai kỳ: đúng tình huống bản cũ làm sai, khi nó suy danh sách từ trang
    // đang xem nên kỳ cũ biến mất khỏi dropdown.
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
    render(<ExamSessionsListPage />);

    fireEvent.click(screen.getByRole('combobox', { name: 'Lọc theo học kỳ' }));
    fireEvent.click(screen.getByRole('option', { name: 'Học kỳ 2 2025-2026' }));

    expect(setSemesterName).toHaveBeenCalledWith(OLD_SEMESTER);
    // Trang phải reset: đang ở trang 3 của kỳ này rồi đổi kỳ sẽ rơi vào
    // một trang 3 không tồn tại của kỳ kia, và bảng hiện ra rỗng.
    expect(useExamSessionsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 1 }),
    );
  });

  it('kỳ rỗng nói khác "chưa có phiên thi nào", và mở được đường sang tất cả học kỳ', () => {
    // Hai câu chuyện khác nhau, không được nói chung một câu: "bạn chưa
    // tạo phiên nào bao giờ" cần nút Tạo, còn "kỳ này bạn không có phiên"
    // chỉ cần đổi bộ lọc - cùng khuôn với "Lớp của tôi".
    useExamSessionsMock.mockReturnValue({
      data: { items: [], total: 0 },
      error: null,
      isLoading: false,
      refetch: vi.fn(),
    });
    render(<ExamSessionsListPage />);

    expect(screen.getByText('Không có phiên thi nào trong học kỳ này')).toBeInTheDocument();
    expect(screen.queryByText('Chưa có phiên thi nào')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Xem tất cả học kỳ' }));
    expect(setSemesterName).toHaveBeenCalledWith(null);
  });

  it('một lớp thì KHÔNG hiện ô lọc lớp', () => {
    // Cùng luật với Phòng và Loại kỳ thi ở màn Bài thu: một lựa chọn là
    // nhiễu. Học kỳ cố ý KHÔNG theo luật này - nó là chiều thời gian mà
    // giảng viên đang đứng trong đó, và ô ấy là chỗ duy nhất nói ra rằng
    // trang đang bị hẹp về một kỳ.
    render(<ExamSessionsListPage />);

    expect(screen.queryByRole('combobox', { name: 'Lọc theo lớp' })).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Lọc theo học kỳ' })).toBeInTheDocument();
  });

  it('từ hai lớp trở lên thì lọc được, gửi classId lên API và quay về trang 1', () => {
    useTeachingClassesMock.mockReturnValue({
      data: [
        { id: 'k1', name: 'Nhóm 01', courseName: 'CTDL&GT', studentCount: 30 },
        { id: 'k2', name: 'Nhóm 02', courseName: 'CTDL&GT', studentCount: 28 },
      ],
    });
    render(<ExamSessionsListPage />);

    fireEvent.click(screen.getByRole('combobox', { name: 'Lọc theo lớp' }));
    fireEvent.click(screen.getByRole('option', { name: 'Nhóm 02' }));

    // ID chứ không phải tên: hai lớp trùng tên hiển thị vẫn là hai lớp.
    expect(useExamSessionsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ classId: 'k2', page: 1 }),
    );
  });

  it('"tất cả lớp" gửi undefined, không gửi chuỗi rỗng', () => {
    useTeachingClassesMock.mockReturnValue({
      data: [
        { id: 'k1', name: 'Nhóm 01', courseName: 'CTDL&GT', studentCount: 30 },
        { id: 'k2', name: 'Nhóm 02', courseName: 'CTDL&GT', studentCount: 28 },
      ],
    });
    render(<ExamSessionsListPage />);

    // Cùng lý do với semesterName: openapi-fetch serialize chuỗi rỗng thành
    // `?classId=` và @IsUUID ở backend sẽ trả 400 cho nó.
    expect(useExamSessionsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ classId: undefined }),
    );
  });

  it('"Xoá bộ lọc" trả cả bộ lọc LỚP về mặc định', () => {
    // Ca "Xoá bộ lọc" bên dưới chạy với mock một lớp, nên ô lọc lớp không
    // hề hiện ra và nó không chứng minh được gì về classId. Cần một ca
    // riêng có đủ hai lớp, nếu không thì một lần `clearFilters()` quên
    // `setClassId` sẽ lọt qua cả bộ test.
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

    fireEvent.click(screen.getByRole('button', { name: 'Xoá bộ lọc' }));
    expect(useExamSessionsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ classId: undefined, page: 1 }),
    );
  });

  it('"Xoá bộ lọc" resets every filter back to its default', () => {
    useExamSessionsMock.mockReturnValue({
      data: { items: [], total: 0 },
      error: null,
      isLoading: false,
      refetch: vi.fn(),
    });
    render(<ExamSessionsListPage />);

    fireEvent.click(screen.getByRole('combobox', { name: 'Lọc theo loại kỳ thi' }));
    fireEvent.click(screen.getByRole('option', { name: 'Cuối kỳ' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xoá bộ lọc' }));

    expect(useExamSessionsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        search: undefined,
        status: undefined,
        examType: undefined,
        page: 1,
      }),
    );
    // Học kỳ là PHẠM VI đang xem, không phải một filter trong phạm vi đó -
    // "Xoá bộ lọc" cố ý không đụng tới nó, giống nút cùng tên ở FilterRail
    // của trang Bài thu. Lối ra khỏi một học kỳ là chính dropdown đó.
    expect(setSemesterName).not.toHaveBeenCalled();
  });
});

describe('ExamSessionsListPage - chế độ xem lịch', () => {
  function switchToCalendar() {
    render(<ExamSessionsListPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Lịch' }));
  }

  it('bật chế độ lịch thì gửi khoảng ĐÚNG MỘT TUẦN, nửa mở', async () => {
    switchToCalendar();

    await waitFor(() => {
      const call = useExamSessionsInRangeMock.mock.calls.at(-1)?.[0];
      expect(call.from).toBeDefined();
      expect(call.to).toBeDefined();
      // Bảy ngày chẵn. Sai số ở đây là lỗi lệch-một-ngày, và nó cho ra một
      // cái lịch trông hoàn toàn bình thường nhưng thiếu hoặc thừa một ngày.
      const span = Date.parse(call.to) - Date.parse(call.from);
      expect(span).toBe(7 * 24 * 60 * 60 * 1000);
    });
  });

  it('truy vấn lịch chỉ CHẠY khi đang ở chế độ lịch', () => {
    render(<ExamSessionsListPage />);
    // Mặc định là Bảng: hook vẫn được gọi (hook của React luôn chạy) nhưng
    // phải bị tắt, nếu không mỗi lần mở trang danh sách là một request thừa.
    expect(useExamSessionsInRangeMock.mock.calls.at(-1)?.[1]).toEqual({ enabled: false });

    fireEvent.click(screen.getByRole('button', { name: 'Lịch' }));
    expect(useExamSessionsInRangeMock.mock.calls.at(-1)?.[1]).toEqual({ enabled: true });
  });

  it('"Tuần sau" dời khoảng đi đúng 7 ngày', async () => {
    switchToCalendar();
    const before = useExamSessionsInRangeMock.mock.calls.at(-1)?.[0].from;

    fireEvent.click(screen.getByRole('button', { name: 'Tuần sau' }));

    await waitFor(() => {
      const after = useExamSessionsInRangeMock.mock.calls.at(-1)?.[0].from;
      expect(Date.parse(after) - Date.parse(before)).toBe(7 * 24 * 60 * 60 * 1000);
    });
  });

  it('bộ lọc đang bật vẫn đi kèm truy vấn lịch', async () => {
    render(<ExamSessionsListPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Lịch' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Tìm kiếm phiên thi' }), {
      target: { value: 'giữa kỳ' },
    });

    await waitFor(() => {
      expect(useExamSessionsInRangeMock.mock.calls.at(-1)?.[0].search).toBe('giữa kỳ');
    });
  });

  it('mỗi thẻ mang NHÃN CHỮ trạng thái, không chỉ dựa vào màu', async () => {
    useExamSessionsInRangeMock.mockReturnValue({
      data: { items: [session()], total: 1, semesterNames: [] },
      error: null,
      isLoading: false,
      refetch: vi.fn(),
    });
    switchToCalendar();

    // Khoanh vào trong LƯỚI: chuỗi nhãn cũng có ở chú giải dưới chân.
    const grid = await screen.findByRole('table');
    expect(within(grid).getByText('Đang thi')).toBeInTheDocument();
    expect(within(grid).getByText('Giữa kỳ Lập trình Web')).toBeInTheDocument();
  });

  it('hai phiên cách nhau dưới 5 phút được gắn cờ ngay trên thẻ', async () => {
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
          session({ id: 'a', name: 'Ca đầu', status: 'scheduled', startTime: at(8, 0), endTime: at(10, 0) }),
          session({ id: 'b', name: 'Ca sát nút', status: 'scheduled', startTime: at(10, 3), endTime: at(12, 0) }),
        ],
        total: 2,
        semesterNames: [],
      },
      error: null,
      isLoading: false,
      refetch: vi.fn(),
    });
    switchToCalendar();

    expect(await screen.findByText(/Cách phiên trước 3 phút/)).toBeInTheDocument();
  });

  it('dưới 820px vẽ danh sách thẻ <ul role="list"> thay cho <table>, còn từ 820px giữ <table>', () => {
    const mm = mockMatchMedia(true);
    try {
      const { container, unmount } = render(<ExamSessionsListPage />);
      expect(container.querySelector('table')).toBeNull();
      expect(screen.getByRole('list')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Thiết lập' })).toHaveAttribute('href', '/teacher/exam-sessions/s1');
      expect(screen.getByRole('link', { name: 'Vận hành' })).toHaveAttribute('href', '/exam-sessions/s1');
      unmount();

      mm.setMatches(false);
      const wide = render(<ExamSessionsListPage />);
      expect(wide.container.querySelector('table')).not.toBeNull();
    } finally {
      mm.restore();
    }
  });

  it('có nút Bộ lọc có aria-expanded, aria-controls và hiển thị số bộ lọc phụ đang bật', () => {
    render(<ExamSessionsListPage />);
    const toggle = screen.getByRole('button', { name: /^Bộ lọc/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls', 'exam-sessions-extra-filters');
    expect(toggle).toHaveTextContent('Bộ lọc');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(screen.getByRole('combobox', { name: 'Lọc theo trạng thái' }));
    fireEvent.click(screen.getByRole('option', { name: 'Đang thi' }));
    expect(toggle).toHaveTextContent('Bộ lọc (1)');
  });
});
