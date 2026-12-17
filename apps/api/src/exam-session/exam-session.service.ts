import { randomInt } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  FindOptionsRelations,
  In,
  QueryFailedError,
  Repository,
} from 'typeorm';
import { ExamSessionEntity } from './entities/exam-session.entity';
import { RequiredDeliverableEntity } from './entities/required-deliverable.entity';
import { RequiredDeliverableEntryEntity } from './entities/required-deliverable-entry.entity';
import { SessionRosterEntity } from './entities/session-roster.entity';
import { RubricEntity } from '../grading/entities/rubric.entity';
import { SemesterEntity } from '../master-data/entities/semester.entity';
import { RoomEntity } from '../master-data/entities/room.entity';
import { pipelineFor } from '../grading/pipeline';
import { harnessByDeliverable } from '../grading/problem/resolve-problem-config';
import { CreateExamSessionDto } from './dto/create-exam-session.dto';
import { ReplaceRequiredDeliverablesDto } from './dto/replace-required-deliverables.dto';
import { UpdateExamSessionDto } from './dto/update-exam-session.dto';
import { SearchExamSessionsDto } from './dto/search-exam-sessions.dto';
import {
  ExamSessionResponseDto,
  ExamSessionListItemDto,
  RequiredDeliverableResponseDto,
} from './dto/exam-session-response.dto';
import { ClassService } from '../course/class.service';
import { AttendanceService } from '../agent-connection/attendance.service';
import { AttendanceView } from '../agent-connection/attendance.types';
import { ExamFinalizeReason, ExamSessionEvents } from './exam-session.events';
import {
  AUTO_OPEN_LEAD_MS,
  DEFAULT_DELIVERABLE_TYPE,
  EXAM_SESSION_CODE_ALPHABET,
  EXAM_SESSION_CODE_LENGTH,
  EXAM_SESSION_CODE_MAX_ATTEMPTS,
  canCancelExamSession,
  isAwaitingOpen,
  isExamOver,
} from './exam-session.types';
import { ScheduleConflictService } from './schedule-conflict.service';
import { examScheduleCoherenceError } from './school-periods';
import { SUBMISSION_GRACE_PERIOD_MS } from '../submission/submission.types';
import {
  ensureDefaultProblem,
  setSessionRubricAndProblem,
  syncSingleProblemLanguageFromDeliverables,
} from '../grading/problem/resolve-problem-config';
import { assertSessionRouteAllowed } from '../grading/problem/session-route-guard';
import { rubricAttachError } from './session-rubric-access';

/**
 * Trần độ dài khoảng ngày của chế độ lịch.
 *
 * 45 ngày phủ thoải mái một tháng xem theo lưới cộng phần tràn hai đầu. Trần
 * tồn tại vì khoảng ngày là đường DUY NHẤT bỏ phân trang: không có nó, một
 * `?from=2000-01-01&to=2100-01-01` sẽ kéo toàn bộ phiên của giảng viên về
 * trong một request.
 */
export const MAX_RANGE_DAYS = 45;

/**
 * Chặn cuối cùng, tính bằng SỐ DÒNG chứ không bằng ngày.
 *
 * Trần ngày ở trên giả định mật độ lịch bình thường. Nếu giả định đó sai —
 * một giảng viên có 600 phiên trong sáu tuần — thì trần ngày không cứu được
 * gì. Hai trần đo hai đại lượng khác nhau, nên cần cả hai.
 */
const RANGE_HARD_CAP = 500;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Đọc cặp `from`/`to`, hoặc `null` nếu không phải chế độ lịch.
 *
 * Ném 400 thay vì lặng lẽ bỏ qua khi cặp bị khuyết một nửa. Bỏ qua sẽ trả về
 * TRANG ĐẦU của toàn bộ lịch sử với HTTP 200, và giao diện lịch sẽ vẽ nó ra
 * như thể đó là tuần đang xem — sai mà không có tín hiệu nào.
 */
function parseRange(query: SearchExamSessionsDto): { from: Date; to: Date } | null {
  if (!query.from && !query.to) {
    return null;
  }
  if (!query.from || !query.to) {
    throw new BadRequestException('Khoảng ngày phải có đủ cả `from` lẫn `to`.');
  }
  const from = new Date(query.from);
  const to = new Date(query.to);
  if (!(to > from)) {
    throw new BadRequestException('`to` phải sau `from`.');
  }
  if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * MS_PER_DAY) {
    throw new BadRequestException(
      `Khoảng ngày tối đa là ${MAX_RANGE_DAYS} ngày.`,
    );
  }
  return { from, to };
}

// Name of the unique index from AddExamSessionNameCode1787795324287 — used
// to tell "the code we guessed collided, try another one" apart from any
// other unique/check violation the transaction might raise.
const UNIQUE_CODE_CONSTRAINT = 'uq_exam_session_code';



@Injectable()
export class ExamSessionService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(ExamSessionEntity)
    private readonly sessions: Repository<ExamSessionEntity>,
    @InjectRepository(RequiredDeliverableEntity)
    private readonly deliverables: Repository<RequiredDeliverableEntity>,
    @InjectRepository(RequiredDeliverableEntryEntity)
    private readonly deliverableEntries: Repository<RequiredDeliverableEntryEntity>,
    // The repository, not RubricService. GradingModule already imports
    // ExamSessionModule; depending on RubricService here would invert that
    // and force forwardRef. One `findOne` is not worth bending the module
    // graph for.
    @InjectRepository(RubricEntity)
    private readonly rubrics: Repository<RubricEntity>,
    @InjectRepository(SemesterEntity)
    private readonly semesters: Repository<SemesterEntity>,
    @InjectRepository(RoomEntity)
    private readonly rooms: Repository<RoomEntity>,
    private readonly events: ExamSessionEvents,
    private readonly classes: ClassService,
    private readonly attendance: AttendanceService,
    private readonly scheduleConflicts: ScheduleConflictService,
  ) {}

  /**
   * Creates an exam session and all of its required-deliverable rows in a
   * single transaction — a deliverable insert failing partway through must
   * never leave an orphan exam_session row behind. `code` is generated
   * server-side (uppercase alphanumeric) and retried on a unique-constraint
   * collision; each retry is a fresh transaction attempt, so a collision
   * never leaves a half-written session either.
   */
  async create(
    teacherId: string,
    dto: CreateExamSessionDto,
  ): Promise<ExamSessionResponseDto> {
    // Before any code is generated: 404 for a class that does not exist, 403
    // for a colleague's. `class.teacher_id` is the whole of a lecturer's
    // scope, and this is the only thing standing between them and running an
    // exam for someone else's class.
    const klass = await this.classes.findTaughtBy(dto.classId, teacherId);

    // The rubric this session will be graded against, decided here rather
    // than resolved at grading time. Editing the rubric after this point
    // must not change how this session is graded.
    //
    // Chủ rubric vẫn là giảng viên. Phiên của mình gắn được rubric của mình.
    // Rubric QS đang dùng, cùng môn, của giảng viên khác cũng gắn được.
    // Sửa rubric không đi qua đường này.
    //
    // Before assertNone: this is bad input (400), a clashing booking is a
    // conflict with existing state (409), and the input error is the one
    // worth reporting first. Before the code-generation loop too, so a
    // code collision does not re-run it.
    let rubric: RubricEntity | null = null;
    if (dto.rubricId) {
      rubric = await this.rubrics.findOne({ where: { id: dto.rubricId } });
      this.rejectUnlessAttachable(rubric, teacherId, klass.courseId ?? null);
    }

    // Dual-write catalog → snapshot text TRƯỚC assertNone: overlap vẫn
    // so trên `room_name`, nên phải dùng tên canonical từ catalog khi có Id.
    const semesterSnap = await this.resolveSemesterSnapshot(dto);
    const roomSnap = await this.resolveRoomSnapshot(dto);

    // Advisory, and deliberately outside the retry loop below: the
    // authority on this rule is the pair of EXCLUDE constraints on the
    // table (see AddExamSessionOverlapConstraints), which is what holds
    // when two lecturers submit at the same instant. What this adds is the
    // only thing a constraint cannot: a message that names the room, the
    // session already holding it, and when — so the lecturer knows what to
    // change. Without it they get "This request conflicts with an existing
    // record" from PostgresExceptionFilter and no way to act on it.
    const createStart = new Date(dto.startTime);
    const createEnd = new Date(dto.endTime);
    const createScheduleError = examScheduleCoherenceError(
      createStart,
      createEnd,
      dto.startPeriod,
      dto.endPeriod,
      dto.durationMinutes,
    );
    if (createScheduleError) {
      throw new BadRequestException(createScheduleError);
    }

    await this.scheduleConflicts.assertNone(
      roomSnap.roomName,
      klass.id,
      teacherId,
      createStart,
      createEnd,
    );

    for (let attempt = 1; attempt <= EXAM_SESSION_CODE_MAX_ATTEMPTS; attempt++) {
      const code = this.generateCode();

      try {
        return await this.dataSource.transaction(async (manager) => {
          const session = await manager.save(
            manager.create(ExamSessionEntity, {
              name: dto.name,
              code,
              teacherId,
              classId: klass.id,
              // Môn LẤY TỪ LỚP, không lấy từ body: một phiên khai một môn
              // khác với lớp của nó sẽ làm mọi phép đối chiếu phía sau nói
              // về nhầm môn.
              courseName: klass.courseName,
              roomName: roomSnap.roomName,
              roomId: roomSnap.roomId,
              // Chụp MỘT LẦN, tại đây (§7.1.5). Cột mang `update: false`
              // nên một `save()` về sau không ghi đè được.
              semesterName: semesterSnap.semesterName,
              semesterId: semesterSnap.semesterId,
              examType: dto.examType,
              startTime: new Date(dto.startTime),
              endTime: new Date(dto.endTime),
              startPeriod: dto.startPeriod,
              endPeriod: dto.endPeriod,
              durationMinutes: dto.durationMinutes,
              // create → scheduled; "Mở phiên thi" freezes roster and
              // flips to active (spec 2026-10-18-exam-session-setup-edit-flow).
              // agent:join still requires active + frozen roster.
              status: 'scheduled',
              rubricId: rubric?.id ?? null,
            }),
          );

          // create-slim: filenames optional — 0 file hợp lệ tới khi PUT trên hub.
          const filenames = dto.requiredFilenames ?? [];
          const savedDeliverables =
            filenames.length === 0
              ? []
              : await manager.save(
                  RequiredDeliverableEntity,
                  filenames.map((item) =>
                    manager.create(RequiredDeliverableEntity, {
                      examSessionId: session.id,
                      requiredFilename: item.filename,
                      deliverableType: item.deliverableType ?? DEFAULT_DELIVERABLE_TYPE,
                      language: item.language ?? null,
                    }),
                  ),
                );

          // Cùng giao dịch với deliverable: một deliverable có mặt mà danh
          // sách bên trong của nó chưa có là một phiên thi kiểm sai. Dựa
          // trên INDEX chứ không trên tên: `savedDeliverables` giữ đúng thứ
          // tự của mảng đưa vào `manager.save` ở trên.
          const entryRows = savedDeliverables.flatMap((deliverable, index) =>
            (filenames[index].entries ?? []).map((entryName) =>
              manager.create(RequiredDeliverableEntryEntity, {
                requiredDeliverableId: deliverable.id,
                entryName,
              }),
            ),
          );
          if (entryRows.length > 0) {
            await manager.save(RequiredDeliverableEntryEntity, entryRows);
          }

          // Câu mặc định (P1a): mọi phiên mới có đúng một câu, cùng transaction với việc tạo phiên.
          await ensureDefaultProblem(manager, session.id);
          const entriesByDeliverable = await this.loadEntriesByDeliverable(
            savedDeliverables.map((d) => d.id),
            manager,
          );
          return this.toResponseDto(
            session,
            savedDeliverables,
            rubric?.version ?? null,
            entriesByDeliverable,
          );
        });
      } catch (error) {
        const isLastAttempt = attempt >= EXAM_SESSION_CODE_MAX_ATTEMPTS;
        if (!this.isUniqueCodeViolation(error) || isLastAttempt) {
          throw error;
        }
        // Otherwise: collided on `code`, loop again with a freshly
        // generated one.
      }
    }

    // Unreachable — the loop above always either returns or throws.
    throw new ConflictException('Could not generate a unique exam session code');
  }

  /**
   * Writes a rubric onto an already-created session.
   *
   * The caller has already proved two things this method does not re-check:
   * that they own the session (findEntityForOwner) and that grading has not
   * locked it (GradingService.isGradingLocked, spec §2.3 luật 6). Both live in the
   * controller because the second one belongs to the grading module, and
   * pulling it in here would invert the module dependency.
   *
   * Same single check as create(): the rubric must belong to the lecturer
   * who owns this session.
   */
  /**
   * Thay toàn bộ file bắt buộc khi phiên còn `scheduled`
   * (spec 2026-10-18-exam-session-create-slim).
   */
  async replaceRequiredDeliverables(
    session: ExamSessionEntity,
    dto: ReplaceRequiredDeliverablesDto,
  ): Promise<ExamSessionResponseDto> {
    if (session.status === 'missed') {
      throw new ConflictException(
        'Phiên không diễn ra — không sửa danh sách file được. Có thể huỷ phiên.',
      );
    }
    if (!isAwaitingOpen(session.status)) {
      throw new ConflictException(
        'Chỉ sửa được danh sách file bắt buộc khi phiên còn Sắp diễn ra hoặc Chưa đủ điều kiện.',
      );
    }

    const saved = await this.sessions.manager.transaction(async (manager) => {
      await manager.delete(RequiredDeliverableEntity, {
        examSessionId: session.id,
      });

      const savedDeliverables = await manager.save(
        RequiredDeliverableEntity,
        dto.requiredFilenames.map((item) =>
          manager.create(RequiredDeliverableEntity, {
            examSessionId: session.id,
            requiredFilename: item.filename,
            deliverableType: item.deliverableType ?? DEFAULT_DELIVERABLE_TYPE,
            language: item.language ?? null,
          }),
        ),
      );

      const entryRows = savedDeliverables.flatMap((deliverable, index) =>
        (dto.requiredFilenames[index].entries ?? []).map((entryName) =>
          manager.create(RequiredDeliverableEntryEntity, {
            requiredDeliverableId: deliverable.id,
            entryName,
          }),
        ),
      );
      if (entryRows.length > 0) {
        await manager.save(RequiredDeliverableEntryEntity, entryRows);
      }
      await syncSingleProblemLanguageFromDeliverables(manager, session.id);
      return savedDeliverables;
    });

    const rubricVersion = session.rubricId
      ? (
          await this.rubrics.findOne({
            where: { id: session.rubricId },
            select: ['version'],
          })
        )?.version ?? null
      : null;
    const entriesByDeliverable = await this.loadEntriesByDeliverable(
      saved.map((d) => d.id),
    );
    return this.toResponseDto(session, saved, rubricVersion, entriesByDeliverable);
  }

  async setRubric(
    session: ExamSessionEntity,
    rubricId: string | null,
  ): Promise<ExamSessionResponseDto> {
    if (session.status === 'missed') {
      throw new ConflictException(
        'Phiên không diễn ra — không gắn rubric được. Có thể huỷ phiên.',
      );
    }
    let rubric: RubricEntity | null = null;
    if (rubricId) {
      rubric = await this.rubrics.findOne({ where: { id: rubricId } });
      const courseId = await this.courseIdOfClass(session.classId);
      this.rejectUnlessAttachable(rubric, session.teacherId, courseId);
    }

    // Ghi kép: cột bí danh của phiên VÀ câu 1 (P1a), trong một transaction dưới khoá giảng viên.
    await this.sessions.manager.transaction(async (m) => {
      await assertSessionRouteAllowed(m, session.id);
      await setSessionRubricAndProblem(m, session.id, rubric?.id ?? null);
    });
    const deliverables = await this.listRequiredDeliverables(session.id);
    const entriesByDeliverable = await this.loadEntriesByDeliverable(
      deliverables.map((d) => d.id),
    );
    return this.toResponseDto(
      { ...session, rubricId: rubric?.id ?? null },
      deliverables,
      rubric?.version ?? null,
      entriesByDeliverable,
    );
  }

  private rejectUnlessAttachable(
    rubric: RubricEntity | null,
    sessionTeacherId: string,
    sessionCourseId: string | null,
  ): void {
    const message = rubricAttachError(
      rubric
        ? {
            teacherId: rubric.teacherId,
            kind: rubric.kind ?? null,
            isActive: rubric.isActive,
            isArchived: rubric.isArchived === true,
            courseId: rubric.courseId ?? null,
          }
        : null,
      sessionTeacherId,
      sessionCourseId,
    );
    if (message) throw new BadRequestException(message);
  }

  private async courseIdOfClass(classId: string): Promise<string | null> {
    const rows: { course_id: string | null }[] = await this.dataSource.query(
      `SELECT course_id FROM examcollect.class WHERE id = $1`,
      [classId],
    );
    return rows[0]?.course_id ?? null;
  }

  async setAiAgent(
    session: ExamSessionEntity,
    aiAgentId: string | null,
  ): Promise<ExamSessionResponseDto> {
    if (session.status === 'missed') {
      throw new ConflictException(
        'Phiên không diễn ra — không gắn AI Agent được. Có thể huỷ phiên.',
      );
    }
    await this.sessions.update({ id: session.id }, { aiAgentId });
    const [deliverables, rubric] = await Promise.all([
      this.listRequiredDeliverables(session.id),
      session.rubricId
        ? this.rubrics.findOne({ where: { id: session.rubricId }, select: { version: true } })
        : Promise.resolve(null),
    ]);
    const entriesByDeliverable = await this.loadEntriesByDeliverable(
      deliverables.map((d) => d.id),
    );
    return this.toResponseDto(
      { ...session, aiAgentId },
      deliverables,
      rubric?.version ?? null,
      entriesByDeliverable,
    );
  }

  /**
   * Sửa loại thi / phòng / khung giờ trước khi mở phiên (`scheduled` / `not_ready`),
   * kể cả khi giảng viên đã tùy chỉnh `session_roster` trên hub.
   * Tên, lớp, học kỳ bất biến sau tạo. Conflict check loại trừ chính phiên này.
   */
  async updateSchedule(
    session: ExamSessionEntity,
    dto: UpdateExamSessionDto,
  ): Promise<ExamSessionResponseDto> {
    if (session.status === 'missed') {
      throw new ConflictException(
        'Phiên không diễn ra - không sửa lịch được. Có thể huỷ phiên.',
      );
    }
    if (!isAwaitingOpen(session.status)) {
      throw new ConflictException(
        'Phiên đã mở hoặc đã kết thúc - không đổi loại thi, phòng hoặc giờ được.',
      );
    }

    if (
      dto.examType === undefined &&
      dto.roomId === undefined &&
      dto.roomName === undefined &&
      dto.startTime === undefined &&
      dto.endTime === undefined &&
      dto.startPeriod === undefined &&
      dto.endPeriod === undefined &&
      dto.durationMinutes === undefined
    ) {
      return this.findByIdForOwner(session.id, session.teacherId);
    }

    const roomSnap =
      dto.roomId !== undefined || dto.roomName !== undefined
        ? await this.resolveRoomSnapshot({
            roomId: dto.roomId,
            roomName: dto.roomName,
          } as CreateExamSessionDto)
        : { roomId: session.roomId, roomName: session.roomName };

    const startTime = dto.startTime ?? session.startTime;
    const endTime = dto.endTime ?? session.endTime;
    if (!(endTime > startTime)) {
      throw new BadRequestException('endTime phải sau startTime.');
    }

    const startPeriod =
      dto.startPeriod !== undefined ? dto.startPeriod : session.startPeriod;
    const endPeriod =
      dto.endPeriod !== undefined ? dto.endPeriod : session.endPeriod;
    const durationMinutes =
      dto.durationMinutes !== undefined
        ? dto.durationMinutes
        : session.durationMinutes;

    if (
      startPeriod !== null &&
      endPeriod !== null &&
      durationMinutes !== null
    ) {
      const scheduleError = examScheduleCoherenceError(
        startTime,
        endTime,
        startPeriod,
        endPeriod,
        durationMinutes,
      );
      if (scheduleError) {
        throw new BadRequestException(scheduleError);
      }
    } else if (
      startPeriod !== null &&
      endPeriod !== null &&
      endPeriod < startPeriod
    ) {
      throw new BadRequestException('endPeriod phải lớn hơn hoặc bằng startPeriod.');
    }

    if (!session.classId) {
      throw new BadRequestException(
        'Phiên không gắn lớp — không kiểm trùng lịch được.',
      );
    }

    await this.scheduleConflicts.assertNone(
      roomSnap.roomName,
      session.classId,
      session.teacherId,
      startTime,
      endTime,
      { excludeSessionId: session.id },
    );

    await this.sessions.update(session.id, {
      ...(dto.examType !== undefined ? { examType: dto.examType } : {}),
      roomId: roomSnap.roomId,
      roomName: roomSnap.roomName,
      startTime,
      endTime,
      ...(dto.startPeriod !== undefined || dto.endPeriod !== undefined
        ? { startPeriod, endPeriod }
        : {}),
      ...(dto.durationMinutes !== undefined
        ? { durationMinutes: dto.durationMinutes }
        : {}),
    });

    return this.findByIdForOwner(session.id, session.teacherId);
  }

  /**
   * Soft-cancel — `status = cancelled` giải phóng phòng.
   * Cho phép khi chưa mở, kể cả khi đã tùy chỉnh hoặc nhập danh sách.
   * `missed` chưa mở nên vẫn huỷ được. Đã mở hoặc đã kết thúc thì không.
   */
  async cancel(session: ExamSessionEntity): Promise<ExamSessionResponseDto> {
    if (session.status === 'cancelled') {
      return this.findByIdForOwner(session.id, session.teacherId);
    }
    if (!canCancelExamSession(session.status)) {
      throw new ConflictException(
        isExamOver(session.status)
          ? 'Phiên đã kết thúc — không huỷ được.'
          : 'Phiên đã mở — không huỷ được.',
      );
    }

    await this.sessions.update(session.id, { status: 'cancelled' });
    return this.findByIdForOwner(session.id, session.teacherId);
  }

  /**
   * Reused by the WebSocket gateway (Task 3) on `agent:join` - looks up a
   * session by its join code. The gateway is responsible for upper-casing
   * whatever code it receives before calling this, matching how codes are
   * always stored (see EXAM_SESSION_CODE_ALPHABET).
   */
  async findByCode(code: string): Promise<ExamSessionEntity | null> {
    // Không còn quan hệ nào phải nạp kèm: mẫu tên file có thể chứa {PHONG},
    // và tên phòng nằm ngay trên chính hàng này từ đợt thu hẹp master data.
    return this.sessions.findOne({ where: { code } });
  }

  /**
   * Plain lookup with no ownership check — for callers that have already
   * established who is asking by other means. SubmissionService uses it:
   * an agent is not an account, so there is no teacher_id to compare it
   * against; its authority comes from having completed `agent:join` for
   * this exact session (see AgentSocketIdentity).
   *
   * Anything acting on behalf of a logged-in teacher must keep using
   * findByIdForOwner instead.
   */
  async findById(id: string): Promise<ExamSessionEntity | null> {
    return this.sessions.findOne({ where: { id } });
  }

  /**
   * One deliverable, scoped to its session. The scoping is the point: a
   * caller passing a valid deliverable id from a DIFFERENT session must
   * get null, not that other session's row.
   */
  async findDeliverable(
    examSessionId: string,
    requiredDeliverableId: string,
  ): Promise<RequiredDeliverableEntity | null> {
    return this.deliverables.findOne({
      where: { id: requiredDeliverableId, examSessionId },
    });
  }

  /**
   * Reused by the WebSocket gateway (Task 3) to validate/track submissions
   * against the filenames declared for a session.
   */
  async listRequiredDeliverables(
    examSessionId: string,
  ): Promise<RequiredDeliverableEntity[]> {
    return this.deliverables.find({ where: { examSessionId } });
  }

  /**
   * `listRequiredDeliverables` cộng `entryName` bên trong từng deliverable
   * dạng nén — ghép hai hàm đã có (`listRequiredDeliverables` +
   * `loadEntriesByDeliverable`, cái sau vốn `private`, đã dùng ở
   * `findByIdForOwner`), KHÔNG viết truy vấn mới.
   *
   * Người gọi cho `agent:join:ack` (`exam-session.gateway.ts`) — nơi
   * `entryName` (một MẪU, xem `RequiredDeliverableEntryEntity`) được RENDER
   * bằng `filenameContext` của đúng sinh viên đó trước khi gửi xuống agent.
   * Hàm này KHÔNG render — nó không có ngữ cảnh của một sinh viên cụ thể,
   * và render sai chỗ là cách một mẫu `{MSSV}` lọt ra ngoài thành chữ.
   */
  async listRequiredDeliverablesWithEntries(
    examSessionId: string,
  ): Promise<{ deliverable: RequiredDeliverableEntity; entries: string[] }[]> {
    const deliverables = await this.listRequiredDeliverables(examSessionId);
    const entriesByDeliverable = await this.loadEntriesByDeliverable(
      deliverables.map((d) => d.id),
    );
    return deliverables.map((deliverable) => ({
      deliverable,
      entries: entriesByDeliverable.get(deliverable.id) ?? [],
    }));
  }

  /**
   * Owner-checked fetch used by `GET /exam-sessions/:id`: 404 if the
   * session doesn't exist at all, 403 if it exists but `teacherId` isn't
   * the owner (`exam_session.teacher_id`).
   */
  async findByIdForOwner(
    id: string,
    teacherId: string,
  ): Promise<ExamSessionResponseDto> {
    const session = await this.findOwnedBy(id, teacherId, { rubric: true });
    const deliverables = await this.listRequiredDeliverables(session.id);
    const entriesByDeliverable = await this.loadEntriesByDeliverable(
      deliverables.map((d) => d.id),
    );
    return this.toResponseDto(
      session,
      deliverables,
      session.rubric?.version ?? null,
      entriesByDeliverable,
    );
  }

  /**
   * Powers the "Quản lý kỳ thi" list page — owner-scoped (only sessions
   * this teacher created), newest first, paginated. Một truy vấn, JOIN lớp
   * (kèm lớp danh nghĩa) và phòng — tên môn, học kỳ và tên phòng nằm trên
   * hàng; mã phòng và mã lớp danh nghĩa lấy từ danh mục.
   */
  async findAllForOwner(
    teacherId: string,
    query: SearchExamSessionsDto,
  ): Promise<{
    items: ExamSessionListItemDto[];
    total: number;
    semesterNames: string[];
  }> {
    const qb = this.sessions
      .createQueryBuilder('s')
      .leftJoinAndSelect('s.class', 'class')
      .leftJoinAndSelect('class.nominalClass', 'nominalClass')
      .leftJoinAndSelect('s.room', 'room')
      .where('s.teacherId = :teacherId', { teacherId });

    if (query.search) {
      qb.andWhere('(s.name ILIKE :search OR s.code ILIKE :search)', {
        search: `%${query.search}%`,
      });
    }
    if (query.status) {
      qb.andWhere('s.status = :status', { status: query.status });
    }
    if (query.examType) {
      qb.andWhere('s.examType = :examType', { examType: query.examType });
    }
    // AND vào owner-scope, KHÔNG thay thế nó: bộ lọc kỳ chỉ hẹp tầm nhìn
    // của giảng viên trong phạm vi họ vốn đã được phép thấy. Một `orWhere`
    // ở đây sẽ kéo phiên của giảng viên khác cùng kỳ vào, và kết quả vẫn
    // trông "có dữ liệu" nên không ai nghi ngờ — e2e ghim đúng ca đó.
    //
    // Lọc trên `s.semesterName`, bản chụp lúc tạo phiên. Trước đây đọc
    // `course.semesterId` vì dropdown gửi lên id của bảng `semester`; cả
    // bảng lẫn dropdown đã biến mất. /submissions/overview lọc trên CÙNG
    // cột này, nên hai trang vẫn trả lời giống nhau câu "phiên này thuộc
    // kỳ nào".
    if (query.semesterName) {
      qb.andWhere('s.semesterName = :semesterName', { semesterName: query.semesterName });
    }
    // Lớp: khoá ngoại, nên so bằng id chứ không so chuỗi. Cùng lý do AND
    // như bộ lọc kỳ ngay trên — nó chỉ hẹp tầm nhìn trong phạm vi giảng
    // viên vốn đã được phép thấy.
    if (query.classId) {
      qb.andWhere('s.classId = :classId', { classId: query.classId });
    }

    // Chế độ LỊCH: một khoảng ngày, không phân trang. Xem doc của `from`/`to`
    // trong SearchExamSessionsDto để biết vì sao phân trang phải biến mất ở
    // đây chứ không phải chỉ đặt pageSize thật to.
    const range = parseRange(query);
    if (range) {
      qb.andWhere('s.startTime >= :from AND s.startTime < :to', range);
      // Tăng dần cho lịch: mắt đọc lưới từ sớm tới muộn trong một ô ngày.
      // Danh sách thì ngược lại (phiên mới nhất trước), nên hai chế độ cố ý
      // sắp khác nhau.
      qb.orderBy('s.startTime', 'ASC').take(RANGE_HARD_CAP);
    } else {
      qb.orderBy('s.startTime', 'DESC')
        .skip((query.page - 1) * query.pageSize)
        .take(query.pageSize);
    }

    const [rows, total] = await qb.getManyAndCount();

    const frozenIds = new Set<string>();
    if (rows.length > 0) {
      const frozenRows: Array<{ exam_session_id: string }> =
        await this.dataSource.query(
          `SELECT DISTINCT exam_session_id
             FROM examcollect.session_roster
            WHERE exam_session_id = ANY($1::uuid[])`,
          [rows.map((r) => r.id)],
        );
      for (const row of frozenRows) {
        frozenIds.add(row.exam_session_id);
      }
    }

    const items = rows.map((session) => {
      const item = new ExamSessionListItemDto();
      item.id = session.id;
      item.name = session.name;
      item.code = session.code;
      item.courseName = session.courseName;
      item.className = session.class.name;
      item.nominalClassCode = session.class.nominalClass?.code ?? null;
      item.roomName = session.roomName;
      item.roomCode = session.room?.code ?? null;
      item.semesterName = session.semesterName;
      item.examType = session.examType;
      item.startTime = session.startTime;
      item.endTime = session.endTime;
      item.startPeriod = session.startPeriod ?? null;
      item.endPeriod = session.endPeriod ?? null;
      item.durationMinutes = session.durationMinutes ?? null;
      item.status = session.status;
      item.rosterFrozen = frozenIds.has(session.id);
      return item;
    });

    // Danh sách kỳ để dựng dropdown — tính TỪ TOÀN BỘ phiên của giảng
    // viên, cố ý không chịu ảnh hưởng của các bộ lọc đang bật.
    //
    // Trước đây giao diện tự gom danh sách này từ những trang nó đã tải,
    // nên một kỳ chỉ xuất hiện ở trang 3 thì không chọn được cho tới khi
    // người dùng lật tới trang 3 — mà chính bộ lọc lại chạy trên toàn bộ
    // dữ liệu. Dropdown hẹp hơn thứ nó điều khiển là một lời nói dối.
    const semesterRows: Array<{ semesterName: string }> = await this.sessions
      .createQueryBuilder('s')
      .select('s.semesterName', 'semesterName')
      .distinct(true)
      .where('s.teacherId = :teacherId', { teacherId })
      .getRawMany();

    // Giảm dần: với cách đặt tên thông thường ("HK1 2026-2027") thì sắp
    // chuỗi giảm dần cũng là sắp theo thời gian. Không phải lúc nào cũng
    // đúng, và đó là cái giá của việc bỏ cột ngày cùng bảng `semester`.
    const semesterNames = semesterRows
      .map((row) => row.semesterName)
      .filter((name): name is string => Boolean(name))
      .sort((a, b) => b.localeCompare(a));

    return { items, total, semesterNames };
  }

  /**
   * Agent Quản lý: kỳ thi của GV có start_time trong ngày Asia/Ho_Chi_Minh.
   * Status: scheduled | not_ready | active | collecting.
   */
  async listTodayForMgmt(teacherId: string) {
    const tz = 'Asia/Ho_Chi_Minh';
    const rows: Array<{
      id: string;
      name: string;
      code: string;
      course_name: string;
      room_name: string;
      room_id: string | null;
      course_id: string | null;
      start_time: Date;
      end_time: Date;
      status: string;
    }> = await this.dataSource.query(
      `
      SELECT s.id,
             s.name,
             s.code,
             s.course_name,
             s.room_name,
             s.room_id,
             c.course_id,
             s.start_time,
             s.end_time,
             s.status
        FROM examcollect.exam_session s
        INNER JOIN examcollect."class" c ON c.id = s.class_id
       WHERE s.teacher_id = $1
         AND s.status IN ('scheduled', 'not_ready', 'active', 'collecting')
         AND (s.start_time AT TIME ZONE $2)::date
             = (NOW() AT TIME ZONE $2)::date
       ORDER BY s.start_time ASC
      `,
      [teacherId, tz],
    );

    return {
      items: rows.map((r) => ({
        id: r.id,
        name: r.name,
        code: r.code,
        courseName: r.course_name,
        roomName: r.room_name,
        roomId: r.room_id,
        courseId: r.course_id,
        startTime: new Date(r.start_time).toISOString(),
        endTime: new Date(r.end_time).toISOString(),
        status: r.status,
      })),
    };
  }

  /**
   * Hết giờ làm bài: `active → collecting`. Cả lượt quét theo lịch
   * (ExamSessionScheduler) lẫn "Chốt bài ngay" thủ công đều đi qua đây,
   * nên chuyển trạng thái và broadcast không bao giờ lệch nhau.
   *
   * ĐÍCH LÀ `collecting`, KHÔNG phải `completed` — từ 2026-09-11
   * `completed` nghĩa là "đã có người chốt" (spec §3). Nhưng sự kiện
   * phát ra vẫn là `exam:finalize` và vẫn phát Ở ĐÂY: agent nộp bài khi
   * nhận nó, nên dời nó xuống bước xác nhận sẽ khiến agent chỉ nộp sau
   * khi giảng viên bấm — ngược hẳn ý đồ. Tên sự kiện vì thế giờ hơi
   * lệch nghĩa; đổi tên là phá agent đã triển khai, nên giữ (spec §2).
   *
   * The guard is `WHERE status = 'active'` inside the UPDATE itself,
   * not a read-then-write: the job tick and a teacher clicking "Chốt
   * bài ngay" can land at the same instant, and only one of them may
   * come away having changed the row. Postgres serializes the two
   * UPDATEs on the row lock, the loser matches zero rows, and
   * `affected` tells us which we were — so `exam:finalize` is
   * broadcast exactly once, never twice.
   *
   * Returns true if THIS call performed the transition. False means
   * the session had already left `active` — not an error: finalizing an
   * already-finalized session is a no-op by design.
   */
  async finalizeExamSession(
    examSessionId: string,
    reason: ExamFinalizeReason,
  ): Promise<boolean> {
    const result = await this.sessions
      .createQueryBuilder()
      .update(ExamSessionEntity)
      .set({ status: 'collecting' })
      .where('id = :id', { id: examSessionId })
      .andWhere('status = :active', { active: 'active' })
      .execute();

    if ((result.affected ?? 0) === 0) {
      return false;
    }

    this.events.publishFinalized({ examSessionId, reason });
    return true;
  }

  /**
   * Sessions whose window has closed but whose status still says
   * 'active' — the scheduled sweep's work list. Returns ids only: the
   * sweep has no use for the rest of the row, and finalizeExamSession
   * re-checks the status atomically anyway, so a row that stops being
   * eligible between this query and that UPDATE is handled correctly
   * (it simply matches zero rows).
   *
   * Backed by idx_exam_session_status_end_time — see
   * AddExamSessionFinalizeIndex. Without it this is a seq scan on every
   * tick, forever, for a query that almost always returns nothing.
   */
  async findFinalizableIds(now: Date): Promise<string[]> {
    const rows = await this.sessions
      .createQueryBuilder('s')
      .select('s.id', 'id')
      .where('s.status = :active', { active: 'active' })
      .andWhere('s.endTime <= :now', { now })
      .getRawMany<{ id: string }>();
    return rows.map((row) => row.id);
  }

  /**
   * Phiên còn kẹt ở `collecting` sau khi cửa sổ nhận bài đã đóng — danh
   * sách việc của lượt quét dự phòng. Không có nó thì một phiên giảng
   * viên quên bấm sẽ treo ở `collecting` vĩnh viễn.
   *
   * Mốc là `end_time + grace` THEO LỊCH, không tính từ lúc vào
   * `collecting`: `isAcceptingUploads` dùng đúng công thức đó, và lệch
   * hai bên sẽ tạo ra quãng phiên đã `completed` mà vẫn nhận bài (spec
   * §9.5). Hệ quả có chủ đích: chốt bài sớm thì `collecting` kéo dài
   * tới hết grace của giờ thi theo lịch.
   *
   * Dùng chung idx_exam_session_status_end_time với findFinalizableIds.
   */
  /**
   * Phiên `scheduled` hoặc `not_ready` đã vào cửa sổ 10 phút trước giờ
   * bắt đầu (hoặc đã quá giờ đó). Lượt quét mở phiên đọc danh sách này.
   *
   * Chỉ trả id. `sweepAutoOpen` đọc lại từng dòng rồi `freeze` hoặc
   * đổi trạng thái; một dòng đổi status giữa hai bước thì UPDATE có
   * điều kiện không ghi đè.
   */
  async findAwaitingOpenIds(now: Date): Promise<string[]> {
    const deadline = new Date(now.getTime() + AUTO_OPEN_LEAD_MS);
    const rows = await this.sessions
      .createQueryBuilder('s')
      .select('s.id', 'id')
      .where('s.status IN (:...awaiting)', { awaiting: ['scheduled', 'not_ready'] })
      .andWhere('s.startTime <= :deadline', { deadline })
      .getRawMany<{ id: string }>();
    return rows.map((row) => row.id);
  }

  /**
   * `scheduled`/`not_ready` → `not_ready` hoặc `missed`.
   * Trả false khi phiên đã rời hai trạng thái đó (mở tay, huỷ, tick khác).
   */
  async transitionUnopened(
    id: string,
    status: 'not_ready' | 'missed',
  ): Promise<boolean> {
    const result = await this.sessions
      .createQueryBuilder()
      .update(ExamSessionEntity)
      .set({ status })
      .where('id = :id', { id })
      .andWhere('status IN (:...awaiting)', { awaiting: ['scheduled', 'not_ready'] })
      .execute();
    return (result.affected ?? 0) > 0;
  }

  async findCollectionExpiredIds(now: Date): Promise<string[]> {
    const rows = await this.sessions
      .createQueryBuilder('s')
      .select('s.id', 'id')
      .where('s.status = :collecting', { collecting: 'collecting' })
      .andWhere('s.endTime + make_interval(secs => :graceSecs) <= :now', {
        graceSecs: SUBMISSION_GRACE_PERIOD_MS / 1000,
        now,
      })
      .getRawMany<{ id: string }>();
    return rows.map((row) => row.id);
  }

  /**
   * Owner-checked manual finalize behind POST /exam-sessions/:id/finalize.
   * Same 404/403 semantics as findByIdForOwner (reused verbatim rather
   * than re-deriving the ownership rule), then delegates the actual
   * transition to finalizeExamSession.
   */
  async finalizeForOwner(
    id: string,
    teacherId: string,
  ): Promise<ExamSessionResponseDto> {
    await this.findByIdForOwner(id, teacherId);
    await this.finalizeExamSession(id, 'manual');
    // Re-read rather than patching the in-memory copy: if the scheduled
    // sweep won the race, the row is already completed and the teacher
    // must still see the true current state, not a guess.
    return this.findByIdForOwner(id, teacherId);
  }

  /**
   * Who is in the room, for the session's owner. 404/403 first, through the
   * same ownership check every other read uses.
   */
  async findAttendanceForOwner(id: string, teacherId: string): Promise<AttendanceView> {
    const session = await this.findOwnedBy(id, teacherId);
    return this.attendance.buildView(session);
  }

  /**
   * Records the headcount: how many students were in the room, and when.
   *
   * It does NOT close the session — a crashed machine must be able to
   * rejoin, and refusing that harms a real student to protect a number.
   * Joins afterwards are marked and visible instead.
   *
   * Recounting mid-exam is allowed on purpose: an invigilator who finds two
   * more students should be able to say so. Recounting after finalize is
   * not, because that number is what the discrepancy check measures
   * against, and moving it afterwards rewrites the answer rather than
   * recording it. The event log is append-only either way, so the evidence
   * survives regardless of the baseline.
   */
  async confirmAttendanceForOwner(
    id: string,
    teacherId: string,
  ): Promise<{ confirmedAt: string; confirmedCount: number }> {
    const session = await this.findOwnedBy(id, teacherId);
    // `isExamOver`, không phải `=== 'completed'`: chốt lại sĩ số sau khi
    // hết giờ sẽ viết lại chính con số mà báo cáo lệch đang đo dựa vào —
    // và điều đó đúng từ lúc vào `collecting`, không phải chỉ sau khi
    // giảng viên xác nhận. Đây là guard thứ TƯ cùng loại; ba cái kia ở
    // `isAcceptingUploads`, `buildDiscrepancy` và xoá đề thi.
    if (isExamOver(session.status)) {
      throw new ConflictException(
        'Phiên thi đã kết thúc — không thể chốt lại sĩ số sau khi đã chốt bài.',
      );
    }

    const confirmedCount = await this.attendance.countPresent(session.id);
    const confirmedAt = new Date();
    await this.sessions.update(session.id, {
      attendanceConfirmedAt: confirmedAt,
      attendanceConfirmedCount: confirmedCount,
    });

    return { confirmedAt: confirmedAt.toISOString(), confirmedCount };
  }

  /**
   * The ownership rule, in one place. findByIdForOwner returns the response
   * DTO; the attendance paths need the entity itself, and re-deriving 404
   * then 403 a second time is how the two drift apart.
   */
  async findEntityForOwner(id: string, teacherId: string): Promise<ExamSessionEntity> {
    return this.findOwnedBy(id, teacherId);
  }

  private async findOwnedBy(
    id: string,
    teacherId: string,
    relations?: FindOptionsRelations<ExamSessionEntity>,
  ): Promise<ExamSessionEntity> {
    const session = await this.sessions.findOne({ where: { id }, relations });
    if (!session) {
      throw new NotFoundException('Exam session not found');
    }
    if (session.teacherId !== teacherId) {
      throw new ForbiddenException('You do not own this exam session');
    }
    return session;
  }

  private generateCode(): string {
    let code = '';
    for (let i = 0; i < EXAM_SESSION_CODE_LENGTH; i++) {
      code += EXAM_SESSION_CODE_ALPHABET[randomInt(EXAM_SESSION_CODE_ALPHABET.length)];
    }
    return code;
  }

  private isUniqueCodeViolation(error: unknown): boolean {
    if (!(error instanceof QueryFailedError)) {
      return false;
    }
    // TypeORM's QueryFailedError copies the driver error's fields (code,
    // constraint, detail, ...) directly onto itself — same shape
    // PostgresExceptionFilter reads `.code` off of.
    const driverError = error as QueryFailedError & {
      code?: string;
      constraint?: string;
    };
    return (
      driverError.code === '23505' &&
      driverError.constraint === UNIQUE_CODE_CONSTRAINT
    );
  }

  /**
   * Một dòng cho mỗi `required_deliverable_id`, tên đã render theo thứ tự
   * khai. Không dùng quan hệ `OneToMany` trên `RequiredDeliverableEntity` —
   * mọi entity khác trong module này đều được nạp bằng truy vấn tường
   * minh, không qua relation TypeORM (`listRequiredDeliverables` chính là
   * ví dụ), nên đây giữ đúng khuôn đã có thay vì thêm một cách nạp mới.
   *
   * `manager` tuỳ chọn: truyền vào khi đang ở TRONG một giao dịch (create())
   * để đọc thấy chính những dòng vừa insert — dùng repo đã inject ở đó sẽ
   * đọc qua một kết nối khác, không thấy dữ liệu chưa commit.
   */
  private async loadEntriesByDeliverable(
    deliverableIds: string[],
    manager?: EntityManager,
  ): Promise<Map<string, string[]>> {
    const map = new Map<string, string[]>();
    if (deliverableIds.length === 0) {
      return map;
    }
    const repo = manager
      ? manager.getRepository(RequiredDeliverableEntryEntity)
      : this.deliverableEntries;
    const rows = await repo.find({
      where: { requiredDeliverableId: In(deliverableIds) },
      order: { createdAt: 'ASC' },
    });
    for (const row of rows) {
      const list = map.get(row.requiredDeliverableId) ?? [];
      list.push(row.entryName);
      map.set(row.requiredDeliverableId, list);
    }
    return map;
  }

  /**
   * Id thắng text: có semesterId → load catalog active, snapshot = name.
   * Không Id → bắt buộc semesterName (DTO đã siết); FK null.
   */
  private async resolveSemesterSnapshot(dto: CreateExamSessionDto): Promise<{
    semesterId: string | null;
    semesterName: string;
  }> {
    if (dto.semesterId) {
      const semester = await this.semesters.findOne({
        where: { id: dto.semesterId },
      });
      if (!semester) {
        throw new NotFoundException('Học kỳ không tồn tại trong danh mục.');
      }
      if (semester.status !== 'active') {
        throw new BadRequestException(
          'Chỉ chọn được học kỳ đang hoạt động (active).',
        );
      }
      return { semesterId: semester.id, semesterName: semester.name };
    }
    // DTO ValidateIf đã bắt buộc khi thiếu Id; phòng thủ nếu gọi nội bộ.
    if (!dto.semesterName?.trim()) {
      throw new BadRequestException('Cần semesterId hoặc semesterName.');
    }
    return { semesterId: null, semesterName: dto.semesterName.trim() };
  }

  /**
   * Tương tự học kỳ. Room status sau rename: `active` (không còn `available`).
   */
  private async resolveRoomSnapshot(dto: CreateExamSessionDto): Promise<{
    roomId: string | null;
    roomName: string;
  }> {
    if (dto.roomId) {
      const room = await this.rooms.findOne({ where: { id: dto.roomId } });
      if (!room) {
        throw new NotFoundException('Phòng không tồn tại trong danh mục.');
      }
      if (room.status !== 'active') {
        throw new BadRequestException(
          'Chỉ chọn được phòng đang hoạt động (active).',
        );
      }
      return { roomId: room.id, roomName: room.name };
    }
    if (!dto.roomName?.trim()) {
      throw new BadRequestException('Cần roomId hoặc roomName.');
    }
    return { roomId: null, roomName: dto.roomName.trim() };
  }

  /**
   * @param rubricVersion phiên bản của rubric đã ghim. Truyền vào thay vì tra
   * ở đây: cả hai người gọi đều đã cầm sẵn entity rubric (create vừa kiểm nó,
   * findByIdForOwner nạp kèm quan hệ), nên tra lại là một truy vấn thừa.
   * @param entriesByDeliverable danh sách file bên trong của từng
   * deliverable, đã nạp trước bởi người gọi (xem `loadEntriesByDeliverable`).
   * Deliverable không có trong map (hoặc map rỗng) = không khai file bên
   * trong, hiện mảng rỗng.
   */
  private async toResponseDto(
    session: ExamSessionEntity,
    deliverables: RequiredDeliverableEntity[],
    rubricVersion: number | null = null,
    entriesByDeliverable: Map<string, string[]> = new Map(),
  ): Promise<ExamSessionResponseDto> {
    // Bộ chạy Java của gói đã ghim theo yêu cầu nộp (spec C): quyết định `pipeline` hiển thị, cùng cách với startGrading.
    const harnessOf = await harnessByDeliverable(this.dataSource.manager, session.id);
    const dto = new ExamSessionResponseDto();
    dto.id = session.id;
    dto.name = session.name;
    dto.code = session.code;
    dto.teacherId = session.teacherId;
    dto.classId = session.classId;
    dto.roomId = session.roomId ?? null;
    dto.semesterId = session.semesterId ?? null;
    dto.courseName = session.courseName;
    dto.roomName = session.roomName;
    dto.examType = session.examType;
    dto.semesterName = session.semesterName;
    dto.startTime = session.startTime;
    dto.endTime = session.endTime;
    dto.startPeriod = session.startPeriod ?? null;
    dto.endPeriod = session.endPeriod ?? null;
    dto.durationMinutes = session.durationMinutes ?? null;
    dto.status = session.status;
    dto.completedAt = session.completedAt ?? null;
    dto.completedBy = session.completedBy ?? null;
    dto.rubricId = session.rubricId;
    dto.rubricVersion = rubricVersion;
    dto.testBundleId = session.testBundleId;
    dto.aiAgentId = session.aiAgentId ?? null;
    dto.blueprintConfirmedAt = session.blueprintConfirmedAt ?? null;
    dto.requiredDeliverables = deliverables.map((deliverable) => {
      const view = new RequiredDeliverableResponseDto();
      view.id = deliverable.id;
      view.requiredFilename = deliverable.requiredFilename;
      view.deliverableType = deliverable.deliverableType;
      view.language = deliverable.language;
      view.pipeline = pipelineFor({ ...deliverable, bundleHarness: harnessOf.of(deliverable.id) });
      view.entries = entriesByDeliverable.get(deliverable.id) ?? [];
      return view;
    });
    return dto;
  }
}
