import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { AdvocatePanel, type AdvocateSuggestionApply } from './AdvocatePanel';
import type { AdvocateOpinion } from '@/lib/api/grading';

function opinion(over: Partial<AdvocateOpinion> = {}): AdvocateOpinion {
  return {
    isCorrect: 'yes',
    reasoning: 'Em ấy mô tả đúng cơ chế bù trừ, chỉ thiếu tên gọi của mẫu thiết kế.',
    evidence: ['ghi một bản ghi trạng thái trung gian'],
    suggestedVerdicts: [{ criterionId: 'c1', suggestedVerdict: 'met', why: 'Đúng nguyên lý.' }],
    unverifiedEvidence: [],
    ...over,
  };
}

const SUGGESTIONS: AdvocateSuggestionApply[] = [
  { criterionId: 'c1', suggestedVerdict: 'met', maxPoints: 4, label: 'Xử lý nhất quán' },
];

function panel(props: Record<string, unknown> = {}) {
  return render(
    <AdvocatePanel
      opinion={opinion()}
      suggestions={SUGGESTIONS}
      hasQuestion
      onApply={vi.fn()}
      {...props}
    />,
  );
}

describe('AdvocatePanel', () => {
  it('nhãn "Phản biện bài làm" và mặc định thu gọn', () => {
    panel();
    const toggle = screen.getByRole('button', { name: /Phản biện bài làm/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(/mô tả đúng cơ chế bù trừ/)).not.toBeInTheDocument();
  });

  it('bấm tiêu đề thì mở / thu gọn lại', () => {
    panel();
    const toggle = screen.getByRole('button', { name: /Phản biện bài làm/i });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/mô tả đúng cơ chế bù trừ/)).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(/mô tả đúng cơ chế bù trừ/)).not.toBeInTheDocument();
  });

  it('controlled: bấm tiêu đề báo onExpandedChange, không tự đổi nếu parent giữ nguyên', () => {
    const onExpandedChange = vi.fn();
    panel({ expanded: false, onExpandedChange });
    fireEvent.click(screen.getByRole('button', { name: /Phản biện bài làm/i }));
    expect(onExpandedChange).toHaveBeenCalledWith(true);
    expect(screen.queryByText(/mô tả đúng cơ chế bù trừ/)).not.toBeInTheDocument();
  });

  it('không hiện dòng footer về điểm / kiểm trích dẫn', () => {
    panel({ opinion: opinion({ unverifiedEvidence: ['câu không có'] }) });
    fireEvent.click(screen.getByRole('button', { name: /Phản biện bài làm/i }));
    expect(screen.queryByText(/không đưa ra điểm/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/ba lớp độc lập/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/trích dẫn không tìm thấy/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/tất cả đều có trong bài làm/i)).not.toBeInTheDocument();
  });

  it('opinion null + chưa có đề bài: nói VÌ SAO, không hiện khối rỗng', () => {
    panel({ opinion: null, hasQuestion: false, suggestions: [] });

    expect(screen.getByText(/chưa có đề bài nên phần phản biện không chạy/i)).toBeInTheDocument();
    expect(screen.queryByText(/không có ai lên tiếng/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('opinion null nhưng CÓ đề bài: lý do cấp bài', () => {
    panel({ opinion: null, hasQuestion: true, suggestions: [] });
    expect(screen.getByText(/Phản biện bài làm không chạy/i)).toBeInTheDocument();
    expect(screen.getByText(/chỉ chạy khi lượt chấm kết luận chưa đạt/i)).toBeInTheDocument();
  });

  it('nút áp kiến nghị do GIẢNG VIÊN bấm, phát ra điểm quy từ mức đánh giá', () => {
    const onApply = vi.fn();
    panel({ onApply });
    fireEvent.click(screen.getByRole('button', { name: /Phản biện bài làm/i }));

    fireEvent.click(screen.getByRole('button', { name: /theo phản biện/i }));
    expect(onApply).toHaveBeenCalledWith('c1', { verdict: 'met', points: 4 });
  });

  it('quy điểm đúng nửa thang cho "đạt một phần"', () => {
    const onApply = vi.fn();
    panel({
      onApply,
      suggestions: [
        {
          criterionId: 'c1',
          suggestedVerdict: 'partially_met',
          maxPoints: 4,
          label: 'Xử lý nhất quán',
        },
      ],
    });
    fireEvent.click(screen.getByRole('button', { name: /Phản biện bài làm/i }));

    fireEvent.click(screen.getByRole('button', { name: /theo phản biện/i }));
    expect(onApply).toHaveBeenCalledWith('c1', { verdict: 'partially_met', points: 2 });
  });

  it('không có kiến nghị thì không có nút - lập luận cả bài vẫn hiện khi mở', () => {
    panel({ suggestions: [] });
    fireEvent.click(screen.getByRole('button', { name: /Phản biện bài làm/i }));
    expect(screen.queryByRole('button', { name: /theo phản biện/i })).not.toBeInTheDocument();
    expect(screen.getByText(/mô tả đúng cơ chế bù trừ/)).toBeInTheDocument();
  });

  it('nhiều kiến nghị → nhiều nút, mỗi nút gắn criterionId riêng', () => {
    const onApply = vi.fn();
    panel({
      onApply,
      suggestions: [
        { criterionId: 'c1', suggestedVerdict: 'met', maxPoints: 4, label: 'Tiêu chí 1' },
        {
          criterionId: 'c2',
          suggestedVerdict: 'partially_met',
          maxPoints: 10,
          label: 'Tiêu chí 2',
        },
      ],
    });
    fireEvent.click(screen.getByRole('button', { name: /Phản biện bài làm/i }));

    const buttons = screen.getAllByRole('button', { name: /theo phản biện/i });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[1]);
    expect(onApply).toHaveBeenCalledWith('c2', { verdict: 'partially_met', points: 5 });
  });

  it('trích dẫn dùng ngoặc kép mở/đóng kiểu “…”', () => {
    const { container } = panel();
    fireEvent.click(screen.getByRole('button', { name: /Phản biện bài làm/i }));
    expect(screen.getByText('“ghi một bản ghi trạng thái trung gian”')).toBeInTheDocument();
    expect(container.textContent).not.toContain('\u201e');
  });
});
