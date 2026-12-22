import type { Attendance, AttendanceStudent, SessionRosterSource, SharedMachineGroup } from './api/attendance';
import type { SubmissionRowStudent } from './submission-rows';

/**
 * Trạng thái trên bảng SV gộp (spec 2026-10-18 exam-ops-lobby-ux).
 * Derive từ AttendanceStudentView + deadline - không suy từ submission.
 */
export type RoomStatus =
  | 'not_joined'
  | 'present'
  | 'disconnected'
  | 'absent'
  | 'unknown';

export type LobbyRosterFilter =
  | 'all'
  | 'not_joined'
  | 'present'
  | 'absent'
  | 'makeup'
  | 'outside_room'
  | 'shared_machine'
  | 'not_submitted';

export type RoomStatusOpts = {
  endTime: string;
  status: string;
  /** Epoch ms - tests inject; production defaults to Date.now(). */
  now?: number;
};

export interface LobbyRosterRow {
  studentMssv: string;
  fullName: string;
  roomStatus: RoomStatus;
  /** AttendanceStudent khi có trong present/absent/makeup - dùng cho StudentMarks */
  attendanceStudent: AttendanceStudent | null;
  makeupFromClass?: string;
  /** Nguồn ảnh chốt - `manual` mới hiện nút gỡ. */
  rosterSource: SessionRosterSource | null;
  outsideRoomApproval?: { hostname: string; roomName: string };
  rosterApproval?: { hostname: string; roomName: string };
  sharedMachine?: SharedMachineGroup;
  byDeliverable: SubmissionRowStudent['byDeliverable'];
}

type AttendanceGroup = 'present' | 'absent' | 'makeup';

function indexAttendance(
  attendance: Attendance | undefined,
): Map<string, { group: AttendanceGroup; student: AttendanceStudent }> {
  const map = new Map<string, { group: AttendanceGroup; student: AttendanceStudent }>();
  if (!attendance) return map;

  for (const student of attendance.present) {
    map.set(student.mssv, { group: 'present', student });
  }
  for (const student of attendance.absent) {
    map.set(student.mssv, { group: 'absent', student });
  }
  for (const student of attendance.makeup) {
    map.set(student.mssv, { group: 'makeup', student });
  }
  return map;
}

export function isDeadlinePassed(opts: RoomStatusOpts): boolean {
  const now = opts.now ?? Date.now();
  if (opts.status === 'collecting' || opts.status === 'completed') return true;
  const end = Date.parse(opts.endTime);
  return Number.isFinite(end) && now >= end;
}

/**
 * Không tin tên mảng present/absent một mình - backend gộp mọi !connected
 * vào absent. Đọc connected + firstSeenAt + deadline.
 */
export function resolveRoomStatus(
  mssv: string,
  attendance: Attendance | undefined,
  opts: RoomStatusOpts,
): RoomStatus {
  const entry = indexAttendance(attendance).get(mssv);
  if (!entry) return 'unknown';

  const { connected, firstSeenAt } = entry.student;
  if (connected) return 'present';
  if (firstSeenAt != null) return 'disconnected';

  // Chưa từng vào
  return isDeadlinePassed(opts) ? 'absent' : 'not_joined';
}

/**
 * Ghép submission rows (đã sort MSSV) với trạng thái từ attendance + deadline.
 * Không mutate input.
 */
export function buildLobbyRosterRows(
  attendance: Attendance | undefined,
  submissionRows: SubmissionRowStudent[],
  opts: RoomStatusOpts,
): LobbyRosterRow[] {
  const byMssv = indexAttendance(attendance);
  const sources = attendance?.sessionRosterSources ?? {};
  const sharedByMssv = new Map<string, SharedMachineGroup>();
  for (const group of attendance?.sharedMachineGroups ?? []) {
    for (const student of group.students) {
      sharedByMssv.set(student.mssv.toLowerCase(), group);
    }
  }

  return submissionRows.map((row) => {
    const entry = byMssv.get(row.studentMssv);
    const key = row.studentMssv.toLowerCase();
    return {
      studentMssv: row.studentMssv,
      fullName: row.fullName,
      roomStatus: resolveRoomStatus(row.studentMssv, attendance, opts),
      attendanceStudent: entry?.student ?? null,
      makeupFromClass:
        row.makeupFromClass ??
        entry?.student.homeClassName ??
        undefined,
      rosterSource:
        entry?.student.rosterSource ?? sources[key] ?? null,
      outsideRoomApproval: attendance?.outsideRoomApprovals?.[key],
      rosterApproval: attendance?.rosterApprovals?.[key],
      sharedMachine: sharedByMssv.get(key),
      byDeliverable: row.byDeliverable,
    };
  });
}

/** Đảo của đủ mọi deliverable `collected` - spec §5.1 «Chưa nộp». */
export function isNotFullySubmitted(
  row: SubmissionRowStudent | LobbyRosterRow,
  deliverables: { id: string }[],
): boolean {
  if (deliverables.length === 0) {
    // Khớp countFullySubmitted === 0 → mọi dòng đều "chưa nộp".
    return true;
  }
  return !deliverables.every((d) => row.byDeliverable[d.id]?.state === 'collected');
}

/** Số SV có ≥ 1 deliverable `invalid` (đếm người, không đếm file). */
export function countInvalidStudents(
  rows: Array<SubmissionRowStudent | LobbyRosterRow>,
  deliverables: { id: string }[],
): number {
  if (deliverables.length === 0) return 0;
  return rows.filter((row) =>
    deliverables.some((d) => row.byDeliverable[d.id]?.state === 'invalid'),
  ).length;
}

export function filterLobbyRows(
  rows: LobbyRosterRow[],
  filter: LobbyRosterFilter,
  deliverables: { id: string }[],
): LobbyRosterRow[] {
  switch (filter) {
    case 'all':
      return rows;
    case 'not_joined':
      return rows.filter((row) => row.roomStatus === 'not_joined');
    case 'present':
      return rows.filter(
        (row) => row.roomStatus === 'present' || row.roomStatus === 'disconnected',
      );
    case 'absent':
      return rows.filter((row) => row.roomStatus === 'absent');
    case 'makeup':
      return rows.filter((row) => Boolean(row.makeupFromClass));
    case 'outside_room':
      return rows.filter((row) => Boolean(row.outsideRoomApproval));
    case 'shared_machine':
      return rows.filter((row) => Boolean(row.sharedMachine));
    case 'not_submitted':
      return rows.filter((row) => isNotFullySubmitted(row, deliverables));
  }
}

/** Substring match họ tên / MSSV - không phân biệt hoa thường. */
export function matchesLobbySearch(
  row: Pick<LobbyRosterRow, 'fullName' | 'studentMssv'>,
  query: string,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    row.fullName.toLowerCase().includes(q) ||
    row.studentMssv.toLowerCase().includes(q)
  );
}

/** Ghi chú cột vận hành khi sinh viên được duyệt bổ sung vào danh sách thi. */
/** Ghi chú khi từ 2 MSSV trở lên từng vào cùng một máy. */
export function sharedMachineNote(
  row: Pick<LobbyRosterRow, 'studentMssv' | 'sharedMachine'>,
): string | null {
  const group = row.sharedMachine;
  if (!group) return null;
  const machine = [group.seatLabel, group.hostname].filter(Boolean).join(' · ');
  const peers = group.students
    .filter((student) => student.mssv.toLowerCase() !== row.studentMssv.toLowerCase())
    .map((student) => `${student.mssv} ${student.name}`)
    .join(', ');
  const prefix = machine ? `Nghi ngờ cùng máy ${machine}` : 'Nghi ngờ cùng máy';
  return peers ? `${prefix} với ${peers}` : prefix;
}

export function rosterApprovalNote(
  row: Pick<LobbyRosterRow, 'rosterApproval' | 'rosterSource'>,
): string | null {
  const approval = row.rosterApproval;
  if (approval?.hostname && approval.roomName) {
    return `Đã duyệt thi bổ sung: ${approval.hostname} · ${approval.roomName}`;
  }
  if (approval || row.rosterSource === 'manual') {
    return 'Đã duyệt thi bổ sung';
  }
  return null;
}

export const ROOM_STATUS_LABEL: Record<RoomStatus, string> = {
  not_joined: 'Chưa kết nối',
  present: 'Có mặt',
  disconnected: 'Mất kết nối',
  absent: 'Vắng mặt',
  unknown: 'Chưa xác định',
};
