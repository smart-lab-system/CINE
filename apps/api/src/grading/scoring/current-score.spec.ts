import { currentScore, CurrentScoreInput } from './current-score';

const base: CurrentScoreInput = {
  pipeline: 'investigator',
  aiTotalScore: '8.50',
  latestScoredReview: null,
  latestManualScore: null,
  finalized: false,
  finalizedComputationScore: null,
  latestComputationScore: null,
};

describe('currentScore §14.2', () => {
  it('one_shot: review mang điểm mới nhất, không thì ai_total_score', () => {
    expect(currentScore({ ...base, pipeline: 'one_shot', latestScoredReview: { kind: 'review', finalScore: '6.00' } })).toEqual({
      value: 6,
      source: 'review',
    });
    expect(currentScore({ ...base, pipeline: 'one_shot' })).toEqual({ value: 8.5, source: 'ai' });
  });

  it('investigator: chấm thủ công thắng cả phiên đã chốt', () => {
    expect(
      currentScore({ ...base, latestManualScore: '5.00', finalized: true, finalizedComputationScore: '9.00', latestComputationScore: '9.50' }),
    ).toEqual({ value: 5, source: 'manual' });
  });

  it('investigator đã chốt: lượt tính ĐÃ CHỐT, không phải lượt mới nhất', () => {
    expect(currentScore({ ...base, finalized: true, finalizedComputationScore: '9.00', latestComputationScore: '9.50' })).toEqual({
      value: 9,
      source: 'finalized',
    });
  });

  it('investigator chưa chốt: lượt tính mới nhất', () => {
    expect(currentScore({ ...base, latestComputationScore: '7.25' })).toEqual({ value: 7.25, source: 'computation' });
  });

  it('investigator chưa có lượt tính: null, KHÔNG ai_total_score', () => {
    expect(currentScore(base)).toEqual({ value: null, source: 'none' });
  });

  it('investigator: dòng review / bulk_accept không phải điểm hiện tại', () => {
    expect(
      currentScore({ ...base, latestScoredReview: { kind: 'bulk_accept', finalScore: '1.00' }, latestComputationScore: '7.00' }),
    ).toEqual({ value: 7, source: 'computation' });
  });
});

/**
 * Rubric theo câu hỏi trên đường điều tra (spec B §5.9, bảng consumers: `current-score.ts:24`, và qua nó
 * `grade-export.data.ts`, `student-total.query.ts`): hàm chỉ đọc `pipeline` và các nguồn điểm, không đọc lỗi hay loại
 * rubric, nên bài QS đi đúng nhánh investigator. Điểm lượt tính của bài QS đã ở thang M ("Tích lớn nhất": 7, không 28).
 */
describe('currentScore — bài rubric theo câu hỏi đường điều tra', () => {
  // Bài QS ghi `ai_total_score` cùng lượt tính đầu (writeInitial), như bài rubric chung.
  const qs: CurrentScoreInput = { ...base, aiTotalScore: '7.00' };

  it('có latestComputationScore → nguồn computation, giá trị thang M', () => {
    expect(currentScore({ ...qs, latestComputationScore: '7.00' })).toEqual({ value: 7, source: 'computation' });
  });

  it('xác nhận system_confirm (dòng teacher_review mang điểm) không thay nguồn: vẫn lượt tính', () => {
    expect(
      currentScore({ ...qs, latestScoredReview: { kind: 'system_confirm', finalScore: '7.00' }, latestComputationScore: '7.00' }),
    ).toEqual({ value: 7, source: 'computation' });
  });

  it('đã chốt → lượt tính đã chốt; chấm tay thắng mọi nguồn', () => {
    expect(currentScore({ ...qs, finalized: true, finalizedComputationScore: '7.00', latestComputationScore: '7.00' })).toEqual({
      value: 7,
      source: 'finalized',
    });
    expect(currentScore({ ...qs, latestManualScore: '6.50', latestComputationScore: '7.00' })).toEqual({ value: 6.5, source: 'manual' });
  });
});
