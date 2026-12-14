import type { GradingPipeline } from './grading-model.types';
import { QS_ON_INVESTIGATOR_MESSAGE } from './qs-investigator-guard';
import { forceRegradeAiRefusal, regradeRefusal, REGRADE_MESSAGES } from './regrade.service';

const row = (over: Partial<Parameters<typeof regradeRefusal>[0]> = {}) => ({
  status: 'flagged_for_review' as const,
  aiTotalScore: null as string | null,
  ungradableClass: 'system' as 'system' | 'submission' | null,
  pipeline: 'one_shot' as GradingPipeline,
  rubricKind: 'qa' as 'qa' | 'qs',
  ...over,
});

const forceRow = (over: Partial<Parameters<typeof forceRegradeAiRefusal>[0]> = {}) => ({
  status: 'flagged_for_review' as const,
  aiTotalScore: '7' as string | null,
  pipeline: 'one_shot' as GradingPipeline,
  rubricKind: 'qa' as 'qa' | 'qs',
  ...over,
});

describe('regradeRefusal (G3 §4.1) — nothing here needs a database', () => {
  it('a system-class result with no score is allowed', () => {
    expect(regradeRefusal(row())).toBeNull();
  });

  // Review Focus #2: pressing the button twice. The second time the row is already back in
  // `ai_grading` and its class is NULL — checking the class first would say the submission
  // was unreadable, which is a lie. The status check must come first.
  it('a result already being graded is in_progress (409) even though its class is now NULL', () => {
    expect(regradeRefusal(row({ status: 'ai_grading', ungradableClass: null }))).toEqual({
      code: 'in_progress',
      status: 409,
      message: REGRADE_MESSAGES.in_progress,
    });
  });

  it('ai_graded counts as being graded', () => {
    expect(regradeRefusal(row({ status: 'ai_graded', ungradableClass: null }))?.code).toBe('in_progress');
  });

  it('a flagged result that carries a score has_score (400)', () => {
    expect(regradeRefusal(row({ aiTotalScore: '7.00' }))).toEqual({
      code: 'has_score',
      status: 400,
      message: REGRADE_MESSAGES.has_score,
    });
  });

  it.each(['auto_approved', 'audit_pending', 'teacher_reviewed', 'finalized', 'exported'] as const)(
    'a %s result already has a result (400)',
    (status) => {
      expect(regradeRefusal(row({ status, ungradableClass: null }))?.code).toBe('has_score');
    },
  );

  it('a submission-class result says the only way is grading by hand (400)', () => {
    const refusal = regradeRefusal(row({ ungradableClass: 'submission' }));
    expect(refusal).toMatchObject({ code: 'submission_class', status: 400 });
    expect(refusal?.message).toContain('lối duy nhất là chấm thủ công');
  });

  it('flagged, no score and no class is not an ungradable result (400)', () => {
    expect(regradeRefusal(row({ ungradableClass: null }))?.code).toBe('not_ungradable');
  });

  it('the messages are the ones the spec fixes, word for word', () => {
    expect(REGRADE_MESSAGES.in_progress).toMatch(/đang được chấm/);
    expect(REGRADE_MESSAGES.has_score).toMatch(/đã có kết quả/);
    expect(REGRADE_MESSAGES.submission_class).toMatch(/chấm thủ công/);
    expect(REGRADE_MESSAGES.not_ungradable).toMatch(/không chấm được/);
  });

  // D10: một bài đi đường điều tra mà rubric là rubric theo câu hỏi sẽ ra điểm sai thang nếu được xếp lại.
  describe('D10 — rubric theo câu hỏi trên đường điều tra', () => {
    it('bài lẽ ra được chấm lại (flagged, system, chưa điểm) bị từ chối khi investigator + qs', () => {
      expect(regradeRefusal(row({ pipeline: 'investigator', rubricKind: 'qs' }))).toEqual({
        code: 'qs_on_investigator',
        status: 400,
        message: REGRADE_MESSAGES.qs_on_investigator,
      });
    });

    it('thông báo là câu chuẩn của chốt chặn', () => {
      expect(REGRADE_MESSAGES.qs_on_investigator).toBe(QS_ON_INVESTIGATOR_MESSAGE);
    });

    it.each<[GradingPipeline, 'qa' | 'qs']>([
      ['investigator', 'qa'],
      ['one_shot', 'qs'],
    ])('%s + %s vẫn được chấm lại', (pipeline, rubricKind) => {
      expect(regradeRefusal(row({ pipeline, rubricKind }))).toBeNull();
    });

    // Trạng thái đi trước: bấm hai lần thì lần hai bài đã ở ai_grading; nói "đang chấm" mới đúng sự thật.
    it('lý do khác thắng trước: in_progress đi trước qs_on_investigator', () => {
      expect(
        regradeRefusal(row({ status: 'ai_grading', ungradableClass: null, pipeline: 'investigator', rubricKind: 'qs' }))?.code,
      ).toBe('in_progress');
    });
  });
});

describe('forceRegradeAiRefusal', () => {
  it('cho phép flagged / auto_approved khi đã có điểm AI', () => {
    expect(forceRegradeAiRefusal(forceRow({ aiTotalScore: '0.00' }))).toBeNull();
    expect(forceRegradeAiRefusal(forceRow({ status: 'auto_approved' as never }))).toBeNull();
  });

  it('từ chối khi đang chấm hoặc đã chốt', () => {
    expect(forceRegradeAiRefusal(forceRow({ status: 'ai_grading' as never, aiTotalScore: '1' }))?.code).toBe(
      'in_progress',
    );
    expect(forceRegradeAiRefusal(forceRow({ status: 'finalized' as never, aiTotalScore: '1' }))?.code).toBe(
      'force_published',
    );
  });

  it('từ chối khi chưa có điểm AI', () => {
    expect(forceRegradeAiRefusal(forceRow({ aiTotalScore: null }))?.code).toBe('force_not_allowed');
  });

  it('từ chối môn ngoài whitelist AI', () => {
    expect(forceRegradeAiRefusal(forceRow({ courseCode: '4220002399' }))?.code).toBe('not_ai_course');
  });

  describe('D10 — rubric theo câu hỏi trên đường điều tra', () => {
    it('bài đã có điểm AI bị từ chối ép chấm lại khi investigator + qs', () => {
      expect(forceRegradeAiRefusal(forceRow({ pipeline: 'investigator', rubricKind: 'qs' }))).toEqual({
        code: 'qs_on_investigator',
        status: 400,
        message: REGRADE_MESSAGES.qs_on_investigator,
      });
    });

    it('investigator + qa vẫn ép chấm lại được', () => {
      expect(forceRegradeAiRefusal(forceRow({ pipeline: 'investigator', rubricKind: 'qa' }))).toBeNull();
    });
  });
});
