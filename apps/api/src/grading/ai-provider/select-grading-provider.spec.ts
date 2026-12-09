import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as moved from './select-grading-provider';
import * as fromModule from '../grading.module';
import { AIGradingProvider, GradingRequest } from './ai-grading-provider';
import type { ClaudeGradingProvider } from './claude-grading.provider';
import { KeywordGradingProvider } from './keyword-grading.provider';

describe('select-grading-provider.ts', () => {
  it('grading.module re-export đúng hàm đã chuyển — spec cũ vẫn kiểm hành vi qua đường import cũ', () => {
    expect(fromModule.selectGradingProvider).toBe(moved.selectGradingProvider);
    expect(fromModule.readTier).toBe(moved.readTier);
  });

  it('không import module Nest, TypeORM hay entity — runner eval import được mà không có DB', () => {
    const source = readFileSync(join(__dirname, 'select-grading-provider.ts'), 'utf8');
    const imports = [...source.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
    expect(imports.filter((p) => /typeorm|grading\.module|entities\//.test(p))).toEqual([]);
  });
});

describe('chuỗi thật do selectGradingProvider dựng: sàn keyword không nhận rubric QS', () => {
  // Mọi tầng, kể cả CEILING: máy dev có `GRADING_TIER2_*` làm fetch bị gọi hai lần và test hỏng.
  const KEYS: string[] = [
    'NODE_ENV',
    'ANTHROPIC_API_KEY',
    ...[1, 2, 3, 4, 5].flatMap((n) =>
      ['BASE_URL', 'MODEL', 'API_KEY', 'CEILING'].map((suffix) => `GRADING_TIER${n}_${suffix}`),
    ),
  ];
  const saved: Record<string, string | undefined> = {};
  const savedFetch = global.fetch;
  const fetchMock = jest.fn();

  const REQUEST: GradingRequest = {
    studentMssv: '2011060001',
    content: 'Thuật toán sắp xếp nổi bọt so sánh từng cặp phần tử kề nhau.',
    deliverableType: 'document',
    criteria: [{ id: 'c1', description: 'Trình bày thuật toán', maxPoints: 10 }],
  };
  const QS_REQUEST: GradingRequest = { ...REQUEST, qsApproaches: [{ key: 'bubble', name: 'Nổi bọt' }] };

  function chain(): AIGradingProvider {
    // `claude` không được dùng: ANTHROPIC_API_KEY bị xoá nên bậc Claude không vào chuỗi.
    const claude = { name: 'claude-giả', grade: jest.fn() } as unknown as ClaudeGradingProvider;
    return moved.selectGradingProvider(claude, new KeywordGradingProvider());
  }

  beforeEach(() => {
    for (const key of KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    process.env.NODE_ENV = 'production'; // 'test' trả keyword thẳng, không dựng chuỗi
    process.env.GRADING_TIER1_BASE_URL = 'https://example.test/v1';
    process.env.GRADING_TIER1_MODEL = 'qwen-giả';
    process.env.GRADING_TIER1_API_KEY = 'sk-giả-định';
    fetchMock.mockReset();
    // Bậc 1 chết (403): bậc duy nhất còn lại là sàn.
    fetchMock.mockResolvedValue({
      ok: false,
      status: 403,
      text: async () => JSON.stringify({ error: { code: 'access_denied', message: 'hết tiền' } }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    for (const key of KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    global.fetch = savedFetch;
  });

  it('bài QS: bậc 1 chết → KHÔNG rơi xuống sàn, lỗi không-thử-lại để giảng viên chấm tay', async () => {
    const error = await chain().grade(QS_REQUEST).catch((e: unknown) => e);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(error).toMatchObject({ name: 'NoTierAvailableError', unrecoverable: true });
    expect(String((error as Error).message)).toContain('giảng viên chấm tay');
  });

  it('bài thường: bậc 1 chết → sàn keyword vẫn chấm', async () => {
    const outcome = await chain().grade(REQUEST);

    expect(outcome.modelUsed).toBe('keyword-match@1');
  });
});
