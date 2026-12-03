import type { GradingPipeline } from './grading-model.types';
import {
  type BlockedCell,
  isQsOnInvestigator,
  QS_ON_INVESTIGATOR_MESSAGE,
  qsOnInvestigatorMessage,
} from './qs-investigator-guard';

describe('isQsOnInvestigator', () => {
  it('chặn bài đi đường điều tra có rubric theo câu hỏi', () => {
    expect(isQsOnInvestigator({ pipeline: 'investigator', rubricKind: 'qs' })).toBe(true);
  });

  it.each<[GradingPipeline, 'qa' | 'qs']>([
    ['investigator', 'qa'],
    ['one_shot', 'qs'],
    ['one_shot', 'qa'],
  ])('không chặn %s + %s', (pipeline, rubricKind) => {
    expect(isQsOnInvestigator({ pipeline, rubricKind })).toBe(false);
  });
});

describe('qsOnInvestigatorMessage', () => {
  const cell = (over: Partial<BlockedCell> = {}): BlockedCell => ({
    problemLabel: 'Câu 2',
    rubricName: 'Tích lớn nhất',
    submissions: 3,
    ...over,
  });

  it('bắt đầu bằng thông báo chuẩn và liệt kê từng ô bị chặn', () => {
    const text = qsOnInvestigatorMessage([cell()]);
    expect(text.startsWith(QS_ON_INVESTIGATOR_MESSAGE)).toBe(true);
    expect(text).toContain('Câu 2');
    expect(text).toContain('Tích lớn nhất');
    expect(text).toContain('3 bài');
    expect(text).not.toContain('§');
  });

  it('thông báo chuẩn giữ nguyên văn của spec', () => {
    expect(QS_ON_INVESTIGATOR_MESSAGE).toBe(
      'Rubric theo câu hỏi chưa chấm được bằng đường điều tra bài code. Dùng rubric chung cho câu này, hoặc đợi tính năng này.',
    );
  });

  it('nhiều ô: mỗi ô một mục, thứ tự giữ nguyên', () => {
    const text = qsOnInvestigatorMessage([
      cell({ problemLabel: 'Câu 3', rubricName: 'B', submissions: 1 }),
      cell({ problemLabel: 'Câu 1', rubricName: 'A', submissions: 2 }),
    ]);
    expect(text.indexOf('Câu 3')).toBeGreaterThan(-1);
    expect(text.indexOf('Câu 3')).toBeLessThan(text.indexOf('Câu 1'));
    expect(text).toContain('1 bài');
    expect(text).toContain('2 bài');
  });

  it('danh sách rỗng thì ném lỗi, không trả chuỗi rỗng ngầm', () => {
    expect(() => qsOnInvestigatorMessage([])).toThrow();
  });
});
