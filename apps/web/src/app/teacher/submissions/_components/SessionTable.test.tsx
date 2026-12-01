import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { mockMatchMedia } from '@/test-utils/match-media';
import type { SessionOverviewItem } from '@/lib/api/submissions';
import { groupByClass } from '@/lib/submission-attention';
import { computeSubmissionProgress, SessionTable } from './SessionTable';

const NOW = Date.now();
const HOUR = 3_600_000;

function make(o: Partial<SessionOverviewItem> = {}): SessionOverviewItem {
  return {
    id: 's1',
    name: 'Giữa kỳ #2 — Cấu trúc dữ liệu & Giải thuật',
    code: 'GK2',
    courseName: 'Nhập môn lập trình',
    courseCode: null,
    usesAiGrading: true,
    classId: 'k1',
    className: 'DHKTPM18ATT',
    roomName: 'A3-01',
    examType: 'GK',
    startTime: new Date(NOW - 4 * HOUR).toISOString(),
    endTime: new Date(NOW - 2 * HOUR).toISOString(),
    status: 'completed',
    semesterName: 'Học kỳ 1 2026-2027',
    requiredDeliverableCount: 2,
    expectedCount: 45,
    rosterKnown: true,
    fullySubmittedCount: 41,
    partialCount: 0,
    attendedNoSubmissionCount: 0,
    neverAttendedCount: 0,
    satElsewhereCount: 0,
    invalidFileCount: 0,
    archiveIssueCount: 0,
    matchedStudents: null,
    archivedAt: null,
    attentionClosedAt: null,
    rubricId: null,
    rubricVersion: null,
    ...o,
  };
}

const onArchive = vi.fn();
const onClose = vi.fn();
beforeEach(() => {
  onArchive.mockReset();
  onClose.mockReset();
});

function renderTable(items: SessionOverviewItem[]) {
  return render(
    <SessionTable
      groups={groupByClass(items, NOW)}
      now={NOW}
      onArchive={onArchive}
      onCloseAttention={onClose}
    />,
  );
}

describe('SessionTable - cấu trúc & thu gọn nhóm lớp', () => {
  it('CẢ TRANG LÀ MỘT <table> - nhóm là dòng gộp cột bên trong', () => {
    const { container } = renderTable([
      make({ id: 'a' }),
      make({ id: 'b', courseName: 'CTDL', classId: 'k2', className: 'DHKTPM18BTT' }),
    ]);
    expect(container.querySelectorAll('table')).toHaveLength(1);
  });

  // T1-SUBLIST-07: Thu gọn / Mở rộng nhóm lớp
  it('thu gọn và mở rộng độc lập từng nhóm lớp khi bấm header nhóm', () => {
    renderTable([
      make({ id: 'a', name: 'Phiên lớp A', classId: 'k1', className: 'DHKTPM18ATT' }),
      make({ id: 'b', name: 'Phiên lớp B', classId: 'k2', className: 'DHKTPM18BTT' }),
    ]);

    expect(screen.getByText('Phiên lớp A')).toBeInTheDocument();
    expect(screen.getByText('Phiên lớp B')).toBeInTheDocument();

    const groupBtnA = screen.getByRole('button', { name: /DHKTPM18ATT/ });
    expect(groupBtnA).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(groupBtnA);
    expect(groupBtnA).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Phiên lớp A')).not.toBeInTheDocument();
    expect(screen.getByText('Phiên lớp B')).toBeInTheDocument();

    fireEvent.click(groupBtnA);
    expect(groupBtnA).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Phiên lớp A')).toBeInTheDocument();
  });

  // T1-SUBLIST-08: Tiến độ thu 41/45 (91%) và guard chia 0 (0/0 -> 0%, không bao giờ NaN%)
  it('hiển thị đúng tiến độ thu 41/45 (91%) và guard 0/0 không ra NaN%', () => {
    renderTable([
      make({ id: 's1', fullySubmittedCount: 41, expectedCount: 45 }),
      make({
        id: 's2',
        name: 'Phiên trống',
        classId: 'k2',
        className: 'DHKTPM18BTT',
        fullySubmittedCount: 0,
        expectedCount: 0,
      }),
    ]);

    expect(screen.getByText('41/45')).toBeInTheDocument();
    expect(screen.getByText('91%')).toBeInTheDocument();
    expect(screen.getByText('0/0')).toBeInTheDocument();
    expect(screen.getByText('0%')).toBeInTheDocument();
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
  });

  it('computeSubmissionProgress không làm tròn 199/200 lên 100% và giữ bg-warning khi có lỗi nén dù 100%', () => {
    const almostFull = computeSubmissionProgress(
      make({ fullySubmittedCount: 199, expectedCount: 200 }),
    );
    expect(almostFull.percent).toBe(99);
    expect(almostFull.barToneClass).toBe('bg-warning');

    const fullWithArchiveIssue = computeSubmissionProgress(
      make({ fullySubmittedCount: 45, expectedCount: 45, archiveIssueCount: 1 }),
    );
    expect(fullWithArchiveIssue.percent).toBe(100);
    expect(fullWithArchiveIssue.barToneClass).toBe('bg-warning');
  });
});

describe('SessionTable - cột Tình trạng', () => {
  it('phiên đủ bài hiện ✓ Đủ, không để trống', () => {
    renderTable([make({ fullySubmittedCount: 45, expectedCount: 45 })]);
    expect(screen.getByText('✓ Đủ')).toBeInTheDocument();
  });

  it('phiên đang thu bài hiện tên pha, KHÔNG hiện lý do', () => {
    renderTable([
      make({
        status: 'collecting',
        endTime: new Date(NOW - 60_000).toISOString(),
        neverAttendedCount: 5,
        fullySubmittedCount: 17,
      }),
    ]);
    expect(screen.getByText('Đang thu bài')).toBeInTheDocument();
    expect(screen.queryByText(/vắng thi/)).not.toBeInTheDocument();
  });

  it('phiên đã kết thúc hiện đủ mọi lý do theo thứ tự ưu tiên', () => {
    renderTable([
      make({
        attendedNoSubmissionCount: 3,
        partialCount: 2,
        neverAttendedCount: 1,
        fullySubmittedCount: 16,
      }),
    ]);
    expect(screen.getByText('3 sinh viên vào phòng nhưng không có bài')).toBeInTheDocument();
    expect(screen.getByText('2 sinh viên nộp thiếu file')).toBeInTheDocument();
    expect(screen.getByText('1 sinh viên vắng thi')).toBeInTheDocument();
  });

  it('phiên đã khép hiện nhãn Đã khép', () => {
    renderTable([make({ attentionClosedAt: '2026-09-01T00:00:00.000Z' })]);
    expect(screen.getByText('Đã khép')).toBeInTheDocument();
  });
});

describe('SessionTable - thao tác & Mobile < 820px', () => {
  it('bốn nút icon đều có aria-label, đúng vai điều hướng vs. hành động', () => {
    renderTable([make()]);
    expect(screen.getByRole('link', { name: 'Xem chi tiết phiên' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Chấm điểm' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Khép phiên' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lưu trữ phiên' })).toBeInTheDocument();
  });

  it('link điều hướng trỏ đúng chỗ', () => {
    renderTable([make({ id: 'abc' })]);
    expect(screen.getByRole('link', { name: 'Xem chi tiết phiên' })).toHaveAttribute(
      'href',
      '/teacher/submissions/abc',
    );
    expect(screen.getByRole('link', { name: 'Chấm điểm' })).toHaveAttribute(
      'href',
      '/teacher/grading?sessionId=abc',
    );
  });

  it('bấm Khép phiên và Lưu trữ gọi đúng callback', () => {
    renderTable([make({ id: 'abc' })]);
    fireEvent.click(screen.getByRole('button', { name: 'Khép phiên' }));
    expect(onClose).toHaveBeenCalledWith('abc', true);

    fireEvent.click(screen.getByRole('button', { name: 'Lưu trữ phiên' }));
    expect(onArchive).toHaveBeenCalledWith('abc', true);
  });

  it('bấm Bỏ lưu trữ gọi onArchive với on=false', () => {
    renderTable([make({ id: 'abc', archivedAt: '2026-09-01T00:00:00.000Z' })]);
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ lưu trữ' }));
    expect(onArchive).toHaveBeenCalledWith('abc', false);
  });

  // T1-SUBLIST-10: Mobile Cards < 820px
  it('dưới 820px chuyển sang danh sách thẻ <ul role="list"> và bỏ <table>', () => {
    const mm = mockMatchMedia(true);
    try {
      const { container } = renderTable([make({ id: 'abc' })]);
      expect(container.querySelector('table')).toBeNull();
      expect(screen.getByRole('list')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Xem chi tiết phiên' })).toHaveAttribute(
        'href',
        '/teacher/submissions/abc',
      );
      expect(screen.getByRole('button', { name: 'Khép phiên' })).toBeInTheDocument();
    } finally {
      mm.restore();
    }
  });
});
