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
  it('vẽ danh sách thẻ <ul role="list"> với tên phiên, trạng thái, mã phiên, lớp/phòng/tiết và highlight Vận hành khi active/collecting', () => {
    const onCopyCode = vi.fn();
    render(
      <ExamSessionCards
        sessions={[
          sampleSession,
          {
            ...sampleSession,
            id: 's-collecting',
            name: 'Thực hành Mạng máy tính',
            code: 'COL456',
            examType: 'TK',
            status: 'collecting',
            startTime: new Date(NOW - 3_600_000).toISOString(),
            endTime: new Date(NOW + 600_000).toISOString(),
          },
          {
            ...sampleSession,
            id: 's2',
            name: 'Cuối kỳ Cơ sở dữ liệu',
            code: 'DEF456',
            examType: 'CK',
            status: 'scheduled',
            startTime: new Date(NOW + 7_200_000).toISOString(),
            endTime: new Date(NOW + 10_800_000).toISOString(),
          },
        ]}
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
    expect(screen.getAllByText('A101')[0]).toBeInTheDocument();
    expect(screen.getAllByText(/CTDL001/)[0]).toBeInTheDocument();
    expect(screen.getAllByText('Tiết 1–3 (90p)')[0]).toBeInTheDocument();

    const copyBtn = screen.getByRole('button', { name: 'Sao chép mã phiên thi ABC123' });
    fireEvent.click(copyBtn);
    expect(onCopyCode).toHaveBeenCalledWith('ABC123');

    const setupLinks = screen.getAllByRole('link', { name: 'Thiết lập' });
    expect(setupLinks[0]).toHaveAttribute('href', '/teacher/exam-sessions/s1');

    const operateLinks = screen.getAllByRole('link', { name: 'Vận hành' });
    expect(operateLinks[0]).toHaveAttribute('href', '/exam-sessions/s1');
    expect(operateLinks[0].className).toContain('bg-accent-strong');
    expect(operateLinks[1]).toHaveAttribute('href', '/exam-sessions/s-collecting');
    expect(operateLinks[1].className).toContain('bg-accent-strong');
    expect(operateLinks[2].className).not.toContain('bg-accent-strong');
  });
});
