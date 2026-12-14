import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SandboxEvidenceInspector } from './SandboxEvidenceInspector';
import type { ResultEvidenceView } from '@/lib/api/grading-evidence';

vi.mock('@/hooks/useGradingEvidence', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/useGradingEvidence')>();
  return {
    ...actual,
    useCapturePngObjectUrl: () => ({
      url: 'blob:mock-console-png',
      loading: false,
      error: null,
    }),
    useCaptureRaw: () => ({
      data: {
        id: 'cap-1',
        sealId: 'SEAL-22120145-TC_EDGE_EM-A1B2C3D4',
        caseName: 'tc_edge_empty',
        status: 'fail',
        workerNode: 'worker-01',
        language: 'cpp',
        compilerCmd: 'g++ -std=c++17 main.cpp',
        compileOk: true,
        compileMs: 120,
        compileLog: '',
        runCmd: './student_bin < tc_edge_empty.in',
        stdinText: '0\n',
        expectedText: '',
        rawStdout: 'Danh sach rong\n',
        rawStderr: '',
        exitCode: 0,
        wallMs: 11,
        capturedAt: '2026-12-14T08:00:00.000Z',
        integrityValid: true,
      },
      isLoading: false,
    }),
  };
});

const sampleEvidence: ResultEvidenceView = {
  resultId: 'r1',
  sessionId: 'sess-1',
  studentMssv: '22120145',
  studentName: 'Nguyễn Minh Khôi',
  score: 7.5,
  status: 'ai_graded',
  compile: { ok: true, compiler: 'g++ 13', ms: 120, log: '' },
  host: { hostname: 'worker-01', runtime: 'linux', workerVersion: '2.4', cpuModel: 'x86_64' },
  aborted: false,
  injectionSuspected: false,
  totalWallMs: 30,
  hasSourceSnapshot: true,
  verdictErrors: [],
  cases: [
    {
      key: 'bundle:tc_edge_empty',
      name: 'tc_edge_empty',
      group: 'edge',
      origin: 'bundle',
      status: 'fail',
      ms: 11,
      input: '0\n',
      expected: '',
      actual: 'Danh sach rong\n',
      diff: '+Danh sach rong',
      toolCallId: 'tc-1',
      injectionSuspected: false,
      linkedRules: [],
      capture: {
        id: 'cap-1',
        sealId: 'SEAL-22120145-TC_EDGE_EM-A1B2C3D4',
        workerNode: 'worker-01',
        capturedAt: '2026-12-14T08:00:00.000Z',
        integrityValid: true,
        hasPng: true,
      },
    },
  ],
};

describe('SandboxEvidenceInspector', () => {
  it('renders Master-Detail diff and inline Worker Console PNG capture without raw JSON clutter', () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <SandboxEvidenceInspector resultId="r1" initialEvidence={sampleEvidence} />
      </QueryClientProvider>,
    );

    expect(screen.getByText('Bộ kiểm thử chuẩn của đề')).toBeTruthy();
    expect(screen.getByText(/Bằng chứng chạy thực từ máy chấm \(Console nguyên bản\)/)).toBeTruthy();
    expect(screen.getByAltText(/Ảnh chụp console nguyên bản/)).toBeTruthy();
    expect(screen.queryByText(/Raw Sandbox JSON/i)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Xem song song 3 cột' }));
    expect(screen.getByText('Đáp án chuẩn')).toBeTruthy();
    expect(screen.getByText('Bài làm in ra')).toBeTruthy();
  });
});
