import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { ManualCriterionCard } from './ManualCriterionCard';
import { hueFor } from './AnswerPane';

function card(props: Record<string, unknown> = {}) {
  return render(
    <ManualCriterionCard
      index={0}
      description="Xử lý nhất quán dữ liệu"
      maxPoints={4}
      draft={{ criterionId: 'c1', verdict: 'not_met', points: 0 }}
      active={true}
      onActivate={vi.fn()}
      onChange={vi.fn()}
      {...props}
    />,
  );
}

describe('ManualCriterionCard', () => {
  it('không bịa phán đoán của AI - không có badge đạt/chưa đạt nào', () => {
    card();
    // CriterionCard (bài AI chấm được) LUÔN có một trong ba nhãn này.
    // Card này thì không - vì không có phán đoán nào để hiện.
    expect(screen.queryByText(/^Đạt$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Đạt một phần/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Chưa đạt/)).not.toBeInTheDocument();
    expect(screen.getByText(/AI chưa chấm tiêu chí này/i)).toBeInTheDocument();
  });

  it('bấm một mức điểm thì báo đúng điểm và đúng verdict suy ra', () => {
    const onChange = vi.fn();
    card({ maxPoints: 4, onChange });

    fireEvent.click(screen.getByRole('button', { name: '4' }));

    expect(onChange).toHaveBeenCalledWith({ points: 4, verdict: 'met' });
  });

  it('bấm 0 thì verdict là not_met', () => {
    const onChange = vi.fn();
    card({ maxPoints: 4, onChange });

    fireEvent.click(screen.getByRole('button', { name: '0' }));

    expect(onChange).toHaveBeenCalledWith({ points: 0, verdict: 'not_met' });
  });

  it('hiện mô tả tiêu chí từ rubric', () => {
    card({ description: 'Chiến lược chịu lỗi', maxPoints: 10 });

    expect(screen.getByText('Chiến lược chịu lỗi')).toBeInTheDocument();
    expect(screen.queryByText(/Tối đa 10 điểm/)).not.toBeInTheDocument();
  });

  it('ô điểm tự nhập chấp nhận số trong khoảng [0, max]', () => {
    const onChange = vi.fn();
    card({ maxPoints: 4, onChange });

    const input = screen.getByLabelText(/Điểm tiêu chí 1/);
    fireEvent.change(input, { target: { value: '2.5' } });
    fireEvent.blur(input);

    expect(onChange).toHaveBeenCalledWith({ points: 2.5, verdict: 'partially_met' });
  });

  it('badgeLabel tùy chỉnh thay câu AI mặc định', () => {
    card({ badgeLabel: 'Nhập điểm theo rubric' });
    expect(screen.getByText('Nhập điểm theo rubric')).toBeInTheDocument();
    expect(screen.queryByText(/AI chưa chấm tiêu chí này/i)).not.toBeInTheDocument();
  });

  it('thu gọn: ẩn form chấm thủ công, vẫn hiện badge trên header', () => {
    card({ active: false });
    expect(screen.getByRole('button', { name: /Mở rộng: Xử lý nhất quán dữ liệu/i })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.queryByText(/Tối đa .* điểm/i)).not.toBeInTheDocument();
    expect(screen.getByText(/AI chưa chấm tiêu chí này/i)).toBeInTheDocument();
    expect(screen.queryByText(/^Chấm thủ công$/)).not.toBeInTheDocument();
  });

  it('viền trái theo hueFor(index), không cứng warning', () => {
    const { container } = card({ index: 1, active: false });
    const stripe = container.querySelector('[style*="border-left-color"], [style*="borderLeftColor"]');
    expect(stripe).toHaveStyle({ borderLeftColor: hueFor(1) });
  });
});
