import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import {
  GradingResultEntity,
  GradingResultStatus,
} from './entities/grading-result.entity';
import { RubricCriterionEntity } from './entities/rubric-criterion.entity';
import { TeacherReviewEntity } from './entities/teacher-review.entity';
import { SubmitReviewDto } from './dto/submit-review.dto';
import type { BulkRule } from './bulk-rules';
import { AuditLogService } from '../admin/audit-log.service';
import { BLOCKS_FINALIZE } from './lifecycle/grading-transitions';
import { AdvanceExtra, advanceStatus } from './lifecycle/advance';
import { rubricKindOfResult } from './scoring/rubric-kind';
import { currentPriceVersion, latestComputationRow, lockTeacherScoring } from './scoring/score-inputs';

/**
 * The statuses a result CAN be reviewed in.
 *
 * Checked explicitly, BEFORE anything is written — never inferred from what
 * `advance()` returns. The first draft of the spec did infer it, and that
 * collapsed two unrelated situations into one silent path: "already reviewed,
 * this is a second edit" (correct) and "the AI is still grading" (wrong). At
 * `ai_grading` both `ai_total_score` and `criterion_results` are still NULL,
 * so the row written there is a human judgement about an empty result — and
 * since the status is not `finalized`, the audit branch does not fire either.
 */
const REVIEWABLE: GradingResultStatus[] = [
  'auto_approved',
  'flagged_for_review',
  'teacher_reviewed',
  'finalized',
  'exported',
];

/**
 * Scores that have been PUBLISHED. From here on, every edit leaves a trace.
 *
 * The narrowness is the point. An edit made while marking is still in progress
 * is ordinary work — logging those would bury the log in noise and it would
 * stop answering the one question it exists for: who changed a score after the
 * class was told what it was.
 */
const PUBLISHED: GradingResultStatus[] = ['finalized', 'exported'];

/** Người ký tên lên điểm đã công bố — ghi CÙNG UPDATE sang `finalized` (§14.2, trigger đòi). */
export interface FinalizeStamp {
  finalizedBy: string;
  finalizedAt: Date;
}

export interface ReviewOutcome {
  finalScore: number;
}

export interface FinalizeGradesOutcome {
  reviewedByHand: number;
  acceptedAsProposed: number;
  /** Bài đường điều tra tự quyết, chốt thẳng không qua `teacher_review` (§14.2). */
  finalizedDirectly: number;
}

@Injectable()
export class TeacherReviewService {
  constructor(
    @InjectRepository(GradingResultEntity)
    private readonly results: Repository<GradingResultEntity>,
    @InjectRepository(RubricCriterionEntity)
    private readonly criteria: Repository<RubricCriterionEntity>,
    @InjectRepository(TeacherReviewEntity)
    private readonly reviews: Repository<TeacherReviewEntity>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly auditLog: AuditLogService,
  ) {}

  /**
   * Records one review. The caller has already proved ownership
   * (`GradingService.findResultForOwner`).
   */
  async review(
    result: GradingResultEntity,
    teacherId: string,
    dto: SubmitReviewDto,
  ): Promise<ReviewOutcome> {
    // Đường này tính điểm từ verdict từng tiêu chí của `criterion_results` — khuôn one_shot, bài
    // đường điều tra không có — và dòng `review` không phải điểm hiện tại của đường đó (§14.2).
    if (result.pipeline === 'investigator') {
      // Rubric theo câu hỏi (spec B §5.9) không có lỗi để bỏ: chỉ nhắc chấm thủ công. Loại rubric theo rubric ĐÃ GHIM.
      const qs = (await rubricKindOfResult(this.dataSource.manager, result.id)) === 'qs';
      throw new ConflictException(
        qs
          ? 'Bài chấm theo rubric theo câu hỏi - sửa điểm bằng chấm thủ công cả bài, không bằng sửa tiêu chí'
          : 'Bài chấm theo bảng lỗi - sửa điểm bằng bỏ lỗi hoặc chấm thủ công, không bằng sửa tiêu chí',
      );
    }
    if (!this.isReviewable(result)) {
      throw new ConflictException(
        'Bài này chưa chấm xong — chưa duyệt được. Hãy đợi AI chấm xong.',
      );
    }

    // One transaction, for the same reason `finalizeGrades` is one, and a
    // sharper one: Security rule 4 says there is no path to a score edit that
    // skips the log. With the review row and the log entry committing on
    // separate connections there WAS such a path — the row lands, the log
    // write fails, and a published score has changed with nobody's name on
    // it, looking entirely ordinary in the table.
    return this.dataSource.transaction(async (manager) => {
      const { finalScore } = await this.reviewWithin(manager, result, teacherId, dto, null);
      return { finalScore };
    });
  }

  /**
   * Bài này có duyệt được không.
   *
   * Public vì `BulkReviewService` cần ĐÚNG danh sách này, và hỏi nó ở đây là
   * cách duy nhất không có bản sao thứ hai để trôi. Hai người gọi xử lý câu
   * trả lời `false` ngược nhau — `review()` NÉM, bulk BỎ QUA — nên phép kiểm
   * nằm ngoài `reviewWithin`, không nằm trong.
   */
  isReviewable(result: GradingResultEntity): boolean {
    // Bài đường điều tra sửa điểm qua ngoại lệ cấp lỗi / chấm tay; duyệt hàng loạt bỏ qua nó.
    return result.pipeline !== 'investigator' && REVIEWABLE.includes(result.status);
  }

  /**
   * Một lượt duyệt, TRONG giao dịch của người gọi.
   *
   * Rút ra khỏi `review()` để `bulkReview()` dùng lại đúng máy móc này — cùng
   * nguyên tắc đã áp cho `verifyEvidence` / `locateEvidence`: một cài đặt,
   * hai đường vào. Gọi `review()` 45 lần là 45 giao dịch, và hỏng giữa chừng
   * để lại nửa lớp đã chỉnh mà không ai biết ranh giới ở đâu.
   *
   * KHÔNG kiểm `REVIEWABLE` ở đây — xem `isReviewable`.
   */
  async reviewWithin(
    manager: EntityManager,
    result: GradingResultEntity,
    teacherId: string,
    dto: SubmitReviewDto,
    appliedRule: BulkRule | null,
  ): Promise<{ finalScore: number; audited: boolean }> {
    const finalScore = await this.validateAndTotal(result, dto, manager);

    // Read BEFORE the new row is written, or `currentFinalScore` returns the
    // score just saved and the audit entry says 10 became 10.
    const published = PUBLISHED.includes(result.status);
    const previousScore = published ? await this.currentFinalScore(result, manager) : null;

    const reviews = manager.getRepository(TeacherReviewEntity);
    await reviews.save(
      reviews.create({
        gradingResultId: result.id,
        teacherId,
        finalScore: String(finalScore),
        // Stored as sent, not as a diff against the AI. A review row has to
        // be readable on its own; reconstructing a score from a chain of
        // diffs is exactly what makes an edit history useless at the moment
        // it matters.
        editedCriteria: dto.criteria as unknown as Record<string, unknown>,
        // `?? null` chứ không `?? ''`: chuỗi rỗng đọc ra như "đã viết rồi
        // xoá", khác "chưa bao giờ viết". Trường ghi chú là chỗ người ta
        // đi tìm lý do sáu tháng sau, nên khác biệt đó có giá.
        privateNote: dto.privateNote ?? null,
        studentFeedback: dto.studentFeedback ?? null,
        appliedRule,
        kind: appliedRule ? 'bulk_accept' : 'review',
      }),
    );

    // `false` now carries exactly ONE meaning here: already past
    // teacher_reviewed, so this is a second edit. The other meaning was
    // removed by the status gate in the caller.
    await this.advance(
      result.id,
      ['auto_approved', 'flagged_for_review'],
      'teacher_reviewed',
      manager,
    );

    if (published) {
      // Security rule 4. The status does not move — the lifecycle has no
      // exit from `finalized`, and it needs none: the current score is the
      // newest review row, and this is now it.
      //
      // `appliedRule` vào `newValue` để phân biệt 45 quyết định riêng lẻ với
      // một cú bấm ảnh hưởng 45 bài — khác biệt đó là thứ người đọc sổ sáu
      // tháng sau cần thấy. Tên hành động GIỮ NGUYÊN: câu hỏi thật của thanh
      // tra là "ai đổi điểm sau khi công bố", và tách làm hai tên buộc mọi
      // truy vấn sau này phải nhớ hỏi cả hai.
      await this.auditLog.recordUserAction(
        {
          actorId: teacherId,
          action: 'grading_result.score_edited_after_finalize',
          targetType: 'grading_result',
          targetId: result.id,
          oldValue: { finalScore: previousScore },
          newValue: {
            finalScore,
            ...(appliedRule ? { appliedRule } : {}),
            ...(dto.privateNote ? { privateNote: dto.privateNote } : {}),
          },
        },
        manager,
      );
    }

    return { finalScore, audited: published };
  }

  /**
   * Publishes a whole session's grades.
   *
   * Named apart from `finalize` on purpose — that one closes COLLECTION, this
   * one closes GRADING. Sharing a name would blur the two pipelines CLAUDE.md
   * exists to keep apart.
   *
   * Idempotent by design: a second call finds nothing left to do, returns
   * {0, 0}, and does not throw. Pressing a button twice is ordinary, and the
   * second press is harmless.
   *
   * One transaction. A half-finalised session leaves some results `finalized`
   * and others `teacher_reviewed`, and no screen can describe that state.
   */
  async finalizeGrades(
    examSessionId: string,
    teacherId: string,
  ): Promise<FinalizeGradesOutcome> {
    return this.dataSource.transaction(async (manager) => {
      // Khoá lượt tính của giảng viên phiên TRƯỚC khi đọc: không lượt tính lại tầng luật nào chen
      // giữa lúc đọc trạng thái / lượt tính và lúc chốt.
      const [session] = await manager.query(`SELECT teacher_id FROM examcollect.exam_session WHERE id = $1`, [
        examSessionId,
      ]);
      if (session) await lockTeacherScoring(manager, session.teacher_id);
      const all = await manager
        .createQueryBuilder(GradingResultEntity, 'g')
        .innerJoin('submission', 's', 's.id = g.submission_id')
        .where('s.exam_session_id = :id', { id: examSessionId })
        // Thứ tự khoá hàng phải XÁC ĐỊNH. Không có ORDER BY thì thứ tự chỉ
        // đúng do tình cờ (heap scan), và hai giao dịch chốt cùng một phiên
        // — một cú double-click là đủ — có thể khoá các hàng theo hai thứ tự
        // khác nhau và ôm chết nhau. Không tốn gì: 50 hàng đã ở trong bộ nhớ.
        .orderBy('g.id')
        .getMany();

      if (all.length === 0) {
        throw new BadRequestException(
          'Phiên thi này chưa chấm bài nào — chưa có điểm để chốt.',
        );
      }

      const blocking = all.filter((result) => BLOCKS_FINALIZE.has(result.status));
      if (blocking.length > 0) {
        throw new ConflictException(
          `Còn ${blocking.length} bài chưa duyệt xong — hãy duyệt hết trước khi chốt điểm.`,
        );
      }

      // Đường điều tra: điểm công bố là lượt tính mới nhất — nên bài chưa chấm tay mà lượt tính mới
      // nhất KHÔNG mang điểm (dưới sàn theo bảng lỗi hiện hành, review I2) thì không có gì để công
      // bố. Kiểm cả phiên TRƯỚC khi ghi gì, để lời báo đếm đủ.
      const latestById = new Map<string, Awaited<ReturnType<typeof latestComputationRow>>>();
      let withoutScore = 0;
      for (const result of all) {
        if (result.pipeline !== 'investigator') continue;
        if (result.status !== 'auto_approved' && result.status !== 'teacher_reviewed') continue;
        const latest = await latestComputationRow(manager, result.id);
        latestById.set(result.id, latest);
        if (latest?.score != null) continue;
        const [manual] = await manager.query(
          `SELECT 1 FROM examcollect.teacher_review WHERE grading_result_id = $1 AND kind = 'manual_score' LIMIT 1`,
          [result.id],
        );
        if (!manual) withoutScore++;
      }
      if (withoutScore > 0) {
        throw new ConflictException(
          `${withoutScore} bài không còn điểm theo bảng lỗi hiện hành (dưới sàn) — hãy chấm tay trước khi chốt điểm.`,
        );
      }

      // Every write below goes through THIS manager. A `this.reviews` or a
      // bare `this.advance` here would take its own connection from the pool
      // and commit outside the open transaction, so a rollback would leave
      // exactly the half-finalised session the transaction exists to prevent.
      const reviews = manager.getRepository(TeacherReviewEntity);
      // Một thời điểm cho cả lượt chốt: mọi bài của phiên được công bố CÙNG lúc, bởi CÙNG người.
      const stamp: FinalizeStamp = { finalizedBy: teacherId, finalizedAt: new Date() };
      let reviewedByHand = 0;
      let acceptedAsProposed = 0;
      let finalizedDirectly = 0;

      for (const result of all) {
        if (result.pipeline === 'investigator') {
          // §14.2: đường điều tra không ghi `teacher_review` cho bài tự quyết — chữ ký ở
          // `finalized_by`, điểm công bố là lượt tính mới nhất, ghi vào `finalized_computation_id`.
          if (result.status !== 'auto_approved' && result.status !== 'teacher_reviewed') continue;
          const latest = latestById.get(result.id) ?? null;
          const moved = await this.advance(result.id, [result.status], 'finalized', manager, {
            ...stamp,
            // Chỉ trỏ lượt tính MANG điểm; bài chấm tay mà lượt tính dưới sàn thì điểm công bố là điểm tay.
            finalizedComputationId: latest?.score != null ? latest.id : null,
          });
          if (!moved) {
            throw new ConflictException('Một bài vừa đổi trạng thái — hãy tải lại và chốt lại.');
          }
          if (result.status === 'auto_approved') finalizedDirectly++;
          else reviewedByHand++;
          continue;
        }
        if (result.status === 'auto_approved') {
          // A bulk-accepted result still gets a REAL review row carrying the
          // name of whoever pressed the button. Jumping straight to finalized
          // would leave a published score with nobody's name on it.
          await reviews.save(
            reviews.create({
              gradingResultId: result.id,
              teacherId,
              finalScore: String(result.aiTotalScore ?? 0),
              editedCriteria: (result.criterionResults ?? []) as unknown as Record<
                string,
                unknown
              >,
              // Chấp nhận nguyên đề xuất của AI, hàng loạt, bởi người bấm chốt.
              kind: 'bulk_accept',
            }),
          );
          if (
            !(await this.advance(
              result.id,
              ['auto_approved'],
              'teacher_reviewed',
              manager,
            ))
          ) {
            throw new ConflictException(
              'Một bài vừa đổi trạng thái — hãy tải lại và chốt lại.',
            );
          }
          acceptedAsProposed++;
        } else if (result.status === 'teacher_reviewed') {
          reviewedByHand++;
        } else {
          // finalized / exported: already published. This is the branch that
          // makes a second call harmless.
          continue;
        }

        if (
          !(await this.advance(result.id, ['teacher_reviewed'], 'finalized', manager, stamp))
        ) {
          throw new ConflictException(
            'Một bài vừa đổi trạng thái — hãy tải lại và chốt lại.',
          );
        }
      }

      // §2.2: lúc chốt, phiên chụp phiên bản bảng giá đang dùng — từ đó sửa giá không tự đổi gì ở
      // phiên này. Chỉ khi lượt này THỰC SỰ chốt: bấm lại trên phiên đã chốt không được dời ghim.
      if (session && reviewedByHand + acceptedAsProposed + finalizedDirectly > 0) {
        const price = await currentPriceVersion(manager, session.teacher_id);
        await manager.query(`UPDATE examcollect.exam_session SET pinned_price_version_id = $2 WHERE id = $1`, [
          examSessionId,
          price?.id ?? null,
        ]);
      }

      return { reviewedByHand, acceptedAsProposed, finalizedDirectly };
    });
  }

  /**
   * The ONLY method allowed to change `grading_result.status`.
   *
   * Mirrors `ExamSessionService.finalizeExamSession`: an optimistic
   * `WHERE status IN (...)`, where `affected === 0` means the row was not in
   * the expected state. The transition map has a CODE copy in
   * `lifecycle/grading-transitions.ts` — for tests and screens — and an e2e
   * walks every pair so the two cannot drift; `advance` itself still does not
   * check the map. The trigger is where it is ENFORCED.
   */
  async advance(
    resultId: string,
    from: GradingResultStatus[],
    to: GradingResultStatus,
    // Both current callers — `review()` and `finalizeGrades()` — pass their
    // transaction manager, and must: without it these UPDATEs run on a
    // different connection and survive the rollback that was supposed to undo
    // them. The default is for a caller that genuinely needs no transaction,
    // and there is none today.
    manager: EntityManager = this.results.manager,
    // Sang `finalized` phải mang người ký tên trong CÙNG UPDATE — trigger vòng đời từ chối
    // bước chuyển thiếu nó (§14.2, §14.4).
    extra: AdvanceExtra = {},
  ): Promise<boolean> {
    return advanceStatus(manager, resultId, from, to, extra);
  }

  /**
   * A result's current score on the `one_shot` path: the newest review row that CARRIES a score,
   * or the AI's own. `error_exception` rows carry none (§14.1); skipping them here is the
   * `one_shot` half of §14.2 — the `investigator` half reads `score_computation` (step 3c).
   */
  async currentFinalScore(
    result: GradingResultEntity,
    manager: EntityManager = this.reviews.manager,
  ): Promise<number | null> {
    const latest = await manager
      .getRepository(TeacherReviewEntity)
      .createQueryBuilder('r')
      .where('r.grading_result_id = :id', { id: result.id })
      .andWhere('r.final_score IS NOT NULL')
      .orderBy('r.reviewed_at', 'DESC')
      .getOne();
    if (latest?.finalScore != null) {
      return Number(latest.finalScore);
    }
    return result.aiTotalScore === null ? null : Number(result.aiTotalScore);
  }

  /**
   * Checks the payload against THIS result's rubric and returns the total.
   *
   * Every criterion must be present: omitting one silently shrinks the total
   * and nobody notices. A graded rubric's criteria are immutable at the
   * database level (`trg_rubric_criterion_guard_immutable` raises once any
   * GradingResult cites that version), so this check has no race.
   */
  private async validateAndTotal(
    result: GradingResultEntity,
    dto: SubmitReviewDto,
    manager: EntityManager = this.criteria.manager,
  ): Promise<number> {
    const criteria = await manager.getRepository(RubricCriterionEntity).find({
      where: { rubricId: result.rubricIdVersion },
    });
    const byId = new Map(criteria.map((c) => [c.id, Number(c.maxPoints)]));

    const seen = new Set<string>();
    let total = 0;
    for (const entry of dto.criteria) {
      const maxPoints = byId.get(entry.criterionId);
      if (maxPoints === undefined) {
        throw new BadRequestException(
          'Có tiêu chí không thuộc rubric đã dùng để chấm bài này.',
        );
      }
      if (seen.has(entry.criterionId)) {
        throw new BadRequestException('Một tiêu chí bị khai hai lần.');
      }
      if (entry.points > maxPoints) {
        throw new BadRequestException(
          `Điểm của một tiêu chí vượt quá điểm tối đa (${maxPoints}).`,
        );
      }
      seen.add(entry.criterionId);
      total += entry.points;
    }

    if (seen.size !== criteria.length) {
      throw new BadRequestException(
        'Phải chấm đủ mọi tiêu chí của rubric — thiếu một tiêu chí là tổng bị tính hụt.',
      );
    }

    return Math.round(total * 100) / 100;
  }
}
