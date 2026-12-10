import { VilaoApiError, VilaoClientService } from './vilao-client.service';

describe('VilaoClientService', () => {
  const envBackup = { ...process.env };
  const fetchBackup = global.fetch;

  beforeEach(() => {
    process.env.VILAO_API_BASE_URL = 'https://vilao.ai';
    process.env.VILAO_PAT_TOKEN = 'pat-test-token-123';
    delete process.env.VILAO_LLM_KEY_ID;
    process.env.VILAO_CACHE_TTL_SEC = '60';
  });

  afterEach(() => {
    process.env = { ...envBackup };
    global.fetch = fetchBackup;
    jest.restoreAllMocks();
  });

  function mockFetchOnce(status: number, body: unknown, headers: Record<string, string> = {}) {
    const fn = jest.fn().mockResolvedValue({
      ok: status >= 200 && status < 300,
      status,
      headers: {
        get: (name: string) => headers[name.toLowerCase()] ?? null,
      },
      json: async () => body,
    });
    global.fetch = fn as unknown as typeof fetch;
    return fn;
  }

  it('đọc số dư VND và dùng cache trong cửa sổ TTL', async () => {
    const fetchMock = mockFetchOnce(200, {
      success: true,
      data: {
        balance: 150_000,
        withdrawable_balance: 20_000,
        used_balance: 85_000,
      },
      request_id: 'req-1',
    });

    const client = new VilaoClientService();
    const first = await client.getBalance();
    const second = await client.getBalance();

    expect(first).toEqual({
      balance: 150_000,
      withdrawableBalance: 20_000,
      usedBalance: 85_000,
      currency: 'VND',
    });
    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer pat-test-token-123');
  });

  it('ném VilaoApiError với code và retryAfterSec khi gặp 429 rate-limit/exceeded', async () => {
    mockFetchOnce(
      429,
      {
        error: {
          code: 'rate-limit/exceeded',
          message: 'Too many requests',
        },
        request_id: 'req-429',
      },
      { 'retry-after': '15' },
    );

    const client = new VilaoClientService();
    await expect(client.getBalance()).rejects.toMatchObject({
      name: 'VilaoApiError',
      status: 429,
      code: 'rate-limit/exceeded',
      requestId: 'req-429',
      retryAfterSec: 15,
    });
  });

  it('parse được danh sách usage phân trang cursor next_page_token', async () => {
    mockFetchOnce(200, {
      data: [
        {
          id: 'u-1',
          created_at: '2026-12-10T09:00:00Z',
          model_id: 'claude-sonnet-4-5',
          prompt_tokens: 4_000,
          completion_tokens: 1_200,
          cost: 2_400,
          latency_ms: 3_500,
          status: 'ok',
        },
      ],
      next_page_token: 'cursor-next-1',
      total_count: 12,
    });

    const client = new VilaoClientService();
    const page = await client.getUsagePage({ days: 30, pageSize: 50 });

    expect(page.nextPageToken).toBe('cursor-next-1');
    expect(page.totalCount).toBe(12);
    expect(page.items[0]).toMatchObject({
      id: 'u-1',
      model: 'claude-sonnet-4-5',
      inputTokens: 4_000,
      outputTokens: 1_200,
      totalTokens: 5_200,
      cost: 2_400,
      latencySec: 3.5,
    });
  });

  it('ném auth/missing-token khi chưa cấu hình VILAO_PAT_TOKEN', async () => {
    delete process.env.VILAO_PAT_TOKEN;
    const client = new VilaoClientService();
    expect(client.isConfigured()).toBe(false);
    await expect(client.getBalance()).rejects.toBeInstanceOf(VilaoApiError);
  });
});
