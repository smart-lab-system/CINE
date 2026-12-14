import type { LensDeps } from '../investigator/lens-loop';
import { CheatingLens } from '../investigator/lenses/cheating-lens';
import type { ModelTier } from '../investigator/model-pool';
import { QsCorrectnessLens } from '../investigator/qs/lenses/correctness-lens';
import { QsOmissionLens } from '../investigator/qs/lenses/omission-lens';
import { QS_CTX } from '../investigator/testing/context';
import type { QsInvestigation } from '../qs/investigation-types';
import { buildInvestigatorDeps } from './investigator-deps';

const tier = (model: string, ceiling: number): ModelTier => ({
  label: `tầng (${model})`,
  model,
  ceiling,
  call: async () => ({ content: '', usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 } }),
});

describe('buildInvestigatorDeps — bậc model và cổng sandbox của đường điều tra', () => {
  it('không SANDBOX_REDIS_URL → không có sandbox, KHÔNG rơi về REDIS_URL của API', () => {
    const sandbox = jest.fn();
    const deps = buildInvestigatorDeps({ REDIS_URL: 'rediss://default:x@api-redis:6379' }, { tiers: () => [], sandbox });
    expect(deps.sandbox).toBeNull();
    expect(sandbox).not.toHaveBeenCalled();
  });

  it('có SANDBOX_REDIS_URL → dựng client với đúng URL và tiền tố', async () => {
    const close = jest.fn(async () => undefined);
    const client = { exec: jest.fn() };
    const sandbox = jest.fn(() => ({ client, close }));
    const deps = buildInvestigatorDeps(
      { SANDBOX_REDIS_URL: 'rediss://sbx:y@sbx-redis:6380', SANDBOX_PREFIX: 'cine-sbx-prod' },
      { tiers: () => [], sandbox: sandbox as never },
    );
    expect(sandbox).toHaveBeenCalledWith(expect.objectContaining({ redisUrl: 'rediss://sbx:y@sbx-redis:6380', prefix: 'cine-sbx-prod' }));
    expect(deps.sandbox).toBe(client);
    await deps.close();
    expect(close).toHaveBeenCalled();
  });

  it('SANDBOX_PREFIX trống → để client dùng tiền tố mặc định', () => {
    const sandbox = jest.fn(() => ({ client: { exec: jest.fn() }, close: async () => undefined }));
    buildInvestigatorDeps({ SANDBOX_REDIS_URL: 'redis://x', SANDBOX_PREFIX: '' }, { tiers: () => [], sandbox: sandbox as never });
    expect(sandbox).toHaveBeenCalledWith(expect.objectContaining({ prefix: undefined }));
  });

  it('ceilingOf: trần của bậc có model đó; model lạ → 0,5 (khuôn eval)', () => {
    const deps = buildInvestigatorDeps({}, { tiers: () => [tier('m-a', 0.9), tier('m-b', 0.7)], sandbox: jest.fn() });
    expect(deps.models.map((m) => m.model)).toEqual(['m-a', 'm-b']);
    expect(deps.ceilingOf('m-b')).toBe(0.7);
    expect(deps.ceilingOf('la')).toBe(0.5);
  });

  it('luôn dựng đủ 2 Challenger + 2 CaseLens, kể cả khi GRADING_TIER* trống (models rỗng)', () => {
    const sandbox = jest.fn(() => ({ client: { exec: jest.fn() }, close: async () => undefined }));
    const deps = buildInvestigatorDeps({ SANDBOX_REDIS_URL: 'redis://x' }, { tiers: () => [], sandbox: sandbox as never });
    expect(deps.challengers).toHaveLength(2);
    expect(deps.caseLenses).toHaveLength(2);
    expect(deps.challengers.map((c) => c.name)).toEqual(['tinh_dung', 'qua_tay']);
    expect(deps.caseLenses.map((c) => c.name)).toEqual(['bo_sot', 'gian_lan']);
  });

  it('bậc chấm và bậc phản biện cùng một danh sách model (tái dùng GRADING_TIER*) → cảnh báo cùng họ nếu trùng', () => {
    const sandbox = jest.fn(() => ({ client: { exec: jest.fn() }, close: async () => undefined }));
    const log = jest.fn();
    buildInvestigatorDeps(
      { SANDBOX_REDIS_URL: 'redis://x' },
      { tiers: () => [{ label: 'A', model: 'cnb/glm-5.3', ceiling: 1, call: jest.fn() }], sandbox: sandbox as never },
      log,
    );
    expect(log).toHaveBeenCalledWith(expect.stringContaining('cùng họ'));
  });

  describe('cờ QS_INVESTIGATION_ENABLED — cảnh báo ghi một lần lúc dựng, cùng chỗ cảnh báo model', () => {
    const qsWarnings = (log: jest.Mock) => log.mock.calls.map((c) => String(c[0])).filter((l) => l.includes('QS_INVESTIGATION_ENABLED'));

    it.each(['yes', '1', 'TRUE', ''])('giá trị %j → ghi đúng một cảnh báo nêu tên biến', (raw) => {
      const log = jest.fn();
      buildInvestigatorDeps({ QS_INVESTIGATION_ENABLED: raw }, { tiers: () => [], sandbox: jest.fn() }, log);
      const lines = qsWarnings(log);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain(JSON.stringify(raw));
    });

    it.each([undefined, 'true', 'false', ' true '])('giá trị %j → không cảnh báo', (raw) => {
      const log = jest.fn();
      const env: NodeJS.ProcessEnv = raw === undefined ? {} : { QS_INVESTIGATION_ENABLED: raw };
      buildInvestigatorDeps(env, { tiers: () => [], sandbox: jest.fn() }, log);
      expect(qsWarnings(log)).toHaveLength(0);
    });
  });

  describe('qsLenses — lăng kính của rubric theo câu hỏi (spec B §5.7, task 8)', () => {
    const withSandbox = () =>
      buildInvestigatorDeps(
        { SANDBOX_REDIS_URL: 'redis://x' },
        { tiers: () => [], sandbox: jest.fn(() => ({ client: { exec: jest.fn() }, close: async () => undefined })) as never },
      );
    afterEach(() => jest.restoreAllMocks());

    it('có sandbox → đủ ba lăng kính: Tính đúng theo bước, Bỏ sót theo bước, Gian lận; lăng kính đường bảng lỗi giữ nguyên', () => {
      const deps = withSandbox();
      expect(deps.qsLenses).toBeDefined();
      expect(deps.qsLenses!.challenger).toBeInstanceOf(QsCorrectnessLens);
      expect(deps.qsLenses!.challenger!.name).toBe('tinh_dung');
      expect(deps.qsLenses!.caseLenses.map((l) => l.name)).toEqual(['bo_sot', 'gian_lan']);
      expect(deps.qsLenses!.caseLenses[0]).toBeInstanceOf(QsOmissionLens);
      // Đường bảng lỗi không đổi: vẫn hai Challenger + hai CaseLens của nó.
      expect(deps.challengers.map((c) => c.name)).toEqual(['tinh_dung', 'qua_tay']);
      expect(deps.caseLenses.map((c) => c.name)).toEqual(['bo_sot', 'gian_lan']);
    });

    it('Gian lận của rubric theo câu hỏi là CheatingLens của đường bảng lỗi bọc adaptCaseLens: verdict rỗng, cùng hạn chót', async () => {
      const review = jest
        .spyOn(CheatingLens.prototype, 'review')
        .mockResolvedValue({ lens: 'gian_lan', suspected: false, concluded: true, note: 'không thấy dấu hiệu' });
      const cheating = withSandbox().qsLenses!.caseLenses[1];
      const qs: QsInvestigation = { version: 1, approaches: [], selectionReason: null, rejectedApproaches: [], rejectedSteps: [], challenge: null };
      const note = await cheating.review(QS_CTX, qs, [], undefined, 12345);
      expect(note).toEqual({ lens: 'gian_lan', suspected: false, concluded: true, note: 'không thấy dấu hiệu' });
      expect(review).toHaveBeenCalledWith(
        QS_CTX,
        { errors: [], missingRules: [], injectionAttempt: { detected: false, excerpt: null } },
        [],
        undefined,
        12345,
      );
    });

    it('R-Z — không tiêm đồng hồ vào LensDeps của lăng kính QS: cùng Date.now mặc định với pha phản biện', () => {
      const lenses = withSandbox().qsLenses!;
      expect((lenses.challenger as unknown as { deps: LensDeps }).deps.now).toBeUndefined();
      expect((lenses.caseLenses[0] as unknown as { deps: LensDeps }).deps.now).toBeUndefined();
    });

    it('không sandbox → không có qsLenses (cùng điều kiện với lăng kính đường bảng lỗi)', () => {
      const deps = buildInvestigatorDeps({}, { tiers: () => [], sandbox: jest.fn() });
      expect(deps.qsLenses).toBeUndefined();
      expect(deps.challengers).toEqual([]);
    });
  });

  it('P0 — priceOf: giá của bậc có model đó; model không giá hoặc lạ → undefined (không đoán)', () => {
    const priced: ModelTier = { ...tier('m-a', 0.9), price: { inPerMTok: 3, outPerMTok: 15 } };
    const deps = buildInvestigatorDeps({}, { tiers: () => [priced, tier('m-b', 0.7)], sandbox: jest.fn() });
    expect(deps.priceOf?.('m-a')).toEqual({ inPerMTok: 3, outPerMTok: 15 });
    expect(deps.priceOf?.('m-b')).toBeUndefined();
    expect(deps.priceOf?.('m-lạ')).toBeUndefined();
  });
});
