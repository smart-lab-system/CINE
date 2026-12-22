export interface JoinMachineSnapshot {
  machineId?: string | null;
  hostname?: string | null;
  macAddress?: string | null;
  computerId?: string | null;
  seatLabel?: string | null;
  roomName?: string | null;
}

export interface SharedMachineJoinEvent extends JoinMachineSnapshot {
  studentMssv: string;
  eventType: string;
  occurredAt: Date | string;
}

export interface SharedMachineSeatRow {
  studentMssv: string;
  studentName?: string | null;
  seatLabel?: string | null;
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

const JOIN_EVENTS = new Set(['connected', 'reconnected']);

function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** Khóa máy ổn định nhất có được từ một lượt vào phòng. */
export function machineKeyOf(snapshot: JoinMachineSnapshot): string | null {
  const computerId = clean(snapshot.computerId);
  if (computerId) return `computer:${computerId.toLowerCase()}`;
  const machineId = clean(snapshot.machineId);
  if (machineId) return `id:${machineId.toLowerCase()}`;
  const hostname = clean(snapshot.hostname)?.toLowerCase();
  const mac = clean(snapshot.macAddress)?.toLowerCase();
  if (hostname && mac) return `host:${hostname}|${mac}`;
  const seat = clean(snapshot.seatLabel)?.toLowerCase();
  if (seat) return `seat:${seat}`;
  return null;
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/**
 * Nhóm máy đã có từ 2 MSSV trở lên trong cùng phiên.
 * Sự kiện cũ không có định danh máy vẫn đối chiếu được bằng ghế `{SOMAY}` trên bài nộp.
 */
export function buildSharedMachineGroups(input: {
  events: SharedMachineJoinEvent[];
  names: Map<string, string>;
  connected: Map<string, boolean>;
  seats?: SharedMachineSeatRow[];
  filenames?: Map<string, string[]>;
}): SharedMachineGroup[] {
  const groups = new Map<string, {
    hostname: string | null;
    seatLabel: string | null;
    roomName: string | null;
    students: Map<string, { mssv: string; firstJoinedAt: string; seatLabel: string | null }>;
  }>();

  const touch = (
    key: string,
    mssv: string,
    occurredAt: string,
    snapshot: JoinMachineSnapshot,
  ) => {
    const group = groups.get(key) ?? {
      hostname: clean(snapshot.hostname),
      seatLabel: clean(snapshot.seatLabel),
      roomName: clean(snapshot.roomName),
      students: new Map(),
    };
    if (!group.hostname) group.hostname = clean(snapshot.hostname);
    if (!group.seatLabel) group.seatLabel = clean(snapshot.seatLabel);
    if (!group.roomName) group.roomName = clean(snapshot.roomName);
    const keyMssv = mssv.toLowerCase();
    const existing = group.students.get(keyMssv);
    if (!existing || occurredAt < existing.firstJoinedAt) {
      group.students.set(keyMssv, {
        mssv: existing?.mssv ?? mssv,
        firstJoinedAt: occurredAt,
        seatLabel: clean(snapshot.seatLabel) ?? existing?.seatLabel ?? null,
      });
    }
    groups.set(key, group);
  };

  for (const event of input.events) {
    if (!JOIN_EVENTS.has(event.eventType)) continue;
    const key = machineKeyOf(event);
    if (!key) continue;
    touch(key, event.studentMssv, iso(event.occurredAt), event);
  }

  // Ghế `{SOMAY}` chỉ dùng khi lượt vào phòng chưa có định danh máy.
  // P01 có thể trùng giữa hai máy khác nhau, nên không được ghi đè khóa catalog.
  const identified = new Set<string>();
  for (const event of input.events) {
    if (!JOIN_EVENTS.has(event.eventType)) continue;
    if (!machineKeyOf(event)) continue;
    identified.add(event.studentMssv.toLowerCase());
  }

  const seatBuckets = new Map<string, SharedMachineSeatRow[]>();
  for (const row of input.seats ?? []) {
    if (identified.has(row.studentMssv.toLowerCase())) continue;
    const seat = clean(row.seatLabel);
    if (!seat) continue;
    const key = seat.toLowerCase();
    const list = seatBuckets.get(key) ?? [];
    list.push(row);
    seatBuckets.set(key, list);
  }
  for (const [seat, rows] of seatBuckets) {
    const mssvs = [...new Set(rows.map((row) => row.studentMssv.toLowerCase()))];
    if (mssvs.length < 2) continue;
    const key = `seat:${seat}`;
    if (groups.has(key) && (groups.get(key)?.students.size ?? 0) >= 2) continue;
    for (const row of rows) {
      touch(key, row.studentMssv, new Date(0).toISOString(), {
        seatLabel: row.seatLabel,
        hostname: null,
      });
    }
  }

  return [...groups.entries()]
    .filter(([, group]) => group.students.size >= 2)
    .map(([machineKey, group]) => ({
      machineKey,
      hostname: group.hostname,
      seatLabel: group.seatLabel,
      roomName: group.roomName,
      students: [...group.students.entries()]
        .map(([keyMssv, info]) => ({
          mssv: info.mssv,
          name: input.names.get(keyMssv) ?? info.mssv,
          firstJoinedAt: info.firstJoinedAt.startsWith('1970-') ? null : info.firstJoinedAt,
          connected: input.connected.get(keyMssv) ?? false,
          seatLabel: info.seatLabel ?? group.seatLabel,
          filenames: input.filenames?.get(keyMssv) ?? [],
        }))
        .sort((a, b) => a.mssv.localeCompare(b.mssv)),
    }))
    .sort((a, b) => (a.seatLabel ?? a.hostname ?? a.machineKey).localeCompare(b.seatLabel ?? b.hostname ?? b.machineKey));
}
