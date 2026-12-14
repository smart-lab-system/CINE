import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AdminAiOverviewResponse,
  AiSpendAuditPage,
  LlmModelTier,
} from '@/lib/api/admin-ai-agents';
import AdminAiAgentsPage from './page';

const mockOverview = vi.fn();
const mockModels = vi.fn();
const mockAuditSpend = vi.fn();
const mockUpdateAgentMutate = vi.fn();
const mockUpdateBudgetMutate = vi.fn();

vi.mock('@/hooks/useAdminAiAgents', () => ({
  useAdminAiOverview: (...args: unknown[]) => mockOverview(...args),
  useAdminAiModels: () => mockModels(),
  useAdminAiAuditSpend: (...args: unknown[]) => mockAuditSpend(...args),
  useUpdateAdminAiAgent: () => ({
    mutate: mockUpdateAgentMutate,
    isPending: false,
    isError: false,
    error: null,
  }),
  useUpdateAdminAiBudget: () => ({
    mutate: mockUpdateBudgetMutate,
    isPending: false,
    isError: false,
    error: null,
  }),
}));

const SAMPLE_MODELS: LlmModelTier[] = [
  {
    tier: 'Tier 1',
    model: 'claude-sonnet-4-6',
    provider: 'Anthropic',
    inPerMTok: 3.0,
    outPerMTok: 15.0,
  },
  {
    tier: 'Tier 2',
    model: 'gpt-4.1-mini',
    provider: 'OpenAI',
    inPerMTok: 0.4,
    outPerMTok: 1.6,
  },
  {
    tier: 'Tier 3',
    model: 'qwen3-coder-32b',
    provider: 'Local',
    inPerMTok: null,
    outPerMTok: null,
  },
];

const SAMPLE_OVERVIEW: AdminAiOverviewResponse = {
  summary: {
    totalSpendUsd: 84.5,
    periodCapUsd: 250,
    totalRuns: 500,
    totalInputTokens: 12_000_000,
    totalOutputTokens: 2_500_000,
    avgCostPerRunUsd: 0.169,
    alertCount: 1,
    cappedCount: 0,
    unpricedCount: 1,
  },
  budget: {
    monthlyCapUsd: 250,
    warnPct: 80,
    autoPause: true,
    investigationBudget: {
      maxTokens: 150_000,
      maxToolCalls: 25,
      maxRounds: 12,
      maxWallMs: 300_000,
    },
  },
  agents: [
    {
      id: 'investigator',
      name: 'Investigator Agent',
      role: 'Điều tra mã nguồn',
      pipeline: 'investigator',
      enabled: true,
      primaryModel: 'qwen3-coder-32b',
      fallbackModel: 'qwen3-coder-32b',
      runs: 500,
      spendUsd: 84.5,
      avgLatencySec: 15.2,
      successRatePct: 98.5,
    },
  ],
  dailySeries: [{ dateLabel: '10/12', investigator: 12.5, advocate: 3.0, other: 1.5 }],
  topSessions: [],
};

const SAMPLE_AUDIT_PAGE: AiSpendAuditPage = {
  items: [
    {
      id: 'AUD-1',
      occurredAt: '10/12/2026 11:14',
      targetLabel: 'TK CTDL · RES-2B99A0',
      agent: 'Investigator',
      model: 'qwen3-coder-32b',
      inputTokens: 14_800,
      outputTokens: 2_100,
      costUsd: null,
      toolCalls: 4,
      rounds: 2,
      wallSec: 9,
      status: 'unpriced',
      stopReason: 'missing_tier_price',
    },
  ],
  nextBefore: null,
};

beforeEach(() => {
  mockOverview.mockReset();
  mockModels.mockReset();
  mockAuditSpend.mockReset();
  mockUpdateAgentMutate.mockReset();
  mockUpdateBudgetMutate.mockReset();

  mockOverview.mockReturnValue({
    data: SAMPLE_OVERVIEW,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  });
  mockModels.mockReturnValue({
    data: SAMPLE_MODELS,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  });
  mockAuditSpend.mockReturnValue({
    data: { pages: [SAMPLE_AUDIT_PAGE] },
    isLoading: false,
    isError: false,
    error: null,
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
    refetch: vi.fn(),
  });
});

afterEach(cleanup);

describe('AdminAiAgentsPage (server-backed)', () => {
  it('hiển thị dữ liệu từ API, cảnh báo thiếu giá/trùng model và gọi PATCH khi đổi LLM', () => {
    render(<AdminAiAgentsPage />);

    expect(screen.getAllByText('$84.50').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/chưa khai báo đơn giá/)).toBeInTheDocument();
    expect(screen.getByText(/Model chính và dự phòng đang trùng nhau/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Model chính của Investigator Agent'), {
      target: { value: 'claude-sonnet-4-6' },
    });

    expect(mockUpdateAgentMutate).toHaveBeenCalledWith(
      { agentId: 'investigator', body: { primaryModel: 'claude-sonnet-4-6' } },
      expect.any(Object),
    );
  });

  it('hiển thị lỗi rõ ràng khi API máy chủ lỗi và không render số giả', () => {
    mockOverview.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: new Error('API /admin/ai-agents/overview trả về 404'),
      refetch: vi.fn(),
    });

    render(<AdminAiAgentsPage />);

    expect(screen.getByText('API /admin/ai-agents/overview trả về 404')).toBeInTheDocument();
    expect(screen.queryByText('$84.50')).not.toBeInTheDocument();
  });

  it('mở chi tiết bản ghi audit từ dữ liệu server và gửi PUT khi lưu ngân sách', () => {
    render(<AdminAiAgentsPage />);

    fireEvent.click(screen.getByRole('tab', { name: /Nhật ký Audit chi tiêu/ }));
    expect(screen.getByText('TK CTDL · RES-2B99A0')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Chi tiết' }));
    expect(screen.getByText('Chi tiết bản ghi Audit AI')).toBeInTheDocument();
    expect(screen.getByText(/computedCostUsd/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cấu hình ngân sách' }));
    fireEvent.change(screen.getByLabelText('Hạn mức tháng (USD)'), { target: { value: '400' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));

    expect(mockUpdateBudgetMutate).toHaveBeenCalledWith(
      expect.objectContaining({ monthlyCapUsd: 400 }),
      expect.any(Object),
    );
  });

  it('hiển thị số dư/request ViLao AI và chuyển nguồn audit sang cổng LLM (provider)', () => {
    mockOverview.mockReturnValue({
      data: {
        ...SAMPLE_OVERVIEW,
        providerBilling: {
          provider: 'ViLao AI',
          configured: true,
          connected: true,
          errorCode: null,
          errorMessage: null,
          syncedAt: '2026-12-10T10:00:00.000Z',
          currency: 'VND',
          balance: 250_000,
          withdrawableBalance: 50_000,
          usedBalance: 120_000,
          periodRequests: 42,
          periodInputTokens: 1_500_000,
          periodOutputTokens: 300_000,
          periodSpend: 45_000,
          byModel: [],
        },
      },
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });

    render(<AdminAiAgentsPage />);
    expect(screen.getByText('Đã đồng bộ API v2')).toBeInTheDocument();
    expect(screen.getByText(/250\.000 VND/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Nhật ký Audit chi tiêu/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Theo cổng LLM (ViLao AI)' }));
    expect(mockAuditSpend).toHaveBeenLastCalledWith(
      expect.objectContaining({ source: 'provider' }),
    );
  });
});
