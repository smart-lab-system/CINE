import { statedStepCounts } from './qs-step-counts';

describe('statedStepCounts — bước đã nêu và bước bị từ chối trên mọi cách giải', () => {
  it('không có hồ sơ QS → 0 và 0', () => {
    expect(statedStepCounts(null)).toEqual({ stated: 0, rejected: 0 });
    expect(statedStepCounts(undefined)).toEqual({ stated: 0, rejected: 0 });
  });

  it('đếm cả cách giải không được chọn: bước bị từ chối ở cách thứ hai vẫn tính', () => {
    const qs = {
      approaches: [
        { approachKey: 'sw', steps: [{ stepKey: 'sw_s1' }, { stepKey: 'sw_s2' }] },
        { approachKey: 'bf', steps: [{ stepKey: 'bf_s1', rejected: 'fabricated_tool_call' }, { stepKey: 'bf_s2' }] },
      ],
      rejectedSteps: [{ approachKey: 'bf', stepKey: 'bf_s1' }],
    };
    expect(statedStepCounts(qs)).toEqual({ stated: 4, rejected: 1 });
  });

  it('bước lạ và bản trùng chỉ có ở rejectedSteps cũng là bước đã nêu và bị từ chối', () => {
    const qs = {
      approaches: [{ approachKey: 'sw', steps: [{ stepKey: 'sw_s1' }] }],
      rejectedSteps: [
        { approachKey: 'sw', stepKey: 'khong_co' },
        { approachKey: 'sw', stepKey: 'sw_s1' },
      ],
    };
    // sw_s1 có bản ghi sạch nhưng bản trùng của nó dẫn mã bịa → vẫn bị ghi nhận; `khong_co` không có bản ghi.
    expect(statedStepCounts(qs)).toEqual({ stated: 2, rejected: 2 });
  });

  it('cùng một cặp có bản ghi bị từ chối và mục rejectedSteps chỉ tính một lần', () => {
    const qs = {
      approaches: [{ approachKey: 'sw', steps: [{ stepKey: 'sw_s1', rejected: 'no_valid_tool_call' }] }],
      rejectedSteps: [{ approachKey: 'sw', stepKey: 'sw_s1' }],
    };
    expect(statedStepCounts(qs)).toEqual({ stated: 1, rejected: 1 });
  });

  it('cùng khoá bước ở hai cách giải khác nhau là hai bước khác nhau', () => {
    const qs = {
      approaches: [
        { approachKey: 'a', steps: [{ stepKey: 's1', rejected: 'no_valid_tool_call' }] },
        { approachKey: 'b', steps: [{ stepKey: 's1' }] },
      ],
      rejectedSteps: [],
    };
    expect(statedStepCounts(qs)).toEqual({ stated: 2, rejected: 1 });
  });
});
