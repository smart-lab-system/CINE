import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { RulerOriginNote } from './RulerOriginNote';

const h = vi.hoisted(() => ({
  detail: { data: undefined as unknown },
  bundles: { data: undefined as unknown },
  readiness: { data: undefined as unknown },
  pinnedDetail: { data: undefined as unknown },
  pinnedArgs: [] as unknown[],
}));
vi.mock('@/hooks/useExamSession', () => ({ useExamSessionDetail: () => h.detail }));
vi.mock('@/hooks/useTestBundle', () => ({ useTestBundles: () => h.bundles }));
vi.mock('@/hooks/useGrading', () => ({ useGradingReadiness: () => h.readiness }));
vi.mock('@/hooks/useTestBundleDetail', () => ({
  useTestBundleDetail: (...args: unknown[]) => {
    h.pinnedArgs = args;
    return h.pinnedDetail;
  },
}));

const bundle = (over: Record<string, unknown> = {}) => ({
  id: 'b1', version: 1, approvedAt: '2026-09-29T01:05:00.000Z', origin: 'generated', caseCount: 3, ...over,
});

const readiness = (refuted: boolean) => ({ data: { sources: { modelAnswer: { refuted } } } });
const pinnedCase = (caseKey: string, over: Record<string, unknown> = {}) => ({
  caseKey, group: 'co_ban', input: '1', expectedOutput: '2', constraintQuote: null, autoDroppedReason: null,
  crossCheck: 'agreed', checkOutput: '2', resolvedChoice: null, ...over,
});

beforeEach(() => {
  h.detail = { data: { testBundleId: 'b1' } };
  h.bundles = { data: [bundle()] };
  h.readiness = readiness(false);
  h.pinnedDetail = { data: undefined };
  h.pinnedArgs = [];
});

describe('RulerOriginNote (UI spec T-UI-17)', () => {
  it('says the ruler was made by the system, and when the teacher approved it', () => {
    render(<RulerOriginNote sessionId="s1" />);
    expect(screen.getByText(
      `Thước do hệ thống sinh - bạn duyệt lúc ${new Date('2026-09-29T01:05:00.000Z').toLocaleString('vi-VN')}.`,
    )).toBeInTheDocument();
  });

  it('also covers a bundle built from the system model answer', () => {
    h.bundles = { data: [bundle({ origin: 'from_model_answer' })] };
    render(<RulerOriginNote sessionId="s1" />);
    expect(screen.getByText(/Thước do hệ thống sinh/)).toBeInTheDocument();
  });

  it('says nothing when the teacher wrote the bundle', () => {
    h.bundles = { data: [bundle({ origin: 'teacher' })] };
    const { container } = render(<RulerOriginNote sessionId="s1" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says nothing when there is no pinned bundle', () => {
    h.detail = { data: { testBundleId: null } };
    const { container } = render(<RulerOriginNote sessionId="s1" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says nothing while data is loading, and when the API gives no origin - never a guess', () => {
    h.detail = { data: undefined };
    expect(render(<RulerOriginNote sessionId="s1" />).container).toBeEmptyDOMElement();

    h.detail = { data: { testBundleId: 'b1' } };
    h.bundles = { data: [bundle({ origin: undefined })] };
    expect(render(<RulerOriginNote sessionId="s1" />).container).toBeEmptyDOMElement();
  });
});

describe('RulerOriginNote - đáp án mẫu đã bị bác (đợt 2)', () => {
  const REFUTED = /đáp án mẫu của hệ thống đã bị bác/i;

  it('đáp án mẫu bị bác mà phiên chưa có gói ghim: vẫn nói câu chung, và nói vì sao bài không tự quyết', () => {
    h.readiness = readiness(true);
    h.detail = { data: { testBundleId: null } };
    render(<RulerOriginNote sessionId="s1" />);
    const note = screen.getByText(REFUTED);
    expect(note.textContent).toMatch(/không tự (quyết|chốt)/);
    expect(note.textContent).toMatch(/giảng viên/);
    expect(screen.queryByText(/Ca đã bị bác/)).not.toBeInTheDocument();
  });

  it('không bị bác: không có câu nào về việc bị bác, và không tải thêm chi tiết gói ghim', () => {
    render(<RulerOriginNote sessionId="s1" />);
    expect(screen.queryByText(REFUTED)).not.toBeInTheDocument();
    expect(h.pinnedArgs).toEqual(['s1', null]);
  });

  it('đang tải readiness: chưa nói gì về việc bị bác - không đoán', () => {
    h.readiness = { data: undefined };
    h.detail = { data: { testBundleId: null } };
    expect(render(<RulerOriginNote sessionId="s1" />).container).toBeEmptyDOMElement();
  });

  it('bị bác và có gói ghim: tải chi tiết ĐÚNG gói ghim, liệt kê các ca giảng viên đã chọn khác đáp án chính (đáp án kiểm hay tự nhập)', () => {
    h.readiness = readiness(true);
    h.pinnedDetail = {
      data: {
        cases: [
          pinnedCase('ca1'),
          pinnedCase('ca2', { crossCheck: 'resolved', resolvedChoice: 'check' }),
          pinnedCase('ca3', { crossCheck: 'resolved', resolvedChoice: 'main' }),
          pinnedCase('ca5', { crossCheck: 'resolved', resolvedChoice: 'typed' }),
          pinnedCase('ca6', { crossCheck: 'resolved', resolvedChoice: 'dropped', autoDroppedReason: 'Giảng viên bỏ ca này khi xác nhận' }),
        ],
      },
    };
    render(<RulerOriginNote sessionId="s1" />);
    expect(h.pinnedArgs).toEqual(['s1', 'b1']);
    const list = screen.getByText(/Ca đã bị bác/);
    expect(list.textContent).toContain('ca2');
    expect(list.textContent).toContain('ca5');
    for (const key of ['ca1', 'ca3', 'ca6']) expect(list.textContent).not.toContain(key);
  });

  it('bị bác, gói ghim chưa có ca nào bị bác: chỉ câu chung, không đoán ca', () => {
    h.readiness = readiness(true);
    h.pinnedDetail = { data: { cases: [pinnedCase('ca1'), pinnedCase('ca3', { crossCheck: 'resolved', resolvedChoice: 'main' })] } };
    render(<RulerOriginNote sessionId="s1" />);
    expect(screen.getByText(REFUTED)).toBeInTheDocument();
    expect(screen.queryByText(/Ca đã bị bác/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Ca chưa đối chiếu/)).not.toBeInTheDocument();
  });

  it('mọi ca mà output chỉ do đáp án bị bác tính (chưa đối chiếu, bất kể nhóm) được ghi là không đáng tin; ca đã khớp hay đã xác nhận thì không', () => {
    h.readiness = readiness(true);
    h.pinnedDetail = {
      data: {
        cases: [
          pinnedCase('ca2', { crossCheck: 'resolved', resolvedChoice: 'check' }),
          pinnedCase('ca3', { crossCheck: 'resolved', resolvedChoice: 'main' }),
          pinnedCase('ca7', { group: 'lon', crossCheck: 'not_checked', checkOutput: null }),
          pinnedCase('ca8', { group: 'lon', crossCheck: 'agreed' }),
          // nhóm KHÔNG phải `lon`: đầu vào dài 5000 ký tự nên không đối chiếu được
          pinnedCase('ca9', { group: 'tran', input: 'x'.repeat(5000), crossCheck: 'not_checked', checkOutput: null }),
          // ca nhỏ mà đáp án kiểm hết giờ: cũng chỉ có đáp án chính làm chứng
          pinnedCase('ca10', { group: 'bien', crossCheck: 'not_checked', checkOutput: null }),
          // gói sinh trước đợt 2 / sinh từ đáp án: không qua đối chiếu (null)
          pinnedCase('ca11', { group: 'bien', crossCheck: null, checkOutput: null }),
        ],
      },
    };
    render(<RulerOriginNote sessionId="s1" />);
    const note = screen.getByText(/Ca chưa đối chiếu/);
    for (const key of ['ca7', 'ca9', 'ca10', 'ca11']) expect(note.textContent).toContain(key);
    for (const key of ['ca2', 'ca3', 'ca8']) expect(note.textContent).not.toContain(key);
    expect(note.textContent).toMatch(/không đáng tin/);
  });

  it('ca đã bị bỏ khỏi gói không nằm trong danh sách không đáng tin (nó không dùng để chấm)', () => {
    h.readiness = readiness(true);
    h.pinnedDetail = {
      data: {
        cases: [
          pinnedCase('ca7', { crossCheck: 'not_checked', checkOutput: null }),
          pinnedCase('ca12', { crossCheck: 'not_checked', checkOutput: null, autoDroppedReason: 'Chạy chậm, không ổn định' }),
        ],
      },
    };
    render(<RulerOriginNote sessionId="s1" />);
    const note = screen.getByText(/Ca chưa đối chiếu/);
    expect(note.textContent).toContain('ca7');
    expect(note.textContent).not.toContain('ca12');
  });

  it('danh sách dài được rút gọn: nêu 10 ca đầu và số ca còn lại', () => {
    h.readiness = readiness(true);
    h.pinnedDetail = {
      data: { cases: Array.from({ length: 13 }, (_, i) => pinnedCase(`c${i + 1}`, { crossCheck: 'not_checked', checkOutput: null })) },
    };
    render(<RulerOriginNote sessionId="s1" />);
    const note = screen.getByText(/Ca chưa đối chiếu/);
    expect(note.textContent).toContain('c10');
    expect(note.textContent).not.toContain('c11');
    expect(note.textContent).toContain('và 3 ca khác');
  });

  it('gói ghim do giảng viên tự viết: output của nó không đến từ đáp án bị bác, nên không gắn nhãn "không đáng tin" lên ca chưa đối chiếu', () => {
    h.readiness = readiness(true);
    h.bundles = { data: [bundle({ origin: 'teacher' })] };
    h.pinnedDetail = { data: { cases: [pinnedCase('ca7', { group: 'lon', crossCheck: 'not_checked', checkOutput: null })] } };
    render(<RulerOriginNote sessionId="s1" />);
    expect(screen.getByText(REFUTED)).toBeInTheDocument();
    expect(screen.queryByText(/Ca chưa đối chiếu/)).not.toBeInTheDocument();
  });

  it('bị bác và gói ghim do hệ thống sinh: câu nguồn gốc thước vẫn còn, cạnh câu bị bác', () => {
    h.readiness = readiness(true);
    render(<RulerOriginNote sessionId="s1" />);
    expect(screen.getByText(/Thước do hệ thống sinh - bạn duyệt lúc/)).toBeInTheDocument();
    expect(screen.getByText(REFUTED)).toBeInTheDocument();
  });
});
