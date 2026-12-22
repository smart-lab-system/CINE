/**
 * The Electron app's orchestration core - `cli.ts`'s `main()` body, ported
 * to a class that pushes state instead of printing lines, and takes
 * commands instead of reading a terminal. Design spec §7/§8.2.
 *
 * Deliberately has no `electron` import anywhere in this file: it only
 * knows sockets and the filesystem, so it can be unit-tested exactly like
 * `snapshot.test.ts` - spin up a real (tiny) socket.io server, drive a
 * real client against it, assert on the `state` events that come out.
 * `electron/main/index.ts` is the only place that imports both this file
 * and `electron` - it wires `state`/`notify` events to a `BrowserWindow`
 * and native `Notification`s.
 *
 * One instance per app run - this app manages exactly one student's
 * session on one machine, never several.
 */

import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { io, Socket } from 'socket.io-client';
import type {
  AgentJoinAck,
  AgentJoinError,
  AgentJoinErrorCode,
  AgentJoinPayload,
  RecollectAck,
} from './agent-contract';
import { sendAccessRequest, type AccessErrorCode } from './access-request';
import { restoreBackup, startSnapshotLoop } from './backup';
import { downloadMaterials, writeInstructions } from './exam-materials';
import { ARCHIVE_VERDICT_POLL_MS, ARCHIVE_VERDICT_TIMEOUT_MS } from './archive-verdict';
import { packSubmissionArchives } from './pack-submission-archive';
import {
  formatSummary,
  uploadAllDeliverables,
  waitForArchiveVerdicts,
  type ExamFinalizePayload,
  type RequiredDeliverable,
  type UploadSummary,
} from './submission-uploader';
import { decideWorkspaceRemoval, type ArchiveDeliverableOutcome } from './workspace-cleanup';
import {
  archiveKindOf,
  createSubmissionFiles,
  isSafeForPathSegment,
  makeWorkspaceReader,
  WORKSPACE_DIRNAME,
} from './workspace-files';

// ---------------------------------------------------------------------------
// State shape pushed to the renderer
// ---------------------------------------------------------------------------

export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'disconnected' | 'connect_error';

/**
 * One value per screen in the design spec's §4 flow table, plus
 * `connect_error` for §2 non-goals' "the one failure mode with no channel
 * to notify the teacher through" (mockup group 1b).
 */
export type JoinPhase =
  | 'form' // state a
  | 'joining' // state b
  | 'joined' // state c
  | 'error' // state d
  | 'rate_limited' // state d2
  | 'session_not_active' // state e
  | 'access_request_form' // state f
  | 'access_request_pending' // state g
  | 'connect_error'; // group 1b

/** A couple of purely client-side outcomes the wire contract has no code
 *  for, alongside the real `AgentJoinErrorCode`s. */
export type UiErrorCode = AgentJoinErrorCode | 'ACCESS_DENIED' | 'ACCESS_REQUEST_FAILED';

export interface JoinErrorState {
  code: UiErrorCode;
  message: string;
  /** Only set when code is RATE_LIMITED - an absolute timestamp (ISO), not
   *  a duration, so the renderer's own countdown stays correct even if it
   *  misses a tick; never re-derived from a re-push of this same state. */
  retryUntil?: string;
}

export interface RequiredFileStatus {
  filename: string;
  created: boolean;
  /** Khớp `CreateSubmissionFilesResult['files'][number].note` ở
   *  `workspace-files.ts` - khai RIÊNG, không import, nên phải thêm trường
   *  này ở CẢ HAI chỗ. Thiếu một bên thì TypeScript vẫn biên dịch qua (hai
   *  interface cùng hình dạng thừa), nhưng `note` bị rớt lặng lẽ ở chỗ gán
   *  `this.patch({ requiredFiles: created.files })` - `DetailView.tsx` đọc
   *  theo interface hẹp hơn và không bao giờ thấy nó. */
  note?: string;
}

export interface BackupState {
  available: boolean;
  status: 'idle' | 'restoring' | 'restored' | 'nothing-to-restore' | 'failed';
  restoredCount: number;
  skippedCount: number;
  lastSnapshotAt: string | null;
  lastSnapshotFailed: boolean;
}

export interface MaterialsState {
  count: number;
  releaseAt: string | null;
  status: 'idle' | 'pending' | 'downloaded' | 'not-yet' | 'none' | 'failed';
  downloadedFileNames: string[];
}

export interface SubmissionState {
  finalizing: boolean;
  summary: UploadSummary | null;
}

export interface LogEntry {
  at: string;
  message: string;
}

export interface AgentState {
  connection: ConnectionStatus;
  joinPhase: JoinPhase;
  joinError: JoinErrorState | null;
  studentId: string | null;
  sessionCode: string | null;
  studentName: string | null;
  sessionName: string | null;
  endTime: string | null;
  confirmedAt: string | null;
  requiredFiles: RequiredFileStatus[];
  backup: BackupState;
  materials: MaterialsState;
  submission: SubmissionState;
  log: LogEntry[];
  /**
   * True from the moment `exam:finalize` is first received, forever -
   * regardless of whether the upload itself succeeds. Once the server has
   * closed the session, nothing this client does can reopen it, and a
   * later reconnect (network blip, laptop sleep, a dev-server restart)
   * must not try `agent:join` again: the server would reject it with
   * SESSION_NOT_ACTIVE now that the session is 'completed', and treating
   * that like any other join error would regress the UI from "already
   * submitted" back to a join/error screen - see connectSocket's
   * `on('connect')` and handleJoinError's own `examEnded` guards.
   */
  examEnded: boolean;
}

export interface NotifyEvent {
  title: string;
  body: string;
}

/** Phiên vừa xác nhận qua `agent:join:ack`. Hub LAN dùng để bật theo dõi extension. */
export interface ExamBoundEvent {
  examSessionId: string;
  sessionCode: string;
  studentId: string;
}

// A capped log, not an unbounded one - this process is meant to run for a
// whole exam sitting.
const MAX_LOG_ENTRIES = 200;

function initialState(): AgentState {
  return {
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
  };
}

/** Same non-object guard the gateway itself uses on the way in - applied
 *  here on the way back, since a malformed or hostile server response is
 *  just as untrustworthy as a malformed client request. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface SessionControllerOptions {
  backendUrl: string;
  /** Where `exam-workspace/<studentId>/` is created. Injected rather than
   *  read from `process.cwd()` (what `cli.ts` used) - that has no stable
   *  meaning for a packaged Electron app, and injecting it here is what
   *  keeps this class testable without Electron: a test passes a tmp dir,
   *  `electron/main/index.ts` passes `app.getPath('documents')`. */
  workspaceRoot: string;
  /** Chỉ test ghi đè. Mặc định 15 phút (đã duyệt). */
  archiveVerdictTimeoutMs?: number;
  /** Chỉ test ghi đè. Mặc định 5 giây. */
  archiveVerdictPollMs?: number;
  /**
   * Định danh máy gửi kèm `agent:join`. Electron đọc machine-id + MAC;
   * test có thể bỏ qua, khi đó chỉ gửi hostname như trước.
   */
  resolveMachineIdentity?: () => Promise<{
    machineId?: string;
    machineName?: string;
    macAddress?: string;
  }>;
}

/**
 * Emits these events - documented here rather than as overloaded
 * `on()` signatures (which would need unsafe class/interface declaration
 * merging) since `EventEmitter` itself is already untyped:
 *   - `'state'`         - `(state: {@link AgentState}) => void`, on every
 *     state change.
 *   - `'notify'`        - `(notification: {@link NotifyEvent}) => void`,
 *     for the moments `electron/main` should fire a native `Notification`.
 *   - `'exam-bound'`    - `(event: {@link ExamBoundEvent}) => void`, after
 *     a join ack names the exam. The lab hub uses it to attach extension
 *     monitoring. Re-fired on reconnect ack; the hub ignores the same id.
 *   - `'open-workspace'` - `(workspaceDir: string) => void`, fired once,
 *     right after the FIRST successful join creates the workspace folder -
 *     `electron/main` opens it in the OS file manager so the student never
 *     has to go looking for it themselves (CLAUDE.md's "don't push work
 *     onto anyone the system can resolve itself"). Deliberately not
 *     re-fired on a reconnect's repeat `agent:join:ack` (see
 *     `doHandleJoinAck`'s `isFirstJoin`) - the folder is already open by
 *     then, and popping a second Explorer window on every network blip
 *     would be the opposite of "stay out of the way".
 */
export class SessionController extends EventEmitter {
  private readonly backendUrl: string;
  private readonly workspaceRoot: string;
  private state: AgentState = initialState();

  private socket: Socket | null = null;
  private hasJoinedOnce = false;
  private shuttingDown = false;
  private finalizing = false;
  private stopSnapshots: (() => void) | null = null;
  /** Hẹn xin đề đúng `materialsReleaseAt`. Vào sớm thì lúc vào chưa có đề. */
  private materialsReleaseTimer: ReturnType<typeof setTimeout> | null = null;

  // Set once a join() attempt has passed local validation - reused by
  // reconnects and by the access-request/grant flow's re-join, exactly
  // like cli.ts's closed-over `payload`.
  private lastJoinPayload: AgentJoinPayload | null = null;
  private examSessionId: string | null = null;
  private requiredDeliverables: RequiredDeliverable[] = [];
  private workspaceDir: string | null = null;
  private readonly archiveVerdictTimeoutMs: number;
  private readonly archiveVerdictPollMs: number;
  private readonly resolveMachineIdentity: () => Promise<{
    machineId?: string;
    machineName?: string;
    macAddress?: string;
  }>;
  /** Tăng mỗi lần `collectAll` bắt đầu. Lượt cũ đang chờ kết luận so với
   *  giá trị này trước khi xoá thư mục (xem `settleWorkspace`). */
  private collectGeneration = 0;

  constructor(options: SessionControllerOptions) {
    super();
    this.backendUrl = options.backendUrl;
    this.workspaceRoot = options.workspaceRoot;
    this.archiveVerdictTimeoutMs = options.archiveVerdictTimeoutMs ?? ARCHIVE_VERDICT_TIMEOUT_MS;
    this.resolveMachineIdentity =
      options.resolveMachineIdentity ??
      (async () => ({ machineName: machineName() }));
    this.archiveVerdictPollMs = options.archiveVerdictPollMs ?? ARCHIVE_VERDICT_POLL_MS;
    // Without this, the renderer's join form never appears: main.ts's
    // `webContents.on('did-finish-load', ...)` only replays a state if
    // `latestState` is already set, which only happens once this class
    // has emitted 'state' at least once - and nothing did that until the
    // student called join(), which they cannot do on a window with no
    // form rendered yet. A blank window forever, on every fresh launch -
    // missed by every automated check here (they all call join()
    // immediately) and by the "process stayed alive" smoke test, since
    // neither one looks at what actually rendered.
    //
    // queueMicrotask, not a synchronous emit: a listener attached right
    // after `new SessionController(...)` (main.ts's `c.on('state', ...)`
    // does exactly this, synchronously, in the same tick) would miss a
    // synchronous emit fired from inside the constructor it's still
    // returning from. Deferring to the next microtask guarantees that
    // listener is already registered by the time this fires.
    queueMicrotask(() => {
      this.emit('state', this.state);
    });
  }

  getState(): AgentState {
    return this.state;
  }

  // -------------------------------------------------------------------
  // Commands (renderer -> main -> here)
  // -------------------------------------------------------------------

  /**
   * Submits the join form (state a's "Xác nhận vào thi", state d/d2/e's
   * "Thử lại"/"Quay lại", and the manual retry in group 1b - all four are
   * the same action: try to join with whatever is in the two fields now).
   */
  /**
   * Từ chối join trước khi gửi `agent:join` (MSSV không có trong danh mục).
   * Cùng màn lỗi với join thất bại, để sinh viên sửa và thử lại.
   */
  failLocalJoin(message: string): void {
    this.setJoinError('INVALID_INPUT', message);
  }

  join(payload: { studentId: string; sessionCode: string }): void {
    if (!isSafeForPathSegment(payload.studentId)) {
      this.setJoinError('INVALID_INPUT', 'Mã số sinh viên chứa ký tự không hợp lệ.');
      return;
    }

    this.patch({
      studentId: payload.studentId,
      sessionCode: payload.sessionCode,
      joinError: null,
    });
    void this.beginJoin(payload);
  }

  private async beginJoin(payload: { studentId: string; sessionCode: string }): Promise<void> {
    let identity: { machineId?: string; machineName?: string; macAddress?: string } = {};
    try {
      identity = await this.resolveMachineIdentity();
    } catch (error) {
      this.log(`Không đọc được định danh máy: ${describeError(error)}`);
    }

    this.lastJoinPayload = {
      studentId: payload.studentId,
      sessionCode: payload.sessionCode,
      machineName: identity.machineName?.trim() || machineName(),
      machineId: identity.machineId?.trim() || undefined,
      macAddress: identity.macAddress?.trim() || undefined,
    };
    this.workspaceDir = path.resolve(this.workspaceRoot, WORKSPACE_DIRNAME, payload.studentId);

    if (!this.socket) {
      this.connectSocket();
      return;
    }
    if (this.socket.connected) {
      this.emitJoin();
    } else {
      // Mid-reconnect (or the manual retry button in group 1b) - force an
      // immediate attempt instead of waiting for socket.io's own backoff
      // timer. The 'connect' handler re-emits agent:join once it lands.
      this.socket.connect();
    }
  }

  sendAccessRequest(payload: { reason: string }): void {
    if (
      this.state.joinPhase !== 'access_request_form' &&
      !(this.state.joinPhase === 'joining' && this.state.joinError?.code === 'OUTSIDE_ROOM_APPROVAL_REQUIRED')
    ) return;
    if (!this.socket || !this.state.studentId || !this.state.sessionCode) {
      this.setJoinError('ACCESS_REQUEST_FAILED', 'Chưa có phiên kết nối để gửi yêu cầu.');
      return;
    }
    const studentId = this.state.studentId;
    const sessionCode = this.state.sessionCode;
    this.setJoinPhase('access_request_pending');

    void sendAccessRequest(this.socket, {
      sessionCode,
      studentId,
      reason: payload.reason,
    })
      .then((ack) => {
        if (ack.ok) {
          this.log('Đã gửi yêu cầu, đang chờ giảng viên duyệt.');
          return;
        }
        if (ack.code === 'ALREADY_ENROLLED') {
          this.log('Bạn đã có trong danh sách. Đang thử vào thi lại...');
          this.setJoinPhase('joining');
          this.emitJoin();
          return;
        }
        this.setJoinError('ACCESS_REQUEST_FAILED', describeAccessError(ack.code, ack.message));
      })
      .catch((error: unknown) => {
        this.setJoinError('ACCESS_REQUEST_FAILED', describeError(error));
      });
  }

  /**
   * Cleans up this controller's own resources (snapshot timer, socket).
   * Does NOT call `process.exit`/`app.quit` - that is `electron/main`'s
   * call, made after this resolves cleanly, same separation `cli.ts`'s
   * own `shutdown()` had between socket teardown and `process.exit`.
   */
  quit(): void {
    if (this.shuttingDown) {
      return;
    }
    this.shuttingDown = true;
    this.stopSnapshots?.();
    this.stopSnapshots = null;
    this.clearMaterialsRelease();
    this.socket?.removeAllListeners();
    this.socket?.disconnect();
  }

  // -------------------------------------------------------------------
  // Socket wiring
  // -------------------------------------------------------------------

  private connectSocket(): void {
    this.patch({ connection: 'connecting' });
    // No cookie/JWT - agents are public/unauthenticated by design, unlike
    // the teacher lobby (which authenticates via a Bearer token in handshake.auth).
    const socket = io(`${this.backendUrl}/exam-live`, { reconnection: true });
    this.socket = socket;

    socket.on('connect', () => {
      this.patch({ connection: 'connected' });
      if (this.state.examEnded) {
        // The exam is already over for this student (exam:finalize was
        // already received at least once) - re-emitting agent:join here
        // would only get rejected with SESSION_NOT_ACTIVE now that the
        // session itself is 'completed' server-side, which would wrongly
        // regress the UI from "already submitted" back to an error/join
        // screen. Nothing left to authenticate once the exam has ended,
        // successfully uploaded or not.
        this.log('Kết nối lại sau khi bài thi đã kết thúc - không gửi lại yêu cầu vào thi.');
        return;
      }
      this.emitJoin();
    });

    socket.on('connect_error', (error: Error) => {
      this.patch({ connection: 'connect_error' });
      if (!this.hasJoinedOnce) {
        // Group 1b - the one failure mode with no channel to notify the
        // teacher through, because the channel itself is what is down.
        this.setJoinPhase('connect_error');
      }
      this.log(`Không kết nối được: ${error.message}. Đang thử lại...`);
    });

    socket.on('disconnect', (reason: string) => {
      this.patch({ connection: 'disconnected' });
      // "...Đang thử kết nối lại" would be a lie once the exam has ended:
      // the transport may still reconnect, but connect's own examEnded
      // guard above means nothing more actually happens when it does.
      if (!this.shuttingDown && this.hasJoinedOnce && !this.state.examEnded) {
        this.notify('Mất kết nối', `Mất kết nối tới máy chủ (${reason}). Đang thử kết nối lại...`);
      }
    });

    socket.on('agent:join:ack', (ack: unknown) => {
      if (!isPlainObject(ack)) {
        this.log('[CẢNH BÁO] Server gửi agent:join:ack không hợp lệ - bỏ qua.');
        return;
      }
      void this.handleJoinAck(ack as unknown as AgentJoinAck);
    });

    socket.on('agent:join:error', (error: unknown) => {
      if (!isPlainObject(error)) {
        this.setJoinError('INVALID_INPUT', 'Server phản hồi không hợp lệ.');
        return;
      }
      this.handleJoinError(error as unknown as AgentJoinError);
    });

    socket.on('exam:finalize', (payload: unknown) => {
      if (!isPlainObject(payload)) {
        this.log('[CẢNH BÁO] Server gửi exam:finalize không hợp lệ - bỏ qua.');
        return;
      }
      void this.handleFinalize(payload as unknown as ExamFinalizePayload);
    });

    /**
     * Giảng viên bấm "Thu lại" - nộp lại mọi deliverable bắt buộc.
     *
     * Không đọc payload: nó chỉ chứa `examSessionId`, và socket này đã
     * gắn với đúng một phiên từ lúc `agent:join` - kiểm lại sẽ là so một
     * giá trị với chính nó.
     *
     * Ack NGAY, TRƯỚC mọi guard và trước cả upload. Ack nghĩa là "máy
     * này còn sống và đã nhận lệnh", không phải "đã nộp xong". Server
     * dùng nó để nói cho giảng viên biết máy nào không với tới được, và
     * một máy im lặng vì upload lỗi sẽ bị báo nhầm là đã tắt - trong khi
     * nó đang ở ngay đó, báo lỗi trên màn hình, và xử lý tay được.
     */
    socket.on('exam:recollect', (_payload: unknown, ack?: (result: RecollectAck) => void) => {
      ack?.({ ok: true });
      void this.handleRecollect();
    });

    // No payload to validate - this is purely a "check again" nudge, see
    // handleMaterialsUpdated's own doc comment.
    socket.on('exam:materials-updated', () => {
      void this.handleMaterialsUpdated();
    });

    socket.on('agent:access-granted', () => {
      this.notify('Đã được duyệt', 'Giảng viên đã duyệt yêu cầu. Đang vào phòng thi...');
      this.setJoinPhase('joining');
      this.emitJoin();
    });

    socket.on('agent:access-denied', (body: unknown) => {
      const message =
        isPlainObject(body) && typeof body.message === 'string'
          ? body.message
          : 'Giảng viên đã từ chối yêu cầu.';
      this.setJoinError('ACCESS_DENIED', message);
    });
  }

  private emitJoin(): void {
    if (!this.lastJoinPayload || !this.socket) {
      return;
    }
    this.setJoinPhase('joining');
    this.socket.emit('agent:join', this.lastJoinPayload);
  }

  // -------------------------------------------------------------------
  // agent:join:ack - ordering-sensitive: restore MUST finish before the
  // required files are created (see workspace-files.createSubmissionFiles'
  // own doc comment for why).
  // -------------------------------------------------------------------

  private async handleJoinAck(ack: AgentJoinAck): Promise<void> {
    try {
      await this.doHandleJoinAck(ack);
    } catch (error) {
      // Fired from a socket listener via `void this.handleJoinAck(...)` -
      // an uncaught rejection here has no `.catch` to land in and would
      // crash Electron's main process outright, at the exact moment a
      // student is mid-exam. Reported, not swallowed: the student is
      // already confirmed joined by this point (that patch happens first,
      // synchronously, below), so this can only affect backup/materials/
      // instructions - worth surfacing, never worth taking the app down
      // for.
      this.log(`Lỗi không mong muốn sau khi vào thi: ${describeError(error)}`);
    }
  }

  private async doHandleJoinAck(ack: AgentJoinAck): Promise<void> {
    // Captured before the flag flips: a reconnect replays this same method
    // (server re-acks `agent:join`), and `isFirstJoin` is what keeps
    // 'open-workspace' a one-time thing instead of firing on every blip.
    const isFirstJoin = !this.hasJoinedOnce;
    this.hasJoinedOnce = true;
    const studentId = this.state.studentId ?? '';
    const workspaceDir = this.workspaceDir!;

    this.examSessionId = typeof ack.examSessionId === 'string' ? ack.examSessionId : null;
    this.requiredDeliverables = Array.isArray(ack.requiredDeliverables) ? ack.requiredDeliverables : [];
    const sessionCode = this.state.sessionCode;
    if (this.examSessionId && studentId && sessionCode) {
      this.emit('exam-bound', {
        examSessionId: this.examSessionId,
        sessionCode,
        studentId,
      } satisfies ExamBoundEvent);
    }

    this.patch({
      joinPhase: 'joined',
      joinError: null,
      connection: 'connected',
      studentName: typeof ack.studentName === 'string' ? ack.studentName : null,
      sessionName: typeof ack.sessionName === 'string' ? ack.sessionName : null,
      endTime: typeof ack.endTime === 'string' ? ack.endTime : null,
      confirmedAt: new Date().toISOString(),
      backup: { ...this.state.backup, available: ack.backupAvailable === true },
    });
    this.notify(
      'Đã điểm danh',
      this.state.studentName ? `Xác nhận danh tính: ${this.state.studentName}.` : 'Đã tham gia phiên thi.',
    );

    if (!isFirstJoin) {
      // Kết nối lại - giữ nguyên toàn bộ file đã có trên máy, không đụng
      // tới filesystem. state.requiredFiles already holds the checklist
      // from the real first join and stays exactly as it was.
      this.log('Đã kết nối lại. Giữ nguyên các file đã có trên máy, không tạo lại.');
    } else {
      if (ack.backupAvailable === true) {
        this.patch({ backup: { ...this.state.backup, status: 'restoring' } });
        const outcome = await restoreBackup(this.socket!, workspaceDir);
        if (outcome.status === 'restored') {
          this.patch({
            backup: {
              ...this.state.backup,
              status: 'restored',
              restoredCount: outcome.restored,
              skippedCount: outcome.skipped,
            },
          });
          this.log(`Đã khôi phục ${outcome.restored} file từ bản sao lưu (giữ nguyên ${outcome.skipped} file có sẵn).`);
        } else if (outcome.status === 'failed') {
          this.patch({ backup: { ...this.state.backup, status: 'failed' } });
          this.notify('Không khôi phục được bản sao lưu', 'Bạn vẫn làm bài bình thường - hãy báo giám thị nếu bài làm cũ bị mất.');
        } else {
          this.patch({ backup: { ...this.state.backup, status: 'nothing-to-restore' } });
        }
      }

      // Ưu tiên requiredDeliverables (có entries) để tạo folder stem + file
      // bên trong; fallback requiredFiles nếu ack cũ chỉ gửi tên.
      const deliverableSpecs =
        this.requiredDeliverables.length > 0
          ? this.requiredDeliverables
          : (Array.isArray(ack.requiredFiles) ? ack.requiredFiles : []).map(
              (requiredFilename: string) => ({ requiredFilename }),
            );
      const created = createSubmissionFiles(workspaceDir, deliverableSpecs);
      this.patch({ requiredFiles: created.files });
      this.log(`Đã tạo ${created.createdCount} mục sẵn sàng làm bài. Thư mục: ${workspaceDir}`);
    }
    if (isFirstJoin) {
      // Fired before materials/instructions finish writing, not after -
      // those can take a real amount of time on a slow connection, and the
      // student's own required files already exist right now. The file
      // manager window shows whatever is in the folder at the moment it's
      // opened AND keeps refreshing as more arrives, so there's no benefit
      // to waiting for the rest.
      this.emit('open-workspace', workspaceDir);
    }

    this.clearMaterialsRelease();
    let materialNames: string[] = [];
    const materialCount = typeof ack.examMaterialCount === 'number' ? ack.examMaterialCount : 0;
    const releaseAt = typeof ack.materialsReleaseAt === 'string' ? ack.materialsReleaseAt : '';
    const releaseAtMs = Date.parse(releaseAt);
    if (materialCount > 0) {
      this.patch({
        materials: { ...this.state.materials, count: materialCount, status: 'pending' },
      });
      materialNames = await this.syncMaterials(workspaceDir);
    } else if (Number.isFinite(releaseAtMs) && releaseAtMs > Date.now()) {
      // Vào trước giờ: server cố ý báo count 0 để không phát đề. Xin lại
      // đúng materialsReleaseAt - không thăm dò trước mốc đó.
      this.patch({
        materials: { ...this.state.materials, count: 0, status: 'not-yet', releaseAt },
      });
      this.log(`Đề thi chưa mở - sẽ mở lúc ${releaseAt}.`);
      this.armMaterialsRelease(releaseAt);
    }

    await writeInstructions(workspaceDir, {
      sessionName: this.state.sessionName ?? '(không rõ)',
      studentName: this.state.studentName,
      studentId,
      endTime: this.state.endTime ?? '(không rõ)',
      requiredDeliverables: this.instructionsDeliverables(),
      materialFileNames: materialNames,
    });

    if (!this.stopSnapshots) {
      this.stopSnapshots = startSnapshotLoop(this.socket!, workspaceDir, (result) => {
        if (result === 'failed') {
          this.patch({ backup: { ...this.state.backup, lastSnapshotFailed: true } });
          return;
        }
        if (result === 'uploaded') {
          this.patch({
            backup: { ...this.state.backup, lastSnapshotAt: new Date().toISOString(), lastSnapshotFailed: false },
          });
        }
        // 'empty' (nothing written yet) leaves lastSnapshotAt/lastSnapshotFailed
        // alone - there is nothing new to report, and clearing a real
        // earlier timestamp back to null would read as "never backed up".
      });
    }
  }

  /**
   * `this.requiredDeliverables` (đã lưu ở `agent:join:ack`, xem trên) rút
   * gọn về đúng hình dạng `InstructionsInput` cần - dùng chung cho cả hai
   * lần gọi `writeInstructions` (`doHandleJoinAck` lúc mới vào, và
   * `handleMaterialsUpdated` khi giảng viên thêm đề giữa giờ), để hai lần
   * không lệch cách đọc `entries`.
   */
  private instructionsDeliverables(): { filename: string; entries: string[] }[] {
    return this.requiredDeliverables.map((d) => ({
      filename: d.requiredFilename,
      entries: d.entries ?? [],
    }));
  }

  /**
   * Fetches whatever exam materials are available right now, patches state,
   * and returns the resulting file names (for `writeInstructions`). Shared
   * by `doHandleJoinAck` (count > 0 at join time) and `handleMaterialsUpdated`
   * below (a material the teacher added AFTER this agent already joined).
   *
   * Safe to call with nothing new to fetch - `downloadMaterials` itself
   * re-checks the release clock (Security rule 2, unaffected by this) and
   * skips any file already on disk, so a redundant call is a no-op, not a
   * re-download.
   */
  private async syncMaterials(workspaceDir: string): Promise<string[]> {
    const outcome = await downloadMaterials(this.socket!, workspaceDir);
    if (outcome.status === 'downloaded') {
      this.clearMaterialsRelease();
      this.patch({
        materials: {
          ...this.state.materials,
          count: Math.max(this.state.materials.count, outcome.fileNames.length),
          status: 'downloaded',
          downloadedFileNames: outcome.fileNames,
        },
      });
      if (outcome.downloaded > 0) {
        this.notify('Đã tải xong đề thi', `${outcome.downloaded} file trong thư mục "de-thi" - sẵn sàng làm bài.`);
      }
    } else if (outcome.status === 'not-yet') {
      this.patch({
        materials: {
          ...this.state.materials,
          status: 'not-yet',
          releaseAt: outcome.releaseAt ?? null,
        },
      });
      this.log(`Đề thi chưa mở - sẽ mở lúc ${outcome.releaseAt ?? '(chưa rõ)'}.`);
      if (outcome.releaseAt) {
        this.armMaterialsRelease(outcome.releaseAt);
      }
    } else if (outcome.status === 'none') {
      this.clearMaterialsRelease();
      this.patch({
        materials: { ...this.state.materials, count: 0, status: 'none' },
      });
    } else if (outcome.status === 'failed') {
      this.patch({ materials: { ...this.state.materials, status: 'failed' } });
      this.notify('Không tải được đề thi', 'Hãy báo giám thị.');
    }
    return outcome.fileNames;
  }

  private clearMaterialsRelease(): void {
    if (this.materialsReleaseTimer !== null) {
      clearTimeout(this.materialsReleaseTimer);
      this.materialsReleaseTimer = null;
    }
  }

  /**
   * Một lần, đúng giờ mở đề. `releaseAt` đã qua (lệch đồng hồ) thì chờ
   * một nhịp rồi xin lại - gọi ngay sẽ quay vòng vì server vừa từ chối.
   */
  private armMaterialsRelease(releaseAtIso: string): void {
    this.clearMaterialsRelease();
    if (this.shuttingDown || this.state.examEnded || !this.workspaceDir || !this.socket) {
      return;
    }
    const at = Date.parse(releaseAtIso);
    if (!Number.isFinite(at)) {
      return;
    }
    const remaining = at - Date.now();
    const wait = remaining > 0 ? remaining : 1_000;
    this.materialsReleaseTimer = setTimeout(() => {
      this.materialsReleaseTimer = null;
      void this.pullMaterialsWhenOpen();
    }, wait);
  }

  private async pullMaterialsWhenOpen(): Promise<void> {
    if (
      this.shuttingDown ||
      this.state.examEnded ||
      this.state.joinPhase !== 'joined' ||
      !this.workspaceDir ||
      !this.socket
    ) {
      return;
    }
    const workspaceDir = this.workspaceDir;
    try {
      const fileNames = await this.syncMaterials(workspaceDir);
      if (this.shuttingDown || this.state.examEnded) {
        return;
      }
      await writeInstructions(workspaceDir, {
        sessionName: this.state.sessionName ?? '(không rõ)',
        studentName: this.state.studentName,
        studentId: this.state.studentId ?? '',
        endTime: this.state.endTime ?? '(không rõ)',
        requiredDeliverables: this.instructionsDeliverables(),
        materialFileNames: fileNames,
      });
    } catch (error) {
      this.log(`Lỗi không mong muốn khi tải đề thi: ${describeError(error)}`);
    }
  }

  /**
   * Server -> agent: a teacher added an exam material after this agent
   * already joined. QA-reported gap: this agent used to ask for materials
   * exactly once, at join-ack time, gated on the join ack's OWN count -
   * a student connected before the teacher uploaded anything got
   * `examMaterialCount: 0` and was never told to ask again, permanently,
   * short of a full disconnect/reconnect. This event is that "ask again"
   * nudge; the actual release gate stays exactly where it already was
   * (server-side, re-checked on every request), unaffected by when the
   * nudge arrives.
   */
  private async handleMaterialsUpdated(): Promise<void> {
    if (this.state.joinPhase !== 'joined' || !this.workspaceDir || !this.socket) {
      // Not actually in an exam yet (still on the join form, rejected,
      // waiting on an access request...) - nothing to fetch into.
      return;
    }
    const workspaceDir = this.workspaceDir;
    try {
      const fileNames = await this.syncMaterials(workspaceDir);
      await writeInstructions(workspaceDir, {
        sessionName: this.state.sessionName ?? '(không rõ)',
        studentName: this.state.studentName,
        studentId: this.state.studentId ?? '',
        endTime: this.state.endTime ?? '(không rõ)',
        requiredDeliverables: this.instructionsDeliverables(),
        materialFileNames: fileNames,
      });
    } catch (error) {
      this.log(`Lỗi không mong muốn khi tải đề thi mới: ${describeError(error)}`);
    }
  }

  private handleJoinError(error: AgentJoinError): void {
    if (this.state.examEnded) {
      // Should be unreachable now that connect() itself skips emitJoin
      // once the exam has ended - kept as a second layer so no future
      // path that calls emitJoin can regress an already-finished exam
      // back to a join/error screen.
      this.log(`[CẢNH BÁO] Nhận agent:join:error (${error.code}) sau khi thi đã kết thúc - bỏ qua.`);
      return;
    }
    const code = error.code;
    const message = typeof error.message === 'string' ? error.message : '(không có thông tin)';

    if (code === 'OUTSIDE_ROOM_APPROVAL_REQUIRED') {
      this.patch({ joinError: { code, message } });
      this.sendAccessRequest({ reason: 'Xin dự thi từ máy đã đăng ký thuộc phòng khác.' });
      return;
    }
    if (code === 'NOT_ENROLLED') {
      this.patch({ joinPhase: 'access_request_form', joinError: { code, message } });
      return;
    }
    if (code === 'RATE_LIMITED') {
      const retryAfterMs = typeof error.retryAfterMs === 'number' ? error.retryAfterMs : 0;
      this.setJoinError('RATE_LIMITED', message, new Date(Date.now() + retryAfterMs).toISOString());
      return;
    }
    if (code === 'SESSION_NOT_ACTIVE') {
      // One patch, not two: joinPhase and joinError must land in the same
      // emitted state, or a listener that reacts to the phase flipping can
      // observe it a tick before the matching error message exists.
      this.patch({ joinPhase: 'session_not_active', joinError: { code, message } });
      return;
    }
    this.setJoinError(code, message);
  }

  private async handleFinalize(payload: ExamFinalizePayload): Promise<void> {
    // Set unconditionally, before either guard below can return early: the
    // server has closed the session the moment this event was sent at all
    // (a duplicate broadcast, or a client-side gap that leaves nothing to
    // upload, included) - from here on `connect`'s own examEnded check is
    // what stops a later reconnect from re-emitting agent:join into a
    // session that will only ever reject it now.
    if (!this.state.examEnded) {
      this.clearMaterialsRelease();
      this.patch({ examEnded: true });
    }
    const reasonText = payload.reason === 'manual' ? 'giáo viên chốt bài' : 'tự động theo lịch';
    await this.collectAll('finalize', {
      title: 'Hết giờ thi',
      body: `${reasonText}. Đang nộp bài...`,
    });
  }

  /**
   * "Thu lại" - giảng viên yêu cầu nộp lại (spec §6).
   *
   * KHÔNG đụng `examEnded`, và đó là điểm khác duy nhất đáng kể so với
   * `handleFinalize`: cờ đó là thứ chặn agent gửi lại `agent:join` sau
   * khi phiên đóng, nên đặt lại nó sẽ làm màn hình của sinh viên tụt từ
   * "đã nộp" về màn hình join/lỗi - đúng con bug mà guard đó sinh ra để
   * chặn.
   *
   * Ack đã được gửi ở call site, trước khi hàm này chạy.
   */
  private async handleRecollect(): Promise<void> {
    try {
      await this.collectAll('recollect', {
        title: 'Nộp lại bài',
        body: 'Giảng viên yêu cầu nộp lại. Đang nộp...',
      });
    } catch (error) {
      // Gọi qua `void` từ một socket listener, nên một rejection ở đây
      // không có `.catch` nào để rơi vào và sẽ hạ luôn tiến trình chính
      // của Electron - giữa lúc giảng viên đang đứng cạnh cái máy đó.
      this.log(`Lỗi không mong muốn khi thu lại: ${describeError(error)}`);
    }
  }

  /**
   * Đường nộp bài dùng chung của "hết giờ" và "Thu lại".
   *
   * Một bản duy nhất, không phải hai: bản sao thứ hai của đường nộp bài
   * sẽ lệch khỏi bản đầu ở đúng những chi tiết khó thấy nhất - cờ
   * `finalizing`, việc dừng snapshot, điều kiện xoá thư mục làm bài.
   */
  private async collectAll(
    trigger: 'finalize' | 'recollect',
    announcement: NotifyEvent,
  ): Promise<void> {
    if (this.finalizing) {
      this.log(
        trigger === 'recollect'
          ? 'Đang nộp bài theo lệnh trước đó - bỏ qua lệnh thu lại.'
          : 'Đang nộp bài theo lệnh trước đó - bỏ qua lệnh chốt bài lặp.',
      );
      return;
    }
    if (this.requiredDeliverables.length === 0 || !this.examSessionId || !this.state.studentId) {
      this.log('[CẢNH BÁO] Nhận lệnh nộp bài nhưng chưa có danh sách file bắt buộc - không nộp được gì.');
      return;
    }

    this.finalizing = true;
    const generation = ++this.collectGeneration;
    // Idempotent, và với `recollect` thì snapshot đã dừng từ lượt chốt
    // bài trước đó - gọi lại ở đây là để đường đi này đúng một mình, chứ
    // không phải vì nó còn việc để làm.
    this.stopSnapshots?.();
    this.stopSnapshots = null;
    this.patch({ submission: { ...this.state.submission, finalizing: true } });
    this.notify(announcement.title, announcement.body);

    let summary: UploadSummary;
    try {
      // Deliverable .zip/.rar: đóng gói workspace (ignore node_modules/target/…)
      // trước khi đọc file upload - SV không cần tự nén.
      const packResult = await packSubmissionArchives(
        this.workspaceDir!,
        this.requiredDeliverables,
      );
      for (const name of packResult.packed) {
        this.log(`Đã đóng gói bài nộp: ${name}`);
      }
      // Spec auto-pack §4: pack fail → fail deliverable, không upload nửa
      // vời (zip stub rỗng lúc join vẫn nằm trên đĩa nếu pack lỗi).
      const packFailedByName = new Map(
        packResult.failed.map((fail) => [fail.filename, fail.reason]),
      );
      for (const fail of packResult.failed) {
        this.log(`[CẢNH BÁO] Không đóng gói được ${fail.filename}: ${fail.reason}`);
      }

      const baseReader = makeWorkspaceReader(this.workspaceDir!);
      summary = await uploadAllDeliverables({
        socket: this.socket!,
        examSessionId: this.examSessionId,
        studentId: this.state.studentId,
        deliverables: this.requiredDeliverables,
        readContent: async (deliverable) => {
          const packReason = packFailedByName.get(deliverable.requiredFilename);
          if (packReason) {
            throw new Error(`Không đóng gói được: ${packReason}`);
          }
          return baseReader(deliverable);
        },
        log: (message) => this.log(message),
      });
      this.patch({ submission: { finalizing: false, summary } });
      this.notify('Đã nộp bài', formatSummary(summary));
      if (summary.missing > 0 || summary.failed > 0) {
        const stragglers = summary.results
          .filter((r) => r.outcome !== 'uploaded')
          .map((r) => `${r.deliverable.requiredFilename} (${r.reason})`)
          .join(', ');
        this.notify('Còn file chưa nộp được', `${stragglers}. Hãy báo giám thị ngay.`);
        // Còn file chưa vào server: giữ thư mục để "Thu lại" còn dùng được.
        return;
      }
    } catch (error) {
      // uploadAllDeliverables catches every per-deliverable failure itself,
      // so reaching here means something outside the loop broke.
      this.patch({ submission: { ...this.state.submission, finalizing: false } });
      this.log(`Lỗi không mong muốn khi nộp bài: ${describeError(error)}`);
      return;
    } finally {
      // Chỉ giai đoạn upload giữ cờ này. Chờ kết luận (tối đa 15 phút) không
      // giữ, nếu không "Thu lại" sẽ bị bỏ qua đúng lúc giảng viên cần nó.
      this.finalizing = false;
    }

    await this.settleWorkspace(generation, summary);
  }

  /**
   * Chờ server kết luận kiểm file nén, rồi quyết định có xoá thư mục làm bài
   * không. Chỉ gọi khi mọi deliverable của lượt này đã nộp đủ.
   *
   * Xoá chỉ khi server xác nhận mọi file nén đạt (spec
   * 2026-12-01-workspace-cleanup-after-archive-verdict §5). Hai điều tránh:
   *  - Không giữ `finalizing` trong lúc chờ: chờ có thể tới 15 phút, và
   *    "Thu lại" phải vào được trong khoảng đó.
   *  - Kết luận của lượt cũ không được xoá thư mục của lượt mới: nếu bộ đếm
   *    thế hệ đã đổi, lượt này dừng và để lượt mới tự quyết.
   *
   * Không bao giờ ném ra ngoài: `handleFinalize` gọi qua `void`, nên một
   * rejection ở đây sẽ thành unhandled rejection trong tiến trình Electron.
   */
  private async settleWorkspace(generation: number, summary: UploadSummary): Promise<void> {
    try {
      const socket = this.socket;
      const examSessionId = this.examSessionId;
      const studentId = this.state.studentId;
      if (!socket || !examSessionId || !studentId) {
        this.log('Giữ thư mục làm bài: chưa đủ thông tin để hỏi kết quả kiểm bài nén.');
        return;
      }
      const archives = this.requiredDeliverables.filter(
        (d) => archiveKindOf(d.requiredFilename) !== null,
      );
      const wait = await waitForArchiveVerdicts({
        socket,
        examSessionId,
        studentId,
        requiredDeliverableIds: archives.map((d) => d.id),
        timeoutMs: this.archiveVerdictTimeoutMs,
        pollMs: this.archiveVerdictPollMs,
        isCancelled: () => this.shuttingDown || generation !== this.collectGeneration,
        log: (message) => this.log(message),
      });

      if (this.shuttingDown || generation !== this.collectGeneration) {
        this.log('Có lượt nộp mới hơn hoặc đã thoát - giữ nguyên thư mục làm bài.');
        return;
      }

      const outcomes: ArchiveDeliverableOutcome[] = archives.map((d) => {
        const result = summary.results.find((r) => r.deliverable.id === d.id);
        const verdict = wait.verdicts.get(d.id);
        return {
          requiredDeliverableId: d.id,
          requiredFilename: d.requiredFilename,
          uploaded: result?.outcome === 'uploaded',
          status: verdict?.archiveCheckStatus ?? null,
          missingEntries: verdict?.archiveMissingEntries ?? null,
        };
      });
      const decision = decideWorkspaceRemoval(outcomes, wait.outcome);

      if (decision.remove) {
        this.removeWorkspaceAfterCollection();
        return;
      }
      this.log(`Giữ thư mục làm bài: ${decision.reason}.`);
      this.notify(
        'Bài nộp chưa đạt kiểm tra',
        `${decision.reason}. Thư mục làm bài được giữ trên máy; giảng viên có thể yêu cầu nộp lại.`,
      );
    } catch (error) {
      this.log(`Lỗi khi chờ kết quả kiểm bài nén, giữ thư mục làm bài: ${describeError(error)}`);
    }
  }

  // -------------------------------------------------------------------
  // State/notification plumbing
  // -------------------------------------------------------------------

  private patch(partial: Partial<AgentState>): void {
    this.state = { ...this.state, ...partial };
    this.emit('state', this.state);
  }

  private setJoinPhase(joinPhase: JoinPhase): void {
    this.patch({ joinPhase });
  }

  private setJoinError(code: UiErrorCode, message: string, retryUntil?: string): void {
    const joinPhase: JoinPhase = code === 'RATE_LIMITED' ? 'rate_limited' : 'error';
    this.patch({ joinPhase, joinError: { code, message, retryUntil } });
  }

  private log(message: string): void {
    const entry: LogEntry = { at: new Date().toISOString(), message };
    const log = [...this.state.log, entry].slice(-MAX_LOG_ENTRIES);
    this.patch({ log });
  }

  /** Fires a native notification (via `electron/main`) AND leaves a trace
   *  in the on-screen log - the detail window's log is the durable record
   *  of everything a transient OS toast already said. */
  private notify(title: string, body: string): void {
    this.emit('notify', { title, body } satisfies NotifyEvent);
    this.log(`${title}: ${body}`);
  }

  /**
   * Xoá thư mục làm bài. Chỉ gọi từ `settleWorkspace`, và chỉ khi mọi file
   * đã nộp và server đã xác nhận các file nén đạt.
   *
   * Không bao giờ được gọi từ socket 'disconnect' hay `quit()`: một sinh
   * viên đang thi không biết mình vừa mất kết nối, và sẽ mất bài chưa lưu
   * nếu thư mục bị xoá lúc đó. Lỗi xoá chỉ là vấn đề vệ sinh đĩa (bài đã an
   * toàn trên server), nên chỉ ghi log, không báo sinh viên.
   */
  private removeWorkspaceAfterCollection(): void {
    if (!this.workspaceDir) return;
    try {
      fs.rmSync(this.workspaceDir, { recursive: true, force: true });
      this.log(`Đã thu bài xong, dọn thư mục làm bài: ${this.workspaceDir}`);
    } catch (error) {
      this.log(`Không dọn được thư mục làm bài (bài đã nộp không bị ảnh hưởng): ${describeError(error)}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Small local helpers
// ---------------------------------------------------------------------------

/** Hostname for server lookup of computer.location / {SOMAY} fallback.
 *  Never fatal - missing hostname still lets join proceed. */
function machineName(): string | undefined {
  try {
    const name = os.hostname().trim();
    return name.length > 0 ? name : undefined;
  } catch {
    return undefined;
  }
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function describeAccessError(code: AccessErrorCode, message: string): string {
  return `${code}: ${message}`;
}
