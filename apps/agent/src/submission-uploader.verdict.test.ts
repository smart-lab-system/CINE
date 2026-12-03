import { describe, expect, it } from 'vitest';
import type { Socket } from 'socket.io-client';
import { waitForArchiveVerdicts } from './submission-uploader';
import type { ArchiveVerdictRow } from './archive-verdict';

interface EmittedRequest {
  event: string;
  payload: { examSessionId: string; studentId: string; requiredDeliverableIds: string[] };
}

/**
 * Socket giả: mỗi lần `emit` ghi lại payload và trả lời bằng `reply(lần thứ n)`.
 * Trả lời luôn bất đồng bộ, giống socket thật.
 */
function fakeSocket(reply: (callIndex: number, payload: EmittedRequest['payload']) => unknown) {
  const emits: EmittedRequest[] = [];
  const socket = {
    emit(event: string, payload: EmittedRequest['payload'], ack: (value: unknown) => void) {
      emits.push({ event, payload });
      const value = reply(emits.length, payload);
      setTimeout(() => ack(value), 0);
    },
  };
  return { socket: socket as unknown as Socket, emits };
}

function rows(...entries: Array<Partial<ArchiveVerdictRow> & { requiredDeliverableId: string }>) {
  return {
    ok: true,
    results: entries.map((entry) => ({
      archiveCheckStatus: null,
      archiveMissingEntries: null,
      ...entry,
    })),
  };
}

const BASE = {
  examSessionId: 'exam-1',
  studentId: 'SV20120001',
  timeoutMs: 200,
  pollMs: 5,
};

describe('waitForArchiveVerdicts', () => {
  it('không có deliverable nén nào thì kết thúc ngay, không hỏi server', async () => {
    const { socket, emits } = fakeSocket(() => rows());

    const result = await waitForArchiveVerdicts({ ...BASE, socket, requiredDeliverableIds: [] });

    expect(result.outcome).toBe('complete');
    expect(emits).toHaveLength(0);
  });

  it('pending rồi passed thì hỏi lại đến khi có kết luận', async () => {
    const { socket, emits } = fakeSocket((call) =>
      call === 1
        ? rows({ requiredDeliverableId: 'd1', archiveCheckStatus: 'pending' })
        : rows({ requiredDeliverableId: 'd1', archiveCheckStatus: 'passed' }),
    );

    const result = await waitForArchiveVerdicts({ ...BASE, socket, requiredDeliverableIds: ['d1'] });

    expect(result.outcome).toBe('complete');
    expect(result.verdicts.get('d1')?.archiveCheckStatus).toBe('passed');
    expect(emits.length).toBeGreaterThanOrEqual(2);
  });

  it('failed là kết luận dứt khoát: dừng hỏi ngay và giữ danh sách thiếu', async () => {
    const { socket, emits } = fakeSocket(() =>
      rows({ requiredDeliverableId: 'd1', archiveCheckStatus: 'failed', archiveMissingEntries: ['Main.java'] }),
    );

    const result = await waitForArchiveVerdicts({ ...BASE, socket, requiredDeliverableIds: ['d1'] });

    expect(result.outcome).toBe('complete');
    expect(emits).toHaveLength(1);
    expect(result.verdicts.get('d1')?.archiveMissingEntries).toEqual(['Main.java']);
  });

  it('chỉ hỏi lại các deliverable chưa có kết luận', async () => {
    const { socket, emits } = fakeSocket((call) =>
      call === 1
        ? rows(
            { requiredDeliverableId: 'd1', archiveCheckStatus: 'passed' },
            { requiredDeliverableId: 'd2', archiveCheckStatus: 'pending' },
          )
        : rows({ requiredDeliverableId: 'd2', archiveCheckStatus: 'passed' }),
    );

    const result = await waitForArchiveVerdicts({
      ...BASE,
      socket,
      requiredDeliverableIds: ['d1', 'd2'],
    });

    expect(result.outcome).toBe('complete');
    expect(emits[0].payload.requiredDeliverableIds).toEqual(['d1', 'd2']);
    expect(emits[1].payload.requiredDeliverableIds).toEqual(['d2']);
    expect(emits[0].event).toBe('submission:archive-status');
    expect(emits[0].payload).toMatchObject({ examSessionId: 'exam-1', studentId: 'SV20120001' });
  });

  it('ack lỗi (mất kết nối, từ chối) không làm dừng vòng hỏi', async () => {
    const { socket } = fakeSocket((call) =>
      call === 1
        ? { ok: false, code: 'NOT_JOINED', message: 'mất phiên' }
        : rows({ requiredDeliverableId: 'd1', archiveCheckStatus: 'passed' }),
    );

    const result = await waitForArchiveVerdicts({ ...BASE, socket, requiredDeliverableIds: ['d1'] });

    expect(result.outcome).toBe('complete');
    expect(result.verdicts.get('d1')?.archiveCheckStatus).toBe('passed');
  });

  it('hết giờ mà vẫn pending thì outcome là timeout', async () => {
    const { socket, emits } = fakeSocket(() => rows({ requiredDeliverableId: 'd1', archiveCheckStatus: 'pending' }));

    const result = await waitForArchiveVerdicts({ ...BASE, socket, requiredDeliverableIds: ['d1'] });

    expect(result.outcome).toBe('timeout');
    expect(emits.length).toBeGreaterThanOrEqual(2);
  });

  it('null (server chưa có dòng) không được coi là kết luận: vòng chạy đến khi hết giờ', async () => {
    // Ca 3 trong Review Focus, phía agent.
    const { socket } = fakeSocket(() => rows({ requiredDeliverableId: 'd1', archiveCheckStatus: null }));

    const result = await waitForArchiveVerdicts({ ...BASE, socket, requiredDeliverableIds: ['d1'] });

    expect(result.outcome).toBe('timeout');
  });

  it('bị huỷ (quit hoặc "Thu lại" mới) thì dừng hỏi ngay', async () => {
    const { socket, emits } = fakeSocket(() => rows({ requiredDeliverableId: 'd1', archiveCheckStatus: 'pending' }));

    const result = await waitForArchiveVerdicts({
      ...BASE,
      socket,
      requiredDeliverableIds: ['d1'],
      isCancelled: () => emits.length >= 1,
    });

    expect(result.outcome).toBe('cancelled');
    expect(emits).toHaveLength(1);
  });

  it('emit ném lỗi đồng bộ (socket đã đóng) thì không làm dừng vòng hỏi', async () => {
    let calls = 0;
    const socket = {
      emit(_event: string, _payload: unknown, ack: (value: unknown) => void) {
        calls += 1;
        if (calls === 1) {
          throw new Error('socket is closed');
        }
        setTimeout(() => ack(rows({ requiredDeliverableId: 'd1', archiveCheckStatus: 'passed' })), 0);
      },
    };

    const result = await waitForArchiveVerdicts({
      ...BASE,
      socket: socket as unknown as Socket,
      requiredDeliverableIds: ['d1'],
    });

    expect(result.outcome).toBe('complete');
    expect(calls).toBe(2);
  });
});
