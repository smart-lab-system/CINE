import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { InjectDataSource } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { DataSource } from 'typeorm';
import { GradingResultEntity, type GradingResultStatus } from './entities/grading-result.entity';
import type { GradingPipeline, UngradableClass } from './grading-model.types';
import { GRADE_JOB_OPTIONS, GRADING_QUEUE, type GradeSubmissionJob } from './grading.queue';
import { usesAiGrading } from './ai-grading-courses';
import { isQsOnInvestigator, QS_ON_INVESTIGATOR_MESSAGE } from './qs-investigator-guard';
import { lockTeacherScoring } from './scoring/score-inputs';

/**
 * Chấm lại bài KHÔNG CHẤM ĐƯỢC do lỗi hệ thống (spec §2.3).
 *
 * Không nhầm với `grading-regrade.spec.ts`: file đó nói về lần chấm lại NỘI BỘ đúng một lần khi ≥ 50% dẫn
 * chứng không kiểm chứng được (T-G2-1b). Ở đây là giảng viên bấm nút, cho bài chưa có điểm nào.
 */
export interface RegradeSkip {
  resultId: string;
  /** Câu tiếng Việt để hiện thẳng cho giảng viên — không phải mã lỗi. */
  reason: string;
}

export interface RegradeOutcome {
  requeued: number;
  skipped: RegradeSkip[];
}

export const REGRADE_MESSAGES = {
  in_progress: 'Bài này đang được chấm — chưa cần chấm lại.',
  has_score:
    'Bài này đã có kết quả - chấm lại là đổi thước sau khi đã đo. Nếu điểm chưa đúng, hãy chấm thủ công: thao tác đó có ghi nhật ký.',
  submission_class:
    'Bài này không chấm được vì bài làm không đọc được - chấm lại sẽ ra đúng kết quả cũ, nên lối duy nhất là chấm thủ công.',
  not_ungradable: 'Bài này không ở trạng thái không chấm được.',
  force_not_allowed:
    'Không ép chấm lại bằng AI được ở trạng thái này (đã chốt / đang chấm / chưa có điểm AI).',
  force_published: 'Bài đã chốt điểm - không ép chấm lại bằng AI. Sửa tay nếu cần.',
  not_ai_course: 'Môn này chấm thủ công theo rubric - không chấm lại bằng AI.',
  // D10: rubric theo câu hỏi chưa chấm được bằng đường điều tra (cùng câu với chốt chặn ở startGrading).
  qs_on_investigator: QS_ON_INVESTIGATOR_MESSAGE,
} as const;

export type RegradeRefusal =
  | { code: 'in_progress'; status: 409; message: string }
  | { code: 'has_score'; status: 400; message: string }
  | { code: 'submission_class'; status: 400; message: string }
  | { code: 'not_ungradable'; status: 400; message: string }
  | { code: 'force_not_allowed'; status: 400; message: string }
  | { code: 'force_published'; status: 400; message: string }
  | { code: 'not_ai_course'; status: 400; message: string }
  | { code: 'qs_on_investigator'; status: 400; message: string };

/**
 * Bài này có được chấm lại không — và nếu không thì vì sao.
 *
 * Hàm THUẦN vì thứ tự kiểm là thứ dễ hỏng nhất ở đây: bấm hai lần thì lần hai bài đã ở `ai_grading` với lớp
 * lý do là NULL; kiểm "lớp ≠ system" TRƯỚC sẽ trả "bài làm không đọc được" — một lời nói dối. Trạng thái
 * phải đi trước, rồi điểm, rồi lớp.
 */
export function regradeRefusal(row: {
  status: GradingResultStatus;
  aiTotalScore: string | null;
  ungradableClass: UngradableClass | null;
  pipeline: GradingPipeline;
  rubricKind: 'qa' | 'qs';
}): RegradeRefusal | null {
  if (row.status === 'ai_grading' || row.status === 'ai_graded') {
    return { code: 'in_progress', status: 409, message: REGRADE_MESSAGES.in_progress };
  }
  if (row.status !== 'flagged_for_review' || row.aiTotalScore !== null) {
    return { code: 'has_score', status: 400, message: REGRADE_MESSAGES.has_score };
  }
  if (row.ungradableClass === 'submission') {
    return { code: 'submission_class', status: 400, message: REGRADE_MESSAGES.submission_class };
  }
  if (row.ungradableClass !== 'system') {
    return { code: 'not_ungradable', status: 400, message: REGRADE_MESSAGES.not_ungradable };
  }
  // Cuối cùng: mọi lý do khác thắng trước, để thông báo D10 chỉ hiện khi bài thực sự sẽ được xếp lại.
  if (isQsOnInvestigator(row)) {
    return { code: 'qs_on_investigator', status: 400, message: REGRADE_MESSAGES.qs_on_investigator };
  }
  return null;
}

/** Ép chấm lại bằng AI trên bài đã có điểm AI (chưa chốt). */
export function forceRegradeAiRefusal(row: {
  status: GradingResultStatus;
  aiTotalScore: string | null;
  courseCode?: string | null;
  pipeline: GradingPipeline;
  rubricKind: 'qa' | 'qs';
}): RegradeRefusal | null {
  if (!usesAiGrading(row.courseCode)) {
    return { code: 'not_ai_course', status: 400, message: REGRADE_MESSAGES.not_ai_course };
  }
  if (row.status === 'ai_grading' || row.status === 'ai_graded') {
    return { code: 'in_progress', status: 409, message: REGRADE_MESSAGES.in_progress };
  }
  if (row.status === 'finalized' || row.status === 'exported') {
    return { code: 'force_published', status: 400, message: REGRADE_MESSAGES.force_published };
  }
  if (
    (row.status !== 'flagged_for_review' && row.status !== 'auto_approved') ||
    row.aiTotalScore === null
  ) {
    return { code: 'force_not_allowed', status: 400, message: REGRADE_MESSAGES.force_not_allowed };
  }
  if (isQsOnInvestigator(row)) {
    return { code: 'qs_on_investigator', status: 400, message: REGRADE_MESSAGES.qs_on_investigator };
  }
  return null;
}

/** Dòng cần để quyết định và để xếp job — một câu SQL, kèm mã môn. */
export const REGRADE_ROW_SQL = `
  SELECT g.id, g.status, g.ai_total_score, g.ungradable_class, g.ungradable_reason,
         g.submission_id, g.rubric_id_version, g.pipeline, r.kind AS rubric_kind,
         rd.required_filename, rd.deliverable_type, c.code AS course_code
    FROM examcollect.grading_result g
    JOIN examcollect.rubric r ON r.id = g.rubric_id_version
    JOIN examcollect.submission s ON s.id = g.submission_id
    JOIN examcollect.required_deliverable rd ON rd.id = s.required_deliverable_id
    JOIN examcollect.exam_session es ON es.id = s.exam_session_id
    JOIN examcollect.class cl ON cl.id = es.class_id
    LEFT JOIN examcollect.course c ON c.id = cl.course_id`;

interface RegradeRow {
  id: string;
  status: GradingResultStatus;
  aiTotalScore: string | null;
  ungradableClass: UngradableClass | null;
  submissionId: string;
  rubricId: string;
  pipeline: GradingPipeline;
  rubricKind: 'qa' | 'qs';
  requiredFilename: string;
  deliverableType: GradeSubmissionJob['deliverableType'];
  courseCode: string | null;
}

function toRow(raw: Record<string, unknown>): RegradeRow {
  return {
    id: raw.id as string,
    status: raw.status as GradingResultStatus,
    aiTotalScore: (raw.ai_total_score as string | null) ?? null,
    ungradableClass: (raw.ungradable_class as UngradableClass | null) ?? null,
    submissionId: raw.submission_id as string,
    rubricId: raw.rubric_id_version as string,
    pipeline: raw.pipeline as GradingPipeline,
    rubricKind: raw.rubric_kind as 'qa' | 'qs',
    requiredFilename: raw.required_filename as string,
    deliverableType: raw.deliverable_type as GradeSubmissionJob['deliverableType'],
    courseCode: (raw.course_code as string | null) ?? null,
  };
}

const SKIP_MOVED_ON = 'Bài đã đi tiếp — có lượt khác vừa xử lý nó.';

@Injectable()
export class RegradeService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    @InjectQueue(GRADING_QUEUE) private readonly queue: Queue<GradeSubmissionJob>,
  ) {}

  /** Quyền sở hữu do controller kiểm TRƯỚC (`findResultForOwner`); ở đây chỉ quyết được-hay-không. */
  async regradeOne(teacherId: string, resultId: string): Promise<RegradeOutcome> {
    const [raw] = await this.ds.query(`${REGRADE_ROW_SQL} WHERE g.id = $1`, [resultId]);
    if (!raw) throw new NotFoundException('Grading result not found');
    const row = toRow(raw);

    if (!usesAiGrading(row.courseCode)) {
      throw new BadRequestException(REGRADE_MESSAGES.not_ai_course);
    }
    const refusal = regradeRefusal(row);
    if (refusal) {
      throw refusal.status === 409
        ? new ConflictException(refusal.message)
        : new BadRequestException(refusal.message);
    }
    return this.requeue(teacherId, row);
  }

  /**
   * Ép chấm lại bằng AI bài ĐÃ CÓ ĐIỂM (flagged_for_review / auto_approved).
   * Xoá output AI trên cùng dòng, đưa về `ai_grading`, xếp job - cần xác nhận phía UI.
   */
  async regradeAiScored(teacherId: string, resultId: string): Promise<RegradeOutcome> {
    const [raw] = await this.ds.query(`${REGRADE_ROW_SQL} WHERE g.id = $1`, [resultId]);
    if (!raw) throw new NotFoundException('Grading result not found');
    const row = toRow(raw);

    const refusal = forceRegradeAiRefusal(row);
    if (refusal) {
      throw refusal.status === 409
        ? new ConflictException(refusal.message)
        : new BadRequestException(refusal.message);
    }
    return this.requeueForceAi(teacherId, row);
  }

  /**
   * Chấm lại MỌI bài lớp system của một phiên — tuỳ chọn chỉ những bài cùng `ungradable_reason`.
   *
   * Một `SELECT` lấy ứng viên rồi gọi `requeue` TUẦN TỰ từng bài, không `UPDATE … WHERE id IN (…)` hàng loạt:
   * mỗi dòng phải qua đúng một UPDATE có điều kiện (hai lượt bấm song song không tạo hai lượt chấm), và
   * `skipped` phải nói được bài NÀO bị bỏ vì sao — một mảng id trần nói không được.
   *
   * Lớp `submission` và bài đã có điểm không bao giờ lọt vào `SELECT`, nên cũng không bao giờ lọt vào lọc theo
   * lý do dù có trùng chữ.
   */
  async regradeUngradable(teacherId: string, examSessionId: string, reason: string | null): Promise<RegradeOutcome> {
    const [course] = await this.ds.query(
      `SELECT c.code AS course_code
         FROM examcollect.exam_session es
         JOIN examcollect.class cl ON cl.id = es.class_id
         LEFT JOIN examcollect.course c ON c.id = cl.course_id
        WHERE es.id = $1`,
      [examSessionId],
    );
    if (!usesAiGrading(course?.course_code ?? null)) {
      throw new BadRequestException(REGRADE_MESSAGES.not_ai_course);
    }

    const rows: Record<string, unknown>[] = await this.ds.query(
      `${REGRADE_ROW_SQL}
        WHERE s.exam_session_id = $1
          AND g.status = 'flagged_for_review'
          AND g.ungradable_class = 'system'
          AND g.ai_total_score IS NULL
          AND ($2::text IS NULL OR g.ungradable_reason = $2)
        ORDER BY g.id`,
      [examSessionId, reason],
    );
    const outcome: RegradeOutcome = { requeued: 0, skipped: [] };
    for (const raw of rows) {
      const one = await this.requeue(teacherId, toRow(raw));
      outcome.requeued += one.requeued;
      outcome.skipped.push(...one.skipped);
    }
    return outcome;
  }

  /**
   * Đưa MỘT bài về `ai_grading` rồi xếp job.
   *
   * UPDATE có điều kiện trong một transaction, dưới khoá chấm điểm của giảng viên (cùng thứ tự khoá với
   * `markUngradable` và `startAttempt`). Lớp và lý do bị xoá Ở CHÍNH CÂU LỆNH NÀY: `ck_grading_result_ungradable`
   * cấm một lớp đi kèm điểm, mà `gradeOneShot` không bao giờ xoá nó — giữ lại thì lần ghi điểm đầu tiên nổ.
   * Không dùng `advanceStatus`: `AdvanceExtra` không cho đặt các cột này.
   *
   * Đổi trạng thái TRƯỚC, xếp job SAU: `lockRunning` của đường điều tra đòi bài đang ở `ai_grading`.
   */
  private async requeue(teacherId: string, row: RegradeRow): Promise<RegradeOutcome> {
    // D10: đường hàng loạt đi qua đây chứ không qua `regradeRefusal`; bỏ qua từng dòng kèm lý do, không dừng cả lô.
    if (isQsOnInvestigator(row)) {
      return { requeued: 0, skipped: [{ resultId: row.id, reason: REGRADE_MESSAGES.qs_on_investigator }] };
    }
    const moved = await this.ds.transaction(async (m) => {
      await lockTeacherScoring(m, teacherId);
      const updated = await m
        .createQueryBuilder()
        .update(GradingResultEntity)
        .set({
          status: 'ai_grading',
          ungradableClass: null,
          ungradableReason: null,
          flagForReview: false,
          confidence: null,
          // Đồng hồ "đã chấm bao lâu" phải tính từ lần xếp hàng NÀY, không phải lần cũ.
          gradingTriggeredAt: () => 'NOW()',
        })
        .where('id = :id', { id: row.id })
        .andWhere("status = 'flagged_for_review'")
        .andWhere("ungradable_class = 'system'")
        .andWhere('ai_total_score IS NULL')
        .execute();
      return (updated.affected ?? 0) > 0;
    });
    if (!moved) return { requeued: 0, skipped: [{ resultId: row.id, reason: SKIP_MOVED_ON }] };

    await this.enqueue(teacherId, row);
    return { requeued: 1, skipped: [] };
  }

  /** Force: xoá điểm AI + đưa về ai_grading rồi enqueue. */
  private async requeueForceAi(teacherId: string, row: RegradeRow): Promise<RegradeOutcome> {
    if (isQsOnInvestigator(row)) {
      return { requeued: 0, skipped: [{ resultId: row.id, reason: REGRADE_MESSAGES.qs_on_investigator }] };
    }
    const moved = await this.ds.transaction(async (m) => {
      await lockTeacherScoring(m, teacherId);
      const updated = await m
        .createQueryBuilder()
        .update(GradingResultEntity)
        .set({
          status: 'ai_grading',
          aiTotalScore: null,
          criterionResults: [],
          modelUsed: null,
          confidence: null,
          advocateOpinion: null,
          advocateOutcome: null,
          contextUsedQuestion: null,
          contextUsedModelAnswer: null,
          selectedApproachKey: null,
          ungradableClass: null,
          ungradableReason: null,
          flagForReview: false,
          // Đồng hồ "đã chấm bao lâu" phải tính từ lần xếp hàng NÀY, không phải lần cũ.
          gradingTriggeredAt: () => 'NOW()',
        })
        .where('id = :id', { id: row.id })
        .andWhere('status IN (:...statuses)', {
          statuses: ['flagged_for_review', 'auto_approved'],
        })
        .andWhere('ai_total_score IS NOT NULL')
        .execute();
      return (updated.affected ?? 0) > 0;
    });
    if (!moved) return { requeued: 0, skipped: [{ resultId: row.id, reason: SKIP_MOVED_ON }] };

    await this.enqueue(teacherId, row);
    return { requeued: 1, skipped: [] };
  }

  /**
   * Xếp job cho một bài vừa được đưa về `ai_grading`.
   *
   * `jobId` cố định (`grade-<submissionId>`) là cách loại trùng — nhưng cũng là cái bẫy: BullMQ giữ job hoàn tất
   * 24 giờ (`removeOnComplete.age`) và job hỏng mãi mãi (`removeOnFail: false`), và `queue.add` cùng `jobId` với
   * một job ĐANG TỒN TẠI bị bỏ qua IM LẶNG. Một lượt "không chấm được" kết thúc bình thường (`finishUngradable`
   * không ném) nên job của nó là `completed`; không xoá nó thì bài kẹt ở `ai_grading` không job nào. Nếu
   * bước này lỗi giữa chừng thì `regradeStuck` là lưới cứu: nó cũng gỡ job `completed` cũ của dòng đang ở `ai_grading`.
   *
   * Job SỐNG thì để yên: nó đọc DB lúc chạy và chấm đúng bài này.
   */
  private async enqueue(teacherId: string, row: RegradeRow): Promise<void> {
    const jobId = `grade-${row.submissionId}`;
    const existing = await this.queue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (state === 'completed' || state === 'failed') {
        await existing.remove();
      } else if (state !== 'unknown') {
        return; // active / waiting / delayed / prioritized / waiting-children: đã có việc sắp chạy
      }
    }
    await this.queue.add(
      'grade-submission',
      {
        resultId: row.id,
        submissionId: row.submissionId,
        requiredFilename: row.requiredFilename,
        deliverableType: row.deliverableType,
        rubricId: row.rubricId,
        teacherId,
      } satisfies GradeSubmissionJob,
      { ...GRADE_JOB_OPTIONS, jobId },
    );
  }
}
