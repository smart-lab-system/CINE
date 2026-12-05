import {
  Body,
  Controller,
  Delete,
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
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { ExamSessionService } from './exam-session.service';
import { ExamSessionReassignService } from './exam-session-reassign.service';
import { CollectionPhaseService } from './collection-phase.service';
import { RecollectService } from './recollect.service';
import { SessionRosterService } from './session-roster.service';
import { ImportRosterDto, RosterStudentDto } from '../course/dto/roster.dto';
import { SessionLifecycleService } from './session-lifecycle.service';
import { CreateExamSessionDto } from './dto/create-exam-session.dto';
import { ReplaceRequiredDeliverablesDto } from './dto/replace-required-deliverables.dto';
import { UpdateExamSessionDto } from './dto/update-exam-session.dto';
import { ReassignTeacherDto } from './dto/reassign-teacher.dto';
import { SearchExamSessionsDto } from './dto/search-exam-sessions.dto';
import { ExamMaterialService } from './exam-material.service';
import {
  CreateExamMaterialDto,
  RequestMaterialUploadDto,
} from './dto/exam-material.dto';

// JWT required on every route; RolesGuard is registered class-wide but only
// bites on handlers that carry @Roles(...) (it returns true when no metadata
// is present — see RolesGuard.canActivate), so the read routes below keep
// their existing behaviour.
//
// Roles are applied PER HANDLER, not at the class level, on purpose:
//  - POST (create) is teacher-only. An exam session is owned by
//    `teacher_id`, and every downstream check (GET /:id, teacher:subscribe,
//    finalize) compares against that column — an admin-owned session would
//    be an orphan no teacher UI can reach. Before this, ANY authenticated
//    account could create one.
//  - The GET routes stay role-open because they are already owner-scoped by
//    `req.user.sub` (findAllForOwner / findByIdForOwner): a non-teacher
//    calling them sees their own — necessarily empty — set, never another
//    account's sessions. Locking them to 'teacher' as well would be a
//    behaviour change beyond the reported gap, so it is deliberately not
//    done here.
@Controller('exam-sessions')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ExamSessionController {
  constructor(
    private readonly examSessions: ExamSessionService,
    private readonly materials: ExamMaterialService,
    private readonly lifecycle: SessionLifecycleService,
    private readonly reassign: ExamSessionReassignService,
    private readonly collectionPhase: CollectionPhaseService,
    private readonly recollectService: RecollectService,
    private readonly sessionRoster: SessionRosterService,
  ) {}

  @Post()
  @Roles('teacher')
  create(@Body() dto: CreateExamSessionDto, @Req() req: Request) {
    // req.user is always set here — JwtAuthGuard already rejected the
    // request with 401 otherwise (see auth/types.ts for the augmentation
    // that types this without a cast).
    return this.examSessions.create(req.user!.sub, dto);
  }

  // Registered before ':id' would matter for a literal-vs-param collision,
  // but Nest/Express route matching is unambiguous here regardless — GET
  // /exam-sessions (no path segment) and GET /exam-sessions/:id are
  // different shapes, not competing patterns.
  @Get()
  findAllForOwner(@Query() query: SearchExamSessionsDto, @Req() req: Request) {
    return this.examSessions.findAllForOwner(req.user!.sub, query);
  }

  /** Agent Quản lý — kỳ thi bắt đầu hôm nay (Asia/Ho_Chi_Minh). */
  @Get('mgmt/today')
  @Roles('teacher', 'admin')
  listTodayForMgmt(@Req() req: Request) {
    return this.examSessions.listTodayForMgmt(req.user!.sub);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Req() req: Request) {
    return this.examSessions.findByIdForOwner(id, req.user!.sub);
  }

  /**
   * Sửa phòng / khung giờ - teacher owner, khi phiên chưa mở (`scheduled` / `not_ready`).
   * Không đụng semester (bất biến sau tạo).
   */
  @Patch(':id')
  @Roles('teacher')
  async updateSchedule(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateExamSessionDto,
    @Req() req: Request,
  ) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.examSessions.updateSchedule(session, dto);
  }

  /**
   * Soft-cancel (`cancelled`) — giải phóng phòng khi phiên chưa mở.
   * Danh sách đã tùy chỉnh trước lúc mở không chặn.
   */
  @Post(':id/cancel')
  @Roles('teacher')
  @HttpCode(200)
  async cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.examSessions.cancel(session);
  }

  /**
   * Thay toàn bộ file bắt buộc — chỉ khi `scheduled`
   * (spec 2026-10-18-exam-session-create-slim).
   */
  @Put(':id/required-deliverables')
  @Roles('teacher')
  async replaceRequiredDeliverables(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReplaceRequiredDeliverablesDto,
    @Req() req: Request,
  ) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.examSessions.replaceRequiredDeliverables(session, dto);
  }

  /**
   * Chuyển chủ phiên thi — `admin` duy nhất (CLAUDE.md §7.2.6). Vá lỗ
   * hổng ở §5.5: đổi `class.teacher_id` không kéo theo các phiên thi đã
   * tạo, và trước route này không ai sửa được một phiên đã tạo sai chủ.
   *
   * Route ghi ĐẦU TIÊN trên controller này mang `@Roles('admin')` — chủ
   * cũ cũng không tự chuyển được, vì tự chuyển là lách khỏi audit.
   */
  @Patch(':id/teacher')
  @Roles('admin')
  reassignTeacher(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReassignTeacherDto,
    @Req() req: Request,
  ) {
    return this.reassign.reassignTeacher(id, dto.teacherId, req.user!.sub);
  }

  /**
   * Manual "Chốt bài ngay". Teacher-only and owner-only (the ownership
   * check lives in the service, reusing findByIdForOwner), and shares
   * ExamSessionService.finalizeExamSession with the scheduled sweep — the
   * two never diverge because there is only one implementation.
   *
   * 200, not 201: this mutates an existing session, it does not create
   * anything. Idempotent — finalizing an already-completed session
   * returns the same 200 with the same body and broadcasts nothing a
   * second time.
   *
   * ParseUUIDPipe here but not on GET /:id: a non-uuid id reaching the
   * service turns into a Postgres 22P02 (invalid text representation),
   * which PostgresExceptionFilter has no mapping for. GET already had
   * that quirk before this change and fixing it there is out of scope,
   * but a new write endpoint should not ship with it.
   */
  /**
   * The lobby's data: three groups, the headcount, and — once the session is
   * over — who submitted without having been counted. Read from the
   * attendance log rather than from whatever the page happened to witness,
   * so a refresh mid-exam does not lose the room.
   */
  @Get(':id/attendance')
  findAttendance(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    return this.examSessions.findAttendanceForOwner(id, req.user!.sub);
  }

  /** "Chốt sĩ số" — an observation, not a lock on the door. */
  @Post(':id/attendance/confirm')
  @HttpCode(200)
  confirmAttendance(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    return this.examSessions.confirmAttendanceForOwner(id, req.user!.sub);
  }

  /**
   * Exam materials — the question paper, the dataset, the starter code.
   *
   * Two steps, like a submission: mint a URL, then confirm the object
   * landed. The file never passes through this server (Security rule 5),
   * and no row exists until the bytes really do — a session that lists a
   * paper nobody can open is worse than one that lists nothing.
   *
   * Teacher-only, and owner-scoped inside the service. Releasing these to
   * an AGENT is a different question with a different gate — see
   * ExamMaterialService.listForAgent and Security rule 2.
   */
  @Post(':id/materials/upload-url')
  @Roles('teacher')
  @HttpCode(200)
  async requestMaterialUpload(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RequestMaterialUploadDto,
    @Req() req: Request,
  ) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.materials.requestUpload(session, dto);
  }

  @Post(':id/materials')
  @Roles('teacher')
  async createMaterial(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateExamMaterialDto,
    @Req() req: Request,
  ) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.materials.create(session, dto);
  }

  @Get(':id/materials')
  @Roles('teacher')
  async findMaterials(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.materials.listForTeacher(session);
  }

  @Delete(':id/materials/:materialId')
  @Roles('teacher')
  @HttpCode(204)
  async removeMaterial(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('materialId', ParseUUIDPipe) materialId: string,
    @Req() req: Request,
  ) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.materials.remove(session, materialId);
  }

  @Post(':id/finalize')
  @Roles('teacher')
  @HttpCode(200)
  finalize(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    return this.examSessions.finalizeForOwner(id, req.user!.sub);
  }

  /**
   * "Xác nhận kết thúc" — `collecting → completed`, ghi tên người chốt.
   *
   * Khác `finalize` ở trên: `finalize` nghĩa là "hết giờ, nộp đi" và đưa
   * phiên VÀO `collecting`; cái này nghĩa là "tôi đã nhìn phòng, xong"
   * và đưa nó RA. Hai nút khác nhau trên màn hình, hai ý nghĩa khác nhau.
   *
   * 200 và idempotent, như `finalize`: gọi lại trên phiên đã chốt trả
   * về cùng trạng thái, không lỗi.
   */
  @Post(':id/confirm-end')
  @Roles('teacher')
  @HttpCode(200)
  confirmEnd(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    return this.collectionPhase.confirmEnd(id, req.user!.sub);
  }

  /**
   * "Mở phiên thi" — đóng băng danh sách dự thi và flip `scheduled → active`
   * trong một transaction (spec 2026-10-18-exam-session-setup-edit-flow;
   * CLAUDE.md §7.1.1).
   *
   * Idempotent khi đã active + đã freeze: bấm lần hai trả con số cũ,
   * `submissionsSeeded: 0`.
   */
  @Post(':id/open')
  @Roles('teacher')
  @HttpCode(200)
  async open(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.sessionRoster.freeze(session);
  }

  /**
   * Danh sách thi hiệu lực — enrollment lớp nếu chưa tùy chỉnh;
   * `session_roster` nếu đã materialize / đã mở.
   */
  @Get(':id/roster')
  @Roles('teacher')
  async listRoster(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.sessionRoster.listEffective(session);
  }

  /** Chép enrollment → session_roster (idempotent, chỉ `scheduled`). */
  @Post(':id/roster/materialize')
  @Roles('teacher')
  @HttpCode(200)
  async materializeRoster(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.sessionRoster.materializeFromEnrollment(session);
  }

  /**
   * Import JSON danh sách vào ảnh chốt phiên (browser đã parse xlsx).
   * Không đụng enrollment lớp. Reuse `ImportRosterDto` của module course.
   */
  @Post(':id/roster/import')
  @Roles('teacher')
  @HttpCode(200)
  async importRoster(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ImportRosterDto,
    @Req() req: Request,
  ) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.sessionRoster.importStudents(session, {
      students: dto.students,
      removeMissing: dto.removeMissing,
    });
  }

  /**
   * Thêm một sinh viên vào ảnh chốt tại phòng thi — đường thoát hiểm
   * §5.8, §7.1.1 đánh dấu "bắt buộc giữ". Khi `scheduled` + roster rỗng:
   * materialize lớp trước rồi mới thêm (tránh open chỉ còn 1 SV).
   *
   * Dùng lại `RosterStudentDto` của module course thay vì khai một DTO
   * mới: luật hợp lệ của MSSV và tên là một, và hai bản sao là cách
   * chúng lệch nhau.
   */
  @Post(':id/roster/students')
  @Roles('teacher')
  async addRosterStudent(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RosterStudentDto,
    @Req() req: Request,
  ) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    return this.sessionRoster.addManually(session, { mssv: dto.mssv, name: dto.name });
  }

  @Delete(':id/roster/students/:studentMssv')
  @Roles('teacher')
  @HttpCode(204)
  async removeRosterStudent(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('studentMssv') studentMssv: string,
    @Req() req: Request,
  ) {
    const session = await this.examSessions.findEntityForOwner(id, req.user!.sub);
    await this.sessionRoster.removeManual(session, studentMssv);
  }

  /**
   * "Thu lại" — yêu cầu agent của những em chưa nộp đủ gửi lại bài.
   *
   * Cho bấm nhiều lần: đây là thao tác đọc-rồi-gửi, không đổi trạng thái
   * gì ở server, và em đã nộp giữa hai lần bấm tự rơi khỏi tập đích.
   */
  @Post(':id/recollect')
  @Roles('teacher')
  @HttpCode(200)
  recollect(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    return this.recollectService.requestRecollect(id, req.user!.sub);
  }

  /**
   * "Lưu trữ" — phiên nháp/tạo thử, ẩn khỏi cả trang "Quản lý bài thu".
   * Khác hẳn attention-close bên dưới: cái này nói "không phải việc thật",
   * cái kia nói "việc thật này đã xong". Xem spec §4.3.
   */
  @Post(':id/archive')
  @Roles('teacher')
  @HttpCode(200)
  async archive(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    await this.lifecycle.archive(id, req.user!.sub);
    return { ok: true };
  }

  @Delete(':id/archive')
  @Roles('teacher')
  @HttpCode(200)
  async unarchive(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    await this.lifecycle.unarchive(id, req.user!.sub);
    return { ok: true };
  }

  /**
   * "Khép" — phiên rời mục cần chú ý nhưng vẫn nằm trong danh sách theo môn.
   * Hôm nay chỉ giảng viên bấm; khi module xuất điểm ra đời nó ghi vào CÙNG
   * cột này tự động (spec §1.3).
   */
  @Post(':id/attention-close')
  @Roles('teacher')
  @HttpCode(200)
  async closeAttention(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    await this.lifecycle.closeAttention(id, req.user!.sub);
    return { ok: true };
  }

  @Delete(':id/attention-close')
  @Roles('teacher')
  @HttpCode(200)
  async reopenAttention(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    await this.lifecycle.reopenAttention(id, req.user!.sub);
    return { ok: true };
  }
}
