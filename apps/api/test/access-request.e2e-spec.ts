import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { io, Socket } from 'socket.io-client';
import { AppModule } from '../src/app.module';
import { PostgresExceptionFilter } from '../src/common/postgres-exception.filter';
import { createTestAccount } from './helpers/create-account';
import { openSession } from './helpers/open-session';

/**
 * The counterweight to enrollment enforcement.
 *
 * Refusing an unenrolled student closes Security rule 1, but on its own it
 * replaces a security gap with an availability one: a student the registrar
 * missed cannot sit the exam at all, discovered at a moment when nothing can
 * be fixed. The machine enforces the rule; a human can open it; the opening
 * leaves a trace. All three are required together.
 */
describe('Access request (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let baseUrl: string;

  let sessionId: string;
  let sessionCode: string;
  let courseName: string;
  let classId: string;
  let teacherId: string;
  let accessCookie: string;
  let teacherToken: string;
  let rosteredMssv: string;
  let examMachineId: string;
  let outsideMachineId: string;
  let outsideRoomId: string;

  const testMssv = (suffix: string) => `AR${randomUUID().replace(/-/g, '').slice(0, 12)}${suffix}`;
  const STRANGER_MSSV = testMssv('1');
  const DENIED_MSSV = testMssv('2');
  const OTHER_TEACHER_MSSV = testMssv('3');
  const WAITING_MSSV = testMssv('4');
  const OUTSIDE_MSSV = testMssv('5');
  const STRANGER_NAME = 'Lê Văn C';
  const REASON = 'Đăng ký muộn, chưa có trong danh sách';

  const sockets: Socket[] = [];

  function open(headers?: Record<string, string>): Socket {
    const socket = io(`${baseUrl}/exam-live`, {
      reconnection: false,
      forceNew: true,
      extraHeaders: headers,
    });
    sockets.push(socket);
    return socket;
  }

  function connected(socket: Socket): Promise<void> {
    return new Promise((resolve) => socket.on('connect', () => resolve()));
  }

  function ack<T>(socket: Socket, event: string, payload: unknown): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no ack for ${event}`)), 10_000);
      socket.emit(event, payload, (reply: T) => {
        clearTimeout(timer);
        resolve(reply);
      });
    });
  }

  function once<T>(socket: Socket, event: string): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no ${event}`)), 10_000);
      socket.on(event, (body: T) => {
        clearTimeout(timer);
        resolve(body);
      });
    });
  }

  async function requestAccess(agent: Socket, studentId: string, expected: string, machineId = examMachineId) {
    const error = once<{ code: string }>(agent, 'agent:join:error');
    agent.emit('agent:join', { studentId, sessionCode, machineId });
    expect((await error).code).toBe(expected);
    return ack<{ ok: boolean; requestId: string }>(agent, 'agent:request-access', {
      sessionCode, studentId, reason: REASON,
    });
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.useGlobalFilters(new PostgresExceptionFilter());
    await app.listen(0);
    baseUrl = await app.getUrl();
    dataSource = app.get(DataSource);

    const stamp = Date.now();
    const email = `access_teacher_${stamp}@example.com`;
    teacherId = await createTestAccount(dataSource, {
      email,
      password: 'correct-horse-battery',
      role: 'teacher',
    });
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: 'correct-horse-battery' });
    const token: string = login.body.accessToken;
    teacherToken = token;
    accessCookie = `access_token=${token}`;

    const course = { name: 'Access Course' };
    courseName = course.name;
    const [room] = await dataSource.query(
      `INSERT INTO examcollect.room (code, name, capacity, status)
       VALUES ($1, $1, 40, 'active') RETURNING id`, [`AR-ROOM-${stamp}`],
    );
    const [outsideRoom] = await dataSource.query(
      `INSERT INTO examcollect.room (code, name, capacity, status)
       VALUES ($1, $1, 40, 'active') RETURNING id`, [`AR-OTHER-${stamp}`],
    );
    outsideRoomId = outsideRoom.id;
    examMachineId = randomUUID();
    outsideMachineId = randomUUID();
    await dataSource.query(
      `INSERT INTO examcollect.computer (room_id, hostname, cpu, ram_gb, storage, os, status, agent_machine_id)
       VALUES ($1, 'PC-EXAM', 'Test CPU', 8, 'Test disk', 'Windows', 'active', $2),
              ($3, 'PC-OTHER', 'Test CPU', 8, 'Test disk', 'Windows', 'active', $4)`,
      [room.id, examMachineId, outsideRoomId, outsideMachineId],
    );
    const [klass] = await dataSource.query(
      `INSERT INTO examcollect.class (course_name, name, teacher_id)
       VALUES ($1, 'N03', $2) RETURNING id`,
      [courseName, teacherId],
    );
    classId = klass.id;

    // Một sinh viên CÓ trong roster, từ 2026-09-11: mở phiên là đóng
    // băng danh sách dự thi, và một lớp rỗng thì không có gì để chụp.
    // Điều này cũng làm bối cảnh test đúng hơn bối cảnh cũ: ca thật của
    // access-request là "roster CÓ tồn tại, em này không nằm trong đó",
    // không phải "lớp chưa có ai".
    rosteredMssv = testMssv('0');
    await dataSource.query(
      `INSERT INTO examcollect.enrollment
         (student_mssv, student_name, home_class_id, home_teacher_id)
       VALUES ($1, $2, $3, $4)`,
      [rosteredMssv, 'Sinh viên có trong roster', classId, teacherId],
    );
    const [nominalClass] = await dataSource.query(
      `INSERT INTO examcollect.nominal_class (code, name, status)
       VALUES ($1, 'Lớp kiểm thử', 'active') RETURNING id`, [`AR-NC-${stamp}`],
    );
    for (const [mssv, fullName] of [
      [rosteredMssv, 'Sinh viên có trong roster'], [STRANGER_MSSV, STRANGER_NAME],
      [DENIED_MSSV, 'Người bị từ chối'], [OTHER_TEACHER_MSSV, 'Người thứ ba'],
      [WAITING_MSSV, 'Người chờ lâu'], [OUTSIDE_MSSV, 'Sinh viên ngoài phòng'],
    ]) {
      await dataSource.query(
        `INSERT INTO examcollect.student (mssv, full_name, nominal_class_id, status)
         VALUES ($1, $2, $3, 'active')`, [mssv, fullName, nominalClass.id],
      );
    }

    const created = await request(app.getHttpServer())
      .post('/exam-sessions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: `Access Session ${stamp}`,
        classId,
        roomId: room.id,
        semesterName: 'HK kiểm thử',
        examType: 'TK',
        startTime: new Date(Date.now() - 60_000).toISOString(),
        endTime: new Date(Date.now() - 60_000 + 5_400_000).toISOString(),
        startPeriod: 1,
        endPeriod: 2,
        durationMinutes: 90,
        requiredFilenames: ['Cau1.docx'],
      });
    expect(created.status).toBe(201);
    sessionId = created.body.id;
    // Guard §7.1.1: `agent:join` từ chối phiên chưa đóng băng danh sách
    // dự thi. Xem test/helpers/open-session.ts.
    await openSession(app, token, sessionId);
    sessionCode = created.body.code;
  });

  afterAll(async () => {
    for (const socket of sockets) {
      socket.removeAllListeners();
      socket.disconnect();
    }
    // The server still has disconnect handlers to run — attendance writes
    // one event per agent. Closing the pool out from under them turns a
    // green run into a wall of red ERROR lines that mean nothing.
    await new Promise((resolve) => setTimeout(resolve, 500));
    await app?.close();
  });

  it('lets an approved student in, and records who opened the door', async () => {
    const teacher = open({ cookie: accessCookie });
    await connected(teacher);
    teacher.emit('teacher:subscribe', { examSessionId: sessionId });
    await new Promise((r) => setTimeout(r, 300));

    const agent = open();
    await connected(agent);

    // The refusal is what sends the student down this path in the first place.
    const refused = await new Promise<{ code: string }>((resolve) => {
      agent.on('agent:join:error', resolve);
      agent.emit('agent:join', {
        studentId: STRANGER_MSSV,
        sessionCode,
        machineId: examMachineId,
      });
    });
    expect(refused.code).toBe('NOT_ENROLLED');

    const pending = once<{ requestId: string; studentId: string; fullName: string; reason: string }>(
      teacher,
      'lobby:access_request',
    );

    const requested = await ack<{ ok: boolean; requestId?: string }>(
      agent,
      'agent:request-access',
      {
        sessionCode,
        studentId: STRANGER_MSSV,
        fullName: 'Tên cũ do client gửi phải bị bỏ qua',
        reason: REASON,
      },
    );
    expect(requested.ok).toBe(true);

    const seen = await pending;
    expect(seen.studentId).toBe(STRANGER_MSSV);
    expect(seen.fullName).toBe(STRANGER_NAME);
    expect(seen.reason).toBe(REASON);

    const granted = once<{ examSessionId: string }>(agent, 'agent:access-granted');
    const resolved = await ack<{ ok: boolean }>(teacher, 'teacher:resolve-access-request', {
      requestId: seen.requestId,
      approve: true,
    });
    expect(resolved.ok).toBe(true);
    await granted;

    const enrollment = await dataSource.query(
      `SELECT 1 FROM examcollect.enrollment WHERE home_class_id = $1 AND student_mssv = $2`,
      [classId, STRANGER_MSSV],
    );
    expect(enrollment).toHaveLength(0);

    // A machine-enforced rule opened by a human must leave a trace.
    const [entry] = await dataSource.query(
      `SELECT actor_id, actor_type, action, target_id, new_value
         FROM examcollect.audit_log
        WHERE target_id = $1 AND action = 'exam_session.access_granted'`,
      [sessionId],
    );
    expect(entry).toBeDefined();
    expect(entry.actor_type).toBe('user');
    expect(entry.actor_id).toBe(teacherId);
    expect(entry.new_value.studentMssv).toBe(STRANGER_MSSV);
    expect(entry.new_value.reason).toBe(REASON);

    // And the door is actually open now.
    const rejoined = agent;
    const ackBody = await new Promise<{ studentName: string }>((resolve, reject) => {
      rejoined.on('agent:join:ack', resolve);
      rejoined.on('agent:join:error', (e) => reject(new Error(JSON.stringify(e))));
      rejoined.emit('agent:join', {
        fullName: 'bỏ qua',
        studentId: STRANGER_MSSV,
        sessionCode,
        machineId: examMachineId,
      });
    });
    expect(ackBody.studentName).toBe(STRANGER_NAME);

    // Không nhận yêu cầu mới nếu socket chưa qua lượt kiểm tra vào thi.
    const again = open();
    await connected(again);
    const repeat = await ack<{ ok: boolean; code?: string }>(again, 'agent:request-access', {
      sessionCode,
      studentId: STRANGER_MSSV,
      reason: REASON,
    });
    expect(repeat.ok).toBe(false);
    expect(repeat.code).toBe('JOIN_REQUIRED');

    // Có tên trong phiên và có dòng chưa nộp cho mỗi yêu cầu nộp bài.
    const roster = await dataSource.query(
      `SELECT source, student_name, home_class_id, home_teacher_id FROM examcollect.session_roster
        WHERE exam_session_id = $1 AND student_mssv = $2`,
      [sessionId, STRANGER_MSSV],
    );
    expect(roster).toHaveLength(1);
    expect(roster[0]).toMatchObject({ source: 'manual', student_name: STRANGER_NAME, home_class_id: classId, home_teacher_id: teacherId });

    const seats = await dataSource.query(
      `SELECT s.status, s.submitted_at
         FROM examcollect.submission s
        WHERE s.exam_session_id = $1 AND s.student_mssv = $2`,
      [sessionId, STRANGER_MSSV],
    );
    const deliverables = await dataSource.query(
      `SELECT count(*)::int AS n FROM examcollect.required_deliverable WHERE exam_session_id = $1`,
      [sessionId],
    );
    expect(seats).toHaveLength(deliverables[0].n);
    expect(seats.every((r: { status: string }) => r.status === 'not_submitted')).toBe(true);
    expect(seats.every((r: { submitted_at: Date | null }) => r.submitted_at === null)).toBe(true);

    const [rosterView, submissionView, overview, attendance] = await Promise.all([
      request(app.getHttpServer()).get(`/exam-sessions/${sessionId}/roster`).set('Authorization', `Bearer ${teacherToken}`),
      request(app.getHttpServer()).get(`/exam-sessions/${sessionId}/submissions`).set('Authorization', `Bearer ${teacherToken}`),
      request(app.getHttpServer()).get('/submissions/overview').query({ student: STRANGER_MSSV }).set('Authorization', `Bearer ${teacherToken}`),
      request(app.getHttpServer()).get(`/exam-sessions/${sessionId}/attendance`).set('Authorization', `Bearer ${teacherToken}`),
    ]);
    expect(rosterView.body.students).toContainEqual({ mssv: STRANGER_MSSV, name: STRANGER_NAME, source: 'manual' });
    expect(submissionView.body.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ studentMssv: STRANGER_MSSV, status: 'not_submitted' }),
    ]));
    expect(overview.body.items).toEqual(expect.arrayContaining([expect.objectContaining({ id: sessionId })]));
    const attendanceMssv = [
      ...(attendance.body.present ?? []),
      ...(attendance.body.absent ?? []),
      ...(attendance.body.makeup ?? []),
    ].map((row: { mssv: string }) => row.mssv);
    expect(attendanceMssv).toContain(STRANGER_MSSV);
  });

  it('tells the student when the invigilator refuses', async () => {
    const teacher = open({ cookie: accessCookie });
    await connected(teacher);
    teacher.emit('teacher:subscribe', { examSessionId: sessionId });
    await new Promise((r) => setTimeout(r, 300));

    const agent = open();
    await connected(agent);
    const pending = once<{ requestId: string }>(teacher, 'lobby:access_request');
    expect((await requestAccess(agent, DENIED_MSSV, 'NOT_ENROLLED')).ok).toBe(true);
    const seen = await pending;

    const denied = once<{ examSessionId: string }>(agent, 'agent:access-denied');
    await ack(teacher, 'teacher:resolve-access-request', {
      requestId: seen.requestId,
      approve: false,
    });
    await denied;

    // A refusal must not quietly add anybody to the roster.
    const rows = await dataSource.query(
      `SELECT 1 FROM examcollect.session_roster WHERE exam_session_id = $1 AND student_mssv = $2`,
      [sessionId, DENIED_MSSV],
    );
    expect(rows).toHaveLength(0);
  });

  it('refuses to resolve a request from someone who does not own the session', async () => {
    const stamp = Date.now();
    const otherEmail = `access_other_${stamp}@example.com`;
    await createTestAccount(dataSource, {
      email: otherEmail,
      password: 'correct-horse-battery',
      role: 'teacher',
    });
    const otherLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: otherEmail, password: 'correct-horse-battery' });

    const intruder = open({ cookie: `access_token=${otherLogin.body.accessToken}` });
    await connected(intruder);

    const agent = open();
    await connected(agent);
    const requested = await requestAccess(agent, OTHER_TEACHER_MSSV, 'NOT_ENROLLED');

    const reply = await ack<{ ok: boolean; code?: string }>(
      intruder,
      'teacher:resolve-access-request',
      { requestId: requested.requestId, approve: true },
    );

    // Otherwise any authenticated teacher could admit students to any exam.
    expect(reply.ok).toBe(false);
    expect(reply.code).toBe('FORBIDDEN');
  });
  it('replays still-pending requests to a teacher who subscribes later', async () => {
    const agent = open();
    await connected(agent);
    expect((await requestAccess(agent, WAITING_MSSV, 'NOT_ENROLLED')).ok).toBe(true);

    // The invigilator refreshes the page — a brand-new socket that missed
    // the original broadcast. A request nobody can see is a student waiting
    // forever.
    const reopened = open({ cookie: accessCookie });
    await connected(reopened);
    // Collect the whole replay rather than the first event: earlier tests in
    // this file leave their own requests pending, and this one is about
    // "did mine survive", not "was mine the only one".
    const replayed: Array<{ studentId: string }> = [];
    reopened.on('lobby:access_request', (body: { studentId: string }) => {
      replayed.push(body);
    });
    reopened.emit('teacher:subscribe', { examSessionId: sessionId });
    await new Promise((r) => setTimeout(r, 500));

    expect(replayed.map((r) => r.studentId)).toContain(WAITING_MSSV);
  });

  it.each([true, false])('approves a registered outside-room machine (on roster: %s)', async (onRoster) => {
    const studentId = onRoster ? rosteredMssv : OUTSIDE_MSSV;
    const teacher = open({ cookie: accessCookie });
    await connected(teacher);
    teacher.emit('teacher:subscribe', { examSessionId: sessionId });
    await new Promise((resolve) => setTimeout(resolve, 300));
    const agent = open();
    await connected(agent);

    const pending = once<{ requestId: string; needsRoster: boolean; outsideRoom: { hostname: string } }>(teacher, 'lobby:access_request');
    const request = await requestAccess(agent, studentId, 'OUTSIDE_ROOM_APPROVAL_REQUIRED', outsideMachineId);
    expect(request.ok).toBe(true);
    expect(await pending).toMatchObject({ requestId: request.requestId, needsRoster: !onRoster, outsideRoom: { hostname: 'PC-OTHER' } });
    const granted = once(agent, 'agent:access-granted');
    expect(await ack(teacher, 'teacher:resolve-access-request', {
      requestId: request.requestId, approve: true,
    })).toMatchObject({ ok: true });
    await granted;

    const reconnect = open();
    await connected(reconnect);
    const joined = once(reconnect, 'agent:join:ack');
    reconnect.emit('agent:join', { studentId, sessionCode, machineId: outsideMachineId });
    expect(await joined).toMatchObject({ examSessionId: sessionId });
    const [row] = await dataSource.query(
      `SELECT source, outside_room_approval, roster_approval FROM examcollect.session_roster WHERE exam_session_id = $1 AND student_mssv = $2`,
      [sessionId, studentId],
    );
    expect(row).toMatchObject({ source: onRoster ? 'frozen' : 'manual', outside_room_approval: { roomId: outsideRoomId } });
    if (!onRoster) {
      expect(row.roster_approval).toMatchObject({ hostname: 'PC-OTHER' });
    }
    if (!onRoster) {
      const seats = await dataSource.query(
        `SELECT status FROM examcollect.submission WHERE exam_session_id = $1 AND student_mssv = $2`,
        [sessionId, studentId],
      );
      expect(seats.length).toBeGreaterThan(0);
      expect(seats.every((seat: { status: string }) => seat.status === 'not_submitted')).toBe(true);
    }
  });
});
