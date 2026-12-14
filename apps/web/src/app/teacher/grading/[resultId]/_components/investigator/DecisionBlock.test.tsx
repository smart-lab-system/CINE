import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DecisionBlock } from './DecisionBlock';

type GroupsState = { data: { key: string; resultIds: string[] }[] | undefined; isSuccess: boolean };
let groupsMock = (): GroupsState => ({ data: [], isSuccess: true });
/** Tham số `useReviewGroups` nhận ở lần render gần nhất - `undefined` là query tắt (hook: `enabled: Boolean(id)`). */
const reviewGroupsArg = vi.fn();
const confirmMutate = vi.fn();
let confirmState = {
  mutate: confirmMutate,
  isPending: false,
  isError: false,
  error: null as Error | null,
  data: undefined as { confirmed: number; skipped: { reason: string }[] } | undefined,
};

vi.mock('@/hooks/useReviewGroups', () => ({
  useReviewGroups: (sessionId: string | undefined) => {
    reviewGroupsArg(sessionId);
    return groupsMock();
  },
  useConfirmReviewGroup: () => confirmState,
}));

beforeEach(() => {
  confirmMutate.mockClear();
  reviewGroupsArg.mockClear();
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

  it('bài rubric chung (qs vắng) vẫn hỏi danh sách nhóm của phiên', () => {
    render(<DecisionBlock sessionId="s1" resultId="r1" status="flagged_for_review" currentScore={6} onOpenManualScore={vi.fn()} />);
    expect(reviewGroupsArg).toHaveBeenLastCalledWith('s1');
    expect(screen.getByText(/không nằm trong nhóm duyệt nhanh nào/)).toBeInTheDocument();
  });
});

/**
 * Spec B §5.9 (task 9): bài rubric theo câu hỏi không thuộc nhóm lỗi nào - nó là nhóm một bài của khoá `qs:<resultId>`
 * ở cùng endpoint xác nhận. Nút không được phụ thuộc danh sách nhóm.
 */
describe('DecisionBlock - bài rubric theo câu hỏi (qs)', () => {
  const renderQs = (over: Partial<React.ComponentProps<typeof DecisionBlock>> = {}) =>
    render(
      <DecisionBlock
        sessionId="s1"
        resultId="r1"
        status="flagged_for_review"
        currentScore={7}
        qs
        onOpenManualScore={vi.fn()}
        {...over}
      />,
    );

  it('đang chờ duyệt và có điểm: có nút "Chấp nhận điểm 7,0", bấm gửi khoá qs:<resultId> với đúng bài này', () => {
    // Danh sách nhóm có, nhưng không nhóm nào chứa bài: đúng như máy chủ trả cho bài QS.
    groupsMock = () => ({ data: [{ key: 'g1', resultIds: ['khac'] }], isSuccess: true });
    renderQs();
    fireEvent.click(screen.getByRole('button', { name: 'Chấp nhận điểm 7,0' }));
    expect(confirmMutate).toHaveBeenCalledTimes(1);
    expect(confirmMutate).toHaveBeenCalledWith({ key: 'qs:r1', resultIds: ['r1'] });
    expect(screen.queryByText(/không nằm trong nhóm duyệt nhanh nào/)).not.toBeInTheDocument();
  });

  it('không chờ và không hỏi danh sách nhóm: nhóm chưa tải vẫn có nút, và query nhóm bị tắt', () => {
    groupsMock = () => ({ data: undefined, isSuccess: false });
    renderQs();
    expect(screen.getByRole('button', { name: 'Chấp nhận điểm 7,0' })).toBeInTheDocument();
    expect(reviewGroupsArg).toHaveBeenLastCalledWith(undefined);
  });

  it('chưa có điểm: không có nút chấp nhận, nhưng vẫn chấm tay được', () => {
    renderQs({ currentScore: null });
    expect(screen.queryByRole('button', { name: /Chấp nhận điểm/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/không nằm trong nhóm duyệt nhanh nào/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Chấm thủ công…' })).toBeEnabled();
  });

  it('không ở trạng thái chờ duyệt (đang chấm, đã ghi nhận): không có nút chấp nhận', () => {
    const { rerender } = renderQs({ status: 'ai_graded' });
    expect(screen.queryByRole('button', { name: /Chấp nhận điểm/ })).not.toBeInTheDocument();
    rerender(
      <DecisionBlock sessionId="s1" resultId="r1" status="teacher_reviewed" currentScore={7} qs onOpenManualScore={vi.fn()} />,
    );
    expect(screen.queryByRole('button', { name: /Chấp nhận điểm/ })).not.toBeInTheDocument();
    expect(screen.getByText('Bạn đã ghi nhận bài này.')).toBeInTheDocument();
  });
});
