import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { GradingResultStatus } from '../entities/grading-result.entity';
import { TeacherReviewEntity } from '../entities/teacher-review.entity';
import type { ExceptionDirection } from '../grading-model.types';
import { GradingService } from '../grading.service';
import { advanceStatus } from '../lifecycle/advance';
import { scaleMaxHundredths } from '../qs/score-qs';
import { ErrorRuleService } from '../rules/error-rule.service';
import { formatHundredths, parseHundredths } from '../scoring/hundredths';
import { AuditLogService } from '../../admin/audit-log.service';
import { loadQsApproaches, rubricKindOfResult } from '../scoring/rubric-kind';
import { latestComputationRow, loadCurrentScore, lockTeacherScoring } from '../scoring/score-inputs';
import { ScoreService } from '../scoring/score.service';

/** Bỏ / giữ lỗi trên bài rubric theo câu hỏi (spec B §5.9). */
const QS_NO_ERRORS =
  'Bài chấm theo rubric theo câu hỏi không có lỗi để bỏ hay giữ — điểm theo cách giải và bước; sửa điểm bằng chấm tay cả bài';

/**
 * Trạng thái mà giảng viên sửa được một bài lẻ. `audit_pending` KHÔNG ở đây: bài đang kiểm mẫu đi
 * đường nhận xét kiểm mẫu (§8.1 — xem bài trước, xem kết luận sau), không đi đường sửa điểm.
 */
const EDITABLE: GradingResultStatus[] = ['auto_approved', 'flagged_for_review', 'teacher_reviewed'];

/**
 * Điểm đã công bố. CHẤM TAY vẫn được trên đó - đường sửa một bài lẻ sau khi chốt (khiếu nại, spec
 * UI 3.10), có nhật ký (review 3c I4). Bỏ / giữ lỗi thì không: nó cần một lượt tính lại, mà điểm
 * công bố của phiên đã chốt chỉ đổi qua *"áp giá mới cho phiên này"* (§2.2).
 */
const PUBLISHED: GradingResultStatus[] = ['finalized', 'exported'];

/**
 * Ngoại lệ hai cấp của §2.2 — cả hai là MỘT dòng `teacher_review` (Security rule 6), không sinh
 * luật nào (T-POL-6). Thao tác trên MỘT bài nên bài sang `teacher_reviewed`, kể cả khi lượt tính
 * ngay sau thoả công thức tự quyết: có người đã nhìn bài đó (§14.3, T-REVIEW-1).
 */
@Injectable()
export class ErrorExceptionService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly grading: GradingService,
    private readonly rules: ErrorRuleService,
    private readonly scores: ScoreService,
    private readonly audit: AuditLogService,
  ) {}

  /** *Bỏ lỗi này cho riêng bài này* (`exclude`) hay gỡ việc đó (`include`). Mọi lượt tính lại giữ nó. */
  async setErrorException(
    teacherId: string,
    resultId: string,
    ruleId: string,
    direction: ExceptionDirection,
  ): Promise<{ scoreHundredths: number | null; status: GradingResultStatus }> {
    await this.grading.findResultForOwner(resultId, teacherId);
    return this.ds.transaction(async (m) => {
      await this.rules.owned(m, teacherId, ruleId);
      const row = await this.lockEditable(m, teacherId, resultId);
      if (row.pipeline !== 'investigator') {
        throw new ConflictException('Chỉ bài chấm theo bảng lỗi mới bỏ hay giữ được một lỗi');
      }
      // Spec B §5.9: rubric theo câu hỏi chấm theo cách giải và bước, không theo lỗi. Từ chối TRƯỚC khi đọc lượt tính,
      // nên bài QS không bao giờ tới `recomputeOne` bên dưới (lượt tính lại theo bảng lỗi không có nghĩa với nó).
      if ((await rubricKindOfResult(m, resultId)) === 'qs') {
        throw new ConflictException(QS_NO_ERRORS);
      }
      const last = await latestComputationRow(m, resultId);
      if (!last || !last.breakdown.errors.some((e) => e.ruleId === ruleId)) {
        throw new BadRequestException('Lỗi này không có trong lượt tính mới nhất của bài');
      }
      await this.writeReview(m, {
        gradingResultId: resultId,
        teacherId,
        kind: 'error_exception',
        finalScore: null,
        errorRuleId: ruleId,
        direction,
      });
      const out = await this.scores.recomputeOne(m, resultId, 'error_exception', teacherId);
      await advanceStatus(m, resultId, ['auto_approved', 'flagged_for_review'], 'teacher_reviewed', { flagForReview: false });
      return { scoreHundredths: out.scoreHundredths, status: 'teacher_reviewed' };
    });
  }

  /**
   * *Chấm thủ công* - giảng viên đặt điểm cả bài. Từ đó không lượt tính lại nào đổi điểm bài này (§2.2).
   * Dùng được cho cả hai đường, và cho bài không chấm được lớp `submission`.
   */
  async setManualScore(
    teacherId: string,
    resultId: string,
    score: unknown,
  ): Promise<{ score: string; status: GradingResultStatus }> {
    const hundredths = readScore(score);
    await this.grading.findResultForOwner(resultId, teacherId);
    return this.ds.transaction(async (m) => {
      const row = await this.lockEditable(m, teacherId, resultId, PUBLISHED);
      const max = await this.manualScoreCeiling(m, resultId, row.rubric_id_version);
      if (hundredths > max) {
        throw new BadRequestException(`Điểm vượt trần của rubric (${formatHundredths(max)})`);
      }
      const formatted = formatHundredths(hundredths);
      // Điểm đã công bố đổi → nhật ký, CÙNG transaction (Security rule 4; spec UI 3.10). Đọc điểm
      // cũ TRƯỚC khi ghi dòng mới, không thì "điểm cũ" là chính điểm vừa ghi.
      const published = PUBLISHED.includes(row.status);
      const before = published ? await loadCurrentScore(m, resultId) : null;
      await this.writeReview(m, {
        gradingResultId: resultId,
        teacherId,
        kind: 'manual_score',
        finalScore: formatted,
        errorRuleId: null,
        direction: null,
      });
      if (published) {
        await this.audit.recordUserAction(
          {
            actorId: teacherId,
            action: 'grading_result.manual_score_after_finalize',
            targetType: 'grading_result',
            targetId: resultId,
            oldValue: { score: before?.value == null ? null : formatHundredths(Math.round(before.value * 100)) },
            newValue: { score: formatted },
          },
          m,
        );
        return { score: formatted, status: row.status };
      }
      await advanceStatus(m, resultId, ['auto_approved', 'flagged_for_review'], 'teacher_reviewed', { flagForReview: false });
      return { score: formatted, status: 'teacher_reviewed' };
    });
  }

  /**
   * Trần của chấm tay, phần trăm điểm, theo rubric ĐÃ GHIM của bài (`rubricKindOfResult`), cho cả hai đường:
   * - rubric theo câu hỏi: M = tổng cao nhất giữa các cách giải (`scaleMaxHundredths`), đúng thang mà cả đường điều tra
   *   lẫn đường một lượt chấm ("Tích lớn nhất": 7, không phải 28 = tổng mọi bước của mọi cách giải);
   * - rubric chung: tổng mọi tiêu chí, như trước spec B.
   */
  private async manualScoreCeiling(m: EntityManager, resultId: string, rubricId: string): Promise<number> {
    if ((await rubricKindOfResult(m, resultId)) === 'qs') {
      return scaleMaxHundredths(await loadQsApproaches(m, rubricId));
    }
    const [{ max }] = await m.query(
      `SELECT COALESCE(sum(max_points), 0)::text AS max FROM examcollect.rubric_criterion WHERE rubric_id = $1`,
      [rubricId],
    );
    return parseHundredths(max);
  }

  /** Khoá giảng viên (không lượt tính lại nào chen giữa) rồi khoá dòng, và đòi trạng thái sửa được. */
  private async lockEditable(
    m: EntityManager,
    teacherId: string,
    resultId: string,
    alsoAllowed: GradingResultStatus[] = [],
  ): Promise<{ pipeline: string; status: GradingResultStatus; rubric_id_version: string }> {
    await lockTeacherScoring(m, teacherId);
    const [row] = await m.query(
      `SELECT pipeline, status, rubric_id_version FROM examcollect.grading_result WHERE id = $1 FOR UPDATE`,
      [resultId],
    );
    if (!EDITABLE.includes(row.status) && !alsoAllowed.includes(row.status)) {
      throw new ConflictException(
        row.status === 'audit_pending'
          ? 'Bài đang trong mẫu kiểm — hãy ghi nhận xét kiểm mẫu trước'
          : `Bài đang ở trạng thái ${row.status} — không sửa điểm được ở đây`,
      );
    }
    return row;
  }

  private async writeReview(
    m: EntityManager,
    row: Pick<TeacherReviewEntity, 'gradingResultId' | 'teacherId' | 'kind' | 'finalScore' | 'errorRuleId' | 'direction'>,
  ): Promise<void> {
    // `edited_criteria = []`: dòng này không sửa verdict tiêu chí nào — calibration chỉ đọc mảng.
    // `reviewed_at = clock_timestamp()`: "ngoại lệ MỚI NHẤT thắng" phải theo thứ tự khoá, không
    // theo lúc transaction bắt đầu (`now()`, review C1).
    await m.query(
      `INSERT INTO examcollect.teacher_review
         (grading_result_id, teacher_id, final_score, kind, error_rule_id, direction, edited_criteria, reviewed_at)
       VALUES ($1, $2, $3, $4, $5, $6, '[]'::jsonb, clock_timestamp())`,
      [row.gradingResultId, row.teacherId, row.finalScore, row.kind, row.errorRuleId, row.direction],
    );
  }
}

function readScore(score: unknown): number {
  if (typeof score !== 'string') throw new BadRequestException('Điểm: chuỗi thập phân tối đa hai chữ số lẻ');
  try {
    return parseHundredths(score);
  } catch {
    throw new BadRequestException('Điểm: chuỗi thập phân tối đa hai chữ số lẻ, không âm');
  }
}
