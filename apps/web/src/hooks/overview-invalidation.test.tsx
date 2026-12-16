import { createElement, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { declareDeliverableLanguage } from '@/lib/api/exam-session';
import { pinTestBundle } from '@/lib/api/test-bundle';
import { useDeclareDeliverableLanguage } from './useExamSession';
import { usePinTestBundle } from './useTestBundle';

vi.mock('@/lib/api/test-bundle', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/test-bundle')>()),
  pinTestBundle: vi.fn(),
}));
vi.mock('@/lib/api/exam-session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/exam-session')>()),
  declareDeliverableLanguage: vi.fn(),
}));

/**
 * Danh sách phiên ở trang Chấm điểm đọc `testBundleMissingCount` từ overview, và màn chuẩn bị của phiên nằm CÙNG route
 * (`/teacher/grading?sessionId=…`), nên trang không bị gỡ ra khi giảng viên bấm "Chuẩn bị" rồi quay lại: không làm mới
 * overview thì hàng danh sách vẫn ghi "Thiếu gói test" sau khi gói đã ghim. Cùng cái bẫy `useSetSessionRubric` đã ghi chú.
 */
function setup() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const spy = vi.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  return { spy, wrapper };
}

const invalidatedKeys = (spy: ReturnType<typeof setup>['spy']) => spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);

describe('làm mới overview khi gói test hiệu lực của phiên đổi', () => {
  it('ghim gói làm mới overview (hàng "Thiếu gói test" phải về "Sẵn sàng chấm")', async () => {
    vi.mocked(pinTestBundle).mockResolvedValue(undefined);
    const { spy, wrapper } = setup();
    const { result } = renderHook(() => usePinTestBundle('s-1'), { wrapper });
    await act(async () => {
      result.current.mutate('b-1');
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(invalidatedKeys(spy)).toContainEqual(['submissions', 'overview']);
  });

  it('khai ngôn ngữ của một yêu cầu nộp làm mới overview (null → cpp đổi số đếm gói thiếu)', async () => {
    vi.mocked(declareDeliverableLanguage).mockResolvedValue(undefined as never);
    const { spy, wrapper } = setup();
    const { result } = renderHook(() => useDeclareDeliverableLanguage('s-1'), { wrapper });
    await act(async () => {
      result.current.mutate({ deliverableId: 'd-1', language: 'cpp' });
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(invalidatedKeys(spy)).toContainEqual(['submissions', 'overview']);
  });
});
