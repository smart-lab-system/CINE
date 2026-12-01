import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { formatLanguageBreakdownLine, JplagFindingsPanel } from './JplagFindingsPanel';
import type { IdeExtensionJplagRun } from '@/lib/api/ide-utilities';

const listSessionJplagRuns = vi.fn();
const retryJplagVsModel = vi.fn();

vi.mock('@/lib/api/ide-utilities', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api/ide-utilities')>(
    '@/lib/api/ide-utilities',
  );
  return {
    ...actual,
    listSessionJplagRuns: (...args: unknown[]) => listSessionJplagRuns(...args),
    retryJplagVsModel: (...args: unknown[]) => retryJplagVsModel(...args),
    getJplagRunComparison: vi.fn(),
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
  });

  it('shows partial status, text view only, and language note when SWC failed', async () => {
    listSessionJplagRuns.mockResolvedValue([
      baseRun({
        status: 'completed',
        similarityText: 0.42,
        similarityLanguage: null,
        error: 'language: SWC không transform được a.jsx (javascript): boom',
      }),
    ]);

    renderPanel();

    expect(await screen.findByText('Xong (một phần)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xem text' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Xem language' })).not.toBeInTheDocument();
    expect(screen.getByText(/SWC không transform được/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Chạy lại' })).toBeInTheDocument();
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
    expect(screen.queryByRole('button', { name: 'Xem text' })).not.toBeInTheDocument();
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
