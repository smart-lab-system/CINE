import { describe, expect, it } from 'vitest';
import type { Attendance } from './api/attendance';
import {
  buildLobbyRosterRows,
  countInvalidStudents,
  filterLobbyRows,
  isNotFullySubmitted,
  matchesLobbySearch,
  resolveRoomStatus,
  type LobbyRosterRow,
  type RoomStatusOpts,
} from './lobby-roster';
import type { SubmissionRowStudent } from './submission-rows';

const BEFORE_END: RoomStatusOpts = {
  endTime: '2026-10-08T12:00:00.000Z',
  status: 'active',
  now: Date.parse('2026-10-08T10:00:00.000Z'),
};

const AFTER_END: RoomStatusOpts = {
  endTime: '2026-10-08T12:00:00.000Z',
  status: 'active',
  now: Date.parse('2026-10-08T13:00:00.000Z'),
};

function attendance(overrides: Partial<Attendance> = {}): Attendance {
  return {
    classId: 'class-1',
    className: 'CNM01',
    rosterSize: 0,
    rosterFrozen: true,
    confirmedAt: null,
    confirmedCount: null,
    present: [],
    absent: [],
    makeup: [],
    sessionRosterSources: {},
    discrepancy: null,
    ...overrides,
  };
}

function student(
  mssv: string,
  name: string,
  overrides: Partial<Attendance['present'][number]> = {},
) {
  return {
    mssv,
    name,
    connected: true,
    joinedLate: false,
    firstSeenAt: null,
    lastEventAt: null,
    afterHeadcount: null,
    ...overrides,
  };
}

function submissionRow(
  mssv: string,
  byDeliverable: SubmissionRowStudent['byDeliverable'] = {},
): SubmissionRowStudent {
  return { studentMssv: mssv, fullName: mssv, byDeliverable };
}

describe('resolveRoomStatus', () => {
  it('present + connected → present', () => {
    const data = attendance({
      present: [student('SV01', 'A', { connected: true, firstSeenAt: '2026-10-08T08:00:00Z' })],
    });
    expect(resolveRoomStatus('SV01', data, BEFORE_END)).toBe('present');
  });

  it('absent mảng nhưng đã từng vào (!connected + firstSeenAt) → disconnected', () => {
    const data = attendance({
      absent: [
        student('SV01', 'A', {
          connected: false,
          firstSeenAt: '2026-10-08T08:05:00Z',
        }),
      ],
    });
    expect(resolveRoomStatus('SV01', data, BEFORE_END)).toBe('disconnected');
  });

  it('chưa từng vào trước hết giờ → not_joined', () => {
    const data = attendance({
      absent: [student('SV02', 'B', { connected: false, firstSeenAt: null })],
    });
    expect(resolveRoomStatus('SV02', data, BEFORE_END)).toBe('not_joined');
  });

  it('chưa từng vào sau hết giờ → absent', () => {
    const data = attendance({
      absent: [student('SV02', 'B', { connected: false, firstSeenAt: null })],
    });
    expect(resolveRoomStatus('SV02', data, AFTER_END)).toBe('absent');
  });

  it('chưa từng vào + status collecting → absent dù chưa tới endTime tường', () => {
    const data = attendance({
      absent: [student('SV02', 'B', { connected: false, firstSeenAt: null })],
    });
    expect(
      resolveRoomStatus('SV02', data, {
        endTime: '2026-10-08T18:00:00.000Z',
        status: 'collecting',
        now: Date.parse('2026-10-08T10:00:00.000Z'),
      }),
    ).toBe('absent');
  });

  it('thi bổ sung vẫn đọc trạng thái kết nối, không ghi đè thành makeup', () => {
    const connected = attendance({
      makeup: [student('SV03', 'C', { connected: true, firstSeenAt: '2026-10-08T08:00:00Z', homeClassName: 'CNM02' })],
    });
    expect(resolveRoomStatus('SV03', connected, BEFORE_END)).toBe('present');

    const dropped = attendance({
      makeup: [student('SV03', 'C', {
        connected: false,
        firstSeenAt: '2026-10-08T08:00:00Z',
        homeClassName: 'CNM02',
      })],
    });
    expect(resolveRoomStatus('SV03', dropped, BEFORE_END)).toBe('disconnected');
  });

  it('không có trong attendance → unknown', () => {
    expect(resolveRoomStatus('SV99', attendance(), BEFORE_END)).toBe('unknown');
    expect(resolveRoomStatus('SV99', undefined, BEFORE_END)).toBe('unknown');
  });
});

describe('isNotFullySubmitted / Chưa nộp trên cả roster', () => {
  const deliverables = [{ id: 'd1' }, { id: 'd2' }];

  it('SV vắng mặt chưa có file vẫn là chưa nộp', () => {
    const row = submissionRow('SV02');
    expect(isNotFullySubmitted(row, deliverables)).toBe(true);
  });

  it('đủ mọi deliverable collected → đã nộp', () => {
    const row = submissionRow('SV01', {
      d1: { state: 'collected' },
      d2: { state: 'collected' },
    });
    expect(isNotFullySubmitted(row, deliverables)).toBe(false);
  });

  it('nộp thiếu → chưa nộp', () => {
    const row = submissionRow('SV01', { d1: { state: 'collected' } });
    expect(isNotFullySubmitted(row, deliverables)).toBe(true);
  });

  it('không có deliverable → mọi dòng chưa nộp (khớp countFullySubmitted === 0)', () => {
    expect(isNotFullySubmitted(submissionRow('SV01'), [])).toBe(true);
  });
});

describe('countInvalidStudents', () => {
  const deliverables = [{ id: 'd1' }, { id: 'd2' }];

  it('đếm SV có ≥1 invalid, không đếm theo số file', () => {
    const rows = [
      submissionRow('SV01', { d1: { state: 'invalid' }, d2: { state: 'invalid' } }),
      submissionRow('SV02', { d1: { state: 'collected' } }),
      submissionRow('SV03', { d2: { state: 'invalid' } }),
    ];
    expect(countInvalidStudents(rows, deliverables)).toBe(2);
  });
});

describe('filterLobbyRows', () => {
  const deliverables = [{ id: 'd1' }];

  function lobbyRow(
    mssv: string,
    roomStatus: LobbyRosterRow['roomStatus'],
    byDeliverable: LobbyRosterRow['byDeliverable'] = {},
    makeupFromClass?: string,
    outsideRoomApproval?: LobbyRosterRow['outsideRoomApproval'],
  ): LobbyRosterRow {
    return {
      studentMssv: mssv,
      fullName: mssv,
      roomStatus,
      attendanceStudent: null,
      rosterSource: null,
      makeupFromClass,
      outsideRoomApproval,
      byDeliverable,
    };
  }

  const rows: LobbyRosterRow[] = [
    lobbyRow('SV01', 'present', { d1: { state: 'collected' } }),
    lobbyRow('SV02', 'absent'),
    lobbyRow('SV03', 'present', {}, 'CNM02'),
    lobbyRow('SV04', 'disconnected'),
    lobbyRow('SV05', 'not_joined'),
    lobbyRow('SV06', 'present', {}, undefined, {
      hostname: 'Student02',
      roomName: 'A1.1 · Phòng máy A1.1',
    }),
    {
      ...lobbyRow('SV07', 'present'),
      sharedMachine: {
        machineKey: 'computer:pc-1',
        hostname: 'Student02',
        seatLabel: 'P01',
        roomName: null,
        students: [],
      },
    },
  ];

  it("filter 'not_submitted' gồm cả dòng absent / not_joined", () => {
    const filtered = filterLobbyRows(rows, 'not_submitted', deliverables);
    expect(filtered.map((r) => r.studentMssv)).toEqual([
      'SV02',
      'SV03',
      'SV04',
      'SV05',
      'SV06',
      'SV07',
    ]);
  });

  it("filter 'makeup' chỉ sinh viên có lớp gốc khác", () => {
    const filtered = filterLobbyRows(rows, 'makeup', deliverables);
    expect(filtered.map((r) => r.studentMssv)).toEqual(['SV03']);
  });

  it("filter 'absent' chỉ vắng mặt (không gồm not_joined)", () => {
    expect(filterLobbyRows(rows, 'absent', deliverables).map((r) => r.studentMssv)).toEqual([
      'SV02',
    ]);
  });

  it("filter 'not_joined' chỉ chưa vào", () => {
    expect(
      filterLobbyRows(rows, 'not_joined', deliverables).map((r) => r.studentMssv),
    ).toEqual(['SV05']);
  });

  it("filter 'present' gồm present và disconnected (nhóm có mặt cũ)", () => {
    expect(filterLobbyRows(rows, 'present', deliverables).map((r) => r.studentMssv)).toEqual([
      'SV01',
      'SV03',
      'SV04',
      'SV06',
      'SV07',
    ]);
  });

  it("filter 'outside_room' chỉ sinh viên đã duyệt thi ngoài phòng", () => {
    expect(filterLobbyRows(rows, 'outside_room', deliverables).map((r) => r.studentMssv)).toEqual([
      'SV06',
    ]);
  });

  it("filter 'shared_machine' chỉ sinh viên nghi ngờ cùng máy", () => {
    expect(filterLobbyRows(rows, 'shared_machine', deliverables).map((r) => r.studentMssv)).toEqual([
      'SV07',
    ]);
  });
});

describe('matchesLobbySearch', () => {
  const row = {
    studentMssv: 'SV20120001',
    fullName: 'Nguyễn Văn An',
  };

  it('rỗng → khớp mọi dòng', () => {
    expect(matchesLobbySearch(row, '')).toBe(true);
    expect(matchesLobbySearch(row, '   ')).toBe(true);
  });

  it('khớp MSSV không phân biệt hoa thường', () => {
    expect(matchesLobbySearch(row, 'sv2012')).toBe(true);
  });

  it('khớp họ tên substring', () => {
    expect(matchesLobbySearch(row, 'văn an')).toBe(true);
  });

  it('không khớp → false', () => {
    expect(matchesLobbySearch(row, 'Trần')).toBe(false);
  });
});

describe('buildLobbyRosterRows', () => {
  it('ghép roomStatus và attendanceStudent từ attendance + deadline', () => {
    const data = attendance({
      present: [
        student('SV01', 'An', {
          joinedLate: true,
          firstSeenAt: '2026-10-08T08:00:00Z',
        }),
      ],
      absent: [student('SV02', 'Bình', { connected: false, firstSeenAt: null })],
    });
    const submissionRows = [
      submissionRow('SV01'),
      submissionRow('SV02'),
      submissionRow('SV99'),
    ];
    const lobby = buildLobbyRosterRows(data, submissionRows, BEFORE_END);
    expect(lobby).toHaveLength(3);
    expect(lobby[0].roomStatus).toBe('present');
    expect(lobby[0].attendanceStudent?.joinedLate).toBe(true);
    expect(lobby[1].roomStatus).toBe('not_joined');
    expect(lobby[2].roomStatus).toBe('unknown');
    expect(lobby[2].attendanceStudent).toBeNull();
  });

  it('gắn ghi chú duyệt thi bổ sung theo MSSV', () => {
    const data = attendance({
      present: [student('SV01', 'An')],
      rosterApprovals: {
        sv01: { hostname: 'Student02', roomName: 'A1.1 · Phòng máy A1.1 - Lab thuật toán - Khoa học máy tính' },
      },
    });
    const lobby = buildLobbyRosterRows(data, [submissionRow('SV01')], BEFORE_END);
    expect(lobby[0].rosterApproval).toEqual({
      hostname: 'Student02',
      roomName: 'A1.1 · Phòng máy A1.1 - Lab thuật toán - Khoa học máy tính',
    });
  });

  it('gắn nhóm nghi ngờ cùng máy theo MSSV', () => {
    const data = attendance({
      present: [student('SV01', 'An'), student('SV02', 'Bình')],
      sharedMachineGroups: [
        {
          machineKey: 'computer:pc-1',
          hostname: 'Student02',
          seatLabel: 'P01',
          roomName: 'A1.1 · Phòng máy A1.1',
          students: [
            {
              mssv: 'SV01',
              name: 'An',
              firstJoinedAt: '2026-10-08T08:00:00.000Z',
              connected: true,
              seatLabel: 'P01',
              filenames: [],
            },
            {
              mssv: 'SV02',
              name: 'Bình',
              firstJoinedAt: '2026-10-08T08:01:00.000Z',
              connected: true,
              seatLabel: 'P01',
              filenames: [],
            },
          ],
        },
      ],
    });
    const lobby = buildLobbyRosterRows(
      data,
      [submissionRow('SV01'), submissionRow('SV02')],
      BEFORE_END,
    );
    expect(lobby[0].sharedMachine?.machineKey).toBe('computer:pc-1');
    expect(lobby[1].sharedMachine?.students).toHaveLength(2);
  });
});
