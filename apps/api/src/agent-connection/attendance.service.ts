import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AgentConnectionEventEntity } from './entities/agent-connection-event.entity';
import { EnrollmentEntity } from '../course/entities/enrollment.entity';
import { ClassEntity } from '../course/entities/class.entity';
import { SubmissionEntity } from '../submission/entities/submission.entity';
import { ExamSessionEntity } from '../exam-session/entities/exam-session.entity';
import {
  SessionRosterEntity,
  type SessionRosterSource,
} from '../exam-session/entities/session-roster.entity';
import { isExamOver } from '../exam-session/exam-session.types';
import { persistableSeatLabel } from '../exam-session/filename-template';
import {
  AttendanceDiscrepancy,
  AttendanceStudentView,
  AttendanceView,
} from './attendance.types';
import {
  buildSharedMachineGroups,
  type JoinMachineSnapshot,
} from './shared-machine';

/** The events that mean "this student is currently in the room". */
const PRESENT_EVENTS = new Set(['connected', 'reconnected']);

/** Cắt theo độ dài cột: ghi nhật ký join không được làm hỏng sự kiện vào phòng. */
function clipJoinField(value: string | null | undefined, max: number): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}

/**
 * Attendance, written to the log and read back out of it.
 *
 * Before this, who had joined lived only in the invigilator's browser tab —
 * one refresh and it was gone, and there was no baseline to measure
 * submissions against afterwards. `agent_connection_event` was designed for
 * exactly this and had never been written to.
 *
 * Nothing here stores presence a second time. Every group, every mark, and
 * the discrepancy are all folded out of the event stream, so the answer can
 * never drift from the log that produced it.
 */
@Injectable()
export class AttendanceService {
  private readonly logger = new Logger(AttendanceService.name);

  constructor(
    @InjectRepository(AgentConnectionEventEntity)
    private readonly events: Repository<AgentConnectionEventEntity>,
    @InjectRepository(EnrollmentEntity)
    private readonly enrollments: Repository<EnrollmentEntity>,
    @InjectRepository(ClassEntity)
    private readonly classes: Repository<ClassEntity>,
    @InjectRepository(SubmissionEntity)
    private readonly submissions: Repository<SubmissionEntity>,
    // Đọc thẳng bảng thay vì gọi SessionRosterService.isFrozen: lấy
    // service đó về đây kéo theo ExamSessionModule, và module này
    // được ExamSessionModule import (xem comment ở AgentConnectionModule).
    @InjectRepository(SessionRosterEntity)
    private readonly sessionRoster: Repository<SessionRosterEntity>,
  ) {}

  /**
   * Writes `connected`, or `reconnected` if this MSSV has been seen in this
   * session before. The distinction is the whole point of §6.3: after a
   * headcount, a machine that crashed and came back must not read the same
   * as someone who appeared out of nowhere.
   *
   * `joinedLate` is set from the clock, never from an approval — CLAUDE.md
   * Phase 2 step 6. A legitimate student arriving late already loses time;
   * adding friction on top would be the wrong trade.
   *
   * Never throws into the join path: attendance is a record of what
   * happened, and failing to write it must not deny a student their exam.
   */
  async recordJoin(
    examSessionId: string,
    studentMssv: string,
    startTime: Date,
    machine?: JoinMachineSnapshot,
  ): Promise<void> {
    // Stamped here, not left to the column default. The default is the
    // moment the INSERT reaches Postgres, which is not the moment the thing
    // happened — and under load those two orders can disagree. A log whose
    // whole job is telling "came back" from "appeared afterwards" cannot
    // have its ordering decided by how busy the pool was.
    const occurredAt = new Date();
    try {
      const seenBefore = await this.events.count({
        where: { examSessionId, studentMssv },
      });
      await this.events.insert({
        examSessionId,
        studentMssv,
        eventType: seenBefore > 0 ? 'reconnected' : 'connected',
        joinedLate: occurredAt.getTime() > startTime.getTime(),
        occurredAt,
        machineId: clipJoinField(machine?.machineId, 64),
        hostname: clipJoinField(machine?.hostname, 100),
        macAddress: clipJoinField(machine?.macAddress, 17),
        computerId: clipJoinField(machine?.computerId, 36),
        seatLabel: persistableSeatLabel(machine?.seatLabel ?? '') || null,
        roomName: clipJoinField(machine?.roomName, 200),
      });
    } catch (error) {
      this.logger.error(
        `could not log join for ${studentMssv} in session ${examSessionId}`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  /**
   * Ghi nhãn ghế lên mọi dòng bài của sinh viên trong phiên.
   *
   * `{SOMAY}` được resolve lúc join để tạo thư mục trên máy thi, nhưng tên
   * file lúc thu bài render lại từ DB. Không ghi ghế xuống đây thì lần render
   * đó ra `UNKNOWN`. Ghế rỗng không ghi - tránh xoá nhãn đã có.
   *
   * Không ném lỗi vào đường join: thiếu nhãn làm tên file sai, không được
   * phép chặn sinh viên vào thi.
   */
  async rememberSeatLabel(
    examSessionId: string,
    studentMssv: string,
    seatLabel: string,
  ): Promise<void> {
    const label = persistableSeatLabel(seatLabel);
    if (!label) return;
    try {
      await this.submissions.update({ examSessionId, studentMssv }, { seatLabel: label });
    } catch (error) {
      this.logger.error(
        `could not store seat label for ${studentMssv} in session ${examSessionId}`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  /** Same contract as recordJoin: logged if possible, never fatal. */
  async recordDisconnect(examSessionId: string, studentMssv: string): Promise<void> {
    const occurredAt = new Date();
    try {
      await this.events.insert({
        examSessionId,
        studentMssv,
        eventType: 'disconnected',
        joinedLate: false,
        occurredAt,
      });
    } catch (error) {
      this.logger.error(
        `could not log disconnect for ${studentMssv} in session ${examSessionId}`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  /** How many students are in the room right now — the headcount's number. */
  async countPresent(examSessionId: string): Promise<number> {
    const events = await this.loadEvents(examSessionId);
    return [...this.fold(events).values()].filter((s) => s.connected).length;
  }

  /**
   * The lobby's whole answer: three groups, the headcount, and — once the
   * session is over — who submitted without having been counted.
   */
  async buildView(session: ExamSessionEntity): Promise<AttendanceView> {
    const events = await this.loadEvents(session.id);
    const seen = this.fold(events);

    const sessionRosterRows = await this.sessionRoster.find({
      where: { examSessionId: session.id },
      select: {
        studentMssv: true,
        studentName: true,
        homeClassId: true,
        source: true,
        outsideRoomApproval: true,
        rosterApproval: true,
      },
    });
    const sessionRosterSources: Record<string, SessionRosterSource> = {};
    const outsideRoomApprovals: NonNullable<AttendanceView['outsideRoomApprovals']> = {};
    const rosterApprovals: NonNullable<AttendanceView['rosterApprovals']> = {};
    for (const row of sessionRosterRows) {
      const key = row.studentMssv.toLowerCase();
      sessionRosterSources[key] = row.source;
      if (row.outsideRoomApproval) {
        const { hostname, roomName } = row.outsideRoomApproval;
        outsideRoomApprovals[key] = { hostname, roomName };
      }
      if (row.rosterApproval) {
        const { hostname, roomName } = row.rosterApproval;
        rosterApprovals[key] = { hostname, roomName };
      }
    }

    // Lớp của phiên CỘNG mọi lớp mà ảnh chốt đã kéo vào: sinh viên thi bù
    // được duyệt qua luồng xin phép mang lớp GỐC của họ, và hiện họ ra kèm
    // đúng lớp đó là toàn bộ lý do nhóm này tồn tại. Lọc thẳng theo
    // `session.classId` sẽ làm họ biến mất khỏi sảnh.
    const relevantIds = [
      ...new Set([session.classId, ...sessionRosterRows.map((row) => row.homeClassId)]),
    ];
    const classNames = new Map(
      (await this.classes.find({ where: { id: In(relevantIds) } })).map((row) => [
        row.id,
        row.name,
      ]),
    );

    const confirmedAt = session.attendanceConfirmedAt;
    // Cùng một phép đo với SessionRosterService.isFrozen - cái mà
    // `agent:join` hỏi trước khi cho một sinh viên vào phòng.
    // Khi phiên đã có ảnh chốt (sau khi mở hoặc import danh sách riêng),
    // `session_roster` mới là danh sách hiệu lực; chỉ fallback sang
    // `enrollment` của lớp khi phiên chưa có ảnh chốt nào.
    const frozenRows = sessionRosterRows.length;
    const effectiveEntries: Array<{
      studentMssv: string;
      studentName: string;
      homeClassId: string;
    }> =
      frozenRows > 0
        ? sessionRosterRows
        : await this.enrollments.find({
            where: { homeClassId: In(relevantIds) },
          });

    const byMssv = new Map(
      effectiveEntries.map((row) => [row.studentMssv.toLowerCase(), row]),
    );
    const roster = effectiveEntries.filter((row) => row.homeClassId === session.classId);

    const withSource = (view: AttendanceStudentView): AttendanceStudentView => {
      const source = sessionRosterSources[view.mssv.toLowerCase()];
      return source ? { ...view, rosterSource: source } : view;
    };

    const present: AttendanceStudentView[] = [];
    const absent: AttendanceStudentView[] = [];
    const makeup: AttendanceStudentView[] = [];

    for (const enrollment of roster) {
      const view = withSource(
        this.toView(enrollment.studentMssv, enrollment.studentName, seen, confirmedAt),
      );
      (view.connected ? present : absent).push(view);
    }

    // Sinh viên lớp khác cùng môn: giữ trong nhóm makeup cả khi chưa vào
    // hoặc đã mất kết nối, để bảng vận hành vẫn đọc được trạng thái kết nối.
    for (const enrollment of effectiveEntries) {
      if (!session.classId || enrollment.homeClassId === session.classId) {
        continue;
      }
      makeup.push(
        withSource({
          ...this.toView(enrollment.studentMssv, enrollment.studentName, seen, confirmedAt),
          homeClassName: classNames.get(enrollment.homeClassId),
        }),
      );
    }

    const byName = (a: AttendanceStudentView, b: AttendanceStudentView) =>
      a.mssv.localeCompare(b.mssv);

    return {
      classId: session.classId,
      className: session.classId ? (classNames.get(session.classId) ?? null) : null,
      rosterSize: roster.length,
      rosterFrozen: frozenRows > 0,
      confirmedAt: confirmedAt ? confirmedAt.toISOString() : null,
      confirmedCount: session.attendanceConfirmedCount,
      present: present.sort(byName),
      absent: absent.sort(byName),
      makeup: makeup.sort(byName),
      sessionRosterSources,
      outsideRoomApprovals,
      rosterApprovals,
      sharedMachineGroups: await this.buildSharedMachineView(session.id, events, seen, byMssv),
      discrepancy: await this.buildDiscrepancy(session, seen, byMssv, classNames),
    };
  }

  /** Nhóm MSSV từng vào cùng một máy. Chỉ để giảng viên kiểm tra lại. */
  private async buildSharedMachineView(
    examSessionId: string,
    events: AgentConnectionEventEntity[],
    seen: Map<string, StudentState>,
    byMssv: Map<string, { studentMssv: string; studentName: string; homeClassId: string }>,
  ) {
    const seats = await this.submissions.find({
      where: { examSessionId },
      select: { studentMssv: true, studentNameInput: true, seatLabel: true },
    });
    const names = new Map<string, string>();
    for (const row of byMssv.values()) {
      names.set(row.studentMssv.toLowerCase(), row.studentName);
    }
    for (const row of seats) {
      const key = row.studentMssv.toLowerCase();
      if (!names.has(key) && row.studentNameInput) names.set(key, row.studentNameInput);
    }
    const connected = new Map(
      [...seen.entries()].map(([mssv, state]) => [mssv, state.connected]),
    );
    return buildSharedMachineGroups({
      events,
      names,
      connected,
      seats,
    });
  }

  /**
   * "45 present, 46 submissions" - named, not just counted.
   *
   * Only after finalize: while the exam is running, a student who submits
   * before the invigilator gets round to counting is not an anomaly, and
   * flagging them would train everyone to ignore the flag.
   */
  private async buildDiscrepancy(
    session: ExamSessionEntity,
    seen: Map<string, StudentState>,
    byMssv: Map<string, { studentMssv: string; studentName: string; homeClassId: string }>,
    classNames: Map<string, string>,
  ): Promise<AttendanceDiscrepancy | null> {
    const confirmedAt = session.attendanceConfirmedAt;
    // `isExamOver`, không phải `=== 'completed'`: báo cáo lệch là thứ
    // giảng viên đọc để chọn thu lại ai, nên nó phải có mặt TRONG lúc
    // thu bài, không phải chỉ sau khi đã chốt.
    if (!isExamOver(session.status) || !confirmedAt || session.attendanceConfirmedCount === null) {
      return null;
    }

    // CHỈ những dòng là bài nộp THẬT.
    //
    // Từ 2026-09-11, mở phiên gieo sẵn một dòng `not_submitted` cho mỗi
    // (sinh viên × file bắt buộc) — §7.1.2, để "vắng" có chỗ ngồi trong
    // bảng điểm. Nghĩa là bất biến cũ "có dòng = đã nộp" KHÔNG còn đúng,
    // và một `COUNT(*)` ở đây sẽ báo cả lớp đã nộp bài ngay khi phiên vừa
    // mở. Con số này là thứ giảng viên đối chiếu với sĩ số đã chốt, nên
    // thổi phồng nó là biến báo cáo lệch thành báo động giả toàn phần.
    //
    // `absent` cũng bị loại, và vì cùng một lý do: nó là dòng `not_submitted`
    // đã được kết luận, không phải một bài nộp.
    const rows = await this.submissions
      .createQueryBuilder('s')
      .select('DISTINCT s.student_mssv', 'mssv')
      .where('s.exam_session_id = :id', { id: session.id })
      .andWhere('s.status NOT IN (:...notSubmitted)', {
        notSubmitted: ['not_submitted', 'absent'],
      })
      .getRawMany<{ mssv: string }>();

    const unaccounted = rows
      .filter(({ mssv }) => !this.wasPresentAt(seen.get(mssv.toLowerCase()), confirmedAt))
      .map(({ mssv }) => {
        const enrollment = byMssv.get(mssv.toLowerCase());
        const view = this.toView(mssv, enrollment?.studentName ?? mssv, seen, confirmedAt);
        return enrollment && enrollment.homeClassId !== session.classId
          ? { ...view, homeClassName: classNames.get(enrollment.homeClassId) }
          : view;
      });

    return {
      confirmedCount: session.attendanceConfirmedCount,
      submittedCount: rows.length,
      unaccounted: unaccounted.sort((a, b) => a.mssv.localeCompare(b.mssv)),
    };
  }

  private wasPresentAt(state: StudentState | undefined, at: Date): boolean {
    if (!state) {
      return false;
    }
    const before = state.events.filter((e) => e.occurredAt.getTime() <= at.getTime());
    const latest = before[before.length - 1];
    return latest !== undefined && PRESENT_EVENTS.has(latest.eventType);
  }

  private toView(
    mssv: string,
    name: string,
    seen: Map<string, StudentState>,
    confirmedAt: Date | null,
  ): AttendanceStudentView {
    const state = seen.get(mssv.toLowerCase());
    if (!state) {
      return {
        mssv,
        name,
        connected: false,
        joinedLate: false,
        firstSeenAt: null,
        lastEventAt: null,
        afterHeadcount: null,
      };
    }

    return {
      mssv,
      name,
      connected: state.connected,
      joinedLate: state.joinedLate,
      firstSeenAt: state.events[0].occurredAt.toISOString(),
      lastEventAt: state.latest.occurredAt.toISOString(),
      afterHeadcount: this.classifyArrival(state, confirmedAt),
    };
  }

  /**
   * Null unless they are here *because of* a join that happened after the
   * count. `returned` vs `new` is decided by whether the log knew them
   * before the count at all.
   */
  private classifyArrival(
    state: StudentState,
    confirmedAt: Date | null,
  ): 'returned' | 'new' | null {
    if (!confirmedAt || !state.connected) {
      return null;
    }
    const arrival = state.latest;
    if (arrival.occurredAt.getTime() <= confirmedAt.getTime()) {
      return null;
    }
    const knownBefore = state.events.some(
      (e) => e.occurredAt.getTime() <= confirmedAt.getTime(),
    );
    return knownBefore ? 'returned' : 'new';
  }

  private async loadEvents(
    examSessionId: string,
  ): Promise<AgentConnectionEventEntity[]> {
    return this.events.find({
      where: { examSessionId },
      // Ties are possible: a fast reconnect can land in the same
      // millisecond as the disconnect it follows. `id` is not ordered, so
      // this is best-effort — the classification only ever compares against
      // a headcount timestamp seconds away from any such pair.
      order: { occurredAt: 'ASC' },
    });
  }

  /** One entry per MSSV, holding its whole event stream in order. */
  private fold(events: AgentConnectionEventEntity[]): Map<string, StudentState> {
    const byMssv = new Map<string, StudentState>();
    for (const event of events) {
      const key = event.studentMssv.toLowerCase();
      const existing = byMssv.get(key);
      if (existing) {
        existing.events.push(event);
        existing.latest = event;
        existing.connected = PRESENT_EVENTS.has(event.eventType);
        // Late-ness belongs to the student, not to one connection: a
        // student who arrived late and reconnected twice is still late.
        existing.joinedLate = existing.joinedLate || event.joinedLate;
      } else {
        byMssv.set(key, {
          events: [event],
          latest: event,
          connected: PRESENT_EVENTS.has(event.eventType),
          joinedLate: event.joinedLate,
        });
      }
    }
    return byMssv;
  }
}

interface StudentState {
  events: AgentConnectionEventEntity[];
  latest: AgentConnectionEventEntity;
  connected: boolean;
  joinedLate: boolean;
}
