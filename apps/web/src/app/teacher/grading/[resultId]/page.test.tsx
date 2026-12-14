import { Suspense } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import GradingDetailPage from './page';
import type { GradingResult, Rubric, SubmissionText } from '@/lib/api/grading';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('sessionId=e1'),
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('../_components/PlaygroundFromSubmissionButton', () => ({
  PlaygroundFromSubmissionButton: () => <button type="button">Chạy thử</button>,
}));

vi.mock('mammoth', () => ({
  default: { convertToHtml: vi.fn() },
  convertToHtml: vi.fn(),
}));
vi.mock('@/components/submissions/SubmissionPreviewModal', () => ({
  SubmissionPreviewModal: () => null,
}));
vi.mock('./_components/ManualCourseBrowse', () => ({
  ManualCourseBrowseProvider: ({ children }: { children: React.ReactNode }) => children,
  ManualStructureColumn: ({
    expanded,
    onExpandedChange,
  }: {
    expanded: boolean;
    onExpandedChange: (open: boolean) => void;
  }) => (
    <section>
      <button type="button" aria-expanded={expanded} onClick={() => onExpandedChange(!expanded)}>
        Cấu trúc bài làm
      </button>
      {expanded ? <div data-testid="structure-tree">cây tệp</div> : null}
    </section>
  ),
  ManualContentColumn: () => (
    <div>
      <h2>Nội dung</h2>
    </div>
  ),
}));

const submitMock = vi.fn();
let resultsData: GradingResult[] = [];
let textData: SubmissionText | undefined;
let readinessData: unknown = { level: 'with_question', warning: null, hasQuestion: true, hasModelAnswer: false };
let investigationData: unknown;
let rubricsData: Rubric[];
const textArgs: (string | undefined)[] = [];

const rubric: Rubric = {
  id: 'rub-1',
  teacherId: 'gv-1',
  name: 'Rubric CTDL',
  version: 3,
  isActive: true,
  totalPoints: 4,
  criteria: [{ id: 'c1', key: 'nhat_quan', description: 'Xử lý nhất quán dữ liệu', maxPoints: 4 }],
};

vi.mock('@/hooks/useAudit', () => ({
  useOpenSubmission: () => ({ mutate: () => {}, isPending: false, isError: false, error: null }),
}));
vi.mock('@/hooks/useGrading', () => ({
  useGradingResults: () => ({ data: resultsData, isLoading: false }),
  useGradingReadiness: () => ({ data: readinessData, isLoading: false }),
  useSubmissionText: (resultId?: string) => {
    textArgs.push(resultId);
    return { data: textData, isLoading: false };
  },
  useRubrics: () => ({ data: rubricsData, isLoading: false }),
  useSubmitReview: () => ({ mutate: submitMock, isPending: false, isError: false, error: null }),
  useResultInvestigation: () => ({ data: investigationData, isLoading: false }),
  useSetManualScore: () => ({ mutate: vi.fn(), isPending: false, isError: false, error: null }),
  useSetErrorException: () => ({ mutate: vi.fn(), isPending: false, isError: false, error: null }),
}));

// "Quyết định của bạn" đọc nhóm duyệt nhanh và gọi xác nhận - không phải thứ trang này kiểm, nên mock rỗng.
vi.mock('@/hooks/useReviewGroups', () => ({
  useMarkResultOpened: () => ({ mutate: vi.fn() }),
  useReviewGroups: () => ({ data: [], isSuccess: true }),
  useConfirmReviewGroup: () => ({ mutate: vi.fn(), isPending: false, isError: false, error: null, data: undefined }),
}));
let overviewSession: Record<string, unknown> = {
  id: 'e1',
  name: 'Cuối kỳ',
  rubricId: 'rub-1',
  rubricVersion: 3,
};
vi.mock('@/hooks/useSubmissionOverview', () => ({
  useSessionOverview: () => ({
    data: [overviewSession],
    isLoading: false,
  }),
}));

// Panel kiểm mù có test riêng (AuditReview.test.tsx); ở đây chỉ kiểm việc trang có dựng nó đúng lúc và giữ nó đúng lúc.
vi.mock('./_components/AuditReview', () => ({
  AuditReview: (p: { resultId: string; studentMssv: string; onRecorded: () => void; onOpenDossier: () => void }) => (
    <div data-testid="audit-panel" data-result={p.resultId} data-mssv={p.studentMssv}>
      <button type="button" onClick={p.onRecorded}>ghi nhận xét</button>
      <button type="button" onClick={p.onOpenDossier}>mở hồ sơ</button>
    </div>
  ),
}));
// `InvestigatorDossier` (rendered for real here) now mounts the ruler-origin note, whose hooks need a QueryClientProvider.
vi.mock('@/app/teacher/grading/_components/RulerOriginNote', () => ({ RulerOriginNote: () => null }));
vi.mock('../_components/RegradeButton', () => ({
  RegradeButton: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));

function result(over: Partial<GradingResult> = {}): GradingResult {
  return {
    id: 'r1',
    submissionId: 's1',
    studentMssv: '2151010023',
    studentName: 'Nguyễn Minh Anh',
    homeClassId: 'class-a',
    homeClassName: 'N01',
    status: 'flagged_for_review',
    modelUsed: 'keyword-match@1',
    aiTotalScore: 0,
    confidence: 0.42,
    flagForReview: true,
    ungradableReason: null,
    criterionResults: [
      {
        criterionId: 'c1',
        verdict: 'not_met',
        points: 0,
        evidence: 'ghi một bản ghi trạng thái trung gian',
        check: 'ok',
      },
    ],
    advocateOpinion: null,
    contextUsedQuestion: null,
    contextUsedModelAnswer: null,
    finalScore: null,
    reviewedAt: null,
    reviewedByName: null,
    editedCriteria: null,
    ...over,
  };
}

async function page() {
  // Trang dùng `use(params)` - Next 15 truyền params dưới dạng Promise, và
  // `use` suspend ở lần render đầu kể cả khi promise đã resolve. Cần CẢ ranh
  // giới Suspense lẫn một `act` được await, nếu không render đồng bộ của RTL
  // dừng lại ở fallback và mọi truy vấn đều không thấy gì.
  await act(async () => {
    render(
      <Suspense fallback={null}>
        <GradingDetailPage params={Promise.resolve({ resultId: 'r1' })} />
      </Suspense>,
    );
  });
}

describe('GradingDetailPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    investigationData = undefined;
    rubricsData = [rubric];
    textArgs.length = 0;
    overviewSession = {
      id: 'e1',
      name: 'Cuối kỳ',
      rubricId: 'rub-1',
      rubricVersion: 3,
    };
    resultsData = [result()];
    readinessData = {
      level: 'with_question',
      warning: null,
      hasQuestion: true,
      hasModelAnswer: false,
    };
    textData = {
      paragraphs: ['Em ghi một bản ghi trạng thái trung gian rồi hoàn tác sau.'],
      spans: [{ criterionId: 'c1', paragraph: 0, start: 3, end: 40 }],
      unlocatable: [],
      truncatedByGrading: false,
    };
  });

  it('bài kiểm mẫu chưa kiểm → panel kiểm mù, không phải hồ sơ điều tra và không phải form chấm theo tiêu chí (T-SAMP-1)', async () => {
    resultsData = [result({ pipeline: 'investigator', status: 'audit_pending', currentScore: null, criterionResults: [] })];
    await page();

    const panel = await screen.findByTestId('audit-panel');
    expect(panel).toHaveAttribute('data-result', 'r1');
    expect(panel).toHaveAttribute('data-mssv', '2151010023');
    expect(screen.queryByRole('button', { name: /Duyệt bài/ })).not.toBeInTheDocument();
  });

  it('bài đã nhận xét (teacher_reviewed) không còn là panel kiểm mù', async () => {
    resultsData = [result({ pipeline: 'investigator', status: 'teacher_reviewed', currentScore: 8.5, criterionResults: [] })];
    await page();

    expect(screen.queryByTestId('audit-panel')).not.toBeInTheDocument();
  });

  // D19: ghi nhận xét đổi trạng thái bài sang teacher_reviewed; nếu danh sách làm mới (focus cửa sổ) trước khi giảng
  // viên đọc so sánh thì trang chuyển sang hồ sơ thường và bản tiết lộ biến mất.
  it('giữ panel sau khi ghi nhận xét dù danh sách đã đổi trạng thái bài, tới khi bấm "Mở hồ sơ"', async () => {
    resultsData = [result({ pipeline: 'investigator', status: 'audit_pending', currentScore: null, criterionResults: [] })];
    const params = Promise.resolve({ resultId: 'r1' });
    // Một hàm dựng phần tử MỚI mỗi lần: `rerender` với đúng phần tử cũ khiến React bỏ qua render (cùng tham chiếu,
    // không đổi state/context), nên trang không bao giờ đọc `resultsData` mới và test không bắt được gì.
    const tree = () => (
      <Suspense fallback={null}>
        <GradingDetailPage params={params} />
      </Suspense>
    );
    let view!: ReturnType<typeof render>;
    await act(async () => {
      view = render(tree());
    });

    fireEvent.click(await screen.findByRole('button', { name: 'ghi nhận xét' }));
    resultsData = [result({ pipeline: 'investigator', status: 'teacher_reviewed', currentScore: 8.5, criterionResults: [] })];
    await act(async () => {
      view.rerender(tree());
    });
    expect(screen.getByTestId('audit-panel')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'mở hồ sơ' }));
    expect(screen.queryByTestId('audit-panel')).not.toBeInTheDocument();
  });

  it('bài đang chấm thì chỉ đọc, không có nút Lưu', async () => {
    resultsData = [
      result({
        status: 'ai_grading',
        gradingTriggeredAt: new Date(Date.now() - 3 * 60_000 - 12_000).toISOString(),
      }),
    ];
    await page();

    expect(await screen.findByText(/AI đang chấm bài này - đã 3 phút 1\d giây/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Duyệt bài/ })).not.toBeInTheDocument();
  });

  it('bài đã chốt thì cảnh báo sẽ ghi nhật ký', async () => {
    resultsData = [result({ status: 'finalized', finalScore: 4 })];
    await page();

    expect(await screen.findByText(/ghi vào nhật ký/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Lưu và ghi nhật ký/ })).toBeInTheDocument();
  });

  // T-UI-19 / Review Focus 5. A code result on the legacy path has no run evidence to correct against; an essay does
  // (appeal path with an audit log). Only the first loses its edit button after finalizing.
  const codeByReading = (over: Partial<GradingResult> = {}) =>
    result({ pipeline: 'one_shot', deliverableType: 'code_project', deliverableLanguage: 'java', ...over });

  it('bài code chấm bằng đọc mã: có nhãn, và chưa chốt thì vẫn duyệt được', async () => {
    resultsData = [codeByReading()];
    await page();

    expect(screen.getByText('Chấm bằng đọc mã, không chạy')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Duyệt bài' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Chấm lại bằng AI' })).toBeInTheDocument();
  });

  it('bài code chấm bằng đọc mã đã chốt: KHÔNG còn nút sửa nào và nói vì sao', async () => {
    resultsData = [codeByReading({ status: 'finalized', finalScore: 4 })];
    await page();

    expect(screen.queryByRole('button', { name: /Lưu/ })).not.toBeInTheDocument();
    expect(screen.getByText(/không sửa được/)).toBeInTheDocument();
    // The "changes will be logged" warning would contradict the missing button.
    expect(screen.queryByText(/sẽ được ghi vào nhật ký/)).not.toBeInTheDocument();
  });

  it('bài tự luận đã chốt vẫn sửa được và ghi nhật ký (không đổi)', async () => {
    resultsData = [result({ status: 'finalized', finalScore: 4, deliverableType: 'document' })];
    await page();

    expect(screen.getByRole('button', { name: /Lưu và ghi nhật ký/ })).toBeInTheDocument();
    expect(screen.queryByText('Chấm bằng đọc mã, không chạy')).not.toBeInTheDocument();
  });

  it('gửi ĐỦ mọi tiêu chí kèm ghi chú khi lưu', async () => {
    await page();
    await screen.findByText('Xử lý nhất quán dữ liệu');

    fireEvent.click(screen.getByRole('button', { name: /Ghi chú · tuỳ chọn/i }));
    fireEvent.change(screen.getByLabelText(/Ghi chú riêng/), {
      target: { value: 'châm chước lỗi chính tả' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Duyệt bài$/ }));

    expect(submitMock).toHaveBeenCalledWith(
      expect.objectContaining({
        gradingResultId: 'r1',
        criteria: [{ criterionId: 'c1', verdict: 'not_met', points: 0 }],
        privateNote: 'châm chước lỗi chính tả',
      }),
      expect.anything(),
    );
  });

  it('cho điểm lại thì tổng đổi theo, và payload mang điểm mới', async () => {
    await page();
    await screen.findByText('Xử lý nhất quán dữ liệu');

    fireEvent.click(screen.getByRole('button', { name: '4' }));
    fireEvent.click(screen.getByRole('button', { name: /^Duyệt bài$/ }));

    expect(submitMock).toHaveBeenCalledWith(
      expect.objectContaining({
        criteria: [{ criterionId: 'c1', verdict: 'met', points: 4 }],
      }),
      expect.anything(),
    );
  });

  it('báo riêng cho bài mà lượt chấm không dùng đề bài', async () => {
    resultsData = [result({ contextUsedQuestion: false })];
    await page();
    expect(await screen.findByText(/không dùng đề bài/)).toBeInTheDocument();
  });

  it('không cảnh báo khi contextUsedQuestion là null', async () => {
    await page();
    await screen.findByText('Xử lý nhất quán dữ liệu');
    // null = bài chấm trước khi hệ thống đo, khác false = đã đo và không có.
    expect(screen.queryByText(/không dùng đề bài/)).not.toBeInTheDocument();
  });

  it('không tìm thấy bài thì chỉ đường quay lại, không hiện trang trống', async () => {
    resultsData = [];
    await page();
    expect(await screen.findByText(/Không tìm thấy bài này/)).toBeInTheDocument();
  });

  it('AI không chấm được thì nói rõ lý do, không phải im lặng', async () => {
    resultsData = [
      result({
        ungradableReason:
          'HTTP 400 invalid_request_error (nội dung lỗi bị cắt - có thể chứa bài làm)',
        criterionResults: [],
        aiTotalScore: null,
      }),
    ];
    await page();

    expect(await screen.findByText(/AI không chấm được bài này/)).toBeInTheDocument();
    // Không phải một câu chung chung - đúng lý do đã lưu, để giảng viên/
    // quản trị viên biết cần làm gì (ở đây: nạp lại quota).
    expect(screen.getByText(/nội dung lỗi bị cắt/)).toBeInTheDocument();
  });

  it('AI không chấm được → chấm thủ công được, Duyệt bài gửi đủ tiêu chí từ rubric', async () => {
    resultsData = [
      result({
        ungradableReason:
          'HTTP 400 invalid_request_error (nội dung lỗi bị cắt - có thể chứa bài làm)',
        criterionResults: [],
        aiTotalScore: null,
      }),
    ];
    await page();

    // Rubric của test có đúng một tiêu chí, maxPoints 4 (xem fixture
    // `rubric` ở đầu file) - nó phải hiện được dù `criterionResults` rỗng.
    await screen.findByText('Xử lý nhất quán dữ liệu');
    expect(screen.getByText(/AI chưa chấm tiêu chí này/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '4' }));
    fireEvent.click(screen.getByRole('button', { name: /^Duyệt bài$/ }));

    expect(submitMock).toHaveBeenCalledWith(
      expect.objectContaining({
        criteria: [{ criterionId: 'c1', verdict: 'met', points: 4 }],
      }),
      expect.anything(),
    );
  });

  // Review I6 (the one_shot twin): `version` is only unique per (teacher, name) and every rubric starts at v1,
  // so `find(version === session.rubricVersion)` could hand the review form ANOTHER rubric's criteria.
  it('lấy tiêu chí từ rubric ghim cho phiên (theo id), không phải rubric đầu tiên cùng số phiên bản', async () => {
    rubricsData = [
      { ...rubric, id: 'rub-0', name: 'Rubric khác', criteria: [{ id: 'c1', key: 'khac', description: 'Tiêu chí của rubric khác', maxPoints: 4 }] },
      rubric,
    ];
    await page();

    expect(await screen.findByText('Xử lý nhất quán dữ liệu')).toBeInTheDocument();
    expect(screen.queryByText('Tiêu chí của rubric khác')).not.toBeInTheDocument();
  });

  // Review I4: an investigator result is a code_project and has no document text - reading it only made the
  // backend hit object storage and log a warning on every page open.
  it('không tải nội dung bài nộp cho bài đi đường điều tra', async () => {
    resultsData = [result({ pipeline: 'investigator', currentScore: 8.5, currentScoreSource: 'computation', criterionResults: [], aiTotalScore: 8.5 })];
    investigationData = undefined;
    await page();

    expect(textArgs.at(-1)).toBeUndefined();
  });

  it('vẫn tải nội dung bài nộp cho bài chấm theo tiêu chí', async () => {
    await page();
    await screen.findByText('Xử lý nhất quán dữ liệu');
    expect(textArgs.at(-1)).toBe('r1');
  });

  it('môn chấm thủ công: cấu trúc + nội dung file, không «AI đề xuất» / cột Bài làm essay', async () => {
    overviewSession = {
      id: 'e1',
      name: 'WWW',
      rubricId: 'rub-1',
      rubricVersion: 3,
      usesAiGrading: false,
      courseCode: '4220003950',
    };
    resultsData = [
      result({
        pipeline: 'one_shot',
        aiTotalScore: null,
        criterionResults: [],
        deliverableType: 'code_project',
        deliverableLanguage: 'java',
      }),
    ];
    await page();

    expect(await screen.findByText(/Môn này chấm thủ công theo rubric/)).toBeInTheDocument();
    expect(screen.queryByText('Chấm bằng đọc mã, không chạy')).not.toBeInTheDocument();
    expect(screen.queryByText('Có đề bài')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Bài code này được chấm bằng cách đọc mã/),
    ).not.toBeInTheDocument();
    const structureToggle = screen.getByRole('button', { name: 'Cấu trúc bài làm' });
    const notesToggle = screen.getByRole('button', { name: /Ghi chú/ });
    expect(structureToggle).toHaveAttribute('aria-expanded', 'false');
    expect(notesToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('structure-tree')).not.toBeInTheDocument();
    fireEvent.click(structureToggle);
    expect(structureToggle).toHaveAttribute('aria-expanded', 'true');
    expect(notesToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('structure-tree')).toBeInTheDocument();
    fireEvent.click(notesToggle);
    expect(structureToggle).toHaveAttribute('aria-expanded', 'false');
    expect(notesToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('structure-tree')).not.toBeInTheDocument();
    expect(screen.getByText('Nội dung')).toBeInTheDocument();
    expect(screen.getByText('Chấm điểm')).toBeInTheDocument();
    expect(screen.queryByText('Bài làm')).not.toBeInTheDocument();
    expect(screen.queryByText(/AI đề xuất/)).not.toBeInTheDocument();
    expect(textArgs.at(-1)).toBeUndefined();
  });

  it('bài pipeline=investigator → hồ sơ điều tra, không phải form chấm theo tiêu chí', async () => {
    resultsData = [
      result({
        pipeline: 'investigator',
        currentScore: 8.5,
        currentScoreSource: 'computation',
        criterionResults: [],
        aiTotalScore: 8.5,
      }),
    ];
    investigationData = {
      pipeline: 'investigator',
      currentScore: 8.5,
      currentScoreSource: 'computation',
      status: 'flagged_for_review',
      ungradableClass: null,
      ungradableReason: null,
      breakdown: {
        errors: [
          {
            ruleId: 'rule-1', ruleKey: 'sai_bien', ruleName: 'Sai biên', ruleDescription: null, predicate: null, agreement: { n: 0, disagreements: 0, paused: false }, criterionKey: 'c1',
            source: 'deterministic', toolCallIds: [], deductionHundredths: 150, counted: 'counted',
          },
        ],
        perCriterion: [{ key: 'c1', maxHundredths: 1000, deductedHundredths: 150, capped: false }],
        caseFlags: [], errorFlags: [], confidence: 1, mismatchedRules: [], notConsidered: [], ungradable: null,
      },
      investigation: { kind: 'verdict', summary: 's', flags: [], verdict: { errors: [] }, replay: null, investigation: { toolCalls: [] } },
      challengeNotes: [],
      challengeVerdicts: [], confidenceTerms: [], noErrorAgreement: { n: 0, disagreements: 0, paused: false }, testBundle: null,
    };
    await page();

    expect(await screen.findByText('Lỗi hệ thống tìm thấy')).toBeInTheDocument();
    // Không có bàn chấm theo tiêu chí của đường one_shot.
    expect(screen.queryByRole('button', { name: /Duyệt bài/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Thang chấm & giải trình')).not.toBeInTheDocument();
  });

  it('bài đang chấm chưa có tiêu chí → khung Thang chấm hiện câu chờ và skeleton thay vì trống', async () => {
    resultsData = [result({ status: 'ai_grading', criterionResults: [], aiTotalScore: null, confidence: null })];
    await page();

    expect(screen.getByText('AI đang chấm bài này; kết quả hiện ở đây khi xong.')).toBeInTheDocument();
    const scrollArea = document.querySelector('[data-criteria-scroll]');
    expect(scrollArea?.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('link', { name: 'Mở phiên để chấm lại' })).toHaveAttribute('href', '/teacher/grading?sessionId=e1');
  });

  it('bài đang chấm nhưng đã có tiêu chí → vẫn hiện các tiêu chí, không đè skeleton', async () => {
    resultsData = [result({ status: 'ai_graded' })];
    await page();

    expect(screen.queryByText('AI đang chấm bài này; kết quả hiện ở đây khi xong.')).not.toBeInTheDocument();
    expect(screen.getByText('Xử lý nhất quán dữ liệu')).toBeInTheDocument();
  });

  it('liên kết quay lại gọi là "Về phiên chấm" và không dùng "Điều phối"', async () => {
    await page();
    expect(screen.getByRole('link', { name: 'Về phiên chấm' })).toHaveAttribute('href', '/teacher/grading?sessionId=e1');
    expect(screen.queryByText(/Điều phối/)).not.toBeInTheDocument();
  });

  it('khi không tìm thấy bài → liên kết quay lại gọi là "phiên chấm"', async () => {
    resultsData = [];
    await page();
    expect(screen.getByRole('link', { name: 'phiên chấm' })).toHaveAttribute('href', '/teacher/grading');
    expect(screen.queryByText(/Điều phối/)).not.toBeInTheDocument();
  });
});
