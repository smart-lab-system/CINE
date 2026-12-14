import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { toast } from 'sonner';
import { ExamBankHttpError, type CourseExamDetail } from '@/lib/api/exam-bank';
import type { ExamBankFormValues } from '../_components/ExamBankForm';
import EditExamBankPage from './page';

const { push, updateMutate, removeMutate, exam } = vi.hoisted(() => {
  const exam: CourseExamDetail = {
    id: 'exam-1',
    courseId: 'course-1',
    courseCode: 'CTDL',
    courseName: 'Cấu trúc dữ liệu',
    title: 'Đề thi Giữa kỳ - Cấu trúc dữ liệu',
    examType: 'GK',
    status: 'draft',
    language: 'cpp',
    questionCount: 1,
    totalPoints: 10,
    allocatedPoints: 10,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    description: 'Mô tả',
    questions: [
      {
        id: 'q1',
        statement: 'Viết hàm đảo mảng.',
        points: 10,
        rubricId: null,
        rubricName: null,
      },
    ],
  };
  return {
    push: vi.fn(),
    updateMutate: vi.fn(),
    removeMutate: vi.fn(),
    exam,
  };
});

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'exam-1' }),
  useRouter: () => ({ push }),
}));

vi.mock('@/hooks/useExamBank', () => ({
  useCourseExam: () => ({ isLoading: false, isError: false, data: exam }),
  useExamBankMutations: () => ({
    update: { mutate: updateMutate, isPending: false },
    remove: { mutate: removeMutate, isPending: false },
  }),
}));

vi.mock('../_components/ExamBankForm', async () => {
  const actual = await vi.importActual<typeof import('../_components/ExamBankForm')>(
    '../_components/ExamBankForm',
  );
  return {
    ...actual,
    ExamBankForm: ({
      onSubmit,
      onDelete,
      initial,
      error,
    }: {
      onSubmit: (values: ExamBankFormValues) => void;
      onDelete?: () => void;
      initial: ExamBankFormValues;
      error?: string | null;
    }) => (
      <div>
        {error ? <p role="alert">{error}</p> : null}
        <button type="button" onClick={() => onSubmit(initial)}>
          Lưu
        </button>
        <button
          type="button"
          onClick={() =>
            onSubmit({
              ...initial,
              questions: [{ statement: '   ', points: '10', rubricId: null }],
            })
          }
        >
          Lưu thiếu nội dung
        </button>
        <button type="button" onClick={onDelete}>
          Xóa đề
        </button>
      </div>
    ),
  };
});

describe('Sửa đề - thông báo lưu và xóa', () => {
  beforeEach(() => {
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.error).mockReset();
    push.mockReset();
    updateMutate.mockReset();
    removeMutate.mockReset();
    updateMutate.mockImplementation((_body, opts?: { onSuccess?: () => void }) => {
      opts?.onSuccess?.();
    });
    removeMutate.mockImplementation((_id, opts?: { onSuccess?: () => void }) => {
      opts?.onSuccess?.();
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  it('hiện toast khi lưu thành công', () => {
    render(<EditExamBankPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    expect(toast.success).toHaveBeenCalledWith('Đã lưu đề.');
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('hiện toast khi dữ liệu lưu không hợp lệ', () => {
    render(<EditExamBankPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thiếu nội dung' }));
    expect(updateMutate).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Câu 1: thiếu nội dung.');
    expect(screen.getByRole('alert')).toHaveTextContent('Câu 1: thiếu nội dung.');
  });

  it('hiện toast khi lưu thất bại', () => {
    updateMutate.mockImplementation((_body, opts?: { onError?: (err: unknown) => void }) => {
      opts?.onError?.(new ExamBankHttpError('Đề đang gắn phiên thi.', 409));
    });
    render(<EditExamBankPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    expect(toast.error).toHaveBeenCalledWith('Đề đang gắn phiên thi.');
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('hiện toast rồi về ngân hàng đề khi xóa thành công', () => {
    render(<EditExamBankPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Xóa đề' }));
    expect(window.confirm).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Đã xóa đề.');
    expect(push).toHaveBeenCalledWith('/teacher/exam-bank');
  });

  it('không xóa khi người dùng huỷ hộp thoại', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<EditExamBankPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Xóa đề' }));
    expect(removeMutate).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('hiện toast khi xóa thất bại', () => {
    removeMutate.mockImplementation((_id, opts?: { onError?: (err: unknown) => void }) => {
      opts?.onError?.(new Error('network'));
    });
    render(<EditExamBankPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Xóa đề' }));
    expect(toast.error).toHaveBeenCalledWith('Không xóa được đề.');
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Không xóa được đề.');
  });
});
