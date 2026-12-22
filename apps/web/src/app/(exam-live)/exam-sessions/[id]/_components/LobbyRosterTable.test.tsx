import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { ComponentProps } from 'react';
import { mockMatchMedia } from '@/test-utils/match-media';
import type { AttendanceStudent } from '@/lib/api/attendance';
import type { LobbyRosterRow } from '@/lib/lobby-roster';
import { LobbyRosterTable } from './LobbyRosterTable';

const START_TIME = '2026-09-01T08:00:00.000Z';
const deliverables = [{ id: 'd1', requiredFilename: 'bai.zip' }];

function attendanceStudent(
  mssv: string,
  name: string,
  overrides: Partial<AttendanceStudent> = {},
): AttendanceStudent {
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

function row(partial: Partial<LobbyRosterRow> & Pick<LobbyRosterRow, 'studentMssv' | 'fullName' | 'roomStatus'>): LobbyRosterRow {
  return {
    attendanceStudent: null,
    rosterSource: null,
    byDeliverable: {},
    ...partial,
  };
}

function renderTable(
  rows: LobbyRosterRow[],
  overrides: Partial<ComponentProps<typeof LobbyRosterTable>> = {},
) {
  const onFilterChange = vi.fn();
  const onConfirm = vi.fn();
  render(
    <LobbyRosterTable
      rows={rows}
      deliverables={deliverables}
      startTime={START_TIME}
      filter="all"
      onFilterChange={onFilterChange}
      canConfirm
      confirming={false}
      confirmError={null}
      onConfirm={onConfirm}
      confirmedAt={null}
      confirmedCount={null}
      noClass={false}
      discrepancy={null}
      {...overrides}
    />,
  );
  return { onFilterChange, onConfirm };
}

describe('LobbyRosterTable - toolbar', () => {
  it('shows Xác nhận sĩ số and calls onConfirm', () => {
    const { onConfirm } = renderTable([]);
    fireEvent.click(screen.getByRole('button', { name: /Xác nhận sĩ số/ }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('shows Xác nhận lại sĩ số when already confirmed', () => {
    renderTable([], {
      confirmedAt: '2026-10-08T08:30:00.000Z',
      confirmedCount: 10,
    });
    expect(screen.getByRole('button', { name: /Xác nhận lại sĩ số/ })).toBeInTheDocument();
  });

  it('disables confirm when noClass', () => {
    renderTable([], { noClass: true });
    expect(screen.getByRole('button', { name: /Xác nhận sĩ số/ })).toBeDisabled();
  });

  it('hides Thi bổ sung filter when no makeup rows', () => {
    renderTable([row({ studentMssv: 'SV01', fullName: 'A', roomStatus: 'present' })]);
    expect(screen.queryByRole('button', { name: 'Thi bổ sung' })).not.toBeInTheDocument();
  });

  it('shows Thi bổ sung filter when makeup exists', () => {
    renderTable([
      row({ studentMssv: 'SV01', fullName: 'A', roomStatus: 'present' }),
      row({ studentMssv: 'SV90', fullName: 'B', roomStatus: 'present', makeupFromClass: 'Nhóm 05' }),
    ]);
    expect(screen.getByRole('button', { name: 'Thi bổ sung' })).toBeInTheDocument();
  });

  it('hides Thi ngoài phòng filter when no outside-room rows', () => {
    renderTable([row({ studentMssv: 'SV01', fullName: 'A', roomStatus: 'present' })]);
    expect(screen.queryByRole('button', { name: 'Thi ngoài phòng' })).not.toBeInTheDocument();
  });

  it('shows Nghi ngờ cùng máy filter and opens the review dialog', () => {
    const group = {
      machineKey: 'computer:pc-1',
      hostname: 'Student02',
      seatLabel: 'P01',
      roomName: 'A1.1 · Phòng máy A1.1',
      students: [
        {
          mssv: 'SV01',
          name: 'Nguyễn Văn A',
          firstJoinedAt: '2026-12-20T08:00:00.000Z',
          connected: true,
          seatLabel: 'P01',
          filenames: [],
        },
        {
          mssv: 'SV02',
          name: 'Trần Thị B',
          firstJoinedAt: '2026-12-20T08:01:00.000Z',
          connected: true,
          seatLabel: 'P01',
          filenames: [],
        },
      ],
    };
    renderTable([
      row({
        studentMssv: 'SV01',
        fullName: 'Nguyễn Văn A',
        roomStatus: 'present',
        sharedMachine: group,
      }),
    ]);

    expect(screen.getByRole('button', { name: /^Nghi ngờ cùng máy$/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Nghi ngờ cùng máy P01 · Student02 với SV02 Trần Thị B/ }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Tín hiệu để kiểm tra lại, không phải kết luận làm bài hộ.')).toBeInTheDocument();
    expect(screen.getAllByText('Ghế {SOMAY}: P01', { exact: false })).toHaveLength(2);
  });

  it('shows Thi ngoài phòng filter when an outside-room approval exists', () => {
    renderTable([
      row({ studentMssv: 'SV01', fullName: 'A', roomStatus: 'present' }),
      row({
        studentMssv: 'SV91',
        fullName: 'C',
        roomStatus: 'present',
        outsideRoomApproval: { hostname: 'Student02', roomName: 'A1.1 · Phòng máy A1.1' },
      }),
    ]);
    expect(screen.getByRole('button', { name: 'Thi ngoài phòng' })).toBeInTheDocument();
  });

  it('filter Chưa nộp keeps absent without files and drops fully submitted', () => {
    const onFilterChange = vi.fn();
    const rows = [
      row({
        studentMssv: 'SV01',
        fullName: 'Đủ bài',
        roomStatus: 'present',
        byDeliverable: { d1: { state: 'collected' } },
      }),
      row({
        studentMssv: 'SV02',
        fullName: 'Vắng',
        roomStatus: 'absent',
      }),
    ];
    render(
      <LobbyRosterTable
        rows={rows}
        deliverables={deliverables}
        startTime={START_TIME}
        filter="not_submitted"
        onFilterChange={onFilterChange}
        canConfirm
        confirming={false}
        confirmError={null}
        onConfirm={() => {}}
        confirmedAt={null}
        confirmedCount={null}
        noClass={false}
        discrepancy={null}
      />,
    );

    expect(screen.getByText('Vắng')).toBeInTheDocument();
    expect(screen.queryByText('Đủ bài')).not.toBeInTheDocument();
  });
});

describe('LobbyRosterTable - merged row', () => {
  it('shows Có mặt, late note, and Chưa nộp on one row', () => {
    renderTable([
      row({
        studentMssv: 'SV001',
        fullName: 'Nguyễn Văn A',
        roomStatus: 'present',
        attendanceStudent: attendanceStudent('SV001', 'Nguyễn Văn A', {
          joinedLate: true,
          firstSeenAt: '2026-09-01T08:15:00.000Z',
        }),
      }),
    ]);

    expect(screen.getByText('Nguyễn Văn A')).toBeInTheDocument();
    const roster = screen.getByRole('region', {
      name: 'Danh sách sinh viên vận hành phiên thi',
    });
    expect(within(roster).getByText('Có mặt')).toBeInTheDocument();
    expect(within(roster).getByText(/Vào muộn lúc .+ \(trễ 15 phút\)/)).toBeInTheDocument();
    expect(within(roster).getByText('Chưa nộp')).toBeInTheDocument();
  });

  it('shows Chưa kết nối badge and Trạng thái column header', () => {
    renderTable([
      row({ studentMssv: 'SV002', fullName: 'Trần B', roomStatus: 'not_joined' }),
    ]);
    expect(screen.getByRole('columnheader', { name: 'Trạng thái' })).toBeInTheDocument();
    const roster = screen.getByRole('region', {
      name: 'Danh sách sinh viên vận hành phiên thi',
    });
    expect(within(roster).getByText('Chưa kết nối')).toBeInTheDocument();
  });
});

describe('LobbyRosterTable - search', () => {
  it('filters by name and combines with present filter', () => {
    render(
      <LobbyRosterTable
        rows={[
          row({ studentMssv: 'SV01', fullName: 'Nguyễn Văn A', roomStatus: 'present' }),
          row({ studentMssv: 'SV02', fullName: 'Trần Thị B', roomStatus: 'present' }),
          row({ studentMssv: 'SV03', fullName: 'Nguyễn C', roomStatus: 'not_joined' }),
        ]}
        deliverables={deliverables}
        startTime={START_TIME}
        filter="present"
        onFilterChange={() => {}}
        canConfirm
        confirming={false}
        confirmError={null}
        onConfirm={() => {}}
        confirmedAt={null}
        confirmedCount={null}
        noClass={false}
        discrepancy={null}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Tìm họ tên hoặc MSSV/i), {
      target: { value: 'Nguyễn' },
    });
    expect(screen.getByText('Nguyễn Văn A')).toBeInTheDocument();
    expect(screen.queryByText('Trần Thị B')).not.toBeInTheDocument();
    expect(screen.queryByText('Nguyễn C')).not.toBeInTheDocument();
  });
});

describe('LobbyRosterTable - thẻ dưới 820px và tiêu đề cột sạch', () => {
  it('hiển thị nhãn sạch thay cho mẫu thô {MSSV}_*.ZIP trên tiêu đề cột desktop', () => {
    renderTable(
      [row({ studentMssv: 'SV01', fullName: 'Nguyễn Văn A', roomStatus: 'present' })],
      {
        deliverables: [
          { id: 'd1', requiredFilename: '{MSSV}_*.ZIP' },
          { id: 'd2', requiredFilename: '{MSSV}_ERD.PNG' },
        ],
      },
    );

    expect(screen.getByRole('columnheader', { name: 'File nộp (ZIP)' })).toHaveAttribute(
      'title',
      '{MSSV}_*.ZIP',
    );
    expect(screen.getByRole('columnheader', { name: 'ERD (PNG)' })).toHaveAttribute(
      'title',
      '{MSSV}_ERD.PNG',
    );
  });

  it('hiện ghi chú duyệt thi bổ sung kèm máy và phòng', () => {
    renderTable([
      row({
        studentMssv: 'SV03',
        fullName: 'Lê Văn C',
        roomStatus: 'present',
        rosterSource: 'manual',
        rosterApproval: {
          hostname: 'Student02',
          roomName: 'A1.1 · Phòng máy A1.1 - Lab thuật toán - Khoa học máy tính',
        },
      }),
    ]);

    expect(
      screen.getByText(
        'Đã duyệt thi bổ sung: Student02 · A1.1 · Phòng máy A1.1 - Lab thuật toán - Khoa học máy tính',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Thêm tay')).not.toBeInTheDocument();
  });

  it('dưới 820px chuyển sang danh sách thẻ <ul role="list">, mở được dialog bài nộp và gỡ SV thêm tay', async () => {
    const mm = mockMatchMedia(true);
    const onRemoveManual = vi.fn();
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      const { container } = render(
        <LobbyRosterTable
          rows={[
            row({
              studentMssv: 'SV01',
              fullName: 'Nguyễn Văn A',
              roomStatus: 'present',
              rosterSource: 'manual',
              byDeliverable: {
                d1: {
                  state: 'collected',
                  downloadUrl: 'https://storage.example/sv01.zip',
                  filename: 'SV01_bai.zip',
                },
              },
            }),
          ]}
          deliverables={[{ id: 'd1', requiredFilename: '{MSSV}_*.ZIP' }]}
          startTime={START_TIME}
          filter="all"
          onFilterChange={() => {}}
          canConfirm
          confirming={false}
          confirmError={null}
          onConfirm={() => {}}
          confirmedAt={null}
          confirmedCount={null}
          noClass={false}
          discrepancy={null}
          canRemoveManual
          onRemoveManual={onRemoveManual}
        />,
      );

      expect(container.querySelector('table')).toBeNull();
      expect(screen.getByRole('list')).toBeInTheDocument();
      expect(screen.getByText('File nộp (ZIP)')).toBeInTheDocument();
      expect(screen.getByText('Đã duyệt thi bổ sung')).toBeInTheDocument();

      const viewButton = screen.getByRole('button', { name: 'Xem bài nộp' });
      fireEvent.click(viewButton);
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await waitFor(() => {
        expect(viewButton).toHaveFocus();
      });

      fireEvent.click(screen.getByRole('button', { name: 'Gỡ SV01 khỏi danh sách dự thi' }));
      expect(onRemoveManual).toHaveBeenCalledWith('SV01');
    } finally {
      confirmSpy.mockRestore();
      mm.restore();
    }
  });

  it('dưới 820px không gọi onRemoveManual khi hủy xác nhận và ẩn nút Xem bài nộp khi không có file yêu cầu', () => {
    const mm = mockMatchMedia(true);
    const onRemoveManual = vi.fn();
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    try {
      render(
        <LobbyRosterTable
          rows={[
            row({
              studentMssv: 'SV02',
              fullName: 'Trần Thị B',
              roomStatus: 'present',
              rosterSource: 'manual',
            }),
          ]}
          deliverables={[]}
          startTime={START_TIME}
          filter="all"
          onFilterChange={() => {}}
          canConfirm
          confirming={false}
          confirmError={null}
          onConfirm={() => {}}
          confirmedAt={null}
          confirmedCount={null}
          noClass={false}
          discrepancy={null}
          canRemoveManual
          onRemoveManual={onRemoveManual}
        />,
      );

      expect(screen.getByRole('list')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Xem bài nộp' })).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Gỡ SV02 khỏi danh sách dự thi' }));
      expect(onRemoveManual).not.toHaveBeenCalled();
    } finally {
      confirmSpy.mockRestore();
      mm.restore();
    }
  });
});
