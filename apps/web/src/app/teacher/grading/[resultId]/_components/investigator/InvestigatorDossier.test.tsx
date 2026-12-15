import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InvestigatorDossier } from './InvestigatorDossier';
import { QS_D, RUBRIC, STRUCTURED, TOOL_CALLS } from './qs/qs-fixtures';

let resultsMock = () => ({ data: [] as unknown[], isLoading: false, isError: false });
let detailMock: () => { data?: unknown; isLoading: boolean; isError?: boolean; error?: Error | null } = () => ({ data: undefined, isLoading: false });
let overviewMock = () => ({ data: [] as unknown[] });
let rubricsMock = () => ({ data: [] as unknown[] });
const manualMutate = vi.fn();

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/hooks/useAudit', () => ({
  useOpenSubmission: () => ({ mutate: () => {}, isPending: false, isError: false, error: null }),
}));
vi.mock('@/hooks/useGrading', () => ({
  useGradingResults: () => resultsMock(),
  useResultInvestigation: () => detailMock(),
  useRubrics: () => rubricsMock(),
  useSubmissionText: () => ({ data: undefined, isLoading: true }),
  useSetManualScore: () => ({ mutate: manualMutate, isPending: false, isError: false, error: null }),
  useSetErrorException: () => ({ mutate: vi.fn(), isPending: false, isError: false, error: null }),
}));
vi.mock('@/hooks/useSubmissionOverview', () => ({ useSessionOverview: () => overviewMock() }));
// "Quyết định của bạn" đọc nhóm duyệt nhanh và gọi xác nhận - không phải thứ bài này kiểm, nên mock rỗng.
vi.mock('@/hooks/useReviewGroups', () => ({
  useReviewGroups: () => ({ data: [], isSuccess: true }),
  useConfirmReviewGroup: () => ({ mutate: vi.fn(), isPending: false, isError: false, error: null, data: undefined }),
}));
vi.mock('@/hooks/useGradingEvidence', () => ({
  useResultEvidence: () => ({ data: undefined, isLoading: false, isError: false, error: null }),
  useResultSourceSnapshot: () => ({ data: undefined, isLoading: false, isError: false, error: null }),
  useCaptureRaw: () => ({ data: undefined, isLoading: false, isError: false, error: null }),
  useCapturePngObjectUrl: () => ({ data: null, isLoading: false, isError: false }),
  useEvidencePlayground: () => ({ mutate: vi.fn(), isPending: false, isError: false, error: null, data: undefined }),
}));
vi.mock('@/app/teacher/grading/_components/RegradeButton', () => ({
  RegradeButton: ({ scope, label }: { scope: unknown; label: string }) => (
    <button type="button" data-scope={JSON.stringify(scope)}>
      {label}
    </button>
  ),
}));
vi.mock('@/app/teacher/grading/_components/RulerOriginNote', () => ({
  RulerOriginNote: () => <div data-testid="ruler-note" />,
}));

const baseResult = {
  id: 'r1', studentMssv: 'SV1', studentName: 'A', status: 'flagged_for_review',
  ungradableReason: null, pipeline: 'investigator' as const, currentScore: 6, currentScoreSource: 'computation',
};

describe('InvestigatorDossier', () => {
  it('shows a neutral loading state while the result is still grading (Review Focus #4) - never crashes on a null breakdown', () => {
    resultsMock = () => ({
      data: [
        {
          ...baseResult,
          status: 'ai_grading',
          gradingTriggeredAt: new Date(Date.now() - 45_000).toISOString(),
        },
      ],
      isLoading: false,
      isError: false,
    });
    detailMock = () => ({
      data: { pipeline: 'investigator', currentScore: null, currentScoreSource: 'none', status: 'ai_grading', ungradableClass: null, ungradableReason: null, breakdown: null, investigation: null, challengeNotes: [], challengeVerdicts: [], confidenceTerms: [], noErrorAgreement: { n: 0, disagreements: 0, paused: false }, testBundle: null },
      isLoading: false,
    });
    render(<InvestigatorDossier resultId="r1" sessionId="s1" />);
    expect(screen.getByText(/AI đang chấm bài này - đã 4\d giây/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mở phiên để chấm lại' })).toHaveAttribute('href', '/teacher/grading?sessionId=s1');
  });

  it('renders the Ungradable view when ungradableClass is set', () => {
    resultsMock = () => ({ data: [{ ...baseResult, ungradableReason: 'x' }], isLoading: false, isError: false });
    detailMock = () => ({
      data: { pipeline: 'investigator', currentScore: null, currentScoreSource: 'none', status: 'flagged_for_review', ungradableClass: 'system', ungradableReason: 'x', breakdown: null, investigation: { summary: 's', investigation: { toolCalls: [] } }, challengeNotes: [], challengeVerdicts: [], confidenceTerms: [], noErrorAgreement: { n: 0, disagreements: 0, paused: false }, testBundle: null },
      isLoading: false,
    });
    render(<InvestigatorDossier resultId="r1" sessionId="s1" />);
    expect(screen.getByText(/chưa có điểm nào cho bài này/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Chấm lại bài này/ })).toBeEnabled();
  });

  it('offers to regrade every result sharing the reason, counted from the session list', () => {
    resultsMock = () => ({
      data: [
        { ...baseResult, ungradableReason: 'x', ungradableClass: 'system' },
        { ...baseResult, id: 'r2', ungradableReason: 'x', ungradableClass: 'system' },
        { ...baseResult, id: 'r3', ungradableReason: 'x', ungradableClass: 'submission' },
      ],
      isLoading: false,
      isError: false,
    });
    detailMock = () => ({
      data: { pipeline: 'investigator', currentScore: null, currentScoreSource: 'none', status: 'flagged_for_review', ungradableClass: 'system', ungradableReason: 'x', breakdown: null, investigation: { summary: 's', investigation: { toolCalls: [] } }, challengeNotes: [], challengeVerdicts: [], confidenceTerms: [], noErrorAgreement: { n: 0, disagreements: 0, paused: false }, testBundle: null },
      isLoading: false,
    });
    render(<InvestigatorDossier resultId="r1" sessionId="s1" />);
    expect(screen.getByRole('button', { name: 'Chấm lại cả 2 bài cùng lý do' })).toHaveAttribute(
      'data-scope',
      JSON.stringify({ kind: 'session', sessionId: 's1', reason: 'x', count: 2 }),
    );
  });

  it('renders the full dossier for a normal flagged result', () => {
    resultsMock = () => ({ data: [baseResult], isLoading: false, isError: false });
    detailMock = () => ({
      data: {
        pipeline: 'investigator', currentScore: 6, currentScoreSource: 'computation', status: 'flagged_for_review',
        ungradableClass: null, ungradableReason: null,
        breakdown: {
          errors: [{ ruleId: 'rule-1', ruleKey: 'sai_bien', ruleName: 'Sai biên', criterionKey: 'tinh_dung', source: 'deterministic', toolCallIds: [], deductionHundredths: 150, counted: 'counted', agreement: { n: 0, disagreements: 0, paused: false } }],
          perCriterion: [{ key: 'tinh_dung', maxHundredths: 1000, deductedHundredths: 150, capped: false }],
          caseFlags: [], errorFlags: [], confidence: 0.9, mismatchedRules: [], notConsidered: [], ungradable: null,
        },
        investigation: { summary: 'x', verdict: { errors: [] }, replay: null, investigation: { toolCalls: [] } },
        challengeNotes: [],
        challengeVerdicts: [],
        confidenceTerms: [{ ruleKey: 'sai_bien', source: 'deterministic', cap: 1, deductionHundredths: 150 }],
        noErrorAgreement: { n: 0, disagreements: 0, paused: false },
        testBundle: null,
      },
      isLoading: false,
    });
    render(<InvestigatorDossier resultId="r1" sessionId="s1" />);
    expect(screen.getAllByText(/SV1/).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Sai biên')).toHaveLength(3);
    expect(screen.getAllByText('sai_bien').length).toBeGreaterThanOrEqual(3);
    expect(screen.getByText('Theo tiêu chí')).toBeInTheDocument();
  });

  it('shows the ruler-origin note in the full dossier, not in the ungradable view', () => {
    resultsMock = () => ({ data: [baseResult], isLoading: false, isError: false });
    detailMock = () => ({
      data: {
        pipeline: 'investigator', currentScore: 6, currentScoreSource: 'computation', status: 'flagged_for_review',
        ungradableClass: null, ungradableReason: null,
        breakdown: {
          errors: [], perCriterion: [{ key: 'tinh_dung', maxHundredths: 1000, deductedHundredths: 0, capped: false }],
          caseFlags: [], errorFlags: [], confidence: 1, mismatchedRules: [], notConsidered: [], ungradable: null,
        },
        investigation: { summary: 'x', verdict: { errors: [] }, replay: null, investigation: { toolCalls: [] } },
        challengeNotes: [], challengeVerdicts: [], confidenceTerms: [], noErrorAgreement: { n: 0, disagreements: 0, paused: false }, testBundle: null,
      },
      isLoading: false,
    });
    const { unmount } = render(<InvestigatorDossier resultId="r1" sessionId="s1" />);
    expect(screen.getByTestId('ruler-note')).toBeInTheDocument();
    unmount();

    resultsMock = () => ({ data: [{ ...baseResult, ungradableReason: 'x' }], isLoading: false, isError: false });
    detailMock = () => ({
      data: { pipeline: 'investigator', currentScore: null, currentScoreSource: 'none', status: 'flagged_for_review', ungradableClass: 'system', ungradableReason: 'x', breakdown: null, investigation: { summary: 's', investigation: { toolCalls: [] } }, challengeNotes: [], challengeVerdicts: [], confidenceTerms: [], noErrorAgreement: { n: 0, disagreements: 0, paused: false }, testBundle: null },
      isLoading: false,
    });
    render(<InvestigatorDossier resultId="r1" sessionId="s1" />);
    expect(screen.queryByTestId('ruler-note')).not.toBeInTheDocument();
  });

  it('hiện ghi chú của góc kiểm cấp bài (Bỏ sót / Gian lận), kể cả khi không nghi ngờ gì (§3.5)', () => {
    resultsMock = () => ({ data: [baseResult], isLoading: false, isError: false });
    detailMock = () => ({
      data: {
        pipeline: 'investigator', currentScore: 10, currentScoreSource: 'computation', status: 'auto_approved',
        ungradableClass: null, ungradableReason: null,
        breakdown: {
          errors: [], perCriterion: [{ key: 'tinh_dung', maxHundredths: 1000, deductedHundredths: 0, capped: false }],
          caseFlags: [], errorFlags: [], confidence: 1, mismatchedRules: [], notConsidered: [], ungradable: null,
        },
        investigation: { summary: 'x', verdict: { errors: [] }, replay: null, investigation: { toolCalls: [] } },
        challengeNotes: [{ lens: 'gian_lan', suspected: false, note: 'đã thử 12 input ngoài gói test' }],
        challengeVerdicts: [], confidenceTerms: [], noErrorAgreement: { n: 0, disagreements: 0, paused: false }, testBundle: null,
      },
      isLoading: false,
    });
    render(<InvestigatorDossier resultId="r1" sessionId="s1" />);
    expect(screen.getByText(/không thấy vấn đề \(1\)/i)).toBeInTheDocument();
    expect(screen.getByText(/đã thử 12 input ngoài gói test/)).toBeInTheDocument();
  });


  // Review I5: a failed GET /investigation used to fall into "AI đang chấm" - telling the teacher to wait
  // for something that will never arrive.
  it('shows the server error, not "AI đang chấm", when the investigation cannot be loaded', () => {
    resultsMock = () => ({ data: [baseResult], isLoading: false, isError: false });
    detailMock = () => ({ data: undefined, isLoading: false, isError: true, error: new Error('Bạn không có quyền xem bài này') });
    render(<InvestigatorDossier resultId="r1" sessionId="s1" />);
    expect(screen.getByText(/Bạn không có quyền xem bài này/)).toBeInTheDocument();
    expect(screen.queryByText(/AI đang chấm/)).not.toBeInTheDocument();
  });

  // Review I2: setManualScore never clears ungradable_class, so after a hand-graded "không chấm được" result
  // the page kept saying "- chưa có điểm nào cho bài này" right under a "Đã duyệt" pill.
  describe('an ungradable result the teacher has since graded by hand', () => {
    const manualDetail = {
      data: {
        pipeline: 'investigator', currentScore: 7, currentScoreSource: 'manual', status: 'teacher_reviewed',
        ungradableClass: 'submission', ungradableReason: 'Bài nộp là file rỗng',
        breakdown: null,
        investigation: { summary: 's', investigation: { toolCalls: [] } },
        challengeNotes: [], challengeVerdicts: [], confidenceTerms: [], noErrorAgreement: { n: 0, disagreements: 0, paused: false }, testBundle: null,
      },
      isLoading: false, isError: false, error: null,
    };

    it('shows the hand-graded score, not "chưa có điểm nào"', () => {
      resultsMock = () => ({ data: [{ ...baseResult, status: 'teacher_reviewed' }], isLoading: false, isError: false });
      detailMock = () => manualDetail as never;
      render(<InvestigatorDossier resultId="r1" sessionId="s1" />);
      expect(screen.getByText('Điểm - do bạn chấm thủ công')).toBeInTheDocument();
      expect(screen.getByText('7,0')).toBeInTheDocument();
      expect(screen.queryByText(/chưa có điểm nào cho bài này/)).not.toBeInTheDocument();
    });

    it('still says why the system could not grade it, so the hand grade is not mistaken for an automatic one', () => {
      resultsMock = () => ({ data: [{ ...baseResult, status: 'teacher_reviewed' }], isLoading: false, isError: false });
      detailMock = () => manualDetail as never;
      render(<InvestigatorDossier resultId="r1" sessionId="s1" />);
      expect(screen.getByText(/Hệ thống không tự chấm được bài này/)).toBeInTheDocument();
      expect(screen.getByText(/Bài nộp là file rỗng/)).toBeInTheDocument();
    });

    it('opens the manual dialog pre-filled with the score already given', () => {
      resultsMock = () => ({ data: [{ ...baseResult, status: 'teacher_reviewed' }], isLoading: false, isError: false });
      detailMock = () => manualDetail as never;
      render(<InvestigatorDossier resultId="r1" sessionId="s1" />);
      fireEvent.click(screen.getByRole('button', { name: 'Chấm thủ công…' }));
      expect(screen.getByLabelText(/Điểm/i)).toHaveValue('7');
    });
  });

  // Review I6: the ceiling came from `find(r => r.version === session.rubricVersion)` - every rubric starts at
  // v1, so a 10-point session could be checked against a 5-point rubric and a valid score refused.
  describe('the score ceiling belongs to the rubric pinned to this session', () => {
    const detailFlagged = {
      data: {
        pipeline: 'investigator', currentScore: 6, currentScoreSource: 'computation', status: 'flagged_for_review',
        ungradableClass: null, ungradableReason: null,
        breakdown: { errors: [], perCriterion: [], caseFlags: [], errorFlags: [], confidence: 1, mismatchedRules: [], notConsidered: [], ungradable: null },
        investigation: null, challengeNotes: [], challengeVerdicts: [], confidenceTerms: [], noErrorAgreement: { n: 0, disagreements: 0, paused: false }, testBundle: null,
      },
      isLoading: false, isError: false, error: null,
    };
    const setup = () => {
      resultsMock = () => ({ data: [baseResult], isLoading: false, isError: false });
      detailMock = () => detailFlagged as never;
      manualMutate.mockClear();
    };
    const enter = (value: string) => {
      fireEvent.click(screen.getByRole('button', { name: 'Chấm thủ công…' }));
      fireEvent.change(screen.getByLabelText(/Điểm/i), { target: { value } });
      fireEvent.click(screen.getByRole('button', { name: 'Chấm thủ công' }));
    };

    it('gộp nút Chấm thủ công về duy nhất DecisionBlock ở hồ sơ đầy đủ và hiện mức chắc chắn % trong khối quyết định', () => {
      resultsMock = () => ({ data: [baseResult], isLoading: false, isError: false });
      detailMock = () => ({
        data: {
          pipeline: 'investigator', currentScore: 6, currentScoreSource: 'computation', status: 'flagged_for_review',
          ungradableClass: null, ungradableReason: null,
          breakdown: { errors: [], perCriterion: [], caseFlags: [], errorFlags: [], confidence: 0.9, mismatchedRules: [], notConsidered: [], ungradable: null },
          investigation: null, challengeNotes: [], challengeVerdicts: [], confidenceTerms: [], noErrorAgreement: { n: 0, disagreements: 0, paused: false }, testBundle: null,
        },
        isLoading: false,
      });
      render(<InvestigatorDossier resultId="r1" sessionId="s1" />);
      expect(screen.queryByRole('button', { name: 'Chấm thủ công bài này' })).not.toBeInTheDocument();
      const aside = screen.getByRole('complementary', { name: 'Quyết định của bạn' });
      expect(aside).toHaveTextContent(/Mức chắc chắn:\s*90%/);
      expect(screen.getAllByRole('button', { name: 'Chấm thủ công…' })).toHaveLength(1);
    });

    it('picks the rubric by id, not by version', () => {
      setup();
      overviewMock = () => ({ data: [{ id: 's1', name: 'GK', roomName: 'B2', rubricId: 'rubric-b', rubricVersion: 1 }] });
      rubricsMock = () => ({ data: [
        { id: 'rubric-a', version: 1, totalPoints: 5 },
        { id: 'rubric-b', version: 1, totalPoints: 10 },
      ] });
      render(<InvestigatorDossier resultId="r1" sessionId="s1" />);
      enter('8');
      expect(manualMutate).toHaveBeenCalledWith({ resultId: 'r1', score: '8' }, expect.anything());
    });

    it('does not guess a ceiling while the session or its rubric is unknown - the server checks it', () => {
      setup();
      overviewMock = () => ({ data: [] });
      rubricsMock = () => ({ data: [] });
      render(<InvestigatorDossier resultId="r1" sessionId="s1" />);
      enter('15');
      expect(manualMutate).toHaveBeenCalledWith({ resultId: 'r1', score: '15' }, expect.anything());
    });
  });

  // Review Focus #6 at page level (nothing pinned this before): "dưới sàn" = the investigation RAN but grading
  // refused a number; it is NOT "không chấm được" (nothing ran). Branching on breakdown.ungradable instead of
  // ungradableClass would tell the teacher the environment is broken when it is not.
  it('a below-floor result (breakdown.ungradable, no ungradableClass) shows the floor reason, not the "không chấm được" screen', () => {
    resultsMock = () => ({ data: [baseResult], isLoading: false, isError: false });
    detailMock = () => ({
      data: {
        pipeline: 'investigator', currentScore: null, currentScoreSource: 'none', status: 'flagged_for_review',
        ungradableClass: null, ungradableReason: null,
        breakdown: {
          errors: [], perCriterion: [], caseFlags: [], errorFlags: [], confidence: 0, mismatchedRules: [], notConsidered: [],
          ungradable: { class: 'submission', reason: 'Tiêu chí "hieu_nang" chưa có luật nào - không tự quyết được.' },
        },
        investigation: { summary: 's', verdict: { errors: [] }, replay: null, investigation: { toolCalls: [] } },
        challengeNotes: [], challengeVerdicts: [], confidenceTerms: [], noErrorAgreement: { n: 0, disagreements: 0, paused: false }, testBundle: null,
      },
      isLoading: false,
    });
    render(<InvestigatorDossier resultId="r1" sessionId="s1" />);
    expect(screen.getByText(/hieu_nang.*chưa có luật nào/)).toBeInTheDocument();
    expect(screen.queryByText(/chưa có điểm nào cho bài này/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Chấm lại bài này/ })).not.toBeInTheDocument();
  });

  it('shows "not found" when the result is missing from the session list', () => {
    resultsMock = () => ({ data: [], isLoading: false, isError: false });
    detailMock = () => ({ data: undefined, isLoading: false, isError: false, error: null });
    const { container } = render(<InvestigatorDossier resultId="missing" sessionId="s1" />);
    expect(screen.getByText(/Không tìm thấy bài này/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Về phiên chấm' })).toHaveAttribute('href', '/teacher/grading?sessionId=s1');
    expect(container.textContent).not.toContain('Điều phối');
  });

  it('thứ tự DOM đặt DecisionBlock sau CertaintyHero/ScoreCard và trước ErrorList, chỉ có đúng một DecisionBlock', () => {
    resultsMock = () => ({ data: [baseResult], isLoading: false, isError: false });
    detailMock = () => ({
      data: {
        pipeline: 'investigator', currentScore: 6, currentScoreSource: 'computation', status: 'flagged_for_review',
        ungradableClass: null, ungradableReason: null,
        breakdown: {
          errors: [{ ruleId: 'rule-1', ruleKey: 'sai_bien', ruleName: 'Sai biên', criterionKey: 'tinh_dung', source: 'deterministic', toolCallIds: [], deductionHundredths: 150, counted: 'counted', agreement: { n: 0, disagreements: 0, paused: false } }],
          perCriterion: [{ key: 'tinh_dung', maxHundredths: 1000, deductedHundredths: 150, capped: false }],
          caseFlags: [], errorFlags: [], confidence: 0.9, mismatchedRules: [], notConsidered: [], ungradable: null,
        },
        investigation: { summary: 'x', verdict: { errors: [] }, replay: null, investigation: { toolCalls: [] } },
        challengeNotes: [], challengeVerdicts: [],
        confidenceTerms: [{ ruleKey: 'sai_bien', source: 'deterministic', cap: 1, deductionHundredths: 150 }],
        noErrorAgreement: { n: 0, disagreements: 0, paused: false }, testBundle: null,
      },
      isLoading: false,
    });
    render(<InvestigatorDossier resultId="r1" sessionId="s1" />);
    const decisions = screen.getAllByRole('complementary', { name: 'Quyết định của bạn' });
    expect(decisions).toHaveLength(1);
    const hero = screen.getByRole('region', { name: 'Mức chắc chắn của bài' });
    const errorHeading = screen.getByRole('heading', { name: /Lỗi/ });
    expect(hero.compareDocumentPosition(decisions[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(decisions[0].compareDocumentPosition(errorHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(decisions[0]).not.toHaveClass('lg:sticky');
    expect(decisions[0].parentElement).toHaveClass('lg:sticky', 'lg:top-4', 'lg:self-start');
  });

  it('giữ ruleName hợp lệ đầu tiên khi cùng ruleKey lặp lại kèm bản ghi rỗng; ẩn nút Chấm thủ công header ở UngradableView', () => {
    resultsMock = () => ({ data: [baseResult], isLoading: false, isError: false });
    detailMock = () => ({
      data: {
        pipeline: 'investigator', currentScore: 6, currentScoreSource: 'computation', status: 'flagged_for_review',
        ungradableClass: null, ungradableReason: null,
        breakdown: {
          errors: [
            { ruleId: 'rule-1', ruleKey: 'sai_bien', ruleName: 'Sai biên', criterionKey: 'tinh_dung', source: 'deterministic', toolCallIds: [], deductionHundredths: 100, counted: 'counted', agreement: { n: 0, disagreements: 0, paused: false } },
            { ruleId: 'rule-2', ruleKey: 'sai_bien', ruleName: '   ', criterionKey: 'tinh_dung', source: 'deterministic', toolCallIds: [], deductionHundredths: 50, counted: 'counted', agreement: { n: 0, disagreements: 0, paused: false } },
          ],
          perCriterion: [{ key: 'tinh_dung', maxHundredths: 1000, deductedHundredths: 150, capped: false }],
          caseFlags: [], errorFlags: [], confidence: 0.9, mismatchedRules: [], notConsidered: [], ungradable: null,
        },
        investigation: { summary: 'x', verdict: { errors: [] }, replay: null, investigation: { toolCalls: [] } },
        challengeNotes: [], challengeVerdicts: [],
        confidenceTerms: [{ ruleKey: 'sai_bien', source: 'deterministic', cap: 1, deductionHundredths: 150 }],
        noErrorAgreement: { n: 0, disagreements: 0, paused: false }, testBundle: null,
      },
      isLoading: false,
    });
    const { unmount } = render(<InvestigatorDossier resultId="r1" sessionId="s1" />);
    // CertaintyHero + ConfidenceBreakdown + ErrorList(rule-1) đều giữ 'Sai biên'
    expect(screen.getAllByText('Sai biên')).toHaveLength(3);
    unmount();

    resultsMock = () => ({ data: [{ ...baseResult, ungradableReason: 'x' }], isLoading: false, isError: false });
    detailMock = () => ({
      data: { pipeline: 'investigator', currentScore: null, currentScoreSource: 'none', status: 'flagged_for_review', ungradableClass: 'system', ungradableReason: 'x', breakdown: null, investigation: { summary: 's', investigation: { toolCalls: [] } }, challengeNotes: [], challengeVerdicts: [], confidenceTerms: [], noErrorAgreement: { n: 0, disagreements: 0, paused: false }, testBundle: null },
      isLoading: false,
    });
    render(<InvestigatorDossier resultId="r1" sessionId="s1" />);
    // Chỉ có đúng 1 nút "Chấm thủ công bài này" (từ UngradableView, không trùng ở DossierHeader)
    expect(screen.getAllByRole('button', { name: 'Chấm thủ công bài này' })).toHaveLength(1);
  });
});

describe('InvestigatorDossier - rubric theo câu hỏi (QS)', () => {
  afterEach(() => {
    overviewMock = () => ({ data: [] as unknown[] });
    rubricsMock = () => ({ data: [] as unknown[] });
  });

  const qsSession = [{ id: 's1', name: 'Kiểm tra giữa kỳ', roomName: 'A201', rubricId: 'rb1', status: 'open' }];
  const qsRubrics = [{ id: 'rb1', name: 'Rubric CTDL', version: 1, isActive: true, totalPoints: 7, criteria: [], approaches: RUBRIC }];
  const qsResult = { ...baseResult, status: 'flagged_for_review', currentScore: 4 };

  const qsDetail = (data: typeof QS_D, currentScore: number | null) => ({
    pipeline: 'investigator',
    currentScore,
    currentScoreSource: 'computation',
    status: 'flagged_for_review',
    ungradableClass: null,
    ungradableReason: null,
    breakdown: { errors: [], perCriterion: [], caseFlags: [], errorFlags: [], confidence: 0.82, mismatchedRules: [], notConsidered: [], ungradable: null, qs: data.breakdown },
    investigation: { kind: 'verdict', summary: '', flags: [], verdict: null, replay: null, investigation: { toolCalls: TOOL_CALLS, structuredResults: STRUCTURED } },
    challengeNotes: [],
    challengeVerdicts: [],
    confidenceTerms: [],
    noErrorAgreement: { n: 0, disagreements: 0, paused: false },
    testBundle: null,
    qs: data.qs,
  });

  const renderWith = (detail: unknown) => {
    resultsMock = () => ({ data: [qsResult], isLoading: false, isError: false });
    detailMock = () => ({ data: detail, isLoading: false });
    overviewMock = () => ({ data: qsSession });
    rubricsMock = () => ({ data: qsRubrics });
    return render(<InvestigatorDossier resultId="r1" sessionId="s1" />);
  };

  it('d.qs có: biến thể QS - có thẻ điểm của câu, không có bảng lỗi, bảng tiêu chí, đường điều tra hay "Đặt giá"', () => {
    renderWith(qsDetail(QS_D, 4));
    expect(screen.getByRole('region', { name: 'Điểm của câu' })).toBeInTheDocument();
    expect(screen.queryByText('Lỗi hệ thống tìm thấy')).toBeNull();
    expect(screen.queryByText('Sửa quy tắc này')).toBeNull();
    expect(screen.queryByText('Theo tiêu chí')).toBeNull();
    expect(screen.queryByText('Các bước hệ thống đã làm')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Đặt giá' })).toBeNull();
  });

  it('DecisionBlock nhận qs: bài QS đang chờ duyệt có nút chấp nhận điểm, không chờ danh sách nhóm', () => {
    renderWith(qsDetail(QS_D, 4));
    expect(screen.getByRole('button', { name: 'Chấp nhận điểm 4,0' })).toBeEnabled();
  });

  it('d.qs null: giữ nguyên bố cục cũ (có đường điều tra, không có thẻ điểm của câu)', () => {
    const classic = { ...qsDetail(QS_D, 4), qs: null, breakdown: { ...qsDetail(QS_D, 4).breakdown, qs: null } };
    renderWith(classic);
    expect(screen.queryByRole('region', { name: 'Điểm của câu' })).toBeNull();
    expect(screen.getByText('Các bước hệ thống đã làm')).toBeInTheDocument();
  });

  it('d.qs có nhưng breakdown.qs vắng: rơi về bố cục cũ, không văng lỗi', () => {
    const noBreakdownQs = { ...qsDetail(QS_D, 4), breakdown: { ...qsDetail(QS_D, 4).breakdown, qs: undefined } };
    renderWith(noBreakdownQs);
    expect(screen.queryByRole('region', { name: 'Điểm của câu' })).toBeNull();
    expect(screen.getByText('Các bước hệ thống đã làm')).toBeInTheDocument();
  });

  it('hồ sơ mù (không có khoá qs): không văng lỗi, bố cục cũ', () => {
    const blind = qsDetail(QS_D, 4);
    const { qs: _omitted, ...noQs } = blind;
    void _omitted;
    renderWith(noQs);
    expect(screen.queryByRole('region', { name: 'Điểm của câu' })).toBeNull();
    expect(screen.getByText('Các bước hệ thống đã làm')).toBeInTheDocument();
  });

  it('bàn làm việc QA chuyển tab và bật chế độ Xem gộp tất cả mà vẫn giữ nguyên mọi phần trong DOM', () => {
    const classic = { ...qsDetail(QS_D, 4), qs: null, breakdown: { ...qsDetail(QS_D, 4).breakdown, qs: null } };
    renderWith(classic);

    const errorsTab = screen.getByRole('tab', { name: /Lỗi & Phản biện/ });
    const trailTab = screen.getByRole('tab', { name: /Nhật ký điều tra/ });
    const showAllBtn = screen.getByRole('button', { name: 'Xem gộp tất cả' });

    expect(errorsTab).toHaveAttribute('aria-selected', 'true');
    expect(trailTab).toHaveAttribute('aria-selected', 'false');
    expect(showAllBtn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(trailTab);
    expect(trailTab).toHaveAttribute('aria-selected', 'true');
    expect(errorsTab).toHaveAttribute('aria-selected', 'false');

    fireEvent.click(showAllBtn);
    expect(showAllBtn).toHaveAttribute('aria-pressed', 'true');
    // Nút "Xem gộp tất cả" nằm ngoài role="tablist"
    const tablist = screen.getByRole('tablist', { name: 'Phân khu hồ sơ chấm bài' });
    expect(tablist).not.toContainElement(showAllBtn);
  });

  it('khi breakdown null nhưng có investigation: tự fallback sang tab Nhật ký điều tra', () => {
    const onlyInvestigation = { ...qsDetail(QS_D, 4), qs: null, breakdown: null };
    renderWith(onlyInvestigation);
    const trailTab = screen.getByRole('tab', { name: /Nhật ký điều tra/ });
    expect(trailTab).toHaveAttribute('aria-selected', 'true');
  });
});
