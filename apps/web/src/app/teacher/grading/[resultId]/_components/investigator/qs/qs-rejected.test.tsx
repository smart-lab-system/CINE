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
    expect(items.steps).toEqual([
      {
        approachKey: 'sliding_window',
        approachName: 'Sliding Window',
        stepKey: 'sw_best',
        label: 'Cập nhật tích lớn nhất khi cửa sổ đạt k',
        cause: 'dẫn tới một lượt kiểm tra không có trong hồ sơ chạy thật',
        effect: 'Bước này không được tính, được 0 điểm.',
      },
    ]);
  });

  it('cách giải bị từ chối nguyên khối: khoá lạ, nêu lại, vượt hai cách, mỗi loại một câu', () => {
    const qs = {
      ...QS_A.qs,
      rejectedApproaches: [
        { approachKey: 'khong_co', reason: 'unknown_approach' as const },
        { approachKey: 'sliding_window', reason: 'duplicate_approach' as const },
        { approachKey: 'brute_force', reason: 'extra_approach' as const },
      ],
    };
    const items = rejectedItemsOf(qs, RUBRIC);
    expect(items.approaches).toEqual([
      { key: 'khong_co', name: 'khong_co', cause: 'khoá cách giải không có trong rubric, và vẫn chiếm một trong hai chỗ hệ thống xét' },
      { key: 'sliding_window', name: 'Sliding Window', cause: 'nêu lại, hệ thống không xét lần nêu thêm' },
      { key: 'brute_force', name: 'Brute Force', cause: 'vượt quá hai cách hệ thống xét (khoá cách giải lạ cũng chiếm một chỗ)' },
    ]);
  });

  it('cùng một cách bị nêu nhiều lần (hai mục cùng khoá và cùng lý do) → hiện một dòng, key không trùng', () => {
    const qs = {
      ...QS_A.qs,
      rejectedApproaches: [
        { approachKey: 'sliding_window', reason: 'duplicate_approach' as const },
        { approachKey: 'sliding_window', reason: 'duplicate_approach' as const },
        { approachKey: 'khong_co', reason: 'unknown_approach' as const },
        { approachKey: 'khong_co', reason: 'unknown_approach' as const },
      ],
    };
    const items = rejectedItemsOf(qs, RUBRIC);
    expect(items.approaches.map((a) => a.key)).toEqual(['sliding_window', 'khong_co']);
    const errors = vi_consoleErrors(() => render(<QsRejectedList items={items} />));
    expect(errors).toEqual([]);
  });

  it('cách vượt hai rồi lại nêu lại (extra rồi duplicate): câu của lần nêu lại không nói "lần nêu đầu được xét"', () => {
    const qs = {
      ...QS_A.qs,
      rejectedApproaches: [
        { approachKey: 'brute_force', reason: 'extra_approach' as const },
        { approachKey: 'brute_force', reason: 'duplicate_approach' as const },
      ],
    };
    const items = rejectedItemsOf(qs, RUBRIC);
    expect(items.approaches).toHaveLength(2);
    expect(items.approaches.map((a) => a.cause).join(' ')).not.toMatch(/lần nêu đầu được xét/);
  });

  it('khoá bước lạ (không có bản bản ghi) → không có điểm; bản nêu thêm của bước còn hợp lệ → vẫn tính lần đầu', () => {
    const qs = {
      ...QS_A.qs,
      rejectedSteps: [
        { approachKey: 'sliding_window', stepKey: 'khong_co', reason: 'unknown_step' as const },
        { approachKey: 'sliding_window', stepKey: 'sw_init', reason: 'fabricated_tool_call' as const },
      ],
    };
    const items = rejectedItemsOf(qs, RUBRIC);
    expect(items.steps.map((s) => [s.stepKey, s.cause, s.effect])).toEqual([
      ['khong_co', 'khoá bước không có trong cách giải này', 'Không có điểm nào được tính.'],
      ['sw_init', 'dẫn tới một lượt kiểm tra không có trong hồ sơ chạy thật', 'Lần nêu đầu vẫn được tính, lần nêu thêm bị bỏ.'],
    ]);
    expect(items.steps[0].label).toBe('khong_co');
  });

  it('lần nêu đầu chưa đạt rồi bản nêu thêm bị loại: không nói lần đầu "vẫn được tính"', () => {
    const qs = structuredClone(QS_A.qs);
    const approach = qs.approaches.find((a) => a.approachKey === 'sliding_window')!;
    approach.steps = approach.steps.map((s) =>
      s.stepKey === 'sw_init' ? { ...s, verdict: 'not_met' as const, claimedVerdict: 'not_met' as const, evidenceKind: 'none' as const, toolCallIds: [] } : s,
    );
    qs.rejectedSteps = [{ approachKey: 'sliding_window', stepKey: 'sw_init', reason: 'fabricated_tool_call' }];
    const [row] = rejectedItemsOf(qs, RUBRIC).steps;
    expect(row.effect).toBe('Lần nêu đầu chưa đạt nên không có điểm, lần nêu thêm bị bỏ.');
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

  it('cùng khoá bước ở hai cách giải khác nhau, cả hai bị loại → hai dòng', () => {
    const qs = {
      ...QS_D.qs,
      rejectedSteps: [
        { approachKey: 'sliding_window', stepKey: 'x', reason: 'unknown_step' as const },
        { approachKey: 'brute_force', stepKey: 'x', reason: 'unknown_step' as const },
      ],
    };
    expect(rejectedItemsOf(qs, RUBRIC).steps.map((s) => s.approachKey)).toEqual(['sliding_window', 'brute_force']);
  });

  it('rubric chưa tải được → vẫn hiện, bằng khoá', () => {
    const items = rejectedItemsOf(QS_D.qs, undefined);
    expect(items.steps[0]).toMatchObject({ label: 'sw_best', approachName: 'sliding_window' });
  });
});

/** Gom các lời gọi `console.error` trong lúc chạy `fn` (React báo key trùng bằng cách này). */
function vi_consoleErrors(fn: () => void): unknown[][] {
  const calls: unknown[][] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    calls.push(args);
  };
  try {
    fn();
  } finally {
    console.error = original;
  }
  return calls;
}

describe('QsRejectedList', () => {
  it('có mục: dòng tóm tắt nêu số mục, nội dung từng mục, không lộ mã nội bộ', () => {
    const qs = {
      ...QS_D.qs,
      rejectedApproaches: [
        { approachKey: 'brute_force', reason: 'extra_approach' as const },
        { approachKey: 'sliding_window', reason: 'duplicate_approach' as const },
        { approachKey: 'khong_co', reason: 'unknown_approach' as const },
      ],
      rejectedSteps: [
        ...QS_D.qs.rejectedSteps,
        { approachKey: 'sliding_window', stepKey: 'sw_init', reason: 'no_valid_tool_call' as const },
        { approachKey: 'sliding_window', stepKey: 'la', reason: 'unknown_step' as const },
      ],
    };
    const { container } = render(<QsRejectedList items={rejectedItemsOf(qs, RUBRIC)} />);
    expect(screen.getByText('Hệ thống đã bỏ qua 6 mục khi chấm bài này')).toBeInTheDocument();
    expect(container).toHaveTextContent('vượt quá hai cách hệ thống xét');
    expect(container).toHaveTextContent('dẫn tới một lượt kiểm tra không có trong hồ sơ chạy thật');
    expect(container).toHaveTextContent('không dẫn lượt kiểm tra nào ở trạng thái “Xong”');
    expect(container.textContent).not.toMatch(
      /extra_approach|duplicate_approach|unknown_approach|unknown_step|fabricated_tool_call|no_valid_tool_call/,
    );
  });

  it('khoá rất dài không có khoảng trắng (khoá do model bịa, tối đa 64 ký tự): mỗi dòng cho phép ngắt chữ để không tràn ngang', () => {
    const long = 'k'.repeat(64);
    const qs = {
      ...QS_A.qs,
      rejectedApproaches: [{ approachKey: long, reason: 'unknown_approach' as const }],
      rejectedSteps: [{ approachKey: long, stepKey: long, reason: 'unknown_step' as const }],
    };
    const { container } = render(<QsRejectedList items={rejectedItemsOf(qs, RUBRIC)} />);
    const rows = container.querySelectorAll('li');
    expect(rows).toHaveLength(2);
    rows.forEach((li) => expect(li).toHaveClass('break-words'));
  });
});
