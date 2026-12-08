import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi } from 'vitest';
import { QsApproachPanel, qsPanelId, qsTabId } from './QsApproachPanel';
import { buildQsView } from './qs-view';
import { QS_A, QS_D, RUBRIC } from './qs-fixtures';

const viewA = () => buildQsView({ ...QS_A, rubric: RUBRIC });

function renderPanel(view = viewA(), onSelect: (key: string) => void = vi.fn(), activeKey = 'sliding_window') {
  return render(<QsApproachPanel view={view} activeKey={activeKey} onSelect={onSelect} idPrefix="t" />);
}

describe('QsApproachPanel', () => {
  it('là tablist với một thẻ cho mỗi cách đã kiểm tra, cách được chấm được chọn', () => {
    renderPanel();
    expect(screen.getByRole('tablist')).toBeInTheDocument();
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(2);
    expect(screen.getByRole('tab', { name: /Sliding Window/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /Brute Force/ })).toHaveAttribute('aria-selected', 'false');
  });

  it('mỗi thẻ có id và aria-controls trỏ tới vùng bảng bước (cùng tiền tố với vùng tabpanel)', () => {
    renderPanel();
    const sw = screen.getByRole('tab', { name: /Sliding Window/ });
    const bf = screen.getByRole('tab', { name: /Brute Force/ });
    expect(sw).toHaveAttribute('id', qsTabId('t', 'sliding_window'));
    expect(bf).toHaveAttribute('id', qsTabId('t', 'brute_force'));
    expect(sw).toHaveAttribute('aria-controls', qsPanelId('t'));
    expect(bf).toHaveAttribute('aria-controls', qsPanelId('t'));
    expect(qsTabId('t', 'sliding_window')).not.toBe(qsTabId('t', 'brute_force'));
  });

  it('ghi "Được chấm" cho cách được chấm và "Đã kiểm tra" cho cách còn lại, kèm điểm đạt trên tối đa', () => {
    renderPanel();
    const sw = screen.getByRole('tab', { name: /Sliding Window/ });
    const bf = screen.getByRole('tab', { name: /Brute Force/ });
    expect(sw).toHaveTextContent('7,0 / 7,0');
    expect(sw).toHaveTextContent('Được chấm');
    expect(bf).toHaveTextContent('2,0 / 5,0');
    expect(bf).toHaveTextContent('Đã kiểm tra');
  });

  it('bấm một thẻ thì gọi onSelect với khoá của cách đó', () => {
    const onSelect = vi.fn();
    renderPanel(viewA(), onSelect);
    fireEvent.click(screen.getByRole('tab', { name: /Brute Force/ }));
    expect(onSelect).toHaveBeenCalledWith('brute_force');
  });

  it('mũi tên, Home và End chọn đúng thẻ, mỗi phím gọi onSelect đúng một lần; roving tabindex', () => {
    const onSelect = vi.fn();
    renderPanel(viewA(), onSelect);
    const sw = screen.getByRole('tab', { name: /Sliding Window/ });
    const bf = screen.getByRole('tab', { name: /Brute Force/ });
    expect(sw).toHaveAttribute('tabindex', '0');
    expect(bf).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(sw, { key: 'ArrowRight' });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenLastCalledWith('brute_force');

    // Đặt lại bộ đếm: không thì "End" chỉ giống kết quả của phím trước mà không chứng minh gì.
    onSelect.mockClear();
    fireEvent.keyDown(sw, { key: 'End' });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenLastCalledWith('brute_force');

    onSelect.mockClear();
    fireEvent.keyDown(bf, { key: 'Home' });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenLastCalledWith('sliding_window');

    onSelect.mockClear();
    fireEvent.keyDown(bf, { key: 'ArrowLeft' });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenLastCalledWith('sliding_window');

    // Phím khác không làm gì.
    onSelect.mockClear();
    fireEvent.keyDown(bf, { key: 'a' });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('mũi tên quay vòng: từ thẻ cuối bấm phải về thẻ đầu, từ thẻ đầu bấm trái ra thẻ cuối', () => {
    const onSelect = vi.fn();
    renderPanel(viewA(), onSelect);
    fireEvent.keyDown(screen.getByRole('tab', { name: /Brute Force/ }), { key: 'ArrowRight' });
    expect(onSelect).toHaveBeenLastCalledWith('sliding_window');
    fireEvent.keyDown(screen.getByRole('tab', { name: /Sliding Window/ }), { key: 'ArrowLeft' });
    expect(onSelect).toHaveBeenLastCalledWith('brute_force');
  });

  it('mỗi thẻ cao ít nhất 44 px', () => {
    renderPanel();
    for (const tab of screen.getAllByRole('tab')) expect(tab.className).toMatch(/min-h-\[44px\]/);
  });

  it('mục gập "N cách giải chưa được kiểm tra" liệt kê cách của rubric không có trong kết quả', () => {
    renderPanel(buildQsView({ ...QS_D, rubric: RUBRIC }));
    expect(screen.getByText('1 cách giải chưa được kiểm tra')).toBeInTheDocument();
    expect(screen.getByText(/Brute Force \(tối đa 5,0\)/)).toBeInTheDocument();
  });

  it('mục chưa kiểm tra nói đúng mẫu số: tổng điểm cao nhất của cả rubric, không phải "tổng của các cách chưa kiểm"', () => {
    renderPanel(buildQsView({ ...QS_D, rubric: RUBRIC }));
    const note = screen.getByText(/Hệ thống chưa xem các cách này/);
    expect(note).toHaveTextContent('Mẫu số của điểm câu là tổng điểm cao nhất trong cả rubric');
    expect(note).toHaveTextContent('cách chưa kiểm chỉ ảnh hưởng điểm khi tổng của nó là cao nhất');
    expect(note).not.toHaveTextContent('vẫn nằm trong mẫu số');
  });

  it('lý do chọn của hệ thống ghi "để tham khảo, điểm do hệ thống tính"', () => {
    renderPanel();
    expect(screen.getByText('Lý do hệ thống nêu (để tham khảo, điểm do hệ thống tính)')).toBeInTheDocument();
    expect(screen.getByText(/Sliding Window có lượt kiểm tra cho cửa sổ kích thước k/)).toBeInTheDocument();
  });

  it('rubric chưa tải được thì dùng khoá làm tên cách giải', () => {
    renderPanel(buildQsView({ ...QS_A, rubric: undefined }));
    expect(screen.getByRole('tab', { name: /sliding_window/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /brute_force/ })).toBeInTheDocument();
  });
});
