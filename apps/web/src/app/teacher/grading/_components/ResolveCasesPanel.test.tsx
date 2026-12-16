import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { TestBundleCase } from '@/lib/api/test-bundle';
import { ResolveCasesPanel } from './ResolveCasesPanel';

const h = vi.hoisted(() => ({
  resolve: {
    mutate: vi.fn(),
    isPending: false,
    isSuccess: false,
    isError: false,
    error: null as Error | null,
    data: undefined as unknown,
  },
}));
vi.mock('@/hooks/useTestBundleDetail', () => ({ useResolveCases: () => h.resolve }));

const kase = (caseKey: string, over: Partial<TestBundleCase> = {}): TestBundleCase => ({
  caseKey,
  group: 'co_ban',
  input: `vào-${caseKey}`,
  expectedOutput: `chính-${caseKey}`,
  constraintQuote: null,
  autoDroppedReason: null,
  crossCheck: 'agreed',
  checkOutput: null,
  resolvedChoice: null,
  ...over,
});
const pending = (caseKey: string): TestBundleCase => kase(caseKey, { crossCheck: 'pending', checkOutput: `kiểm-${caseKey}` });
const CASES = [pending('pe1'), pending('pe2'), pending('pe3'), kase('ag1'), kase('nc1', { crossCheck: 'not_checked' })];

const group = (caseKey: string) => screen.getByRole('group', { name: new RegExp(`Ca ${caseKey}\\b`) });
const pick = (caseKey: string, label: string) => fireEvent.click(within(group(caseKey)).getByRole('radio', { name: label }));
const confirm = () => screen.getByRole('button', { name: /^Xác nhận/ });
const pickAll = () => ['pe1', 'pe2', 'pe3'].forEach((k) => pick(k, 'Giữ đáp án chính'));

beforeEach(() => {
  h.resolve = { mutate: vi.fn(), isPending: false, isSuccess: false, isError: false, error: null, data: undefined };
});

describe('ResolveCasesPanel (đợt 2)', () => {
  it('không vẽ gì khi gói không có ca chờ', () => {
    const { container } = render(<ResolveCasesPanel examSessionId="s1" bundleId="b1" cases={[kase('ag1'), kase('nc1', { crossCheck: 'not_checked' }), kase('rs1', { crossCheck: 'resolved' })]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('mỗi ca chờ hiện input và HAI output cạnh nhau (đáp án chính, đáp án kiểm); ca không chờ không có mặt', () => {
    render(<ResolveCasesPanel examSessionId="s1" bundleId="b1" cases={CASES} />);

    for (const key of ['pe1', 'pe2', 'pe3']) {
      const scope = within(group(key));
      expect(scope.getByText(`vào-${key}`)).toBeInTheDocument();
      expect(scope.getByText(`chính-${key}`)).toBeInTheDocument();
      expect(scope.getByText(`kiểm-${key}`)).toBeInTheDocument();
      expect(scope.getByText('Đáp án chính')).toBeInTheDocument();
      expect(scope.getByText('Đáp án kiểm')).toBeInTheDocument();
      expect(scope.getAllByRole('radio').map((r) => r.getAttribute('aria-label') ?? r.closest('label')?.textContent)).toEqual([
        'Giữ đáp án chính',
        'Giữ đáp án kiểm',
        'Tự nhập',
        'Bỏ ca',
      ]);
    }
    expect(screen.queryByRole('group', { name: /Ca ag1/ })).not.toBeInTheDocument();
    expect(screen.queryByText('chính-ag1')).not.toBeInTheDocument();
  });

  it('nói rõ hậu quả: chọn đáp án kiểm hay tự nhập khác đáp án chính đánh dấu đáp án mẫu là chưa kiểm chứng', () => {
    render(<ResolveCasesPanel examSessionId="s1" bundleId="b1" cases={CASES} />);
    expect(screen.getByText(/chưa kiểm chứng/)).toBeInTheDocument();
    expect(screen.getByText(/3 ca chờ xác nhận/)).toBeInTheDocument();
  });

  it('nút Xác nhận tắt cho tới khi MỌI ca đã chọn', () => {
    render(<ResolveCasesPanel examSessionId="s1" bundleId="b1" cases={CASES} />);
    expect(confirm()).toBeDisabled();
    pick('pe1', 'Giữ đáp án chính');
    pick('pe2', 'Giữ đáp án kiểm');
    expect(confirm()).toBeDisabled();
    pick('pe3', 'Bỏ ca');
    expect(confirm()).toBeEnabled();
  });

  it('chọn Tự nhập mà để trống (hay chỉ khoảng trắng) thì vẫn tắt; gõ chữ thì mở', () => {
    render(<ResolveCasesPanel examSessionId="s1" bundleId="b1" cases={CASES} />);
    pick('pe1', 'Giữ đáp án chính');
    pick('pe2', 'Giữ đáp án chính');
    pick('pe3', 'Tự nhập');
    expect(confirm()).toBeDisabled();

    const box = within(group('pe3')).getByRole('textbox');
    fireEvent.change(box, { target: { value: '   ' } });
    expect(confirm()).toBeDisabled();
    fireEvent.change(box, { target: { value: '42\n' } });
    expect(confirm()).toBeEnabled();
  });

  it('ô Tự nhập chỉ hiện ở ca đã chọn Tự nhập, và chặn độ dài ở đúng trần của máy chủ (65 535 ký tự)', () => {
    render(<ResolveCasesPanel examSessionId="s1" bundleId="b1" cases={CASES} />);
    expect(within(group('pe1')).queryByRole('textbox')).not.toBeInTheDocument();
    pick('pe1', 'Tự nhập');
    expect(within(group('pe1')).getByRole('textbox')).toHaveAttribute('maxlength', '65535');
    expect(within(group('pe2')).queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('bấm Xác nhận gọi hook với gói và ĐỦ lựa chọn của mọi ca chờ (typed kèm chữ, các lựa chọn khác không có output)', () => {
    render(<ResolveCasesPanel examSessionId="s1" bundleId="b1" cases={CASES} />);
    pick('pe1', 'Giữ đáp án chính');
    pick('pe2', 'Giữ đáp án kiểm');
    pick('pe3', 'Tự nhập');
    fireEvent.change(within(group('pe3')).getByRole('textbox'), { target: { value: 'do tôi gõ\n' } });

    fireEvent.click(confirm());

    expect(h.resolve.mutate).toHaveBeenCalledTimes(1);
    expect(h.resolve.mutate).toHaveBeenCalledWith({
      bundleId: 'b1',
      resolutions: [
        { caseKey: 'pe1', choice: 'main' },
        { caseKey: 'pe2', choice: 'check' },
        { caseKey: 'pe3', choice: 'typed', output: 'do tôi gõ\n' },
      ],
    });
  });

  it('đổi ý sang lựa chọn khác sau khi đã gõ chữ: lô gửi đi KHÔNG còn mang chữ cũ', () => {
    render(<ResolveCasesPanel examSessionId="s1" bundleId="b1" cases={CASES} />);
    pick('pe1', 'Tự nhập');
    fireEvent.change(within(group('pe1')).getByRole('textbox'), { target: { value: 'chữ bỏ đi' } });
    pick('pe1', 'Bỏ ca');
    pick('pe2', 'Giữ đáp án chính');
    pick('pe3', 'Giữ đáp án chính');

    fireEvent.click(confirm());

    const sent = h.resolve.mutate.mock.calls[0][0] as { resolutions: Array<{ caseKey: string; output?: string }> };
    expect(sent.resolutions[0]).toEqual({ caseKey: 'pe1', choice: 'drop' });
    expect(sent.resolutions.some((r) => 'output' in r)).toBe(false);
  });

  it('lỗi 409 hiện thông báo tiếng Việt của máy chủ và KHÔNG mất các lựa chọn đã chọn', () => {
    const { rerender } = render(<ResolveCasesPanel examSessionId="s1" bundleId="b1" cases={CASES} />);
    pickAll();
    pick('pe2', 'Giữ đáp án kiểm');

    h.resolve = { ...h.resolve, isError: true, error: new Error('Gói test b1 đã được duyệt — không xác nhận ca được nữa.') };
    rerender(<ResolveCasesPanel examSessionId="s1" bundleId="b1" cases={CASES} />);

    expect(screen.getByRole('alert')).toHaveTextContent('Gói test b1 đã được duyệt — không xác nhận ca được nữa.');
    expect(within(group('pe1')).getByRole('radio', { name: 'Giữ đáp án chính' })).toBeChecked();
    expect(within(group('pe2')).getByRole('radio', { name: 'Giữ đáp án kiểm' })).toBeChecked();
    expect(confirm()).toBeEnabled(); // sửa lựa chọn hay thử lại được
  });

  it('trong lúc yêu cầu đang chạy nút Xác nhận tắt: không gửi hai lần', () => {
    h.resolve = { ...h.resolve, isPending: true };
    render(<ResolveCasesPanel examSessionId="s1" bundleId="b1" cases={CASES} />);
    pickAll();

    expect(confirm()).toBeDisabled();
    fireEvent.click(confirm());
    expect(h.resolve.mutate).not.toHaveBeenCalled();
  });

  it('thành công: nói phiên bản mới, và khi đáp án mẫu bị hạ thì nói thẳng; biểu mẫu không còn để gửi lần hai', () => {
    h.resolve = { ...h.resolve, isSuccess: true, data: { id: 'b9', version: 4, refuted: true, trustChanged: true, note: null } };
    render(<ResolveCasesPanel examSessionId="s1" bundleId="b1" cases={CASES} />);

    expect(screen.getByRole('status')).toHaveTextContent('phiên bản 4');
    expect(screen.getByRole('status')).toHaveTextContent(/đáp án mẫu của hệ thống đã bị bác/i);
    expect(screen.queryByRole('button', { name: /^Xác nhận/ })).not.toBeInTheDocument();
  });

  it('thành công nhưng đáp án hiện hành không phải đáp án đã sinh gói: hiện nguyên `note` của máy chủ, không nói đáp án bị bác', () => {
    h.resolve = {
      ...h.resolve,
      isSuccess: true,
      data: { id: 'b9', version: 4, refuted: true, trustChanged: false, note: 'Đáp án mẫu hiện tại không phải đáp án đã sinh gói này nên độ tin cậy của nó không đổi.' },
    };
    render(<ResolveCasesPanel examSessionId="s1" bundleId="b1" cases={CASES} />);

    expect(screen.getByRole('status')).toHaveTextContent('không phải đáp án đã sinh gói này');
    expect(screen.getByRole('status')).not.toHaveTextContent(/đã bị bác/);
  });
});
