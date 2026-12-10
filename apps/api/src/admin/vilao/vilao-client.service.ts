import { Injectable, Logger } from '@nestjs/common';

export interface VilaoBalance {
  balance: number;
  withdrawableBalance: number;
  usedBalance: number;
  currency: string;
}

export interface VilaoUsageItem {
  id: string;
  occurredAt: string;
  model: string;
  provider: string;
  keyName: string | null;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cost: number | null;
  currency: string;
  latencySec: number;
  status: string;
}

export interface VilaoUsagePage {
  items: VilaoUsageItem[];
  nextPageToken: string | null;
  totalCount: number | null;
}

export interface VilaoModelStat {
  model: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cost: number;
}

export interface VilaoSummary {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cost: number;
}

export interface VilaoMarketplaceModel {
  model: string;
  provider: string;
  inPerMTok: number | null;
  outPerMTok: number | null;
}

export class VilaoApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId?: string,
    readonly retryAfterSec?: number,
  ) {
    super(message);
    this.name = 'VilaoApiError';
  }
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

type UnknownRecord = Record<string, unknown>;

function asRecord(v: unknown): UnknownRecord | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as UnknownRecord) : null;
}

function pickNumber(obj: UnknownRecord | null, keys: string[]): number | null {
  if (!obj) return null;
  for (const k of keys) {
    const raw = obj[k];
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (typeof raw === 'string' && raw.trim() !== '') {
      const n = Number(raw);
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

function pickString(obj: UnknownRecord | null, keys: string[]): string | null {
  if (!obj) return null;
  for (const k of keys) {
    const raw = obj[k];
    if (typeof raw === 'string' && raw.trim() !== '') return raw.trim();
  }
  return null;
}

function extractArray(payload: unknown): UnknownRecord[] {
  if (Array.isArray(payload)) {
    return payload.map(asRecord).filter((x): x is UnknownRecord => x !== null);
  }
  const rec = asRecord(payload);
  if (!rec) return [];
  for (const k of ['items', 'records', 'models', 'subscriptions', 'keys', 'data', 'list']) {
    const nested = rec[k];
    if (Array.isArray(nested)) {
      return nested.map(asRecord).filter((x): x is UnknownRecord => x !== null);
    }
  }
  return [];
}

/**
 * Client server-side kết nối ViLao AI API v2 bằng Personal Access Token (`pat-…`).
 * - Chỉ đọc cấu hình từ env (`VILAO_PAT_TOKEN`, `VILAO_API_BASE_URL`, `VILAO_LLM_KEY_ID`).
 * - Có cache TTL ngắn + dedupe request đang bay để giữ an toàn dưới ngưỡng 120 req/phút.
 * - Tuyệt đối không log token hay raw header xác thực.
 */
@Injectable()
export class VilaoClientService {
  private readonly logger = new Logger(VilaoClientService.name);
  private readonly cache = new Map<string, CacheEntry<unknown>>();
  private readonly inflight = new Map<string, Promise<unknown>>();

  isConfigured(): boolean {
    return Boolean(this.getToken());
  }

  getConfiguredKeyId(): string | null {
    return process.env.VILAO_LLM_KEY_ID?.trim() || null;
  }

  private getBaseUrl(): string {
    return (process.env.VILAO_API_BASE_URL?.trim() || 'https://vilao.ai').replace(/\/$/, '');
  }

  private getToken(): string | null {
    const token = process.env.VILAO_PAT_TOKEN?.trim();
    return token && token.length > 0 ? token : null;
  }

  private getCacheTtlMs(): number {
    const raw = Number(process.env.VILAO_CACHE_TTL_SEC ?? '60');
    const sec = Number.isFinite(raw) && raw >= 5 && raw <= 600 ? raw : 60;
    return sec * 1_000;
  }

  clearCache(): void {
    this.cache.clear();
  }

  async getBalance(opts?: { bypassCache?: boolean }): Promise<VilaoBalance> {
    const raw = await this.getJson('/api/v2/account/balance', opts);
    const data = asRecord(raw.data);
    return {
      balance: pickNumber(data, ['balance', 'available_balance']) ?? 0,
      withdrawableBalance: pickNumber(data, ['withdrawable_balance']) ?? 0,
      usedBalance: pickNumber(data, ['used_balance', 'spent_balance', 'total_spent']) ?? 0,
      currency: pickString(data, ['currency']) ?? 'VND',
    };
  }

  async getLlmSummary(opts?: { bypassCache?: boolean }): Promise<VilaoSummary | null> {
    const raw = await this.getJson('/api/v2/llm/summary', opts);
    const data = asRecord(raw.data);
    if (!data) return null;
    const requests = pickNumber(data, ['total_requests', 'requests', 'request_count', 'count']);
    const inputTokens = pickNumber(data, ['input_tokens', 'prompt_tokens', 'total_input_tokens']);
    const outputTokens = pickNumber(data, [
      'output_tokens',
      'completion_tokens',
      'total_output_tokens',
    ]);
    const cost = pickNumber(data, ['total_cost', 'cost', 'spent', 'total_spent', 'amount']);
    if (requests === null && inputTokens === null && outputTokens === null && cost === null) {
      return null;
    }
    return {
      requests: requests ?? 0,
      inputTokens: inputTokens ?? 0,
      outputTokens: outputTokens ?? 0,
      cost: cost ?? 0,
    };
  }

  async getUsageModels(opts?: { bypassCache?: boolean }): Promise<VilaoModelStat[]> {
    const keyId = this.getConfiguredKeyId();
    const path = keyId
      ? `/api/v2/llm/keys/${encodeURIComponent(keyId)}/model-stats`
      : '/api/v2/llm/usage/models';
    const raw = await this.getJson(path, opts);
    const rows = extractArray(raw.data);
    const result: VilaoModelStat[] = [];
    for (const row of rows) {
      const model = pickString(row, ['model', 'model_id', 'model_name', 'alias', 'name']);
      if (!model) continue;
      result.push({
        model,
        requests: pickNumber(row, ['requests', 'request_count', 'total_requests', 'count']) ?? 0,
        inputTokens: pickNumber(row, ['input_tokens', 'prompt_tokens', 'total_input_tokens']) ?? 0,
        outputTokens:
          pickNumber(row, ['output_tokens', 'completion_tokens', 'total_output_tokens']) ?? 0,
        cost: pickNumber(row, ['cost', 'total_cost', 'amount', 'spent', 'cost_vnd']) ?? 0,
      });
    }
    return result;
  }

  async getUsagePage(params: {
    days?: number;
    pageSize?: number;
    pageToken?: string;
    bypassCache?: boolean;
  }): Promise<VilaoUsagePage> {
    const keyId = this.getConfiguredKeyId();
    const basePath = keyId
      ? `/api/v2/llm/keys/${encodeURIComponent(keyId)}/usage`
      : '/api/v2/llm/usage';
    const qs = new URLSearchParams();
    if (params.days && params.days > 0) qs.set('days', String(params.days));
    if (params.pageSize && params.pageSize > 0) qs.set('page_size', String(params.pageSize));
    if (params.pageToken) qs.set('page_token', params.pageToken);
    const queryStr = qs.toString();
    const path = queryStr ? `${basePath}?${queryStr}` : basePath;

    const raw = await this.getJson(path, { bypassCache: params.bypassCache });
    const rows = extractArray(raw.data);
    const items: VilaoUsageItem[] = rows.map((row, idx) => {
      const inputTokens = pickNumber(row, ['input_tokens', 'prompt_tokens', 'tokens_in']) ?? 0;
      const outputTokens =
        pickNumber(row, ['output_tokens', 'completion_tokens', 'tokens_out']) ?? 0;
      const totalTokens = pickNumber(row, ['total_tokens']) ?? inputTokens + outputTokens;
      const latencyMs = pickNumber(row, ['latency_ms', 'duration_ms', 'elapsed_ms']);
      const latencySecRaw = pickNumber(row, ['latency_sec', 'duration_sec']);
      const latencySec =
        latencySecRaw !== null
          ? Math.round(latencySecRaw * 100) / 100
          : latencyMs !== null
            ? Math.round((latencyMs / 1000) * 100) / 100
            : 0;
      const occurredRaw =
        pickString(row, ['created_at', 'occurred_at', 'timestamp', 'requested_at']) ??
        new Date().toISOString();

      return {
        id: pickString(row, ['id', 'request_id', 'usage_id']) ?? `vilao-${idx}-${occurredRaw}`,
        occurredAt: occurredRaw,
        model: pickString(row, ['model', 'model_id', 'model_name', 'alias']) ?? 'unknown',
        provider: pickString(row, ['provider', 'provider_name']) ?? 'ViLao AI',
        keyName: pickString(row, ['key_name', 'api_key_name', 'consumer_key_name']),
        inputTokens,
        outputTokens,
        totalTokens,
        cost: pickNumber(row, ['cost', 'total_cost', 'amount', 'charged_amount', 'cost_vnd']),
        currency: pickString(row, ['currency']) ?? 'VND',
        latencySec,
        status: pickString(row, ['status', 'outcome']) ?? 'ok',
      };
    });

    const nextPageToken =
      pickString(raw, ['next_page_token']) ?? pickString(asRecord(raw.data), ['next_page_token']);
    const totalCount =
      pickNumber(raw, ['total_count']) ?? pickNumber(asRecord(raw.data), ['total_count']);

    return { items, nextPageToken, totalCount };
  }

  async listSubscribedOrMarketplaceModels(opts?: {
    bypassCache?: boolean;
  }): Promise<VilaoMarketplaceModel[]> {
    const keyId = this.getConfiguredKeyId();
    const collected = new Map<string, VilaoMarketplaceModel>();

    if (keyId) {
      try {
        const subRaw = await this.getJson(
          `/api/v2/llm/keys/${encodeURIComponent(keyId)}/subscriptions`,
          opts,
        );
        for (const row of extractArray(subRaw.data)) {
          const model = pickString(row, ['alias', 'model_id', 'model', 'model_name']);
          if (!model) continue;
          collected.set(model, {
            model,
            provider: pickString(row, ['provider_name', 'provider']) ?? 'ViLao AI',
            inPerMTok: pickNumber(row, ['input_price', 'price_in', 'in_per_mtok']),
            outPerMTok: pickNumber(row, ['output_price', 'price_out', 'out_per_mtok']),
          });
        }
      } catch (err) {
        this.logger.warn(`Không đọc được subscriptions từ ViLao AI: ${(err as Error).message}`);
      }
    }

    try {
      const mktRaw = await this.getJson('/api/v2/llm/marketplace/models', opts);
      for (const row of extractArray(mktRaw.data)) {
        const model = pickString(row, ['model_id', 'model', 'id', 'name']);
        if (!model) continue;
        const existing = collected.get(model);
        const inPrice = pickNumber(row, [
          'input_price_per_million',
          'input_price',
          'price_in',
          'in_per_mtok',
        ]);
        const outPrice = pickNumber(row, [
          'output_price_per_million',
          'output_price',
          'price_out',
          'out_per_mtok',
        ]);
        if (existing) {
          existing.inPerMTok ??= inPrice;
          existing.outPerMTok ??= outPrice;
        } else if (!keyId) {
          collected.set(model, {
            model,
            provider: pickString(row, ['provider_name', 'provider']) ?? 'ViLao AI',
            inPerMTok: inPrice,
            outPerMTok: outPrice,
          });
        }
      }
    } catch (err) {
      this.logger.warn(`Không đọc được marketplace models từ ViLao AI: ${(err as Error).message}`);
    }

    return [...collected.values()];
  }

  async getMonitorHealth(opts?: {
    bypassCache?: boolean;
  }): Promise<Map<string, 'closed' | 'open' | 'probing'>> {
    const map = new Map<string, 'closed' | 'open' | 'probing'>();
    try {
      const raw = await this.getJson('/api/v2/llm/monitor', opts);
      for (const row of extractArray(raw.data)) {
        const model = pickString(row, ['model', 'model_id', 'alias', 'name']);
        if (!model) continue;
        const status = (pickString(row, ['status', 'health', 'state']) ?? '').toLowerCase();
        if (status.includes('down') || status.includes('open') || status.includes('unhealthy')) {
          map.set(model, 'open');
        } else if (status.includes('degrad') || status.includes('prob') || status.includes('warn')) {
          map.set(model, 'probing');
        } else {
          map.set(model, 'closed');
        }
      }
    } catch (err) {
      this.logger.warn(`Không đọc được trạng thái monitor từ ViLao AI: ${(err as Error).message}`);
    }
    return map;
  }

  private async getJson(path: string, opts?: { bypassCache?: boolean }): Promise<UnknownRecord> {
    const token = this.getToken();
    if (!token) {
      throw new VilaoApiError(401, 'auth/missing-token', 'Chưa cấu hình VILAO_PAT_TOKEN.');
    }

    const cacheKey = `${this.getBaseUrl()}${path}`;
    const now = Date.now();
    if (!opts?.bypassCache) {
      const cached = this.cache.get(cacheKey);
      if (cached && cached.expiresAt > now) {
        return cached.value as UnknownRecord;
      }
    }

    const existingPromise = this.inflight.get(cacheKey);
    if (existingPromise) {
      return (await existingPromise) as UnknownRecord;
    }

    const promise = (async () => {
      const res = await fetch(cacheKey, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(10_000),
      });

      let body: UnknownRecord = {};
      try {
        const parsed = await res.json();
        body = asRecord(parsed) ?? {};
      } catch {
        body = {};
      }

      if (!res.ok) {
        const errObj = asRecord(body.error);
        const code =
          pickString(errObj, ['code']) ?? pickString(body, ['error_code']) ?? `http/${res.status}`;
        const message =
          pickString(errObj, ['message']) ??
          pickString(body, ['message']) ??
          `ViLao AI trả về HTTP ${res.status}`;
        const requestId = pickString(body, ['request_id']) ?? undefined;
        const retryHeader = res.headers.get('retry-after');
        const retryAfterSec =
          retryHeader && Number.isFinite(Number(retryHeader)) ? Number(retryHeader) : undefined;
        throw new VilaoApiError(res.status, code, message, requestId, retryAfterSec);
      }

      this.cache.set(cacheKey, {
        value: body,
        expiresAt: Date.now() + this.getCacheTtlMs(),
      });
      return body;
    })();

    this.inflight.set(cacheKey, promise);
    try {
      return await promise;
    } finally {
      this.inflight.delete(cacheKey);
    }
  }
}
