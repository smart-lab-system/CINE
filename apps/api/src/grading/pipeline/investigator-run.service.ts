import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { SandboxCaptureService } from '../evidence/sandbox-capture.service';
import { ChallengePhaseResult, runChallengePhase } from '../investigator/challenge-phase';
import { costOf } from '../investigator/pricing';
import { promptVersionOf } from '../investigator/prompt-version';
import { mergeUsage } from '../investigator/usage-sink';
import { investigate } from '../investigator/investigate';
import { runQsChallengePhase } from '../investigator/qs/challenge-phase';
import { investigateQs } from '../investigator/qs/investigate-qs';
import type { InvestigationContext, InvestigationResult, QsContext } from '../investigator/types';
import { lockTeacherScoring, teacherOfResult } from '../scoring/score-inputs';
import { ScoreService } from '../scoring/score.service';
import type { StoredInvestigation } from '../scoring/stored-investigation';
import { readQsInvestigationEnabled } from '../qs-investigator-guard';
import { InvestigationContextService } from './investigation-context.service';
import { INVESTIGATOR_DEPS, InvestigatorDeps } from './investigator-deps';

function hostOf(result: InvestigationResult): object | null {
  for (const s of Object.values(result.investigation.structuredResults)) if (s.host) return s.host;
  return null;
}

const hasQs = (ctx: InvestigationContext): ctx is InvestigationContext & { qs: QsContext } => ctx.qs !== undefined;

/**
 * Nhánh `investigator` của worker chấm (3d): mở — hay nối lại — MỘT lượt chấm, dựng ngữ cảnh, điều
 * tra, rồi giao hồ sơ cho `ScoreService.finishAttempt` quyết và ghi trong một transaction. Mọi
 * đường hỏng đã biết đều kết thúc lượt bằng một kết cục có lớp (§4.4); chỉ lỗi bất ngờ mới NÉM để
 * BullMQ thử lại — và lần thử lại nối vào đúng lượt đang chạy, không mở lượt thứ hai.
 */
@Injectable()
export class InvestigatorRunService {
  private readonly logger = new Logger(InvestigatorRunService.name);

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly contexts: InvestigationContextService,
    private readonly scores: ScoreService,
    @Inject(INVESTIGATOR_DEPS) private readonly deps: InvestigatorDeps,
    @Optional() private readonly sandboxCapture?: SandboxCaptureService,
  ) {}

  async run(resultId: string): Promise<void> {
    const started = await this.startAttempt(resultId);
    if (!started) return;
    const { attemptId, resumed } = started;

    const missing = [
      this.deps.sandbox === null ? 'sandbox (SANDBOX_REDIS_URL)' : null,
      this.deps.models.length === 0 ? 'bậc model (GRADING_TIER*)' : null,
    ].filter((x): x is string => x !== null);
    if (missing.length > 0) {
      await this.scores.finishUngradable(resultId, attemptId, {
        class: 'system',
        reason: `đường chấm điều tra chưa cấu hình ${missing.join(' và ')} — chấm lại khi cấu hình xong`,
      });
      return;
    }

    const built = await this.contexts.build(resultId);
    if (built.kind === 'ungradable') {
      await this.scores.finishUngradable(resultId, attemptId, { class: built.class, reason: built.reason });
      return;
    }
    // Rubric theo câu hỏi (spec B, D8/K6): cờ tắt thì job đã nằm sẵn trong hàng đợi KHÔNG được ra điểm sai thang — đường
    // điều tra nạp mọi tiêu chí của mọi cách giải. Không gọi model, không gọi sandbox khi khoá chặn. Chốt chặn này đọc cờ ở đây
    // (và ở `isQsOnInvestigator`, dùng lúc xếp job và lúc chấm lại). `ScoreService` và `decideQs` không đọc cờ.
    if (hasQs(built.ctx) && !readQsInvestigationEnabled(process.env).enabled) {
      await this.scores.finishUngradable(resultId, attemptId, {
        class: 'system',
        reason: 'rubric theo câu hỏi chưa bật chấm bằng đường điều tra - chấm lại khi tính năng được bật',
      });
      return;
    }
    // Rubric theo câu hỏi (spec B): ngữ cảnh mang `qs` khi rubric ĐÃ GHIM là QS (`InvestigationContextService.build`).
    if (hasQs(built.ctx)) {
      await this.runQs(resultId, attemptId, resumed, built.ctx);
      return;
    }

    const result = await investigate(built.ctx, { models: this.deps.models, sandbox: this.deps.sandbox! });
    const phase = await this.challengePhase(result, built.ctx);
    const challengeResult = phase.challenge;
    const stored: StoredInvestigation = {
      version: 1,
      result,
      // Chưa có phép truy hồi §2.1: model được xem đủ bảng.
      rulesSeen: built.ruleTable,
      ruleTable: built.ruleTable,
      modelCeiling: Math.min(1, ...result.investigation.modelsUsed.map((m) => this.deps.ceilingOf(m))),
      challenge: challengeResult,
    };
    const investigationUsage = result.usageByModel ?? {};
    // `tokensIn`/`tokensOut` GIỮ ý nghĩa cũ (chỉ agent điều tra) để so được với dữ liệu trước P0;
    // token của bốn lăng kính nằm trong `usage_by_model.challenge`.
    const out = await this.scores.finishAttempt(resultId, attemptId, stored, {
      modelUsed: result.investigation.modelsUsed.join('+').slice(0, 200) || null,
      tokensIn: result.usage.inputTokens,
      tokensOut: result.usage.outputTokens,
      sandboxHost: hostOf(result),
      promptVersion: promptVersionOf(),
      usageByModel: { investigation: investigationUsage, challenge: phase.usageByModel },
      // Lượt NỐI LẠI sau một job chết: token job trước đã tiêu không còn ghi ở đâu, nên mọi con số chi phí
      // chỉ là cận dưới — `NULL`, không phải một số thấp hơn thật (cùng nguyên tắc với model không có giá).
      costUsd: resumed ? null : costOf(mergeUsage(investigationUsage, phase.usageByModel), (model) => this.deps.priceOf?.(model)),
    });
    if (out.kind === 'ungradable') this.logger.warn(`kết quả ${resultId}: không chấm được (${out.class}) — ${out.reason}`);
    await this.recordSandboxEvidence(resultId, attemptId, built.ctx, result);
  }

  /**
   * Nhánh rubric theo câu hỏi (spec B, task 8): điều tra QS → pha phản biện theo bước → hồ sơ có khối `qs` → cùng
   * `finishAttempt` (điểm do `computeQsScore` tính ở đó). Đo lường cùng khuôn với đường bảng lỗi; chi phí là NULL khi
   * lượt nối lại HOẶC pha phản biện bỏ dở lăng kính (`usageComplete = false`, R-Y): khi đó token là cận dưới.
   * Đồng hồ (R-Z): không tiêm `now` vào pha phản biện — lăng kính cũng không tiêm (`buildInvestigatorDeps`).
   */
  private async runQs(
    resultId: string,
    attemptId: string,
    resumed: boolean,
    ctx: InvestigationContext & { qs: QsContext },
  ): Promise<void> {
    const investigated = await investigateQs(ctx, { models: this.deps.models, sandbox: this.deps.sandbox! });
    const lenses = this.deps.qsLenses;
    const phase = await runQsChallengePhase(investigated, ctx, {
      challenger: lenses?.challenger ?? null,
      caseLenses: lenses?.caseLenses ?? [],
    });
    const { result } = investigated;
    const stored: StoredInvestigation = {
      version: 1,
      result,
      // Rubric theo câu hỏi không có bảng lỗi.
      rulesSeen: [],
      ruleTable: [],
      modelCeiling: Math.min(1, ...result.investigation.modelsUsed.map((m) => this.deps.ceilingOf(m))),
      // Phản biện của đường bảng lỗi không chạy; phản biện theo bước nằm trong `qs.challenge`.
      challenge: null,
      // Điều tra không chấm được → không có hồ sơ bước: khoá `qs` vắng mặt (không phải `null`).
      ...(investigated.qs ? { qs: { ...investigated.qs, challenge: phase.challenge } } : {}),
    };
    const investigationUsage = result.usageByModel ?? {};
    const out = await this.scores.finishAttempt(resultId, attemptId, stored, {
      modelUsed: result.investigation.modelsUsed.join('+').slice(0, 200) || null,
      tokensIn: result.usage.inputTokens,
      tokensOut: result.usage.outputTokens,
      sandboxHost: hostOf(result),
      promptVersion: promptVersionOf('qs'),
      usageByModel: { investigation: investigationUsage, challenge: phase.usageByModel },
      costUsd:
        resumed || !phase.usageComplete
          ? null
          : costOf(mergeUsage(investigationUsage, phase.usageByModel), (model) => this.deps.priceOf?.(model)),
    });
    if (out.kind === 'ungradable') this.logger.warn(`kết quả ${resultId}: không chấm được (${out.class}) — ${out.reason}`);
    await this.recordSandboxEvidence(resultId, attemptId, ctx, result);
  }

  /**
   * Ghi nhận bằng chứng console nguyên bản và bản chụp mã nguồn sau khi lượt chấm hoàn tất.
   * Lỗi ghi bằng chứng được ghi log nhưng không làm hỏng kết quả chấm chính.
   */
  private async recordSandboxEvidence(
    resultId: string,
    attemptId: string,
    ctx: InvestigationContext,
    result: InvestigationResult,
  ): Promise<void> {
    if (!this.sandboxCapture) return;
    try {
      const [meta] = await this.ds.query(
        `SELECT s.exam_session_id,
                COALESCE(s.student_name_input, s.student_mssv) AS student_label,
                s.student_mssv AS student_mssv
           FROM examcollect.grading_result g
           JOIN examcollect.submission s ON s.id = g.submission_id
          WHERE g.id = $1`,
        [resultId],
      );
      if (!meta?.exam_session_id) return;
      await this.sandboxCapture.recordAttemptEvidence({
        examSessionId: meta.exam_session_id as string,
        gradingResultId: resultId,
        gradingAttemptId: attemptId,
        studentLabel: (meta.student_label as string) || 'Sinh viên',
        studentMssv: (meta.student_mssv as string) || '',
        ctx,
        result,
      });
    } catch (err) {
      this.logger.warn(
        `Không thể lưu bằng chứng sandbox cho kết quả ${resultId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Lượt chấm của lần chạy này. Bài đã rời `ai_grading` → null (job cũ, thoát). Lượt hiện hành chưa
   * có kết cục → job trước chết giữa chừng, nối vào nó (§2.3 luật 2: một lượt một dòng). Không thì
   * mở lượt mới. Khoá giảng viên TRƯỚC khoá hàng — thứ tự khoá của 3c.
   */
  private async startAttempt(resultId: string): Promise<{ attemptId: string; resumed: boolean } | null> {
    return this.ds.transaction(async (m) => {
      await lockTeacherScoring(m, await teacherOfResult(m, resultId));
      const [row] = await m.query(
        `SELECT g.status, g.current_attempt_id, g.grading_triggered_by, a.outcome AS current_outcome
           FROM examcollect.grading_result g
           LEFT JOIN examcollect.grading_attempt a ON a.id = g.current_attempt_id
          WHERE g.id = $1
          FOR UPDATE OF g`,
        [resultId],
      );
      if (!row || row.status !== 'ai_grading') return null;
      if (row.current_attempt_id && row.current_outcome === null) return { attemptId: row.current_attempt_id as string, resumed: true };
      const [a] = await m.query(
        `INSERT INTO examcollect.grading_attempt (grading_result_id, attempt_no, triggered_by, started_at)
         SELECT $1, COALESCE(MAX(attempt_no), 0) + 1, $2, clock_timestamp()
           FROM examcollect.grading_attempt WHERE grading_result_id = $1
         RETURNING id`,
        [resultId, row.grading_triggered_by],
      );
      await m.query(`UPDATE examcollect.grading_result SET current_attempt_id = $2 WHERE id = $1`, [resultId, a.id]);
      return { attemptId: a.id as string, resumed: false };
    });
  }

  /**
   * Pha phản biện của lượt này: chỉ NỐI `this.deps` vào `runChallengePhase` — logic nằm ở
   * `investigator/challenge-phase.ts` để đường chấm thật và runner eval chạy chung một đoạn mã.
   */
  private challengePhase(result: InvestigationResult, ctx: InvestigationContext): Promise<ChallengePhaseResult> {
    return runChallengePhase(result, ctx, { challengers: this.deps.challengers, caseLenses: this.deps.caseLenses });
  }
}
