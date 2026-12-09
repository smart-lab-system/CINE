import { capOf, SOURCE_CAP } from './confidence';
import { qsConfidence } from './confidence-qs';

describe('qsConfidence — độ tin cậy hiển thị của rubric theo câu hỏi', () => {
  it.each([1, 0.5, 0.3])('mọi bước static → không quá trần llm_only, min(0,5, ceiling) (ceiling %s)', (ceiling) => {
    const c = qsConfidence(
      [
        { earnedHundredths: 100, evidenceKind: 'static' },
        { earnedHundredths: 200, evidenceKind: 'static' },
      ],
      { modelCeiling: ceiling },
    );
    expect(c).not.toBeNull();
    expect(c!).toBeLessThanOrEqual(capOf('llm_only', ceiling));
    expect(c).toBeCloseTo(Math.min(0.5, ceiling));
  });

  it.each([1, 0.3])('mọi bước executed → 0,8 (SOURCE_CAP.llm_with_tools, giá trị của code; trần bậc model không kéo xuống) (ceiling %s)', (ceiling) => {
    const c = qsConfidence(
      [
        { earnedHundredths: 100, evidenceKind: 'executed' },
        { earnedHundredths: 200, evidenceKind: 'executed' },
      ],
      { modelCeiling: ceiling },
    );
    expect(SOURCE_CAP.llm_with_tools).toBe(0.8);
    expect(c).toBe(0.8);
  });

  it('trộn → trung bình có trọng số theo điểm đạt: (0,8·300 + 0,5·100) / 400', () => {
    const c = qsConfidence(
      [
        { earnedHundredths: 300, evidenceKind: 'executed' },
        { earnedHundredths: 100, evidenceKind: 'static' },
      ],
      { modelCeiling: 1 },
    );
    expect(c).toBeCloseTo((0.8 * 300 + 0.5 * 100) / 400); // 0,725
  });

  it('bước đạt 0 điểm không có trọng số: không kéo trung bình', () => {
    const c = qsConfidence(
      [
        { earnedHundredths: 200, evidenceKind: 'executed' },
        { earnedHundredths: 0, evidenceKind: 'static' },
        { earnedHundredths: 0, evidenceKind: 'none' },
      ],
      { modelCeiling: 1 },
    );
    expect(c).toBe(0.8);
  });

  it('tổng điểm đạt bằng 0 → null (không có gì để tin)', () => {
    expect(qsConfidence([], { modelCeiling: 1 })).toBeNull();
    expect(
      qsConfidence(
        [
          { earnedHundredths: 0, evidenceKind: 'executed' },
          { earnedHundredths: 0, evidenceKind: 'static' },
        ],
        { modelCeiling: 1 },
      ),
    ).toBeNull();
  });

  it('bước có điểm mà không bằng chứng (none, hồ sơ lệch sàn) chịu trần llm_only như static, không được tin như executed', () => {
    const c = qsConfidence([{ earnedHundredths: 100, evidenceKind: 'none' }], { modelCeiling: 0.4 });
    expect(c).toBe(capOf('llm_only', 0.4));
  });
});
