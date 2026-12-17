import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { formatLanguageBreakdownLine, JplagFindingsPanel } from './JplagFindingsPanel';
import type { IdeExtensionJplagRun } from '@/lib/api/ide-utilities';

const listSessionJplagRuns = vi.fn();
const retryJplagVsModel = vi.fn();
const getJplagRunComparison = vi.fn();

vi.mock('@/lib/api/ide-utilities', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api/ide-utilities')>(
    '@/lib/api/ide-utilities',
  );
  return {
    ...actual,
    listSessionJplagRuns: (...args: unknown[]) => listSessionJplagRuns(...args),
    retryJplagVsModel: (...args: unknown[]) => retryJplagVsModel(...args),
    getJplagRunComparison: (...args: unknown[]) => getJplagRunComparison(...args),
  };
});

vi.mock('@/components/jplag/jplag-comparison-viewer', () => ({
  JplagComparisonViewer: () => <div data-testid="viewer" />,
}));

function renderPanel() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <JplagFindingsPanel sessionId="sess-1" />
    </QueryClientProvider>,
  );
}

function baseRun(partial: Partial<IdeExtensionJplagRun>): IdeExtensionJplagRun {
  return {
    id: 'run-1',
    examSessionId: 'sess-1',
    extensionPk: 'pk-1',
    versionId: 'ver-1',
    extensionIdentifier: 'pub.ext',
    extensionVersion: '1.0.0',
    kind: 'vs_model',
    status: 'completed',
    trigger: 'scan',
    language: 'javascript',
    studentMssv: null,
    requiredDeliverableId: null,
    submissionId: null,
    similarityText: 0.4,
    similarityLanguage: 0.5,
    languageBreakdown: null,
    error: null,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...partial,
  };
}

describe('JplagFindingsPanel graceful failures', () => {
  beforeEach(() => {
    listSessionJplagRuns.mockReset();
    retryJplagVsModel.mockReset();
    getJplagRunComparison.mockReset();
  });

  it('shows partial status, text compare only, and language note when SWC failed', async () => {
    listSessionJplagRuns.mockResolvedValue([
      baseRun({
        status: 'completed',
        similarityText: 0.42,
        similarityLanguage: null,
        error: 'language: SWC không transform được a.jsx (javascript): boom',
      }),
    ]);
    getJplagRunComparison.mockResolvedValue({
      profile: 'text',
      cliLanguage: null,
      similarity: 0.42,
      firstSubmission: 'a',
      secondSubmission: 'b',
      reportUrl: null,
      comparison: null,
    });

    renderPanel();

    expect(await screen.findByText('Xong (một phần)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xem so sánh' })).toBeInTheDocument();
    expect(screen.getByText(/SWC không transform được/)).toBeInTheDocument();
    // Tạm ẩn nút Chạy lại (SHOW_JPLAG_RETRY_BUTTON = false)
    expect(screen.queryByRole('button', { name: 'Chạy lại' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Xem so sánh' }));

    expect(await screen.findByRole('button', { name: 'Văn bản' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ngôn ngữ' })).not.toBeInTheDocument();
  });

  it('maps no_normalized_snippet and hides retry', async () => {
    listSessionJplagRuns.mockResolvedValue([
      baseRun({
        status: 'failed',
        similarityText: null,
        similarityLanguage: null,
        error: 'no_normalized_snippet: Extension không có snippet đã chuẩn hóa.',
      }),
    ]);

    renderPanel();

    expect(await screen.findByText('Chưa hỗ trợ định dạng extension này')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Chạy lại' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Xem so sánh' })).not.toBeInTheDocument();
  });

  it('shows weighted % and per-language breakdown line', async () => {
    listSessionJplagRuns.mockResolvedValue([
      baseRun({
        similarityLanguage: 0.7,
        languageBreakdown: {
          weightedSimilarity: 0.7,
          primaryLanguage: 'javascript',
          byLanguage: {
            java: {
              similarity: 0.4,
              weight: 2,
              cliLanguage: 'java',
              reportKey: 'r-java',
              comparisonKey: 'c-java',
            },
            javascript: {
              similarity: 0.8,
              weight: 6,
              cliLanguage: 'javascript',
              reportKey: 'r-js',
              comparisonKey: 'c-js',
            },
          },
        },
      }),
    ]);

    renderPanel();

    expect(await screen.findByText('70.0%')).toBeInTheDocument();
    expect(screen.getByText(/java 40% \(2\) · javascript 80% \(6\)/)).toBeInTheDocument();
    expect(screen.getByText(/Văn bản 40\.0%/)).toBeInTheDocument();
    expect(screen.getByText(/Ngôn ngữ 70\.0%/)).toBeInTheDocument();
  });

  it('ranks findings by max similarity and shows kind badges', async () => {
    listSessionJplagRuns.mockResolvedValue([
      baseRun({
        id: 'low',
        extensionIdentifier: 'low.ext',
        similarityText: 0.2,
        similarityLanguage: 0.1,
      }),
      baseRun({
        id: 'high',
        extensionIdentifier: 'high.ext',
        kind: 'vs_student',
        studentMssv: '21520001',
        similarityText: 0.3,
        similarityLanguage: 0.9,
      }),
    ]);

    renderPanel();

    expect(await screen.findByText(/2 mục · sắp xếp theo độ tương đồng cao nhất/)).toBeInTheDocument();
    expect(screen.getByText('Đáp án mẫu')).toBeInTheDocument();
    expect(screen.getByText('Bài nộp')).toBeInTheDocument();
    expect(screen.getByText(/MSSV 21520001/)).toBeInTheDocument();

    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('high.ext');
    expect(items[1]).toHaveTextContent('low.ext');
  });
});

describe('formatLanguageBreakdownLine', () => {
  it('formats entries', () => {
    expect(
      formatLanguageBreakdownLine({
        weightedSimilarity: 0.7,
        primaryLanguage: 'javascript',
        byLanguage: {
          java: {
            similarity: 0.4,
            weight: 2,
            cliLanguage: 'java',
            reportKey: 'r',
            comparisonKey: 'c',
          },
        },
      }),
    ).toBe('java 40% (2)');
  });
});
