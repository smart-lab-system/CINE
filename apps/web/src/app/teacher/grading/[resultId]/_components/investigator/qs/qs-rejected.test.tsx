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
      {
        key: 'khong_co',
        name: 'khong_co',
        cause: 'khoá cách giải không có trong rubric (nếu là một trong hai khoá khác nhau nêu đầu tiên thì vẫn chiếm một trong hai chỗ hệ thống xét)',
      },
      { key: 'sliding_window', name: 'Sliding Window', cause: 'nêu lại, hệ thống không xét lần nêu thêm' },
      {
        key: 'brute_force',
        name: 'Brute Force',
        cause: 'vượt quá hai cách hệ thống xét (nếu trước đó có khoá cách giải lạ thì khoá đó cũng được tính vào hai cách này)',
      },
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
    const errors = consoleErrorsDuring(() => render(<QsRejectedList items={items} />));
    expect(errors).toEqual([]);
  });

  it('cách vượt hai rồi lại nêu lại (extra rồi duplicate): cả khoá đã bị bỏ nên chỉ hiện một dòng, với lý do đầu', () => {
    const qs = {
      ...QS_A.qs,
      rejectedApproaches: [
        { approachKey: 'brute_force', reason: 'extra_approach' as const },
        { approachKey: 'brute_force', reason: 'duplicate_approach' as const },
      ],
    };
    const items = rejectedItemsOf(qs, RUBRIC);
    expect(items.approaches).toEqual([
      {
        key: 'brute_force',
        name: 'Brute Force',
        cause: 'vượt quá hai cách hệ thống xét (nếu trước đó có khoá cách giải lạ thì khoá đó cũng được tính vào hai cách này)',
      },
    ]);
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
    const items = rejectedItemsOf(qs, RUBRIC).steps;
    expect(items).toHaveLength(1);
    expect(items[0].cause).toBe('dẫn tới một lượt kiểm tra không có trong hồ sơ chạy thật');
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

  it('bước đạt bị kiểm tra lại bác (điểm thành 0) rồi lần nêu thêm bị loại: không nói "vẫn được tính"', () => {
    const qs = structuredClone(QS_A.qs);
    qs.rejectedSteps = [{ approachKey: 'sliding_window', stepKey: 'sw_init', reason: 'fabricated_tool_call' }];
    const challengeOf = (status: 'refuted' | 'confirmed') => ({
      perStep: [{ approachKey: 'sliding_window', stepKey: 'sw_init', status, toolCallIds: [], reason: 'Kiểm lại.' }],
      caseNotes: [],
    });
    const refuted = rejectedItemsOf({ ...qs, challenge: challengeOf('refuted') }, RUBRIC).steps[0];
    expect(refuted.effect).toBe('Lần nêu đầu bị kiểm tra lại bác bỏ nên không có điểm, lần nêu thêm bị bỏ.');
    // Xác nhận thì điểm giữ nguyên.
    const confirmed = rejectedItemsOf({ ...qs, challenge: challengeOf('confirmed') }, RUBRIC).steps[0];
    expect(confirmed.effect).toBe('Lần nêu đầu vẫn được tính, lần nêu thêm bị bỏ.');
  });

  it('bước của cách không được chọn để chấm: không tính vào điểm bài, kể cả khi bản ghi sạch', () => {
    const qs = {
      ...QS_A.qs,
      rejectedSteps: [{ approachKey: 'brute_force', stepKey: 'bf_best', reason: 'fabricated_tool_call' as const }],
    };
    const notSelected = 'Cách giải này không được chọn để chấm, nên bước này không tính vào điểm bài.';
    expect(rejectedItemsOf(qs, RUBRIC, 'sliding_window').steps[0].effect).toBe(notSelected);
    // Chính cách đó được chọn thì bản ghi sạch vẫn được tính.
    expect(rejectedItemsOf(qs, RUBRIC, 'brute_force').steps[0].effect).toBe('Lần nêu đầu vẫn được tính, lần nêu thêm bị bỏ.');
    // Không biết cách nào được chọn thì không nói gì về điều đó.
    expect(rejectedItemsOf(qs, RUBRIC).steps[0].effect).toBe('Lần nêu đầu vẫn được tính, lần nêu thêm bị bỏ.');
    expect(rejectedItemsOf(qs, RUBRIC, null).steps[0].effect).toBe('Lần nêu đầu vẫn được tính, lần nêu thêm bị bỏ.');
  });

  it('khoá bước lạ của cách không được chọn: vẫn là "không có điểm nào" (không có bản ghi để nói gì thêm)', () => {
    const qs = {
      ...QS_A.qs,
      rejectedSteps: [{ approachKey: 'brute_force', stepKey: 'khong_co', reason: 'unknown_step' as const }],
    };
    expect(rejectedItemsOf(qs, RUBRIC, 'sliding_window').steps[0].effect).toBe('Không có điểm nào được tính.');
  });

  it('hai khoá chỉ khác nhau ở chỗ nối bằng dấu gạch vẫn là hai dòng riêng (không đụng khoá React)', () => {
    const qs = {
      ...QS_A.qs,
      rejectedSteps: [
        { approachKey: 'a', stepKey: 'b-c', reason: 'unknown_step' as const },
        { approachKey: 'a-b', stepKey: 'c', reason: 'unknown_step' as const },
      ],
    };
    const items = rejectedItemsOf(qs, undefined);
    expect(items.steps).toHaveLength(2);
    const errors = consoleErrorsDuring(() => render(<QsRejectedList items={items} />));
    expect(errors).toEqual([]);
  });

  it('rubric chưa tải được → vẫn hiện, bằng khoá', () => {
    const items = rejectedItemsOf(QS_D.qs, undefined);
    expect(items.steps[0]).toMatchObject({ label: 'sw_best', approachName: 'sliding_window' });
  });
});

/** Gom các lời gọi `console.error` trong lúc chạy `fn` (React báo key trùng bằng cách này). */
function consoleErrorsDuring(fn: () => void): unknown[][] {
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
