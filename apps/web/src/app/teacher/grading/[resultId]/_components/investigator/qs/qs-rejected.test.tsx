import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { describe, expect, it } from 'vitest';
import { QsRejectedList } from './QsRejectedList';
import { rejectedItemsOf } from './qs-rejected';
import { QS_A, QS_D, RUBRIC } from './qs-fixtures';

describe('rejectedItemsOf — mục hệ thống bỏ qua khi chấm', () => {
  it('bài không có mục nào bị từ chối → rỗng, và danh sách không render gì', () => {
    const items = rejectedItemsOf(QS_A.qs, RUBRIC);
    expect(items).toEqual({ approaches: [], steps: [] });
    const { container } = render(<QsRejectedList items={items} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('bước có bản ghi bị từ chối → 0 điểm, nhãn lấy mô tả bước và tên cách từ rubric', () => {
    const items = rejectedItemsOf(QS_D.qs, RUBRIC);
    expect(items.approaches).toEqual([]);
    expect(items.steps).toHaveLength(1);
    expect(items.steps[0]).toMatchObject({
      approachKey: 'sliding_window',
      stepKey: 'sw_best',
      cause: 'dẫn tới một lượt kiểm tra không có trong hồ sơ chạy thật',
      effect: 'Bước này không được tính, được 0 điểm.',
    });
    expect(items.steps[0].label).not.toBe('sw_best');
    expect(items.steps[0].approachName).not.toBe('sliding_window');
  });

  it('cách giải bị từ chối nguyên khối: khoá lạ, nêu trùng, thứ ba trở đi, mỗi loại một câu', () => {
    const qs = {
      ...QS_A.qs,
      rejectedApproaches: [
        { approachKey: 'khong_co', reason: 'unknown_approach' as const },
        { approachKey: 'sliding_window', reason: 'duplicate_approach' as const },
        { approachKey: 'brute_force', reason: 'extra_approach' as const },
      ],
    };
    const items = rejectedItemsOf(qs, RUBRIC);
    expect(items.approaches.map((a) => a.cause)).toEqual([
      'khoá cách giải không có trong rubric',
      'nêu lần thứ hai, chỉ lần nêu đầu được xét',
      'là cách thứ ba trở đi, hệ thống chỉ xét tối đa hai cách',
    ]);
    // Khoá lạ không có trong rubric → hiện bằng khoá; khoá có trong rubric → hiện bằng tên.
    expect(items.approaches[0].name).toBe('khong_co');
    expect(items.approaches[2].name).not.toBe('brute_force');
  });

  it('khoá bước lạ (không có bản ghi) → không có điểm; bản nêu thêm của bước còn hợp lệ → vẫn tính lần đầu', () => {
    const qs = {
      ...QS_A.qs,
      rejectedSteps: [
        { approachKey: 'sliding_window', stepKey: 'khong_co', reason: 'unknown_step' as const },
        { approachKey: 'sliding_window', stepKey: 'sw_init', reason: 'fabricated_tool_call' as const },
      ],
    };
    const items = rejectedItemsOf(qs, RUBRIC);
    expect(items.steps.map((s) => [s.stepKey, s.effect])).toEqual([
      ['khong_co', 'Không có điểm nào được tính cho khoá này.'],
      ['sw_init', 'Lần nêu đầu vẫn được tính, lần nêu thêm bị bỏ.'],
    ]);
    expect(items.steps[0].label).toBe('khong_co');
  });

  it('cùng một cặp (cách, bước) có hai mục báo cáo → hiện một lần', () => {
    const qs = {
      ...QS_D.qs,
      rejectedSteps: [
        { approachKey: 'sliding_window', stepKey: 'sw_best', reason: 'fabricated_tool_call' as const },
        { approachKey: 'sliding_window', stepKey: 'sw_best', reason: 'no_valid_tool_call' as const },
      ],
    };
    expect(rejectedItemsOf(qs, RUBRIC).steps).toHaveLength(1);
  });

  it('rubric chưa tải được → vẫn hiện, bằng khoá', () => {
    const items = rejectedItemsOf(QS_D.qs, undefined);
    expect(items.steps[0]).toMatchObject({ label: 'sw_best', approachName: 'sliding_window' });
  });
});

describe('QsRejectedList', () => {
  it('có mục: dòng tóm tắt nêu số mục, nội dung từng mục, không lộ mã nội bộ như "extra_approach"', () => {
    const qs = {
      ...QS_D.qs,
      rejectedApproaches: [{ approachKey: 'brute_force', reason: 'extra_approach' as const }],
    };
    const { container } = render(<QsRejectedList items={rejectedItemsOf(qs, RUBRIC)} />);
    expect(screen.getByText('Hệ thống đã bỏ qua 2 mục khi chấm bài này')).toBeInTheDocument();
    expect(container).toHaveTextContent('là cách thứ ba trở đi');
    expect(container).toHaveTextContent('dẫn tới một lượt kiểm tra không có trong hồ sơ chạy thật');
    expect(container.textContent).not.toMatch(/extra_approach|fabricated_tool_call|unknown_/);
  });
});
