import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { SetupChecklistResult } from './SetupChecklist';
import type { SetupInfoDraft } from './setup-draft';
import {
  SetupReadinessRail,
  buildReadinessItems,
  type ReadinessInput,
} from './SetupReadinessRail';

// Thứ tự rail: lịch, thư mục, sinh viên, đề phát, rubric.
const NOW = new Date('2030-06-14T08:00:00').getTime();

const info: SetupInfoDraft = {
  examType: 'GK',
  roomId: 'room-1',
  examDate: '2030-06-15',
  startTimeOfDay: '',
  startPeriod: 1,
  endPeriod: 3,
  durationMinutes: 90,
};

function input(overrides: Partial<ReadinessInput> = {}): ReadinessInput {
  return {
    info,
    deliverableCount: 1,
    studentCount: 12,
    materialCount: 2,
    hasRubric: true,
    now: NOW,
    ...overrides,
  };
}

function byKey(items: ReturnType<typeof buildReadinessItems>, key: string) {
  const found = items.find((item) => item.key === key);
  if (!found) throw new Error(`thiếu mục ${key}`);
  return found;
}

const READY: SetupChecklistResult = { canOpen: true, blockReason: null, warnings: [] };

describe('buildReadinessItems', () => {
  it('đủ dữ liệu: cả 5 mục đạt (T1-SETUP-01)', () => {
    const items = buildReadinessItems(input());
    expect(items).toHaveLength(5);
    expect(items.every((item) => item.ok)).toBe(true);
  });

  it('lịch đã qua hoặc khung giờ sai: mục lịch không đạt (T1-SETUP-02)', () => {
    expect(byKey(buildReadinessItems(input({ now: NOW + 2 * 24 * 3_600_000 })), 'schedule').ok).toBe(false);
    expect(byKey(buildReadinessItems(input({ info: { ...info, endPeriod: 0 } })), 'schedule').ok).toBe(false);
  });

  it('chưa khai file nộp: mục thư mục không đạt, mọi mục khác vẫn xét riêng (T1-SETUP-03)', () => {
    const items = buildReadinessItems(input({ deliverableCount: 0 }));
    expect(byKey(items, 'folder').ok).toBe(false);
    expect(byKey(items, 'roster').ok).toBe(true);
  });

  it('lớp chưa nạp hoặc chưa có sinh viên: mục sinh viên không đạt (T1-SETUP-04)', () => {
    expect(byKey(buildReadinessItems(input({ studentCount: null })), 'roster').ok).toBe(false);
    expect(byKey(buildReadinessItems(input({ studentCount: 0 })), 'roster').ok).toBe(false);
  });

  it('thiếu đề phát hoặc rubric: hai mục đó không đạt (T1-SETUP-05)', () => {
    const items = buildReadinessItems(input({ materialCount: 0, hasRubric: false }));
    expect(byKey(items, 'materials').ok).toBe(false);
    expect(byKey(items, 'rubric').ok).toBe(false);
  });

  it('nguồn chưa nạp (null) thì mục là "chưa xác định", không coi là 0 (T1-SETUP-15)', () => {
    const items = buildReadinessItems(input({ studentCount: null, materialCount: null }));
    expect(byKey(items, 'roster')).toMatchObject({ ok: false, unknown: true });
    expect(byKey(items, 'materials')).toMatchObject({ ok: false, unknown: true });
    // Dữ liệu đã nạp thì không còn unknown, kể cả khi bằng 0.
    const loaded = buildReadinessItems(input({ studentCount: 0, materialCount: 0 }));
    expect(byKey(loaded, 'roster')).toMatchObject({ ok: false, unknown: false });
    expect(byKey(loaded, 'materials')).toMatchObject({ ok: false, unknown: false });
    expect(items.filter((item) => item.unknown).map((item) => item.key)).toEqual(['roster', 'materials']);
  });

  it('mỗi mục trỏ đúng bước để bấm nhảy tới', () => {
    const items = buildReadinessItems(input());
    expect(items.map((item) => [item.key, item.step])).toEqual([
      ['schedule', 'info'],
      ['folder', 'folder'],
      ['roster', 'roster'],
      ['materials', 'exam'],
      ['rubric', 'exam'],
    ]);
  });
});

describe('SetupReadinessRail', () => {
  it('hiện N/5 đạt và bấm một mục thì gọi onJump với đúng bước (T1-SETUP-06)', () => {
    const onJump = vi.fn();
    const items = buildReadinessItems(input({ deliverableCount: 0, hasRubric: false }));
    render(<SetupReadinessRail items={items} checklist={READY} onJump={onJump} />);

    expect(screen.getByText('3/5 đạt')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Đã khai thư mục bài thi/ }));
    expect(onJump).toHaveBeenCalledWith('folder');
  });

  it('không chặn: hiện đủ điều kiện; có cảnh báo thì liệt kê (T1-SETUP-07)', () => {
    const { rerender } = render(
      <SetupReadinessRail items={buildReadinessItems(input())} checklist={READY} onJump={vi.fn()} />,
    );
    expect(screen.getByText('Đủ điều kiện mở phiên.')).toBeInTheDocument();

    rerender(
      <SetupReadinessRail
        items={buildReadinessItems(input())}
        checklist={{ canOpen: true, blockReason: null, warnings: ['Chưa gắn rubric - sẽ cần trước khi chấm.'] }}
        onJump={vi.fn()}
      />,
    );
    expect(screen.getByText('Chưa gắn rubric - sẽ cần trước khi chấm.')).toBeInTheDocument();
  });

  it('bị chặn: chỉ ghi tóm tắt, không lặp lại nguyên văn lý do ở bước khác (T1-SETUP-08)', () => {
    const blocked: SetupChecklistResult = {
      canOpen: false,
      blockReason: 'Hãy cấu hình thư mục bài thi (một gói nộp .zip hoặc .rar) trước khi mở phiên.',
      warnings: [],
    };
    render(
      <SetupReadinessRail
        items={buildReadinessItems(input({ deliverableCount: 0 }))}
        checklist={blocked}
        onJump={vi.fn()}
      />,
    );
    expect(screen.getByText('Chưa đủ điều kiện mở phiên. Bấm mục chưa đạt để sửa.')).toBeInTheDocument();
    expect(screen.queryByText(blocked.blockReason!)).not.toBeInTheDocument();
  });

  it('đang nạp dữ liệu: mục hiện "Chưa xác định" và không kết luận đủ điều kiện (T1-SETUP-16)', () => {
    render(
      <SetupReadinessRail
        items={buildReadinessItems(input({ studentCount: null, materialCount: null }))}
        checklist={READY}
        onJump={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: /Lớp đã có sinh viên/ })).toHaveTextContent('Chưa xác định');
    expect(screen.getByRole('button', { name: /Đã có đề phát/ })).toHaveTextContent('Chưa xác định');
    expect(screen.getByText('Đang chờ dữ liệu lớp và đề phát để kết luận sẵn sàng.')).toBeInTheDocument();
    expect(screen.queryByText('Đủ điều kiện mở phiên.')).not.toBeInTheDocument();
    // Tiến độ vẫn đếm mục đã biết chắc là đạt.
    expect(screen.getByText('3/5 đạt')).toBeInTheDocument();
  });

  it('phiên không còn sửa được: không hiện tiến độ, chỉ ghi chú (T1-SETUP-09)', () => {
    render(<SetupReadinessRail items={null} checklist={null} onJump={vi.fn()} />);
    expect(screen.getByText(/không cần kiểm tra sẵn sàng/)).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('thanh tiến độ có số liệu cho trình đọc màn hình và chữ Đạt/Chưa đạt (T1-SETUP-10)', () => {
    render(
      <SetupReadinessRail
        items={buildReadinessItems(input({ materialCount: 0 }))}
        checklist={READY}
        onJump={vi.fn()}
      />,
    );
    const bar = screen.getByRole('progressbar', { name: 'Tiến độ sẵn sàng mở phiên' });
    expect(bar).toHaveAttribute('aria-valuenow', '4');
    expect(bar).toHaveAttribute('aria-valuemax', '5');
    expect(screen.getByRole('button', { name: /Đã có đề phát/ })).toHaveTextContent('Chưa đạt');
  });
});
