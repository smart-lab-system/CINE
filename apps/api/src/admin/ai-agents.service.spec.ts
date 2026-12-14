import { NotFoundException } from '@nestjs/common';
import { AiAgentsService } from './ai-agents.service';

function makeQueryBuilderMock(rawRows: unknown[]) {
  const qb: Record<string, jest.Mock> = {
    leftJoin: jest.fn(),
    select: jest.fn(),
    where: jest.fn(),
    andWhere: jest.fn(),
    orderBy: jest.fn(),
    addOrderBy: jest.fn(),
    limit: jest.fn(),
    getRawMany: jest.fn().mockResolvedValue(rawRows),
  };
  for (const key of Object.keys(qb)) {
    if (key !== 'getRawMany') qb[key].mockReturnValue(qb);
  }
  return qb;
}

describe('AiAgentsService', () => {
  const envBackup = { ...process.env };

  afterEach(() => {
    process.env = { ...envBackup };
    jest.restoreAllMocks();
  });

  function buildService(opts?: {
    attemptRows?: unknown[];
    usedModelRows?: { modelUsed: string }[];
    pipelineConfigs?: unknown[];
    budgetRow?: unknown;
    auditLogs?: unknown[];
    vilaoConfigured?: boolean;
    vilaoBalance?: unknown;
    vilaoUsagePage?: unknown;
    vilaoModels?: unknown[];
  }) {
    const budgets = {
      findOne: jest.fn().mockResolvedValue(opts?.budgetRow ?? null),
      create: jest.fn((v: unknown) => ({ id: 'budget-uuid-1', ...(v as object) })),
      save: jest.fn(async (v: unknown) => ({ id: 'budget-uuid-1', ...(v as object) })),
    };

    const pipelineConfigs = {
      find: jest.fn().mockResolvedValue(opts?.pipelineConfigs ?? []),
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((v: unknown) => ({ id: 'cfg-uuid-1', ...(v as object) })),
      save: jest.fn(async (v: unknown) => ({ id: 'cfg-uuid-1', ...(v as object) })),
    };

    const attemptsQb = makeQueryBuilderMock(opts?.attemptRows ?? []);
    const distinctQb = makeQueryBuilderMock(opts?.usedModelRows ?? []);
    let qbCall = 0;
    const attempts = {
      createQueryBuilder: jest.fn(() => {
        qbCall += 1;
        return opts?.usedModelRows && qbCall === 2 ? distinctQb : attemptsQb;
      }),
    };

    const auditLogs = {
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue(opts?.auditLogs ?? []),
    };

    const auditLogService = {
      recordUserAction: jest.fn().mockResolvedValue(undefined),
    };

    const vilao = {
      isConfigured: jest.fn().mockReturnValue(opts?.vilaoConfigured ?? false),
      getBalance: jest.fn().mockResolvedValue(
        opts?.vilaoBalance ?? {
          balance: 100_000,
          withdrawableBalance: 50_000,
          usedBalance: 50_000,
          currency: 'VND',
        },
      ),
      getLlmSummary: jest.fn().mockResolvedValue(null),
      getUsageModels: jest.fn().mockResolvedValue([]),
      getUsagePage: jest.fn().mockResolvedValue(
        opts?.vilaoUsagePage ?? {
          items: [],
          nextPageToken: null,
          totalCount: 0,
        },
      ),
      listSubscribedOrMarketplaceModels: jest.fn().mockResolvedValue(opts?.vilaoModels ?? []),
      getMonitorHealth: jest.fn().mockResolvedValue(new Map()),
    };

    const service = new AiAgentsService(
      budgets as never,
      pipelineConfigs as never,
      attempts as never,
      auditLogs as never,
      auditLogService as never,
      vilao as never,
    );

    return { service, budgets, pipelineConfigs, attempts, auditLogs, auditLogService, vilao };
  }

  it('listModels đọc tier từ env kèm giá hoặc null nếu chưa khai báo giá', async () => {
    process.env.GRADING_TIER1_BASE_URL = 'https://openrouter.ai/api/v1';
    process.env.GRADING_TIER1_MODEL = 'qwen/qwen3-coder';
    process.env.GRADING_TIER1_API_KEY = 'sk-test-1';
    process.env.GRADING_TIER1_PRICE_IN_PER_MTOK = '0.35';
    process.env.GRADING_TIER1_PRICE_OUT_PER_MTOK = '1.4';

    process.env.GRADING_TIER2_BASE_URL = 'https://api.openai.com/v1';
    process.env.GRADING_TIER2_MODEL = 'gpt-5-mini';
    process.env.GRADING_TIER2_API_KEY = 'sk-test-2';
    delete process.env.GRADING_TIER2_PRICE_IN_PER_MTOK;
    delete process.env.GRADING_TIER2_PRICE_OUT_PER_MTOK;
    delete process.env.ANTHROPIC_API_KEY;

    const { service } = buildService({
      attemptRows: [{ modelUsed: 'legacy-model' }],
    });

    const models = await service.listModels();
    expect(models).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tier: 'Tầng 1',
          model: 'qwen/qwen3-coder',
          provider: 'OpenRouter',
          inPerMTok: 0.35,
          outPerMTok: 1.4,
        }),
        expect.objectContaining({
          tier: 'Tầng 2',
          model: 'gpt-5-mini',
          provider: 'OpenAI',
          inPerMTok: null,
          outPerMTok: null,
        }),
      ]),
    );
  });

  it('getOverview tổng hợp đúng DB + trả về providerBilling khi ViLao AI đã kết nối', async () => {
    const started = new Date('2026-12-09T10:00:00.000Z');
    const finished = new Date('2026-12-09T10:00:12.000Z');

    const { service } = buildService({
      vilaoConfigured: true,
      vilaoBalance: {
        balance: 250_000,
        withdrawableBalance: 50_000,
        usedBalance: 120_000,
        currency: 'VND',
      },
      vilaoUsagePage: {
        items: [
          {
            id: 'v-1',
            occurredAt: '2026-12-09T10:00:00.000Z',
            model: 'claude-sonnet-4-5',
            provider: 'ViLao AI',
            keyName: 'CINE-prod',
            inputTokens: 15_000,
            outputTokens: 3_000,
            totalTokens: 18_000,
            cost: 4_500,
            currency: 'VND',
            latencySec: 2.5,
            status: 'ok',
          },
        ],
        nextPageToken: null,
        totalCount: 1,
      },
      budgetRow: {
        id: 'budget-uuid-1',
        monthlyLimitUsd: '300.00',
      },
      attemptRows: [
        {
          id: 'att-1',
          outcome: 'graded',
          ungradableReason: null,
          investigation: { toolCalls: ['a', 'b'], rounds: 3, stopReason: 'completed' },
          challenge: null,
          modelUsed: 'qwen/qwen3-coder',
          tokensIn: 10_000,
          tokensOut: 2_000,
          costUsd: '0.1250',
          startedAt: started,
          finishedAt: finished,
          studentMssv: '21100001',
          sessionName: 'GK Java OOP',
          courseName: 'Lập trình Java',
          teacherName: 'GV Nguyễn A',
        },
        {
          id: 'att-2',
          outcome: 'ungradable',
          ungradableReason: 'budget_exceeded',
          investigation: { toolCalls: ['a'], rounds: 12, stopReason: 'max_rounds_limit' },
          challenge: null,
          modelUsed: 'gpt-5-mini',
          tokensIn: 20_000,
          tokensOut: 1_000,
          costUsd: null,
          startedAt: started,
          finishedAt: finished,
          studentMssv: '21100002',
          sessionName: 'GK Java OOP',
          courseName: 'Lập trình Java',
          teacherName: 'GV Nguyễn A',
        },
      ],
      usedModelRows: [{ modelUsed: 'qwen/qwen3-coder' }],
    });

    const overview = await service.getOverview('30d');
    expect(overview.summary.totalRuns).toBe(2);
    expect(overview.summary.totalSpendUsd).toBe(0.125);
    expect(overview.summary.periodCapUsd).toBe(300);
    expect(overview.summary.cappedCount).toBe(1);
    expect(overview.summary.unpricedCount).toBe(1);
    expect(overview.providerBilling.connected).toBe(true);
    expect(overview.providerBilling.balance).toBe(250_000);
    expect(overview.providerBilling.periodRequests).toBe(1);
    expect(overview.providerBilling.periodSpend).toBe(4_500);
  });

  it('updateAgent lưu GradingPipelineConfig, ghi audit log và từ chối agentId không hợp lệ', async () => {
    const { service, pipelineConfigs, auditLogService } = buildService();

    await expect(
      service.updateAgent('unknown-agent', { enabled: false }, 'admin-uuid-1'),
    ).rejects.toBeInstanceOf(NotFoundException);

    const updated = await service.updateAgent(
      'investigator',
      { enabled: false, primaryModel: 'qwen/qwen3-coder', fallbackModel: 'gpt-5-mini' },
      'admin-uuid-1',
    );

    expect(pipelineConfigs.save).toHaveBeenCalledTimes(1);
    expect(auditLogService.recordUserAction).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'admin-uuid-1',
        action: 'ai_agent.updated',
        targetType: 'grading_pipeline_config',
      }),
    );
    expect(updated.id).toBe('investigator');
    expect(updated.primaryModel).toBe('qwen/qwen3-coder');
  });

  it('updateBudget upsert CostBudgetEntity và ghi audit log', async () => {
    const { service, budgets, auditLogService } = buildService();

    const saved = await service.updateBudget(
      {
        monthlyCapUsd: 420,
        warnPct: 85,
        autoPause: true,
        investigationBudget: {
          maxTokens: 180_000,
          maxToolCalls: 30,
          maxRounds: 15,
          maxWallMs: 360_000,
        },
      },
      'admin-uuid-1',
    );

    expect(budgets.save).toHaveBeenCalledTimes(1);
    expect(auditLogService.recordUserAction).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'admin-uuid-1',
        action: 'ai_budget.updated',
        targetType: 'cost_budget',
      }),
    );
    expect(saved.monthlyCapUsd).toBe(420);
    expect(saved.autoPause).toBe(true);
  });

  it('listAuditSpend hỗ trợ cả source=local và source=provider (cursor nextPageToken)', async () => {
    const t1 = new Date('2026-12-09T12:00:00.000Z');
    const { service } = buildService({
      vilaoConfigured: true,
      vilaoUsagePage: {
        items: [
          {
            id: 'vilao-req-1',
            occurredAt: t1.toISOString(),
            model: 'claude-sonnet-4-5',
            provider: 'ViLao AI',
            keyName: 'CINE-prod',
            inputTokens: 8_000,
            outputTokens: 1_500,
            totalTokens: 9_500,
            cost: 1_800,
            currency: 'VND',
            latencySec: 3.2,
            status: 'ok',
          },
        ],
        nextPageToken: 'next-tok-2',
        totalCount: 5,
      },
    });

    const providerPage = await service.listAuditSpend({ source: 'provider', limit: 20 });
    expect(providerPage.items).toHaveLength(1);
    expect(providerPage.items[0]).toMatchObject({
      id: 'vilao-req-1',
      agent: 'ViLao AI Gateway',
      costUsd: 1_800,
      costCurrency: 'VND',
    });
    expect(providerPage.nextPageToken).toBe('next-tok-2');
  });
});
