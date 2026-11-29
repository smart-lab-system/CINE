import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ExamSessionCards } from './ExamSessionCards';

const NOW = Date.now();

const sampleSession = {
  id: 's1',
  name: 'Giữa kỳ Lập trình Web',
  code: 'ABC123',
  teacherId: 't1',
  classId: 'k1',
  roomId: 'rm1',
  semesterId: 'sem1',
  courseName: 'Lập trình Web',
  className: 'CTDL001',
  nominalClassCode: 'D21CQCN01',
  roomName: 'Phòng máy 1',
  roomCode: 'A101',
  semesterName: 'Học kỳ 1 2026-2027',
  examType: 'GK' as const,
  startTime: new Date(NOW - 60_000).toISOString(),
  endTime: new Date(NOW + 3_600_000).toISOString(),
  startPeriod: 1,
  endPeriod: 3,
  durationMinutes: 90,
  status: 'active',
  completedAt: null,
  completedBy: null,
  rubricId: null,
  testBundleId: null,
};

describe('ExamSessionCards', () => {
  it('vẽ danh sách thẻ <ul role="list"> với tên phiên, trạng thái, mã phiên, lớp/phòng/loại và 2 nút điều hướng', () => {
    const onCopyCode = vi.fn();
    render(
      <ExamSessionCards
        sessions={[sampleSession]}
        statusNow={NOW}
        onCopyCode={onCopyCode}
      />,
    );

    expect(screen.getByRole('list')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Giữa kỳ Lập trình Web' })).toHaveAttribute(
      'href',
      '/exam-sessions/s1',
    );
    expect(screen.getByText('Đang thi')).toBeInTheDocument();
    expect(screen.getByText('A101')).toBeInTheDocument();
    expect(screen.getByText(/CTDL001/)).toBeInTheDocument();

    const copyBtn = screen.getByRole('button', { name: 'Sao chép mã phiên thi ABC123' });
    fireEvent.click(copyBtn);
    expect(onCopyCode).toHaveBeenCalledWith('ABC123');

    expect(screen.getByRole('link', { name: 'Thiết lập' })).toHaveAttribute('href', '/teacher/exam-sessions/s1');
    expect(screen.getByRole('link', { name: 'Vận hành' })).toHaveAttribute('href', '/exam-sessions/s1');
  });
});
