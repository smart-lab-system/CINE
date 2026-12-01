import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  SubmissionDetailHeader,
  computeDetailCompletionPercent,
} from './SubmissionDetailHeader';

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

describe('SubmissionDetailHeader', () => {
  it('hiển thị breadcrumb về /teacher/submissions, thông tin phiên và 4 thẻ KPI chính xác', () => {
    const onRecheck = vi.fn();
    render(
      <SubmissionDetailHeader
        sessionId="s-1"
        sessionName="Thi CTDLGT DH18"
        sessionCode="CK-CTDL"
        examType="CK"
        courseName="Cấu trúc dữ liệu & Giải thuật"
        className="DHKTPM18ATT"
        roomName="A3-01"
        startTime="2026-08-29T02:00:00.000Z"
        endTime="2026-08-29T04:00:00.000Z"
        displayStatus={{ label: 'Đã kết thúc', variant: 'outline' }}
        totalStudents={45}
        fullySubmitted={41}
        issueCount={2}
        pendingOrAbsentCount={2}
        deliverableNames={['Cau1.docx', 'src.zip']}
        isRechecking={false}
        onRecheck={onRecheck}
      />,
    );

    expect(screen.getByRole('link', { name: 'Quản lý bài thu' })).toHaveAttribute(
      'href',
      '/teacher/submissions',
    );
    expect(screen.getByRole('heading', { name: 'Thi CTDLGT DH18' })).toBeInTheDocument();
    expect(screen.getByText('Đã kết thúc')).toBeInTheDocument();
    expect(screen.getByText('41/45')).toBeInTheDocument();
    expect(screen.getByText('91%')).toBeInTheDocument();
    expect(screen.getByText('Cau1.docx, src.zip')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Kiểm lại' }));
    expect(onRecheck).toHaveBeenCalledTimes(1);

    expect(screen.getByRole('link', { name: 'Chấm điểm' })).toHaveAttribute(
      'href',
      '/teacher/grading?sessionId=s-1',
    );
  });

  it('computeDetailCompletionPercent bảo vệ chia 0 và không làm tròn 199/200 lên 100%', () => {
    expect(computeDetailCompletionPercent(0, 0)).toBe(0);
    expect(computeDetailCompletionPercent(199, 200)).toBe(99);
    expect(computeDetailCompletionPercent(45, 45)).toBe(100);
    expect(computeDetailCompletionPercent(46, 45)).toBe(100);
  });
});
