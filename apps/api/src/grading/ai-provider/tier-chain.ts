import { Logger } from '@nestjs/common';
import { classifyProviderFailure, noTierAvailableError } from './provider-failure';

/**
 * Chuỗi bậc có thứ tự + circuit breaker, KHÔNG biết mình đang gọi gì.
 *
 * Tách khỏi `FallbackGradingProvider` khi Advocate cũng cần chuỗi
 * (quyết định của chủ đồ án 2026-09-15). Hai bản sao của logic breaker là
 * hai chỗ để lệch nhau, và lệch ở đây thì triệu chứng là "đôi khi bài
 * không được chấm" — loại lỗi không ai truy được.
 *
 * Generic trên `Req`/`Res` vì chuỗi không quan tâm nội dung: nó chỉ biết
 * "gọi bậc này, nếu bậc chết thì sang bậc sau".
 *
 * RANH GIỚI VỚI RETRY CỦA BULLMQ — thứ dễ làm sai nhất ở đây.
 *
 * Job đã có 3 lượt retry với backoff mũ. Nếu chuỗi này cũng retry thì một
 * bài = 3 lượt × N bậc lời gọi, và không ai đọc log ra được vì sao.
 *
 *   chuỗi này ← lo "BẬC NÀY CHẾT"       (mở breaker, sang bậc sau)
 *   BullMQ    ← lo "TRỤC TRẶC TẠM THỜI" (ném ra, retry cùng bậc)
 *
 * Lỗi `transient` được NÉM RA NGOÀI, cố ý: bậc trên vẫn khoẻ, và đẩy bài
 * xuống model yếu hơn chỉ vì một cú 503 thoáng qua là tự hạ chất lượng
 * mà không có lý do.
 */

/** Bậc chết rồi thì ngủ bao lâu trước khi cho một bài thăm dò. */
export const BREAKER_COOLDOWN_MS = 60_000;

export interface TierEntry<Req, Res> {
  /** Nhãn đọc được trong log — id model thường không đủ ngữ cảnh. */
  label: string;
  /** Tên để ghép vào `name` của chuỗi. */
  name: string;
  /**
   * Bậc chỉ nhận một số request (mặc định nhận hết). Bậc từ chối bị BỎ QUA như thể không có mặt:
   * không gọi, không đụng breaker, không tính là "đã thử". Dùng cho sàn keyword với rubric QS: sàn
   * không chọn được cách giải, nên để nó chấm là lặng lẽ chọn hướng điểm cao nhất.
   */
  accepts?(request: Req): boolean;
  /** Vì sao bậc từ chối; đi vào message khi hết bậc. */
  refusedBecause?: string;
  run(request: Req): Promise<Res>;
}

interface TierState<Req, Res> extends TierEntry<Req, Res> {
  openedAt?: number;
  reason?: string;
  /**
   * Đã có MỘT lời gọi thăm dò đang bay sau khi hết hạn nguội.
   *
   * Cần vì chuỗi là singleton của Nest còn worker chạy `concurrency: 5`:
   * Node xen kẽ ở mỗi `await`, nên không có cờ này thì cả 5 job cùng thấy
   * breaker vừa mở và cùng lao vào một nhà cung cấp có thể vẫn đang chết —
   * 5 lời gọi phí mỗi 60 giây.
   */
  probing?: boolean;
}

export class TierChain<Req, Res> {
  readonly names: string[];

  private readonly logger: Logger;
  private readonly tiers: TierState<Req, Res>[];

  constructor(context: string, tiers: TierEntry<Req, Res>[]) {
    if (tiers.length === 0) {
      // Nổ ngay lúc khởi động còn hơn nổ ở bài đầu tiên của một buổi thi.
      throw new Error(`${context}: cần ít nhất một bậc`);
    }
    this.logger = new Logger(context);
    this.tiers = tiers.map((t) => ({ ...t }));
    this.names = tiers.map((t) => t.name);
  }

  async run(request: Req): Promise<Res> {
    const now = Date.now();
    let lastError: unknown;
    let tried = 0;
    const refused: string[] = [];
    // Loại lỗi của từng bậc ĐÃ GỌI trong lượt này, và số bậc bị breaker chặn: message hết bậc dựng từ
    // đây, không từ mỗi `lastError` (bậc 1 hết tiền, bậc 2 rác mà chỉ nói "rác" là sai).
    const failedKinds = new Set<string>();
    let resting = 0;

    for (const tier of this.tiers) {
      // Trước `isBreakerOpen`: hàm đó có tác dụng phụ (cấp lượt thăm dò) nên không được gọi cho bậc
      // mà request này không bao giờ dùng.
      if (tier.accepts && !tier.accepts(request)) {
        refused.push(tier.refusedBecause ?? `${tier.label} không nhận loại bài này`);
        continue;
      }
      if (this.isBreakerOpen(tier, now)) {
        resting++;
        continue;
      }
      tried++;

      try {
        const result = await this.runWithRetryOnBadOutput(tier, request);
        // Thăm dò thành công: bậc sống lại. Đây là chỗ DUY NHẤT được xoá
        // `openedAt` — xem ghi chú ở `isBreakerOpen`.
        if (tier.probing) {
          this.logger.log(`${tier.label}: đã sống lại`);
          tier.probing = false;
          tier.openedAt = undefined;
          tier.reason = undefined;
        }
        return result;
      } catch (error) {
        const kind = classifyProviderFailure(error);

        // LƯỢT THĂM DÒ HỎNG — bất kể vì lý do gì — nghĩa là bậc vẫn chưa
        // sống. Phải nhả cờ Ở ĐÂY, trước mọi nhánh khác.
        //
        // Không nhả thì `probing` treo ở `true` trong khi `openedAt` vẫn
        // còn, và `isBreakerOpen` trả `true` VĨNH VIỄN: bậc đó không bao
        // giờ được thử lại cho tới khi khởi động lại tiến trình. Nguy hiểm
        // nhất ở chuỗi Advocate, vốn KHÔNG có bậc sàn đỡ.
        //
        // Đặt lại `openedAt = now` chứ không xoá: xoá sẽ cho bài kế tiếp
        // thăm dò ngay lập tức, biến breaker thành "thử lại mọi lời gọi"
        // và mất sạch tác dụng của chu kỳ nguội.
        if (tier.probing) {
          tier.probing = false;
          tier.openedAt = now;
          tier.reason = describe(error);
          this.logger.warn(
            `${tier.label}: thăm dò hỏng, nghỉ thêm ${BREAKER_COOLDOWN_MS / 1000}s — ` +
              tier.reason,
          );
        }

        if (kind === 'transient') {
          throw error;
        }

        lastError = error;
        failedKinds.add(kind);
        if (kind === 'tier_dead') {
          this.openBreaker(tier, error, now);
        } else {
          // `bad_output` sau khi đã thử lại một lần: bậc này gọi được
          // nhưng không trả nổi thứ dùng được. KHÔNG mở breaker — nó có
          // thể chỉ hỏng với riêng bài này (bài quá dài, ký tự lạ), và
          // đóng cả bậc vì một bài là phản ứng thái quá.
          this.logger.warn(
            `${tier.label}: trả về output không dùng được, sang bậc sau — ${describe(error)}`,
          );
        }
      }
    }

    // Hết bậc. Ném lỗi CUỐI CÙNG chứ không dựng một lỗi mới: lỗi cuối
    // mang thông tin thật về vì sao ngay cả bậc cuối cũng không đỡ được.
    this.logger.error(
      `mọi bậc đều hỏng (thử ${tried}/${this.tiers.length}) — ` +
        (lastError === undefined ? 'không bậc nào được gọi (đang nghỉ sau lỗi trước đó)' : describe(lastError)),
    );
    if (refused.length > 0) {
      // Có bậc từ chối request này nên KHÔNG ném `lastError`: nó có thể mang `status` (bị processor cắt
      // thành câu chung) và không nói được vì sao bài không chấm tự động.
      const only = failedKinds.size === 1 ? [...failedKinds][0] : undefined;
      const called =
        failedKinds.size === 0
          ? 'không bậc model nào được gọi'
          : only === 'bad_output'
            ? 'các bậc model đã gọi đều trả output không dùng được'
            : only !== undefined
              ? 'các bậc model đã gọi đều không dùng được'
              : 'các bậc model đã gọi không dùng được hoặc trả output không dùng được';
      const restingNote = resting > 0 ? `; ${resting} bậc đang nghỉ sau lỗi trước đó` : '';
      // Luôn KẾT THÚC bài, kể cả khi không bậc nào được gọi (breaker đang mở hoặc một lượt thăm dò đang
      // bay): không còn bậc nào để gọi và sàn từ chối. Thử lại bằng BullMQ không cứu được (backoff 5s +
      // 10s ngắn hơn cooldown 60s, một lượt chấm thật 45-60s) mà chỉ tốn thêm lần tải và trích chữ.
      // `ungradable(system)` chấm lại được khi bậc sống lại (plan, điểm lệch 14).
      throw noTierAvailableError(
        `${called}${restingNote}, và ${refused.join('; ')} — bài cần giảng viên chấm tay`,
      );
    }
    throw lastError ?? new Error('Không còn bậc nào khả dụng');
  }

  /**
   * Thử lại ĐÚNG MỘT LẦN khi output hỏng, rồi mới nhường bậc sau.
   *
   * Vì sao một lần: cắt cụt và lệch schema phần lớn là NGẪU NHIÊN — cùng
   * một prompt gọi lại thường ra kết quả dùng được. Nhưng nếu bậc đó không
   * bao giờ trả đúng schema thì retry vô hạn chỉ đốt tiền. Cùng logic
   * "chấm lại đúng một lần" mà spec §6.4 đã dùng cho ca dẫn chứng không
   * định vị được.
   */
  private async runWithRetryOnBadOutput(tier: TierState<Req, Res>, request: Req): Promise<Res> {
    try {
      return await tier.run(request);
    } catch (error) {
      if (classifyProviderFailure(error) !== 'bad_output') {
        throw error;
      }
      this.logger.warn(`${tier.label}: output hỏng, thử lại một lần — ${describe(error)}`);
      return await tier.run(request);
    }
  }

  private isBreakerOpen(tier: TierState<Req, Res>, now: number): boolean {
    if (tier.openedAt === undefined) {
      return false;
    }
    if (now - tier.openedAt < BREAKER_COOLDOWN_MS) {
      return true;
    }
    // Đã có một bài đang thăm dò: mọi bài khác vẫn coi bậc này là đóng.
    if (tier.probing) {
      return true;
    }
    this.logger.log(`${tier.label}: hết hạn nguội, cho một bài thăm dò`);
    tier.probing = true;
    // GIỮ `openedAt`: nhánh đầu hàm này thoát sớm khi nó `undefined`, nên
    // xoá ở đây làm mọi job song song thấy breaker ĐÓNG HẲN và cùng lao
    // vào — đúng cái stampede mà nửa-mở sinh ra để chặn.
    return false;
  }

  private openBreaker(tier: TierState<Req, Res>, error: unknown, now: number): void {
    tier.openedAt = now;
    tier.probing = false;
    tier.reason = describe(error);
    this.logger.error(
      `${tier.label}: BẬC CHẾT, nghỉ ${BREAKER_COOLDOWN_MS / 1000}s rồi thử lại — ${tier.reason}`,
    );
  }
}

/**
 * Mô tả lỗi cho log: `status`, `code` và message của lỗi. Body thô của nhà cung cấp không bao giờ vào
 * đây, nhưng message của lỗi HTTP có thể kèm tới 200 ký tự `error.message` của họ (`openai-chat.ts`),
 * nên log CÓ THỂ chứa lời nhà cung cấp. Nợ đã biết: một nhà cung cấp dội lại request trong 4xx có thể
 * đưa chữ của bài làm vào log (chưa xử lý).
 */
export function describe(error: unknown): string {
  const e = (error ?? {}) as { status?: unknown; code?: unknown; message?: unknown };
  const parts = [
    typeof e.status === 'number' ? `HTTP ${e.status}` : undefined,
    typeof e.code === 'string' ? e.code : undefined,
    typeof e.message === 'string' ? e.message : undefined,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : String(error);
}
