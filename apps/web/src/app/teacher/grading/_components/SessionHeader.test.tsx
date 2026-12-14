import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { SessionHeader } from './SessionHeader';
import type { SessionOverviewItem } from '@/lib/api/submissions';

vi.mock('./RegradeButton', () => ({
  RegradeButton: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));
vi.mock('./BackToListLink', () => ({
  BackToListLink: () => <a href="/teacher/grading">Đổi phiên</a>,
}));

const session = {
  id: 's1',
  code: 'GK-N01',
  name: 'Giữa kỳ N01',
  classId: 'c1',
  className: 'CTDL-N01',
  roomName: 'Phòng B1',
  status: 'completed',
  examType: 'GK',
  semesterName: 'HK1 2026-2027',
  startTime: '2026-11-20T08:00:00.000Z',
  rubricId: 'rub-1',
  rubricVersion: 2,
  rosterKnown: true,
  expectedCount: 40,
  fullySubmittedCount: 38,
  partialCount: 2,
  attendedNoSubmissionCount: 0,
  neverAttendedCount: 0,
} as SessionOverviewItem;

describe('SessionHeader', () => {
  it('"Đổi phiên" nằm khối trái với tiêu đề, không cùng group với "Chốt điểm phiên"', () => {
    render(<SessionHeader session={session} sessionId="s1" resultCount={5} systemFailed={0} remaining={0} />);
    const back = screen.getByRole('link', { name: 'Đổi phiên' });
    const finalize = screen.getByRole('link', { name: 'Chốt điểm phiên' });
    const title = screen.getByRole('heading', { level: 1, name: session.name });
    // Back nằm hàng badge; title cùng cột trái (ông của back).
    expect(back.parentElement?.parentElement).toContainElement(title);
    expect(finalize.parentElement).not.toBe(title.parentElement);
  });

  it('hiện "Xem bước chuẩn bị" khi có prepareReviewHref (phase list)', () => {
    render(
      <SessionHeader
        session={session}
        sessionId="s1"
        resultCount={5}
        systemFailed={0}
        prepareReviewHref="/teacher/grading?sessionId=s1&view=prepare"
      />,
    );
    expect(screen.getByRole('link', { name: 'Xem bước chuẩn bị' })).toHaveAttribute(
      'href',
      '/teacher/grading?sessionId=s1&view=prepare',
    );
  });

  it('khi sẵn sàng chốt (remaining=0, chưa chốt hết): "Chốt điểm phiên" là nút chính', () => {
    render(<SessionHeader session={session} sessionId="s1" resultCount={5} systemFailed={0} remaining={0} allFinalized={false} />);
    const link = screen.getByRole('link', { name: 'Chốt điểm phiên' });
    expect(link.className).toContain('bg-accent-strong');
    expect(screen.queryByText(/bài chưa xong/)).not.toBeInTheDocument();
  });

  it('khi còn bài chưa xong (remaining>0): "Chốt điểm phiên" là nút phụ và nêu số bài còn lại', () => {
    render(<SessionHeader session={session} sessionId="s1" resultCount={5} systemFailed={0} remaining={2} allFinalized={false} />);
    const link = screen.getByRole('link', { name: 'Chốt điểm phiên' });
    expect(link.className).not.toContain('bg-accent-strong');
    expect(link.className).toContain('bg-surface');
    const hint = screen.getByText('Còn 2 bài chưa xong');
    expect(hint).toBeInTheDocument();
    // Hint nằm cùng khối action với nút chốt (cột phải).
    expect(hint.parentElement).toContainElement(link);
  });

  it('khi mọi bài đã chốt (allFinalized=true): "Chốt điểm phiên" là nút phụ và không có chú thích còn bài chưa xong', () => {
    render(<SessionHeader session={session} sessionId="s1" resultCount={5} systemFailed={0} remaining={0} allFinalized />);
    const link = screen.getByRole('link', { name: 'Chốt điểm phiên' });
    expect(link.className).not.toContain('bg-accent-strong');
    expect(link.className).toContain('bg-surface');
    expect(screen.queryByText(/bài chưa xong/)).not.toBeInTheDocument();
  });

  it('khi đang ở trang chuẩn bị chấm (phase="prepare"): không hiện nút Chốt điểm phiên hay Xem bước chuẩn bị', () => {
    render(
      <SessionHeader
        session={session}
        sessionId="s1"
        resultCount={0}
        systemFailed={0}
        prepareReviewHref="/teacher/grading?sessionId=s1&view=prepare"
        phase="prepare"
      />,
    );
    expect(screen.queryByRole('link', { name: 'Chốt điểm phiên' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Chốt điểm phiên' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Xem bước chuẩn bị' })).not.toBeInTheDocument();
    expect(screen.getByText('Chưa bắt đầu chấm')).toBeInTheDocument();
  });

  it('khi đang chấm AI (phase="running"): không hiện nút Chốt điểm phiên', () => {
    render(
      <SessionHeader
        session={session}
        sessionId="s1"
        resultCount={5}
        systemFailed={0}
        remaining={3}
        phase="running"
      />,
    );
    expect(screen.queryByRole('link', { name: 'Chốt điểm phiên' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Chốt điểm phiên' })).not.toBeInTheDocument();
  });
});
