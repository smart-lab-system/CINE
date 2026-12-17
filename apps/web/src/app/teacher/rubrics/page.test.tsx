import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('@/hooks/useGrading', () => ({
  useQuestionRubrics: () => ({
    isLoading: false,
    isError: false,
    data: [
      {
        id: 'r1',
        teacherId: 't1',
        courseId: 'c1',
        name: '01_largest_product',
        version: 1,
        isActive: true,
        kind: 'qs',
        totalPoints: 7,
        createdAt: '2026-03-01T10:00:00.000Z',
        criteria: [],
        approaches: [
          { key: 'a', name: 'A', maxPoints: 5, steps: [] },
          { key: 'b', name: 'B', maxPoints: 7, steps: [] },
        ],
      },
      {
        id: 'r2',
        teacherId: 't2',
        courseId: 'c1',
        name: 'foreign_steps',
        version: 1,
        isActive: true,
        kind: 'qs',
        owned: false,
        teacherName: 'Cô Lan',
        totalPoints: 5,
        createdAt: '2026-03-02T10:00:00.000Z',
        criteria: [],
        approaches: [{ key: 'a', name: 'A', maxPoints: 5, steps: [] }],
      },
    ],
  }),
  useSaveRubric: () => ({ mutate: vi.fn(), isPending: false, isError: false, error: null }),
}));

vi.mock('@/hooks/useRubricErrors', () => ({
  useCopyErrors: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock('@/hooks/useTeaching', () => ({
  useTeachingClasses: () => ({
    isLoading: false,
    isError: false,
    data: [
      {
        id: 'k1',
        name: 'CTDL001',
        courseId: 'c1',
        courseName: 'Cấu trúc dữ liệu',
        semesterId: 's1',
        semesterName: 'HK1 2025-2026',
        nominalClassId: null,
        nominalClassName: null,
        studentCount: 10,
      },
    ],
  }),
}));

vi.mock('@/hooks/useMasterData', () => ({
  useAcademicYears: () => ({
    data: { items: [{ id: 'y1', name: 'Năm học 2026 - 2027' }] },
  }),
  useSemesters: () => ({
    data: {
      items: [
        {
          id: 's1',
          name: 'Học kỳ 1 năm học 2026 - 2027',
          academicYearId: 'y1',
          startDate: '2026-01-01',
          endDate: '2026-05-31',
          status: 'active',
        },
      ],
    },
  }),
}));

vi.mock('@/hooks/useCurrentAccount', () => ({
  useCurrentAccount: () => ({ name: 'GV Demo', email: 'gv@example.com', role: 'teacher' }),
}));

import { mockMatchMedia } from '@/test-utils/match-media';
import QsRubricsPage from './page';

describe('/teacher/rubrics - Rubric theo câu hỏi', () => {
  it('hiện danh sách rubric theo câu hỏi với môn, số cách giải, người tạo và không lộ chữ QS', () => {
    render(<QsRubricsPage />);
    expect(screen.getByRole('heading', { name: 'Rubric theo câu hỏi' })).toBeInTheDocument();
    expect(screen.getByText('01_largest_product')).toBeInTheDocument();
    const ownRow = screen.getByRole('row', { name: /01_largest_product/ });
    expect(within(ownRow).getByText('Cấu trúc dữ liệu')).toBeInTheDocument();
    expect(within(ownRow).getByText('2')).toBeInTheDocument();
    expect(within(ownRow).getByText('GV Demo')).toBeInTheDocument();
    expect(within(ownRow).getByText('HK1 (2026-2027)')).toBeInTheDocument();
    expect(screen.queryByText('Học kỳ 1 năm học 2026 - 2027')).not.toBeInTheDocument();
    expect(screen.getByText('Cô Lan')).toBeInTheDocument();
    expect(screen.getByText('Chỉ xem')).toBeInTheDocument();
    expect(screen.queryByText(/\bQS\b/)).not.toBeInTheDocument();
    expect(screen.queryByText(/checklist/i)).not.toBeInTheDocument();
  });

  it('dưới 820px chuyển sang danh sách thẻ <ul role="list"> thay cho bảng', () => {
    const mm = mockMatchMedia(true);
    try {
      const { container } = render(<QsRubricsPage />);
      expect(container.querySelector('table')).toBeNull();
      expect(screen.getByRole('list')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /01_largest_product/ })).toHaveAttribute(
        'href',
        '/teacher/rubrics/r1',
      );
      expect(screen.getByText('2 cách giải')).toBeInTheDocument();
    } finally {
      mm.restore();
    }
  });

  it('nút Tạo rubric mở hộp thoại chỉ với 2 loại theo câu hỏi', () => {
    render(<QsRubricsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Tạo rubric' }));
    expect(screen.getByRole('heading', { name: 'Tạo rubric mới' })).toBeInTheDocument();
    const kinds = screen.getByRole('group', { name: 'Loại rubric' });
    expect(
      within(kinds).getByRole('button', { name: /^Theo câu hỏi \(nhiều cách giải\)/ }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      within(kinds).getByRole('button', { name: /^Theo tiêu chí chấm/ }),
    ).toBeInTheDocument();
    expect(within(kinds).queryByRole('button', { name: /^Theo tiêu chí chung/ })).toBeNull();
  });
});
