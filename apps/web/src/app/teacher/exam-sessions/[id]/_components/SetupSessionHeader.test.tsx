import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { toast } from 'sonner';
import { SetupSessionHeader, copySessionCode } from './SetupSessionHeader';

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const START = new Date(Date.now() + 14 * 24 * 3_600_000).toISOString();
const END = new Date(Date.now() + 14 * 24 * 3_600_000 + 90 * 60_000).toISOString();

function renderHeader(overrides: Partial<Parameters<typeof SetupSessionHeader>[0]> = {}) {
  const onConfirmCancel = vi.fn();
  render(
    <SetupSessionHeader
      name="Giữa kỳ Cấu trúc dữ liệu"
      code="ABC123"
      status="scheduled"
      startTime={START}
      endTime={END}
      canCancel
      cancelPending={false}
      onConfirmCancel={onConfirmCancel}
      {...overrides}
    />,
  );
  return { onConfirmCancel };
}

beforeEach(() => {
  vi.mocked(toast.success).mockReset();
  vi.mocked(toast.error).mockReset();
});

afterEach(() => {
  Reflect.deleteProperty(navigator, 'clipboard');
  vi.restoreAllMocks();
});

describe('copySessionCode (LAN HTTP không có clipboard)', () => {
  it('không có navigator.clipboard: trả false, báo lỗi có chữ, không ném lỗi (T1-SETUP-11)', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    await expect(copySessionCode('ABC123')).resolves.toBe(false);
    expect(toast.error).toHaveBeenCalledWith('Trình duyệt không cho sao chép - hãy đọc mã trực tiếp.');
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('ghi được clipboard: ghi đúng mã và báo thành công', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await expect(copySessionCode('ABC123')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('ABC123');
    expect(toast.success).toHaveBeenCalledWith('Đã sao chép mã "ABC123"');
  });

  it('clipboard bị từ chối quyền: báo lỗi, trả false', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await expect(copySessionCode('ABC123')).resolves.toBe(false);
    expect(toast.error).toHaveBeenCalledWith('Không sao chép được - hãy đọc mã trực tiếp.');
  });
});

describe('SetupSessionHeader', () => {
  it('hiện tên, nhãn trạng thái và mã phiên', () => {
    renderHeader();
    expect(screen.getByRole('heading', { name: 'Giữa kỳ Cấu trúc dữ liệu' })).toBeInTheDocument();
    expect(screen.getByText('Sắp diễn ra')).toBeInTheDocument();
    expect(screen.getByText('ABC123')).toBeInTheDocument();
  });

  it('Huỷ phiên mở hộp thoại, không dùng window.confirm; "Giữ phiên" đóng mà không huỷ (T1-SETUP-12)', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    const { onConfirmCancel } = renderHeader();

    fireEvent.click(screen.getByRole('button', { name: 'Huỷ phiên' }));
    expect(screen.getByRole('dialog', { name: 'Huỷ phiên thi này?' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Giữ phiên' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(onConfirmCancel).not.toHaveBeenCalled();
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('"Xác nhận huỷ" gọi đúng một lần (T1-SETUP-13)', async () => {
    const { onConfirmCancel } = renderHeader();
    fireEvent.click(screen.getByRole('button', { name: 'Huỷ phiên' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận huỷ' }));
    expect(onConfirmCancel).toHaveBeenCalledTimes(1);
  });

  it('phiên không cho huỷ thì không hiện nút Huỷ phiên (T1-SETUP-14)', () => {
    renderHeader({ canCancel: false, status: 'active' });
    expect(screen.queryByRole('button', { name: 'Huỷ phiên' })).not.toBeInTheDocument();
    // startTime ở tương lai: nhãn đồng hồ là "Đang diễn ra", không phải "Đang thi".
    expect(screen.getByText('Đang diễn ra')).toBeInTheDocument();
  });
});
