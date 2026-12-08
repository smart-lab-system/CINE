import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi } from 'vitest';
import { QsApproachPanel } from './QsApproachPanel';
import { buildQsView } from './qs-view';
import { QS_A, QS_D, RUBRIC } from './qs-fixtures';

describe('QsApproachPanel', () => {
  it('là tablist với một thẻ cho mỗi cách đã kiểm tra, cách được chấm được chọn', () => {
    render(<QsApproachPanel view={buildQsView({ ...QS_A, rubric: RUBRIC })} activeKey="sliding_window" onSelect={vi.fn()} />);
    expect(screen.getByRole('tablist')).toBeInTheDocument();
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(2);
    expect(screen.getByRole('tab', { name: /Sliding Window/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /Brute Force/ })).toHaveAttribute('aria-selected', 'false');
  });

  it('ghi "Được chấm" cho cách được chấm và "Đã kiểm tra" cho cách còn lại, kèm điểm đạt trên tối đa', () => {
    render(<QsApproachPanel view={buildQsView({ ...QS_A, rubric: RUBRIC })} activeKey="sliding_window" onSelect={vi.fn()} />);
    const sw = screen.getByRole('tab', { name: /Sliding Window/ });
    const bf = screen.getByRole('tab', { name: /Brute Force/ });
    expect(sw).toHaveTextContent('7,0 / 7,0');
    expect(sw).toHaveTextContent('Được chấm');
    expect(bf).toHaveTextContent('2,0 / 5,0');
    expect(bf).toHaveTextContent('Đã kiểm tra');
  });

  it('bấm một thẻ thì gọi onSelect với khoá của cách đó', () => {
    const onSelect = vi.fn();
    render(<QsApproachPanel view={buildQsView({ ...QS_A, rubric: RUBRIC })} activeKey="sliding_window" onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('tab', { name: /Brute Force/ }));
    expect(onSelect).toHaveBeenCalledWith('brute_force');
  });

  it('chọn bằng phím mũi tên và End: roving tabindex, gọi onSelect đúng cách kế', () => {
    const onSelect = vi.fn();
    render(<QsApproachPanel view={buildQsView({ ...QS_A, rubric: RUBRIC })} activeKey="sliding_window" onSelect={onSelect} />);
    const sw = screen.getByRole('tab', { name: /Sliding Window/ });
    const bf = screen.getByRole('tab', { name: /Brute Force/ });
    expect(sw).toHaveAttribute('tabindex', '0');
    expect(bf).toHaveAttribute('tabindex', '-1');
    fireEvent.keyDown(sw, { key: 'ArrowRight' });
    expect(onSelect).toHaveBeenLastCalledWith('brute_force');
    fireEvent.keyDown(sw, { key: 'End' });
    expect(onSelect).toHaveBeenLastCalledWith('brute_force');
    fireEvent.keyDown(bf, { key: 'ArrowLeft' });
    expect(onSelect).toHaveBeenLastCalledWith('sliding_window');
  });

  it('mỗi thẻ cao ít nhất 44 px', () => {
    render(<QsApproachPanel view={buildQsView({ ...QS_A, rubric: RUBRIC })} activeKey="sliding_window" onSelect={vi.fn()} />);
    for (const tab of screen.getAllByRole('tab')) expect(tab.className).toMatch(/min-h-\[44px\]/);
  });

  it('mục gập "N cách giải chưa được kiểm tra" liệt kê cách của rubric không có trong kết quả', () => {
    render(<QsApproachPanel view={buildQsView({ ...QS_D, rubric: RUBRIC })} activeKey="sliding_window" onSelect={vi.fn()} />);
    expect(screen.getByText('1 cách giải chưa được kiểm tra')).toBeInTheDocument();
    expect(screen.getByText(/Brute Force \(tối đa 5,0\)/)).toBeInTheDocument();
  });

  it('lý do chọn của hệ thống ghi "để tham khảo, điểm do hệ thống tính"', () => {
    render(<QsApproachPanel view={buildQsView({ ...QS_A, rubric: RUBRIC })} activeKey="sliding_window" onSelect={vi.fn()} />);
    expect(screen.getByText('Lý do hệ thống nêu (để tham khảo, điểm do hệ thống tính)')).toBeInTheDocument();
    expect(screen.getByText(/Sliding Window có lượt kiểm tra cho cửa sổ kích thước k/)).toBeInTheDocument();
  });

  it('rubric chưa tải được thì dùng khoá làm tên cách giải', () => {
    render(<QsApproachPanel view={buildQsView({ ...QS_A, rubric: undefined })} activeKey="sliding_window" onSelect={vi.fn()} />);
    expect(screen.getByRole('tab', { name: /sliding_window/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /brute_force/ })).toBeInTheDocument();
  });
});
