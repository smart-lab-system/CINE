import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { toast } from 'sonner';
import NewExamSessionPage from './page';

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const mutateMock = vi.fn();
const resetMutationMock = vi.fn();
const useCreateExamSessionMock = vi.fn();
const useTeachingClassesMock = vi.fn();
const useRoomsMock = vi.fn();

vi.mock('@/hooks/useExamSession', () => ({
  useCreateExamSession: () => useCreateExamSessionMock(),
}));

vi.mock('@/hooks/useTeaching', () => ({
  useTeachingClasses: () => useTeachingClassesMock(),
}));

vi.mock('@/hooks/useMasterData', () => ({
  useRooms: (...args: unknown[]) => useRoomsMock(...args),
}));

// Simplify Radix SearchableSelect and Select to native <select> in jsdom so
// every user interaction (T1-NEW-01..14) is deterministic without pointer-capture flakiness.
vi.mock('@/components/ui/searchable-select', () => ({
  SearchableSelect: ({
    value,
    onValueChange,
    options,
    ariaLabel,
    disabled,
    placeholder,
  }: {
    value: string;
    onValueChange: (v: string) => void;
    options: Array<{ value: string; label: string }>;
    ariaLabel?: string;
    disabled?: boolean;
    placeholder?: string;
  }) => (
    <select
      aria-label={ariaLabel}
      value={value}
      disabled={disabled}
      onChange={(e) => onValueChange(e.target.value)}
    >
      <option value="">{placeholder ?? 'Chọn'}</option>
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  ),
}));

vi.mock('@/components/ui/select', () => ({
  Select: ({
    value,
    onValueChange,
    children,
  }: {
    value: string;
    onValueChange: (v: string) => void;
    children: React.ReactNode;
  }) => {
    const items: Array<{ value: string; label: string }> = [];
    let triggerId = '';
    const collect = (node: unknown) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        node.forEach(collect);
        return;
      }
      const el = node as { props?: Record<string, unknown> };
      if (el.props?.id && typeof el.props.id === 'string') {
        triggerId = el.props.id;
      }
      if (typeof el.props?.value === 'string' && el.props.children) {
        items.push({ value: el.props.value, label: String(el.props.children) });
      }
      if (el.props?.children) collect(el.props.children);
    };
    collect(children);
    return (
      <select
        id={triggerId}
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
      >
        <option value="">Chọn</option>
        {items.map((it) => (
          <option key={it.value} value={it.value}>
            {it.label}
          </option>
        ))}
      </select>
    );
  },
  SelectTrigger: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  SelectValue: () => null,
  SelectContent: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  SelectItem: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));

const CLASS_OK_ID = '11111111-1111-4111-8111-111111111111';
const CLASS_NO_SEM_ID = '11111111-1111-4111-8111-222222222222';
const CLASS_EMPTY_ROSTER_ID = '11111111-1111-4111-8111-333333333333';
const SEMESTER_ID = '22222222-2222-4222-8222-222222222222';
const ROOM_ID = '33333333-3333-4333-8333-333333333333';
const FUTURE_DATE = '2030-06-15';

const MOCK_CLASSES = [
  {
    id: CLASS_OK_ID,
    name: 'WEB001',
    courseName: 'Lập trình Web',
    semesterId: SEMESTER_ID,
    semesterName: 'HK1 2026-2027',
    studentCount: 38,
  },
  {
    id: CLASS_NO_SEM_ID,
    name: 'NOSEM01',
    courseName: 'Cơ sở dữ liệu',
    semesterId: '',
    semesterName: '',
    studentCount: 25,
  },
  {
    id: CLASS_EMPTY_ROSTER_ID,
    name: 'EMPTY01',
    courseName: 'Mạng máy tính',
    semesterId: SEMESTER_ID,
    semesterName: 'HK1 2026-2027',
    studentCount: 0,
  },
];

const MOCK_ROOMS = {
  items: [
    { id: ROOM_ID, name: 'Phòng máy 1', code: 'A101', building: 'A', floor: '1' },
  ],
};

function setupDefaultMocks(mutationOverrides: Record<string, unknown> = {}) {
  useTeachingClassesMock.mockReturnValue({
    data: MOCK_CLASSES,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
  useRoomsMock.mockReturnValue({
    data: MOCK_ROOMS,
    isLoading: false,
    isError: false,
  });
  useCreateExamSessionMock.mockReturnValue({
    mutate: mutateMock,
    reset: resetMutationMock,
    isPending: false,
    isError: false,
    error: null,
    ...mutationOverrides,
  });
}

function fillValidForm() {
  fireEvent.change(screen.getByLabelText('Chọn lớp thi'), { target: { value: CLASS_OK_ID } });
  fireEvent.change(screen.getByLabelText('Chọn phòng thi'), { target: { value: ROOM_ID } });
  fireEvent.click(screen.getByLabelText(/GK/));
  fireEvent.change(screen.getByLabelText('Ngày thi'), { target: { value: FUTURE_DATE } });
  fireEvent.click(screen.getByLabelText('90p'));
  fireEvent.change(screen.getByLabelText('Tiết bắt đầu'), { target: { value: '7' } });
  fireEvent.change(screen.getByLabelText('Tiết kết thúc'), { target: { value: '8' } });
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2030-06-14T08:00:00'));
  mutateMock.mockReset();
  resetMutationMock.mockReset();
  vi.mocked(toast.success).mockReset();
  vi.mocked(toast.error).mockReset();
  setupDefaultMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('NewExamSessionPage — Live Validation & UI (T1-NEW-01..14)', () => {
  it('T1-NEW-01 & T1-NEW-02: shows derived semester/count, blocks missing semester, warns on 0 students', () => {
    render(<NewExamSessionPage />);
    expect(screen.getByText('Kiểm tra dữ liệu trực tiếp')).toBeInTheDocument();
    expect(screen.getByText('0/5 đạt')).toBeInTheDocument();

    // Missing semester blocks
    fireEvent.change(screen.getByLabelText('Chọn lớp thi'), {
      target: { value: CLASS_NO_SEM_ID },
    });
    expect(screen.getByText('Chưa gắn học kỳ')).toBeInTheDocument();
    expect(
      screen.getByText(/Lớp thi chưa gắn học kỳ - chọn lớp khác hoặc liên hệ quản trị viên/),
    ).toBeInTheDocument();

    // 0 students warns without blocking class check
    fireEvent.change(screen.getByLabelText('Chọn lớp thi'), {
      target: { value: CLASS_EMPTY_ROSTER_ID },
    });
    expect(screen.getByText('0 sinh viên')).toBeInTheDocument();
    expect(screen.getByText(/EMPTY01 chưa có sinh viên trong danh sách/)).toBeInTheDocument();
    expect(screen.getByText('1/5 đạt')).toBeInTheDocument();
  });

  it('T1-NEW-04 & T1-NEW-05: auto-generates name, toggles Sửa tay/Tự động, flags > 200 chars', async () => {
    render(<NewExamSessionPage />);
    fireEvent.change(screen.getByLabelText('Chọn lớp thi'), { target: { value: CLASS_OK_ID } });
    fireEvent.click(screen.getByLabelText(/CK/));

    const nameInput = screen.getByLabelText('Tên phiên thi') as HTMLInputElement;
    await waitFor(() => {
      expect(nameInput.value).toBe('Cuối kỳ Lập trình Web WEB001 HK1 2026-2027');
    });
    expect(nameInput).toHaveAttribute('readonly');

    // Unlock manual edit and type > 200 chars
    fireEvent.click(screen.getByRole('button', { name: /Sửa tay/ }));
    expect(nameInput).not.toHaveAttribute('readonly');
    fireEvent.change(nameInput, { target: { value: 'X'.repeat(201) } });
    expect(screen.getByText('201/200')).toBeInTheDocument();
    expect(screen.getByText('Tên phiên thi tối đa 200 ký tự')).toBeInTheDocument();

    // Toggle back to Tự động restores auto-generated name
    fireEvent.click(screen.getByRole('button', { name: /Tự động/ }));
    expect(nameInput.value).toBe('Cuối kỳ Lập trình Web WEB001 HK1 2026-2027');
    expect(nameInput).toHaveAttribute('readonly');
  });

  it('T1-NEW-06: Tiết 7–7 + 90p shows shortage & 1-click "Tự chọn Tiết 8" fixes it', () => {
    render(<NewExamSessionPage />);
    fireEvent.change(screen.getByLabelText('Ngày thi'), { target: { value: FUTURE_DATE } });
    fireEvent.click(screen.getByLabelText('90p'));
    fireEvent.change(screen.getByLabelText('Tiết bắt đầu'), { target: { value: '7' } });
    fireEvent.change(screen.getByLabelText('Tiết kết thúc'), { target: { value: '7' } });

    expect(screen.getAllByText(/thiếu 40 phút cho bài thi 90 phút/).length).toBeGreaterThanOrEqual(
      1,
    );
    const fixBtn = screen.getByRole('button', { name: 'Tự chọn Tiết 8' });
    fireEvent.click(fixBtn);

    expect(screen.queryByRole('button', { name: 'Tự chọn Tiết 8' })).not.toBeInTheDocument();
    expect(screen.getByText(/dư 10 phút thu bài/i)).toBeInTheDocument();
  });

  it('T1-NEW-07: Tiết 16 + 90p (> 21h30) shows overflow error without auto-select button', () => {
    render(<NewExamSessionPage />);
    fireEvent.change(screen.getByLabelText('Ngày thi'), { target: { value: FUTURE_DATE } });
    fireEvent.click(screen.getByLabelText('90p'));
    fireEvent.change(screen.getByLabelText('Tiết bắt đầu'), { target: { value: '16' } });
    fireEvent.change(screen.getByLabelText('Tiết kết thúc'), { target: { value: '16' } });

    expect(screen.getAllByText(/vượt quá Tiết 16 \(21h30\)/).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole('button', { name: /Tự chọn Tiết/ })).not.toBeInTheDocument();
  });

  it('T1-NEW-08: backdate > 30m shows blocking error; 15m past shows warning', () => {
    // Tiết 7 starts at 12:30 on 2030-06-15
    vi.setSystemTime(new Date('2030-06-15T13:01:00'));
    const { rerender } = render(<NewExamSessionPage />);
    fireEvent.change(screen.getByLabelText('Ngày thi'), { target: { value: FUTURE_DATE } });
    fireEvent.click(screen.getByLabelText('90p'));
    fireEvent.change(screen.getByLabelText('Tiết bắt đầu'), { target: { value: '7' } });
    fireEvent.change(screen.getByLabelText('Tiết kết thúc'), { target: { value: '8' } });

    expect(
      screen.getAllByText('Thời gian bắt đầu không được sớm hơn hiện tại quá 30 phút').length,
    ).toBeGreaterThanOrEqual(1);

    // Move clock to 15m past start (12:45)
    vi.setSystemTime(new Date('2030-06-15T12:45:00'));
    rerender(<NewExamSessionPage />);
    fireEvent.change(screen.getByLabelText('Tiết kết thúc'), { target: { value: '9' } });
    expect(screen.getByText(/đã bắt đầu cách đây 15 phút/)).toBeInTheDocument();
  });

  it('T1-NEW-09: cross-shift Tiết 6–7 and Tiết 12–13 display warning alerts without blocking', () => {
    render(<NewExamSessionPage />);
    fireEvent.change(screen.getByLabelText('Ngày thi'), { target: { value: FUTURE_DATE } });
    fireEvent.click(screen.getByLabelText('60p'));
    fireEvent.change(screen.getByLabelText('Tiết bắt đầu'), { target: { value: '6' } });
    fireEvent.change(screen.getByLabelText('Tiết kết thúc'), { target: { value: '7' } });

    expect(screen.getByText(/vắt ngang Buổi sáng → Buổi chiều/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Tiết bắt đầu'), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText('Tiết kết thúc'), { target: { value: '13' } });
    expect(screen.getByText(/vắt ngang Buổi chiều → Buổi tối/)).toBeInTheDocument();
  });

  it('T1-NEW-11 & T1-NEW-12: renders API 409 conflict and 400 validation errors via describeCreateError', () => {
    setupDefaultMocks({
      isError: true,
      error: { statusCode: 409, message: 'Phòng A101 đã có phiên thi trùng khung giờ.' },
    });
    const { rerender } = render(<NewExamSessionPage />);
    expect(screen.getByText('Phòng A101 đã có phiên thi trùng khung giờ.')).toBeInTheDocument();

    setupDefaultMocks({
      isError: true,
      error: { statusCode: 400, message: ['Lỗi 1', 'Lỗi 2'] },
    });
    rerender(<NewExamSessionPage />);
    expect(screen.getByText('Lỗi 1. Lỗi 2')).toBeInTheDocument();
  });

  it('T1-NEW-13 & T1-NEW-14: submits valid form, shows upgraded success screen, handles clipboard guard & reset', async () => {
    mutateMock.mockImplementation((_payload, opts) => {
      opts?.onSuccess?.({ id: 'sess-999', code: 'CINE-9042' });
    });

    render(<NewExamSessionPage />);
    fillValidForm();

    await waitFor(() => {
      expect(screen.getByText('5/5 đạt')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Tạo phiên thi' }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toBeInTheDocument();
    });
    expect(screen.getByText('CINE-9042')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Thiết lập phiên' })).toHaveAttribute(
      'href',
      '/teacher/exam-sessions/sess-999',
    );
    expect(screen.getByRole('link', { name: 'Vào phòng chờ' })).toHaveAttribute(
      'href',
      '/exam-sessions/sess-999',
    );

    // Safe clipboard guard when navigator.clipboard is unavailable
    const originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    fireEvent.click(screen.getByRole('button', { name: /Sao chép mã/ }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        'Không sao chép được - hãy đọc mã trực tiếp cho sinh viên.',
      );
    });
    Object.defineProperty(navigator, 'clipboard', { value: originalClipboard, configurable: true });

    // Reset via "Tạo phiên thi khác"
    fireEvent.click(screen.getByRole('button', { name: 'Tạo phiên thi khác' }));
    expect(resetMutationMock).toHaveBeenCalled();
    expect(screen.getByText('0/5 đạt')).toBeInTheDocument();
    expect(screen.getByLabelText('Tên phiên thi')).toHaveAttribute('readonly');
  });
});
