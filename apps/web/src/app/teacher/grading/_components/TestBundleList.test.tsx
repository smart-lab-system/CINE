import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { RunsState } from '@/lib/bundle-runs';
import { TestBundleList } from './TestBundleList';

const h = vi.hoisted(() => ({
  bundles: { data: [] as unknown[], isLoading: false },
  detail: { data: undefined as unknown, isLoading: false, isError: false, error: null as Error | null },
  drop: { mutate: vi.fn(), isPending: false, isError: false, error: null as Error | null },
  approve: { mutate: vi.fn(), isPending: false, isError: false, error: null as Error | null },
  pin: { mutate: vi.fn(), isPending: false, isError: false, error: null as Error | null },
}));

vi.mock('@/hooks/useTestBundle', () => ({
  useTestBundles: () => h.bundles,
  useApproveTestBundle: () => h.approve,
  usePinTestBundle: () => h.pin,
}));
vi.mock('@/hooks/useTestBundleDetail', () => ({
  useTestBundleDetail: () => h.detail,
  useDropTestBundleCase: () => h.drop,
}));
// Hộp thoại có test riêng; ở đây chỉ cần biết danh sách mở nó và nhận `onConfirm`.
vi.mock('./ApproveBundleDialog', () => ({
  ApproveBundleDialog: ({ open, bundle, onConfirm }: { open: boolean; bundle: { version: number }; onConfirm: () => void }) =>
    open ? (
      <div role="dialog">
        hộp duyệt phiên bản {bundle.version}
        <button type="button" onClick={onConfirm}>
          xác nhận trong hộp
        </button>
      </div>
    ) : null,
}));

// Bảng xác nhận ca chờ có test riêng; ở đây chỉ cần biết danh sách có đặt nó đúng chỗ, với đúng các ca.
vi.mock('./ResolveCasesPanel', () => ({
  ResolveCasesPanel: ({ bundleId, cases }: { bundleId: string; cases: { caseKey: string }[] }) => (
    <div data-testid="resolve-panel">
      bảng xác nhận {bundleId}: {cases.map((c) => c.caseKey).join(',')}
    </div>
  ),
}));

const summary = (over: Record<string, unknown> = {}) => ({
  id: 'b1', version: 2, approvedAt: null as string | null, origin: 'teacher', caseCount: 2, ...over,
});
const detail = (approvedAt: string | null = null) => ({
  data: {
    id: 'b1', version: 2, approvedAt,
    cases: [
      { caseKey: 'ca1', group: 'co_ban', input: '1 2 3', expectedOutput: '6', constraintQuote: 'Cho 1 ≤ n ≤ 100', autoDroppedReason: null },
      { caseKey: 'ca2', group: 'bien', input: '4 5', expectedOutput: '9', constraintQuote: null, autoDroppedReason: 'đề không ràng buộc số phần tử' },
      { caseKey: 'ca3', group: 'bien', input: '7', expectedOutput: '49', constraintQuote: null, autoDroppedReason: null },
    ],
  },
  isLoading: false, isError: false, error: null,
});

const runs = (over: { state?: RunsState; pendingKey?: string | null } = {}) => ({
  runs: over.state ?? {},
  run: vi.fn(),
  pendingKey: over.pendingKey ?? null,
});

beforeEach(() => {
  h.bundles = { data: [summary()], isLoading: false };
  h.detail = detail();
  h.drop = { mutate: vi.fn(), isPending: false, isError: false, error: null };
  h.approve = { mutate: vi.fn(), isPending: false, isError: false, error: null };
  h.pin = { mutate: vi.fn(), isPending: false, isError: false, error: null };
});

function renderList(over: { pinnedBundleId?: string | null; runs?: ReturnType<typeof runs>; onNewVersion?: (id: string) => void; generating?: boolean } = {}) {
  const r = over.runs ?? runs();
  const onNewVersion = over.onNewVersion ?? vi.fn();
  render(
    <TestBundleList sessionId="s1" pinnedBundleId={over.pinnedBundleId ?? null} runs={r} onNewVersion={onNewVersion} generating={over.generating ?? false} />,
  );
  return { runs: r, onNewVersion };
}
const open = () => fireEvent.click(screen.getByRole('button', { name: 'Xem bộ ca' }));

describe('TestBundleList - chưa có gói test', () => {
  it('nói rõ bài code chưa chấm được, không mang mã mục spec', () => {
    h.bundles = { data: [], isLoading: false };
    render(<TestBundleList sessionId="s1" pinnedBundleId={null} runs={runs()} onNewVersion={vi.fn()} />);
    const note = screen.getByText(/Chưa có gói test nào/);
    expect(note.textContent).toMatch(/bài code không chấm được/);
    expect(note.textContent).not.toMatch(/§/);
  });
});

describe('TestBundleList (UI spec §3.7, T-UI-18)', () => {
  it('expanding a bundle shows the six columns, including the run result', () => {
    renderList();
    open();
    for (const name of ['Nhóm', 'Input', 'Output mong đợi', 'Câu trong đề mà ca này kiểm', 'Chạy thử', 'Thao tác']) {
      expect(screen.getByRole('columnheader', { name })).toBeInTheDocument();
    }
  });

  it('shows the quoted constraint when there is one and "-" when there is not', () => {
    renderList();
    open();
    expect(screen.getByText('“Cho 1 ≤ n ≤ 100”')).toBeInTheDocument();
    const ca3 = screen.getByText('7', { selector: 'td.font-mono' }).closest('tr')!;
    expect(within(ca3).getByText('-')).toBeInTheDocument();
  });

  it('a case the system dropped is struck through with its reason, and has no drop or run button', () => {
    renderList();
    open();
    const row = screen.getByText(/Hệ thống đã bỏ ca này/).closest('tr')!;
    expect(row.className).toContain('line-through');
    expect(within(row).getByText(/đề không ràng buộc số phần tử/)).toBeInTheDocument();
    expect(within(row).queryByRole('button')).not.toBeInTheDocument();
  });

  it('an APPROVED bundle offers no "Bỏ ca này" anywhere - the server would answer 409', () => {
    h.bundles = { data: [summary({ approvedAt: '2026-09-29T08:00:00.000Z' })], isLoading: false };
    h.detail = detail('2026-09-29T08:00:00.000Z');
    renderList();
    open();
    expect(screen.queryAllByRole('button', { name: 'Bỏ ca này' })).toHaveLength(0);
  });

  it('clicking "Bỏ ca này" sends the bundle id and the case key - one request', () => {
    renderList();
    open();
    const buttons = screen.getAllByRole('button', { name: 'Bỏ ca này' });
    expect(buttons).toHaveLength(2); // ca1 and ca3; ca2 was dropped by the system
    fireEvent.click(buttons[0]);
    expect(h.drop.mutate).toHaveBeenCalledTimes(1);
    expect(h.drop.mutate).toHaveBeenCalledWith({ bundleId: 'b1', caseKey: 'ca1' });
  });

  it('shows the server refusal verbatim', () => {
    h.drop = {
      mutate: vi.fn(), isPending: false, isError: true,
      error: new Error('Gói test b1 đã được duyệt lúc 2026-09-29 - không bỏ ca được nữa.'),
    };
    renderList();
    expect(screen.getByRole('alert')).toHaveTextContent('Gói test b1 đã được duyệt lúc 2026-09-29 - không bỏ ca được nữa.');
  });

  it('always states the limit: matching each other is not the same as being right', () => {
    renderList();
    expect(screen.getByText(/khớp nhau chưa chắc là đúng/)).toBeInTheDocument();
  });

  it('labels a system-made bundle, and only that - not a teacher bundle, not one with no origin', () => {
    h.bundles = {
      data: [
        summary({ id: 'b1', origin: 'generated' }),
        summary({ id: 'b2', origin: 'teacher' }),
        summary({ id: 'b3', origin: undefined }),
      ],
      isLoading: false,
    };
    renderList();
    expect(screen.getAllByText('Thước do hệ thống sinh')).toHaveLength(1);
  });
});

describe('TestBundleList - duyệt và ghim gộp', () => {
  it('a bundle that is not approved offers ONE "Duyệt và ghim" button that opens the review dialog, no bare "Duyệt"', () => {
    renderList();
    expect(screen.queryByRole('button', { name: 'Duyệt' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Duyệt và ghim' }));

    expect(screen.getByRole('dialog')).toHaveTextContent('phiên bản 2');
    expect(h.approve.mutate).not.toHaveBeenCalled();
  });

  it('confirming in the dialog approves, and only after that succeeds pins the same bundle', () => {
    renderList();
    fireEvent.click(screen.getByRole('button', { name: 'Duyệt và ghim' }));
    fireEvent.click(screen.getByRole('button', { name: 'xác nhận trong hộp' }));

    expect(h.approve.mutate).toHaveBeenCalledTimes(1);
    expect(h.approve.mutate.mock.calls[0][0]).toBe('b1');
    expect(h.pin.mutate).not.toHaveBeenCalled();

    h.approve.mutate.mock.calls[0][1].onSuccess();
    expect(h.pin.mutate).toHaveBeenCalledWith('b1');
  });

  it('an approved bundle that is not pinned keeps a plain "Ghim"; a pinned one shows "Đang dùng"', () => {
    h.bundles = { data: [summary({ approvedAt: '2026-09-27T00:00:00.000Z' })], isLoading: false };
    const { unmount } = render(<TestBundleList sessionId="s1" pinnedBundleId={null} runs={runs()} onNewVersion={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ghim' }));
    expect(h.pin.mutate).toHaveBeenCalledWith('b1');
    expect(screen.queryByRole('button', { name: 'Duyệt và ghim' })).not.toBeInTheDocument();
    unmount();

    render(<TestBundleList sessionId="s1" pinnedBundleId="b1" runs={runs()} onNewVersion={vi.fn()} />);
    expect(screen.getByText('Đang dùng')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ghim' })).not.toBeInTheDocument();
  });

  it('shows the server refusal of approve or pin verbatim', () => {
    h.approve = { ...h.approve, isError: true, error: new Error('Gói test b1 đã được duyệt.') };
    renderList();
    expect(screen.getByRole('alert')).toHaveTextContent('Gói test b1 đã được duyệt.');
  });
});

describe('TestBundleList - chạy thử (G2b-R)', () => {
  it('"Chạy thử tất cả" chạy cả gói đúng một lần, không cần mở bảng ca', () => {
    const { runs: r } = renderList();
    fireEvent.click(screen.getByRole('button', { name: 'Chạy thử tất cả' }));
    expect(r.run).toHaveBeenCalledTimes(1);
    expect(r.run).toHaveBeenCalledWith('b1');
  });

  it('"Chạy" ở một dòng chạy đúng ca đó; ca hệ thống đã bỏ không có nút', () => {
    const { runs: r } = renderList();
    open();
    expect(screen.queryByRole('button', { name: 'Chạy thử ca ca2' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Chạy thử ca ca3' }));
    expect(r.run).toHaveBeenCalledWith('b1', 'ca3');
  });

  it('chưa chạy thì cột "Chạy thử" ghi "Chưa chạy"', () => {
    renderList();
    open();
    const ca1 = screen.getByText('1 2 3', { selector: 'td.font-mono' }).closest('tr')!;
    expect(within(ca1).getByText('Chưa chạy')).toBeInTheDocument();
  });

  it('sau khi chạy: ca khớp ghi "Khớp", ca lệch ghi "Lệch" kèm chỗ lệch, và tóm tắt đếm đúng', () => {
    const state: RunsState = {
      b1: {
        status: 'fail',
        compileLog: null,
        cases: {
          ca1: { name: 'ca1', status: 'pass', ms: 3, diff: null },
          ca3: { name: 'ca3', status: 'fail', ms: 4, diff: 'dòng 1: mong đợi 49, nhận 7' },
        },
      },
    };
    renderList({ runs: runs({ state }) });
    expect(screen.getByText('1 khớp, 1 lệch')).toBeInTheDocument();
    open();
    const ca1 = screen.getByText('1 2 3', { selector: 'td.font-mono' }).closest('tr')!;
    const ca3 = screen.getByText('7', { selector: 'td.font-mono' }).closest('tr')!;
    expect(within(ca1).getByText('Khớp')).toBeInTheDocument();
    expect(within(ca3).getByText('Lệch')).toBeInTheDocument();
    expect(within(ca3).getByText('dòng 1: mong đợi 49, nhận 7')).toBeInTheDocument();
  });

  it('biên dịch hỏng: nói thẳng và hiện log, không có đếm khớp/lệch', () => {
    const state: RunsState = { b1: { status: 'compile_error', cases: {}, compileLog: 'main.cpp:1: error: x' } };
    renderList({ runs: runs({ state }) });
    expect(screen.getByText(/không biên dịch được/i)).toBeInTheDocument();
    expect(screen.getByText('main.cpp:1: error: x')).toBeInTheDocument();
    expect(screen.queryByText(/khớp,/)).not.toBeInTheDocument();
  });

  it('đang chạy: mọi nút chạy khoá (một lượt tại một thời điểm); đúng nút đang chạy đổi chữ', () => {
    renderList({ runs: runs({ pendingKey: 'b1:ca3' }) });
    open();
    expect(screen.getByRole('button', { name: 'Chạy thử tất cả' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Chạy thử ca ca1' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Chạy thử ca ca3' })).toHaveTextContent('Đang chạy…');
    expect(screen.getByRole('button', { name: 'Chạy thử ca ca1' })).toHaveTextContent('Chạy');
  });

  // Đang SINH (không phải chạy thử): các nút chạy cũng phải khoá từ đầu, không chờ máy chủ trả 409.
  it('đang sinh gói: mọi nút chạy thử (cả gói lẫn từng ca) khoá', () => {
    renderList({ generating: true });
    open();
    expect(screen.getByRole('button', { name: 'Chạy thử tất cả' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Chạy thử ca ca1' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Chạy thử ca ca3' })).toBeDisabled();
  });

  // Lượt bị cắt vì hết ngân sách trả HTTP 200 với status aborted và chỉ những ca đã kịp chạy. Không được báo như một lượt đầy đủ.
  it('lượt bị cắt (aborted) không báo "khớp, 0 lệch" như cả gói; nói rõ bao nhiêu ca đã chạy trên tổng', () => {
    const state = {
      b1: {
        status: 'aborted' as const,
        compileLog: null,
        cases: { ca1: { name: 'ca1', status: 'pass', ms: 3, diff: null } },
      },
    };
    renderList({ runs: runs({ state }) });
    expect(screen.getByText(/Chạy chưa hết/)).toHaveTextContent('1 trên 2 ca đã chạy');
    expect(screen.queryByText(/khớp, 0 lệch/)).not.toBeInTheDocument();
  });

  // Lượt bị cắt nhưng sau đó mọi ca đã được chạy lẻ đủ: không còn gì "chưa kết luận", nên không được giữ nhãn "chưa hết".
  it('lượt aborted nhưng mọi ca đã có kết quả (đủ N/N) → không còn nhãn "Chạy chưa hết"', () => {
    const state = {
      b1: {
        status: 'aborted' as const,
        compileLog: null,
        cases: {
          ca1: { name: 'ca1', status: 'pass', ms: 3, diff: null },
          ca2: { name: 'ca2', status: 'pass', ms: 3, diff: null },
        },
      },
    };
    renderList({ runs: runs({ state }) });
    expect(screen.queryByText(/Chạy chưa hết/)).not.toBeInTheDocument();
    expect(screen.getByText('2 khớp, 0 lệch')).toBeInTheDocument();
  });

  // Chạy MỘT ca lẻ: kết quả chỉ nói về ca đó. Dòng đếm phải nói rõ đã chạy bao nhiêu trên tổng, không để một con số trần.
  it('chạy lẻ một ca → dòng đếm nói rõ "trên N ca", không phải con số trần như cả gói', () => {
    const state = {
      b1: {
        status: null,
        compileLog: null,
        cases: { ca1: { name: 'ca1', status: 'pass', ms: 3, diff: null } },
      },
    };
    renderList({ runs: runs({ state }) });
    expect(screen.getByText('1 khớp, 0 lệch - 1 trên 2 ca đã chạy')).toBeInTheDocument();
  });

  it('kết quả của phiên bản này không hiện ở phiên bản khác', () => {
    h.bundles = { data: [summary({ id: 'b1', version: 1 }), summary({ id: 'b2', version: 2 })], isLoading: false };
    const state: RunsState = { b2: { status: 'pass', cases: { ca1: { name: 'ca1', status: 'pass', ms: 1, diff: null } }, compileLog: null } };
    renderList({ runs: runs({ state }) });
    expect(screen.getAllByText(/khớp,/)).toHaveLength(1);
  });
});

describe('TestBundleList - tạo phiên bản mới từ gói này', () => {
  it('mỗi phiên bản có nút "Tạo phiên bản mới từ gói này" gọi onNewVersion với đúng gói', () => {
    const { onNewVersion } = renderList();
    fireEvent.click(screen.getByRole('button', { name: 'Tạo phiên bản mới từ gói này' }));
    expect(onNewVersion).toHaveBeenCalledWith('b1');
  });
});

describe('TestBundleList - độ phủ rubric', () => {
  const coverage = [
    { group: 'bien_am', ruleKeys: ['sai_bien_am'], caseCount: 2, agreedCount: 0, pendingCount: 0, notCheckedCount: 0 },
    { group: 'tran', ruleKeys: ['sai_tran'], caseCount: 0, agreedCount: 0, pendingCount: 0, notCheckedCount: 0 },
  ];

  it('hiện bảng độ phủ khi chi tiết gói mang rubricCoverage', () => {
    h.detail = { ...detail(), data: { ...detail().data, rubricCoverage: coverage } };
    renderList();
    open();
    const region = screen.getByRole('region', { name: 'Độ phủ rubric' });
    expect(within(region).getByText('bien_am')).toBeInTheDocument();
    expect(within(region).getByText('tran')).toBeInTheDocument();
    expect(region.textContent).toMatch(/chưa có ca nào/i);
  });

  it('không hiện gì khi chi tiết gói không mang rubricCoverage (máy chủ cũ)', () => {
    renderList();
    open();
    expect(screen.queryByRole('region', { name: 'Độ phủ rubric' })).not.toBeInTheDocument();
  });
});

describe('TestBundleList - đối chiếu hai đáp án (đợt 2)', () => {
  const crossDetail = () => ({
    data: {
      id: 'b1', version: 2, approvedAt: null, pendingCount: 1,
      cases: [
        { caseKey: 'ca1', group: 'co_ban', input: 'in-agreed', expectedOutput: '6', constraintQuote: null, autoDroppedReason: null, crossCheck: 'agreed', checkOutput: '6', resolvedChoice: null },
        { caseKey: 'ca2', group: 'co_ban', input: 'in-pending', expectedOutput: '7', constraintQuote: null, autoDroppedReason: null, crossCheck: 'pending', checkOutput: '8', resolvedChoice: null },
        { caseKey: 'ca3', group: 'bien', input: 'in-resolved', expectedOutput: '9', constraintQuote: null, autoDroppedReason: null, crossCheck: 'resolved', checkOutput: '10', resolvedChoice: 'check' },
        { caseKey: 'ca4', group: 'lon', input: 'in-notchecked', expectedOutput: '11', constraintQuote: null, autoDroppedReason: null, crossCheck: 'not_checked', checkOutput: null, resolvedChoice: null },
        { caseKey: 'ca5', group: 'bien', input: 'in-teacher', expectedOutput: '12', constraintQuote: null, autoDroppedReason: null, crossCheck: null, checkOutput: null, resolvedChoice: null },
      ],
    },
    isLoading: false, isError: false, error: null,
  });
  const rowOf = (input: string) => screen.getByText(input, { selector: 'td.font-mono' }).closest('tr')!;

  it('cột "Đối chiếu hai đáp án" nói trạng thái từng ca BẰNG CHỮ; ca không qua đối chiếu không hiện gì', () => {
    h.detail = crossDetail();
    renderList();
    open();
    expect(screen.getByRole('columnheader', { name: 'Đối chiếu hai đáp án' })).toBeInTheDocument();
    expect(within(rowOf('in-agreed')).getByText('Khớp')).toBeInTheDocument();
    expect(within(rowOf('in-pending')).getByText('Chờ xác nhận')).toBeInTheDocument();
    expect(within(rowOf('in-resolved')).getByText('Đã xác nhận')).toBeInTheDocument();
    expect(within(rowOf('in-notchecked')).getByText('Chưa đối chiếu')).toBeInTheDocument();
    for (const label of ['Khớp', 'Chờ xác nhận', 'Đã xác nhận', 'Chưa đối chiếu']) {
      expect(within(rowOf('in-teacher')).queryByText(label)).not.toBeInTheDocument();
    }
  });

  it('ca đã xác nhận nói giảng viên đã chọn gì', () => {
    h.detail = crossDetail();
    renderList();
    open();
    expect(within(rowOf('in-resolved')).getByText(/chọn đáp án kiểm/)).toBeInTheDocument();
  });

  it('bảng xác nhận ca chờ hiện trong bảng ca của gói CHƯA duyệt, với đúng các ca chờ', () => {
    h.bundles = { data: [summary({ pendingCount: 1 })], isLoading: false };
    h.detail = crossDetail();
    renderList();
    expect(screen.queryByTestId('resolve-panel')).not.toBeInTheDocument();
    open();
    expect(screen.getByTestId('resolve-panel')).toHaveTextContent('bảng xác nhận b1: ca1,ca2,ca3,ca4,ca5');
  });

  it('gói đã duyệt không vẽ bảng xác nhận (không còn ca chờ để xác nhận)', () => {
    h.bundles = { data: [summary({ approvedAt: '2026-09-29T08:00:00.000Z' })], isLoading: false };
    h.detail = { ...crossDetail(), data: { ...crossDetail().data, approvedAt: '2026-09-29T08:00:00.000Z' } };
    renderList();
    open();
    expect(screen.queryByTestId('resolve-panel')).not.toBeInTheDocument();
  });

  it('gói còn ca chờ: "Duyệt và ghim" tắt VÀ có lý do bằng chữ ngay trên màn hình', () => {
    h.bundles = { data: [summary({ pendingCount: 3 })], isLoading: false };
    renderList();
    const approve = screen.getByRole('button', { name: 'Duyệt và ghim' });
    expect(approve).toBeDisabled();
    const reason = screen.getByText(/Còn 3 ca chờ xác nhận/);
    expect(reason).toBeVisible();
    expect(approve.getAttribute('aria-describedby')).toBe(reason.id);
    fireEvent.click(approve);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('gói còn ca chờ: "Tạo phiên bản mới từ gói này" tắt, cùng lý do', () => {
    h.bundles = { data: [summary({ pendingCount: 3 })], isLoading: false };
    const { onNewVersion } = renderList();
    const button = screen.getByRole('button', { name: 'Tạo phiên bản mới từ gói này' });
    expect(button).toBeDisabled();
    expect(button.getAttribute('aria-describedby')).toBe(screen.getByText(/Còn 3 ca chờ xác nhận/).id);
    fireEvent.click(button);
    expect(onNewVersion).not.toHaveBeenCalled();
  });

  it('gói hết ca chờ (hay máy chủ cũ không báo pendingCount): hai nút như cũ, không có dòng lý do', () => {
    h.bundles = { data: [summary({ pendingCount: 0 }), summary({ id: 'b2', version: 3, pendingCount: undefined })], isLoading: false };
    renderList();
    expect(screen.getAllByRole('button', { name: 'Duyệt và ghim' }).every((b) => !(b as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.getAllByRole('button', { name: 'Tạo phiên bản mới từ gói này' }).every((b) => !(b as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.queryByText(/ca chờ xác nhận/)).not.toBeInTheDocument();
  });

  it('chỉ gói còn ca chờ bị chặn, gói khác của cùng phiên không', () => {
    h.bundles = { data: [summary({ id: 'b1', version: 1, pendingCount: 2 }), summary({ id: 'b2', version: 2, pendingCount: 0 })], isLoading: false };
    renderList();
    const approves = screen.getAllByRole('button', { name: 'Duyệt và ghim' });
    expect(approves[0]).toBeDisabled();
    expect(approves[1]).toBeEnabled();
  });

  it('ca đang chờ xác nhận hiện "Chưa xác nhận" ở cột chạy thử, không Khớp, không Lệch, và lượt chạy không đếm nó là khớp', () => {
    h.detail = crossDetail();
    h.bundles = { data: [summary({ caseCount: 5, pendingCount: 1 })], isLoading: false };
    const state: RunsState = {
      b1: {
        status: 'pass',
        compileLog: null,
        cases: {
          ca1: { name: 'ca1', status: 'pass', ms: 1, diff: null, crossCheck: 'agreed' },
          ca2: { name: 'ca2', status: 'pass', ms: 1, diff: null, crossCheck: 'pending' },
          ca3: { name: 'ca3', status: 'pass', ms: 1, diff: null, crossCheck: 'resolved' },
          ca4: { name: 'ca4', status: 'pass', ms: 1, diff: null, crossCheck: 'not_checked' },
          ca5: { name: 'ca5', status: 'pass', ms: 1, diff: null, crossCheck: null },
        },
      },
    };
    renderList({ runs: runs({ state }) });
    expect(screen.getByText('4 khớp, 0 lệch, 1 chưa xác nhận')).toBeInTheDocument();
    open();
    const pending = rowOf('in-pending');
    expect(within(pending).getByText('Chưa xác nhận')).toBeInTheDocument();
    expect(within(pending).queryByText('Khớp')).not.toBeInTheDocument();
    expect(within(pending).queryByText('Lệch')).not.toBeInTheDocument();
  });

  it('ca chờ chưa chạy cũng ghi "Chưa xác nhận", không phải "Chưa chạy"', () => {
    h.detail = crossDetail();
    renderList();
    open();
    expect(within(rowOf('in-pending')).getByText('Chưa xác nhận')).toBeInTheDocument();
    expect(within(rowOf('in-pending')).queryByText('Chưa chạy')).not.toBeInTheDocument();
  });
});

describe('TestBundleList - nhãn lý do bỏ ca nói đúng AI bỏ', () => {
  const droppedDetail = () => ({
    data: {
      id: 'b1', version: 2, approvedAt: null,
      cases: [
        { caseKey: 'ca1', group: 'bien', input: 'in-system', expectedOutput: '1', constraintQuote: null, autoDroppedReason: 'đề không ràng buộc số phần tử', resolvedChoice: null, crossCheck: null, checkOutput: null },
        { caseKey: 'ca2', group: 'bien', input: 'in-teacher', expectedOutput: '2', constraintQuote: null, autoDroppedReason: 'Giảng viên bỏ ca này khi xác nhận', resolvedChoice: 'dropped', crossCheck: 'resolved', checkOutput: '3' },
      ],
    },
    isLoading: false, isError: false, error: null,
  });

  it('ca hệ thống tự bỏ giữ chữ "Hệ thống đã bỏ ca này: …"', () => {
    h.detail = droppedDetail();
    renderList();
    open();
    expect(screen.getByText('Hệ thống đã bỏ ca này: đề không ràng buộc số phần tử')).toBeInTheDocument();
  });

  it('ca giảng viên bỏ khi xác nhận hiện đúng lý do, KHÔNG mang chữ "Hệ thống đã bỏ"', () => {
    h.detail = droppedDetail();
    renderList();
    open();
    const row = screen.getByText('in-teacher', { selector: 'td.font-mono' }).closest('tr')!;
    expect(within(row).getByText('Giảng viên bỏ ca này khi xác nhận')).toBeInTheDocument();
    expect(row.textContent).not.toMatch(/Hệ thống đã bỏ/);
  });
});
