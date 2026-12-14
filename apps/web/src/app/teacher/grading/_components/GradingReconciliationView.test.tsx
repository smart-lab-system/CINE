import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { GradingReconciliationView } from './GradingReconciliationView';
import type { SessionReconciliationView } from '@/lib/api/grading-evidence';

const sampleReconcile: SessionReconciliationView = {
  sessionId: 'sess-1',
  excludeFlagged: false,
  flaggedCases: ['tc_edge_empty'],
  counts: {
    total: 1,
    matched: 0,
    mismatched: 1,
    flaggedImpacted: 1,
  },
  items: [
    {
      resultId: 'r1',
      studentMssv: '22120145',
      studentName: 'Nguyễn Minh Khôi',
      score: 7.5,
      rubricErrors: [{ ruleKey: 'R05', note: 'Quá giờ ở tập dữ liệu lớn' }],
      compileOk: true,
      effectivePass: 6,
      effectiveTotal: 8,
      probeCount: 2,
      totalWallMs: 2050,
      reconcileStatus: 'flagged_impact',
      badge: 'Ảnh hưởng ca gắn cờ',
      detail: 'Sai ở ca đang gắn cờ rà soát.',
      decision: null,
    },
  ],
};

describe('GradingReconciliationView', () => {
  it('renders both sides, toggles excludeFlagged simulation, and triggers teacher decision', () => {
    const onToggleExcludeFlagged = vi.fn();
    const onDecide = vi.fn();

    render(
      <GradingReconciliationView
        sessionId="sess-1"
        data={sampleReconcile}
        excludeFlagged={false}
        onToggleExcludeFlagged={onToggleExcludeFlagged}
        onDecide={onDecide}
      />,
    );

    expect(screen.getByText(/Vế 1: Phiên chấm điểm/)).toBeTruthy();
    expect(screen.getByText(/Vế 2: Kết quả chạy kiểm thử/)).toBeTruthy();

    fireEvent.click(screen.getByLabelText(/Mô phỏng bỏ qua ca đang gắn cờ/));
    expect(onToggleExcludeFlagged).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByRole('button', { name: 'Rà soát điểm' }));
    expect(onDecide).toHaveBeenCalledWith('r1', 'review');
  });
});
