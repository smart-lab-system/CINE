import { JwtService } from '@nestjs/jwt';
import type { Socket } from 'socket.io';
import type { DataSource } from 'typeorm';
import { AuditLogService } from '../admin/audit-log.service';
import { ComputerEntity } from '../master-data/entities/computer.entity';
import { StudentEntity } from '../master-data/entities/student.entity';
import { AccessRequestGateway } from './access-request.gateway';
import { AccessRequestStore } from './access-request.store';
import { ExamSessionEntity } from './entities/exam-session.entity';
import { SessionRosterEntity } from './entities/session-roster.entity';
import { ExamSessionService } from './exam-session.service';
import { SessionRosterService } from './session-roster.service';

const OUTSIDE_ROOM = {
  computerId: 'pc-other', roomId: 'other-room', examRoomId: 'exam-room',
  hostname: 'PC-02', roomName: 'H302',
};
const CLASS_ID = '11223344-1122-4122-8122-112233441122';

function setup(onRoster: boolean, outsideRoom: typeof OUTSIDE_ROOM | null = OUTSIDE_ROOM) {
  const session = {
    id: 'session', teacherId: 'teacher', classId: CLASS_ID, roomId: 'exam-room', courseName: 'CTDL&GT', status: 'active',
    startTime: new Date(Date.now() - 60_000), endTime: new Date(Date.now() + 60_000),
  };
  const row = { studentMssv: 'SV0001', homeClassId: CLASS_ID, outsideRoomApproval: null };
  const student = { mssv: row.studentMssv, fullName: 'Nguyễn Văn An' };
  const sessionRepo = { findOne: jest.fn().mockResolvedValue(session) };
  const rosterRepo = { findOne: jest.fn().mockResolvedValue(onRoster ? row : null), update: jest.fn() };
  const studentRepo = { findOneBy: jest.fn().mockResolvedValue(student) };
  const manager = {
    getRepository: jest.fn((entity) => {
      if (entity === ExamSessionEntity) return sessionRepo;
      if (entity === SessionRosterEntity) return rosterRepo;
      if (entity === StudentEntity) return studentRepo;
      if (entity === ComputerEntity) return { findOne: jest.fn().mockResolvedValue({ id: OUTSIDE_ROOM.computerId }) };
      throw new Error('Unexpected repository');
    }),
  };
  const roster = {
    findEntry: jest.fn().mockResolvedValue(onRoster ? row : null),
    resolveHomeAssignment: jest.fn().mockResolvedValue({ homeClassId: CLASS_ID, homeTeacherId: 'teacher' }),
    ensureManual: jest.fn().mockResolvedValue(row),
  };
  const audit = { recordUserAction: jest.fn() };
  const gateway = new AccessRequestGateway(
    { findByCode: jest.fn().mockResolvedValue(session), findEntityForOwner: jest.fn().mockResolvedValue(session) } as unknown as ExamSessionService,
    roster as unknown as SessionRosterService,
    audit as unknown as AuditLogService,
    new AccessRequestStore(),
    { verifyAsync: jest.fn().mockResolvedValue({ sub: 'teacher' }) } as unknown as JwtService,
    { ...manager, transaction: (work: (tx: typeof manager) => unknown) => work(manager) } as unknown as DataSource,
  );
  const emit = jest.fn();
  Object.assign(gateway, { server: { to: () => ({ emit }) } });
  const agent = {
    id: 'student-socket', connected: true,
    data: { accessRequestCandidate: {
      examSessionId: session.id, studentId: student.mssv, examRoomId: session.roomId, outsideRoom,
      machine: outsideRoom
        ? { hostname: outsideRoom.hostname, roomName: outsideRoom.roomName }
        : { hostname: 'PC-01', roomName: 'A1.1 · Phòng máy A1.1' },
    } },
  } as unknown as Socket;
  const teacher = { handshake: { headers: {}, auth: { token: 'token' } } } as unknown as Socket;
  return { gateway, agent, teacher, session, student, studentRepo, roster, rosterRepo, audit, emit, manager };
}

describe('AccessRequestGateway', () => {
  it.each([
    { onRoster: false, outsideRoom: null },
    { onRoster: true, outsideRoom: OUTSIDE_ROOM },
    { onRoster: false, outsideRoom: OUTSIDE_ROOM },
  ])('handles approval when onRoster=$onRoster, outsideRoom=$outsideRoom', async ({ onRoster, outsideRoom }) => {
    const { gateway, agent, teacher, session, student, roster, rosterRepo, audit, emit, manager } = setup(onRoster, outsideRoom);
    const request = await gateway.handleRequestAccess(agent, {
      sessionCode: 'ABC123', studentId: student.mssv, fullName: 'Tên từ client', reason: 'Thi bù',
    });
    expect(request.ok).toBe(true);
    if (!request.ok) throw new Error(request.message);
    expect(emit).toHaveBeenCalledWith('lobby:access_request', expect.objectContaining({
      fullName: student.fullName, needsRoster: !onRoster,
      outsideRoom: outsideRoom && { hostname: outsideRoom.hostname, roomName: outsideRoom.roomName },
    }));

    await expect(gateway.handleResolve(teacher, {
      requestId: request.requestId, approve: true,
    })).resolves.toEqual({ ok: true });
    expect(roster.resolveHomeAssignment).toHaveBeenCalledTimes(onRoster ? 0 : 1);
    expect(roster.ensureManual).toHaveBeenCalledTimes(onRoster ? 0 : 1);
    if (!onRoster) {
      expect(roster.resolveHomeAssignment).toHaveBeenCalledWith(manager, session, student.mssv);
      expect(roster.ensureManual).toHaveBeenCalledWith(manager, 'session', {
        mssv: student.mssv, name: student.fullName, homeClassId: CLASS_ID, homeTeacherId: 'teacher',
      });
    }
    expect(rosterRepo.update).toHaveBeenCalledTimes(outsideRoom || !onRoster ? 1 : 0);
    if (!onRoster) {
      expect(rosterRepo.update).toHaveBeenCalledWith(
        { examSessionId: 'session', studentMssv: student.mssv },
        expect.objectContaining({
          rosterApproval: outsideRoom
            ? { hostname: outsideRoom.hostname, roomName: outsideRoom.roomName }
            : { hostname: 'PC-01', roomName: 'A1.1 · Phòng máy A1.1' },
        }),
      );
    }
    expect(audit.recordUserAction).toHaveBeenCalledWith(expect.objectContaining({
      newValue: expect.objectContaining({ outsideRoom, addedToRoster: !onRoster }),
    }), manager);
    expect(emit).toHaveBeenCalledWith('agent:access-granted', expect.objectContaining({ examSessionId: 'session' }));
  });

  it('rejects a request for a different student and rejects approval after collection begins', async () => {
    const { gateway, agent, teacher, session, student, rosterRepo } = setup(true);
    await expect(gateway.handleRequestAccess(agent, {
      sessionCode: 'ABC123', studentId: 'SV0002', reason: 'Thi bù',
    })).resolves.toMatchObject({ ok: false, code: 'JOIN_REQUIRED' });
    const request = await gateway.handleRequestAccess(agent, {
      sessionCode: 'ABC123', studentId: student.mssv, reason: 'Thi bù',
    });
    if (!request.ok) throw new Error(request.message);
    session.status = 'collecting';
    await expect(gateway.handleResolve(teacher, { requestId: request.requestId, approve: true }))
      .resolves.toMatchObject({ ok: false, code: 'SESSION_NOT_ACTIVE' });
    expect(rosterRepo.update).not.toHaveBeenCalled();
  });
});
