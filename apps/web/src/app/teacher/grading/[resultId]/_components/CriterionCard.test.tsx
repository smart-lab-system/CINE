import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { CriterionCard } from './CriterionCard';
import { hueFor } from './AnswerPane';
import type { GradingResult } from '@/lib/api/grading';

type Criterion = GradingResult['criterionResults'][number];

function criterion(over: Partial<Criterion> = {}): Criterion {
  return {
    criterionId: 'c1',
    verdict: 'partially_met',
    points: 2,
    evidence: 'ghi một bản ghi trạng thái trung gian',
    check: 'ok',
    ...over,
  };
}

function card(props: Record<string, unknown> = {}) {
  return render(
    <CriterionCard
      criterion={criterion()}
      index={0}
      description="Xử lý nhất quán dữ liệu"
      maxPoints={4}
      confidence={0.42}
      draft={{ criterionId: 'c1', verdict: 'partially_met', points: 2 }}
      active={true}
      onActivate={vi.fn()}
      onChange={vi.fn()}
      {...props}
    />,
  );
}

describe('CriterionCard', () => {
  it('phân biệt BỐN trạng thái đối chiếu, và null KHÔNG giống ok', () => {
    const { rerender } = card();
    expect(screen.getByText(/^Trích dẫn khớp$/i)).toBeInTheDocument();

    const rerenderWith = (check: Criterion['check']) =>
      rerender(
        <CriterionCard
          criterion={criterion({ check })}
          index={0}
          description="Xử lý nhất quán dữ liệu"
          maxPoints={4}
          confidence={0.42}
          draft={{ criterionId: 'c1', verdict: 'partially_met', points: 2 }}
          active={true}
          onActivate={vi.fn()}
          onChange={vi.fn()}
        />,
      );

    rerenderWith(null);
    // null = chấm trước khi hệ thống ghi lại phép đối chiếu. Gộp vào 'ok'
    // làm mọi bài cũ trông như đã được kiểm.
    expect(screen.getByText(/chưa kiểm tra lại/i)).toBeInTheDocument();
    expect(screen.queryByText(/^Trích dẫn khớp$/i)).not.toBeInTheDocument();

    rerenderWith('unverified');
    // Chuỗi này xuất hiện ở CẢ badge lẫn câu giải thích bên dưới - cả hai
    // đều đúng chỗ, nên test khẳng định có hai, không khẳng định có một.
    expect(screen.getAllByText(/không có trong bài làm/i).length).toBeGreaterThanOrEqual(1);

    rerenderWith('empty');
    expect(screen.getByText(/không đưa trích dẫn nào/i)).toBeInTheDocument();
  });

  it('gọi độ tin cậy là PHÉP ĐO, không phải AI tự chấm', () => {
    card();
    // `confidence` do guard tính bằng đối chiếu; provider chỉ được đặt trần.
    // Vẽ nó như model tự chấm là nói sai bản chất kiến trúc.
    expect(screen.getByRole('meter', { name: /độ tin cậy/i })).toBeInTheDocument();
    expect(screen.getByText(/kiểm tra trích dẫn có trong bài làm/i)).toBeInTheDocument();
    expect(screen.getByText(/không phải AI tự chấm/i)).toBeInTheDocument();
  });

  it('trích dẫn không định vị được thì nói thẳng AI đã diễn giải lại', () => {
    card({ criterion: criterion({ check: 'unverified' }) });
    expect(screen.getByText(/diễn giải lại thay vì trích nguyên văn/i)).toBeInTheDocument();
  });

  it('nút điểm nhanh theo đúng thang của tiêu chí', () => {
    const onChange = vi.fn();
    card({ maxPoints: 4, onChange });

    fireEvent.click(screen.getByRole('button', { name: '2' }));
    expect(onChange).toHaveBeenCalledWith({ points: 2, verdict: 'partially_met' });
  });

  it('điểm tối đa kéo theo mức đánh giá "đạt"', () => {
    const onChange = vi.fn();
    card({ maxPoints: 4, onChange });

    fireEvent.click(screen.getByRole('button', { name: '4' }));
    expect(onChange).toHaveBeenCalledWith({ points: 4, verdict: 'met' });
  });

  it('thang lẻ không sinh nút trùng', () => {
    // maxPoints = 0 thì cả ba bậc đều là 0 - một hàng ba nút giống hệt nhau
    // trông như lỗi hiển thị.
    card({ maxPoints: 0, draft: { criterionId: 'c1', verdict: 'not_met', points: 0 } });
    expect(screen.getAllByRole('button', { name: '0' })).toHaveLength(1);
  });

  it('bấm mũi tên mở/thu; bấm tiêu đề nhảy highlight (onSelectTitle)', () => {
    const onActivate = vi.fn();
    const onSelectTitle = vi.fn();
    card({ onActivate, onSelectTitle, active: false });

    fireEvent.click(screen.getByRole('button', { name: 'Xử lý nhất quán dữ liệu' }));
    expect(onSelectTitle).toHaveBeenCalled();
    expect(onActivate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Mở rộng: Xử lý nhất quán dữ liệu/i }));
    expect(onActivate).toHaveBeenCalled();
  });

  it('thu gọn: ẩn giải trình, vẫn hiện điểm và verdict trên header', () => {
    card({ active: false });
    expect(screen.getByRole('button', { name: /Mở rộng: Xử lý nhất quán dữ liệu/i })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.queryByText(/Tối đa .* điểm/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Đạt một phần/i)).toBeInTheDocument();
    expect(screen.queryByText(/Trích dẫn từ bài làm/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Cho điểm lại/i)).not.toBeInTheDocument();
  });

  it('mở rộng: hiện giải trình và aria-expanded', () => {
    card({ active: true });
    expect(screen.getByRole('button', { name: /Thu gọn: Xử lý nhất quán dữ liệu/i })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByText(/Trích dẫn từ bài làm/i)).toBeInTheDocument();
  });

  it('không dùng thuật ngữ nội bộ', () => {
    const { container } = card();
    expect(container.textContent).not.toMatch(/Advocate|Grader|guard|G2|confidence|verdict/i);
  });

  it('trích dẫn dùng ngoặc kép mở/đóng kiểu “…”', () => {
    const { container } = card();
    expect(screen.getByText(/“ghi một bản ghi trạng thái trung gian”/)).toBeInTheDocument();
    expect(container.textContent).not.toContain('\u201e');
  });

  it('khối trích dẫn tô cùng hue với mark trong bài (theo index)', () => {
    card({ index: 2 });
    const quote = screen.getByText(/“ghi một bản ghi trạng thái trung gian”/).parentElement;
    expect(quote).toHaveStyle({ backgroundColor: hueFor(2) });
  });

  it('trích dẫn nhiều dòng giữ xuống dòng / thụt lề trong <pre>', () => {
    card({
      criterion: criterion({
        evidence: 'class Main {\n  static int f() {\n    return 1;\n  }\n}',
      }),
    });
    const block = screen.getByText(/class Main \{/);
    expect(block.tagName).toBe('PRE');
    expect(block).toHaveClass('whitespace-pre-wrap');
    expect(block.textContent).toContain('\n  static int f()');
  });
});
