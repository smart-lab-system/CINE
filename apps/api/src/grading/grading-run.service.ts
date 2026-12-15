import { BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { In, Repository } from 'typeorm';
import {
  GRADE_JOB_OPTIONS,
  GRADING_QUEUE,
  GradeSubmissionJob,
} from './grading.queue';
import { GradingResultEntity, GradingResultStatus } from './entities/grading-result.entity';
import { RubricCriterionEntity } from './entities/rubric-criterion.entity';
import { SubmissionEntity } from '../submission/entities/submission.entity';
import { ExamSessionEntity } from '../exam-session/entities/exam-session.entity';
import { RequiredDeliverableEntity } from '../exam-session/entities/required-deliverable.entity';
import { RubricService } from './rubric.service';
import { AnchorService } from './anchor.service';
import { GRADING_ANCHORS_ENABLED } from './grading.types';
import { usesAiGrading } from './ai-grading-courses';
import { pipelineFor } from './pipeline';
import type { JavaHarness } from '../sandbox/contract';
import type { GradingPipeline } from './grading-model.types';
import { isQsOnInvestigator, qsOnInvestigatorMessage, type BlockedCell } from './qs-investigator-guard';
import { ensureDefaultProblem, resolveProblemConfig } from './problem/resolve-problem-config';

export interface StartGradingResult {
  rubricId: string;
  rubricVersion: number;
  /**
   * ĐÃ XẾP HÀNG, không phải ĐÃ CHẤM — đổi nghĩa từ 2026-09-11 khi chấm
   * điểm chuyển lên BullMQ. Màn hình gọi route này phải đọc tiến độ từ
   * `GET /exam-sessions/:id/grading-progress`, không được coi response
   * này là "xong".
   *
   * Phiên chấm thủ công (môn ngoài whitelist AI): luôn `0` - bài đã ở
   * `flagged_for_review` chờ nhập điểm theo rubric.
   */
  queued: number;
  alreadyGraded: number;
  /** `manual` = không gọi LLM; `ai` = xếp hàng như cũ. */
  mode: 'ai' | 'manual';
}

/**
 * Cảnh báo khi một lượt bấm tạo ra quá nhiều job.
 *
 * Không CHẶN — giảng viên có 150 bài thật thì họ có quyền chấm cả 150.
 * Nhưng với model thật mỗi job là một lời gọi có tính phí, nên một lượt
 * lớn bất thường phải để lại dấu vết đọc được, thay vì chỉ hiện ra ở hoá
 * đơn cuối tháng.
 */
const LARGE_BATCH_WARNING = 100;

/**
 * Số bài mỗi lô khi `startGrading` tạo dòng và xếp hàng.
 *
 * Cùng con số với `INSERT_CHUNK` của `SessionRosterService`, và cố ý:
 * hai chỗ đều là "ghi một lô lớn trong một request đồng bộ", nên chúng
 * nên hỏng ở cùng một ngưỡng chứ không phải hai ngưỡng khác nhau.
 */
const START_GRADING_CHUNK = 100;

/** Cắt một mảng thành các lô kích thước `size`. */
function chunk<T>(rows: T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < rows.length; i += size) {
    batches.push(rows.slice(i, i + size));
  }
  return batches;
}

/**
 * Tiến độ chấm của một phiên.
 *
 * `total`/`pending`/`done`/`byStatus` đếm `grading_result` — CHÍNH XÁC
 * theo phiên. `queue` đếm TOÀN hàng đợi và chỉ trả lời "có đang kẹt
 * không"; tách riêng vì trộn chúng lại sẽ cho giảng viên A thấy tiến độ
 * của giảng viên B.
 */
export interface GradingProgress {
  total: number;
  pending: number;
  done: number;
  byStatus: Record<string, number>;
  queue: { waiting: number; active: number; failed: number };
}

/**
 * Một LƯỢT chấm: bắt đầu nó, và theo dõi nó tới khi xong.
 *
 * Tách khỏi `GradingService` vì hai trách nhiệm khác nhau, không phải vì
 * kích thước: file kia trả lời "chấm MỘT bài thế nào", file này trả lời
 * "một LƯỢT chấm đang ở đâu". Chúng thay đổi vì những lý do khác nhau và
 * được gọi từ những chỗ khác nhau — `gradeOneById` do worker gọi, còn
 * `startGrading` do một cú bấm của giảng viên.
 *
 * Ranh giới CLAUDE.md vẫn giữ nguyên: không gì ở đây với tới được từ
 * đường thu bài. `startGrading` chỉ được gọi bởi controller, từ một cú
 * bấm, và bởi không gì khác. Một bài nộp đạt `collected` kích hoạt đúng
 * KHÔNG GÌ CẢ.
 */
@Injectable()
export class GradingRunService {
  private readonly logger = new Logger(GradingRunService.name);

  constructor(
    @InjectRepository(GradingResultEntity)
    private readonly results: Repository<GradingResultEntity>,
    @InjectRepository(SubmissionEntity)
    private readonly submissions: Repository<SubmissionEntity>,
    @InjectRepository(RubricCriterionEntity)
    private readonly criteria: Repository<RubricCriterionEntity>,
    @InjectRepository(RequiredDeliverableEntity)
    private readonly deliverables: Repository<RequiredDeliverableEntity>,
    private readonly rubrics: RubricService,
    private readonly anchors: AnchorService,
    @InjectQueue(GRADING_QUEUE) private readonly queue: Queue<GradeSubmissionJob>,
  ) {}

  /**
   * The explicit action. Creates one grading result per collected
   * submission and grades them.
   *
   * Only `collected` submissions are eligible: `invalid` means a required
   * file was missing, and grading a submission that is not there produces a
   * zero that reads like a judgement about the work.
   *
   * Idempotent by omission — a submission that already has a result is
   * skipped rather than re-graded. A teacher clicking twice must not
   * produce two AI opinions on one piece of work, and re-grading is a
   * separate decision that would need its own audit trail.
   */
  /**
   * 5.2 — cổng bắt đầu chấm. Phiên một câu với một yêu cầu nộp chạy như cũ. Còn lại (nhiều yêu cầu nộp hoặc nhiều
   * câu) chỉ chạy khi đề cương đã xác nhận VÀ mỗi yêu cầu nộp ghép đúng một câu. Phiên cũ có nhiều yêu cầu nộp nhưng
   * một câu mặc định cũng bị chặn: câu đó không biết bài nào thuộc về nó.
   */
  private async assertRoutableForGrading(sessionId: string): Promise<void> {
    const [row] = await this.results.manager.query(
      `SELECT (SELECT COUNT(*)::int FROM examcollect.required_deliverable WHERE exam_session_id = $1) AS deliverables,
              (SELECT COUNT(*)::int FROM examcollect.exam_problem WHERE exam_session_id = $1) AS problems,
              (SELECT COUNT(DISTINCT required_deliverable_id)::int FROM examcollect.exam_problem
                WHERE exam_session_id = $1 AND required_deliverable_id IS NOT NULL) AS mapped,
              (SELECT blueprint_confirmed_at FROM examcollect.exam_session WHERE id = $1) AS confirmed`,
      [sessionId],
    );
    const deliverables = row.deliverables as number;
    const problems = row.problems as number;
    if (deliverables <= 1 && problems <= 1) return;
    // Mọi trường hợp còn lại cần đề cương đã xác nhận (quy tắc đã duyệt). Một câu với nhiều yêu cầu nộp thì sau khi xác
    // nhận mọi bài dùng câu mặc định, như phiên trộn cũ. Nhiều câu thì mỗi yêu cầu nộp phải ghép đúng một câu.
    if (row.confirmed === null) {
      throw new ConflictException(
        problems > 1
          ? `Phiên này có ${problems} câu và ${deliverables} yêu cầu nộp. Cần đề cương nhiều câu đã xác nhận, và mỗi yêu cầu nộp ghép đúng một câu — chưa bắt đầu chấm.`
          : `Phiên này có ${deliverables} yêu cầu nộp. Cần xác nhận đề cương trước khi bắt đầu chấm phiên nhiều yêu cầu nộp.`,
      );
    }
    if (problems <= 1) return;
    const oneToOne = problems === deliverables && (row.mapped as number) === deliverables;
    if (!oneToOne) {
      throw new ConflictException(
        `Phiên này có ${problems} câu và ${deliverables} yêu cầu nộp, nhưng chưa ghép đúng mỗi câu với một yêu cầu nộp — chưa bắt đầu chấm.`,
      );
    }
  }

  /** Mã môn catalog qua `class.course_id` - null nếu lớp legacy chưa gắn. */
  private async courseCodeOf(sessionId: string): Promise<string | null> {
    const [row] = await this.results.manager.query(
      `SELECT c.code AS course_code
         FROM examcollect.exam_session es
         JOIN examcollect.class cl ON cl.id = es.class_id
         LEFT JOIN examcollect.course c ON c.id = cl.course_id
        WHERE es.id = $1`,
      [sessionId],
    );
    return (row?.course_code as string | null | undefined) ?? null;
  }

  async startGrading(
    session: ExamSessionEntity,
    teacherId: string,
  ): Promise<StartGradingResult> {
    // The rubric this session is graded against was decided when the paper
    // was written, and is read back here — never resolved now. That is the
    // whole difference from the old findActive(courseId): editing the
    // course's rubric between two exams must not change how the earlier one
    // is graded, and a colleague teaching another class of the same course
    // must not be able to change it from under this session either.
    // 5.2: cổng bắt đầu chấm. Trước khi có định tuyến theo câu, mọi bài đều rơi vào câu mặc định (review C1).
    await this.assertRoutableForGrading(session.id);

    const aiMode = usesAiGrading(await this.courseCodeOf(session.id));

    // Cấu hình chấm đọc qua câu mặc định (P1a), không qua cột bí danh của phiên.
    const cfg = await resolveProblemConfig(this.results.manager, session.id);
    if (!cfg?.rubricId) {
      throw new BadRequestException(
        'Phiên thi này chưa gắn rubric — hãy gắn rubric trước khi chấm.',
      );
    }
    const rubric = await this.rubrics.findById(cfg.rubricId);
    if (!rubric) {
      // The FK is ON DELETE RESTRICT, so this is unreachable through any
      // supported path. Reported rather than assumed away: a 400 naming the
      // cause beats a TypeError on the next line.
      throw new BadRequestException(
        'Rubric của phiên thi này không còn tồn tại.',
      );
    }

    const criteria = await this.criteria.find({
      where: { rubricId: rubric.id },
      order: { createdAt: 'ASC' },
    });
    if (criteria.length === 0) {
      throw new BadRequestException('Rubric đang dùng không có tiêu chí nào.');
    }

    const collected = await this.submissions.find({
      where: { examSessionId: session.id, status: 'collected' },
    });
    if (collected.length === 0) {
      return {
        rubricId: rubric.id,
        rubricVersion: rubric.version,
        queued: 0,
        alreadyGraded: 0,
        mode: aiMode ? 'ai' : 'manual',
      };
    }

    // A3 — ĐÓNG BĂNG tập anchor TRƯỚC khi xếp bài nào vào hàng đợi.
    //
    // Thứ tự quan trọng: nếu chụp sau khi job đã chạy thì bài đầu tiên có
    // thể được chấm trước lúc có ảnh chụp, và nó sẽ chấm với tập anchor
    // khác 39 bài còn lại — đúng cái A3 sinh ra để chặn.
    //
    // Chỉ chụp khi anchor BẬT. Ghi một ảnh rỗng lúc đang tắt sẽ bị đọc
    // lại như "lúc đó rubric này chưa có lần sửa nào" vào ngày bật tính
    // năng — một sự thật lịch sử bịa ra, và không ai truy ngược được.
    if (GRADING_ANCHORS_ENABLED) {
      const anchors = await this.anchors.freezeFor(session.id, rubric.id);
      this.logger.log(
        `session ${session.id}: đóng băng ${anchors.length} anchor cho rubric v${rubric.version}`,
      );
    }

    const existing = await this.results.find({
      where: { submissionId: In(collected.map((s) => s.id)) },
      select: { submissionId: true },
    });
    const alreadyGraded = new Set(existing.map((row) => row.submissionId));
    const todo = collected.filter((submission) => !alreadyGraded.has(submission.id));

    // 5.2: mỗi bài vào CÂU ghép với yêu cầu nộp của nó; rubric và gói test lấy từ câu đó. Bài không có câu ghép (phiên
    // một câu cũ) rơi về câu mặc định như trước.
    const routedProblems: {
      id: string;
      ordinal: number;
      rubric_id: string | null;
      test_bundle_id: string | null;
      required_deliverable_id: string;
    }[] = await this.results.manager.query(
      `SELECT id, ordinal, rubric_id, test_bundle_id, required_deliverable_id FROM examcollect.exam_problem
        WHERE exam_session_id = $1 AND required_deliverable_id IS NOT NULL`,
      [session.id],
    );
    const routeByDeliverable = new Map(routedProblems.map((p) => [p.required_deliverable_id, p]));
    const routeOf = (submission: { requiredDeliverableId: string }) => routeByDeliverable.get(submission.requiredDeliverableId) ?? null;
    const rubricOf = (submission: { requiredDeliverableId: string }): string => routeOf(submission)?.rubric_id ?? rubric.id;
    // Bộ chạy gọi hàm Java của gói đã ghim cho từng bài (spec C, D4): gói của CÂU của bài; bài không có câu ghép dùng gói
    // của câu mặc định. Không có gói thì null, và Java rơi về one_shot như trước.
    const bundleIds = [...new Set([cfg.testBundleId, ...routedProblems.map((p) => p.test_bundle_id)])].filter(
      (b): b is string => b !== null,
    );
    const harnessRows: { id: string; harness: JavaHarness | null }[] =
      bundleIds.length === 0
        ? []
        : await this.results.manager.query(
            `SELECT id, harness FROM examcollect.grading_test_bundle WHERE id = ANY($1::uuid[])`,
            [bundleIds],
          );
    const harnessByBundle = new Map(harnessRows.map((r) => [r.id, r.harness ?? null]));
    const harnessOf = (submission: { requiredDeliverableId: string }): JavaHarness | null => {
      const bundle = routeOf(submission)?.test_bundle_id ?? cfg.testBundleId;
      return bundle ? (harnessByBundle.get(bundle) ?? null) : null;
    };

    // Loại và tên của mọi rubric sẽ dùng, để chốt chặn D10 (bên dưới) kiểm theo rubric của TỪNG bài.
    const rubricInfo = new Map<string, { kind: 'qa' | 'qs'; name: string }>([[rubric.id, { kind: rubric.kind, name: rubric.name }]]);
    // Rubric của từng câu được kiểm như rubric chính: có tiêu chí, và đóng băng anchor (nếu bật) trước khi xếp hàng.
    for (const rubricId of new Set(todo.map((submission) => rubricOf(submission)))) {
      if (rubricId === rubric.id) continue;
      const other = await this.rubrics.findById(rubricId);
      if (!other) {
        throw new BadRequestException('Rubric của một câu không còn tồn tại.');
      }
      rubricInfo.set(rubricId, { kind: other.kind, name: other.name });
      const otherCriteria = await this.criteria.find({ where: { rubricId } });
      if (otherCriteria.length === 0) {
        throw new BadRequestException('Rubric của một câu không có tiêu chí nào.');
      }
      if (GRADING_ANCHORS_ENABLED) {
        await this.anchors.freezeFor(session.id, rubricId);
      }
    }

    // The declared filename is the ONLY place the file's format is
    // recorded. A submission's storage key is
    // `submissions/{session}/{mssv}/{deliverableId}` — deliberately built
    // from ids so nothing user-typed can steer it, which also means it
    // carries no extension and cannot tell an extractor what it is holding.
    // Tên file VÀ loại bài nộp, cùng một lượt đọc: cả hai đều là thứ
    // giảng viên đã khai trước phiên thi, và cả hai đều phải đi theo job
    // để worker không phải hỏi lại DB.
    const deliverables = new Map(
      (await this.deliverables.find({ where: { examSessionId: session.id } })).map(
        (deliverable) => [
          deliverable.id,
          {
            requiredFilename: deliverable.requiredFilename,
            deliverableType: deliverable.deliverableType,
            language: deliverable.language,
          },
        ],
      ),
    );

    // D10 — rubric theo câu hỏi chưa chấm được bằng đường điều tra: đường đó nạp mọi tiêu chí của mọi cách giải và
    // ra điểm sai thang. Kiểm theo rubric đã giải ra của TỪNG bài (phiên nhiều câu có thể trộn loại), TRƯỚC kiểm gói
    // test (không để giảng viên ghim gói test cho một lượt rồi mới bị từ chối) và TRƯỚC khi ghi dòng nào: một bài bị
    // chặn thì cả lượt không bắt đầu. Môn chấm thủ công không chạy đường điều tra nên không bị chặn.
    if (aiMode) {
      const cells = new Map<string, BlockedCell>();
      for (const submission of todo) {
        const info = deliverables.get(submission.requiredDeliverableId);
        if (info === undefined) continue;
        const rubricId = rubricOf(submission);
        const used = rubricInfo.get(rubricId);
        if (used === undefined || !isQsOnInvestigator({ pipeline: pipelineFor({ ...info, bundleHarness: harnessOf(submission) }), rubricKind: used.kind })) continue;
        const route = routeOf(submission);
        const key = `${route?.id ?? 'default'}|${rubricId}`;
        const cell = cells.get(key) ?? {
          problemLabel: route ? `Câu ${route.ordinal}` : 'Câu mặc định',
          rubricName: used.name,
          submissions: 0,
        };
        cell.submissions += 1;
        cells.set(key, cell);
      }
      if (cells.size > 0) {
        throw new BadRequestException(qsOnInvestigatorMessage([...cells.values()]));
      }
    }

    // §14.3 — một phiên có bài đường điều tra mà chưa ghim gói test là
    // chưa đủ điều kiện bắt đầu chấm: InvestigationContextService sẽ trả
    // `ungradable/system` cho MỌI bài đó (§4.4), và phát hiện việc này SAU
    // khi đã xếp hàng chỉ khiến giảng viên đọc ra từng bài một thay vì một
    // thông báo rõ nghĩa trước khi bấm. Kiểm TRƯỚC khi ghi dòng nào.
    // 5.2: gói test của CÂU của bài (không phải câu mặc định) quyết định bài có thước hay không.
    // Môn chấm thủ công không chạy investigator → không đòi gói test.
    const needsBundle =
      aiMode &&
      todo.some((submission) => {
        const info = deliverables.get(submission.requiredDeliverableId);
        const bundle = routeOf(submission)?.test_bundle_id ?? cfg.testBundleId;
        return info !== undefined && pipelineFor({ ...info, bundleHarness: harnessOf(submission) }) === 'investigator' && !bundle;
      });
    if (needsBundle) {
      throw new BadRequestException(
        'Phiên này có bài chấm bằng đường điều tra (code) nhưng chưa ghim gói test — hãy tạo, duyệt và ghim một gói test trước khi bắt đầu chấm.',
      );
    }

    // MỌI dòng `grading_result` được tạo NGAY ĐÂY, đồng bộ, trước khi
    // job nào chạy — và đó là phần quan trọng nhất của việc chuyển sang
    // hàng đợi, không phải một chi tiết tối ưu.
    //
    // Nếu để `gradeOne` tạo dòng bên trong worker (như trước khi có hàng
    // đợi, khi nó chạy inline nên không khác gì), thì một job đã xếp
    // hàng mà chưa được nhặt sẽ KHÔNG có dòng nào. `finalizeGrades` truy
    // theo `exam_session_id` và chỉ thấy những bài đã chấm xong — nên nó
    // chốt sạch chúng và 28 bài còn lại trở nên VÔ HÌNH: không bị bỏ
    // qua, không bị chốt 0 điểm, chỉ đơn giản là không có mặt. Worker
    // chấm chúng sau đó và chúng nằm lại ở `auto_approved` vĩnh viễn,
    // trên một phiên mà giảng viên tin là đã đóng.
    //
    // Tạo trước làm `BLOCKS_FINALIZE` (đã có sẵn, gồm `ai_grading`) hoạt
    // động đúng như thiết kế mà không sửa một dòng nào ở
    // TeacherReviewService — guard hỏi DB, nơi sự thật vốn đã ở đó, thay
    // vì phải hỏi Redis.
    //
    // Và nó cho luôn nguồn tiến độ per-session: đếm `grading_result`
    // theo status là chính xác, đầy đủ ngay khi hàm này trả về, và sống
    // sót cả khi Redis bị xoá. `queue.getJobCounts()` KHÔNG dùng được
    // cho việc đó — nó đếm toàn hàng đợi, nên hai giảng viên chấm cùng
    // lúc sẽ thấy tiến độ của nhau.
    // Chia lô — cùng con số và cùng lý do như `SessionRosterService`:
    // việc tạo dòng đồng bộ dời chi phí vào chính request của giảng
    // viên, và một phiên 150 bài là 150 dòng trong MỘT câu lệnh, mỗi
    // dòng kiểm ba khoá ngoại RESTRICT cộng chỉ mục duy nhất mới. Ở quy
    // mô đồ án thì chưa nổ; chia lô loại hẳn class lỗi thay vì để nó
    // chờ tới phiên lớn nhất trong năm.
    // Câu của mọi dòng kết quả mới: câu mặc định của phiên (P1a).
    const problemId = await ensureDefaultProblem(this.results.manager, session.id);
    // Id dòng chấm theo bài, để job tra kết quả theo id (bẫy 1, §9).
    const resultIdBySubmission = new Map<string, string>();
    for (const batch of chunk(todo, START_GRADING_CHUNK)) {
      const saved = await this.results.save(
        batch.map((submission) =>
          this.results.create({
            submissionId: submission.id,
            problemId: routeOf(submission)?.id ?? problemId,
            rubricIdVersion: rubricOf(submission),
            gradingTriggeredBy: teacherId,
            status: 'ai_grading',
            // AI: pipeline theo deliverable. Chấm thủ công: luôn one_shot (form tiêu chí).
            pipeline: aiMode
              ? pipelineFor({
                  ...(deliverables.get(submission.requiredDeliverableId) ?? {
                    deliverableType: 'document',
                    language: null,
                  }),
                  bundleHarness: harnessOf(submission),
                })
              : 'one_shot',
          }),
        ),
      );
      for (const row of saved) resultIdBySubmission.set(row.submissionId, row.id);
    }

    if (!aiMode) {
      // Chấm thủ công: không enqueue. Đưa sang flagged (không ungradableReason) để
      // UI xếp "cần bạn xem" và form rubric - không lẫn "không chấm được".
      const manualIds = [...resultIdBySubmission.values()];
      for (const batch of chunk(manualIds, START_GRADING_CHUNK)) {
        await this.results
          .createQueryBuilder()
          .update()
          .set({ status: 'flagged_for_review', flagForReview: true, confidence: '0' })
          .where('id IN (:...ids)', { ids: batch })
          .andWhere("status = 'ai_grading'")
          .execute();
      }
      this.logger.log(
        `session ${session.id}: mở chấm thủ công ${todo.length} bài (môn ngoài whitelist AI)`,
      );
      return {
        rubricId: rubric.id,
        rubricVersion: rubric.version,
        queued: 0,
        alreadyGraded: alreadyGraded.size,
        mode: 'manual',
      };
    }

    const resultIdOf = (submissionId: string): string => {
      const id = resultIdBySubmission.get(submissionId);
      if (!id) throw new Error(`không có dòng chấm cho bài ${submissionId} vừa tạo`);
      return id;
    };
    // `addBulk` cũng chia lô: nó là MỘT pipeline Redis, nên một lô lớn
    // là một gói lớn và một lần chờ dài.
    for (const batch of chunk(todo, START_GRADING_CHUNK)) {
      await this.queue.addBulk(
        batch.map((submission) => ({
          name: 'grade-submission',
          data: {
            resultId: resultIdOf(submission.id),
            submissionId: submission.id,
            requiredFilename:
              deliverables.get(submission.requiredDeliverableId)?.requiredFilename ?? '',
            deliverableType:
              deliverables.get(submission.requiredDeliverableId)?.deliverableType ?? 'document',
            rubricId: rubricOf(submission),
            teacherId,
          } satisfies GradeSubmissionJob,
          opts: {
            ...GRADE_JOB_OPTIONS,
            // jobId theo submission: BullMQ bỏ qua job trùng id, nên bấm
            // "Bắt đầu chấm" hai lần không tạo hai lượt chấm cho một bài —
            // tầng phòng thứ hai sau bộ lọc `alreadyGraded` ở trên.
            // Dấu gạch nối, KHÔNG phải dấu hai chấm: BullMQ 6 từ chối
            // jobId chứa ":" ("Custom Id cannot contain :") — nó dùng ký
            // tự đó cho khoá Redis của chính mình.
            jobId: `grade-${submission.id}`,
          },
        })),
      );
    }

    this.logger.log(
      `session ${session.id}: xếp hàng ${todo.length} bài` +
        (todo.length >= LARGE_BATCH_WARNING
          ? ` — LƯỢT LỚN, mỗi bài là một lời gọi model có tính phí`
          : ''),
    );

    return {
      rubricId: rubric.id,
      rubricVersion: rubric.version,
      // `queued` từ nay nghĩa là ĐÃ XẾP HÀNG, không phải ĐÃ CHẤM. Đây là
      // thay đổi hợp đồng API, và màn hình gọi nó phải đọc tiến độ từ
      // `GET /exam-sessions/:id/grading-progress` thay vì tin rằng
      // response này nghĩa là xong.
      queued: todo.length,
      alreadyGraded: alreadyGraded.size,
      mode: 'ai',
    };
  }

  /**
   * Xếp hàng lại những bài đang treo ở `ai_grading` mà queue không còn job.
   *
   * CÁI CỨU THẬT LÀ DB, KHÔNG PHẢI QUEUE. `grading_result` được tạo đồng
   * bộ TRƯỚC khi xếp hàng (xem `startGrading`), nên sự thật nằm ở Postgres.
   * Redis mất sạch thì các dòng vẫn ở `ai_grading` — chỉ là không còn job
   * nào để chấm chúng, và thanh tiến độ đứng yên mãi mãi.
   *
   * An toàn khi chạy lặp vô hạn, nhờ hai lớp đã có sẵn: `jobId =
   * grade-${submissionId}` khiến BullMQ tự loại trùng, và `gradeOneById`
   * thoát sớm khi `aiTotalScore` đã có.
   *
   * MỘT ROUTE GIẢNG VIÊN BẤM, không phải `@Interval` tự chạy — theo
   * §7.1.3, chấm điểm là hành động chủ động của giảng viên, kể cả khi là
   * chấm lại. Một job nền tự xếp hàng lại sẽ âm thầm tiêu tiền model cho
   * những bài mà có thể không ai còn muốn chấm.
   */
  async regradeStuck(
    session: ExamSessionEntity,
    teacherId: string,
  ): Promise<{ stuck: number; requeued: number }> {
    if (!usesAiGrading(await this.courseCodeOf(session.id))) {
      throw new ConflictException(
        'Phiên môn này chấm thủ công theo rubric - không xếp lại hàng đợi AI.',
      );
    }

    const stuck = await this.results
      .createQueryBuilder('g')
      .innerJoin('submission', 's', 's.id = g.submission_id')
      .innerJoin('rubric', 'r', 'r.id = g.rubric_id_version')
      .select([
        'g.id AS id',
        'g.submission_id AS submission_id',
        'g.rubric_id_version AS rubric_id',
        'g.pipeline AS pipeline',
        'r.kind AS rubric_kind',
        'r.name AS rubric_name',
      ])
      .where('s.exam_session_id = :sessionId', { sessionId: session.id })
      .andWhere('g.status = :status', { status: 'ai_grading' })
      .getRawMany<{
        id: string;
        submission_id: string;
        rubric_id: string;
        pipeline: GradingPipeline;
        rubric_kind: 'qa' | 'qs';
        rubric_name: string;
      }>();

    if (stuck.length === 0) {
      return { stuck: 0, requeued: 0 };
    }

    // D10: dòng đã tồn tại từ trước chốt chặn (hoặc dữ liệu dựng tay) mà đi đường điều tra với rubric theo câu hỏi thì
    // xếp lại sẽ chấm sai thang. Một dòng bị chặn thì KHÔNG xếp lại dòng nào: không xếp lại một nửa.
    const blocked = new Map<string, BlockedCell>();
    for (const row of stuck) {
      if (!isQsOnInvestigator({ pipeline: row.pipeline, rubricKind: row.rubric_kind })) continue;
      const cell = blocked.get(row.rubric_id) ?? { problemLabel: 'Bài treo', rubricName: row.rubric_name, submissions: 0 };
      cell.submissions += 1;
      blocked.set(row.rubric_id, cell);
    }
    if (blocked.size > 0) {
      throw new BadRequestException(qsOnInvestigatorMessage([...blocked.values()]));
    }

    // Chỉ xếp lại những bài KHÔNG còn job sống. Một bài đang được worker
    // chấm dở cũng ở `ai_grading`, và xếp lại nó là tự tạo ra đúng cái
    // lượt chấm trùng mà `jobId` sinh ra để chặn — chặn được, nhưng lúc
    // đó con số trả về cho giảng viên sẽ nói dối.
    const deliverables = new Map(
      (await this.deliverables.find({ where: { examSessionId: session.id } })).map((d) => [
        d.id,
        { requiredFilename: d.requiredFilename, deliverableType: d.deliverableType },
      ]),
    );
    const submissions = await this.submissions.find({
      where: { id: In(stuck.map((row) => row.submission_id)) },
    });
    const byId = new Map(submissions.map((s) => [s.id, s]));

    let requeued = 0;
    for (const row of stuck) {
      const jobId = `grade-${row.submission_id}`;
      const existing = await this.queue.getJob(jobId);
      if (existing) {
        // `removeOnFail: false` giữ job đã chết hẳn lại trong Redis để
        // điều tra, nên `getJob` trả về chúng y như job đang sống. Bỏ qua
        // theo sự tồn tại thôi thì route này thành vô dụng ĐÚNG LÚC nó
        // cần nhất: bài hết retry là bài chắc chắn treo.
        //
        // Job đã xong thường đi cùng dòng đã rời `ai_grading`, nên không
        // lọt vào truy vấn ở trên. NGOẠI LỆ là chấm lại (G3): dòng được đưa
        // về `ai_grading` trong khi job `completed` của lượt TRƯỚC còn nằm
        // đó, và nếu `enqueue` của chấm lại lỗi giữa chừng thì chính route
        // này là lưới cứu. Dòng ở `ai_grading` mà job đã `completed` thì job
        // ấy là của lượt cũ. Vậy chỉ còn một ca bỏ qua: đang chạy hoặc
        // đang chờ. Job đã chết hay đã xong thì xoá rồi xếp lại, vì `jobId`
        // trùng sẽ bị BullMQ từ chối nếu bản cũ còn nằm đó.
        if (!(await existing.isFailed()) && !(await existing.isCompleted())) {
          continue;
        }
        await existing.remove();
      }
      const submission = byId.get(row.submission_id);
      if (!submission) {
        continue;
      }
      const deliverable = deliverables.get(submission.requiredDeliverableId);
      await this.queue.add(
        'grade-submission',
        {
          resultId: row.id,
          submissionId: row.submission_id,
          requiredFilename: deliverable?.requiredFilename ?? '',
          deliverableType: deliverable?.deliverableType ?? 'document',
          rubricId: row.rubric_id,
          teacherId,
        } satisfies GradeSubmissionJob,
        { ...GRADE_JOB_OPTIONS, jobId },
      );
      requeued += 1;
    }

    this.logger.log(
      `session ${session.id}: ${stuck.length} bài treo ở ai_grading, xếp hàng lại ${requeued}`,
    );
    return { stuck: stuck.length, requeued };
  }

  /**
   * Tiến độ chấm của MỘT phiên.
   *
   * Đếm `grading_result`, KHÔNG đếm job: mọi dòng đã tồn tại từ lúc
   * `startGrading` trả về (xem lý do dài ở đó), nên con số này đầy đủ ngay
   * lập tức và sống sót cả khi Redis bị xoá.
   *
   * `queue` là câu hỏi KHÁC — "hàng đợi có đang kẹt không" — và cố ý tách
   * riêng: `getJobCounts()` đếm TOÀN hàng đợi chứ không theo phiên, nên
   * trộn hai con số sẽ cho giảng viên A thấy tiến độ của giảng viên B.
   */
  async progress(examSessionId: string): Promise<GradingProgress> {
    const rows = await this.results
      .createQueryBuilder('g')
      .innerJoin('submission', 's', 's.id = g.submission_id')
      .select('g.status', 'status')
      .addSelect('COUNT(*)::int', 'count')
      // Quyền sở hữu đã được controller kiểm bằng `findEntityForOwner`,
      // đúng khuôn mà `finalizeGrades` và `listResults` dùng — không
      // dựng bản sao thứ hai của luật đó ở đây.
      .where('s.exam_session_id = :id', { id: examSessionId })
      .groupBy('g.status')
      .getRawMany<{ status: GradingResultStatus; count: number }>();

    const byStatus = Object.fromEntries(rows.map((row) => [row.status, row.count])) as Record<
      GradingResultStatus,
      number | undefined
    >;
    const total = rows.reduce((sum, row) => sum + row.count, 0);
    const pending = byStatus.ai_grading ?? 0;

    const counts = await this.queue.getJobCounts('waiting', 'active', 'failed');

    return {
      total,
      pending,
      done: total - pending,
      byStatus: Object.fromEntries(rows.map((row) => [row.status, row.count])),
      // TOÀN hàng đợi, không theo phiên — chỉ để trả lời "hàng đợi có
      // đang kẹt không", không bao giờ để vẽ thanh tiến độ.
      queue: {
        waiting: counts.waiting ?? 0,
        active: counts.active ?? 0,
        failed: counts.failed ?? 0,
      },
    };
  }
}
