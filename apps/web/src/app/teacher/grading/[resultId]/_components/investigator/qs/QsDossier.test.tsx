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

  it('không có khối lỗi, bảng lỗi hay liên kết sửa quy tắc', () => {
    renderDossier(QS_A);
    expect(screen.queryByText('Bảng lỗi')).toBeNull();
    expect(screen.queryByRole('link', { name: /Sửa quy tắc/ })).toBeNull();
  });
});
