import { afterEach, describe, expect, it } from 'vitest';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Socket } from 'socket.io-client';
import { uploadAllDeliverables, type RequiredDeliverable } from './submission-uploader';

/**
 * File 0 byte là file join tạo sẵn mà sinh viên chưa viết gì. Trước đợt này
 * nó được upload và server coi là đã nộp. Các ca dưới đây khẳng định nó
 * không bao giờ tới server.
 */

interface Emitted {
  event: string;
  payload: Record<string, unknown>;
}

/** Socket giả: ghi lại mọi emit, trả lời ack bất đồng bộ như socket thật. */
function fakeSocket() {
  const emits: Emitted[] = [];
  const socket = {
    emit(event: string, payload: Record<string, unknown>, ack: (value: unknown) => void) {
      emits.push({ event, payload });
      const value =
        event === 'submission:request-upload-url'
          ? {
              ok: true,
              uploadUrl: currentUploadUrl,
              storageKey: `key-${emits.length}`,
              expiresIn: 60,
            }
          : { ok: true, status: 'collected', submittedAt: new Date().toISOString() };
      setTimeout(() => ack(value), 0);
    },
  };
  let currentUploadUrl = '';
  return {
    socket: socket as unknown as Socket,
    emits,
    setUploadUrl(url: string) {
      currentUploadUrl = url;
    },
  };
}

const DELIVERABLE_EMPTY: RequiredDeliverable = {
  id: '00000000-0000-4000-8000-000000000001',
  requiredFilename: 'Cau1.docx',
  deliverableType: 'docx',
};

const DELIVERABLE_FILLED: RequiredDeliverable = {
  id: '00000000-0000-4000-8000-000000000002',
  requiredFilename: 'Cau2.docx',
  deliverableType: 'docx',
};

const BASE = { examSessionId: 'exam-1', studentId: 'SV20120001' };

let server: http.Server | null = null;

afterEach(async () => {
  if (server) {
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = null;
  }
});

describe('uploadAllDeliverables - file 0 byte', () => {
  it('file rỗng → missing với lý do rỗng, không emit gì tới server', async () => {
    const { socket, emits } = fakeSocket();
    const logs: string[] = [];

    const summary = await uploadAllDeliverables({
      ...BASE,
      socket,
      deliverables: [DELIVERABLE_EMPTY],
      readContent: async () => Buffer.alloc(0),
      log: (message) => logs.push(message),
    });

    expect(summary.results[0]!.outcome).toBe('missing');
    expect(summary.results[0]!.reason).toMatch(/rỗng/);
    expect(emits).toEqual([]);
    expect(logs.some((line) => line.includes('[THIẾU]') && line.includes('Cau1.docx'))).toBe(true);
  });

  it('file không tồn tại → missing với lý do cũ, không đổi', async () => {
    const { socket, emits } = fakeSocket();

    const summary = await uploadAllDeliverables({
      ...BASE,
      socket,
      deliverables: [DELIVERABLE_EMPTY],
      readContent: async () => null,
    });

    expect(summary.results[0]!.outcome).toBe('missing');
    expect(summary.results[0]!.reason).toBe('file không tồn tại');
    expect(emits).toEqual([]);
  });

  it('một file rỗng cùng một file có nội dung: chỉ file có nội dung đi qua upload', async () => {
    const received: Buffer[] = [];
    server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        received.push(Buffer.concat(chunks));
        res.statusCode = 200;
        res.end();
      });
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as AddressInfo).port;

    const { socket, emits, setUploadUrl } = fakeSocket();
    setUploadUrl(`http://127.0.0.1:${port}/upload`);
    const content = Buffer.from('bai lam cua sinh vien');

    const summary = await uploadAllDeliverables({
      ...BASE,
      socket,
      deliverables: [DELIVERABLE_EMPTY, DELIVERABLE_FILLED],
      readContent: async (deliverable) =>
        deliverable.id === DELIVERABLE_EMPTY.id ? Buffer.alloc(0) : content,
    });

    expect(summary.missing).toBe(1);
    expect(summary.uploaded).toBe(1);

    const requestedIds = emits
      .filter((e) => e.event === 'submission:request-upload-url')
      .map((e) => e.payload['requiredDeliverableId']);
    expect(requestedIds).toEqual([DELIVERABLE_FILLED.id]);
    expect(emits.filter((e) => e.event === 'submission:confirm')).toHaveLength(1);

    expect(received).toHaveLength(1);
    expect(received[0]!.equals(content)).toBe(true);
  });
});
