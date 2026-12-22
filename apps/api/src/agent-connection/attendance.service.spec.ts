import { Repository } from 'typeorm';
import { AttendanceService } from './attendance.service';
import { AgentConnectionEventEntity } from './entities/agent-connection-event.entity';
import { EnrollmentEntity } from '../course/entities/enrollment.entity';
import { ClassEntity } from '../course/entities/class.entity';
import { SubmissionEntity } from '../submission/entities/submission.entity';
import { ExamSessionEntity } from '../exam-session/entities/exam-session.entity';
import { SessionRosterEntity } from '../exam-session/entities/session-roster.entity';

function makeSession(overrides: Partial<ExamSessionEntity> = {}): ExamSessionEntity {
  return {
    id: 'session-1',
    classId: 'class-main',
    status: 'active',
    startTime: new Date('2026-12-03T07:00:00.000Z'),
    endTime: new Date('2026-12-03T08:30:00.000Z'),
    attendanceConfirmedAt: null,
    attendanceConfirmedCount: null,
    ...overrides,
  } as ExamSessionEntity;
}

function createService(mocks: {
  events?: Partial<AgentConnectionEventEntity>[];
  enrollments?: Partial<EnrollmentEntity>[];
  classes?: Partial<ClassEntity>[];
  submissions?: Partial<SubmissionEntity>[];
  sessionRoster?: Partial<SessionRosterEntity>[];
}) {
  const eventsRepo = {
    find: jest.fn().mockResolvedValue(mocks.events ?? []),
  } as unknown as Repository<AgentConnectionEventEntity>;
  const enrollmentsRepo = {
    find: jest.fn().mockResolvedValue(mocks.enrollments ?? []),
  } as unknown as Repository<EnrollmentEntity>;
  const classesRepo = {
    find: jest.fn().mockResolvedValue(
      mocks.classes ?? [{ id: 'class-main', name: 'Nhóm 01' }],
    ),
  } as unknown as Repository<ClassEntity>;
  const submissionsRepo = {
    find: jest.fn().mockResolvedValue(mocks.submissions ?? []),
  } as unknown as Repository<SubmissionEntity>;
  const sessionRosterRepo = {
    find: jest.fn().mockResolvedValue(mocks.sessionRoster ?? []),
  } as unknown as Repository<SessionRosterEntity>;

  const service = new AttendanceService(
    eventsRepo,
    enrollmentsRepo,
    classesRepo,
    submissionsRepo,
    sessionRosterRepo,
  );

  return { service, enrollmentsRepo, sessionRosterRepo };
}

describe('AttendanceService.rememberSeatLabel', () => {
  function serviceWithUpdate(update: jest.Mock) {
    return new AttendanceService(
      {} as Repository<AgentConnectionEventEntity>,
      {} as Repository<EnrollmentEntity>,
      {} as Repository<ClassEntity>,
      { update } as unknown as Repository<SubmissionEntity>,
      {} as Repository<SessionRosterEntity>,
    );
  }

  it('writes the seat onto every submission row for that student', async () => {
    const update = jest.fn().mockResolvedValue(undefined);
    const service = serviceWithUpdate(update);

    await service.rememberSeatLabel('session-1', '20000001', 'P01');

    expect(update).toHaveBeenCalledWith(
      { examSessionId: 'session-1', studentMssv: '20000001' },
      { seatLabel: 'P01' },
    );
  });

  it('does not overwrite a stored seat with a blank label', async () => {
    const update = jest.fn();
    const service = serviceWithUpdate(update);

    await service.rememberSeatLabel('session-1', '20000001', '  ');

    expect(update).not.toHaveBeenCalled();
  });
});

describe('AttendanceService.buildView', () => {
  it('uses session_roster instead of class enrollment once the session roster is populated', async () => {
    const { service, enrollmentsRepo } = createService({
      enrollments: [
        { studentMssv: '10000001', studentName: 'Sinh viên cũ', homeClassId: 'class-main' },
      ],
      sessionRoster: [
        {
          studentMssv: '20000001',
          studentName: 'Sinh viên mới 1',
          homeClassId: 'class-main',
          source: 'attached',
        },
        {
          studentMssv: '20000002',
          studentName: 'Sinh viên mới 2',
          homeClassId: 'class-main',
          source: 'attached',
        },
      ],
    });

    const view = await service.buildView(makeSession());

    expect(view.rosterFrozen).toBe(true);
    expect(view.rosterSize).toBe(2);
    expect(view.present).toEqual([]);
    expect(view.absent.map((s) => s.mssv)).toEqual(['20000001', '20000002']);
    expect(view.absent.every((s) => s.rosterSource === 'attached')).toBe(true);
    expect(view.absent.map((s) => s.mssv)).not.toContain('10000001');
    expect(enrollmentsRepo.find).not.toHaveBeenCalled();
  });

  it('falls back to class enrollment when session_roster is still empty', async () => {
    const { service, enrollmentsRepo } = createService({
      enrollments: [
        { studentMssv: '10000001', studentName: 'Sinh viên lớp', homeClassId: 'class-main' },
      ],
      sessionRoster: [],
    });

    const view = await service.buildView(makeSession({ status: 'scheduled' }));

    expect(view.rosterFrozen).toBe(false);
    expect(view.rosterSize).toBe(1);
    expect(view.absent.map((s) => s.mssv)).toEqual(['10000001']);
    expect(enrollmentsRepo.find).toHaveBeenCalledTimes(1);
  });

  it('keeps make-up students out of absent/rosterSize and lists them in makeup', async () => {
    const { service } = createService({
      classes: [
        { id: 'class-main', name: 'Nhóm 01' },
        { id: 'class-other', name: 'Nhóm N05' },
      ],
      sessionRoster: [
        {
          studentMssv: '20000001',
          studentName: 'Sinh viên chính',
          homeClassId: 'class-main',
          source: 'frozen',
        },
        {
          studentMssv: '20000099',
          studentName: 'Phạm Thi Bù',
          homeClassId: 'class-other',
          source: 'manual',
          rosterApproval: { hostname: 'Student02', roomName: 'A1.1 · Phòng máy A1.1' },
        },
      ],
      events: [
        {
          studentMssv: '20000099',
          eventType: 'connected',
          joinedLate: false,
          occurredAt: new Date('2026-12-03T07:01:00.000Z'),
        },
      ],
    });

    const view = await service.buildView(makeSession());

    expect(view.rosterSize).toBe(1);
    expect(view.absent.map((s) => s.mssv)).toEqual(['20000001']);
    expect(view.makeup).toHaveLength(1);
    expect(view.makeup[0]).toMatchObject({
      mssv: '20000099',
      name: 'Phạm Thi Bù',
      homeClassName: 'Nhóm N05',
      rosterSource: 'manual',
    });
    expect(view.rosterApprovals).toEqual({
      '20000099': { hostname: 'Student02', roomName: 'A1.1 · Phòng máy A1.1' },
    });
  });

  it('keeps a disconnected make-up student in makeup so the lobby can show connection status', async () => {
    const { service } = createService({
      classes: [
        { id: 'class-main', name: 'Nhóm 01' },
        { id: 'class-other', name: 'Nhóm N05' },
      ],
      sessionRoster: [
        {
          studentMssv: '20000099',
          studentName: 'Phạm Thi Bù',
          homeClassId: 'class-other',
          source: 'manual',
        },
      ],
      events: [
        {
          studentMssv: '20000099',
          eventType: 'connected',
          joinedLate: false,
          occurredAt: new Date('2026-12-03T07:01:00.000Z'),
        },
        {
          studentMssv: '20000099',
          eventType: 'disconnected',
          joinedLate: false,
          occurredAt: new Date('2026-12-03T07:20:00.000Z'),
        },
      ],
    });

    const view = await service.buildView(makeSession());

    expect(view.makeup).toHaveLength(1);
    expect(view.makeup[0]).toMatchObject({
      mssv: '20000099',
      connected: false,
      homeClassName: 'Nhóm N05',
    });
    expect(view.absent.map((s) => s.mssv)).not.toContain('20000099');
  });

  it('groups students who joined from the same machine as a review signal', async () => {
    const { service } = createService({
      sessionRoster: [
        { studentMssv: '20000001', studentName: 'Nguyễn Văn A', homeClassId: 'class-main', source: 'frozen' },
        { studentMssv: '20000002', studentName: 'Trần Thị B', homeClassId: 'class-main', source: 'frozen' },
      ],
      events: [
        {
          studentMssv: '20000001',
          eventType: 'connected',
          joinedLate: false,
          occurredAt: new Date('2026-12-03T07:01:00.000Z'),
          computerId: 'pc-1',
          hostname: 'Student02',
          seatLabel: 'P01',
          roomName: 'A1.1 · Phòng máy A1.1',
        },
        {
          studentMssv: '20000002',
          eventType: 'connected',
          joinedLate: false,
          occurredAt: new Date('2026-12-03T07:02:00.000Z'),
          computerId: 'pc-1',
          hostname: 'Student02',
          seatLabel: 'P01',
          roomName: 'A1.1 · Phòng máy A1.1',
        },
      ],
    });

    const view = await service.buildView(makeSession());
    expect(view.sharedMachineGroups).toHaveLength(1);
    expect(view.sharedMachineGroups?.[0].students.map((student) => student.mssv)).toEqual([
      '20000001',
      '20000002',
    ]);
  });
});
