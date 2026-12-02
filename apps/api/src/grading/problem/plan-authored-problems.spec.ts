import { BadRequestException } from '@nestjs/common';
import { type AuthoringContext, planAuthoredProblems } from './problem.service';
import { QS_TEMPLATE_REFUSAL } from './question-rubric';

const ctx = (over: Partial<AuthoringContext> = {}): AuthoringContext => ({
  rubricId: 'ru-1',
  rubricTotalHundredths: 1000,
  languages: ['cpp'],
  deliverables: [],
  ...over,
});

const questions = [
  { statement: 'Câu một', points: 5 },
  { statement: 'Câu hai', points: 5 },
];

describe('planAuthoredProblems — rubric mẫu theo câu hỏi', () => {
  it('từ chối sớm (trước mọi lệnh ghi) khi rubric mẫu của phiên là rubric theo câu hỏi', () => {
    expect(() => planAuthoredProblems(questions, ctx({ rubricKind: 'qs' }), 'cpp')).toThrow(
      new BadRequestException(QS_TEMPLATE_REFUSAL),
    );
  });

  it('rubric chung hoặc chưa rõ loại vẫn lập được kế hoạch như cũ', () => {
    expect(planAuthoredProblems(questions, ctx({ rubricKind: 'qa' }), 'cpp')).toHaveLength(2);
    expect(planAuthoredProblems(questions, ctx(), 'cpp')).toHaveLength(2);
  });
});
