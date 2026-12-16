import { createElement, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '@/lib/api/test-bundle';
import { useResolveCases } from './useTestBundleDetail';

vi.mock('@/lib/api/test-bundle', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api/test-bundle')>();
  return { ...actual, resolveCases: vi.fn(), getTestBundle: vi.fn() };
});

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  return { wrapper, invalidate };
}

const RESOLUTIONS = [{ caseKey: 'ca1', choice: 'check' as const }];

beforeEach(() => vi.clearAllMocks());

describe('hooks/useTestBundleDetail - useResolveCases (đợt 2)', () => {
  it('gọi resolveCases đúng (phiên, gói, lựa chọn) và trả kết quả của server', async () => {
    const result = { id: 'b9', version: 3, refuted: true, trustChanged: true, note: null };
    vi.mocked(api.resolveCases).mockResolvedValue(result);
    const { wrapper } = setup();
    const { result: hook } = renderHook(() => useResolveCases('s1'), { wrapper });

    await act(async () => {
      hook.current.mutate({ bundleId: 'b1', resolutions: RESOLUTIONS });
    });
    await waitFor(() => expect(hook.current.isSuccess).toBe(true));

    expect(api.resolveCases).toHaveBeenCalledWith('s1', 'b1', RESOLUTIONS);
    expect(hook.current.data).toEqual(result);
  });

  it('thành công làm mới cả họ gói test (danh sách + chi tiết) lẫn độ sẵn sàng chấm, vì độ tin cậy đáp án mẫu có thể đổi', async () => {
    vi.mocked(api.resolveCases).mockResolvedValue({ id: 'b9', version: 3, refuted: true, trustChanged: true, note: null });
    const { wrapper, invalidate } = setup();
    const { result: hook } = renderHook(() => useResolveCases('s1'), { wrapper });

    await act(async () => {
      hook.current.mutate({ bundleId: 'b1', resolutions: RESOLUTIONS });
    });
    await waitFor(() => expect(hook.current.isSuccess).toBe(true));

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['exam-sessions', 's1', 'test-bundles'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['exam-sessions', 's1', 'grading-readiness'] });
  });

  it('thất bại thì KHÔNG làm mới gì và giữ lỗi để giao diện hiện', async () => {
    vi.mocked(api.resolveCases).mockRejectedValue(new Error('Gói test b1 không còn ca chờ xác nhận.'));
    const { wrapper, invalidate } = setup();
    const { result: hook } = renderHook(() => useResolveCases('s1'), { wrapper });

    await act(async () => {
      hook.current.mutate({ bundleId: 'b1', resolutions: RESOLUTIONS });
    });
    await waitFor(() => expect(hook.current.isError).toBe(true));

    expect(hook.current.error?.message).toBe('Gói test b1 không còn ca chờ xác nhận.');
    expect(invalidate).not.toHaveBeenCalled();
  });
});
