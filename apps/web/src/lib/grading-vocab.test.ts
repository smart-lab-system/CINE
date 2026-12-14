import { describe, expect, it } from 'vitest';
import { caseFlagLabel, lensLabel, mergedVerdict, toolActionLabel, toolCallStatusLabel, SOURCE_LABEL, VERDICT_LABEL } from './grading-vocab';

describe('SOURCE_LABEL (spec §5.8a)', () => {
  it('dùng nhãn giảng viên và mức chắc chắn 100 / 80 / 50 %', () => {
    expect(SOURCE_LABEL.deterministic).toMatchObject({ label: 'Chạy bài kiểm tra', certaintyPercent: 100 });
    expect(SOURCE_LABEL.llm_with_tools).toMatchObject({ label: 'Đọc code + chạy thử', certaintyPercent: 80 });
    expect(SOURCE_LABEL.llm_only).toMatchObject({ label: 'Đọc code, nhận định', certaintyPercent: 50 });
  });

  it('câu giải thích không dùng từ của AI (model, AI, agent)', () => {
    for (const source of Object.values(SOURCE_LABEL)) {
      expect(source.explain).not.toMatch(/model|\bAI\b|agent/i);
    }
  });
});

describe('VERDICT_LABEL (spec §5.8a)', () => {
  it('"Chưa kiểm tra lại được" cho unverified, và "Đề nghị bỏ lỗi này" cho refuted', () => {
    expect(VERDICT_LABEL.unverified.label).toBe('Chưa kiểm tra lại được');
    expect(VERDICT_LABEL.refuted.label).toBe('Đề nghị bỏ lỗi này');
  });
});

describe('caseFlagLabel', () => {
  it('maps a known code', () => {
    expect(caseFlagLabel('criterion_without_rules', 'tiêu chí "hieu_nang" không có luật nào trỏ vào')).toBe(
      'Tiêu chí chưa có quy tắc nào',
    );
    expect(caseFlagLabel('low_confidence', 'confidence 0.72 < θ 0.85')).toBe(
      'Mức chắc chắn dưới ngưỡng tự chốt',
    );
  });
  it('resolves investigation_flag by its detail, not its code', () => {
    expect(caseFlagLabel('investigation_flag', 'budget_exhausted')).toBe('Hết lượt điều tra trước khi xong');
  });
  it('Task 10A - injection_suspected kèm nguồn vẫn ra nhãn chính, không rơi về "chưa có tên hiển thị"', () => {
    expect(caseFlagLabel('investigation_flag', 'injection_suspected:submission_pattern,tool_output')).toBe(
      'Bài có chỗ giống lời dặn gửi cho hệ thống chấm',
    );
  });
  it('never throws on an unknown code - names it instead of hiding it', () => {
    expect(caseFlagLabel('some_future_flag', 'chi tiết')).toContain('some_future_flag');
  });
  // investigation_flag không nằm ở đây: nhãn của nó tra theo detail (INVESTIGATION_FLAG_LABEL), có test riêng ở trên.
  it('có nhãn cho mọi mã cờ cấp bài mà backend phát - không mã nào rơi về "chưa có tên hiển thị"', () => {
    const BACKEND_CODES = [
      'criterion_untouched',
      'criterion_without_rules',
      'nothing_passed',
      'low_confidence',
      'not_code_pipeline',
      'challenge_suspected',
      'challenge_incomplete',
      'ruler_unverified',
      'type_auto_disabled',
      'no_error_auto_disabled',
      'approach_ambiguous',
      'approach_unverified',
      'qs_auto_disabled',
      'qs_compile_failed',
    ];
    for (const code of BACKEND_CODES) {
      expect(caseFlagLabel(code, 'chi tiết')).not.toContain('chưa có tên hiển thị');
    }
  });
  // Spec B (rubric theo câu hỏi chấm bằng đường điều tra): ba mã mới của `decideQs` (apps/api decision/decide-qs.ts).
  it('các cờ của rubric theo câu hỏi có nhãn tiếng Việt, không lộ chữ viết tắt QS/QA', () => {
    const expected: Record<string, string> = {
      approach_ambiguous: 'Hai cách giải gần điểm nhau - cần bạn xem bài khớp cách nào',
      approach_unverified: 'Cách giải tốt nhất mới đạt dưới một nửa và còn cách chưa xem - có thể chọn nhầm',
      qs_auto_disabled: 'Rubric theo câu hỏi chấm bằng điều tra chưa tự chốt - luôn do bạn duyệt',
      qs_compile_failed: 'Bài không biên dịch được - mọi bước tính 0 điểm, bạn cần xem bài trước khi duyệt',
    };
    for (const [code, label] of Object.entries(expected)) {
      const shown = caseFlagLabel(code, 'a1 6,00 · a2 5,50');
      expect(shown).toBe(label);
      expect(shown).not.toContain('Điều kiện chưa có tên hiển thị');
      expect(shown).not.toMatch(/\bQ[SA]\b/);
    }
  });
  it('challenge_suspected gọi tên chung, vì nguồn của nó là hai lăng kính cấp bài (gian lận và bỏ sót)', () => {
    expect(caseFlagLabel('challenge_suspected', 'bo_sot: có thể bỏ sót')).toBe('Hệ thống kiểm tra toàn bài nêu nghi vấn');
  });
});

describe('toolActionLabel', () => {
  it('maps run_tests to the §2.2 action name, not the tool name', () => {
    expect(toolActionLabel('run_tests')).toBe('Chạy gói test');
  });
  it('falls back to the raw name for an unmapped tool', () => {
    expect(toolActionLabel('future_tool')).toBe('future_tool');
  });
});

describe('lensLabel (spec §5.8a: câu hỏi của góc kiểm)', () => {
  it('nêu bốn góc kiểm dưới dạng câu hỏi cho giảng viên', () => {
    expect(lensLabel('tinh_dung')).toBe('Lỗi có thật không?');
    expect(lensLabel('qua_tay')).toBe('Trừ vậy có nặng quá không?');
    expect(lensLabel('bo_sot')).toBe('Có bỏ sót lỗi nào không?');
    expect(lensLabel('gian_lan')).toBe('Có dấu hiệu gian lận không?');
    // Rubric theo câu hỏi không có "lỗi": góc Bỏ sót hỏi về bước đã làm đúng; các góc khác giữ nhãn chung.
    expect(lensLabel('bo_sot', true)).toBe('Có bước nào làm đúng mà bị bỏ sót không?');
    expect(lensLabel('gian_lan', true)).toBe('Có dấu hiệu gian lận không?');
    expect(lensLabel('khong_co', true)).toBe('khong_co');
  });
});

/**
 * Gộp kết luận của nhiều góc kiểm cho MỘT lỗi - phải trùng mergedStatusOf ở backend (decision/decide.ts,
 * finding W5), không thì màu dòng lỗi nói một đằng còn nút hành động (dựa trên cờ backend) đi một nẻo.
 */
describe('mergedVerdict', () => {
  it('một góc kiểm bác bỏ là đủ để bác bỏ, dù góc khác xác nhận', () => {
    expect(mergedVerdict(['confirmed', 'refuted'])).toBe('refuted');
    expect(mergedVerdict(['unverified', 'refuted', 'confirmed'])).toBe('refuted');
  });
  it('một góc kiểm xác nhận là đủ để xác nhận, miễn là không ai bác bỏ - góc không trả lời được không kéo tụt nó', () => {
    expect(mergedVerdict(['confirmed', 'unverified'])).toBe('confirmed');
    expect(mergedVerdict(['unverified', 'confirmed'])).toBe('confirmed');
  });
  it('chỉ "chưa kiểm được" khi KHÔNG góc kiểm nào trả lời được', () => {
    expect(mergedVerdict(['unverified'])).toBe('unverified');
    expect(mergedVerdict(['unverified', 'unverified'])).toBe('unverified');
  });
  it('một góc kiểm thì giữ nguyên', () => {
    expect(mergedVerdict(['confirmed'])).toBe('confirmed');
  });
});

describe('toolCallStatusLabel', () => {
  it('nói bằng chữ cả bốn trạng thái của backend (ToolCallStatus), không chỉ bằng biểu tượng', () => {
    expect(toolCallStatusLabel('ok')).toBe('Xong');
    expect(toolCallStatusLabel('error')).toBe('Lỗi');
    expect(toolCallStatusLabel('blocked_duplicate')).toBe('Bị chặn - trùng lượt kiểm tra trước');
    expect(toolCallStatusLabel('unavailable')).toBe('Không dùng được');
  });
  it('trạng thái lạ vẫn hiện nguyên mã, không bỏ trống', () => {
    expect(toolCallStatusLabel('brand_new')).toBe('brand_new');
  });
});
