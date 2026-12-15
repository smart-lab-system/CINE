import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { QsDossier } from './QsDossier';
import { QS_A, QS_D, RUBRIC, STRUCTURED, TOOL_CALLS } from './qs-fixtures';

vi.mock('@/hooks/useReviewGroups', () => ({
  useReviewGroups: () => ({ data: [], isSuccess: true }),
  useConfirmReviewGroup: () => ({ mutate: vi.fn(), isPending: false, isError: false, error: null, data: undefined }),
}));
vi.mock('@/components/submissions/SubmissionPreviewModal', () => ({
  SubmissionPreviewModal: ({ open }: { open: boolean }) => (open ? <div role="dialog">Xem bài nộp</div> : null),
}));

function detailOf(data: typeof QS_A, currentScore: number | null, status = 'flagged_for_review') {
  return {
    pipeline: 'investigator',
    currentScore,
    currentScoreSource: 'computation',
    status,
    ungradableClass: null,
    ungradableReason: null,
    breakdown: { errors: [], perCriterion: [], caseFlags: [], errorFlags: [], confidence: 0.82, mismatchedRules: [], notConsidered: [], ungradable: null, qs: data.breakdown },
    investigation: {
      kind: 'verdict',
      summary: '',
      flags: [],
      verdict: null,
      replay: null,
      investigation: { toolCalls: TOOL_CALLS, structuredResults: STRUCTURED },
    },
    challengeNotes: [],
    challengeVerdicts: [],
    confidenceTerms: [],
    noErrorAgreement: { n: 0, disagreements: 0, paused: false },
    testBundle: null,
    qs: data.qs,
  };
}

beforeAll(() => {
  // jsdom không cuộn; khối bước gọi scrollIntoView khi mở từ thẻ điểm.
  Element.prototype.scrollIntoView = vi.fn();
});

function renderDossier(data: typeof QS_A, currentScore: number | null = 7, extra: Partial<React.ComponentProps<typeof QsDossier>> = {}) {
  const detail = detailOf(data, currentScore);
  return render(
    <QsDossier
      sessionId="s1"
      resultId="r1"
      studentMssv="21000001"
      studentName="Nguyễn Văn Mẫu"
      detail={detail as never}
      qs={data.qs}
      breakdownQs={data.breakdown}
      rubric={RUBRIC}
      paused={false}
      onOpenManualScore={vi.fn()}
      {...extra}
    />,
  );
}

describe('QsDossier', () => {
  it('ráp đủ các khối: điểm, cách giải và bằng chứng, quyết định, phạm vi đã kiểm', () => {
    renderDossier(QS_A);
    expect(screen.getByRole('region', { name: 'Điểm của câu' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Cách giải và bằng chứng' })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Quyết định của bạn' })).toBeInTheDocument();
    expect(screen.getByText('Hệ thống đã kiểm tra những gì')).toBeInTheDocument();
  });

  it('quyết định nhận qs: bài đang chờ duyệt có nút chấp nhận điểm ngay (không chờ danh sách nhóm)', () => {
    renderDossier(QS_D, 4);
    expect(screen.getByRole('button', { name: 'Chấp nhận điểm 4,0' })).toBeEnabled();
  });

  it('lượt kiểm tra không gắn với bước nào của cách đang hiện nằm trong mục gập "Các lượt kiểm tra khác"', () => {
    renderDossier(QS_A);
    expect(screen.getByText('Các lượt kiểm tra khác (1): không gắn với bước nào của cách giải này')).toBeInTheDocument();
  });

  it('có mục bị từ chối (cờ "Bằng chứng không khớp lượt kiểm tra thật" có chỗ để đối chiếu): danh sách "bỏ qua" hiện ở khối bằng chứng; bài sạch không hiện', () => {
    const { unmount } = renderDossier(QS_D, 4);
    expect(screen.getByText('Hệ thống đã bỏ qua 1 mục khi chấm bài này')).toBeInTheDocument();
    unmount();
    renderDossier(QS_A);
    expect(screen.queryByText(/Hệ thống đã bỏ qua/)).toBeNull();
  });

  it('cách giải thứ ba (chỉ có ở danh sách báo cáo, không có ở bảng bước) vẫn thấy được', () => {
    const data = structuredClone(QS_A);
    data.qs.rejectedApproaches = [{ approachKey: 'brute_force', reason: 'extra_approach' }];
    renderDossier(data);
    expect(screen.getByText('Hệ thống đã bỏ qua 1 mục khi chấm bài này')).toBeInTheDocument();
    expect(screen.getByText(/vượt quá hai cách hệ thống xét/)).toBeInTheDocument();
  });

  it('bước bị loại của cách không được chọn: danh sách nói rõ nó không tính vào điểm bài (lấy cách chọn từ breakdown)', () => {
    const data = structuredClone(QS_A);
    data.qs.rejectedSteps = [{ approachKey: 'brute_force', stepKey: 'bf_best', reason: 'fabricated_tool_call' }];
    renderDossier(data);
    expect(screen.getByText(/Cách giải này không được chọn để chấm, nên bước này không tính vào điểm bài\./)).toBeInTheDocument();
  });

  it('bấm "Xem bằng chứng bước N" ở thẻ điểm mở đúng bước ở khối bằng chứng', () => {
    renderDossier(QS_D, 4);
    const step = screen.getByRole('button', { name: /Logic cửa sổ kích thước k/ });
    expect(step).toHaveAttribute('aria-expanded', 'true');
    // Gập bước rồi bấm nút ở thẻ điểm: bước phải mở lại.
    fireEvent.click(step);
    expect(step).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Xem bằng chứng bước 3' }));
    expect(step).toHaveAttribute('aria-expanded', 'true');
  });

  it('chuyển cách giải bằng thẻ: bảng bước đổi theo cách được chọn', () => {
    renderDossier(QS_A);
    expect(screen.queryByRole('button', { name: /Vòng lặp lồng nhau/ })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /Brute Force/ }));
    expect(screen.getByRole('button', { name: /Vòng lặp lồng nhau/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Brute Force/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('"Mở bài nộp" trong một bước mở hộp xem bài nộp', () => {
    renderDossier(QS_D, 4);
    const body = document.getElementById(screen.getByRole('button', { name: /Logic cửa sổ kích thước k/ }).getAttribute('aria-controls')!)!;
    fireEvent.click(within(body).getByRole('button', { name: 'Mở bài nộp' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Xem bài nộp');
  });

  it('bảng bước nằm trong vùng tabpanel được gán nhãn bởi thẻ cách giải đang chọn, và đổi theo khi chuyển thẻ', () => {
    renderDossier(QS_A);
    const sw = screen.getByRole('tab', { name: /Sliding Window/ });
    const bf = screen.getByRole('tab', { name: /Brute Force/ });
    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveAttribute('aria-labelledby', sw.id);
    expect(sw).toHaveAttribute('aria-controls', panel.id);
    expect(within(panel).getByRole('button', { name: /Khởi tạo biên cửa sổ/ })).toBeInTheDocument();

    fireEvent.click(bf);
    const panelAfter = screen.getByRole('tabpanel');
    expect(panelAfter).toHaveAttribute('aria-labelledby', bf.id);
    expect(within(panelAfter).getByRole('button', { name: /Vòng lặp lồng nhau/ })).toBeInTheDocument();
    expect(within(panelAfter).queryByRole('button', { name: /Khởi tạo biên cửa sổ/ })).toBeNull();
  });

  it('"Chấm thủ công…" ở khối quyết định gọi onOpenManualScore', () => {
    const onOpenManualScore = vi.fn();
    renderDossier(QS_A, 7, { onOpenManualScore });
    fireEvent.click(screen.getByRole('button', { name: /Chấm thủ công/ }));
    expect(onOpenManualScore).toHaveBeenCalledTimes(1);
  });

  it('bấm "Xem bằng chứng bước N" khi đang xem cách khác thì quay về cách được chấm và mở bước đó', () => {
    // QS_D chỉ kiểm một cách; thêm Brute Force đã kiểm để có thẻ thứ hai.
    const data = structuredClone(QS_D);
    data.qs.approaches.push({
      approachKey: 'brute_force',
      steps: [{ stepKey: 'bf_best', verdict: 'met', claimedVerdict: 'met', toolCallIds: ['tc-1'], evidenceKind: 'static', note: null }],
    });
    data.breakdown.candidates.push({ approachKey: 'brute_force', earnedHundredths: 100, approachMaxHundredths: 500 });
    renderDossier(data, 4);

    fireEvent.click(screen.getByRole('tab', { name: /Brute Force/ }));
    expect(screen.getByRole('tab', { name: /Brute Force/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('button', { name: /Logic cửa sổ kích thước k/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Xem bằng chứng bước 3' }));
    expect(screen.getByRole('tab', { name: /Sliding Window/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: /Logic cửa sổ kích thước k/ })).toHaveAttribute('aria-expanded', 'true');
  });
});
