import type { ModelPrice } from '../investigator/pricing';
import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { createSandboxClient } from '../../sandbox/sandbox.client';
import { CaseLens } from '../investigator/case-lens';
import { Challenger } from '../investigator/challenge';
import { CheatingLens } from '../investigator/lenses/cheating-lens';
import { CorrectnessLens } from '../investigator/lenses/correctness-lens';
import { OmissionLens } from '../investigator/lenses/omission-lens';
import { SeverityLens } from '../investigator/lenses/severity-lens';
import { warnIfSameFamily } from '../investigator/model-family';
import { buildInvestigatorTiers, ModelTier } from '../investigator/model-pool';
import { adaptCaseLens, type QsCaseLens, type QsStepChallenger } from '../investigator/qs/challenge-phase';
import { QsCorrectnessLens } from '../investigator/qs/lenses/correctness-lens';
import { QsOmissionLens } from '../investigator/qs/lenses/omission-lens';
import type { SandboxPort } from '../investigator/tools';
import { readQsInvestigationEnabled } from '../qs-investigator-guard';

export const INVESTIGATOR_DEPS = Symbol('INVESTIGATOR_DEPS');

export interface InvestigatorDeps {
  models: ModelTier[];
  /** null = máy chạy API chưa khai hàng đợi sandbox — bài ra không chấm được lớp system. */
  sandbox: SandboxPort | null;
  /** Bốn lăng kính (§6) — Tính đúng/Quá tay, nối §6.2 vào điểm. Rỗng CHỈ KHI `sandbox` cũng null. */
  challengers: Challenger[];
  /** Bỏ sót/Gian lận — chỉ gắn caseFlag, không đổi điểm. */
  caseLenses: CaseLens[];
  /**
   * Lăng kính của rubric theo câu hỏi (spec B §5.7): Tính đúng theo bước, và Bỏ sót theo bước + Gian lận (lăng kính
   * của đường bảng lỗi qua `adaptCaseLens`) ở cấp bài. Vắng mặt khi `sandbox` null, và ở mọi deps dựng tay trước
   * task 8 — khi đó pha phản biện QS không chạy.
   */
  qsLenses?: { challenger: QsStepChallenger | null; caseLenses: QsCaseLens[] };
  /** Trần tin cậy của bậc model đã trả lời (§4.2) — chỉ kéo được `llm_only` xuống. */
  ceilingOf(model: string): number;
  /** Giá của model (P0 đo nền); tuỳ chọn để mọi nơi dựng deps bằng tay không phải đổi. */
  priceOf?(model: string): ModelPrice | undefined;
  close(): Promise<void>;
}

/** Trần mặc định cho model không khớp bậc nào — cùng số với runner eval. */
const UNKNOWN_MODEL_CEILING = 0.5;

/**
 * Bậc model + cổng sandbox của đường điều tra, dựng từ env. Chỉ đọc `SANDBOX_REDIS_URL` (một user
 * ACL riêng của hàng đợi sandbox), KHÔNG rơi về `REDIS_URL` của API: nhầm hai cái là đưa quyền
 * admin Redis của API cho đúng hàng đợi mà máy chạy bài của sinh viên đọc. Không khai thì
 * `sandbox: null` — bài ra không chấm được, chấm lại được khi khai xong.
 */
export function buildInvestigatorDeps(
  env: NodeJS.ProcessEnv,
  factories: {
    tiers: () => ModelTier[];
    sandbox: typeof createSandboxClient;
  } = { tiers: buildInvestigatorTiers, sandbox: createSandboxClient },
  log: (line: string) => void = (line) => new Logger('InvestigatorDeps').warn(line),
): InvestigatorDeps {
  const models = factories.tiers();
  const ceilings = new Map(models.map((m) => [m.model, m.ceiling]));
  const prices = new Map(models.map((m) => [m.model, m.price]));
  const url = env.SANDBOX_REDIS_URL?.trim();
  const built = url ? factories.sandbox({ redisUrl: url, prefix: env.SANDBOX_PREFIX?.trim() || undefined, log }) : null;
  const sandbox = built?.client ?? null;

  // Lăng kính TÁI DÙNG chính bậc model của đường chấm (cùng lý do Advocate cũ đã làm ở
  // `grading.module.ts`: một họ model thứ hai chỉ để phản biện là một `.env` khác, một cảnh
  // báo cùng họ khác — không đáng cho một demo). Warning §6.3 CHỦ ĐỘNG bắt đúng ca này.
  warnIfSameFamily(models.map((m) => m.model), models.map((m) => m.model), log);
  // Cờ nới chốt chặn D10 (rubric theo câu hỏi): đọc MỘT lần lúc khởi động chỉ để ghi cảnh báo gõ nhầm. Quyết định
  // chặn thật nằm ở `isQsOnInvestigator`, đọc lại `process.env` mỗi lần gọi; ở đây không giữ lại giá trị nào.
  const qsFlag = readQsInvestigationEnabled(env);
  if (qsFlag.warning) log(qsFlag.warning);
  const lensDeps = { models, sandbox: sandbox as never };
  const challengers: Challenger[] = sandbox
    ? [new CorrectnessLens(lensDeps), new SeverityLens(lensDeps)]
    : [];
  const caseLenses: CaseLens[] = sandbox
    ? [new OmissionLens(lensDeps), new CheatingLens(lensDeps)]
    : [];
  // Rubric theo câu hỏi: cùng điều kiện, cùng `lensDeps`. R-Z: KHÔNG tiêm `now` vào đây — pha phản biện QS cũng không
  // tiêm, nên cả hai cùng `Date.now` và hạn chót tuyệt đối của pha khớp với đồng hồ của lăng kính.
  const qsLenses: InvestigatorDeps['qsLenses'] = sandbox
    ? {
        challenger: new QsCorrectnessLens(lensDeps),
        caseLenses: [new QsOmissionLens(lensDeps), adaptCaseLens(new CheatingLens(lensDeps))],
      }
    : undefined;

  return {
    models,
    sandbox,
    challengers,
    caseLenses,
    ...(qsLenses ? { qsLenses } : {}),
    ceilingOf: (model) => ceilings.get(model) ?? UNKNOWN_MODEL_CEILING,
    priceOf: (model) => prices.get(model),
    close: async () => {
      await built?.close();
    },
  };
}

/** Đóng kết nối hàng đợi sandbox khi app tắt — không thì `app.close()` treo trên socket Redis. */
@Injectable()
export class InvestigatorDepsLifecycle implements OnModuleDestroy {
  constructor(@Inject(INVESTIGATOR_DEPS) private readonly deps: InvestigatorDeps) {}

  async onModuleDestroy(): Promise<void> {
    await this.deps.close();
  }
}
