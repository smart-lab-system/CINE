import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { ExamSessionService } from '../exam-session/exam-session.service';
import { GradingService } from './grading.service';
import { GradingRunService } from './grading-run.service';
import { GradingSummaryService } from './grading-summary.service';
import { GradingReferenceService } from './grading-reference.service';
import { ProblemService } from './problem/problem.service';
import { SubmissionTextService } from './submission-text.service';
import { UpsertGradingReferenceDto } from './dto/upsert-grading-reference.dto';
import { ConfirmAnswerSourceDto, RequestAnswerSourceUploadDto } from './dto/answer-source.dto';
import { RubricService } from './rubric.service';
import { TeacherReviewService } from './teacher-review.service';
import { RenameRubricDto, SaveRubricDto } from './dto/rubric.dto';
import { SetSessionRubricDto } from './dto/set-session-rubric.dto';
import { DeclareLanguageDto } from './dto/declare-language.dto';
import { DeliverableLanguageService } from './deliverable-language.service';
import { SubmitReviewDto } from './dto/submit-review.dto';
import { BulkReviewDto } from './dto/bulk-review.dto';
import { BulkReviewService } from './bulk-review.service';
import { GRADING_LOCKED_MESSAGE } from './grading-lock';
import { ErrorExceptionDto } from './review/dto/error-exception.dto';
import { ManualScoreDto } from './review/dto/manual-score.dto';
import { ErrorExceptionService } from './review/error-exception.service';
import { ScoreService } from './scoring/score.service';
import { loadResultDetail } from './scoring/result-detail';
import { AutoBreakerService } from './auto-breaker/auto-breaker.service';
import { ReviewGroupService } from './review-group/review-group.service';
import type { ReviewGroup } from './review-group/review-group.types';
import { ReviewGroupConfirmService, type ConfirmOutcome } from './review-group/review-group-confirm.service';
import { ConfirmReviewGroupDto } from './review-group/dto/confirm-review-group.dto';
import { TeacherAiAgentsService } from './ai-agents/teacher-ai-agents.service';
import { SetSessionAiAgentDto } from './ai-agents/teacher-ai-agents.dto';

/**
 * The grading side of the API.
 *
 * `start-grading` is the boundary CLAUDE.md draws between the two
 * pipelines, and it exists as a route precisely so that it CANNOT be
 * reached from collection: a submission becoming `collected` calls nothing.
 * Someone has to click.
 */
@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
export class GradingController {
  constructor(
    private readonly grading: GradingService,
    private readonly gradingRun: GradingRunService,
    private readonly rubrics: RubricService,
    private readonly teacherReviews: TeacherReviewService,
    private readonly examSessions: ExamSessionService,
    private readonly references: GradingReferenceService,
    private readonly submissionText: SubmissionTextService,
    private readonly bulkReviews: BulkReviewService,
    private readonly errorExceptions: ErrorExceptionService,
    private readonly scores: ScoreService,
    private readonly deliverableLanguage: DeliverableLanguageService,
    private readonly summaries: GradingSummaryService,
    private readonly problems: ProblemService,
    private readonly autoBreakers: AutoBreakerService,
    private readonly reviewGroups: ReviewGroupService,
    private readonly reviewGroupConfirms: ReviewGroupConfirmService,
    private readonly teacherAiAgents: TeacherAiAgentsService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  /**
   * Không có `courseId`: rubric của chính người gọi.
   * `scope=question`: thư viện rubric theo câu hỏi (của mình, cộng QS đang
   * dùng của giảng viên khác ở môn mình dạy).
   * Có `courseId`: rubric gắn được vào phiên của môn đó (của mình, cộng QS
   * đang dùng của giảng viên khác cùng môn).
   *
   * Đường dẫn cũ là `courses/:courseId/rubrics`, và nó là cái bẫy tệ nhất
   * của đợt thu hẹp master data: hai route rubric nằm trong controller
   * CHẤM ĐIỂM chứ không nằm trong `course.controller.ts`, nên xoá cả
   * controller môn học vẫn để chúng lại - và chúng vẫn biên dịch được cho
   * tới lúc chạy thật.
   */
  @Get('rubrics')
  @Roles('teacher')
  listRubrics(
    @Req() req: Request,
    @Query('courseId') courseId?: string,
    @Query('scope') scope?: string,
  ) {
    if (scope === 'question') {
      return this.rubrics.listQuestionRubrics(req.user!.sub);
    }
    if (scope !== undefined && scope !== '') {
      throw new BadRequestException('scope không hợp lệ.');
    }
    if (courseId === undefined || courseId === '') {
      return this.rubrics.listForTeacher(req.user!.sub);
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(courseId)) {
      throw new BadRequestException('courseId không hợp lệ.');
    }
    return this.rubrics.listAttachableForCourse(req.user!.sub, courseId);
  }

  @Get('rubrics/:id')
  @Roles('teacher')
  getRubric(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    return this.rubrics.findOneForTeacher(id, req.user!.sub);
  }

  /**
   * Tóm tắt chấm điểm của MỌI phiên của người gọi — nguồn của trang danh sách phiên chấm.
   *
   * Đường dẫn cố ý là `grading/sessions-summary`, không phải `exam-sessions/sessions-summary`:
   * `GET exam-sessions/:id` của ExamSessionController sẽ bắt chuỗi đó như một `:id` rồi
   * `ParseUUIDPipe` trả 400.
   */
  @Get('grading/sessions-summary')
  @Roles('teacher')
  async sessionsSummary(@Req() req: Request) {
    return { items: await this.summaries.summarizeForTeacher(req.user!.sub) };
  }

  /**
   * Cầu dao tự chốt đang mở của CHÍNH người gọi (spec 2026-10-21 §5.3). Đường chữ cấp gốc, không route tham số nào
   * che được (`grep -rn "auto-breakers" src` chỉ ra controller này).
   */
  @Get('auto-breakers')
  @Roles('teacher')
  listAutoBreakers(@Req() req: Request) {
    return this.autoBreakers.listOpen(req.user!.sub);
  }

  /** Bật lại một cầu dao của chính người gọi: cầu dao người khác → 404; đã bật lại rồi → 409. Không tính lại bài. */
  @Post('auto-breakers/:id/reset')
  @Roles('teacher')
  @HttpCode(204)
  async resetAutoBreaker(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request): Promise<void> {
    await this.autoBreakers.reset(req.user!.sub, id, req.user!.sub);
  }

  /**
   * Saves a new VERSION. There is no route that edits criteria in place:
   * editing criteria a result already points at is what Security rule 7
   * forbids, so "edit" and "new version" are the same act. Đổi tên đi qua PATCH.
   */
  @Post('rubrics')
  @Roles('teacher')
  saveRubric(@Body() dto: SaveRubricDto, @Req() req: Request) {
    return this.rubrics.saveNewVersion(req.user!.sub, dto);
  }

  /**
   * Đổi tên rubric đang gắn câu. Không tạo phiên bản mới và không sửa tiêu chí.
   */
  @Patch('rubrics/:id')
  @Roles('teacher')
  renameRubric(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RenameRubricDto,
    @Req() req: Request,
  ) {
    return this.rubrics.rename(req.user!.sub, id, dto.name);
  }

  /**
   * The explicit teacher action. Never automatic, never chained from
   * collection — a session can sit `completed` for a week before anyone
   * presses this.
   */
  @Post('exam-sessions/:id/start-grading')
  @Roles('teacher')
  @HttpCode(200)
  async startGrading(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.gradingRun.startGrading(session, req.user!.sub);
  }

  /**
   * Changes which rubric a session will be graded against — until the first
   * result exists, then never again.
   *
   * Lives on GradingController rather than ExamSessionController because
   * GradingModule imports ExamSessionModule in one direction; a route
   * needing rubric knowledge on the session controller would invert that.
   * The path is still `exam-sessions/...`, exactly like `start-grading`
   * above — this controller carries no prefix.
   *
   * The 409 is the point: once a GradingResult cites a rubric version,
   * swapping the session's rubric rewrites what was already decided, which
   * is what Security rule 7 exists to prevent.
   */
  @Patch('exam-sessions/:id/rubric')
  @Roles('teacher')
  async setSessionRubric(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetSessionRubricDto,
    @Req() req: Request,
  ) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    if (await this.grading.isGradingLocked(session.id)) {
      throw new ConflictException(`${GRADING_LOCKED_MESSAGE} — không đổi được rubric nữa.`);
    }
    return this.examSessions.setRubric(session, dto.rubricId);
  }

  /**
   * Gắn hoặc gỡ AI Agent tùy chỉnh cho một phiên thi trước khi bắt đầu chấm.
   * Áp dụng đúng luật khoá 409 giống `PATCH .../rubric`.
   */
  @Patch('exam-sessions/:id/ai-agent')
  @Roles('teacher')
  async setSessionAiAgent(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetSessionAiAgentDto,
    @Req() req: Request,
  ) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    if (await this.grading.isGradingLocked(session.id)) {
      throw new ConflictException(`${GRADING_LOCKED_MESSAGE} — không đổi được AI Agent nữa.`);
    }
    if (dto.aiAgentId) {
      await this.teacherAiAgents.verifyOwnedEnabledAgent(dto.aiAgentId, req.user!.sub);
    }
    return this.examSessions.setAiAgent(session, dto.aiAgentId ?? null);
  }

  /**
   * Khai ngôn ngữ của MỘT yêu cầu nộp code (G1 §3). Ở controller chấm điểm, cùng chỗ với `PATCH …/rubric`, vì cần
   * luật khoá của module này. Trả `{ id, language, pipeline }` — `pipeline` do backend tính (`pipelineFor`).
   */
  @Patch('exam-sessions/:id/deliverables/:deliverableId')
  @Roles('teacher')
  async declareDeliverableLanguage(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('deliverableId', ParseUUIDPipe) deliverableId: string,
    @Body() dto: DeclareLanguageDto,
    @Req() req: Request,
  ) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.deliverableLanguage.declare(session, deliverableId, dto.language);
  }

  /**
   * One review of one result. Creates a TeacherReview row — it NEVER
   * overwrites GradingResult (Security rule 6, and
   * guard_grading_result_ai_immutable refuses if anything tries).
   *
   * Checks in order: who are you (404/403) → is this possible at all (409) →
   * is the input valid (400). The status gate is the middle one, and it is
   * what stops a review being written while the AI is still grading.
   */
  @Post('grading-results/:id/review')
  @Roles('teacher')
  async submitReview(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SubmitReviewDto,
    @Req() req: Request,
  ) {
    const result = await this.grading.findResultForOwner(id, req.user!.sub);
    return this.teacherReviews.review(result, req.user!.sub, dto);
  }

  /**
   * Áp một luật cho nhiều bài cùng lúc.
   *
   * MỘT route cho cả duyệt hàng loạt lẫn can thiệp theo tiêu chí: chúng là
   * cùng một phép toán ở hai độ mịn, và tách đôi thì phần khó — giao dịch,
   * khoá hàng, cổng trạng thái, audit — bị nhân đôi còn phần dễ thì không.
   */
  @Post('exam-sessions/:id/bulk-review')
  @Roles('teacher')
  @HttpCode(200)
  async bulkReview(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: BulkReviewDto,
    @Req() req: Request,
  ) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.bulkReviews.bulkReview(session, req.user!.sub, dto);
  }

  /**
   * Bài làm kèm VỊ TRÍ mọi dẫn chứng AI đã trích.
   *
   * Trả toạ độ chứ không trả chuỗi thô, vì phép đối chiếu chạy trên cả bài
   * đã làm phẳng và chỉ phía cầm nguyên chuỗi đó mới định vị đúng được —
   * spec 2026-09-16 §5.2. Client tự so lại sẽ trượt đúng những trích dẫn
   * vắt qua ranh giới đoạn.
   *
   * Kiểm sở hữu như 11 route còn lại: đây là bài làm của sinh viên.
   */
  @Get('grading-results/:id/submission-text')
  @Roles('teacher')
  async submissionTextForResult(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    const result = await this.grading.findResultForOwner(id, req.user!.sub);
    return this.submissionText.forResult(result);
  }

  /**
   * Chi tiết một lượt tính điểm + đường điều tra (Hồ sơ một bài, §5). `grading-results`
   * (danh sách) chỉ trả `currentScore` — không route nào trả `breakdown`/`investigation` trước đây.
   */
  @Get('grading-results/:id/investigation')
  @Roles('teacher')
  async resultInvestigation(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const result = await this.grading.findResultForOwner(id, req.user!.sub);
    return loadResultDetail(this.dataSource, result);
  }

  /**
   * Đánh dấu giảng viên đã mở bài này — mốc `opened_at` cho số đo thời gian duyệt (§5.5).
   * Idempotent: chỉ lần đầu ghi, các lần sau trả 204 mà không đổi gì. Client gọi một lần khi mở trang chi tiết.
   */
  @Post('grading-results/:id/opened')
  @Roles('teacher')
  @HttpCode(204)
  async markOpened(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request): Promise<void> {
    await this.grading.markOpened(id, req.user!.sub);
  }

  /**
   * Publishes a session's grades. The point of no return: from here on, a
   * score edit is exceptional and lands in the audit log.
   */
  @Post('exam-sessions/:id/finalize-grades')
  @Roles('teacher')
  @HttpCode(200)
  async finalizeGrades(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.teacherReviews.finalizeGrades(session.id, req.user!.sub);
  }

  /**
   * *"Áp giá mới cho phiên đã chốt"* (§2.2) — đường duy nhất đổi điểm đã công bố theo bảng giá
   * hiện hành; mỗi bài bị đổi có một dòng audit_log.
   */
  @Post('exam-sessions/:id/reapply-prices')
  @Roles('teacher')
  @HttpCode(200)
  async reapplyPrices(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.scores.reapplyFinalizedSession(session.id, req.user!.sub);
  }

  /** Xem trước lượt áp giá mới cho phiên đã chốt: bài nào đổi điểm, bài nào không áp được — KHÔNG ghi. */
  @Post('exam-sessions/:id/reapply-prices/preview')
  @Roles('teacher')
  @HttpCode(200)
  async previewReapplyPrices(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.scores.previewReapply(session.id, req.user!.sub);
  }

  /** *Bỏ lỗi này cho riêng bài này* / gỡ việc đó — một dòng teacher_review, không sinh luật (§2.2). */
  @Post('grading-results/:id/error-exceptions')
  @Roles('teacher')
  setErrorException(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request, @Body() dto: ErrorExceptionDto) {
    return this.errorExceptions.setErrorException(req.user!.sub, id, dto.ruleId, dto.direction);
  }

  /** *Chấm thủ công* cả bài - từ đó không lượt tính lại nào đổi điểm bài này (§2.2). */
  @Post('grading-results/:id/manual-score')
  @Roles('teacher')
  setManualScore(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request, @Body() dto: ManualScoreDto) {
    return this.errorExceptions.setManualScore(req.user!.sub, id, dto.score);
  }

  /**
   * Tiến độ của một lượt chấm đang chạy.
   *
   * Tồn tại vì từ 2026-09-11 `POST .../start-grading` trả về NGAY sau khi
   * xếp hàng, không phải sau khi chấm xong. Không có route này thì giảng
   * viên bấm "Bắt đầu chấm" rồi nhìn một màn hình không đổi gì trong
   * nhiều phút — kỹ thuật đúng, trải nghiệm thụt lùi.
   *
   * `total/pending/done/byStatus` đếm `grading_result` nên CHÍNH XÁC
   * theo phiên; `queue` đếm toàn hàng đợi và chỉ để trả lời "có đang kẹt
   * không". Hai nguồn, hai câu hỏi — xem GradingProgress.
   */
  @Get('exam-sessions/:id/grading-progress')
  @Roles('teacher')
  async gradingProgress(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.gradingRun.progress(session.id);
  }

  /**
   * Chấm tiếp những bài đang treo.
   *
   * Tồn tại vì Redis có thể mất sạch trong khi `grading_result` vẫn nằm
   * nguyên ở Postgres: các dòng ở `ai_grading` không còn job nào để chấm
   * chúng, và thanh tiến độ đứng yên mãi mãi.
   *
   * Là một ROUTE để giảng viên bấm, không phải `@Interval` tự chạy — theo
   * §7.1.3, chấm điểm là hành động chủ động, kể cả khi là chấm lại. Một
   * job nền tự xếp hàng lại sẽ âm thầm tiêu tiền model cho những bài mà
   * có thể không ai còn muốn chấm.
   */
  @Post('exam-sessions/:id/regrade-stuck')
  @Roles('teacher')
  @HttpCode(200)
  async regradeStuck(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.gradingRun.regradeStuck(session, req.user!.sub);
  }

  /**
   * Chọn đề bài và đáp án mẫu cho lượt chấm.
   *
   * `PUT` chứ không `POST`: một phiên có đúng MỘT bản tài liệu tham chiếu
   * (`uq_grading_reference_session`), và gọi lại là sửa bản đó chứ không
   * tạo bản thứ hai.
   *
   * 409 khi phiên đã có kết quả chấm — cùng luật với `PATCH /:id/rubric`.
   */
  @Put('exam-sessions/:id/grading-reference')
  @Roles('teacher')
  async setGradingReference(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpsertGradingReferenceDto,
    @Req() req: Request,
  ) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.references.upsert(session, dto, req.user!.sub);
  }

  /**
   * URL upload cho đáp án mẫu. File đi thẳng lên kho, không qua NestJS
   * (Security rule 5).
   *
   * Khoá nằm dưới prefix `grading-reference/`, TÁCH HẲN khỏi `materials/`
   * — đó là cơ chế giữ cho đáp án không bao giờ lọt vào `listForAgent`.
   */
  @Post('exam-sessions/:id/grading-reference/answer-key-upload')
  @Roles('teacher')
  @HttpCode(200)
  async requestAnswerKeyUpload(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.references.requestAnswerKeyUpload(session);
  }

  /**
   * URL upload cho MÃ đáp án của giảng viên (G2b-R). File đi thẳng lên kho, không qua NestJS (Security rule 5); khoá là
   * `pending-<uuid>` dưới prefix `grading-reference/`, nên mã không bao giờ lọt vào `listForAgent`.
   */
  @Post('exam-sessions/:id/grading-reference/answer-source/upload-url')
  @Roles('teacher')
  @HttpCode(201)
  async requestAnswerSourceUpload(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RequestAnswerSourceUploadDto,
    @Req() req: Request,
  ) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.references.requestAnswerSourceUpload(session, dto.extension);
  }

  /** Chốt mã đã tải lên: server đọc, băm, đặt khoá theo băm và ghi cột nguồn. Mã của giảng viên vẫn `unverified` tới khi xác nhận thước. */
  @Post('exam-sessions/:id/grading-reference/answer-source/confirm')
  @Roles('teacher')
  @HttpCode(201)
  async confirmAnswerSource(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConfirmAnswerSourceDto,
    @Req() req: Request,
  ) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.references.confirmAnswerSource(session, req.user!.sub, dto.storageKey);
  }

  /**
   * Lượt chấm này sẽ chạy ở mức ngữ cảnh nào.
   *
   * Tồn tại để màn hình chấm nói ra TRƯỚC khi giảng viên bấm. Mức "chỉ có
   * rubric" là mức hệ thống chạy hôm nay, âm thầm — không cấm nó, nhưng
   * một giảng viên chấm ở mức đó mà tin mình đủ tài liệu sẽ để lọt đúng
   * những em mà tính năng này sinh ra để bảo vệ.
   */
  @Get('exam-sessions/:id/grading-readiness')
  @Roles('teacher')
  async gradingReadiness(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    // Kiểm chủ sở hữu trước: `session_roster` và tài liệu chấm là dữ liệu
    // của phiên, không phải thông tin công khai.
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.references.readiness(session.id);
  }

  @Get('exam-sessions/:id/grading-results')
  @Roles('teacher')
  async listResults(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.grading.listForSession(session.id);
  }

  /**
   * Bài bị gắn cờ của phiên, gom theo lỗi của lượt tính mới nhất (spec 2026-10-21 §5.4): nhóm một luật, `multi`,
   * `none`. Chỉ đọc. Kiểm sở hữu bằng `findEntityForOwner` như mọi route `exam-sessions/:id/*` (trong service).
   */
  @Get('exam-sessions/:id/review-groups')
  @Roles('teacher')
  listReviewGroups(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request): Promise<ReviewGroup[]> {
    return this.reviewGroups.listGroups(id, req.user!.sub);
  }

  /**
   * Xác nhận hàng loạt một nhóm (spec 2026-10-21 §5.4): mỗi bài đủ điều kiện một dòng `system_confirm` và sang
   * `teacher_reviewed`, cả lô một giao dịch. `resultIds` là một bài khi giảng viên chấp nhận từ hồ sơ (§5.8).
   */
  @Post('exam-sessions/:id/review-groups/confirm')
  @Roles('teacher')
  @HttpCode(200)
  confirmReviewGroup(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConfirmReviewGroupDto,
    @Req() req: Request,
  ): Promise<ConfirmOutcome> {
    return this.reviewGroupConfirms.confirmGroup(id, req.user!.sub, dto);
  }

  /** Một dòng mỗi sinh viên (P1b Task 9): tổng và chip theo câu. Route `grading-results` cũ vẫn giữ nguyên. */
  @Get('exam-sessions/:id/grading-students')
  @Roles('teacher')
  async listStudents(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.problems.listStudents(session.id);
  }

  /** 5.3 — giảng viên xác nhận thước của phiên (§6.3b): ghi ai và khi nào. Đáp án của Soạn đề vẫn chưa kiểm chứng tới khi có lệnh này. */
  @Post('exam-sessions/:id/ruler/confirm')
  @Roles('teacher')
  @HttpCode(200)
  async confirmRuler(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.references.confirmRuler(session, req.user!.sub);
  }
}
