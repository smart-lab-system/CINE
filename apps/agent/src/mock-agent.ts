/**
 * Mock agent - load-test harness for the exam-live demo.
 *
 * Opens N concurrent WebSocket connections to the exam-live gateway
 * (`Promise.all` over N independent connect+join attempts, never a serial
 * await-in-a-loop), each with a distinct generated (never real) identity,
 * all joining the same session code. Reports aggregate success/failure
 * counts and average time-to-ack, so a teacher/dev can functional- and
 * basic-load-test the join flow and the lobby page without gathering N
 * real students.
 *
 * Deliberately lighter than the real agent (the Electron app, driven by
 * session-controller.ts): no filesystem writes into `exam-workspace/`, no
 * interactive prompts, no reconnection loop - built for throughput and
 * aggregate reporting, not for fidelity to what a real exam-taking machine
 * does. The load-test record is the exception: each run writes JSON and
 * Markdown under load-reports/.
 *
 * With --simulate-submission it also answers `exam:finalize` by uploading a
 * synthesized file per deliverable. That path runs the SAME
 * uploadAllDeliverables() the real agent uses - only the source of the
 * bytes differs (memory instead of disk), because a mock that uploads
 * differently from the real agent would not be testing the real flow.
 *
 * Usage:
 *   ts-node src/mock-agent.ts --session <code> [--count <n>] [--keep-alive] [--simulate-submission] [--backend-url <url>] [--report-dir <dir>]
 *   ts-node src/mock-agent.ts --session ABCD12 --count 50
 *   ts-node src/mock-agent.ts --session ABCD12 --count 20 --keep-alive --simulate-submission
 *
 * Mỗi lượt ghi một biên bản JSON + Markdown vào --report-dir (mặc định
 * ./load-reports): thiết lập, số máy, từng bài, mốc nhận exam:finalize,
 * mốc kết thúc, bài đủ hay mất. Cùng một lượt thì ghi đè đúng cặp file đó.
 *
 * Với --simulate-submission, sau khi mọi máy nộp xong, mock đăng nhập bằng
 * MOCK_TEACHER_EMAIL / MOCK_TEACHER_PASSWORD (tài khoản giảng viên sở hữu
 * phiên) để đọc kết quả kiểm nội dung file .zip từ server. Thiếu biến thì
 * biên bản ghi rõ là không kiểm được, chứ không bỏ qua im lặng.
 *
 * Flags:
 *   --session <code>      exam session join code (required)
 *   --count <n>           number of simulated agents to connect (default: 10)
 *   --keep-alive           keep every successfully-joined socket connected
 *                          after the summary is printed, instead of
 *                          disconnecting it right away (default: disconnect
 *                          every socket immediately after its ack/error -
 *                          fast test mode, also exercises the gateway's
 *                          `agent:disconnected` broadcast for each one)
 *   --simulate-submission  on `exam:finalize`, upload a synthesized file for
 *                          every declared deliverable. Implies --keep-alive,
 *                          since a disconnected socket never hears finalize.
 *   --backend-url <url>   API base URL (default: http://localhost:4000;
 *                         also settable via the BACKEND_URL env var - the
 *                         flag wins if both are given)
 *   --report-dir <dir>    directory for the JSON + Markdown record
 *                         (default: ./load-reports)
 *   --mssv-prefix <6 digits>  generate 8-digit MSSVs <prefix><01..99> to match
 *                         a roster (e.g. 200000 -> 20000001..); default MSSVTEST01..
 *   --archive-wait <s>    seconds to wait for the server's zip content check
 *                         (default: 60; needs MOCK_TEACHER_EMAIL/PASSWORD)
 *   --file-size <size>    pad every submitted file to at least this size, e.g.
 *                         512KB, 2MB, or a plain byte count (max 100MB; default:
 *                         no padding, files stay a few hundred bytes)
 *   -h, --help             print usage and exit
 */

import { join } from 'node:path';
import process from 'node:process';
import { io, Socket } from 'socket.io-client';
import { buildLoadReport, writeLoadReport, type LoadReportInput } from './load-report';
import { buildMockDeliverable } from './mock-deliverable';
import { runArchiveCheck, type ArchiveCheckRun } from './archive-status';
import { generateIdentities, mssvPrefixError, type MockIdentity } from './mock-identities';

// ---------------------------------------------------------------------------
// Client side of the WebSocket Event Contract implemented by
// apps/api/src/exam-session/exam-session.gateway.ts - the canonical copy
// now lives in agent-contract.ts (cli.ts, which used to declare its own
// copy of these same shapes, is retired: design spec §8.4, parity
// confirmed against the running Electron app). Do not rename/reshape any
// of this without updating that file's contract comment too.
// ---------------------------------------------------------------------------

import type { AgentJoinPayload, AgentJoinAck, AgentJoinErrorCode, AgentJoinError } from './agent-contract';
import {
  uploadAllDeliverables,
  type RequiredDeliverable,
  type UploadSummary,
} from './submission-uploader';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const DEFAULT_BACKEND_URL = 'http://localhost:4000';
const DEFAULT_COUNT = 10;
const DEFAULT_REPORT_DIR = 'load-reports';
/** Thời gian tối đa chờ server kiểm xong nội dung file nén sau khi mọi máy nộp. */
const DEFAULT_ARCHIVE_WAIT_S = 60;

// Safety net only - the manual test suite for this task confirms the real
// gateway always answers `agent:join` with either `agent:join:ack` or
// `agent:join:error` (even for a bogus session code), so this should never
// fire in practice. It exists so a genuine server-side hang can't leave
// `Promise.all` (and this whole process) stuck forever - it surfaces as a
// `CLIENT_TIMEOUT` failure in the aggregate report instead, which is itself
// a useful signal.
const JOIN_TIMEOUT_MS = 15_000;

/** Locally-synthesized failure reasons, alongside the server's own AgentJoinErrorCode values. */
type LocalFailureCode = 'CONNECT_ERROR' | 'CLIENT_TIMEOUT' | 'INVALID_RESPONSE';

// ---------------------------------------------------------------------------
// CLI arg parsing
// ---------------------------------------------------------------------------

interface MockAgentArgs {
  sessionCode?: string;
  count: number;
  keepAlive: boolean;
  simulateSubmission: boolean;
  backendUrl?: string;
  reportDir?: string;
  archiveWaitSeconds: number;
  mssvPrefix?: string;
  /** Kích thước tối thiểu (byte) mỗi file nộp. Không đặt thì không đệm. */
  fileSizeBytes?: number;
  help: boolean;
}

/** Treats an empty/whitespace-only string as "not provided". */
function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

function printUsage(): void {
  console.log(`Mock Agent - mở nhiều kết nối agent song song để test tải/chức năng.

Cách dùng:
  ts-node src/mock-agent.ts --session <code> [--count <n>] [--keep-alive] [--simulate-submission] [--backend-url <url>] [--report-dir <dir>]

Cờ:
  --session <code>       Mã phiên thi cần tham gia (bắt buộc).
  --count <n>            Số agent giả lập mở song song, mặc định ${DEFAULT_COUNT}.
  --keep-alive            Giữ kết nối các agent tham gia THÀNH CÔNG sau khi in báo cáo
                          (mặc định: ngắt kết nối mọi socket ngay khi nhận ack/error).
  --simulate-submission   Khi nhận exam:finalize, tự nộp 1 file giả cho mỗi deliverable
                          (nội dung sinh trong bộ nhớ, KHÔNG ghi ra đĩa). Tự bật --keep-alive.
  --backend-url <url>    URL API backend, mặc định ${DEFAULT_BACKEND_URL}
                          (cũng có thể set qua biến môi trường BACKEND_URL).
  --report-dir <dir>     Thư mục ghi biên bản JSON + Markdown, mặc định ${DEFAULT_REPORT_DIR}
                          (tính từ thư mục hiện tại). Một lượt chạy ghi đè cùng một cặp file.
  --mssv-prefix <6 số>   Sinh MSSV 8 chữ số = tiền tố này + số thứ tự 2 chữ số (01, 02, ...),
                          khớp roster đã import. Ví dụ --mssv-prefix 200000 sinh 20000001...
                          Tối đa 99 máy. Không đặt thì sinh MSSVTEST01... như cũ.
  --file-size <size>     Đệm mỗi file nộp tới tối thiểu kích thước này, ví dụ 512KB, 2MB, hoặc số byte.
                          Tối đa 100MB. Không đặt thì file chỉ vài trăm byte.
  --archive-wait <s>     Số giây tối đa chờ server kiểm nội dung file .zip sau khi nộp,
                          mặc định ${DEFAULT_ARCHIVE_WAIT_S}. Cần biến môi trường MOCK_TEACHER_EMAIL và
                          MOCK_TEACHER_PASSWORD (tài khoản giảng viên sở hữu phiên thi); thiếu thì
                          biên bản ghi rõ là không kiểm được nội dung.
  -h, --help              In hướng dẫn này rồi thoát.

Danh tính agent được SINH TỰ ĐỘNG, KHÔNG dùng MSSV thật:
  "Sinh viên test 01" / "MSSVTEST01", tăng dần theo --count.
  Với --mssv-prefix 200000: "Sinh viên test 01" / "20000001", tăng dần theo --count.`);
}

const MAX_FILE_SIZE_BYTES = 100 * 1024 * 1024;

/** Nhận số byte thuần hoặc có đơn vị B/KB/MB (không phân biệt hoa thường). */
function parseFileSize(raw: string | undefined): number | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const match = /^(\d+)\s*(b|kb|mb)?$/i.exec(raw.trim());
  const amount = match ? Number(match[1]) : 0;
  if (!match || amount <= 0) {
    console.error(`--file-size không hợp lệ: "${raw}". Ví dụ: 512KB, 2MB, 1048576.`);
    process.exit(1);
  }
  const unit = (match[2] ?? 'b').toLowerCase();
  const bytes = amount * (unit === 'mb' ? 1024 * 1024 : unit === 'kb' ? 1024 : 1);
  if (bytes > MAX_FILE_SIZE_BYTES) {
    console.error(`--file-size tối đa 100MB, nhận được: "${raw}".`);
    process.exit(1);
  }
  return bytes;
}

function parseArchiveWait(raw: string | undefined): number {
  if (raw === undefined) {
    return DEFAULT_ARCHIVE_WAIT_S;
  }
  const seconds = Number.parseInt(raw, 10);
  if (!Number.isInteger(seconds) || seconds < 0) {
    console.error(`--archive-wait phải là số nguyên không âm, nhận được: "${raw}"`);
    process.exit(1);
  }
  return seconds;
}

function parseArgs(argv: string[]): MockAgentArgs {
  let sessionCode: string | undefined;
  let countRaw: string | undefined;
  let backendUrl: string | undefined;
  let reportDir: string | undefined;
  let archiveWaitRaw: string | undefined;
  let mssvPrefixRaw: string | undefined;
  let fileSizeRaw: string | undefined;
  let keepAlive = false;
  let simulateSubmission = false;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '-h' || token === '--help') {
      help = true;
      continue;
    }
    if (!token.startsWith('--')) {
      console.warn(`Tham số không xác định, bỏ qua: "${token}"`);
      continue;
    }

    const eqIndex = token.indexOf('=');
    const key = eqIndex !== -1 ? token.slice(2, eqIndex) : token.slice(2);
    const inlineValue = eqIndex !== -1 ? token.slice(eqIndex + 1) : undefined;

    // --keep-alive is a pure boolean flag - it must NOT consume the next
    // token as a value (unlike --session/--count/--backend-url below),
    // otherwise `--keep-alive --count 5` would silently eat "--count".
    if (key === 'keep-alive') {
      keepAlive = inlineValue === undefined ? true : inlineValue !== 'false';
      continue;
    }

    // Same boolean-flag handling as --keep-alive: it must not swallow the
    // next token as a value.
    if (key === 'simulate-submission') {
      simulateSubmission = inlineValue === undefined ? true : inlineValue !== 'false';
      continue;
    }

    let value = inlineValue;
    if (value === undefined) {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        console.error(`Cờ --${key} cần một giá trị.`);
        process.exit(1);
      }
      value = next;
      i++;
    }

    switch (key) {
      case 'session':
        sessionCode = value;
        break;
      case 'count':
        countRaw = value;
        break;
      case 'backend-url':
        backendUrl = value;
        break;
      case 'report-dir':
        reportDir = value;
        break;
      case 'archive-wait':
        archiveWaitRaw = value;
        break;
      case 'mssv-prefix':
        mssvPrefixRaw = value;
        break;
      case 'file-size':
        fileSizeRaw = value;
        break;
      default:
        console.warn(`Cờ không xác định, bỏ qua: --${key}`);
    }
  }

  const count = countRaw !== undefined ? Number.parseInt(countRaw, 10) : DEFAULT_COUNT;
  if (!Number.isInteger(count) || count <= 0) {
    console.error(`--count phải là số nguyên dương, nhận được: "${countRaw}"`);
    process.exit(1);
  }

  return {
    sessionCode: nonEmpty(sessionCode),
    count,
    // A socket that disconnects right after its ack never receives
    // `exam:finalize`, so --simulate-submission without --keep-alive could
    // only ever report zero uploads. Implied rather than rejected: the
    // combination has exactly one sensible meaning.
    keepAlive: keepAlive || simulateSubmission,
    simulateSubmission,
    backendUrl: nonEmpty(backendUrl),
    reportDir: nonEmpty(reportDir),
    archiveWaitSeconds: parseArchiveWait(archiveWaitRaw),
    mssvPrefix: parseMssvPrefix(mssvPrefixRaw, count),
    fileSizeBytes: parseFileSize(fileSizeRaw),
    help,
  };
}

// ---------------------------------------------------------------------------
// Fake identity generation - NEVER real MSSV data.
// ---------------------------------------------------------------------------


function parseMssvPrefix(raw: string | undefined, count: number): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const error = mssvPrefixError(raw, count);
  if (error) {
    console.error(error);
    process.exit(1);
  }
  return raw;
}

// ---------------------------------------------------------------------------
// Per-agent connect + join
// ---------------------------------------------------------------------------

/**
 * Same non-object guard the gateway itself uses on the way in
 * (`ExamSessionGateway.isPlainObject`) and the real agent uses on the way
 * back (`session-controller.ts`'s own `isPlainObject`) - applied here too,
 * since a malformed/hostile `agent:join:ack`/`agent:join:error` payload is
 * just as untrustworthy for this script as for the real one. Re-declared
 * locally (not imported) because it's a runtime value, not a type - this
 * script's own contract import above is `import type` only, from
 * agent-contract.ts (a pure type-declaration file, nothing to execute).
 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

interface AgentOutcome {
  index: number;
  identity: MockIdentity;
  status: 'success' | 'error';
  /** Time from emitting `agent:join` to receiving ack/error, in ms. */
  timeToAckMs: number;
  /** Time from opening the socket to settling, in ms - includes connection setup, used to evidence real concurrency (see report). */
  totalMs: number;
  errorCode?: AgentJoinErrorCode | LocalFailureCode;
  errorMessage?: string;
  ack?: AgentJoinAck;
  /** Set only when this connection stays open after settling (successful join + --keep-alive). */
  keptAliveSocket?: Socket;
  /** Resolves once this agent has finished its finalize upload - only with --simulate-submission. */
  submissionDone?: Promise<UploadSummary>;
  /**
   * Filled in place as `exam:finalize` arrives and the upload settles, so a
   * report written on Ctrl+C still shows who had received the signal.
   * Present only after a successful join when submission is simulated.
   */
  submissionState?: SubmissionState;
}

interface SubmissionState {
  signalReceivedAt: string | null;
  finishedAt: string | null;
  elapsedFromSignalMs: number | null;
  summary: UploadSummary | null;
  uploadError?: string;
}

function runOneAgent(
  index: number,
  total: number,
  identity: MockIdentity,
  sessionCode: string,
  backendUrl: string,
  keepAlive: boolean,
  simulateSubmission: boolean,
  fileSizeBytes: number | undefined,
): Promise<AgentOutcome> {
  return new Promise((resolve) => {
    const openedAt = Date.now();
    let emitStart = 0;
    let settled = false;

    // forceNew: true is essential here, not decorative - without it,
    // socket.io-client multiplexes same-URL connections over one shared
    // Manager/transport, which would NOT exercise N genuinely separate
    // socket connections (N distinct server-side client.id values, N
    // separate per-socket rate-limit buckets, N separate
    // `agent:disconnected` broadcasts). reconnection: false means one
    // connection attempt, one outcome - no silent background retries that
    // would re-emit agent:join and skew the rate-limit/attempt counts.
    const socket: Socket = io(`${backendUrl}/exam-live`, {
      forceNew: true,
      reconnection: false,
      timeout: JOIN_TIMEOUT_MS,
    });

    const safetyTimer = setTimeout(() => {
      settle({
        status: 'error',
        errorCode: 'CLIENT_TIMEOUT',
        errorMessage: `Không nhận được agent:join:ack/error trong ${JOIN_TIMEOUT_MS}ms.`,
      });
    }, JOIN_TIMEOUT_MS);

    function cleanupListeners(): void {
      clearTimeout(safetyTimer);
      socket.off('connect', onConnect);
      socket.off('connect_error', onConnectError);
      socket.off('agent:join:ack', onAck);
      socket.off('agent:join:error', onError);
    }

    function settle(partial: {
      status: 'success' | 'error';
      errorCode?: AgentJoinErrorCode | LocalFailureCode;
      errorMessage?: string;
      ack?: AgentJoinAck;
      submissionDone?: Promise<UploadSummary>;
      submissionState?: SubmissionState;
    }): void {
      if (settled) {
        return;
      }
      settled = true;
      cleanupListeners();

      const now = Date.now();
      const timeToAckMs = emitStart > 0 ? now - emitStart : now - openedAt;
      const totalMs = now - openedAt;

      const staysConnected = keepAlive && partial.status === 'success';
      if (!staysConnected) {
        socket.disconnect();
      }

      const tag = `[${String(index).padStart(String(total).length, '0')}/${total}]`;
      if (partial.status === 'success') {
        console.log(`${tag} ${identity.studentId} OK (${timeToAckMs}ms)`);
      } else {
        console.log(`${tag} ${identity.studentId} LỖI ${partial.errorCode ?? 'UNKNOWN'} (${timeToAckMs}ms) - ${partial.errorMessage ?? ''}`);
      }

      resolve({
        index,
        identity,
        status: partial.status,
        timeToAckMs,
        totalMs,
        errorCode: partial.errorCode,
        errorMessage: partial.errorMessage,
        ack: partial.ack,
        keptAliveSocket: staysConnected ? socket : undefined,
        submissionDone: partial.submissionDone,
        submissionState: partial.submissionState,
      });
    }

    function onConnect(): void {
      emitStart = Date.now();
      const payload: AgentJoinPayload = {
        fullName: identity.fullName,
        studentId: identity.studentId,
        sessionCode,
      };
      socket.emit('agent:join', payload);
    }

    function onConnectError(error: Error): void {
      settle({ status: 'error', errorCode: 'CONNECT_ERROR', errorMessage: error.message });
    }

    // The server is not a trusted input source for shape either - same
    // defense-in-depth stance session-controller.ts's own ack/error
    // handlers already take.
    function onAck(ack: unknown): void {
      if (!isPlainObject(ack)) {
        settle({ status: 'error', errorCode: 'INVALID_RESPONSE', errorMessage: 'agent:join:ack không phải object.' });
        return;
      }
      const typedAck = ack as unknown as AgentJoinAck;

      if (!simulateSubmission) {
        settle({ status: 'success', ack: typedAck });
        return;
      }

      const deliverables = Array.isArray(typedAck.requiredDeliverables)
        ? typedAck.requiredDeliverables
        : [];
      // Armed before settle() so the listener is in place the instant the
      // join is reported - a session finalized moments later must not find
      // this socket still unwired.
      const armed = armFinalizeUpload(socket, identity, typedAck.examSessionId, deliverables, fileSizeBytes);
      settle({
        status: 'success',
        ack: typedAck,
        submissionDone: armed.done,
        submissionState: armed.state,
      });
    }

    function onError(error: unknown): void {
      if (!isPlainObject(error)) {
        settle({ status: 'error', errorCode: 'INVALID_RESPONSE', errorMessage: 'agent:join:error không phải object.' });
        return;
      }
      const typed = error as Partial<AgentJoinError>;
      const code = typeof typed.code === 'string' ? (typed.code as AgentJoinErrorCode) : undefined;
      const message = typeof typed.message === 'string' ? typed.message : '(không có thông tin)';
      settle({ status: 'error', errorCode: code, errorMessage: message });
    }

    socket.on('connect', onConnect);
    socket.on('connect_error', onConnectError);
    socket.on('agent:join:ack', onAck);
    socket.on('agent:join:error', onError);
  });
}

/**
 * Waits for `exam:finalize` on one kept-alive socket, then runs the exact
 * same upload loop the real agent runs - only the byte source differs.
 *
 * Resolves with the summary. Never rejects: a mock agent that throws would
 * take down the whole batch report, and the point of running 20 of these is
 * to see how many succeeded, including the ones that did not.
 */
function armFinalizeUpload(
  socket: Socket,
  identity: MockIdentity,
  examSessionId: string,
  deliverables: RequiredDeliverable[],
  fileSizeBytes: number | undefined,
): { done: Promise<UploadSummary>; state: SubmissionState } {
  const state: SubmissionState = {
    signalReceivedAt: null,
    finishedAt: null,
    elapsedFromSignalMs: null,
    summary: null,
  };
  const runUpload = (): Promise<UploadSummary> =>
    uploadAllDeliverables({
      socket,
      examSessionId,
      studentId: identity.studentId,
      deliverables,
      readContent: async (deliverable) =>
        buildMockDeliverable(identity, deliverable, { minBytes: fileSizeBytes }),
      // Per-file lines would be 20 agents x N files of noise; the
      // aggregate report below is what this tool is for.
    });

  const done = new Promise<UploadSummary>((resolve) => {
    let started = false;
    socket.on('exam:finalize', () => {
      // A duplicate broadcast must not start a second upload loop over the
      // same deliverables.
      if (started) {
        return;
      }
      started = true;
      const signalMs = Date.now();
      state.signalReceivedAt = new Date(signalMs).toISOString();

      void runUpload()
        .then((summary) => {
          const finishedMs = Date.now();
          state.finishedAt = new Date(finishedMs).toISOString();
          state.elapsedFromSignalMs = finishedMs - signalMs;
          state.summary = summary;
          resolve(summary);
        })
        .catch((error: unknown) => {
          const finishedMs = Date.now();
          const uploadError = error instanceof Error ? error.message : String(error);
          state.finishedAt = new Date(finishedMs).toISOString();
          state.elapsedFromSignalMs = finishedMs - signalMs;
          state.uploadError = uploadError;
          const summary: UploadSummary = {
            results: [],
            uploaded: 0,
            missing: 0,
            failed: deliverables.length,
            total: deliverables.length,
            elapsedMs: finishedMs - signalMs,
          };
          state.summary = summary;
          resolve(summary);
          console.warn(`[${identity.studentId}] lỗi khi nộp bài: ${uploadError}`);
        });
    });

    /**
     * "Thu lại" - cùng hợp đồng với agent thật (xem session-controller).
     *
     * Có mặt ở đây vì công cụ này là thứ dùng để demo và đo tải chính cái
     * màn hình đó: một mock agent không ack sẽ khiến giảng viên thấy cả
     * phòng là "không phản hồi", trông hệt như tính năng bị hỏng.
     *
     * Không đụng `started` và không resolve promise: promise kia báo cáo
     * lượt chốt bài, còn đây là một lượt nộp thêm sau nó.
     */
    socket.on('exam:recollect', (_payload: unknown, ack?: (result: { ok: boolean }) => void) => {
      ack?.({ ok: true });
      void runUpload().catch((error: unknown) => {
        console.warn(
          `[${identity.studentId}] lỗi khi thu lại: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    });
  });
  return { done, state };
}

/**
 * Aggregate submission report - the --simulate-submission counterpart to
 * printSummary()"s join report, in the same shape so the two read together.
 */
function avgTiming(
  summaries: UploadSummary[],
  pick: (timings: NonNullable<UploadSummary['results'][number]['timings']>) => number | null,
): number | null {
  const values: number[] = [];
  for (const summary of summaries) {
    for (const result of summary.results) {
      const value = pick(result.timings);
      if (value !== null) {
        values.push(value);
      }
    }
  }
  if (values.length === 0) {
    return null;
  }
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function printSubmissionSummary(summaries: UploadSummary[], batchElapsedMs: number | null): void {
  const fullySubmitted = summaries.filter((s) => s.uploaded === s.total && s.total > 0).length;
  const partial = summaries.filter((s) => s.uploaded > 0 && s.uploaded < s.total).length;
  const none = summaries.filter((s) => s.uploaded === 0).length;
  const totalFiles = summaries.reduce((sum, s) => sum + s.total, 0);
  const uploadedFiles = summaries.reduce((sum, s) => sum + s.uploaded, 0);
  const failedFiles = summaries.reduce((sum, s) => sum + s.failed, 0);
  const avgMs =
    summaries.length > 0
      ? summaries.reduce((sum, s) => sum + s.elapsedMs, 0) / summaries.length
      : 0;
  const avgRead = avgTiming(summaries, (t) => t.readContentMs);
  const avgUrl = avgTiming(summaries, (t) => t.requestUploadUrlMs);
  const avgPut = avgTiming(summaries, (t) => t.putMs);
  const avgConfirm = avgTiming(summaries, (t) => t.confirmMs);
  const fmt = (value: number | null): string => (value === null ? '-' : `${value.toFixed(2)} ms`);

  console.log('');
  console.log('=== Kết quả nộp bài (--simulate-submission) ===');
  console.log(`Agent nộp ĐỦ file: ${fullySubmitted}/${summaries.length}`);
  console.log(`Agent nộp THIẾU một phần: ${partial}`);
  console.log(`Agent KHÔNG nộp được file nào: ${none}`);
  console.log(`Tổng file đã nộp: ${uploadedFiles}/${totalFiles} (lỗi: ${failedFiles})`);
  console.log(`Thời gian nộp trung bình mỗi agent: ${avgMs.toFixed(2)} ms`);
  console.log(
    `Thời gian bước trung bình mỗi file: đọc ${fmt(avgRead)} | xin URL ${fmt(avgUrl)} | PUT ${fmt(avgPut)} | xác nhận ${fmt(avgConfirm)}`,
  );
  console.log(
    batchElapsedMs === null
      ? 'Thời gian từ lệnh sớm nhất đến máy cuối nộp xong: -'
      : `Thời gian từ lệnh sớm nhất đến máy cuối nộp xong: ${batchElapsedMs}ms`,
  );
}

function toLoadReportInput(
  outcomes: AgentOutcome[],
  options: {
    sessionCode: string;
    backendUrl: string;
    simulateSubmission: boolean;
    keepAlive: boolean;
    startedAt: string;
    joinFinishedAt: string;
    joinBatchElapsedMs: number;
    archiveCheck: ArchiveCheckRun | null;
    fileSizeTargetBytes: number | null;
  },
): LoadReportInput {
  return {
    sessionCode: options.sessionCode,
    backendUrl: options.backendUrl,
    requestedAgents: outcomes.length,
    simulateSubmission: options.simulateSubmission,
    keepAlive: options.keepAlive,
    fileSizeTargetBytes: options.fileSizeTargetBytes,
    startedAt: options.startedAt,
    joinFinishedAt: options.joinFinishedAt,
    joinBatchElapsedMs: options.joinBatchElapsedMs,
    archiveCheck: options.archiveCheck,
    agents: outcomes.map((outcome) => ({
      index: outcome.index,
      studentId: outcome.identity.studentId,
      fullName: outcome.identity.fullName,
      joinStatus: outcome.status,
      timeToAckMs: outcome.timeToAckMs,
      errorCode: outcome.errorCode,
      errorMessage: outcome.errorMessage,
      expectedFiles: (outcome.ack?.requiredDeliverables ?? []).map((deliverable) => ({
        filename: deliverable.requiredFilename,
        deliverableId: deliverable.id,
        deliverableType: deliverable.deliverableType,
        entries: deliverable.entries,
      })),
      submission: outcome.submissionState
        ? {
            signalReceivedAt: outcome.submissionState.signalReceivedAt,
            finishedAt: outcome.submissionState.finishedAt,
            elapsedFromSignalMs: outcome.submissionState.elapsedFromSignalMs,
            uploadError: outcome.submissionState.uploadError,
            settled: outcome.submissionState.summary !== null,
            files: (outcome.submissionState.summary?.results ?? []).map((result) => ({
              filename: result.deliverable.requiredFilename,
              deliverableId: result.deliverable.id,
              deliverableType: result.deliverable.deliverableType,
              outcome: result.outcome,
              byteLength: result.byteLength,
              reason: result.reason,
              timings: result.timings,
            })),
          }
        : null,
    })),
  };
}

function saveLoadReport(input: LoadReportInput, reportDir: string, label: string): void {
  try {
    const paths = writeLoadReport(buildLoadReport(input), reportDir);
    console.log(`${label}: ${paths.jsonPath}`);
    console.log(`${label}: ${paths.mdPath}`);
  } catch (error) {
    console.error(`Không ghi được biên bản: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// ---------------------------------------------------------------------------
// Aggregate reporting
// ---------------------------------------------------------------------------

function printSummary(outcomes: AgentOutcome[], batchElapsedMs: number, sessionCode: string, keepAlive: boolean): void {
  const successes = outcomes.filter((o) => o.status === 'success');
  const failures = outcomes.filter((o) => o.status === 'error');
  const avgTimeToAckMs =
    successes.length > 0 ? successes.reduce((sum, o) => sum + o.timeToAckMs, 0) / successes.length : null;

  const byErrorCode = new Map<string, number>();
  for (const f of failures) {
    const key = f.errorCode ?? 'UNKNOWN';
    byErrorCode.set(key, (byErrorCode.get(key) ?? 0) + 1);
  }

  console.log('');
  console.log('=== Kết quả tổng hợp mock-agent ===');
  console.log(`Session code: ${sessionCode}`);
  console.log(`Số agent yêu cầu: ${outcomes.length}`);
  console.log(`Thành công (agent:join:ack): ${successes.length}`);
  console.log(`Thất bại (agent:join:error / lỗi kết nối): ${failures.length}`);
  if (byErrorCode.size > 0) {
    console.log('  Chi tiết theo mã lỗi:');
    for (const [code, count] of byErrorCode) {
      console.log(`    ${code}: ${count}`);
    }
  }
  console.log(
    avgTimeToAckMs !== null
      ? `Thời gian trung bình từ emit đến ack (chỉ tính join thành công): ${avgTimeToAckMs.toFixed(2)} ms`
      : 'Thời gian trung bình từ emit đến ack: N/A (không có join nào thành công)',
  );
  console.log(`Tổng thời gian chạy song song (Promise.all, ${outcomes.length} kết nối): ${batchElapsedMs}ms`);
  console.log(
    `Chế độ keep-alive: ${keepAlive ? 'BẬT (giữ kết nối các agent đã join thành công)' : 'TẮT (đã ngắt kết nối tất cả sau khi nhận ack/error)'}`,
  );
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  if (args.help) {
    printUsage();
    process.exit(0);
  }

  if (!args.sessionCode) {
    console.error('Thiếu --session <code>.');
    printUsage();
    process.exit(1);
  }

  const backendUrl = args.backendUrl ?? nonEmpty(process.env.BACKEND_URL) ?? DEFAULT_BACKEND_URL;
  const identities = generateIdentities(args.count, args.mssvPrefix);
  const sessionCode = args.sessionCode;
  const reportDir = args.reportDir ?? join(process.cwd(), DEFAULT_REPORT_DIR);
  const startedAtMs = Date.now();
  const startedAt = new Date(startedAtMs).toISOString();

  console.log(
    `Mock agent: mở ${args.count} kết nối song song tới ${backendUrl}/exam-live, tham gia phiên thi "${sessionCode}" (keep-alive: ${args.keepAlive ? 'bật' : 'tắt'}).`,
  );
  if (args.fileSizeBytes !== undefined) {
    console.log(`Đệm mỗi file nộp tới tối thiểu ${args.fileSizeBytes} byte.`);
  }
  console.log(`Biên bản ghi vào ${reportDir} (cập nhật sau khi join, sau khi nộp, và khi dừng).`);
  console.log('');

  const outcomes = await Promise.all(
    identities.map((identity, i) =>
      runOneAgent(
        i + 1,
        identities.length,
        identity,
        sessionCode,
        backendUrl,
        args.keepAlive,
        args.simulateSubmission,
        args.fileSizeBytes,
      ),
    ),
  );
  const joinFinishedAt = new Date().toISOString();
  const batchElapsedMs = Date.now() - startedAtMs;

  printSummary(outcomes, batchElapsedMs, sessionCode, args.keepAlive);

  const reportOptions = {
    sessionCode,
    backendUrl,
    simulateSubmission: args.simulateSubmission,
    keepAlive: args.keepAlive,
    startedAt,
    joinFinishedAt,
    joinBatchElapsedMs: batchElapsedMs,
    fileSizeTargetBytes: args.fileSizeBytes ?? null,
  };
  // Filled in after every machine has finished uploading, once the server has
  // had time to check archives. Read by `save` at call time, so a Ctrl+C report
  // written before that point simply records the archive check as not run.
  let archiveRun: ArchiveCheckRun | null = null;
  const save = (label: string): void =>
    saveLoadReport(toLoadReportInput(outcomes, { ...reportOptions, archiveCheck: archiveRun }), reportDir, label);
  save('Đã lưu biên bản');

  if (!args.keepAlive) {
    // Every socket was already disconnected inside settle() as each
    // outcome resolved - nothing left holding the event loop open. The
    // explicit exit is a safety net, not a workaround for a leak.
    process.exit(0);
    return;
  }

  const keptSockets = outcomes.map((o) => o.keptAliveSocket).filter((s): s is Socket => s !== undefined);
  console.log('');
  console.log(
    `${keptSockets.length} kết nối đang được GIỮ SỐNG (khớp với số join thành công) - mở trang lobby để xem, nhấn Ctrl+C để ngắt tất cả và thoát.`,
  );

  if (args.simulateSubmission) {
    const pending = outcomes
      .map((o) => o.submissionDone)
      .filter((p): p is Promise<UploadSummary> => p !== undefined);
    console.log(
      `Đang chờ exam:finalize để nộp bài cho ${pending.length} agent (hết giờ thi, hoặc giáo viên bấm "Chốt bài ngay")...`,
    );
    const summaries = await Promise.all(pending);

    // Server kiểm .zip bất đồng bộ sau khi xác nhận, nên chờ tới khi không
    // còn bài pending (hoặc hết --archive-wait) rồi mới đọc kết quả.
    const examSessionId = outcomes.find((o) => o.ack)?.ack?.examSessionId ?? null;
    console.log(`Đang chờ server kiểm nội dung file nén (tối đa ${args.archiveWaitSeconds} giây)...`);
    archiveRun = await runArchiveCheck({
      backendUrl,
      examSessionId,
      email: nonEmpty(process.env.MOCK_TEACHER_EMAIL),
      password: nonEmpty(process.env.MOCK_TEACHER_PASSWORD),
      timeoutMs: args.archiveWaitSeconds * 1000,
    });
    if (!archiveRun.enabled) {
      console.log(`Không kiểm được nội dung file nén: ${archiveRun.reason ?? ''}`);
    }

    const report = buildLoadReport(toLoadReportInput(outcomes, { ...reportOptions, archiveCheck: archiveRun }));
    printSubmissionSummary(summaries, report.submission?.wallClockFromFirstSignalMs ?? null);
    try {
      const paths = writeLoadReport(report, reportDir);
      console.log(`Đã cập nhật biên bản sau khi nộp: ${paths.jsonPath}`);
      console.log(`Đã cập nhật biên bản sau khi nộp: ${paths.mdPath}`);
    } catch (error) {
      console.error(`Không ghi được biên bản: ${error instanceof Error ? error.message : String(error)}`);
    }
    console.log('');
    console.log('Đã nộp xong. Nhấn Ctrl+C để ngắt tất cả và thoát.');
  }

  let shuttingDown = false;
  const shutdown = (): void => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    save('Đã lưu biên bản lúc dừng');
    console.log(`\nĐang ngắt kết nối ${keptSockets.length} agent đang giữ sống...`);
    for (const socket of keptSockets) {
      socket.disconnect();
    }
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  console.error('Lỗi không mong muốn:', error instanceof Error ? error.message : error);
  process.exit(1);
});
