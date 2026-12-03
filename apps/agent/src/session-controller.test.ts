import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as http from 'node:http';
import { Server as SocketIoServer, type Namespace, type Socket as ServerSocket } from 'socket.io';
import { SessionController, type AgentState } from './session-controller';
import type { AgentJoinAck, AgentJoinError } from './agent-contract';

/**
 * Drives SessionController against a REAL socket.io server - no
 * mocked socket, same "no Electron needed" testability the design spec
 * promises for this file (§9), scaled to sockets the way
 * snapshot.test.ts scales it to the filesystem.
 *
 * The fake server implements just enough of the `/exam-live` contract to
 * exercise every join-screen state (spec §4's table) plus finalize: what
 * `agent:join` replies with is fully test-controlled via `nextJoinReply`,
 * and a tiny plain-HTTP route stands in for the presigned PUT target
 * `submission:request-upload-url` points at.
 */

let httpServer: http.Server;
let io: SocketIoServer;
let ns: Namespace;
let baseUrl: string;
let uploadedBodies: Buffer[] = [];
/** Cho một test bắt object storage trả lỗi - xem ca "vẫn ack dù upload
 *  thất bại" trong khối recollect. */
let storagePutShouldFail = false;
/** Cho một test bắt object storage trả lời CHẬM - xem ca "ack về trước
 *  khi upload xong". */
let storagePutDelayMs = 0;

type JoinReply = { type: 'ack'; ack: Partial<AgentJoinAck> } | { type: 'error'; error: AgentJoinError };
let nextJoinReply: JoinReply | null = null;
let joinAttemptCount = 0;

type MaterialsReply =
  | { ok: true; materials: { id: string; fileName: string; fileSize: number; downloadUrl?: string }[] }
  | { ok: false; code: 'NOT_JOINED' | 'STORAGE_UNAVAILABLE'; message: string }
  | { ok: false; code: 'NOT_YET_RELEASED'; message: string; releaseAt: string };
// Mirrors nextJoinReply's pattern - QA-reported gap tests drive this
// across TWO separate agent:request-materials calls in one test (the
// join-time one, then a later one after `exam:materials-updated`), so it
// needs to be swappable mid-test, not just a fixed beforeAll reply.
let nextMaterialsReply: MaterialsReply = { ok: true, materials: [] };
let materialsRequestCount = 0;

/** Kết luận kiểm file nén mà server trả cho mỗi deliverable. Mặc định:
 *  passed. Là HÀM chứ không phải giá trị cố định, để một test đổi kết luận
 *  theo thời điểm (ví dụ chỉ passed sau khi lượt "Thu lại" đã nộp xong). */
type ArchiveRowFixture = { archiveCheckStatus: string | null; archiveMissingEntries: string[] | null };
let archiveVerdictFor: (requiredDeliverableId: string) => ArchiveRowFixture = () => ({
  archiveCheckStatus: 'passed',
  archiveMissingEntries: [],
});
let archiveStatusRequestCount = 0;
/** Giữ lượt hỏi kết luận TIẾP THEO cho tới khi test mở cổng - dùng để tạo
 *  một kết luận cũ đến sau khi lượt "Thu lại" đã bắt đầu. */
let holdNextArchiveStatus: Promise<void> | null = null;

function baseAck(overrides: Partial<AgentJoinAck> = {}): AgentJoinAck {
  return {
    examSessionId: 'exam-1',
    sessionName: 'Thi cuối kỳ Lập trình Web',
    requiredFiles: ['Cau1.docx'],
    requiredDeliverables: [{ id: 'd1', requiredFilename: 'Cau1.docx', deliverableType: 'document' }],
    studentName: 'Nguyễn Văn A',
    endTime: new Date(Date.now() + 3_600_000).toISOString(),
    examMaterialCount: 0,
    materialsReleaseAt: new Date().toISOString(),
    backupAvailable: false,
    ...overrides,
  };
}

beforeAll(async () => {
  httpServer = http.createServer((req, res) => {
    if (req.method === 'PUT' && req.url?.startsWith('/fake-storage/')) {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        setTimeout(() => {
          if (storagePutShouldFail) {
            res.writeHead(500);
            res.end();
            return;
          }
          uploadedBodies.push(Buffer.concat(chunks));
          res.writeHead(200);
          res.end();
        }, storagePutDelayMs);
      });
      return;
    }
    if (req.method === 'GET' && req.url?.startsWith('/fake-materials/')) {
      res.writeHead(200);
      res.end('noi dung de thi');
      return;
    }
    res.writeHead(404);
    res.end();
  });
  io = new SocketIoServer(httpServer, { path: '/socket.io/' });
  ns = io.of('/exam-live');

  ns.on('connection', (socket: ServerSocket) => {
    socket.on('agent:join', () => {
      joinAttemptCount++;
      const reply = nextJoinReply;
      if (!reply) {
        socket.emit('agent:join:error', { code: 'SESSION_NOT_FOUND', message: 'no reply configured' });
        return;
      }
      if (reply.type === 'ack') {
        socket.emit('agent:join:ack', baseAck(reply.ack));
      } else {
        socket.emit('agent:join:error', reply.error);
      }
    });

    socket.on(
      'agent:request-access',
      (_payload: unknown, ack: (reply: { ok: boolean; requestId?: string; code?: string; message?: string }) => void) => {
        ack(accessRequestReply);
      },
    );

    socket.on(
      'submission:request-upload-url',
      (
        payload: { requiredDeliverableId: string },
        ack: (reply: { ok: true; uploadUrl: string; storageKey: string; expiresIn: number }) => void,
      ) => {
        ack({
          ok: true,
          uploadUrl: `${baseUrl}/fake-storage/${payload.requiredDeliverableId}`,
          storageKey: `key-${payload.requiredDeliverableId}`,
          expiresIn: 60,
        });
      },
    );

    socket.on(
      'submission:confirm',
      (_payload: unknown, ack: (reply: { ok: true; status: string; submittedAt: string }) => void) => {
        ack({ ok: true, status: 'submitted', submittedAt: new Date().toISOString() });
      },
    );

    socket.on('agent:request-materials', (_payload: unknown, ack: (reply: MaterialsReply) => void) => {
      materialsRequestCount += 1;
      ack(nextMaterialsReply);
    });

    socket.on(
      'submission:archive-status',
      async (
        payload: { requiredDeliverableIds: string[] },
        ack: (reply: { ok: true; results: (ArchiveRowFixture & { requiredDeliverableId: string })[] }) => void,
      ) => {
        archiveStatusRequestCount += 1;
        const gate = holdNextArchiveStatus;
        holdNextArchiveStatus = null;
        if (gate) {
          await gate;
        }
        ack({
          ok: true,
          results: payload.requiredDeliverableIds.map((id) => ({
            requiredDeliverableId: id,
            ...archiveVerdictFor(id),
          })),
        });
      },
    );
  });

  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  const address = httpServer.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  io.close();
  await new Promise<void>((resolve) => httpServer.close(() => resolve()));
});

let accessRequestReply: { ok: boolean; requestId?: string; code?: string; message?: string } = {
  ok: true,
  requestId: 'req-1',
};

afterEach(() => {
  nextJoinReply = null;
  uploadedBodies = [];
  storagePutShouldFail = false;
  storagePutDelayMs = 0;
  joinAttemptCount = 0;
  accessRequestReply = { ok: true, requestId: 'req-1' };
  nextMaterialsReply = { ok: true, materials: [] };
  materialsRequestCount = 0;
  archiveVerdictFor = () => ({ archiveCheckStatus: 'passed', archiveMissingEntries: [] });
  archiveStatusRequestCount = 0;
  holdNextArchiveStatus = null;
});

function tmpWorkspaceRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'examcollect-session-controller-'));
}

function waitForState(
  controller: SessionController,
  predicate: (state: AgentState) => boolean,
  timeoutMs = 5000,
): Promise<AgentState> {
  return new Promise((resolve, reject) => {
    if (predicate(controller.getState())) {
      resolve(controller.getState());
      return;
    }
    const timer = setTimeout(() => {
      controller.off('state', onState);
      reject(new Error(`timed out waiting for state; last state: ${JSON.stringify(controller.getState())}`));
    }, timeoutMs);
    const onState = (state: AgentState): void => {
      if (predicate(state)) {
        clearTimeout(timer);
        controller.off('state', onState);
        resolve(state);
      }
    };
    controller.on('state', onState);
  });
}

/** For asserting on something outside SessionController's own `state`
 *  events entirely (here: a count the fake server keeps) - `waitForState`
 *  only ever resolves the instant the CLIENT patches, which can land
 *  before an emit it just sent has actually reached and been processed by
 *  the server. Polling, not racing a single push, is what closes that gap. */
async function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timed out waiting for condition');
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe('SessionController - join flow (design spec §4)', () => {
  it('emits the default form state on its own, before any command - the renderer has nothing else to render from', async () => {
    const controller = new SessionController({ backendUrl: baseUrl, workspaceRoot: tmpWorkspaceRoot() });
    // A listener attached synchronously, right after construction - the
    // exact shape of what electron/main/index.ts's wireController() does.
    // getState() alone can't catch a regression here (it trivially
    // returns the right default either way); this asserts the 'state'
    // EVENT itself actually fires, unprompted. A regression means the
    // renderer's join form never appears on a fresh launch: nothing else
    // ever prompts this class to emit until the student calls join(),
    // which they cannot do on a blank window.
    let emitted: AgentState | null = null;
    controller.on('state', (state) => {
      emitted = state;
    });

    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(emitted).not.toBeNull();
    const state = emitted!;
    expect(state).toEqual({
      connection: 'idle',
      joinPhase: 'form',
      joinError: null,
      studentId: null,
      sessionCode: null,
      studentName: null,
      sessionName: null,
      endTime: null,
      confirmedAt: null,
      requiredFiles: [],
      backup: {
        available: false,
        status: 'idle',
        restoredCount: 0,
        skippedCount: 0,
        lastSnapshotAt: null,
        lastSnapshotFailed: false,
      },
      materials: { count: 0, releaseAt: null, status: 'idle', downloadedFileNames: [] },
      submission: { finalizing: false, summary: null },
      log: [],
      examEnded: false,
    });
    expect(controller.getState().joinPhase).toBe('form');
    expect(controller.getState().joinError).toBeNull();

    controller.quit();
  });

  it('state a -> b -> c: a successful join reaches "joined" with the roster name and a checklist', async () => {
    nextJoinReply = { type: 'ack', ack: {} };
    const controller = new SessionController({ backendUrl: baseUrl, workspaceRoot: tmpWorkspaceRoot() });

    controller.join({ studentId: 'SV20120001', sessionCode: 'ABC123' });
    // joinPhase flips to 'joined' immediately (so the UI confirms fast);
    // the checklist fills in moments later via a separate patch, once
    // backup/file-creation finish - wait for that, not just the phase.
    const state = await waitForState(controller, (s) => s.joinPhase === 'joined' && s.requiredFiles.length > 0);

    expect(state.studentName).toBe('Nguyễn Văn A');
    expect(state.sessionName).toBe('Thi cuối kỳ Lập trình Web');
    expect(state.confirmedAt).not.toBeNull();
    expect(state.requiredFiles).toEqual([{ filename: 'Cau1.docx', created: true }]);

    controller.quit();
  });

  it('state d: SESSION_NOT_FOUND lands on "error", not a crash', async () => {
    nextJoinReply = { type: 'error', error: { code: 'SESSION_NOT_FOUND', message: 'No exam session matches this code.' } };
    const controller = new SessionController({ backendUrl: baseUrl, workspaceRoot: tmpWorkspaceRoot() });

    controller.join({ studentId: 'SV20120001', sessionCode: 'ZZZZZZ' });
    const state = await waitForState(controller, (s) => s.joinPhase === 'error');

    expect(state.joinError?.code).toBe('SESSION_NOT_FOUND');
    controller.quit();
  });

  it('group 1b: a connection that never succeeds shows connect_error, not a plain error, before the first join', async () => {
    // A port nothing is listening on - the request fails locally
    // (ECONNREFUSED), no real network flakiness needed for this to be
    // deterministic.
    const controller = new SessionController({
      backendUrl: 'http://127.0.0.1:1',
      workspaceRoot: tmpWorkspaceRoot(),
    });

    controller.join({ studentId: 'SV20120001', sessionCode: 'ABC123' });
    const state = await waitForState(controller, (s) => s.joinPhase === 'connect_error', 10_000);

    expect(state.connection).toBe('connect_error');
    controller.quit();
  }, 15_000);

  it('rejects an unsafe studentId locally, before ever touching the network', async () => {
    const controller = new SessionController({ backendUrl: baseUrl, workspaceRoot: tmpWorkspaceRoot() });

    controller.join({ studentId: '../etc', sessionCode: 'ABC123' });

    expect(controller.getState().joinPhase).toBe('error');
    expect(controller.getState().joinError?.code).toBe('INVALID_INPUT');
    expect(controller.getState().connection).toBe('idle'); // never even connected
    controller.quit();
  });

  it('state d2: RATE_LIMITED carries an absolute retryUntil derived from the server-sent retryAfterMs', async () => {
    nextJoinReply = {
      type: 'error',
      error: { code: 'RATE_LIMITED', message: 'Quá nhiều lần thử sai.', retryAfterMs: 300_000 },
    };
    const controller = new SessionController({ backendUrl: baseUrl, workspaceRoot: tmpWorkspaceRoot() });
    const before = Date.now();

    controller.join({ studentId: 'SV20120001', sessionCode: 'ABC123' });
    const state = await waitForState(controller, (s) => s.joinPhase === 'rate_limited');

    expect(state.joinError?.code).toBe('RATE_LIMITED');
    const retryUntil = new Date(state.joinError!.retryUntil!).getTime();
    expect(retryUntil).toBeGreaterThan(before + 290_000);
    expect(retryUntil).toBeLessThanOrEqual(before + 305_000);
    controller.quit();
  });

  it('state e: SESSION_NOT_ACTIVE has its own phase, distinct from a plain error', async () => {
    nextJoinReply = { type: 'error', error: { code: 'SESSION_NOT_ACTIVE', message: 'not open yet' } };
    const controller = new SessionController({ backendUrl: baseUrl, workspaceRoot: tmpWorkspaceRoot() });

    controller.join({ studentId: 'SV20120001', sessionCode: 'ABC123' });
    const state = await waitForState(controller, (s) => s.joinPhase === 'session_not_active');

    expect(state.joinError?.code).toBe('SESSION_NOT_ACTIVE');
    controller.quit();
  });

  it('state f -> g -> c: NOT_ENROLLED opens the access-request form; a successful request waits; a grant re-joins', async () => {
    nextJoinReply = { type: 'error', error: { code: 'NOT_ENROLLED', message: 'not on the roster' } };
    const controller = new SessionController({ backendUrl: baseUrl, workspaceRoot: tmpWorkspaceRoot() });

    controller.join({ studentId: 'SV20129999', sessionCode: 'ABC123' });
    await waitForState(controller, (s) => s.joinPhase === 'access_request_form');

    accessRequestReply = { ok: true, requestId: 'req-42' };
    controller.sendAccessRequest({ fullName: 'Người Lạ', reason: 'Thi bù' });
    await waitForState(controller, (s) => s.joinPhase === 'access_request_pending');

    // The invigilator approves - server broadcasts agent:access-granted to
    // this socket specifically.
    nextJoinReply = { type: 'ack', ack: {} };
    const socket = [...ns.sockets.values()][ns.sockets.size - 1];
    socket.emit('agent:access-granted');

    const state = await waitForState(controller, (s) => s.joinPhase === 'joined');
    expect(state.studentName).toBe('Nguyễn Văn A');
    controller.quit();
  });

  it('ALREADY_ENROLLED from the access-request ack retries the join automatically', async () => {
    nextJoinReply = { type: 'error', error: { code: 'NOT_ENROLLED', message: 'not on the roster' } };
    const controller = new SessionController({ backendUrl: baseUrl, workspaceRoot: tmpWorkspaceRoot() });

    controller.join({ studentId: 'SV20129999', sessionCode: 'ABC123' });
    await waitForState(controller, (s) => s.joinPhase === 'access_request_form');

    accessRequestReply = { ok: false, code: 'ALREADY_ENROLLED', message: 'already enrolled by now' };
    nextJoinReply = { type: 'ack', ack: {} }; // what the auto-retry should hit
    controller.sendAccessRequest({ fullName: 'Người Lạ', reason: 'Thi bù' });

    const state = await waitForState(controller, (s) => s.joinPhase === 'joined');
    expect(state.studentName).toBe('Nguyễn Văn A');
    controller.quit();
  });

  it('agent:access-denied lands on error with a client-only ACCESS_DENIED code', async () => {
    nextJoinReply = { type: 'error', error: { code: 'NOT_ENROLLED', message: 'not on the roster' } };
    const controller = new SessionController({ backendUrl: baseUrl, workspaceRoot: tmpWorkspaceRoot() });

    controller.join({ studentId: 'SV20129999', sessionCode: 'ABC123' });
    await waitForState(controller, (s) => s.joinPhase === 'access_request_form');
    controller.sendAccessRequest({ fullName: 'Người Lạ', reason: 'Thi bù' });
    await waitForState(controller, (s) => s.joinPhase === 'access_request_pending');

    const socket = [...ns.sockets.values()][ns.sockets.size - 1];
    socket.emit('agent:access-denied', { message: 'Không đủ điều kiện.' });

    const state = await waitForState(controller, (s) => s.joinPhase === 'error');
    expect(state.joinError?.code).toBe('ACCESS_DENIED');
    expect(state.joinError?.message).toBe('Không đủ điều kiện.');
    controller.quit();
  });
});

describe('SessionController - after joining', () => {
  it('a reconnect does not recreate a required file the student has since renamed away - QA-reported bug', async () => {
    nextJoinReply = { type: 'ack', ack: {} };
    const controller = new SessionController({ backendUrl: baseUrl, workspaceRoot: tmpWorkspaceRoot() });
    controller.join({ studentId: 'SV20120001', sessionCode: 'ABC123' });
    const joined = await waitForState(controller, (s) => s.joinPhase === 'joined' && s.requiredFiles.length > 0);
    const workspaceDir = controllerWorkspaceDir(controller);
    expect(joined.requiredFiles).toEqual([{ filename: 'Cau1.docx', created: true }]);

    // The student renames their required file to something else, WITH
    // real content in it - exactly the QA repro: before the fix, a
    // reconnect's `createSubmissionFiles` re-runs unconditionally and
    // creates a fresh EMPTY Cau1.docx back at the original path, which
    // `submission:confirm` then uploads at finalize as a "successful"
    // 0-byte submission - while the student's real, renamed file is
    // never touched or submitted at all.
    fs.writeFileSync(path.join(workspaceDir, 'Cau1.docx'), 'bai lam that cua sinh vien');
    fs.renameSync(path.join(workspaceDir, 'Cau1.docx'), path.join(workspaceDir, 'Cau1_final.docx'));

    const serverSocket = [...ns.sockets.values()][ns.sockets.size - 1];
    serverSocket.conn.close();
    await waitForState(controller, (s) => s.connection === 'disconnected');
    await waitForState(controller, (s) => s.connection === 'connected', 10_000);
    await waitFor(() => joinAttemptCount === 2, 5000); // the rejoin actually happened

    expect(fs.existsSync(path.join(workspaceDir, 'Cau1.docx'))).toBe(false); // not recreated
    expect(fs.readFileSync(path.join(workspaceDir, 'Cau1_final.docx'), 'utf8')).toBe(
      'bai lam that cua sinh vien',
    ); // the student's real work is exactly as they left it
    controller.quit();
  }, 15_000);

  it('re-emits agent:join automatically after a network blip, without the student resubmitting the form', async () => {
    nextJoinReply = { type: 'ack', ack: {} };
    const controller = new SessionController({ backendUrl: baseUrl, workspaceRoot: tmpWorkspaceRoot() });
    controller.join({ studentId: 'SV20120001', sessionCode: 'ABC123' });
    await waitForState(controller, (s) => s.joinPhase === 'joined');
    expect(joinAttemptCount).toBe(1);

    // socket.conn.close() (not socket.disconnect()) - a graceful server-
    // initiated disconnect tells socket.io-client's own reason
    // ('io server disconnect') NOT to auto-reconnect, which is correct
    // for "you're not welcome" but wrong for what this test simulates: an
    // ordinary dropped connection.
    const serverSocket = [...ns.sockets.values()][ns.sockets.size - 1];
    serverSocket.conn.close();

    await waitForState(controller, (s) => s.connection === 'disconnected');
    const state = await waitForState(controller, (s) => s.connection === 'connected', 10_000);
    expect(state.joinPhase).toBe('joined'); // never regresses to the form

    // The client patches 'connected' the instant its own 'connect' handler
    // runs - before the agent:join it emits in that same handler has
    // necessarily reached and been processed by the server yet. Poll for
    // the count instead of asserting immediately.
    await waitFor(() => joinAttemptCount === 2, 5000);
    expect(joinAttemptCount).toBe(2); // proves a real re-join happened, not just a silent reconnect
    controller.quit();
  }, 15_000);

  it('exam:finalize uploads every required deliverable and records the summary', async () => {
    nextJoinReply = { type: 'ack', ack: {} };
    const controller = new SessionController({ backendUrl: baseUrl, workspaceRoot: tmpWorkspaceRoot() });
    controller.join({ studentId: 'SV20120001', sessionCode: 'ABC123' });
    await waitForState(controller, (s) => s.joinPhase === 'joined' && s.requiredFiles.length > 0);

    // The student actually wrote something before the bell.
    const workspaceDir = controllerWorkspaceDir(controller);
    fs.writeFileSync(path.join(workspaceDir, 'Cau1.docx'), 'bai lam');

    const socket = [...ns.sockets.values()][ns.sockets.size - 1];
    socket.emit('exam:finalize', { examSessionId: 'exam-1', reason: 'manual' });

    const state = await waitForState(controller, (s) => s.submission.summary !== null);
    expect(state.submission.finalizing).toBe(false);
    expect(state.submission.summary?.uploaded).toBe(1);
    expect(uploadedBodies.map((b) => b.toString('utf8'))).toEqual(['bai lam']);
    controller.quit();
  });

  it('exam:finalize không upload zip stub khi đóng gói thất bại', async () => {
    // Workspace chỉ còn stub zip rỗng lúc join + ignore dirs → pack fail;
    // không được PUT archive rỗng lên server (spec auto-pack §4).
    nextJoinReply = {
      type: 'ack',
      ack: {
        requiredFiles: ['BaiNop.zip'],
        requiredDeliverables: [
          { id: 'd-zip', requiredFilename: 'BaiNop.zip', deliverableType: 'code_project' },
        ],
      },
    };
    const controller = new SessionController({
      backendUrl: baseUrl,
      workspaceRoot: tmpWorkspaceRoot(),
    });
    controller.join({ studentId: 'SV20120001', sessionCode: 'ABC123' });
    await waitForState(
      controller,
      (s) => s.joinPhase === 'joined' && s.requiredFiles.length > 0,
    );

    const socket = [...ns.sockets.values()][ns.sockets.size - 1];
    uploadedBodies = [];
    socket.emit('exam:finalize', { examSessionId: 'exam-1', reason: 'manual' });

    const state = await waitForState(controller, (s) => s.submission.summary !== null);
    expect(state.submission.summary?.uploaded).toBe(0);
    expect(state.submission.summary?.failed).toBe(1);
    expect(uploadedBodies).toHaveLength(0);
    controller.quit();
  });

  it('does not re-attempt agent:join (and does not regress the UI) if the socket reconnects after exam:finalize', async () => {
    // Reproduces the bug report: teacher finalizes early, agent logs the
    // upload as done, but a later reconnect still re-emits agent:join -
    // which the (now 'completed') session rejects with SESSION_NOT_ACTIVE,
    // and that error used to unconditionally flip joinPhase away from
    // 'joined', kicking the student back to what looks like a rejection
    // screen right after they successfully submitted.
    nextJoinReply = { type: 'ack', ack: {} };
    const controller = new SessionController({ backendUrl: baseUrl, workspaceRoot: tmpWorkspaceRoot() });
    controller.join({ studentId: 'SV20120001', sessionCode: 'ABC123' });
    await waitForState(controller, (s) => s.joinPhase === 'joined' && s.requiredFiles.length > 0);

    const workspaceDir = controllerWorkspaceDir(controller);
    fs.writeFileSync(path.join(workspaceDir, 'Cau1.docx'), 'bai lam');

    const socket = [...ns.sockets.values()][ns.sockets.size - 1];
    socket.emit('exam:finalize', { examSessionId: 'exam-1', reason: 'manual' });
    await waitForState(controller, (s) => s.submission.summary !== null);
    expect(controller.getState().examEnded).toBe(true);
    expect(joinAttemptCount).toBe(1);

    // The real server would now reject a rejoin with SESSION_NOT_ACTIVE
    // (the session is 'completed') - configuring that here proves the
    // client never even attempts it, not merely that this particular
    // reply would have been handled gracefully.
    nextJoinReply = { type: 'error', error: { code: 'SESSION_NOT_ACTIVE', message: 'not active anymore' } };
    socket.conn.close();
    await waitForState(controller, (s) => s.connection === 'disconnected');
    await waitForState(controller, (s) => s.connection === 'connected', 10_000);
    // No state change to await for the negative case - give a wrongly-sent
    // agent:join a moment to round-trip if the guard were missing.
    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(joinAttemptCount).toBe(1); // never re-attempted
    expect(controller.getState().joinPhase).toBe('joined'); // never regressed
    controller.quit();
  }, 15_000);

  it('notifies (and logs) on a disconnect that happens after already joining', async () => {
    nextJoinReply = { type: 'ack', ack: {} };
    const controller = new SessionController({ backendUrl: baseUrl, workspaceRoot: tmpWorkspaceRoot() });
    const notifications: { title: string; body: string }[] = [];
    controller.on('notify', (n) => notifications.push(n));

    controller.join({ studentId: 'SV20120001', sessionCode: 'ABC123' });
    await waitForState(controller, (s) => s.joinPhase === 'joined');

    const socket = [...ns.sockets.values()][ns.sockets.size - 1];
    socket.disconnect(true);

    await waitForState(controller, (s) => s.connection === 'disconnected');
    expect(notifications.some((n) => n.title.includes('Mất kết nối'))).toBe(true);
    controller.quit();
  });

  it('never deletes the workspace folder on a disconnect - a student mid-exam has no way to know they lost connection', async () => {
    nextJoinReply = { type: 'ack', ack: {} };
    const controller = new SessionController({ backendUrl: baseUrl, workspaceRoot: tmpWorkspaceRoot() });
    controller.join({ studentId: 'SV20120001', sessionCode: 'ABC123' });
    await waitForState(controller, (s) => s.joinPhase === 'joined' && s.requiredFiles.length > 0);

    const workspaceDir = controllerWorkspaceDir(controller);
    fs.writeFileSync(path.join(workspaceDir, 'Cau1.docx'), 'bai lam dang do');

    const socket = [...ns.sockets.values()][ns.sockets.size - 1];
    socket.disconnect(true);
    await waitForState(controller, (s) => s.connection === 'disconnected');

    expect(fs.existsSync(workspaceDir)).toBe(true);
    expect(fs.readFileSync(path.join(workspaceDir, 'Cau1.docx'), 'utf8')).toBe('bai lam dang do');
    controller.quit();
  });
  it('emits open-workspace exactly once, right after the first join creates the folder - not again on a reconnect', async () => {
    nextJoinReply = { type: 'ack', ack: {} };
    const controller = new SessionController({ backendUrl: baseUrl, workspaceRoot: tmpWorkspaceRoot() });
    const opened: string[] = [];
    controller.on('open-workspace', (dir: string) => opened.push(dir));

    controller.join({ studentId: 'SV20120001', sessionCode: 'ABC123' });
    await waitForState(controller, (s) => s.joinPhase === 'joined' && s.requiredFiles.length > 0);

    expect(opened).toEqual([controllerWorkspaceDir(controller)]);

    // A reconnect replays agent:join:ack (see the "re-emits agent:join
    // automatically" test above) - createSubmissionFiles running again is
    // fine (idempotent), but the folder must not pop open a second time.
    const serverSocket = [...ns.sockets.values()][ns.sockets.size - 1];
    serverSocket.conn.close();
    await waitForState(controller, (s) => s.connection === 'disconnected');
    await waitForState(controller, (s) => s.connection === 'connected', 10_000);
    await waitFor(() => joinAttemptCount === 2, 5000);
    // The second ack's async handler has no state change of its own to
    // await on (requiredFiles/workspaceDir are already set) - give its
    // microtasks a tick before asserting the negative.
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(opened).toHaveLength(1);
    controller.quit();
  }, 15_000);

  it('fetches a material added AFTER join, on exam:materials-updated - QA-reported gap', async () => {
    // Default baseAck: examMaterialCount 0 - the exact "nothing existed
    // yet when I joined" case that used to leave this agent stuck forever.
    nextJoinReply = { type: 'ack', ack: {} };
    const controller = new SessionController({ backendUrl: baseUrl, workspaceRoot: tmpWorkspaceRoot() });
    controller.join({ studentId: 'SV20120001', sessionCode: 'ABC123' });
    await waitForState(controller, (s) => s.joinPhase === 'joined' && s.requiredFiles.length > 0);
    expect(controller.getState().materials.status).toBe('idle');

    // The teacher uploads a material now, well after this agent joined.
    nextMaterialsReply = {
      ok: true,
      materials: [
        { id: 'm1', fileName: 'de-thi.pdf', fileSize: 15, downloadUrl: `${baseUrl}/fake-materials/m1` },
      ],
    };
    const socket = [...ns.sockets.values()][ns.sockets.size - 1];
    socket.emit('exam:materials-updated', {});

    const state = await waitForState(controller, (s) => s.materials.status === 'downloaded');
    expect(state.materials.downloadedFileNames).toEqual(['de-thi.pdf']);

    const workspaceDir = controllerWorkspaceDir(controller);
    const materialPath = path.join(workspaceDir, 'de-thi', 'de-thi.pdf');
    expect(fs.readFileSync(materialPath, 'utf8')).toBe('noi dung de thi');
    controller.quit();
  });

  it('vào trước giờ thì chưa xin đề, đến materialsReleaseAt thì tải đề', async () => {
    const releaseAt = new Date(Date.now() + 800).toISOString();
    nextJoinReply = {
      type: 'ack',
      ack: { examMaterialCount: 0, materialsReleaseAt: releaseAt },
    };
    nextMaterialsReply = {
      ok: true,
      materials: [
        { id: 'm1', fileName: 'de-thi.pdf', fileSize: 15, downloadUrl: `${baseUrl}/fake-materials/m1` },
      ],
    };
    const controller = new SessionController({ backendUrl: baseUrl, workspaceRoot: tmpWorkspaceRoot() });
    try {
      controller.join({ studentId: 'SV20120001', sessionCode: 'ABC123' });
      const waiting = await waitForState(
        controller,
        (s) => s.joinPhase === 'joined' && s.materials.status === 'not-yet',
      );
      expect(waiting.materials.releaseAt).toBe(releaseAt);
      expect(materialsRequestCount).toBe(0);

      const state = await waitForState(controller, (s) => s.materials.status === 'downloaded', 3_000);
      expect(materialsRequestCount).toBe(1);
      expect(state.materials.downloadedFileNames).toEqual(['de-thi.pdf']);
      expect(fs.readFileSync(path.join(controllerWorkspaceDir(controller), 'de-thi', 'de-thi.pdf'), 'utf8')).toBe(
        'noi dung de thi',
      );
    } finally {
      controller.quit();
    }
  });

  it('quit() disconnects cleanly and does not throw when called twice', async () => {
    nextJoinReply = { type: 'ack', ack: {} };
    const controller = new SessionController({ backendUrl: baseUrl, workspaceRoot: tmpWorkspaceRoot() });
    controller.join({ studentId: 'SV20120001', sessionCode: 'ABC123' });
    await waitForState(controller, (s) => s.joinPhase === 'joined');

    expect(() => {
      controller.quit();
      controller.quit();
    }).not.toThrow();
  });
});

/**
 * "Thu lại" - spec
 * docs/superpowers/specs/2026-09-11-exam-collection-phase-design.md §6.
 *
 * Ack được phát bằng `socket.timeout().emitWithAck()` từ phía server, y
 * như `RecollectService` làm thật: server đếm ACK chứ không đếm emit, nên
 * một test tự gọi callback bằng tay sẽ không kiểm được đúng thứ đang lo.
 */
describe('SessionController - exam:recollect', () => {
  /**
   * Đưa agent vào đúng trạng thái mà "Thu lại" nhắm tới: đã hết giờ, đã
   * nộp, nhưng THIẾU một file - nên thư mục làm bài vẫn còn (handleFinalize
   * chỉ xoá nó khi mọi file đã vào). Một em nộp đủ thì không nằm trong tập
   * đích của server, nên trạng thái đó không phải cái cần dựng ở đây.
   */
  async function joinThenFinalizeWithOneFileMissing(): Promise<{
    controller: SessionController;
    socket: ServerSocket;
    workspaceDir: string;
  }> {
    nextJoinReply = {
      type: 'ack',
      ack: {
        requiredFiles: ['Cau1.docx', 'Cau2.docx'],
        requiredDeliverables: [
          { id: 'd1', requiredFilename: 'Cau1.docx', deliverableType: 'document' },
          { id: 'd2', requiredFilename: 'Cau2.docx', deliverableType: 'document' },
        ],
      },
    };
    const controller = new SessionController({ backendUrl: baseUrl, workspaceRoot: tmpWorkspaceRoot() });
    controller.join({ studentId: 'SV20120001', sessionCode: 'ABC123' });
    await waitForState(controller, (s) => s.joinPhase === 'joined' && s.requiredFiles.length === 2);

    const workspaceDir = controllerWorkspaceDir(controller);
    fs.writeFileSync(path.join(workspaceDir, 'Cau1.docx'), 'cau 1');
    fs.rmSync(path.join(workspaceDir, 'Cau2.docx'));

    const socket = [...ns.sockets.values()][ns.sockets.size - 1];
    socket.emit('exam:finalize', { examSessionId: 'exam-1', reason: 'scheduled' });
    const state = await waitForState(controller, (s) => s.submission.summary !== null);

    expect(state.submission.summary?.uploaded).toBe(1);
    expect(state.submission.summary?.missing).toBe(1);
    expect(fs.existsSync(workspaceDir)).toBe(true);
    expect(state.examEnded).toBe(true);
    return { controller, socket, workspaceDir };
  }

  it('nộp lại MỌI file bắt buộc, kể cả file đã nộp được lần trước', async () => {
    // Agent gửi lại tất cả chứ không cố đoán server còn thiếu gì: bản ghi
    // submission là upsert theo (phiên, deliverable, MSSV), nên nộp lại
    // file cũ chỉ ghi đè đúng bằng chính nó - còn để agent tự suy ra "tôi
    // thiếu gì" là dựng một bản sao thứ hai của sự thật mà server đã có.
    const { controller, socket, workspaceDir } = await joinThenFinalizeWithOneFileMissing();
    fs.writeFileSync(path.join(workspaceDir, 'Cau2.docx'), 'cau 2');
    uploadedBodies = [];

    await socket.timeout(2000).emitWithAck('exam:recollect', { examSessionId: 'exam-1' });
    await waitFor(() => uploadedBodies.length === 2, 5000);

    expect(uploadedBodies.map((b) => b.toString('utf8'))).toEqual(['cau 1', 'cau 2']);
    controller.quit();
  }, 15_000);

  it('ack để server đếm được là đã với tới máy này', async () => {
    const { controller, socket } = await joinThenFinalizeWithOneFileMissing();

    const ack = await socket.timeout(2000).emitWithAck('exam:recollect', { examSessionId: 'exam-1' });

    expect(ack).toEqual({ ok: true });
    controller.quit();
  }, 15_000);

  it('KHÔNG đụng tới examEnded', async () => {
    // `examEnded` là thứ chặn agent gửi lại `agent:join` sau khi phiên
    // đóng. Đặt lại nó ở đây sẽ làm màn hình của sinh viên tụt từ "đã
    // nộp" về màn hình join/lỗi - đúng con bug mà guard đó sinh ra để
    // chặn (xem ca "does not re-attempt agent:join" ở trên).
    const { controller, socket } = await joinThenFinalizeWithOneFileMissing();

    await socket.timeout(2000).emitWithAck('exam:recollect', { examSessionId: 'exam-1' });

    expect(controller.getState().examEnded).toBe(true);
    expect(controller.getState().joinPhase).toBe('joined');
    controller.quit();
  }, 15_000);

  it('ack về TRƯỚC khi upload xong, không chờ file bay hết', async () => {
    // Đây là lý do ack nằm ở dòng đầu handler chứ không ở cuối. Server
    // chỉ chờ 3 giây; một em có file 50MB trên mạng phòng máy đang tải
    // nặng sẽ bị báo unreachable nếu agent chờ upload xong mới trả lời -
    // và giảng viên sẽ đi tìm một cái máy vẫn đang làm việc bình thường.
    const { controller, socket, workspaceDir } = await joinThenFinalizeWithOneFileMissing();
    fs.writeFileSync(path.join(workspaceDir, 'Cau2.docx'), 'cau 2');
    uploadedBodies = [];
    storagePutDelayMs = 1500;

    // Hạn ack 500ms, ngắn hơn hẳn một lượt upload: nếu handler chờ upload
    // thì emitWithAck ném timeout và test đỏ ngay ở dòng này.
    const ack = await socket.timeout(500).emitWithAck('exam:recollect', { examSessionId: 'exam-1' });

    expect(ack).toEqual({ ok: true });
    // Và upload vẫn thật sự chạy tới cùng sau đó - ack sớm không phải là
    // ack thay cho việc nộp bài.
    await waitFor(() => uploadedBodies.length === 2, 10_000);
    controller.quit();
  }, 20_000);

  it('vẫn ack dù upload thất bại', async () => {
    // Ack nghĩa là "tôi còn sống và đã nhận lệnh", KHÔNG phải "đã nộp
    // xong". Nuốt ack khi upload lỗi sẽ báo máy đó unreachable, và giảng
    // viên sẽ đi tìm một cái máy đã tắt - trong khi nó đang ở ngay đó,
    // báo lỗi trên màn hình, và xử lý tay được.
    const { controller, socket, workspaceDir } = await joinThenFinalizeWithOneFileMissing();
    fs.writeFileSync(path.join(workspaceDir, 'Cau2.docx'), 'cau 2');
    storagePutShouldFail = true;

    const ack = await socket.timeout(2000).emitWithAck('exam:recollect', { examSessionId: 'exam-1' });

    expect(ack).toEqual({ ok: true });
    // Và lỗi không bị chôn: nó phải hiện ra ở đâu đó sinh viên đọc được.
    await waitFor(() => controller.getState().submission.summary?.failed === 2, 5000);
    controller.quit();
  }, 15_000);
});

/**
 * Thư mục làm bài chỉ bị xoá khi server xác nhận file nén đạt (spec
 * 2026-12-01-workspace-cleanup-after-archive-verdict §7). Mọi ca dùng một
 * deliverable .zip thật, có file bên trong để việc đóng gói thành công.
 */
describe('SessionController - xoá thư mục sau kết luận kiểm file nén', () => {
  async function joinWithZipAndWork(
    options: { archiveVerdictTimeoutMs?: number; archiveVerdictPollMs?: number } = {},
  ) {
    nextJoinReply = {
      type: 'ack',
      ack: {
        requiredFiles: ['Bai.zip'],
        requiredDeliverables: [
          { id: 'd-zip', requiredFilename: 'Bai.zip', deliverableType: 'code_project' },
        ],
      },
    };
    const controller = new SessionController({
      backendUrl: baseUrl,
      workspaceRoot: tmpWorkspaceRoot(),
      archiveVerdictPollMs: 10,
      archiveVerdictTimeoutMs: 5_000,
      ...options,
    });
    controller.join({ studentId: 'SV20120001', sessionCode: 'ABC123' });
    await waitForState(controller, (s) => s.joinPhase === 'joined' && s.requiredFiles.length > 0);

    const workspaceDir = controllerWorkspaceDir(controller);
    const stemDir = path.join(workspaceDir, 'Bai');
    fs.mkdirSync(stemDir, { recursive: true });
    fs.writeFileSync(path.join(stemDir, 'Main.java'), 'class Main {}');

    const socket = [...ns.sockets.values()][ns.sockets.size - 1];
    return { controller, socket, workspaceDir };
  }

  it('passed: server xác nhận file nén đạt thì thư mục làm bài bị xoá', async () => {
    const { controller, socket, workspaceDir } = await joinWithZipAndWork();

    socket.emit('exam:finalize', { examSessionId: 'exam-1', reason: 'manual' });

    await waitFor(() => !fs.existsSync(workspaceDir), 5000);
    expect(uploadedBodies).toHaveLength(1);
    expect(controller.getState().log.some((l) => l.message.includes('dọn thư mục làm bài'))).toBe(true);
    controller.quit();
  }, 15_000);

  it('failed: file nén thiếu file bắt buộc thì giữ thư mục và báo tên file còn thiếu', async () => {
    archiveVerdictFor = () => ({ archiveCheckStatus: 'failed', archiveMissingEntries: ['Main.java'] });
    const { controller, socket, workspaceDir } = await joinWithZipAndWork();

    socket.emit('exam:finalize', { examSessionId: 'exam-1', reason: 'manual' });

    const state = await waitForState(controller, (s) =>
      s.log.some((l) => l.message.startsWith('Bài nộp chưa đạt kiểm tra')),
    );
    expect(fs.existsSync(workspaceDir)).toBe(true);
    expect(state.log.some((l) => l.message.includes('Giữ thư mục làm bài'))).toBe(true);
    expect(state.log.some((l) => l.message.includes('Main.java'))).toBe(true);
    controller.quit();
  }, 15_000);

  it('hết giờ mà vẫn chưa có kết luận thì giữ thư mục', async () => {
    archiveVerdictFor = () => ({ archiveCheckStatus: 'pending', archiveMissingEntries: null });
    const { controller, socket, workspaceDir } = await joinWithZipAndWork({ archiveVerdictTimeoutMs: 150 });

    socket.emit('exam:finalize', { examSessionId: 'exam-1', reason: 'manual' });

    const state = await waitForState(controller, (s) =>
      s.log.some((l) => l.message.startsWith('Bài nộp chưa đạt kiểm tra')),
    );
    expect(fs.existsSync(workspaceDir)).toBe(true);
    expect(state.log.some((l) => l.message.includes('hết thời gian chờ'))).toBe(true);
    expect(archiveStatusRequestCount).toBeGreaterThan(1); // đã hỏi lại nhiều lần, không chỉ một lần
    controller.quit();
  }, 15_000);

  it('Thu lại gửi trong lúc đang chờ kết luận không bị bỏ qua', async () => {
    // Kết luận chỉ passed sau khi lượt "Thu lại" đã nộp xong (2 lần upload).
    // Lượt đầu phải đang chờ khi lệnh "Thu lại" tới, và lệnh đó không được
    // bị nuốt bởi cờ `finalizing` (cờ này chỉ giữ trong lúc upload).
    archiveVerdictFor = () =>
      uploadedBodies.length >= 2
        ? { archiveCheckStatus: 'passed', archiveMissingEntries: [] }
        : { archiveCheckStatus: 'pending', archiveMissingEntries: null };
    const { controller, socket, workspaceDir } = await joinWithZipAndWork();

    socket.emit('exam:finalize', { examSessionId: 'exam-1', reason: 'manual' });
    await waitFor(() => archiveStatusRequestCount >= 1, 5000);
    expect(controller.getState().submission.summary?.uploaded).toBe(1);

    await socket.timeout(2000).emitWithAck('exam:recollect', { examSessionId: 'exam-1' });

    await waitFor(() => !fs.existsSync(workspaceDir), 5000);
    expect(uploadedBodies).toHaveLength(2);
    expect(controller.getState().log.some((l) => l.message.includes('bỏ qua lệnh thu lại'))).toBe(false);
    controller.quit();
  }, 15_000);

  it('chặn kết luận cũ xoá thư mục của lượt mới', async () => {
    // Lượt đầu hỏi kết luận và bị giữ ở server (chưa trả lời). Trong lúc đó
    // "Thu lại" bắt đầu lượt mới và nộp xong. Khi kết luận cũ (passed) mới
    // đến, lượt đầu phải tự dừng và KHÔNG được xoá thư mục mà lượt mới dùng.
    let release!: () => void;
    holdNextArchiveStatus = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { controller, socket, workspaceDir } = await joinWithZipAndWork();

    socket.emit('exam:finalize', { examSessionId: 'exam-1', reason: 'manual' });
    await waitFor(() => archiveStatusRequestCount === 1, 5000); // lượt đầu đang bị giữ
    await socket.timeout(2000).emitWithAck('exam:recollect', { examSessionId: 'exam-1' });
    await waitFor(() => uploadedBodies.length === 2, 5000); // lượt mới đã nộp xong

    release(); // kết luận cũ đến bây giờ
    await waitFor(
      () => controller.getState().log.some((l) => l.message.includes('Có lượt nộp mới hơn')),
      5000,
    );
    await waitFor(() => !fs.existsSync(workspaceDir), 5000);

    // Chỉ lượt mới được dọn thư mục, đúng một lần.
    const removals = controller.getState().log.filter((l) => l.message.includes('dọn thư mục làm bài'));
    expect(removals).toHaveLength(1);
    controller.quit();
  }, 15_000);
});

/**
 * Nhóm 2 và 4 (spec 2026-12-02-pack-blocklist-and-empty-file §5): file rỗng
 * không được tính là đã nộp, và blocklist thư mục không làm mất mã nguồn của
 * sinh viên. Mỗi ca chạy qua socket thật, như các describe trên.
 */
describe('SessionController - file rỗng và blocklist (nhóm 2 và 4)', () => {
  interface JoinDeliverable {
    id: string;
    requiredFilename: string;
    deliverableType: string;
    entries?: string[];
  }

  async function joinWith(requiredDeliverables: JoinDeliverable[]) {
    nextJoinReply = {
      type: 'ack',
      ack: {
        requiredFiles: requiredDeliverables.map((d) => d.requiredFilename),
        requiredDeliverables,
      },
    };
    const controller = new SessionController({
      backendUrl: baseUrl,
      workspaceRoot: tmpWorkspaceRoot(),
      archiveVerdictPollMs: 10,
      archiveVerdictTimeoutMs: 5_000,
    });
    controller.join({ studentId: 'SV20120001', sessionCode: 'ABC123' });
    await waitForState(controller, (s) => s.joinPhase === 'joined' && s.requiredFiles.length > 0);

    const socket = [...ns.sockets.values()][ns.sockets.size - 1];
    return { controller, socket, workspaceDir: controllerWorkspaceDir(controller) };
  }

  it('file lẻ rỗng: không upload, thư mục còn, báo file chưa nộp kèm tên file', async () => {
    const { controller, socket, workspaceDir } = await joinWith([
      { id: 'd-doc', requiredFilename: 'Cau1.docx', deliverableType: 'docx' },
    ]);
    const notifications: { title: string; body: string }[] = [];
    controller.on('notify', (n) => notifications.push(n));

    socket.emit('exam:finalize', { examSessionId: 'exam-1', reason: 'manual' });

    await waitFor(
      () => notifications.some((n) => n.title === 'Còn file chưa nộp được'),
      5000,
    );
    expect(uploadedBodies).toHaveLength(0);
    expect(controller.getState().submission.summary?.missing).toBe(1);
    expect(fs.existsSync(path.join(workspaceDir, 'Cau1.docx'))).toBe(true);
    expect(controller.getState().log.some((l) => l.message.includes('[THIẾU] Cau1.docx'))).toBe(true);
    const straggler = notifications.find((n) => n.title === 'Còn file chưa nộp được');
    expect(straggler?.body).toContain('Cau1.docx');
    controller.quit();
  }, 15_000);

  it('zip: mã trong thư mục tên trùng đầu ra build vẫn vào gói, file đã biên dịch thì không', async () => {
    const { controller, socket, workspaceDir } = await joinWith([
      { id: 'd-zip', requiredFilename: 'Bai.zip', deliverableType: 'code_project' },
    ]);
    const stemDir = path.join(workspaceDir, 'Bai');
    fs.mkdirSync(path.join(stemDir, 'src', 'build'), { recursive: true });
    fs.mkdirSync(path.join(stemDir, 'bin'), { recursive: true });
    fs.writeFileSync(path.join(stemDir, 'src', 'build', 'Util.java'), 'class Util {}');
    fs.writeFileSync(path.join(stemDir, 'bin', 'Main.class'), 'BINARY');
    fs.writeFileSync(path.join(stemDir, 'Main.java'), 'class Main {}');

    socket.emit('exam:finalize', { examSessionId: 'exam-1', reason: 'manual' });
    await waitFor(() => uploadedBodies.length === 1, 5000);

    const zip = await JSZip.loadAsync(uploadedBodies[0]!);
    const names = Object.keys(zip.files).filter((n) => !zip.files[n]!.dir).sort();
    expect(names).toEqual(['Main.java', 'src/build/Util.java']);

    const log = controller.getState().log.map((l) => l.message);
    expect(log.some((m) => m.includes('Bai.zip: Bỏ qua 1 file nhị phân'))).toBe(true);
    // Log chỉ có tên và số lượng, không có nội dung file (spec §2.3).
    expect(log.some((m) => m.includes('class Main {}'))).toBe(false);
    controller.quit();
  }, 15_000);

  it('tên khai báo mà file rỗng: không vào gói, server báo failed, thư mục còn và báo tên file thiếu', async () => {
    archiveVerdictFor = () => ({ archiveCheckStatus: 'failed', archiveMissingEntries: ['Main.java'] });
    const { controller, socket, workspaceDir } = await joinWith([
      {
        id: 'd-zip',
        requiredFilename: 'Bai.zip',
        deliverableType: 'code_project',
        entries: ['Main.java'],
      },
    ]);
    const stemDir = path.join(workspaceDir, 'Bai');
    expect(fs.existsSync(path.join(stemDir, 'Main.java'))).toBe(true); // join tạo sẵn file rỗng
    fs.writeFileSync(path.join(stemDir, 'Util.java'), 'class Util {}');

    socket.emit('exam:finalize', { examSessionId: 'exam-1', reason: 'manual' });
    await waitFor(() => uploadedBodies.length === 1, 5000);

    const zip = await JSZip.loadAsync(uploadedBodies[0]!);
    const names = Object.keys(zip.files).filter((n) => !zip.files[n]!.dir).sort();
    expect(names).toEqual(['Util.java']);

    const state = await waitForState(controller, (s) =>
      s.log.some((l) => l.message.startsWith('Bài nộp chưa đạt kiểm tra')),
    );
    expect(fs.existsSync(workspaceDir)).toBe(true);
    expect(state.log.some((l) => l.message.includes('Giữ thư mục làm bài') && l.message.includes('Main.java'))).toBe(true);
    controller.quit();
  }, 15_000);
});

/** Recovers the same workspaceDir SessionController computed internally
 *  (`<workspaceRoot>/exam-workspace/<studentId>/`), from its own state,
 *  for the one test that needs to plant a file before finalize. */
function controllerWorkspaceDir(controller: SessionController): string {
  const state = controller.getState();
  // requiredFiles[].filename is relative; the log line "Đã tạo N file...
  // Thư mục: <dir>" is the only place the resolved dir is surfaced.
  const entry = state.log.find((l) => l.message.includes('Thư mục:'));
  if (!entry) {
    throw new Error('workspace dir not yet known - join has not completed');
  }
  return entry.message.split('Thư mục:')[1].trim();
}
