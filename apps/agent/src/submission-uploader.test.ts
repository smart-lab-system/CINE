import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Socket } from 'socket.io-client';
import { uploadAllDeliverables, type RequiredDeliverable } from './submission-uploader';

class FakeSocket extends EventEmitter {
  emit(event: string, ...args: unknown[]): boolean {
    const payload = args[0];
    const ack = args[1] as ((reply: unknown) => void) | undefined;
    queueMicrotask(() => {
      if (event === 'submission:request-upload-url') {
        ack?.({
          ok: true,
          uploadUrl: 'https://storage.test/put',
          storageKey: `key/${(payload as { requiredDeliverableId: string }).requiredDeliverableId}`,
          expiresIn: 60,
        });
        return;
      }
      if (event === 'submission:confirm') {
        ack?.({ ok: true, status: 'submitted', submittedAt: new Date().toISOString() });
      }
    });
    return true;
  }
}

const deliverable: RequiredDeliverable = {
  id: 'd1',
  requiredFilename: 'Bai.zip',
  deliverableType: 'document',
  entries: ['a.java'],
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('uploadAllDeliverables step timings', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('records read, request-upload-url, PUT, and confirm durations for a successful upload', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        await sleep(5);
        return new Response(null, { status: 200 });
      }),
    );

    const socket = new FakeSocket() as unknown as Socket;
    const summary = await uploadAllDeliverables({
      socket,
      examSessionId: 'sess-1',
      studentId: '20000001',
      deliverables: [deliverable],
      readContent: async () => {
        await sleep(5);
        return Buffer.from('mock-zip-bytes');
      },
    });

    expect(summary.uploaded).toBe(1);
    const timings = summary.results[0].timings;
    expect(timings.readContentMs).toBeGreaterThanOrEqual(5);
    expect(timings.requestUploadUrlMs).toBeGreaterThanOrEqual(0);
    expect(timings.putMs).toBeGreaterThanOrEqual(5);
    expect(timings.confirmMs).toBeGreaterThanOrEqual(0);
    expect(timings.requestUploadUrlMs).not.toBeNull();
    expect(timings.confirmMs).not.toBeNull();
  });

  it('leaves later steps null when the file is missing', async () => {
    const socket = new FakeSocket() as unknown as Socket;
    const summary = await uploadAllDeliverables({
      socket,
      examSessionId: 'sess-1',
      studentId: '20000001',
      deliverables: [deliverable],
      readContent: async () => null,
    });

    expect(summary.missing).toBe(1);
    expect(summary.results[0].timings).toEqual({
      readContentMs: expect.any(Number),
      requestUploadUrlMs: null,
      putMs: null,
      confirmMs: null,
    });
  });

  it('keeps earlier step timings when PUT fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 503 })),
    );
    const socket = new FakeSocket() as unknown as Socket;
    const summary = await uploadAllDeliverables({
      socket,
      examSessionId: 'sess-1',
      studentId: '20000001',
      deliverables: [deliverable],
      readContent: async () => Buffer.from('x'),
    });

    expect(summary.failed).toBe(1);
    const timings = summary.results[0].timings;
    expect(timings.readContentMs).not.toBeNull();
    expect(timings.requestUploadUrlMs).not.toBeNull();
    expect(timings.putMs).not.toBeNull();
    expect(timings.confirmMs).toBeNull();
  });
});
