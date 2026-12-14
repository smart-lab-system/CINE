import {
  buildChatCompletionsBody,
  isDeepSeekBaseUrl,
  OpenAITierConfig,
  postChatJson,
  postChatText,
} from './openai-chat';
import { classifyProviderFailure } from './provider-failure';

const CONFIG: OpenAITierConfig = { tier: 'tầng 1 (m)', baseUrl: 'https://example.test/v1', model: 'm', apiKey: 'k' };
const DEEPSEEK: OpenAITierConfig = {
  tier: 'tầng 1 (deepseek-flash)',
  baseUrl: 'https://api.deepseek.com',
  model: 'deepseek-flash',
  apiKey: 'sk-deepseek',
};
const fetchMock = jest.fn();
const reply = (content: string | undefined, finish = 'stop') => ({
  ok: true,
  status: 200,
  text: async () =>
    JSON.stringify({
      choices: [{ finish_reason: finish, message: { content } }],
      usage: { prompt_tokens: 11, completion_tokens: 7 },
    }),
});

describe('isDeepSeekBaseUrl / buildChatCompletionsBody', () => {
  it('nhận diện host DeepSeek chính thức', () => {
    expect(isDeepSeekBaseUrl('https://api.deepseek.com')).toBe(true);
    expect(isDeepSeekBaseUrl('https://api.deepseek.com/')).toBe(true);
    expect(isDeepSeekBaseUrl('https://example.test/v1')).toBe(false);
  });

  it('DeepSeek: json_object + thinking enabled + reasoning_effort high, không temperature', () => {
    const body = buildChatCompletionsBody(DEEPSEEK, {
      messages: [{ role: 'user', content: 'u' }],
      schemaName: 'grading',
      schema: { type: 'object' },
      maxTokens: 16000,
    });
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.thinking).toEqual({ type: 'enabled' });
    expect(body.reasoning_effort).toBe('high');
    expect(body).not.toHaveProperty('temperature');
    expect(body).not.toHaveProperty('json_schema');
  });

  it('gateway khác: giữ json_schema strict', () => {
    const body = buildChatCompletionsBody(CONFIG, {
      messages: [{ role: 'user', content: 'u' }],
      schemaName: 'grading',
      schema: { type: 'object' },
      maxTokens: 100,
    });
    expect(body.response_format).toEqual({
      type: 'json_schema',
      json_schema: { name: 'grading', strict: true, schema: { type: 'object' } },
    });
    expect(body).not.toHaveProperty('thinking');
  });
});

describe('postChatText', () => {
  beforeAll(() => {
    global.fetch = fetchMock as unknown as typeof fetch;
  });
  beforeEach(() => fetchMock.mockReset());

  const request = {
    system: 'hệ thống',
    messages: [
      { role: 'user' as const, content: 'lượt 1' },
      { role: 'assistant' as const, content: '{"action":"call"}' },
      { role: 'user' as const, content: 'kết quả' },
    ],
    schemaName: 's',
    schema: { type: 'object' },
    maxTokens: 100,
  };

  it('gửi system trước, rồi đúng thứ tự các lượt, kèm json_schema strict', async () => {
    fetchMock.mockResolvedValue(reply('{"a":1}'));
    await postChatText(CONFIG, request);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.messages.map((m: { role: string }) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(body.response_format.json_schema.strict).toBe(true);
  });

  it('DeepSeek: gửi json_object + thinking, không json_schema', async () => {
    fetchMock.mockResolvedValue(reply('{"a":1}'));
    await postChatText(DEEPSEEK, request);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.thinking).toEqual({ type: 'enabled' });
    expect(body.reasoning_effort).toBe('high');
    expect(body).not.toHaveProperty('temperature');
  });

  it('content chỉ khoảng trắng → bad_output (DeepSeek json_object thay output hỏng bằng space)', async () => {
    fetchMock.mockResolvedValue(reply('   '));
    await expect(postChatText(CONFIG, request)).rejects.toMatchObject({ badOutput: true });
  });

  it('trả VĂN BẢN THÔ, không parse — bộ đọc của vòng lặp tự cắt suy luận (T-PARSE)', async () => {
    fetchMock.mockResolvedValue(reply('<think>x</think>{"a":1}'));
    const r = await postChatText(CONFIG, request);
    expect(r.content).toBe('<think>x</think>{"a":1}');
    expect(r.usage).toEqual({ inputTokens: 11, outputTokens: 7, cacheReadTokens: 0, cacheCreationTokens: 0 });
  });

  it('cắt cụt (finish_reason=length) → bad_output, như postChatJson', async () => {
    fetchMock.mockResolvedValue(reply('{"a"', 'length'));
    await expect(postChatText(CONFIG, request)).rejects.toMatchObject({ badOutput: true });
  });

  it('review M1 — lượt hỏng vì cắt cụt vẫn mang usage: token đã tiêu là đã tiêu', async () => {
    fetchMock.mockResolvedValue(reply('{"a"', 'length'));
    await expect(postChatText(CONFIG, request)).rejects.toMatchObject({
      badOutput: true,
      usage: { inputTokens: 11, outputTokens: 7 },
    });
  });

  it('HTTP 403 → phân loại tier_dead', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 403, text: async () => '{}' });
    const error = await postChatText(CONFIG, request).catch((e) => e);
    expect(classifyProviderFailure(error)).toBe('tier_dead');
  });

  it('postChatJson không đổi hành vi: vẫn parse JSON và báo "không phải JSON hợp lệ"', async () => {
    fetchMock.mockResolvedValue(reply('không phải json'));
    await expect(
      postChatJson(CONFIG, { system: 's', user: 'u', schemaName: 's', schema: {}, maxTokens: 1 }),
    ).rejects.toThrow(/output không phải JSON hợp lệ/);
  });
});
