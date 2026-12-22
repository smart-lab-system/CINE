import { BadRequestException, ForbiddenException, Logger, NotFoundException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Server, Socket } from 'socket.io';
import { DataSource } from 'typeorm';
import { AccessTokenPayload } from '../auth/types';
import { teacherRoom } from '../common/exam-live-rooms';
import { extractAccessToken, isPlainObject } from '../common/exam-live-socket';
import { AuditLogService } from '../admin/audit-log.service';
import { ComputerEntity } from '../master-data/entities/computer.entity';
import { StudentEntity } from '../master-data/entities/student.entity';
import { SessionRosterService } from './session-roster.service';
import { ExamSessionService } from './exam-session.service';
import {
  AccessRequestCandidate,
  AccessRequestStore,
  PendingAccessRequest,
  lobbyAccessRequest,
  matchesOutsideRoomApproval,
} from './access-request.store';
import { RequestAccessDto, ResolveAccessRequestDto } from './dto/access-request.dto';
import { ExamSessionEntity } from './entities/exam-session.entity';
import { SessionRosterEntity } from './entities/session-roster.entity';
import { isAgentJoinOpen } from './exam-session.types';

type AccessErrorCode =
  | 'SESSION_NOT_FOUND'
  | 'INVALID_INPUT'
  | 'SESSION_NOT_ACTIVE'
  | 'STUDENT_NOT_ACTIVE'
  | 'JOIN_REQUIRED'
  | 'MACHINE_CHANGED'
  | 'ALREADY_ENROLLED'
  | 'REQUEST_NOT_FOUND'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'SESSION_MISSING_CLASS';

interface AccessAckError {
  ok: false;
  code: AccessErrorCode;
  message: string;
}

type RequestAccessAck = { ok: true; requestId: string } | AccessAckError;
type ResolveAccessAck = { ok: true } | AccessAckError;

/** Duyệt bổ sung danh sách dự thi hoặc cho phép dùng một máy ở phòng khác. */
@WebSocketGateway({
  namespace: '/exam-live',
  cors: {
    origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000',
    credentials: true,
  },
})
export class AccessRequestGateway implements OnGatewayDisconnect {
  @WebSocketServer()
  private readonly server!: Server;

  private readonly logger = new Logger(AccessRequestGateway.name);

  constructor(
    private readonly examSessions: ExamSessionService,
    private readonly sessionRoster: SessionRosterService,
    private readonly auditLog: AuditLogService,
    private readonly pending: AccessRequestStore,
    private readonly jwt: JwtService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  /**
   * Agent -> Server. Unauthenticated, exactly like `agent:join` — the whole
   * point is that this student cannot prove anything yet.
   */
  @SubscribeMessage('agent:request-access')
  async handleRequestAccess(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ): Promise<RequestAccessAck> {
    if (!isPlainObject(body)) {
      return fail('INVALID_INPUT', 'Dữ liệu yêu cầu không hợp lệ.');
    }
    const dto = plainToInstance(RequestAccessDto, body);
    if ((await validate(dto)).length > 0 || !dto.reason.trim()) {
      return fail('INVALID_INPUT', 'Vui lòng nhập MSSV, mã phiên và lý do hợp lệ.');
    }

    const candidate = client.data.accessRequestCandidate as AccessRequestCandidate | undefined;
    if (!candidate || candidate.studentId.toLowerCase() !== dto.studentId.toLowerCase() || client.data.examSessionId) {
      return fail('JOIN_REQUIRED', 'Hãy thử vào phiên thi trước khi gửi yêu cầu.');
    }
    const session = await this.examSessions.findByCode(dto.sessionCode.trim().toUpperCase());
    if (!session || session.id !== candidate.examSessionId) {
      return fail('SESSION_NOT_FOUND', 'Không tìm thấy phiên thi với mã này.');
    }
    if (!isAgentJoinOpen(session.status, session.startTime, session.endTime, new Date())) {
      return fail('SESSION_NOT_ACTIVE', 'Phiên thi hiện không nhận yêu cầu vào thi.');
    }
    if (session.roomId !== candidate.examRoomId) {
      return fail('MACHINE_CHANGED', 'Phòng thi đã thay đổi. Hãy thử vào phiên lại.');
    }

    const [student, onRoster] = await Promise.all([
      this.dataSource.getRepository(StudentEntity).findOneBy({ mssv: candidate.studentId, status: 'active' }),
      this.sessionRoster.findEntry(session.id, candidate.studentId),
    ]);
    if (!student) {
      return fail('STUDENT_NOT_ACTIVE', 'Không tìm thấy sinh viên đang hoạt động với MSSV này.');
    }
    const outsideRoom = candidate.outsideRoom;
    if (onRoster && (!outsideRoom || matchesOutsideRoomApproval(
      onRoster.outsideRoomApproval, outsideRoom.computerId, outsideRoom.roomId, outsideRoom.examRoomId,
    ))) {
      return fail('ALREADY_ENROLLED', 'Bạn đã đủ điều kiện - hãy thử tham gia lại.');
    }
    if (!client.connected || client.data.accessRequestCandidate !== candidate) {
      return fail('JOIN_REQUIRED', 'Lượt vào thi đã thay đổi. Hãy thử vào phiên lại.');
    }

    const request = this.pending.create({
      ...candidate,
      studentId: student.mssv,
      fullName: student.fullName,
      reason: dto.reason.trim(),
      needsRoster: !onRoster,
      socketId: client.id,
    });

    this.server.to(teacherRoom(session.id)).emit('lobby:access_request', lobbyAccessRequest(request));
    this.logger.log(
      `access request ${request.requestId}: ${dto.studentId} for session ${session.id}`,
    );
    return { ok: true, requestId: request.requestId };
  }

  /**
   * Teacher -> Server. Authenticated by the httpOnly cookie on the handshake
   * and checked for ownership of the session, the same two gates
   * `teacher:subscribe` applies — otherwise any logged-in teacher could
   * admit students to any exam.
   */
  @SubscribeMessage('teacher:resolve-access-request')
  async handleResolve(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ): Promise<ResolveAccessAck> {
    if (!isPlainObject(body)) {
      return fail('INVALID_INPUT', 'Dữ liệu không hợp lệ.');
    }
    const dto = plainToInstance(ResolveAccessRequestDto, body);
    if ((await validate(dto)).length > 0) {
      return fail('INVALID_INPUT', 'Dữ liệu không hợp lệ.');
    }

    const request = this.pending.get(dto.requestId);
    if (!request) {
      // Already resolved by another invigilator, or the student gave up and
      // disconnected. Not an error worth alarming anyone about.
      return fail('REQUEST_NOT_FOUND', 'Yêu cầu này không còn chờ xử lý.');
    }

    const actor = await this.authenticate(client);
    if (!actor) {
      return fail('UNAUTHORIZED', 'Phiên đăng nhập không hợp lệ.');
    }

    try {
      await this.examSessions.findEntityForOwner(request.examSessionId, actor.sub);
    } catch (error) {
      if (error instanceof ForbiddenException) {
        this.logger.warn(
          `resolve refused: ${actor.sub} does not own session ${request.examSessionId}`,
        );
        return fail('FORBIDDEN', 'Bạn không phải là chủ của phiên thi này.');
      }
      if (error instanceof NotFoundException) {
        return fail('SESSION_NOT_FOUND', 'Không tìm thấy phiên thi.');
      }
      throw error;
    }

    if (!this.pending.beginResolve(request.requestId)) {
      return fail('REQUEST_NOT_FOUND', 'Yêu cầu không còn chờ hoặc đang được xử lý.');
    }
    try {
      if (dto.approve) {
        const result = await this.approve(request, actor.sub);
        if (!result.ok) return result;
      }
      this.pending.remove(request.requestId);
      this.server.to(request.socketId).emit(dto.approve ? 'agent:access-granted' : 'agent:access-denied', {
        examSessionId: request.examSessionId,
        message: dto.approve
          ? 'Giảng viên đã duyệt. Đang vào phòng thi...'
          : 'Giảng viên đã từ chối yêu cầu. Hãy liên hệ giám thị.',
      });
      this.server.to(teacherRoom(request.examSessionId)).emit('lobby:access_request_resolved', {
        requestId: request.requestId,
        approved: dto.approve,
      });
      return { ok: true };
    } finally {
      this.pending.endResolve(request.requestId);
    }
  }

  private async approve(
    request: PendingAccessRequest,
    actorId: string,
  ): Promise<ResolveAccessAck> {
    return this.dataSource.transaction(async (manager) => {
      // Serialize approval with closing the session and with other approvals.
      const session = await manager.getRepository(ExamSessionEntity).findOne({
        where: { id: request.examSessionId, teacherId: actorId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!session) return fail('FORBIDDEN', 'Phiên thi không còn thuộc quyền quản lý của bạn.');
      if (!isAgentJoinOpen(session.status, session.startTime, session.endTime, new Date())) {
        return fail('SESSION_NOT_ACTIVE', 'Phiên thi đã đóng cửa vào. Không thể duyệt yêu cầu.');
      }
      if (!this.pending.get(request.requestId)) {
        return fail('REQUEST_NOT_FOUND', 'Sinh viên đã ngắt kết nối.');
      }
      if (session.roomId !== request.examRoomId) {
        return fail('MACHINE_CHANGED', 'Phòng thi đã thay đổi. Sinh viên cần gửi yêu cầu lại.');
      }
      const outsideRoom = request.outsideRoom;
      if (outsideRoom) {
        const computer = await manager.getRepository(ComputerEntity).findOne({
          where: { id: outsideRoom.computerId, roomId: outsideRoom.roomId, status: 'active' },
          lock: { mode: 'pessimistic_read' },
        });
        if (!computer) {
          return fail('MACHINE_CHANGED', 'Thông tin máy đã thay đổi. Sinh viên cần gửi yêu cầu lại.');
        }
      }
      const student = await manager.getRepository(StudentEntity).findOneBy({
        mssv: request.studentId, status: 'active',
      });
      if (!student) return fail('STUDENT_NOT_ACTIVE', 'Sinh viên không còn hoạt động trong danh mục.');

      const roster = manager.getRepository(SessionRosterEntity);
      const where = { examSessionId: session.id, studentMssv: student.mssv };
      let row = await roster.findOne({ where, lock: { mode: 'pessimistic_write' } });
      const addedToRoster = !row;
      if (!row) {
        if (!session.classId) {
          return fail('SESSION_MISSING_CLASS', 'Phiên thi chưa gắn lớp nên không bổ sung được sinh viên.');
        }
        let home: { homeClassId: string; homeTeacherId: string };
        try {
          home = await this.sessionRoster.resolveHomeAssignment(manager, session, student.mssv);
        } catch (error) {
          if (error instanceof BadRequestException) {
            return fail('SESSION_MISSING_CLASS', 'Phiên thi chưa gắn lớp nên không bổ sung được sinh viên.');
          }
          throw error;
        }
        row = await this.sessionRoster.ensureManual(manager, session.id, {
          mssv: student.mssv, name: student.fullName,
          homeClassId: home.homeClassId, homeTeacherId: home.homeTeacherId,
        });
      }
      const rosterApproval = addedToRoster
        ? (request.machine ?? (outsideRoom && {
            hostname: outsideRoom.hostname,
            roomName: outsideRoom.roomName,
          }) ?? null)
        : undefined;
      if (outsideRoom || rosterApproval !== undefined) {
        await roster.update(where, {
          ...(outsideRoom ? { outsideRoomApproval: outsideRoom } : {}),
          ...(rosterApproval !== undefined ? { rosterApproval } : {}),
        });
      }
      await this.auditLog.recordUserAction({
        actorId,
        action: 'exam_session.access_granted',
        targetType: 'exam_session',
        targetId: session.id,
        newValue: {
          studentMssv: row.studentMssv,
          studentName: student.fullName,
          reason: request.reason,
          homeClassId: row.homeClassId,
          addedToRoster,
          outsideRoom,
        },
      }, manager);
      return { ok: true };
    });
  }

  /**
   * A student who closes the agent while waiting should stop occupying a card
   * the invigilator would otherwise have to clear by hand.
   */
  handleDisconnect(client: Socket): void {
    for (const request of this.pending.removeForSocket(client.id)) {
      this.server.to(teacherRoom(request.examSessionId)).emit('lobby:access_request_resolved', {
        requestId: request.requestId,
        approved: false,
      });
    }
  }

  private async authenticate(client: Socket): Promise<AccessTokenPayload | null> {
    const token = extractAccessToken(client.handshake);
    if (!token) {
      return null;
    }
    try {
      return await this.jwt.verifyAsync<AccessTokenPayload>(token, {
        secret: process.env.ACCESS_TOKEN_SECRET,
      });
    } catch {
      return null;
    }
  }
}

function fail(code: AccessErrorCode, message: string): AccessAckError {
  return { ok: false, code, message };
}
