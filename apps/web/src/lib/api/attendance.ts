import { apiClient } from '@/lib/api-client';

/**
 * Mirrors AttendanceView (apps/api/src/agent-connection/attendance.types.ts).
 *
 * Everything here is derived server-side from `agent_connection_event`, which
 * is why this page can be refreshed mid-exam without losing the room.
 */
export type SessionRosterSource = 'frozen' | 'manual' | 'attached';

export interface AttendanceStudent {
  mssv: string;
  name: string;
  connected: boolean;
  joinedLate: boolean;
  firstSeenAt: string | null;
  lastEventAt: string | null;
  /** Only on make-up students - the class they actually belong to. */
  homeClassName?: string;
  /**
   * `returned` - a machine that crashed and came back, routine.
   * `new` - someone who appeared after the count, which is the case the
   * count exists to catch. Two labels on purpose.
   */
  afterHeadcount: 'returned' | 'new' | null;
  /** Nguồn trên session_roster - `manual` mới cho gỡ trên UI. */
  rosterSource?: SessionRosterSource;
}

export interface AttendanceDiscrepancy {
  confirmedCount: number;
  submittedCount: number;
  unaccounted: AttendanceStudent[];
}

export interface Attendance {
  classId: string | null;
  className: string | null;
  rosterSize: number;
  /**
   * Đã đóng băng danh sách dự thi chưa - tức phiên đã được "mở" hay
   * chưa (§7.1.1).
   *
   * Không suy ra được từ `rosterSize`: mọi nhóm ở dưới dựng từ
   * `enrollment`, nên chúng đầy đủ tên và đúng sĩ số kể cả khi
   * `agent:join` đang từ chối cả phòng vì `session_roster` còn rỗng.
   */
  rosterFrozen: boolean;
  confirmedAt: string | null;
  confirmedCount: number | null;
  present: AttendanceStudent[];
  absent: AttendanceStudent[];
  /** Lớp khác cùng môn - có mặt hay không vẫn nằm trong nhóm này. */
  makeup: AttendanceStudent[];
  /** MSSV lowercase → frozen | manual */
  sessionRosterSources: Record<string, SessionRosterSource>;
  outsideRoomApprovals?: Record<string, { hostname: string; roomName: string }>;
  rosterApprovals?: Record<string, { hostname: string; roomName: string }>;
  sharedMachineGroups?: SharedMachineGroup[];
  discrepancy: AttendanceDiscrepancy | null;
}

export interface SharedMachineStudent {
  mssv: string;
  name: string;
  firstJoinedAt: string | null;
  connected: boolean;
  seatLabel: string | null;
  filenames: string[];
}

export interface SharedMachineGroup {
  machineKey: string;
  hostname: string | null;
  seatLabel: string | null;
  roomName: string | null;
  students: SharedMachineStudent[];
}

function fail(error: unknown, response: Response): Error {
  const body = error as { message?: string | string[] } | undefined;
  const message = Array.isArray(body?.message) ? body!.message.join('; ') : body?.message;
  return new Error(message ?? `Yêu cầu thất bại (HTTP ${response.status})`);
}

export async function getAttendance(examSessionId: string): Promise<Attendance> {
  const { data, error, response } = await apiClient.GET('/exam-sessions/{id}/attendance', {
    params: { path: { id: examSessionId } },
  });
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as Attendance;
}

export async function confirmAttendance(
  examSessionId: string,
): Promise<{ confirmedAt: string; confirmedCount: number }> {
  const { data, error, response } = await apiClient.POST(
    '/exam-sessions/{id}/attendance/confirm',
    { params: { path: { id: examSessionId } } },
  );
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as { confirmedAt: string; confirmedCount: number };
}
