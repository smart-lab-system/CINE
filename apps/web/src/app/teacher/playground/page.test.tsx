import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import TeacherPlaygroundPage from './page';
import type { PlaygroundRun } from '@/lib/api/playground';

const h = vi.hoisted(() => ({
  createFromResult: vi.fn(),
  execute: vi.fn(),
  get: vi.fn(),
  open: vi.fn(),
  params: '',
}));

vi.mock('@/lib/playground-grading-launch', async () => {
  const actual = await vi.importActual<typeof import('@/lib/playground-grading-launch')>(
    '@/lib/playground-grading-launch',
  );
  return {
    gradingPreviewRedirectUrl: actual.gradingPreviewRedirectUrl,
    openGradingPreview: (url: string) => h.open(url),
  };
});

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(h.params),
}));

vi.mock('@/lib/api/playground', () => ({
  createPlaygroundRunFromGradingResult: (...args: unknown[]) => h.createFromResult(...args),
  executePlaygroundRun: (...args: unknown[]) => h.execute(...args),
  getPlaygroundRun: (...args: unknown[]) => h.get(...args),
  createPlaygroundRun: vi.fn(),
  createSampleExpressRun: vi.fn(),
  createSampleSpringBootRun: vi.fn(),
  createSampleStaticRun: vi.fn(),
  createSampleViteReactRun: vi.fn(),
  stopPlaygroundRun: vi.fn(),
  uploadPlaygroundRun: vi.fn(),
}));

function run(over: Partial<PlaygroundRun> = {}): PlaygroundRun {
  return {
    id: 'run-1',
    language: 'static',
    status: 'running',
    entryPath: 'index.html',
    entryDetection: 'auto',
    candidates: ['index.html'],
    filePaths: ['index.html'],
    console: { compileLog: null, stdout: null, stderr: null, exitCode: null },
    previewUrl: 'http://preview.test/',
    expiresAt: null,
    error: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    finishedAt: null,
    ...over,
  };
}

describe('TeacherPlaygroundPage từ bàn chấm', () => {
  beforeEach(() => {
    h.params = '';
    h.createFromResult.mockReset();
    h.execute.mockReset();
    h.get.mockReset();
    h.execute.mockResolvedValue(run({ status: 'queued', previewUrl: null }));
    h.get.mockImplementation(async () => run());
    h.open.mockReset();
  });

  it('có preview thì chuyển tab sang giao diện bài, không ở form thử nghiệm', async () => {
    h.params = 'resultId=res-1&fromGrading=1&sessionId=sess-1';
    h.createFromResult.mockResolvedValue(run());

    render(<TeacherPlaygroundPage />);

    expect(await screen.findByRole('heading', { name: 'Đang mở giao diện' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Thử nghiệm' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Dừng preview/ })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(h.open).toHaveBeenCalledWith('http://preview.test/');
    });
    expect(h.execute).not.toHaveBeenCalled();
  });

  it('bài đã có entry thì chạy rồi chuyển sang preview', async () => {
    h.params = 'resultId=res-1&fromGrading=1&sessionId=sess-1';
    h.createFromResult.mockResolvedValue(
      run({ status: 'created', previewUrl: null, language: 'vite-react' }),
    );
    h.execute.mockResolvedValue(
      run({ status: 'running', previewUrl: 'http://preview.test/', language: 'vite-react' }),
    );

    render(<TeacherPlaygroundPage />);

    await waitFor(() => {
      expect(h.execute).toHaveBeenCalledWith('run-1');
    });
    await waitFor(() => {
      expect(h.open).toHaveBeenCalledWith('http://preview.test/');
    });
  });

  it('nhiều file HTML thì chọn file trước, chưa chuyển tab', async () => {
    h.params = 'resultId=res-1&fromGrading=1';
    h.createFromResult.mockResolvedValue(
      run({
        status: 'needs_entry',
        previewUrl: null,
        entryPath: null,
        candidates: ['a.html', 'b.html'],
      }),
    );

    render(<TeacherPlaygroundPage />);

    expect(await screen.findByText('Chọn file HTML để mở')).toBeInTheDocument();
    expect(h.open).not.toHaveBeenCalled();
    expect(h.execute).not.toHaveBeenCalled();

    h.execute.mockResolvedValue(run({ previewUrl: 'http://preview.test/b.html' }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'b.html' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mở file này' }));

    await waitFor(() => {
      expect(h.execute).toHaveBeenCalledWith('run-1', 'b.html');
    });
    await waitFor(() => {
      expect(h.open).toHaveBeenCalledWith('http://preview.test/b.html');
    });
  });

  it('lỗi khởi động thì ở lại tab và hiện lỗi', async () => {
    h.params = 'resultId=res-1&fromGrading=1';
    h.createFromResult.mockResolvedValue(
      run({ status: 'failed', previewUrl: null, error: 'không tìm thấy file .html' }),
    );

    render(<TeacherPlaygroundPage />);

    expect(await screen.findByText('không tìm thấy file .html')).toBeInTheDocument();
    expect(h.open).not.toHaveBeenCalled();
  });

  it('trang thử nghiệm tay không tự chuyển preview', () => {
    h.params = '';
    render(<TeacherPlaygroundPage />);
    expect(screen.getByRole('heading', { name: 'Thử nghiệm' })).toBeInTheDocument();
    expect(h.createFromResult).not.toHaveBeenCalled();
    expect(h.open).not.toHaveBeenCalled();
  });
});
