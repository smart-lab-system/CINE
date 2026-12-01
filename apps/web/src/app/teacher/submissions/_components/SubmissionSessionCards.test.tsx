import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { SessionOverviewItem } from '@/lib/api/submissions';
import { groupByClass } from '@/lib/submission-attention';
import { SubmissionSessionCards } from './SubmissionSessionCards';

const NOW = Date.now();
const HOUR = 3_600_000;

function make(o: Partial<SessionOverviewItem> = {}): SessionOverviewItem {
  return {
    id: 's1', name: 'Giữa kỳ #2', code: 'GK2',
    courseName: 'Nhập môn lập trình', courseCode: null, usesAiGrading: true, classId: 'k1', className: 'Nhóm 01',
    roomName: 'A3-01', examType: 'GK',
    startTime: new Date(NOW - 4 * HOUR).toISOString(),
    endTime: new Date(NOW - 2 * HOUR).toISOString(),
    status: 'completed',
    semesterName: 'Học kỳ 1 2026-2027',
    requiredDeliverableCount: 2, expectedCount: 22, rosterKnown: true,
    fullySubmittedCount: 22, partialCount: 0,
    attendedNoSubmissionCount: 0, neverAttendedCount: 0, satElsewhereCount: 0,
    invalidFileCount: 0, archiveIssueCount: 0, matchedStudents: null,
    archivedAt: null, attentionClosedAt: null,
    rubricId: null, rubricVersion: null,
    ...o,
  };
}

const onArchive = vi.fn();
const onClose = vi.fn();
beforeEach(() => { onArchive.mockReset(); onClose.mockReset(); });

describe('SubmissionSessionCards', () => {
  it('vẽ nhóm lớp với tiêu đề sĩ số, danh sách thẻ <ul role="list">, tình trạng và đúng vai link/button', () => {
    render(
      <SubmissionSessionCards
        groups={groupByClass([make({ id: 'abc', expectedCount: 22 })], NOW)}
        now={NOW}
        onArchive={onArchive}
        onCloseAttention={onClose}
      />,
    );

    expect(screen.getByText('Nhóm 01')).toBeInTheDocument();
    expect(screen.getByText(/22 sinh viên/)).toBeInTheDocument();
    expect(screen.getByRole('list')).toBeInTheDocument();
    expect(screen.getByText('Giữa kỳ #2')).toBeInTheDocument();
    expect(screen.getByText('✓ Đủ')).toBeInTheDocument();

    expect(screen.getByRole('link', { name: 'Xem chi tiết phiên' })).toHaveAttribute('href', '/teacher/submissions/abc');
    expect(screen.getByRole('link', { name: 'Chấm điểm' })).toHaveAttribute('href', '/teacher/grading?sessionId=abc');

    fireEvent.click(screen.getByRole('button', { name: 'Khép phiên' }));
    expect(onClose).toHaveBeenCalledWith('abc', true);

    fireEvent.click(screen.getByRole('button', { name: 'Lưu trữ phiên' }));
    expect(onArchive).toHaveBeenCalledWith('abc', true);
  });

  it('đảo nhãn khi phiên đã khép và đã lưu trữ, đồng thời làm mờ thẻ đã khép', () => {
    render(
      <SubmissionSessionCards
        groups={groupByClass([
          make({
            id: 'abc',
            archivedAt: '2026-09-01T00:00:00.000Z',
            attentionClosedAt: '2026-09-01T00:00:00.000Z',
          }),
        ], NOW)}
        now={NOW}
        onArchive={onArchive}
        onCloseAttention={onClose}
      />,
    );

    expect(screen.getByText('Đã khép')).toBeInTheDocument();
    expect(screen.getByRole('listitem')).toHaveClass('opacity-60');
    fireEvent.click(screen.getByRole('button', { name: 'Mở lại phiên' }));
    expect(onClose).toHaveBeenCalledWith('abc', false);
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ lưu trữ' }));
    expect(onArchive).toHaveBeenCalledWith('abc', false);
  });

  it('hiển thị nhãn Không gắn lớp và đếm số phiên cần chú ý khi có lỗi thu bài', () => {
    render(
      <SubmissionSessionCards
        groups={groupByClass([
          make({
            id: 'unassigned',
            classId: '',
            className: null,
            fullySubmittedCount: 20,
            attendedNoSubmissionCount: 2,
          }),
        ], NOW)}
        now={NOW}
        onArchive={onArchive}
        onCloseAttention={onClose}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Không gắn lớp' })).toBeInTheDocument();
    expect(screen.getByText(/1 cần chú ý/)).toBeInTheDocument();
  });
});
