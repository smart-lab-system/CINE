import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { DossierHeader } from './DossierHeader';

const mockGetSubmissionDownload = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/audit', () => ({
  getSubmissionDownload: mockGetSubmissionDownload,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/lib/api/playground', () => ({
  createPlaygroundRunFromGradingResult: vi.fn(),
  PlaygroundHttpError: class PlaygroundHttpError extends Error {},
}));

const baseProps = {
  resultId: 'r1',
  sessionId: 's1',
  sessionName: 'Giữa kỳ N01',
  roomName: 'B2.07',
  mssv: 'SV20120088',
  studentName: 'Nguyễn Văn A',
  status: 'flagged_for_review',
  ungradableReason: null as string | null,
  onOpenManualScore: () => {},
  deliverableType: 'code_project' as const,
  deliverableLanguage: 'python' as string | null,
};

describe('DossierHeader', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSubmissionDownload.mockResolvedValue({
      downloadUrl: 'https://example.test/files/main.py',
      fileName: 'main.py',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        blob: async () => new Blob(['print("hello")\n'], { type: 'text/plain' }),
      }),
    );
  });

  it('ẩn Chạy thử khi bài không thuộc bốn môn web', () => {
    render(<DossierHeader {...baseProps} />);
    expect(screen.queryByRole('button', { name: /Chạy thử/i })).not.toBeInTheDocument();
  });

  it('hiện Chạy thử khi mã môn thuộc bốn môn web và cờ bài nộp sinh viên đã bật', () => {
    vi.stubEnv('NEXT_PUBLIC_PLAYGROUND_STUDENT_CODE_PREVIEW', 'true');
    render(<DossierHeader {...baseProps} courseCode="4220002399" />);
    expect(screen.getByRole('button', { name: /Chạy thử/i })).toBeInTheDocument();
  });

  it('ẩn Chạy thử khi cờ bài nộp sinh viên tắt, dù mã môn thuộc bốn môn web', () => {
    render(<DossierHeader {...baseProps} courseCode="4220002399" />);
    expect(screen.queryByRole('button', { name: /Chạy thử/i })).not.toBeInTheDocument();
  });

  it('shows MSSV, name, session and room', () => {
    render(<DossierHeader {...baseProps} />);
    expect(screen.getAllByText(/SV20120088/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Nguyễn Văn A/)).toBeInTheDocument();
    expect(screen.getAllByText(/Giữa kỳ N01/).length).toBeGreaterThan(0);
    expect(screen.getByText(/B2\.07/)).toBeInTheDocument();
  });

  // T1-VIEW-12: bấm "Mở bài nộp" mở SubmissionPreviewModal ngay tại chỗ, đóng bằng Esc trả focus về nút trigger
  it('"Mở bài nộp" mở SubmissionPreviewModal ngay tại chỗ và Esc đóng modal trả focus về nút mở', async () => {
    render(<DossierHeader {...baseProps} />);
    const openBtn = screen.getByRole('button', { name: /Mở bài nộp/ });
    expect(openBtn).toBeEnabled();
    expect(screen.queryByText('cần backend')).not.toBeInTheDocument();

    openBtn.focus();
    fireEvent.click(openBtn);

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toBeInTheDocument();
    await waitFor(() => {
      expect(mockGetSubmissionDownload).toHaveBeenCalledWith('r1');
    });
    expect(await screen.findByText('print("hello")')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Tải về máy/ })).toBeInTheDocument();

    fireEvent.keyDown(dialog, { key: 'Escape', code: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(openBtn).toHaveFocus();
  });

  it('keeps "Chấm thủ công bài này" enabled on a finalized result (Review Focus #2) and calls the handler, not a local dialog', () => {
    const onOpenManualScore = vi.fn();
    render(<DossierHeader {...baseProps} status="finalized" onOpenManualScore={onOpenManualScore} />);
    const btn = screen.getByRole('button', { name: 'Chấm thủ công bài này' });
    expect(btn).toBeEnabled();
    fireEvent.click(btn);
    expect(onOpenManualScore).toHaveBeenCalled();
  });

  it('ẩn nút "Chấm thủ công bài này" khi không truyền onOpenManualScore (đã gộp vào DecisionBlock)', () => {
    const { onOpenManualScore: _omit, ...withoutManual } = baseProps;
    void _omit;
    render(<DossierHeader {...withoutManual} />);
    expect(screen.queryByRole('button', { name: 'Chấm thủ công bài này' })).not.toBeInTheDocument();
  });
});
