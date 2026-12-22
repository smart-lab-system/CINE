import { buildSharedMachineGroups, machineKeyOf } from './shared-machine';

describe('machineKeyOf', () => {
  it('prefers catalog computer id over agent machine id', () => {
    expect(machineKeyOf({
      computerId: 'pc-1',
      machineId: 'agent-1',
      hostname: 'Student02',
      macAddress: 'aa:bb:cc:dd:ee:01',
    })).toBe('computer:pc-1');
  });
});

describe('buildSharedMachineGroups', () => {
  it('flags two MSSVs that joined from the same machine', () => {
    const groups = buildSharedMachineGroups({
      events: [
        {
          studentMssv: 'SV001',
          eventType: 'connected',
          occurredAt: '2026-12-20T08:00:00.000Z',
          computerId: 'pc-1',
          hostname: 'Student02',
          seatLabel: 'P01',
          roomName: 'A1.1 · Phòng máy A1.1',
        },
        {
          studentMssv: 'SV002',
          eventType: 'connected',
          occurredAt: '2026-12-20T08:01:00.000Z',
          computerId: 'pc-1',
          hostname: 'Student02',
          seatLabel: 'P01',
          roomName: 'A1.1 · Phòng máy A1.1',
        },
      ],
      names: new Map([['sv001', 'Nguyễn Văn A'], ['sv002', 'Trần Thị B']]),
      connected: new Map([['sv001', true], ['sv002', false]]),
    });

    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      hostname: 'Student02',
      seatLabel: 'P01',
    });
    expect(groups[0].students.map((student) => student.mssv)).toEqual(['SV001', 'SV002']);
    expect(groups[0].students[1]).toMatchObject({ name: 'Trần Thị B', connected: false });
  });

  it('does not flag one student reconnecting on the same machine', () => {
    const groups = buildSharedMachineGroups({
      events: [
        {
          studentMssv: 'SV001',
          eventType: 'connected',
          occurredAt: '2026-12-20T08:00:00.000Z',
          machineId: 'agent-1',
        },
        {
          studentMssv: 'SV001',
          eventType: 'reconnected',
          occurredAt: '2026-12-20T08:10:00.000Z',
          machineId: 'agent-1',
        },
      ],
      names: new Map([['sv001', 'Nguyễn Văn A']]),
      connected: new Map([['sv001', true]]),
    });
    expect(groups).toEqual([]);
  });

  it('does not treat the same seat label as one machine when joins already identify different computers', () => {
    const groups = buildSharedMachineGroups({
      events: [
        {
          studentMssv: 'SV001',
          eventType: 'connected',
          occurredAt: '2026-12-20T08:00:00.000Z',
          computerId: 'pc-1',
          seatLabel: 'P01',
        },
        {
          studentMssv: 'SV002',
          eventType: 'connected',
          occurredAt: '2026-12-20T08:01:00.000Z',
          computerId: 'pc-2',
          seatLabel: 'P01',
        },
      ],
      names: new Map([['sv001', 'An'], ['sv002', 'Binh']]),
      connected: new Map([['sv001', true], ['sv002', true]]),
      seats: [
        { studentMssv: 'SV001', seatLabel: 'P01' },
        { studentMssv: 'SV002', seatLabel: 'P01' },
      ],
    });
    expect(groups).toEqual([]);
  });

  it('falls back to shared {SOMAY} seat labels when join events have no machine identity', () => {
    const groups = buildSharedMachineGroups({
      events: [],
      names: new Map([['sv001', 'An'], ['sv002', 'Binh']]),
      connected: new Map(),
      seats: [
        { studentMssv: 'SV001', seatLabel: 'P01' },
        { studentMssv: 'SV002', seatLabel: 'P01' },
      ],
    });
    expect(groups).toHaveLength(1);
    expect(groups[0].seatLabel).toBe('P01');
    expect(groups[0].students).toHaveLength(2);
  });
});
