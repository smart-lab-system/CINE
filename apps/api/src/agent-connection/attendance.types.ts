/**
 * One student as the lobby needs to read them.
 *
 * Every field here is derived from `agent_connection_event` plus the roster
 * — nothing about presence is stored twice, so the answer can never
 * disagree with the log it came from.
 */
export type SessionRosterSource = 'frozen' | 'manual' | 'attached';

export interface AttendanceStudentView {
  mssv: string;
  name: string;
  /** From the latest event: connect-ish means here, `disconnected` means not. */
  connected: boolean;
  /** Set on the join itself, from `now > start_time`. Automatic, never approved. */
  joinedLate: boolean;
  /** Null for a roster student who has never connected at all. */
  firstSeenAt: string | null;
  lastEventAt: string | null;
  /** Only on make-up students — the class they actually belong to. */
  homeClassName?: string;
  /**
   * How they arrived relative to the headcount, or null if there is no
   * headcount yet / they were already here for it.
   *
   * `returned` — has an earlier connect event: a machine that crashed and
   * came back, expected, no action. `new` — no earlier event at all:
   * someone who appeared AFTER the count, which is the case the count
   * exists to catch. Collapsing these into one label would bury the second
   * underneath the first.
   */
  afterHeadcount: 'returned' | 'new' | null;
  /**
   * Nguồn trên `session_roster` (nếu đã freeze). `manual` = thêm tay /
   * duyệt vào thi — UI cho gỡ; `frozen` = chốt từ lớp — không gỡ.
   */
  rosterSource?: SessionRosterSource;
}

/** Submissions from students who were not in the room when it was counted. */
export interface AttendanceDiscrepancy {
  confirmedCount: number;
  submittedCount: number;
  unaccounted: AttendanceStudentView[];
}

export interface AttendanceView {
  classId: string | null;
  className: string | null;
  /** 0 when the session has no class, or its class has no roster yet. */
  rosterSize: number;
  /**
   * Đã đóng băng danh sách dự thi chưa (§7.1.1) — tức phiên đã được
   * "mở" hay chưa.
   *
   * KHÔNG suy ra được từ `rosterSize`, và đó là lý do nó phải nằm ở
   * đây: mọi nhóm trên dựng từ `enrollment`, nên chúng đầy đủ tên và
   * đúng sĩ số kể cả khi `session_roster` còn rỗng — đúng lúc
   * `agent:join` đang từ chối cả phòng. Trước khi có cờ này, màn hình
   * phòng chờ không có cách nào phân biệt hai tình huống đó.
   */
  rosterFrozen: boolean;
  confirmedAt: string | null;
  confirmedCount: number | null;
  /** On the roster and here. */
  present: AttendanceStudentView[];
  /** On the roster and not here — the names to call out. */
  absent: AttendanceStudentView[];
  /** Belonging to another class of the same course, whether or not connected. */
  makeup: AttendanceStudentView[];
  /**
   * Map MSSV (lowercase) → nguồn ảnh chốt. Lobby gắn vào mọi dòng bảng
   * (kể cả em chỉ hiện qua submission), để nút gỡ biết ai là `manual`.
   */
  sessionRosterSources: Record<string, SessionRosterSource>;
  outsideRoomApprovals?: Record<string, { hostname: string; roomName: string }>;
  /** MSSV lowercase → máy/phòng lúc duyệt bổ sung vào danh sách thi. */
  rosterApprovals?: Record<string, { hostname: string; roomName: string }>;
  /** Máy có từ 2 MSSV trở lên - tín hiệu nghi ngờ làm bài hộ, không phải kết luận. */
  sharedMachineGroups?: import('./shared-machine').SharedMachineGroup[];
  /** Only computed once the session is finalized and a headcount exists. */
  discrepancy: AttendanceDiscrepancy | null;
}
