import { FallbackGradingProvider } from './fallback-grading.provider';
import { AIGradingProvider, GradingOutcome, GradingRequest } from './ai-grading-provider';
import { badOutputError, httpProviderError } from './provider-failure';

const REQUEST: GradingRequest = {
  studentMssv: '2011060001',
  content: 'bài làm',
  deliverableType: 'document',
  criteria: [{ id: 'c1', description: 'Tiêu chí 1', maxPoints: 10 }],
};

const QS_REQUEST: GradingRequest = { ...REQUEST, qsApproaches: [{ key: 'bubble', name: 'Nổi bọt' }] };

function outcome(modelUsed: string, ceiling = 1): GradingOutcome {
  return {
    modelUsed,
    criterionResults: [],
    totalScore: 0,
    confidenceCeiling: ceiling,
    usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheCreationTokens: 0 },
    contextUsed: { question: false, modelAnswer: false },
  };
}

/** Provider giả: trả lần lượt những gì được nạp sẵn (giá trị hoặc lỗi). */
function stub(name: string, script: (GradingOutcome | Error)[]): AIGradingProvider & {
  calls: number;
} {
  let i = 0;
  return {
    name,
    calls: 0,
    async grade(this: { calls: number }): Promise<GradingOutcome> {
      this.calls++;
      const next = script[Math.min(i, script.length - 1)];
      i++;
      if (next instanceof Error) throw next;
      return next;
    },
  } as AIGradingProvider & { calls: number };
}

describe('FallbackGradingProvider', () => {
  it('bậc đầu chạy được thì không ai gọi bậc sau', () => {
    const top = stub('top', [outcome('top')]);
    const bottom = stub('bottom', [outcome('bottom')]);
    const chain = new FallbackGradingProvider([
      { provider: top, label: 'bậc 1' },
      { provider: bottom, label: 'sàn' },
    ]);

    return chain.grade(REQUEST).then((out) => {
      expect(out.modelUsed).toBe('top');
      expect(bottom.calls).toBe(0);
    });
  });

  it('bậc CHẾT → sang bậc sau, và outcome mang tên bậc ĐÃ TRẢ LỜI', () => {
    // `modelUsed` phải là của bậc thật sự chấm, không phải của chuỗi:
    // một lượt calibration sáu tháng sau hỏi "dòng này do model nào chấm".
    const dead = stub('dead', [httpProviderError(403, 'access_denied', 'hết tiền')]);
    const alive = stub('alive', [outcome('alive', 0.5)]);
    const chain = new FallbackGradingProvider([
      { provider: dead, label: 'bậc 1' },
      { provider: alive, label: 'bậc 2' },
    ]);

    return chain.grade(REQUEST).then((out) => {
      expect(out.modelUsed).toBe('alive');
      // Trần cũng là của bậc đã trả lời — nếu lấy trần của bậc chết thì
      // một bài do model yếu chấm sẽ được quyền tự duyệt.
      expect(out.confidenceCeiling).toBe(0.5);
    });
  });

  it('lỗi TẠM THỜI ném thẳng ra ngoài, KHÔNG rơi bậc', async () => {
    // Ranh giới quan trọng nhất của file này: BullMQ lo retry cùng bậc.
    // Rơi bậc vì một cú 503 thoáng qua là tự hạ chất lượng chấm trong khi
    // bậc trên vẫn khoẻ.
    const flaky = stub('flaky', [httpProviderError(503, undefined, 'tạm nghẽn')]);
    const bottom = stub('bottom', [outcome('bottom')]);
    const chain = new FallbackGradingProvider([
      { provider: flaky, label: 'bậc 1' },
      { provider: bottom, label: 'sàn' },
    ]);

    await expect(chain.grade(REQUEST)).rejects.toMatchObject({ status: 503 });
    expect(bottom.calls).toBe(0);
  });

  it('output hỏng → thử lại CÙNG bậc đúng một lần, rồi mới sang bậc sau', async () => {
    // Cắt cụt phần lớn là ngẫu nhiên nên thử lại hay ăn; nhưng nếu bậc đó
    // không bao giờ trả đúng schema thì retry vô hạn chỉ đốt tiền.
    const broken = stub('broken', [badOutputError('cụt'), badOutputError('cụt')]);
    const bottom = stub('bottom', [outcome('bottom')]);
    const chain = new FallbackGradingProvider([
      { provider: broken, label: 'bậc 1' },
      { provider: bottom, label: 'sàn' },
    ]);

    const out = await chain.grade(REQUEST);

    expect(broken.calls).toBe(2); // gọi đầu + đúng MỘT lần thử lại
    expect(out.modelUsed).toBe('bottom');
  });

  it('output hỏng rồi lần hai ĐƯỢC → không rơi bậc', async () => {
    const flaky = stub('flaky', [badOutputError('cụt'), outcome('flaky')]);
    const bottom = stub('bottom', [outcome('bottom')]);
    const chain = new FallbackGradingProvider([
      { provider: flaky, label: 'bậc 1' },
      { provider: bottom, label: 'sàn' },
    ]);

    const out = await chain.grade(REQUEST);

    expect(out.modelUsed).toBe('flaky');
    expect(bottom.calls).toBe(0);
  });

  describe('rubric QS: bậc sàn đánh dấu skipForQs', () => {
    it('mọi bậc AI chết → KHÔNG rơi xuống sàn: lỗi không-thử-lại, không có status, lý do đọc được', async () => {
      const dead = stub('dead', [httpProviderError(403, 'access_denied', 'hết tiền')]);
      const floor = stub('floor', [outcome('floor', 0.2)]);
      const chain = new FallbackGradingProvider([
        { provider: dead, label: 'bậc 1' },
        { provider: floor, label: 'sàn', skipForQs: true },
      ]);

      const error = await chain.grade(QS_REQUEST).catch((e: unknown) => e);

      expect(floor.calls).toBe(0);
      expect(error).toMatchObject({ name: 'NoTierAvailableError', unrecoverable: true });
      // Có `status` thì processor cắt message thành "HTTP 4xx … (nội dung lỗi bị cắt)" và lý do mất.
      expect((error as { status?: unknown }).status).toBeUndefined();
      expect(String((error as Error).message)).toMatch(
        /các bậc model đã gọi đều không dùng được, và sàn không chọn được cách giải của rubric QS — bài cần giảng viên chấm tay/,
      );
    });

    it('bậc AI trả output hỏng hai lần → cùng kết cục, và message nói đúng loại hỏng', async () => {
      const broken = stub('broken', [badOutputError('cụt'), badOutputError('cụt')]);
      const floor = stub('floor', [outcome('floor', 0.2)]);
      const chain = new FallbackGradingProvider([
        { provider: broken, label: 'bậc 1' },
        { provider: floor, label: 'sàn', skipForQs: true },
      ]);

      const error = await chain.grade(QS_REQUEST).catch((e: unknown) => e);

      expect(broken.calls).toBe(2);
      expect(floor.calls).toBe(0);
      expect(String((error as Error).message)).toContain('output không dùng được');
    });

    it('breaker đang mở và sàn từ chối → vẫn là lỗi này (không gọi ai), message nói không bậc nào được gọi', async () => {
      const dead = stub('dead', [httpProviderError(403, 'access_denied', 'hết tiền')]);
      const floor = stub('floor', [outcome('floor', 0.2)]);
      const chain = new FallbackGradingProvider([
        { provider: dead, label: 'bậc 1' },
        { provider: floor, label: 'sàn', skipForQs: true },
      ]);

      await chain.grade(QS_REQUEST).catch(() => undefined);
      const second = await chain.grade(QS_REQUEST).catch((e: unknown) => e);

      expect(dead.calls).toBe(1);
      expect(floor.calls).toBe(0);
      // Không còn bậc nào để gọi và sàn từ chối: kết thúc ngay (thử lại bằng BullMQ không cứu được).
      expect(second).toMatchObject({ name: 'NoTierAvailableError', unrecoverable: true });
      expect((second as { status?: unknown }).status).toBeUndefined();
      expect(String((second as Error).message)).toContain('không bậc model nào được gọi; 1 bậc đang nghỉ');
    });

    it('bậc 1 đang nghỉ, bậc 2 trả rác → message tách "đã gọi" khỏi "đang nghỉ", không nói "mọi bậc"', async () => {
      const dead = stub('dead', [httpProviderError(403, 'access_denied', 'hết tiền')]);
      const broken = stub('broken', [badOutputError('cụt'), badOutputError('cụt')]);
      const chain = new FallbackGradingProvider([
        { provider: dead, label: 'bậc 1' },
        { provider: broken, label: 'bậc 2' },
        { provider: stub('floor', [outcome('floor', 0.2)]), label: 'sàn', skipForQs: true },
      ]);
      await chain.grade(QS_REQUEST).catch(() => undefined); // bậc 1 chết → breaker mở

      const error = await chain.grade(QS_REQUEST).catch((e: unknown) => e);

      expect(dead.calls).toBe(1);
      const message = String((error as Error).message);
      expect(message).toContain('các bậc model đã gọi đều trả output không dùng được; 1 bậc đang nghỉ');
      expect(message).not.toContain('mọi bậc');
    });

    it('lượt thăm dò đang bay: bài QS khác cũng kết thúc ngay (không có bậc để gọi, không đoán bằng sàn)', async () => {
      let release!: (o: GradingOutcome) => void;
      let calls = 0;
      const tier: AIGradingProvider = {
        name: 'tier',
        async grade() {
          calls++;
          if (calls === 1) throw httpProviderError(403, 'access_denied', 'hết tiền');
          return new Promise<GradingOutcome>((resolve) => {
            release = resolve;
          });
        },
      };
      const chain = new FallbackGradingProvider([
        { provider: tier, label: 'bậc 1' },
        { provider: stub('floor', [outcome('floor', 0.2)]), label: 'sàn', skipForQs: true },
      ]);
      await chain.grade(QS_REQUEST).catch(() => undefined); // mở breaker (tried > 0 → kết thúc, đúng)

      const realNow = Date.now;
      Date.now = () => realNow() + 61_000;
      try {
        const probe = chain.grade(QS_REQUEST); // đồng bộ tới `tier.run`: probing = true
        const other = await chain.grade(QS_REQUEST).catch((e: unknown) => e);

        expect(other).toMatchObject({ name: 'NoTierAvailableError', unrecoverable: true });
        expect(calls).toBe(2); // chỉ lượt thăm dò gọi bậc
        release(outcome('tier'));
        expect((await probe).modelUsed).toBe('tier');
      } finally {
        Date.now = realNow;
      }
    });

    it('thăm dò gặp lỗi TẠM THỜI: ném thẳng như cũ; lần sau trong cửa sổ nguội kết thúc ngay (đánh đổi đã biết)', async () => {
      let calls = 0;
      const tier: AIGradingProvider = {
        name: 'tier',
        async grade() {
          calls++;
          throw calls === 1
            ? httpProviderError(403, 'access_denied', 'hết tiền')
            : httpProviderError(503, undefined, 'tạm nghẽn');
        },
      };
      const chain = new FallbackGradingProvider([
        { provider: tier, label: 'bậc 1' },
        { provider: stub('floor', [outcome('floor', 0.2)]), label: 'sàn', skipForQs: true },
      ]);
      await chain.grade(QS_REQUEST).catch(() => undefined); // mở breaker

      const realNow = Date.now;
      Date.now = () => realNow() + 61_000;
      try {
        const probe = await chain.grade(QS_REQUEST).catch((e: unknown) => e);
        expect(probe).toMatchObject({ status: 503 }); // transient ném thẳng như cũ
        // Breaker vừa được đặt lại (mọi lỗi thăm dò đều đặt lại) nên không bậc nào được gọi.
        const next = await chain.grade(QS_REQUEST).catch((e: unknown) => e);
        expect(next).toMatchObject({ name: 'NoTierAvailableError', unrecoverable: true });
      } finally {
        Date.now = realNow;
      }
    });

    it('bậc 1 hết tiền, bậc 2 trả rác → message nói đúng cả hai, không chỉ lỗi của bậc cuối', async () => {
      const dead = stub('dead', [httpProviderError(403, 'access_denied', 'hết tiền')]);
      const broken = stub('broken', [badOutputError('cụt'), badOutputError('cụt')]);
      const chain = new FallbackGradingProvider([
        { provider: dead, label: 'bậc 1' },
        { provider: broken, label: 'bậc 2' },
        { provider: stub('floor', [outcome('floor', 0.2)]), label: 'sàn', skipForQs: true },
      ]);

      const error = await chain.grade(QS_REQUEST).catch((e: unknown) => e);

      expect(error).toMatchObject({ unrecoverable: true });
      expect(String((error as Error).message)).toContain('không dùng được hoặc trả output không dùng được');
    });

    it('cùng chuỗi, bài KHÔNG phải QS → sàn vẫn chấm (không đổi)', async () => {
      const dead = stub('dead', [httpProviderError(403, 'access_denied', 'hết tiền')]);
      const floor = stub('floor', [outcome('floor', 0.2)]);
      const chain = new FallbackGradingProvider([
        { provider: dead, label: 'bậc 1' },
        { provider: floor, label: 'sàn', skipForQs: true },
      ]);

      const out = await chain.grade(REQUEST);

      expect(out.modelUsed).toBe('floor');
    });

    it('bậc AI chạy được → sàn không liên quan', async () => {
      const top = stub('top', [outcome('top')]);
      const floor = stub('floor', [outcome('floor', 0.2)]);
      const chain = new FallbackGradingProvider([
        { provider: top, label: 'bậc 1' },
        { provider: floor, label: 'sàn', skipForQs: true },
      ]);

      expect((await chain.grade(QS_REQUEST)).modelUsed).toBe('top');
      expect(floor.calls).toBe(0);
    });

    it('lỗi TẠM THỜI vẫn ném thẳng (BullMQ retry), KHÔNG biến thành lỗi không-thử-lại', async () => {
      const flaky = stub('flaky', [httpProviderError(503, undefined, 'tạm nghẽn')]);
      const floor = stub('floor', [outcome('floor', 0.2)]);
      const chain = new FallbackGradingProvider([
        { provider: flaky, label: 'bậc 1' },
        { provider: floor, label: 'sàn', skipForQs: true },
      ]);

      const error = await chain.grade(QS_REQUEST).catch((e: unknown) => e);

      expect(error).toMatchObject({ status: 503 });
      expect((error as { unrecoverable?: unknown }).unrecoverable).toBeUndefined();
    });
  });

  it('breaker: bậc đã chết KHÔNG bị gọi lại ở bài sau', async () => {
    // Một lượt 40 bài không được đâm vào một tài khoản hết tiền 40 lần.
    const dead = stub('dead', [httpProviderError(403, 'access_denied', 'hết tiền')]);
    const bottom = stub('bottom', [outcome('bottom')]);
    const chain = new FallbackGradingProvider([
      { provider: dead, label: 'bậc 1' },
      { provider: bottom, label: 'sàn' },
    ]);

    await chain.grade(REQUEST);
    await chain.grade(REQUEST);
    await chain.grade(REQUEST);

    expect(dead.calls).toBe(1);
    expect(bottom.calls).toBe(3);
  });

  it('output hỏng KHÔNG mở breaker — có thể chỉ hỏng với riêng bài đó', async () => {
    // Đóng cả một bậc vì một bài lạ là phản ứng thái quá: bài sau có thể
    // ngắn hơn và đi qua bình thường.
    const broken = stub('broken', [
      badOutputError('cụt'),
      badOutputError('cụt'),
      outcome('broken'),
    ]);
    const bottom = stub('bottom', [outcome('bottom')]);
    const chain = new FallbackGradingProvider([
      { provider: broken, label: 'bậc 1' },
      { provider: bottom, label: 'sàn' },
    ]);

    await chain.grade(REQUEST); // hỏng 2 lần → xuống sàn
    const second = await chain.grade(REQUEST); // vẫn thử lại bậc 1

    expect(second.modelUsed).toBe('broken');
  });

  it('breaker NỬA-MỞ: hết hạn nguội chỉ cho MỘT bài thăm dò', async () => {
    // Provider là singleton của Nest, worker chạy concurrency 5, và Node
    // xen kẽ ở mỗi `await` — nên không có nửa-mở thì cả 5 job cùng thấy
    // breaker vừa mở và cùng lao vào một nhà cung cấp có thể vẫn đang
    // chết, mỗi 60 giây một lần.
    const dead = stub('dead', [httpProviderError(403, 'access_denied', 'hết tiền')]);
    const bottom = stub('bottom', [outcome('bottom')]);
    const chain = new FallbackGradingProvider([
      { provider: dead, label: 'bậc 1' },
      { provider: bottom, label: 'sàn' },
    ]);

    await chain.grade(REQUEST); // mở breaker
    expect(dead.calls).toBe(1);

    // Tua đồng hồ qua hạn nguội, rồi bắn 3 bài CÙNG LÚC.
    const realNow = Date.now;
    Date.now = () => realNow() + 61_000;
    try {
      await Promise.all([chain.grade(REQUEST), chain.grade(REQUEST), chain.grade(REQUEST)]);
    } finally {
      Date.now = realNow;
    }

    // Đúng MỘT lời gọi thăm dò thêm, không phải ba.
    expect(dead.calls).toBe(2);
  });

  it('thăm dò THÀNH CÔNG thì bậc mở lại cho mọi bài sau', async () => {
    const flaky = stub('flaky', [
      httpProviderError(403, 'access_denied', 'hết tiền'),
      outcome('flaky'),
    ]);
    const bottom = stub('bottom', [outcome('bottom')]);
    const chain = new FallbackGradingProvider([
      { provider: flaky, label: 'bậc 1' },
      { provider: bottom, label: 'sàn' },
    ]);

    await chain.grade(REQUEST); // chết → xuống sàn

    const realNow = Date.now;
    Date.now = () => realNow() + 61_000;
    try {
      expect((await chain.grade(REQUEST)).modelUsed).toBe('flaky'); // thăm dò OK
      expect((await chain.grade(REQUEST)).modelUsed).toBe('flaky'); // đã mở hẳn
    } finally {
      Date.now = realNow;
    }
  });

  it('thăm dò HỎNG không được làm bậc kẹt vĩnh viễn', async () => {
    // Lỗi W1 từ code review 2026-09-15, và nó là lỗi THẬT: cờ `probing`
    // không được nhả ở nhánh lỗi, trong khi `openedAt` vẫn còn — nên
    // `isBreakerOpen` trả `true` mãi mãi và bậc đó chết cho tới khi khởi
    // động lại tiến trình. Nguy hiểm nhất ở chuỗi Advocate, vốn không có
    // bậc sàn đỡ.
    const flaky = stub('flaky', [
      httpProviderError(403, 'access_denied', 'chết'), // mở breaker
      badOutputError('rác'), // thăm dò lần 1 hỏng
      badOutputError('rác'), // ...và lần thử lại cũng hỏng
      outcome('flaky'), // thăm dò lần 2, lần này được
    ]);
    const bottom = stub('bottom', [outcome('bottom')]);
    const chain = new FallbackGradingProvider([
      { provider: flaky, label: 'bậc 1' },
      { provider: bottom, label: 'sàn' },
    ]);

    await chain.grade(REQUEST); // bậc 1 chết → xuống sàn
    const realNow = Date.now;
    try {
      Date.now = () => realNow() + 61_000;
      await chain.grade(REQUEST); // thăm dò lần 1 → hỏng, phải NGỦ LẠI

      // Chu kỳ nguội thứ hai: bậc phải được thử lại, không kẹt.
      Date.now = () => realNow() + 122_000;
      expect((await chain.grade(REQUEST)).modelUsed).toBe('flaky');
    } finally {
      Date.now = realNow;
    }
  });

  it('thăm dò hỏng thì NGỦ LẠI, không thử ngay bài kế tiếp', async () => {
    // Nhả cờ mà không đặt lại `openedAt` sẽ biến breaker thành "thử lại
    // mọi lời gọi" — mất sạch tác dụng của chu kỳ nguội, và một tài khoản
    // hết tiền lại bị đâm vào 40 lần một lượt chấm.
    const dead = stub('dead', [
      httpProviderError(403, 'access_denied', 'chết'),
      badOutputError('rác'),
      badOutputError('rác'),
    ]);
    const bottom = stub('bottom', [outcome('bottom')]);
    const chain = new FallbackGradingProvider([
      { provider: dead, label: 'bậc 1' },
      { provider: bottom, label: 'sàn' },
    ]);

    await chain.grade(REQUEST);
    const realNow = Date.now;
    try {
      Date.now = () => realNow() + 61_000;
      await chain.grade(REQUEST); // thăm dò (2 lời gọi: đầu + thử lại)
      const afterProbe = dead.calls;

      await chain.grade(REQUEST); // NGAY sau đó — phải bị breaker chặn
      expect(dead.calls).toBe(afterProbe);
    } finally {
      Date.now = realNow;
    }
  });

  it('lỗi 422 KHÔNG mang cờ badOutput vẫn là transient — hợp đồng với provider', async () => {
    // Khoá lại đúng cái bẫy W1: `ClaudeGradingProvider` từng ném Error tự
    // dựng với `status: 422` nhưng KHÔNG có cờ `badOutput`. Phân loại đọc
    // nó thành `transient`, chuỗi ném thẳng ra ngoài, rồi
    // `isPermanentFailure(422)` ở processor giết job — bài chết dù sàn
    // hoàn toàn chấm được nó.
    //
    // Test này giữ cho hành vi phân loại KHÔNG đổi (422 trần vẫn là
    // transient); thứ đã sửa là các provider giờ đánh dấu cờ. Ngày nào ai
    // đó ném 422 trần trở lại, họ sẽ thấy nó không rơi bậc.
    const raw = Object.assign(new Error('422 trần'), { status: 422 });
    const odd = stub('odd', [raw]);
    const bottom = stub('bottom', [outcome('bottom')]);
    const chain = new FallbackGradingProvider([
      { provider: odd, label: 'bậc 1' },
      { provider: bottom, label: 'sàn' },
    ]);

    await expect(chain.grade(REQUEST)).rejects.toThrow('422 trần');
    expect(bottom.calls).toBe(0);
  });

  it('mọi bậc chết → ném lỗi CUỐI, không nuốt', async () => {
    const dead1 = stub('d1', [httpProviderError(403, 'access_denied', 'bậc 1 hết tiền')]);
    const dead2 = stub('d2', [httpProviderError(400, 'insufficient_user_quota', 'sàn hết quota')]);
    const chain = new FallbackGradingProvider([
      { provider: dead1, label: 'bậc 1' },
      { provider: dead2, label: 'bậc 2' },
    ]);

    // Lỗi của bậc CUỐI mang thông tin thật về vì sao ngay cả nó cũng không
    // đỡ được; dựng một lỗi mới sẽ vứt đi đúng thứ cần để điều tra.
    await expect(chain.grade(REQUEST)).rejects.toThrow(/sàn hết quota/);
  });

  it('chuỗi rỗng NỔ ngay lúc dựng, không đợi tới bài đầu tiên', () => {
    // Nổ lúc khởi động còn hơn nổ giữa một buổi thi.
    expect(() => new FallbackGradingProvider([])).toThrow(/ít nhất một bậc/);
  });

  it('name liệt kê đủ chuỗi để đọc log biết cấu hình nào đang chạy', () => {
    const chain = new FallbackGradingProvider([
      { provider: stub('a', [outcome('a')]), label: '1' },
      { provider: stub('b', [outcome('b')]), label: '2' },
    ]);
    expect(chain.name).toBe('fallback(a → b)');
  });
});
