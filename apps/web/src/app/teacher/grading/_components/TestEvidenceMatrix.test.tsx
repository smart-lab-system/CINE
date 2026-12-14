import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { TestEvidenceMatrix } from './TestEvidenceMatrix';
import type { SessionEvidenceMatrixView } from '@/lib/api/grading-evidence';

const sampleMatrix: SessionEvidenceMatrixView = {
  sessionId: 'sess-1',
  columns: [
    {
      name: 'tc_basic',
      group: 'basic',
      passCount: 2,
      compiledCount: 2,
      passRatePct: 100,
      isAnomaly: false,
      isFlagged: false,
    },
    {
      name: 'tc_edge_empty',
      group: 'edge',
      passCount: 0,
      compiledCount: 2,
      passRatePct: 0,
      isAnomaly: true,
      isFlagged: true,
    },
  ],
  rows: [
    {
      resultId: 'r1',
      studentMssv: '22120145',
      studentName: 'Nguyễn Minh Khôi',
      score: 7.5,
      status: 'ai_graded',
      compileOk: true,
      aborted: false,
      injectionSuspected: false,
      passCount: 1,
      totalCases: 2,
      probeCount: 1,
      probeIssues: 1,
      cells: {
        tc_basic: { caseName: 'tc_basic', status: 'pass', ms: 12, captureId: 'c1', diff: null },
        tc_edge_empty: {
          caseName: 'tc_edge_empty',
          status: 'fail',
          ms: 11,
          captureId: 'c2',
          diff: '+Danh sach rong',
        },
      },
    },
  ],
  anomalies: [
    {
      caseName: 'tc_edge_empty',
      group: 'edge',
      failCount: 2,
      compiledCount: 2,
      message: 'Toàn bộ bài đều sai ca này, nên rà soát lại đáp án.',
    },
  ],
  flaggedCases: ['tc_edge_empty'],
  summary: {
    totalSubmissions: 1,
    compiledSubmissions: 2,
    totalBundleRuns: 2,
    totalBundlePass: 1,
    totalProbes: 1,
    probeIssues: 1,
  },
};

describe('TestEvidenceMatrix', () => {
  it('highlights the entire flagged column (header, cells, and footer) and opens quick cell modal', () => {
    const onToggleFlag = vi.fn();
    const { container } = render(
      <TestEvidenceMatrix sessionId="sess-1" matrix={sampleMatrix} onToggleFlag={onToggleFlag} />,
    );

    expect(screen.getByText(/Đã gắn cờ rà soát ca "tc_edge_empty"/)).toBeTruthy();
    expect(container.querySelectorAll('[data-flagged-col="true"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-flagged-cell="true"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-flagged-footer="true"]')).toHaveLength(1);

    fireEvent.click(screen.getByText('Sai'));
    expect(screen.getByRole('dialog', { name: 'Xem nhanh kết quả kiểm thử' })).toBeTruthy();
    expect(screen.getByText('+Danh sach rong')).toBeTruthy();
  });
});
