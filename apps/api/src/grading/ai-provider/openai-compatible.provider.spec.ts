import {
  APPROACH_KEY_PLACEHOLDER,
  GRADER_OUTPUT_EXAMPLE,
  GRADER_OUTPUT_EXAMPLE_QS,
  GRADER_PLACEHOLDERS,
  OpenAICompatibleProvider,
  OpenAICompatibleConfig,
  maxTokensFor,
} from './openai-compatible.provider';

/** Mọi tên trường của một JSON schema, đi qua properties / items / anyOf. */
function propertyNames(schema: unknown): string[] {
  const out = new Set<string>();
  const walk = (s: unknown) => {
    if (!s || typeof s !== 'object') return;
    const o = s as { properties?: Record<string, unknown>; items?: unknown; anyOf?: unknown[] };
    for (const [k, v] of Object.entries(o.properties ?? {})) {
      out.add(k);
      walk(v);
    }
    walk(o.items);
    for (const a of o.anyOf ?? []) walk(a);
  };
  walk(schema);
  return [...out];
}
import { AUTO_APPROVE_CONFIDENCE } from '../grading.types';
import { GradingRequest } from './ai-grading-provider';
import { FallbackGradingProvider } from './fallback-grading.provider';
import { KeywordGradingProvider } from './keyword-grading.provider';
import { classifyProviderFailure } from './provider-failure';

const CONFIG: OpenAICompatibleConfig = {
  tier: 'tầng 1 (qwen3.8-flash)',
  baseUrl: 'https://example.test/v1',
  model: 'qwen3.8-flash',
  apiKey: 'sk-giả-định',
  ceiling: 0.5,
};

const REQUEST: GradingRequest = {
  studentMssv: '2011060001',
  content: 'Thuật toán sắp xếp nổi bọt so sánh từng cặp phần tử kề nhau.',
  deliverableType: 'document',
  criteria: [{ id: 'c1', description: 'Trình bày thuật toán', maxPoints: 10 }],
};

const QS_REQUEST: GradingRequest = {
  ...REQUEST,
  qsApproaches: [
    { key: 'bubble', name: 'Nổi bọt' },
    { key: 'merge', name: 'Trộn' },
  ],
};

const fetchMock = jest.fn();

function ok(body: Record<string, unknown>) {
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify(body),
  };
}

function okGrading(overrides: Record<string, unknown> = {}) {
  return ok({
    choices: [
      {
        finish_reason: 'stop',
        message: {
          content: JSON.stringify({
            criterionResults: [
              { criterionId: 'c1', verdict: 'met', evidence: 'so sánh từng cặp phần tử' },
            ],
          }),
        },
      },
    ],
    usage: {
      prompt_tokens: 900,
      completion_tokens: 200,
      prompt_tokens_details: { cached_tokens: 0 },
    },
    ...overrides,
  });
}

/** Câu trả lời của một lượt chấm QS; `undefined` thì trường không có mặt trong JSON. */
function okQsGrading(selectedApproachKey: unknown) {
  return ok({
    choices: [
      {
        finish_reason: 'stop',
        message: {
          content: JSON.stringify({
            criterionResults: [{ criterionId: 'c1', verdict: 'met', evidence: 'so sánh từng cặp phần tử' }],
            selectedApproachKey,
          }),
        },
      },
    ],
    usage: {},
  });
}

describe('OpenAICompatibleProvider', () => {
  beforeAll(() => {
    global.fetch = fetchMock as unknown as typeof fetch;
  });
  beforeEach(() => fetchMock.mockReset());

  it('gửi response_format json_schema strict — thứ ĐÃ ĐO là có hiệu lực', async () => {
    // Đây là lý do file này tồn tại thay vì dùng lại ClaudeGradingProvider
    // qua shim Anthropic của cùng gateway: shim đó NHẬN `output_config`
    // rồi BỎ QUA (đo 2026-09-15, prompt thù địch trả về văn xuôi), còn
    // đường này thì ép thật.
    fetchMock.mockResolvedValue(okGrading());

    await new OpenAICompatibleProvider(CONFIG).grade(REQUEST);

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.response_format.type).toBe('json_schema');
    expect(body.response_format.json_schema.strict).toBe(true);
  });

  it('DeepSeek: json_object + thinking high, max_tokens 16000 như Claude grader', async () => {
    fetchMock.mockResolvedValue(okGrading());
    const deepseek: OpenAICompatibleConfig = {
      ...CONFIG,
      tier: 'tầng 1 (deepseek-flash)',
      baseUrl: 'https://api.deepseek.com',
      model: 'deepseek-flash',
    };

    await new OpenAICompatibleProvider(deepseek).grade(REQUEST);

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.thinking).toEqual({ type: 'enabled' });
    expect(body.reasoning_effort).toBe('high');
    expect(body.max_tokens).toBe(16_000);
    expect(body).not.toHaveProperty('temperature');
  });

  it('khuôn JSON nằm NGAY trong system prompt — gateway không ép json_schema cho mọi route (đo 2026-09-25)', async () => {
    // Route cnb/… và spd/… nhận response_format rồi bỏ qua: model tự đặt {criteria|grading|…}.
    // Prompt phải tự nói đủ khuôn; zod vẫn là người gác cổng.
    fetchMock.mockResolvedValue(okGrading());
    await new OpenAICompatibleProvider(CONFIG).grade(REQUEST);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    const system: string = body.messages[0].content;
    // selectedApproachKey chỉ bắt buộc khi QS; schema vẫn khai property nhưng
    // system prompt non-QS không nhắc — đừng đòi nó ở đây.
    for (const name of propertyNames(body.response_format.json_schema.schema).filter(
      (n) => n !== 'selectedApproachKey',
    )) {
      expect(system).toContain(`"${name}"`);
    }
    for (const verdict of ['met', 'partially_met', 'not_met']) expect(system).toContain(verdict);
    expect(system).toContain(GRADER_OUTPUT_EXAMPLE);
  });

  it('ngoài QS: schema và prompt đều không có selectedApproachKey', async () => {
    fetchMock.mockResolvedValue(okGrading());
    await new OpenAICompatibleProvider(CONFIG).grade(REQUEST);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(propertyNames(body.response_format.json_schema.schema)).not.toContain('selectedApproachKey');
    expect(body.response_format.json_schema.schema.required).not.toContain('selectedApproachKey');
    expect(body.messages[0].content).not.toContain('selectedApproachKey');
  });

  it('rubric QS: schema đòi selectedApproachKey thì prompt cũng nói trường đó và mẫu có nó', async () => {
    // Gateway không ép json_schema cho mọi route, nên model chỉ biết trường này qua prompt.
    fetchMock.mockResolvedValue(okQsGrading('bubble'));
    await new OpenAICompatibleProvider(CONFIG).grade(QS_REQUEST);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    const schema = body.response_format.json_schema.schema;
    const system: string = body.messages[0].content;
    expect(schema.required).toContain('selectedApproachKey');
    for (const name of propertyNames(schema)) expect(system).toContain(`"${name}"`);
    expect(system).toContain(GRADER_OUTPUT_EXAMPLE_QS);
    expect(system).not.toContain(GRADER_OUTPUT_EXAMPLE);
  });

  it('rubric QS: khoá cách giải model trả về đi tới kết quả', async () => {
    fetchMock.mockResolvedValue(
      ok({
        choices: [
          {
            finish_reason: 'stop',
            message: {
              content: JSON.stringify({
                criterionResults: [{ criterionId: 'c1', verdict: 'met', evidence: 'so sánh từng cặp phần tử' }],
                selectedApproachKey: 'bubble',
              }),
            },
          },
        ],
        usage: {},
      }),
    );
    const outcome = await new OpenAICompatibleProvider(CONFIG).grade(QS_REQUEST);
    expect(outcome.selectedApproachKey).toBe('bubble');
  });

  it('rubric QS: chép chỗ giữ chỗ của khoá cách giải → output hỏng, không thành một cách giải tên "<key của cách giải>"', async () => {
    fetchMock.mockResolvedValue(
      ok({
        choices: [
          {
            finish_reason: 'stop',
            message: {
              content: JSON.stringify({
                criterionResults: [{ criterionId: 'c1', verdict: 'met', evidence: 'so sánh' }],
                selectedApproachKey: APPROACH_KEY_PLACEHOLDER,
              }),
            },
          },
        ],
        usage: {},
      }),
    );
    const error = await new OpenAICompatibleProvider(CONFIG).grade(QS_REQUEST).catch((e: unknown) => e);
    expect(classifyProviderFailure(error)).toBe('bad_output');
    expect(String((error as Error).message)).toMatch(/chép nguyên chỗ giữ chỗ/);
  });

  it.each([
    ['thiếu hẳn', undefined, 'thiếu trường'],
    ['null', null, 'thiếu trường'],
    ['chuỗi rỗng', '', 'trường rỗng'],
    ['toàn khoảng trắng', '   ', 'trường rỗng'],
    ['khoá không có trong rubric', 'quick', 'khoá không có trong rubric'],
  ])('rubric QS: khoá cách giải %s → output hỏng, không để resolver lặng lẽ chọn max-earned', async (_label, key, why) => {
    fetchMock.mockResolvedValue(okQsGrading(key));
    const error = await new OpenAICompatibleProvider(CONFIG).grade(QS_REQUEST).catch((e: unknown) => e);
    expect(classifyProviderFailure(error)).toBe('bad_output');
    const message = String((error as Error).message);
    expect(message).toMatch(/không chọn một cách giải có trong rubric/);
    expect(message).toContain(`(${why})`);
    // Giá trị model trả về có thể là đoạn bài làm: không được vào message (đi vào log của chuỗi bậc).
    if (typeof key === 'string' && key.trim()) expect(message).not.toContain(key);
  });

  it('rubric QS: khoá có khoảng trắng bao quanh vẫn nhận, và trả về bản đã trim', async () => {
    fetchMock.mockResolvedValue(okQsGrading('  bubble '));
    const outcome = await new OpenAICompatibleProvider(CONFIG).grade(QS_REQUEST);
    expect(outcome.selectedApproachKey).toBe('bubble');
  });

  it('ngoài QS: không có selectedApproachKey vẫn là một lượt chấm bình thường', async () => {
    fetchMock.mockResolvedValue(okGrading());
    const outcome = await new OpenAICompatibleProvider(CONFIG).grade(REQUEST);
    expect(outcome.selectedApproachKey).toBeNull();
  });

  it('rubric QS: model bỏ khoá ở MỌI bậc AI → thử lại từng bậc, KHÔNG rơi xuống sàn keyword: lỗi không-thử-lại cho giảng viên chấm tay', async () => {
    fetchMock.mockResolvedValue(okQsGrading(undefined));
    const floor = new KeywordGradingProvider();
    const floorGrade = jest.spyOn(floor, 'grade');
    const chain = new FallbackGradingProvider([
      { provider: new OpenAICompatibleProvider(CONFIG), label: 'bậc 1' },
      { provider: new OpenAICompatibleProvider({ ...CONFIG, tier: 'tầng 2 (b)', model: 'b' }), label: 'bậc 2' },
      { provider: floor, label: 'sàn', skipForQs: true },
    ]);

    const error = await chain.grade(QS_REQUEST).catch((e: unknown) => e);

    expect(fetchMock).toHaveBeenCalledTimes(4); // mỗi bậc AI: một lượt + một lượt thử lại
    expect(floorGrade).not.toHaveBeenCalled();
    expect(error).toMatchObject({ unrecoverable: true });
    expect(String((error as Error).message)).toContain('output không dùng được');
  });

  it('ngoài QS: hết bậc AI vẫn rơi xuống sàn keyword như trước', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 403,
      text: async () => JSON.stringify({ error: { code: 'access_denied', message: 'hết tiền' } }),
    });
    const chain = new FallbackGradingProvider([
      { provider: new OpenAICompatibleProvider(CONFIG), label: 'bậc 1' },
      { provider: new KeywordGradingProvider(), label: 'sàn', skipForQs: true },
    ]);

    const outcome = await chain.grade(REQUEST);

    expect(outcome.modelUsed).toBe('keyword-match@1');
    // Sàn không bao giờ đủ trần để tự duyệt.
    expect(outcome.confidenceCeiling).toBeLessThan(AUTO_APPROVE_CONFIDENCE);
  });

  it('mẫu QS: thay chỗ giữ chỗ rồi parse được, và tên trường của mẫu đúng bằng tên trường của schema QS', async () => {
    // So với CHÍNH schema, không so với hằng của mẫu: gõ sai một tên trường trong mẫu thì test này đỏ.
    let filled = GRADER_OUTPUT_EXAMPLE_QS;
    for (const p of GRADER_PLACEHOLDERS) filled = filled.split(p).join('c1');
    filled = filled.split(APPROACH_KEY_PLACEHOLDER).join('bubble');
    fetchMock.mockResolvedValue(ok({ choices: [{ finish_reason: 'stop', message: { content: filled } }], usage: {} }));
    const outcome = await new OpenAICompatibleProvider(CONFIG).grade(QS_REQUEST);
    expect(outcome.selectedApproachKey).toBe('bubble');
    expect(outcome.criterionResults.map((r) => r.verdict)).toEqual(['met', 'not_met']);

    const schema = JSON.parse(fetchMock.mock.calls[0][1].body).response_format.json_schema.schema;
    const example = JSON.parse(filled);
    expect(Object.keys(example).sort()).toEqual(Object.keys(schema.properties).sort());
    expect(Object.keys(example.criterionResults[0]).sort()).toEqual(
      Object.keys(schema.properties.criterionResults.items.properties).sort(),
    );
  });

  it('mẫu có khung hợp lệ, gồm cả một tiêu chí not_met với evidence rỗng — không nghiêng về "met"', async () => {
    let filled = GRADER_OUTPUT_EXAMPLE;
    for (const p of GRADER_PLACEHOLDERS) filled = filled.split(p).join('c1');
    fetchMock.mockResolvedValue(ok({ choices: [{ finish_reason: 'stop', message: { content: filled } }], usage: {} }));
    const outcome = await new OpenAICompatibleProvider(CONFIG).grade(REQUEST);
    expect(outcome.criterionResults.map((r) => r.verdict)).toEqual(['met', 'not_met']);
    expect(GRADER_OUTPUT_EXAMPLE).toContain('"verdict":"not_met","evidence":""');
  });

  it('review — chép placeholder của mẫu → output hỏng (thử lại / sang bậc), KHÔNG thành một lượt 0 điểm hay điểm cao oan', async () => {
    for (const content of [
      GRADER_OUTPUT_EXAMPLE,
      JSON.stringify({ criterionResults: [{ criterionId: 'c1', verdict: 'met', evidence: GRADER_PLACEHOLDERS[GRADER_PLACEHOLDERS.length - 1] }] }),
      JSON.stringify({ criterionResults: [{ criterionId: GRADER_PLACEHOLDERS[0], verdict: 'met', evidence: 'so sánh' }] }),
    ]) {
      fetchMock.mockResolvedValue(ok({ choices: [{ finish_reason: 'stop', message: { content } }], usage: {} }));
      const error = await new OpenAICompatibleProvider(CONFIG).grade(REQUEST).catch((e: unknown) => e);
      expect(classifyProviderFailure(error)).toBe('bad_output');
      expect(String((error as Error).message)).toMatch(/chép nguyên chỗ giữ chỗ/);
    }
  });

  it('schema KHÔNG cho model trả về bất kỳ con số nào', async () => {
    fetchMock.mockResolvedValue(okGrading());

    await new OpenAICompatibleProvider(CONFIG).grade(REQUEST);

    const schema = JSON.stringify(
      JSON.parse(fetchMock.mock.calls[0][1].body).response_format.json_schema.schema,
    );
    expect(schema).not.toContain('points');
    expect(schema).not.toContain('totalScore');
    expect(schema).not.toContain('confidence');
  });

  it('điểm luôn 0 ở tầng provider — server tính lại từ verdict', async () => {
    fetchMock.mockResolvedValue(okGrading());

    const out = await new OpenAICompatibleProvider(CONFIG).grade(REQUEST);

    expect(out.criterionResults[0].points).toBe(0);
    expect(out.totalScore).toBe(0);
    // Phán đoán thì GIỮ NGUYÊN — đó là phần model được quyết.
    expect(out.criterionResults[0].verdict).toBe('met');
  });

  it('finish_reason=length → lỗi ĐƯỢC ĐÁNH DẤU là output hỏng', async () => {
    // Phải phân biệt "bị cắt cụt" với "trả JSON hỏng": cắt cụt thường là
    // ngẫu nhiên nên thử lại hay ăn, còn hỏng schema thì nghi ngờ cả bậc.
    // Gộp hai thứ này lại là mất khả năng chọn đúng cách xử lý.
    fetchMock.mockResolvedValue(
      ok({ choices: [{ finish_reason: 'length', message: { content: '{"criterionRes' } }] }),
    );

    const caught = await new OpenAICompatibleProvider(CONFIG)
      .grade(REQUEST)
      .catch((e: unknown) => e);

    expect(classifyProviderFailure(caught)).toBe('bad_output');
    expect((caught as Error).message).toMatch(/cắt cụt/);
  });

  it('JSON hỏng → output hỏng, và KHÔNG nêu nội dung trả về', async () => {
    // Message này đi vào `failedReason` trong Redis; nội dung model trả về
    // chứa dẫn chứng trích từ bài làm của sinh viên.
    const essay = 'bài làm bí mật của em MSSV 2011060123';
    fetchMock.mockResolvedValue(
      ok({ choices: [{ finish_reason: 'stop', message: { content: essay } }] }),
    );

    const caught = (await new OpenAICompatibleProvider(CONFIG)
      .grade(REQUEST)
      .catch((e: unknown) => e)) as Error;

    expect(classifyProviderFailure(caught)).toBe('bad_output');
    expect(caught.message).not.toContain(essay);
  });

  it('HTTP lỗi giữ nguyên status VÀ code để phân loại được', async () => {
    // Không có `code` thì `insufficient_user_quota` (400) đọc y hệt một
    // lỗi tham số của chính ta, và bậc chết sẽ không bao giờ được nhận ra.
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      text: async () =>
        JSON.stringify({ error: { code: 'insufficient_user_quota', message: 'hết quota' } }),
    });

    const caught = await new OpenAICompatibleProvider(CONFIG)
      .grade(REQUEST)
      .catch((e: unknown) => e);

    expect(classifyProviderFailure(caught)).toBe('tier_dead');
    expect((caught as { status?: number }).status).toBe(400);
  });

  it('body lỗi KHÔNG phải JSON thì không ghép vào message', async () => {
    // Với 4xx, body có thể là request của chính ta dội lại — tức chứa bài
    // làm của sinh viên.
    const essay = 'bài làm bí mật của em';
    fetchMock.mockResolvedValue({ ok: false, status: 413, text: async () => essay });

    const caught = (await new OpenAICompatibleProvider(CONFIG)
      .grade(REQUEST)
      .catch((e: unknown) => e)) as Error;

    expect(caught.message).not.toContain(essay);
    expect(caught.message).toMatch(/413/);
  });

  it('contextUsed nói SỰ THẬT: giao thức này không gửi được PDF', async () => {
    // Lỗ suy giảm âm thầm: giảng viên đã upload đề bài, `grading-readiness`
    // báo "mức 3", nhưng bậc này không đọc được PDF nên bài thực tế chấm ở
    // mức "chỉ có rubric". Không khai ra thì cả giảng viên lẫn calibration
    // đều bị nói dối.
    fetchMock.mockResolvedValue(okGrading());

    const out = await new OpenAICompatibleProvider(CONFIG).grade({
      ...REQUEST,
      reference: { questionPdf: Buffer.from('%PDF-1.4'), modelAnswerPdf: Buffer.from('%PDF-1.4') },
    });

    expect(out.contextUsed).toEqual({ question: false, modelAnswer: false });
  });

  it('ghi chú của giảng viên LÀ văn bản nên vẫn đi qua được', async () => {
    // Phân biệt quan trọng: chỉ PDF là không gửi được, không phải toàn bộ
    // tài liệu tham chiếu.
    fetchMock.mockResolvedValue(okGrading());

    const out = await new OpenAICompatibleProvider(CONFIG).grade({
      ...REQUEST,
      reference: { modelAnswerNote: 'đáp án: dùng cây phân đoạn' },
    });

    expect(out.contextUsed).toEqual({ question: false, modelAnswer: true });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(JSON.stringify(body.messages)).toContain('dùng cây phân đoạn');
  });

  it('đề đã trích chữ (docx/txt) đi vào prompt và contextUsed.question = true', async () => {
    fetchMock.mockResolvedValue(okGrading());

    const out = await new OpenAICompatibleProvider(CONFIG).grade({
      ...REQUEST,
      reference: { questionText: 'Viết hàm sắp xếp mảng.' },
    });

    expect(out.contextUsed).toEqual({ question: true, modelAnswer: false });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(JSON.stringify(body.messages)).toContain('<exam_question>');
    expect(JSON.stringify(body.messages)).toContain('sắp xếp mảng');
  });

  it('bài làm được bọc vỏ chống injection như mọi provider khác', async () => {
    fetchMock.mockResolvedValue(okGrading());

    await new OpenAICompatibleProvider(CONFIG).grade(REQUEST);

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(JSON.stringify(body.messages)).toContain('BEGIN SUBMISSION');
  });

  it('usage đọc cached_tokens từ prompt_tokens_details', async () => {
    // Đo được hiện tại là 0 (không có caching), nhưng đọc nó vẫn đúng hơn
    // là ghi cứng 0 rồi không bao giờ biết khi nào nhà cung cấp bật.
    fetchMock.mockResolvedValue(
      okGrading({
        usage: {
          prompt_tokens: 900,
          completion_tokens: 200,
          prompt_tokens_details: { cached_tokens: 700 },
        },
      }),
    );

    const out = await new OpenAICompatibleProvider(CONFIG).grade(REQUEST);

    expect(out.usage).toEqual({
      inputTokens: 900,
      outputTokens: 200,
      cacheReadTokens: 700,
      cacheCreationTokens: 0,
    });
  });

  it('trần tin cậy lấy từ cấu hình, không ghi cứng', async () => {
    fetchMock.mockResolvedValue(okGrading());

    const out = await new OpenAICompatibleProvider({ ...CONFIG, ceiling: 0.3 }).grade(REQUEST);

    expect(out.confidenceCeiling).toBe(0.3);
  });
});

describe('maxTokensFor', () => {
  it('tăng theo SỐ TIÊU CHÍ, không theo độ dài bài làm', () => {
    // Output là một mảng một phần tử mỗi tiêu chí, nên đó mới là thứ
    // quyết định ngân sách. Một con số cứng sẽ hoặc phí với rubric 3 tiêu
    // chí, hoặc cụt với rubric 20.
    const three = maxTokensFor(Array(3).fill({ id: 'c', description: 'd', maxPoints: 1 }));
    const twenty = maxTokensFor(Array(20).fill({ id: 'c', description: 'd', maxPoints: 1 }));
    expect(twenty).toBeGreaterThan(three);
  });

  it('có trần trên — không gửi một con số vô hạn', () => {
    const huge = maxTokensFor(Array(500).fill({ id: 'c', description: 'd', maxPoints: 1 }));
    expect(huge).toBeLessThanOrEqual(16000);
  });

  it('rubric rỗng vẫn có ngân sách dùng được', () => {
    expect(maxTokensFor([])).toBeGreaterThan(0);
  });
});
