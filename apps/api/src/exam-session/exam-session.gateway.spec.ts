import { Subject } from 'rxjs';
import { Socket } from 'socket.io';
import { Repository } from 'typeorm';
import { ExamSessionGateway } from './exam-session.gateway';
import { ExamSessionService } from './exam-session.service';
import { JwtService } from '@nestjs/jwt';
import { ExamSessionEvents } from './exam-session.events';
import { EnrollmentService } from '../course/enrollment.service';
import { AccessRequestStore } from './access-request.store';
import { AgentJoinLockStore } from './agent-join-lock.store';
import { AttendanceService } from '../agent-connection/attendance.service';
import { StorageService } from '../storage/storage.service';
import { ExamMaterialService } from './exam-material.service';
import { SessionRosterService } from './session-roster.service';
import { ComputerEntity } from '../master-data/entities/computer.entity';
import { RoomEntity } from '../master-data/entities/room.entity';

function makeSocket(id: string) {
  const emitted: Array<{ event: string; payload: unknown }> = [];
  const socket = {
    id,
    data: {} as Record<string, unknown>,
    handshake: { address: '127.0.0.1' },
    emit: jest.fn((event: string, payload: unknown) => {
      emitted.push({ event, payload });
    }),
    join: jest.fn().mockResolvedValue(undefined),
    to: jest.fn(() => ({ emit: jest.fn() })),
    disconnect: jest.fn(),
  } as unknown as Socket;
  return { socket, emitted };
}

function makeGateway() {
  const session = {
    id: 'session-1',
    code: 'ABCDEF',
    name: 'Kiểm tra giữa kỳ',
    status: 'active',
    roomId: 'room-1',
    roomName: 'H301',
    teacherId: 'teacher-1',
    startTime: new Date(Date.now() - 60_000),
    endTime: new Date(Date.now() + 60 * 60_000),
  };

  const examSessions = {
    findByCode: jest.fn(async () => {
      await new Promise((r) => setTimeout(r, 10));
      return session;
    }),
    listRequiredDeliverablesWithEntries: jest.fn(async () => {
      await new Promise((r) => setTimeout(r, 10));
      return [
        {
          deliverable: {
            id: 'd1',
            requiredFilename: '{MSSV}.zip',
            deliverableType: 'code_project',
          },
          entries: ['{MSSV}.java'],
        },
      ];
    }),
  } as unknown as ExamSessionService;

  const sessionRoster = {
    isFrozen: jest.fn().mockResolvedValue(true),
    findEntry: jest.fn(async (_sessionId: string, mssv: string) => ({
      studentMssv: mssv,
      studentName: `SV ${mssv}`,
      homeClassId: 'class-1',
      homeTeacherId: 'teacher-1',
    })),
  } as unknown as SessionRosterService;

  const events = {
    finalized$: new Subject(),
    materialAdded$: new Subject(),
  } as unknown as ExamSessionEvents;

  const attendance = {
    recordJoin: jest.fn().mockResolvedValue(undefined),
    rememberSeatLabel: jest.fn().mockResolvedValue(undefined),
  } as unknown as AttendanceService;

  const storage = {
    buildBackupKey: jest.fn((sid: string, mssv: string) => `backups/${sid}/${mssv}`),
    objectExists: jest.fn().mockResolvedValue(false),
  } as unknown as StorageService;

  const materials = {
    countForAgent: jest.fn().mockResolvedValue(2),
    listForAgent: jest.fn(),
  } as unknown as ExamMaterialService;

  const rooms = {
    findOne: jest.fn().mockResolvedValue({ id: 'room-1', code: 'H301' }),
  } as unknown as Repository<RoomEntity>;

  const computerInRoom = {
    id: 'pc-1',
    roomId: 'room-1',
    hostname: 'PC-01',
    macAddress: 'aa:bb:cc:dd:ee:01',
    agentMachineId: 'machine-1',
    location: 'P01',
  };
  const computerQuery = {
    where: jest.fn().mockReturnThis(),
    orWhere: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue([computerInRoom]),
    getOne: jest.fn().mockResolvedValue(computerInRoom),
  };
  const computers = {
    createQueryBuilder: jest.fn(() => computerQuery),
  } as unknown as Repository<ComputerEntity>;

  const gateway = new ExamSessionGateway(
    examSessions,
    {} as JwtService,
    events,
    {} as EnrollmentService,
    new AccessRequestStore(),
    new AgentJoinLockStore(),
    attendance,
    storage,
    materials,
    sessionRoster,
    computers,
    rooms,
  );

  return {
    gateway,
    examSessions,
    sessionRoster,
    attendance,
    storage,
    materials,
    rooms,
    computers,
    computerQuery,
  };
}

const MACHINE = {
  machineId: 'machine-1',
  machineName: 'PC-01',
  macAddress: 'AA:BB:CC:DD:EE:01',
};

describe('ExamSessionGateway.handleAgentJoin', () => {
  it('coalesces shared lookups and skips isFrozen when 10 agents join concurrently', async () => {
    const {
      gateway,
      examSessions,
      sessionRoster,
      attendance,
      materials,
      rooms,
    } = makeGateway();

    const clients = Array.from({ length: 10 }, (_, i) => {
      const mssv = `200000${String(i + 1).padStart(2, '0')}`;
      return { mssv, ...makeSocket(`sock-${i + 1}`) };
    });

    await Promise.all(
      clients.map(({ socket, mssv }) =>
        gateway.handleAgentJoin(socket, {
          fullName: `SV ${mssv}`,
          studentId: mssv,
          sessionCode: 'abcdef',
          ...MACHINE,
        }),
      ),
    );

    expect(examSessions.findByCode).toHaveBeenCalledTimes(1);
    expect(sessionRoster.isFrozen).not.toHaveBeenCalled();
    expect(sessionRoster.findEntry).toHaveBeenCalledTimes(10);
    expect(examSessions.listRequiredDeliverablesWithEntries).toHaveBeenCalledTimes(1);
    expect(rooms.findOne).toHaveBeenCalledTimes(1);
    expect(materials.countForAgent).toHaveBeenCalledTimes(1);
    expect(materials.listForAgent).not.toHaveBeenCalled();
    expect(attendance.recordJoin).toHaveBeenCalledTimes(10);

    for (const { mssv, emitted } of clients) {
      expect(emitted).toHaveLength(1);
      expect(emitted[0].event).toBe('agent:join:ack');
      expect(emitted[0].payload).toMatchObject({
        examSessionId: 'session-1',
        studentName: `SV ${mssv}`,
        examMaterialCount: 2,
        requiredFiles: [`${mssv}.zip`],
      });
    }
  });

  it('emits SESSION_NOT_OPEN when findEntry misses and roster is not frozen', async () => {
    const { gateway, sessionRoster } = makeGateway();
    (sessionRoster.findEntry as jest.Mock).mockResolvedValueOnce(null);
    (sessionRoster.isFrozen as jest.Mock).mockResolvedValueOnce(false);

    const { socket, emitted } = makeSocket('sock-unfrozen');
    await gateway.handleAgentJoin(socket, {
      fullName: 'SV 20000001',
      studentId: '20000001',
      sessionCode: 'ABCDEF',
      ...MACHINE,
    });

    expect(emitted).toHaveLength(1);
    expect(emitted[0].event).toBe('agent:join:error');
    expect(emitted[0].payload).toMatchObject({ code: 'SESSION_NOT_OPEN' });
  });

  it('emits NOT_ENROLLED when findEntry misses and roster is frozen', async () => {
    const { gateway, sessionRoster } = makeGateway();
    (sessionRoster.findEntry as jest.Mock).mockResolvedValueOnce(null);
    (sessionRoster.isFrozen as jest.Mock).mockResolvedValueOnce(true);

    const { socket, emitted } = makeSocket('sock-not-enrolled');
    await gateway.handleAgentJoin(socket, {
      fullName: 'SV 20000099',
      studentId: '20000099',
      sessionCode: 'ABCDEF',
      ...MACHINE,
    });

    expect(emitted).toHaveLength(1);
    expect(emitted[0].event).toBe('agent:join:error');
    expect(emitted[0].payload).toMatchObject({ code: 'NOT_ENROLLED' });
    expect(socket.data.accessRequestCandidate).toMatchObject({
      examSessionId: 'session-1',
      studentId: '20000099',
      outsideRoom: null,
      machine: { hostname: 'PC-01', roomName: 'H301' },
    });
  });

  it('stores the resolved seat so collection can render {SOMAY}', async () => {
    const { gateway, attendance, examSessions } = makeGateway();
    (examSessions.listRequiredDeliverablesWithEntries as jest.Mock).mockResolvedValue([
      {
        deliverable: {
          id: 'd1',
          requiredFilename: '{SOMAY}_{MSSV}.zip',
          deliverableType: 'code_project',
        },
        entries: [],
      },
    ]);

    const { socket, emitted } = makeSocket('sock-seat');
    await gateway.handleAgentJoin(socket, {
      fullName: 'SV 20000001',
      studentId: '20000001',
      sessionCode: 'abcdef',
      ...MACHINE,
    });

    expect(attendance.recordJoin).toHaveBeenCalledWith(
      'session-1',
      '20000001',
      expect.any(Date),
      expect.objectContaining({
        computerId: 'pc-1',
        hostname: 'PC-01',
        seatLabel: 'P01',
      }),
    );
    expect(attendance.rememberSeatLabel).toHaveBeenCalledWith('session-1', '20000001', 'P01');
    expect(socket.data).toMatchObject({ seatLabel: 'P01' });
    expect(emitted[0].payload).toMatchObject({
      requiredFiles: ['P01_20000001.zip'],
    });
  });

  it.each([true, false])('offers approval for a registered outside machine (on roster: %s)', async (onRoster) => {
    const { gateway, computerQuery, sessionRoster } = makeGateway();
    if (!onRoster) (sessionRoster.findEntry as jest.Mock).mockResolvedValueOnce(null);
    computerQuery.getMany.mockResolvedValueOnce([
      {
        id: 'pc-other',
        roomId: 'room-other',
        hostname: 'PC-01',
        macAddress: 'aa:bb:cc:dd:ee:01',
        agentMachineId: 'machine-1',
        location: 'P01',
        status: 'active',
      },
    ]);

    const { socket, emitted } = makeSocket('sock-wrong-room');
    await gateway.handleAgentJoin(socket, {
      studentId: '20000001',
      sessionCode: 'ABCDEF',
      ...MACHINE,
    });

    expect(socket.data.accessRequestCandidate).toMatchObject({
      examSessionId: 'session-1', studentId: '20000001', outsideRoom: { computerId: 'pc-other', roomId: 'room-other' },
    });
    expect(emitted).toHaveLength(1);
    expect(emitted[0].event).toBe('agent:join:error');
    expect(emitted[0].payload).toMatchObject({ code: 'OUTSIDE_ROOM_APPROVAL_REQUIRED' });
  });

  it('allows a reconnect from the approved machine but still requires approval on another machine', async () => {
    const { gateway, computerQuery, sessionRoster } = makeGateway();
    const approved = { computerId: 'pc-other', roomId: 'room-other', examRoomId: 'room-1' };
    (sessionRoster.findEntry as jest.Mock).mockResolvedValue({ studentName: 'Sinh viên', outsideRoomApproval: approved });
    const computer = { id: 'pc-other', roomId: 'room-other', hostname: 'PC-01', location: 'P01', status: 'active' };
    computerQuery.getMany.mockResolvedValueOnce([computer]);
    const payload = { studentId: '20000001', sessionCode: 'ABCDEF', ...MACHINE };
    const first = makeSocket('sock-approved');
    await gateway.handleAgentJoin(first.socket, payload);
    expect(first.emitted[0].event).toBe('agent:join:ack');

    computerQuery.getMany.mockResolvedValueOnce([{ ...computer, id: 'pc-different' }]);
    const second = makeSocket('sock-unapproved');
    await gateway.handleAgentJoin(second.socket, payload);
    expect(second.emitted[0].payload).toMatchObject({ code: 'OUTSIDE_ROOM_APPROVAL_REQUIRED' });
  });

  it('emits MACHINE_NOT_IN_ROOM when a catalog session join has no machine identity', async () => {
    const { gateway, sessionRoster } = makeGateway();
    const { socket, emitted } = makeSocket('sock-no-machine');
    await gateway.handleAgentJoin(socket, {
      studentId: '20000001',
      sessionCode: 'ABCDEF',
    });

    expect(sessionRoster.findEntry).not.toHaveBeenCalled();
    expect(emitted[0].payload).toMatchObject({ code: 'MACHINE_NOT_IN_ROOM' });
  });
});
