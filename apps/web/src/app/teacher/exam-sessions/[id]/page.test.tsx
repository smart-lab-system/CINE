import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { toast } from 'sonner';
import ExamSessionSetupPage from './page';
import { writeSetupDraft } from './_components/setup-draft';

const { nav } = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const nav = {
    query: '',
    subscribe(cb: () => void) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    get() {
      return nav.query;
    },
    set(query: string) {
      nav.query = query;
      listeners.forEach((cb) => cb());
    },
  };
  return { nav };
});

vi.mock('next/navigation', async () => {
  const React = await import('react');
  return {
    useParams: () => ({ id: 'session-1' }),
    useRouter: () => ({
      replace: (url: string) => {
        const q = url.includes('?') ? url.slice(url.indexOf('?') + 1) : '';
        nav.set(q);
      },
      push: () => undefined,
    }),
    usePathname: () => '/teacher/exam-sessions/session-1',
    useSearchParams: () => {
      const query = React.useSyncExternalStore(nav.subscribe, nav.get, nav.get);
      return new URLSearchParams(query);
    },
  };
});

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

const useExamSessionDetailMock = vi.fn();
const saveInfo = vi.fn();
const saveFolder = vi.fn();
const openMutate = vi.fn();
const cancelMutate = vi.fn();

vi.mock('@/hooks/useExamSession', () => ({
  useExamSessionDetail: (...args: unknown[]) => useExamSessionDetailMock(...args),
  useExamMaterials: () => ({ data: [], isLoading: false }),
  useUploadExamMaterial: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
  useDeleteExamMaterial: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateExamSessionSchedule: () => ({ mutateAsync: saveInfo, isPending: false }),
  useReplaceRequiredDeliverables: () => ({ mutateAsync: saveFolder, isPending: false }),
  useOpenSession: () => ({ mutate: openMutate, isPending: false }),
  useCancelExamSession: () => ({ mutate: cancelMutate, isPending: false }),
  useSessionRoster: () => ({
    data: { customized: false, students: [{ mssv: 'SV001', name: 'An', source: 'class' }] },
    isLoading: false,
    isError: false,
  }),
}));

vi.mock('@/hooks/useExamBank', () => ({
  useCourseExams: () => ({ data: [], isLoading: false, isError: false }),
  useCourseExam: () => ({ data: undefined, isLoading: false, isError: false }),
  useExamBankCourses: () => ({ data: [], isLoading: false }),
  useExamBankMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn() },
    remove: { mutateAsync: vi.fn() },
  }),
}));

vi.mock('@/hooks/useGrading', () => ({
  useRubrics: () => ({ data: [], isLoading: false, isError: false }),
  useAttachableRubrics: () => ({ data: [], isLoading: false, isError: false }),
  useRubric: () => ({ data: undefined, isLoading: false, isError: false }),
  useSetSessionRubric: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useGradingReadiness: () => ({
    data: {
      level: 'rubric_only',
      warning: null,
      hasQuestion: false,
      hasModelAnswer: false,
      sources: {
        question: { present: false, kind: 'teacher_upload', fileName: null, setAt: null },
        modelAnswer: {
          present: false,
          kind: 'teacher_upload',
          fileName: null,
          setAt: null,
          unverified: false,
        },
      },
    },
    isLoading: false,
  }),
  useSetGradingReference: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock('@/hooks/useMasterData', () => ({
  useRooms: () => ({
    data: { items: [{ id: 'room-1', name: 'A1', code: 'A1', building: null, floor: null }] },
    isLoading: false,
  }),
  useAcademicYears: () => ({ data: { items: [] }, isLoading: false }),
  useSemesters: () => ({ data: { items: [] }, isLoading: false }),
}));

vi.mock('@/hooks/useTeaching', () => ({
  useTeachingClasses: () => ({
    data: [
      {
        id: 'class-1',
        name: 'CTDL001',
        courseId: 'course-1',
        nominalClassName: 'D21CQCN01 - Công nghệ thông tin',
        studentCount: 12,
      },
    ],
  }),
}));

function session(overrides: Record<string, unknown> = {}) {
  // +14 ngày, tiết 1-3 → 6h30-9h00; khớp bảng tiết và không dính backdate.
  const day = new Date();
  day.setDate(day.getDate() + 14);
  day.setHours(0, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  const ymd = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
  const start = new Date(`${ymd}T06:30:00`);
  const end = new Date(`${ymd}T08:00:00`);
  return {
    id: 'session-1',
    name: 'Giữa kỳ Cấu trúc dữ liệu',
    code: 'ABC123',
    teacherId: 't1',
    classId: 'class-1',
    roomId: 'room-1',
    semesterId: 'sem-1',
    courseName: 'Cấu trúc dữ liệu',
    roomName: 'A1',
    semesterName: 'Học kỳ 1',
    examType: 'TK',
    startTime: start.toISOString(),
    endTime: end.toISOString(),
    startPeriod: 1,
    endPeriod: 3,
    durationMinutes: 90,
    status: 'scheduled',
    completedAt: null,
    completedBy: null,
    rubricId: null,
    testBundleId: null,
    requiredDeliverables: [
      {
        id: 'd1',
        requiredFilename: '{SOMAY}_{MSSV}_{HOTEN}.zip',
        deliverableType: 'document',
        language: null,
        pipeline: 'one_shot',
        entries: [],
      },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  nav.set('');
  sessionStorage.clear();
  saveInfo.mockReset();
  saveFolder.mockReset();
  openMutate.mockReset();
  cancelMutate.mockReset();
  vi.mocked(toast.error).mockReset();
  vi.mocked(toast.success).mockReset();
  useExamSessionDetailMock.mockReset();
  useExamSessionDetailMock.mockReturnValue({
    data: session(),
    isLoading: false,
    isError: false,
    error: null,
  });
});

describe('ExamSessionSetupPage', () => {
  it('đổi bước khi giờ chưa hợp lệ và vẫn hiện tên phiên', () => {
    render(<ExamSessionSetupPage />);

    // Bỏ thời gian thi → nháp info không sẵn sàng ghi.
    fireEvent.change(screen.getByLabelText('Thời lượng thi'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đề thi & Rubric' }));

    expect(screen.getByRole('dialog', { name: 'Xác nhận thiết lập?' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Đề thi & Rubric' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Chưa thiết lập' }));

    expect(screen.getByRole('heading', { name: 'Đề thi & Rubric' })).toBeInTheDocument();
    expect(screen.getByText('Giữa kỳ Cấu trúc dữ liệu')).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
    expect(saveInfo).not.toHaveBeenCalled();
  });

  it('phiên đang thi không có nút ghi và khoá loại thi, thời gian, phòng', () => {
    useExamSessionDetailMock.mockReturnValue({
      data: session({ status: 'active' }),
      isLoading: false,
      isError: false,
      error: null,
    });

    render(<ExamSessionSetupPage />);

    expect(screen.queryByRole('button', { name: 'Lưu nháp' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hoàn tất' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Loại thi')).toBeDisabled();
    expect(screen.getByLabelText('Ngày thi')).toBeDisabled();
    expect(screen.getByLabelText('Thời gian bắt đầu')).toBeDisabled();
    expect(screen.getByLabelText('Tiết bắt đầu')).toBeDisabled();
    expect(screen.getByLabelText('Tiết kết thúc')).toBeDisabled();
    expect(screen.getByLabelText('Thời lượng thi')).toBeDisabled();
    const room = screen.getAllByRole('combobox').find((el) => el.tagName === 'BUTTON');
    expect(room).toBeDisabled();
    expect(screen.getByText('Cấu trúc dữ liệu')).toBeInTheDocument();
    expect(screen.getByText('CTDL001 - D21CQCN01')).toBeInTheDocument();
    expect(screen.getByText('Học kỳ 1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    expect(screen.getByText('Đã khoá - phiên đã mở hoặc đã kết thúc.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hoàn tất' })).not.toBeInTheDocument();
  });

  it('Hoàn tất thiếu file nộp không mở phiên và không ghi thư mục', () => {
    useExamSessionDetailMock.mockReturnValue({
      data: session({ requiredDeliverables: [] }),
      isLoading: false,
      isError: false,
      error: null,
    });

    render(<ExamSessionSetupPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hoàn tất' }));

    expect(screen.getByRole('heading', { name: 'Thư mục bài làm' })).toBeInTheDocument();
    expect(
      screen.getByText(
        'Hãy cấu hình thư mục bài thi (một gói nộp .zip hoặc .rar) trước khi mở phiên.',
      ),
    ).toBeInTheDocument();
    expect(openMutate).not.toHaveBeenCalled();
    expect(saveFolder).not.toHaveBeenCalled();
  });

  it('Hoàn tất khi chỉ thiếu rubric vẫn không tự mở phiên', async () => {
    render(<ExamSessionSetupPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hoàn tất' }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Đã lưu thiết lập.'));
    expect(openMutate).not.toHaveBeenCalled();
    expect(saveFolder).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Xác nhận' })).toBeInTheDocument();
  });

  it('đọc lại loại thi đã lưu trong sessionStorage', async () => {
    writeSetupDraft({
      sessionId: 'session-1',
      updatedAt: new Date().toISOString(),
      info: {
        examType: 'GK',
        roomId: 'room-1',
        examDate: '2099-01-01',
        startTimeOfDay: '',
        startPeriod: 1,
        endPeriod: 3,
        durationMinutes: 90,
      },
    });

    render(<ExamSessionSetupPage />);

    await waitFor(() => expect(screen.getByLabelText('Loại thi')).toHaveValue('GK'));
  });

  it('Huỷ phiên đi qua hộp thoại, không dùng window.confirm (T2-SETUP-cancel)', () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    render(<ExamSessionSetupPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Huỷ phiên' }));
    expect(screen.getByRole('dialog', { name: 'Huỷ phiên thi này?' })).toBeInTheDocument();
    expect(cancelMutate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận huỷ' }));
    expect(cancelMutate).toHaveBeenCalledWith('session-1', expect.any(Object));
    expect(confirmSpy).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it('thanh sẵn sàng đếm đạt/tổng và bấm mục thì nhảy đúng bước (T2-SETUP-rail)', () => {
    render(<ExamSessionSetupPage />);

    // Lịch, thư mục, sinh viên đạt; chưa có đề phát và rubric → 3/5.
    expect(screen.getByText('3/5 đạt')).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Sẵn sàng mở phiên' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Đã gắn rubric/ }));
    expect(screen.getByRole('heading', { name: 'Đề thi & Rubric' })).toBeInTheDocument();
  });
});
