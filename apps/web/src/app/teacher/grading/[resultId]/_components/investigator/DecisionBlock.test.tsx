import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DecisionBlock } from './DecisionBlock';

let groupsMock = () => ({ data: [] as { key: string; resultIds: string[] }[], isSuccess: true });
const confirmMutate = vi.fn();
let confirmState = {
  mutate: confirmMutate,
  isPending: false,
  isError: false,
  error: null as Error | null,
  data: undefined as { confirmed: number; skipped: { reason: string }[] } | undefined,
};

vi.mock('@/hooks/useReviewGroups', () => ({
  useReviewGroups: () => groupsMock(),
  useConfirmReviewGroup: () => confirmState,
}));

beforeEach(() => {
  confirmMutate.mockClear();
  groupsMock = () => ({ data: [], isSuccess: true });
  confirmState = { mutate: confirmMutate, isPending: false, isError: false, error: null, data: undefined };
});

describe('DecisionBlock', () => {
  it('hiện "Mức chắc chắn: 90%" khi confidence = 0.9 và không tạm dừng (§5.8b)', () => {
    render(
      <DecisionBlock
        sessionId="s1"
        resultId="r1"
        status="flagged_for_review"
        currentScore={6}
        confidence={0.9}
        paused={false}
        onOpenManualScore={vi.fn()}
      />,
    );
    expect(screen.getByText(/Mức chắc chắn:/)).toBeInTheDocument();
    expect(screen.getByText('90%')).toBeInTheDocument();
  });

  it('hiện "Chưa đo được" khi confidence === null hoặc paused === true, không bịa số %', () => {
    const { rerender } = render(
      <DecisionBlock
        sessionId="s1"
        resultId="r1"
        status="flagged_for_review"
        currentScore={6}
        confidence={null}
        paused={false}
        onOpenManualScore={vi.fn()}
      />,
    );
    expect(screen.getByText('Chưa đo được')).toBeInTheDocument();

    rerender(
      <DecisionBlock
        sessionId="s1"
        resultId="r1"
        status="flagged_for_review"
        currentScore={6}
        confidence={0.9}
        paused={true}
        onOpenManualScore={vi.fn()}
      />,
    );
    rerender(
      <DecisionBlock
        sessionId="s1"
        resultId="r1"
        status="flagged_for_review"
        currentScore={6}
        confidence={Number.NaN}
        paused={false}
        onOpenManualScore={vi.fn()}
      />,
    );
    expect(screen.getByText('Chưa đo được')).toBeInTheDocument();
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
  });

  it('bài chưa ghi nhận thuộc nhóm duyệt nhanh hiện nút "Chấp nhận điểm 6,0" và "Chấm thủ công…"', () => {
    groupsMock = () => ({ data: [{ key: 'g1', resultIds: ['r1'] }], isSuccess: true });
    const onOpenManualScore = vi.fn();
    render(
      <DecisionBlock
        sessionId="s1"
        resultId="r1"
        status="flagged_for_review"
        currentScore={6}
        confidence={0.85}
        paused={false}
        onOpenManualScore={onOpenManualScore}
      />,
    );
    expect(screen.getByRole('button', { name: 'Chấp nhận điểm 6,0' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Chấm thủ công…' }));
    expect(onOpenManualScore).toHaveBeenCalledTimes(1);
  });

  it('bài đã finalized hiện "Bạn đã ghi nhận bài này.", ẩn nút Chấp nhận điểm, vẫn giữ nút "Chấm thủ công…" hoạt động', () => {
    groupsMock = () => ({ data: [{ key: 'g1', resultIds: ['r1'] }], isSuccess: true });
    const onOpenManualScore = vi.fn();
    render(
      <DecisionBlock
        sessionId="s1"
        resultId="r1"
        status="finalized"
        currentScore={6}
        confidence={0.9}
        paused={false}
        onOpenManualScore={onOpenManualScore}
      />,
    );
    expect(screen.getByText('Bạn đã ghi nhận bài này.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Chấp nhận điểm/ })).not.toBeInTheDocument();
    const manualBtn = screen.getByRole('button', { name: 'Chấm thủ công…' });
    expect(manualBtn).toBeEnabled();
    fireEvent.click(manualBtn);
    expect(onOpenManualScore).toHaveBeenCalledTimes(1);
  });
});
