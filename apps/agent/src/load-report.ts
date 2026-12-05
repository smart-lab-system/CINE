/**
 * Biên bản một lượt mock-agent.
 *
 * Ghi lại thiết lập, số máy, từng bài nộp, mốc nhận lệnh `exam:finalize`,
 * mốc kết thúc, và bài nào đủ / mất. Thời gian nộp tính từ lúc socket nhận
 * lệnh, không tính khoảng ngồi chờ giảng viên bấm chốt bài.
 *
 * "Đủ" nghĩa là: file đã lưu trên server VÀ, với deliverable khai file bên
 * trong (.zip), server đã kiểm xong và thấy đủ các entry. "Mất" là file
 * không lưu được, hoặc file lưu được nhưng server báo thiếu entry / không đọc
 * được.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { hostname, cpus, platform, release, totalmem } from 'node:os';
import { join } from 'node:path';
import {
  indexArchiveResults,
  resultKey,
  type ArchiveCheckRun,
  type ArchiveResult,
  type ArchiveStatus,
} from './archive-status';

export interface LoadReportHost {
  hostname: string;
  platform: string;
  release: string;
  cpuModel: string;
  logicalCpus: number;
  totalMemoryBytes: number;
}

export interface LoadReportSetup {
  sessionCode: string;
  backendUrl: string;
  requestedAgents: number;
  simulateSubmission: boolean;
  keepAlive: boolean;
  startedAt: string;
  joinFinishedAt: string;
  /** Kích thước tối thiểu mỗi file đã đệm (byte). Null nghĩa là không đệm. */
  fileSizeTargetBytes: number | null;
  archiveCheck: {
    enabled: boolean;
    reason: string | null;
    waitedMs: number;
    timedOut: boolean;
  };
}

export interface LoadReportExpectedFile {
  filename: string;
  deliverableId: string;
  deliverableType: string;
  /** Tên các entry bên trong, đã render cho sinh viên này. Rỗng/thiếu nghĩa là không kiểm nội dung. */
  entries?: string[];
}

/** Thời gian từng bước nộp một file (ms). Null = bước chưa chạy. */
export interface LoadReportFileTimings {
  readContentMs: number | null;
  requestUploadUrlMs: number | null;
  putMs: number | null;
  confirmMs: number | null;
}

export interface LoadReportProducedFile extends LoadReportExpectedFile {
  outcome: 'uploaded' | 'missing' | 'failed';
  byteLength?: number;
  reason?: string;
  /** Có khi mock/agent đo được từng bước. Bản báo cáo cũ không có trường này. */
  timings?: LoadReportFileTimings;
}

export interface LoadReportSubmissionInput {
  signalReceivedAt: string | null;
  finishedAt: string | null;
  elapsedFromSignalMs: number | null;
  uploadError?: string;
  /** True once the upload loop has settled, including a thrown failure. */
  settled: boolean;
  files: LoadReportProducedFile[];
}

export interface LoadReportAgentInput {
  index: number;
  studentId: string;
  fullName: string;
  joinStatus: 'success' | 'error';
  timeToAckMs: number;
  errorCode?: string;
  errorMessage?: string;
  expectedFiles: LoadReportExpectedFile[];
  /** Null when this agent never armed an upload (join failed, or submission was not simulated). */
  submission: LoadReportSubmissionInput | null;
}

export interface LoadReportInput {
  sessionCode: string;
  backendUrl: string;
  requestedAgents: number;
  simulateSubmission: boolean;
  keepAlive: boolean;
  startedAt: string;
  joinFinishedAt: string;
  joinBatchElapsedMs: number;
  /** Kích thước tối thiểu mỗi file đã đệm (byte). Null nghĩa là không đệm. */
  fileSizeTargetBytes: number | null;
  agents: LoadReportAgentInput[];
  /** Null when submission was not simulated. `enabled: false` when the server result could not be read. */
  archiveCheck: ArchiveCheckRun | null;
}

export type CollectionStatus =
  | 'not_run'
  | 'waiting'
  | 'complete'
  | 'unverified'
  | 'lost'
  | 'no_deliverables';

/**
 * - `not_applicable`: deliverable không khai entry, hoặc không phải file nén.
 * - `passed` / `failed` / `unreadable` / `pending`: kết quả server.
 * - `unchecked`: có entry nhưng không đọc được kết quả server (thiếu tài khoản, lỗi mạng).
 * - `no_result`: server không trả dòng nào cho bài này.
 */
export type FileArchiveState = ArchiveStatus | 'unchecked' | 'no_result';

export interface LoadReportFile extends LoadReportExpectedFile {
  outcome: 'uploaded' | 'missing' | 'failed' | 'not_attempted';
  byteLength?: number;
  reason?: string;
  timings: LoadReportFileTimings | null;
  stored: boolean;
  archive: FileArchiveState;
  archiveMissingEntries: string[];
  archiveError: string | null;
  /** Mất nếu không lưu được, hoặc đã lưu nhưng server báo thiếu entry / không đọc được. */
  lost: boolean;
}

export interface LoadReportAgent {
  index: number;
  studentId: string;
  fullName: string;
  joinStatus: 'success' | 'error';
  timeToAckMs: number;
  errorCode?: string;
  errorMessage?: string;
  collectionStatus: CollectionStatus;
  complete: boolean;
  lost: boolean;
  signalReceivedAt: string | null;
  finishedAt: string | null;
  elapsedFromSignalMs: number | null;
  filesExpected: number;
  filesUploaded: number;
  filesMissing: number;
  filesFailed: number;
  filesLost: number;
  /** Tổng byte đã PUT lên server của các file nộp thành công (zip nén nếu là .zip). */
  bytesUploaded: number;
  files: LoadReportFile[];
}

export interface LoadReportJoin {
  succeeded: number;
  failed: number;
  batchElapsedMs: number;
  avgTimeToAckMs: number | null;
  failuresByCode: Record<string, number>;
}

export interface LoadReportArchiveSummary {
  checked: number;
  passed: number;
  failed: number;
  unreadable: number;
  pending: number;
  unchecked: number;
}

/** Thống kê thời gian một bước nộp, tính trên các file đã đo được bước đó. */
export interface LoadReportStepTimingStat {
  sampleCount: number;
  avgMs: number | null;
  minMs: number | null;
  maxMs: number | null;
}

export interface LoadReportStepTimingSummary {
  /** Số file có ít nhất một bước được đo. */
  sampleCount: number;
  readContent: LoadReportStepTimingStat;
  requestUploadUrl: LoadReportStepTimingStat;
  put: LoadReportStepTimingStat;
  confirm: LoadReportStepTimingStat;
}

export interface LoadReportSubmission {
  phase: 'waiting_for_signal' | 'in_progress' | 'completed';
  signalFirstAt: string | null;
  signalLastAt: string | null;
  /** Set when every joined agent has finished. Null while the batch is still running. */
  finishedAt: string | null;
  /** First signal received to last finish (or to `writtenAt` if still in progress). */
  wallClockFromFirstSignalMs: number | null;
  avgElapsedFromSignalMs: number | null;
  maxElapsedFromSignalMs: number | null;
  machinesRequested: number;
  machinesJoined: number;
  machinesComplete: number;
  machinesUnverified: number;
  machinesLost: number;
  machinesWaiting: number;
  machinesNoDeliverables: number;
  filesExpected: number;
  filesUploaded: number;
  filesMissing: number;
  filesFailed: number;
  filesLost: number;
  bytesUploaded: number;
  avgBytesPerFile: number | null;
  minBytesPerFile: number | null;
  maxBytesPerFile: number | null;
  /** Trung bình / min / max từng bước nộp (đọc, xin URL, PUT, xác nhận). */
  stepTimings: LoadReportStepTimingSummary;
  archive: LoadReportArchiveSummary;
  allMachinesComplete: boolean;
  anyLost: boolean;
}

export interface LoadTestReport {
  schemaVersion: 4;
  writtenAt: string;
  host: LoadReportHost;
  setup: LoadReportSetup;
  join: LoadReportJoin;
  submission: LoadReportSubmission | null;
  agents: LoadReportAgent[];
}

export function currentHost(): LoadReportHost {
  const cpuList = cpus();
  return {
    hostname: hostname(),
    platform: platform(),
    release: release(),
    cpuModel: cpuList[0]?.model ?? '',
    logicalCpus: cpuList.length,
    totalMemoryBytes: totalmem(),
  };
}

interface ResolvedArchive {
  state: FileArchiveState;
  missingEntries: string[];
  error: string | null;
}

function resolveArchive(
  expected: LoadReportExpectedFile,
  studentId: string,
  uploaded: boolean,
  run: ArchiveCheckRun | null,
  results: Map<string, ArchiveResult>,
): ResolvedArchive {
  const none: ResolvedArchive = { state: 'not_applicable', missingEntries: [], error: null };
  if (!uploaded || !expected.entries || expected.entries.length === 0) {
    return none;
  }
  if (!run || !run.enabled) {
    return { state: 'unchecked', missingEntries: [], error: null };
  }
  const hit = results.get(resultKey(studentId, expected.deliverableId));
  if (!hit) {
    return { state: 'no_result', missingEntries: [], error: null };
  }
  return { state: hit.status, missingEntries: hit.missingEntries, error: hit.error };
}

function isArchiveBad(state: FileArchiveState): boolean {
  return state === 'failed' || state === 'unreadable';
}

function isArchiveOpen(state: FileArchiveState): boolean {
  return state === 'pending' || state === 'no_result';
}

function resolveFiles(
  agent: LoadReportAgentInput,
  run: ArchiveCheckRun | null,
  results: Map<string, ArchiveResult>,
): LoadReportFile[] {
  const produced = agent.submission?.files ?? [];
  // Entry khai báo nằm ở danh sách lúc join (ack), không nằm ở bản ghi nộp.
  const expectedById = new Map(agent.expectedFiles.map((file) => [file.deliverableId, file]));
  if (produced.length > 0) {
    return produced.map((file) => {
      const uploaded = file.outcome === 'uploaded';
      const expected = expectedById.get(file.deliverableId) ?? file;
      const archive = resolveArchive(expected, agent.studentId, uploaded, run, results);
      const uploadLost = file.outcome === 'missing' || file.outcome === 'failed';
      return {
        filename: file.filename,
        deliverableId: file.deliverableId,
        deliverableType: file.deliverableType,
        entries: expected.entries,
        outcome: file.outcome,
        byteLength: file.byteLength,
        reason: file.reason,
        timings: file.timings ?? null,
        stored: uploaded,
        archive: archive.state,
        archiveMissingEntries: archive.missingEntries,
        archiveError: archive.error,
        lost: uploadLost || isArchiveBad(archive.state),
      };
    });
  }

  if (agent.submission?.settled && agent.expectedFiles.length > 0) {
    const reason = agent.submission.uploadError ?? 'không có kết quả từng file';
    return agent.expectedFiles.map((file) => ({
      ...file,
      outcome: 'failed' as const,
      reason,
      timings: null,
      stored: false,
      archive: 'not_applicable' as const,
      archiveMissingEntries: [],
      archiveError: null,
      lost: true,
    }));
  }

  return agent.expectedFiles.map((file) => ({
    ...file,
    outcome: 'not_attempted' as const,
    timings: null,
    stored: false,
    archive: 'not_applicable' as const,
    archiveMissingEntries: [],
    archiveError: null,
    lost: false,
  }));
}

function collectionStatus(
  input: LoadReportInput,
  agent: LoadReportAgentInput,
  files: LoadReportFile[],
): CollectionStatus {
  if (!input.simulateSubmission) {
    return 'not_run';
  }
  if (agent.joinStatus !== 'success') {
    return 'lost';
  }
  if (files.some((file) => file.lost)) {
    return 'lost';
  }
  if (!agent.submission?.settled) {
    return 'waiting';
  }
  if (files.length === 0) {
    return 'no_deliverables';
  }
  if (files.some((file) => isArchiveOpen(file.archive))) {
    return 'waiting';
  }
  if (files.some((file) => file.archive === 'unchecked')) {
    return 'unverified';
  }
  return 'complete';
}

function minIso(values: string[]): string | null {
  if (values.length === 0) {
    return null;
  }
  return values.reduce((earliest, value) => (Date.parse(value) < Date.parse(earliest) ? value : earliest));
}

function maxIso(values: string[]): string | null {
  if (values.length === 0) {
    return null;
  }
  return values.reduce((latest, value) => (Date.parse(value) > Date.parse(latest) ? value : latest));
}

function buildAgent(
  input: LoadReportInput,
  agent: LoadReportAgentInput,
  results: Map<string, ArchiveResult>,
): LoadReportAgent {
  const files = resolveFiles(agent, input.archiveCheck, results);
  const status = collectionStatus(input, agent, files);
  const filesUploaded = files.filter((file) => file.outcome === 'uploaded').length;
  const filesMissing = files.filter((file) => file.outcome === 'missing').length;
  const filesFailed = files.filter((file) => file.outcome === 'failed').length;
  const filesLost = files.filter((file) => file.lost).length;
  return {
    index: agent.index,
    studentId: agent.studentId,
    fullName: agent.fullName,
    joinStatus: agent.joinStatus,
    timeToAckMs: agent.timeToAckMs,
    errorCode: agent.errorCode,
    errorMessage: agent.errorMessage,
    collectionStatus: status,
    complete: status === 'complete',
    lost: status === 'lost',
    signalReceivedAt: agent.submission?.signalReceivedAt ?? null,
    finishedAt: agent.submission?.finishedAt ?? null,
    elapsedFromSignalMs: agent.submission?.elapsedFromSignalMs ?? null,
    filesExpected: files.length,
    filesUploaded,
    filesMissing,
    filesFailed,
    filesLost,
    bytesUploaded: files.reduce((sum, file) => sum + uploadedBytes(file), 0),
    files,
  };
}

/** Byte đã PUT của một file; file không nộp được thì 0. */
function uploadedBytes(file: LoadReportFile): number {
  return file.outcome === 'uploaded' && typeof file.byteLength === 'number' ? file.byteLength : 0;
}

function summarizeArchive(agents: LoadReportAgent[]): LoadReportArchiveSummary {
  const states = agents.flatMap((agent) => agent.files.map((file) => file.archive));
  const count = (wanted: FileArchiveState): number => states.filter((state) => state === wanted).length;
  const checked = count('passed') + count('failed') + count('unreadable');
  return {
    checked,
    passed: count('passed'),
    failed: count('failed'),
    unreadable: count('unreadable'),
    pending: count('pending'),
    unchecked: count('unchecked') + count('no_result'),
  };
}

function emptyStepStat(): LoadReportStepTimingStat {
  return { sampleCount: 0, avgMs: null, minMs: null, maxMs: null };
}

function summarizeStep(values: number[]): LoadReportStepTimingStat {
  if (values.length === 0) {
    return emptyStepStat();
  }
  const total = values.reduce((sum, value) => sum + value, 0);
  return {
    sampleCount: values.length,
    avgMs: total / values.length,
    minMs: Math.min(...values),
    maxMs: Math.max(...values),
  };
}

/** Gom thời gian từng bước từ mọi file đã đo được. */
export function summarizeStepTimings(agents: LoadReportAgent[]): LoadReportStepTimingSummary {
  const read: number[] = [];
  const request: number[] = [];
  const put: number[] = [];
  const confirm: number[] = [];
  let sampleCount = 0;
  for (const agent of agents) {
    for (const file of agent.files) {
      if (!file.timings) {
        continue;
      }
      sampleCount += 1;
      if (file.timings.readContentMs !== null) read.push(file.timings.readContentMs);
      if (file.timings.requestUploadUrlMs !== null) request.push(file.timings.requestUploadUrlMs);
      if (file.timings.putMs !== null) put.push(file.timings.putMs);
      if (file.timings.confirmMs !== null) confirm.push(file.timings.confirmMs);
    }
  }
  return {
    sampleCount,
    readContent: summarizeStep(read),
    requestUploadUrl: summarizeStep(request),
    put: summarizeStep(put),
    confirm: summarizeStep(confirm),
  };
}

function buildSubmission(
  agents: LoadReportAgent[],
  requestedAgents: number,
  writtenAt: string,
): LoadReportSubmission {
  const joined = agents.filter((agent) => agent.joinStatus === 'success');
  const signalTimes = joined.map((agent) => agent.signalReceivedAt).filter((value): value is string => value !== null);
  const finishTimes = joined.map((agent) => agent.finishedAt).filter((value): value is string => value !== null);
  const elapsed = joined
    .map((agent) => agent.elapsedFromSignalMs)
    .filter((value): value is number => value !== null);
  const anySignal = signalTimes.length > 0;
  const anyWaiting = joined.some((agent) => agent.collectionStatus === 'waiting');
  const phase: LoadReportSubmission['phase'] =
    joined.length === 0 || !anyWaiting
      ? anySignal || joined.length === 0
        ? 'completed'
        : 'waiting_for_signal'
      : anySignal
        ? 'in_progress'
        : 'waiting_for_signal';

  const signalFirstAt = minIso(signalTimes);
  const signalLastAt = maxIso(signalTimes);
  const lastFinish = maxIso(finishTimes);
  const finishedAt = phase === 'completed' ? lastFinish : null;
  let wallClockFromFirstSignalMs: number | null = null;
  if (signalFirstAt && phase === 'completed' && finishedAt) {
    wallClockFromFirstSignalMs = Date.parse(finishedAt) - Date.parse(signalFirstAt);
  } else if (signalFirstAt && phase === 'in_progress') {
    wallClockFromFirstSignalMs = Date.parse(writtenAt) - Date.parse(signalFirstAt);
  }

  const filesExpected = agents.reduce((sum, agent) => sum + agent.filesExpected, 0);
  const filesUploaded = agents.reduce((sum, agent) => sum + agent.filesUploaded, 0);
  const filesMissing = agents.reduce((sum, agent) => sum + agent.filesMissing, 0);
  const filesFailed = agents.reduce((sum, agent) => sum + agent.filesFailed, 0);
  const filesLost = agents.reduce((sum, agent) => sum + agent.filesLost, 0);
  const sizes = agents.flatMap((agent) =>
    agent.files
      .filter((file) => file.outcome === 'uploaded' && typeof file.byteLength === 'number')
      .map((file) => file.byteLength as number),
  );

  return {
    phase,
    signalFirstAt,
    signalLastAt,
    finishedAt,
    wallClockFromFirstSignalMs,
    avgElapsedFromSignalMs: elapsed.length > 0 ? elapsed.reduce((sum, value) => sum + value, 0) / elapsed.length : null,
    maxElapsedFromSignalMs: elapsed.length > 0 ? Math.max(...elapsed) : null,
    machinesRequested: requestedAgents,
    machinesJoined: joined.length,
    machinesComplete: agents.filter((agent) => agent.collectionStatus === 'complete').length,
    machinesUnverified: agents.filter((agent) => agent.collectionStatus === 'unverified').length,
    machinesLost: agents.filter((agent) => agent.lost).length,
    machinesWaiting: agents.filter((agent) => agent.collectionStatus === 'waiting').length,
    machinesNoDeliverables: agents.filter((agent) => agent.collectionStatus === 'no_deliverables').length,
    filesExpected,
    filesUploaded,
    filesMissing,
    filesFailed,
    filesLost,
    bytesUploaded: agents.reduce((sum, agent) => sum + agent.bytesUploaded, 0),
    avgBytesPerFile: sizes.length > 0 ? sizes.reduce((sum, value) => sum + value, 0) / sizes.length : null,
    minBytesPerFile: sizes.length > 0 ? Math.min(...sizes) : null,
    maxBytesPerFile: sizes.length > 0 ? Math.max(...sizes) : null,
    stepTimings: summarizeStepTimings(agents),
    archive: summarizeArchive(agents),
    allMachinesComplete: requestedAgents > 0 && agents.length === requestedAgents && agents.every((agent) => agent.complete),
    anyLost: agents.some((agent) => agent.lost) || filesLost > 0,
  };
}

export function buildLoadReport(
  input: LoadReportInput,
  host: LoadReportHost = currentHost(),
  writtenAt: string = new Date().toISOString(),
): LoadTestReport {
  const results = indexArchiveResults(input.archiveCheck?.items ?? []);
  const agents = input.agents.map((agent) => buildAgent(input, agent, results));
  const successes = agents.filter((agent) => agent.joinStatus === 'success');
  const failures = agents.filter((agent) => agent.joinStatus === 'error');
  const failuresByCode: Record<string, number> = {};
  for (const agent of failures) {
    const code = agent.errorCode ?? 'UNKNOWN';
    failuresByCode[code] = (failuresByCode[code] ?? 0) + 1;
  }

  const run = input.archiveCheck;
  return {
    schemaVersion: 4,
    writtenAt,
    host,
    setup: {
      sessionCode: input.sessionCode,
      backendUrl: input.backendUrl,
      requestedAgents: input.requestedAgents,
      simulateSubmission: input.simulateSubmission,
      keepAlive: input.keepAlive,
      startedAt: input.startedAt,
      joinFinishedAt: input.joinFinishedAt,
      fileSizeTargetBytes: input.fileSizeTargetBytes,
      archiveCheck: {
        enabled: run?.enabled ?? false,
        reason: run ? run.reason : null,
        waitedMs: run?.waitedMs ?? 0,
        timedOut: run?.timedOut ?? false,
      },
    },
    join: {
      succeeded: successes.length,
      failed: failures.length,
      batchElapsedMs: input.joinBatchElapsedMs,
      avgTimeToAckMs:
        successes.length > 0 ? successes.reduce((sum, agent) => sum + agent.timeToAckMs, 0) / successes.length : null,
      failuresByCode,
    },
    submission: input.simulateSubmission ? buildSubmission(agents, input.requestedAgents, writtenAt) : null,
    agents,
  };
}

function formatGib(bytes: number): string {
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GiB`;
}

function formatMs(value: number | null): string {
  if (value === null) {
    return '-';
  }
  return `${value} ms`;
}

function formatAvgMs(value: number | null): string {
  if (value === null) {
    return '-';
  }
  return `${value.toFixed(2)} ms`;
}

function formatStepCell(value: number | null): string {
  if (value === null) {
    return '-';
  }
  return `${Math.round(value)}`;
}

function stepStatDetail(stat: LoadReportStepTimingStat): string {
  if (stat.sampleCount === 0 || stat.avgMs === null) {
    return '-';
  }
  return `trung bình ${formatAvgMs(stat.avgMs)} (nhanh nhất ${formatMs(stat.minMs)}, chậm nhất ${formatMs(stat.maxMs)}, trên ${stat.sampleCount} file)`;
}

function stepTimingLines(summary: LoadReportStepTimingSummary): string[] {
  if (summary.sampleCount === 0) {
    return ['- Thời gian từng bước nộp: chưa đo được (không có file nào ghi timing)'];
  }
  return [
    `- Thời gian từng bước nộp (trung bình mỗi file, ${summary.sampleCount} file có đo):`,
    `  - Đọc nội dung: ${stepStatDetail(summary.readContent)}`,
    `  - Xin URL: ${stepStatDetail(summary.requestUploadUrl)}`,
    `  - PUT lên storage: ${stepStatDetail(summary.put)}`,
    `  - Xác nhận: ${stepStatDetail(summary.confirm)}`,
  ];
}

/** Tổng thời gian từng bước trên mọi file của một máy (cộng dồn nếu nhiều file). */
function agentStepTimings(agent: LoadReportAgent): LoadReportFileTimings {
  const sum = emptyTimingsAccum();
  for (const file of agent.files) {
    if (!file.timings) {
      continue;
    }
    addTiming(sum, 'readContentMs', file.timings.readContentMs);
    addTiming(sum, 'requestUploadUrlMs', file.timings.requestUploadUrlMs);
    addTiming(sum, 'putMs', file.timings.putMs);
    addTiming(sum, 'confirmMs', file.timings.confirmMs);
  }
  return {
    readContentMs: sum.readContentMs.count > 0 ? sum.readContentMs.total : null,
    requestUploadUrlMs: sum.requestUploadUrlMs.count > 0 ? sum.requestUploadUrlMs.total : null,
    putMs: sum.putMs.count > 0 ? sum.putMs.total : null,
    confirmMs: sum.confirmMs.count > 0 ? sum.confirmMs.total : null,
  };
}

type TimingAccum = { total: number; count: number };
type TimingsAccum = Record<keyof LoadReportFileTimings, TimingAccum>;

function emptyTimingsAccum(): TimingsAccum {
  return {
    readContentMs: { total: 0, count: 0 },
    requestUploadUrlMs: { total: 0, count: 0 },
    putMs: { total: 0, count: 0 },
    confirmMs: { total: 0, count: 0 },
  };
}

function addTiming(sum: TimingsAccum, key: keyof LoadReportFileTimings, value: number | null): void {
  if (value === null) {
    return;
  }
  sum[key].total += value;
  sum[key].count += 1;
}

function cell(value: string): string {
  return value.replace(/\|/g, '/').replace(/\r?\n/g, ' ');
}

function duLabel(status: CollectionStatus): string {
  switch (status) {
    case 'complete':
      return 'có';
    case 'unverified':
      return 'nộp đủ, chưa kiểm nội dung';
    case 'lost':
      return 'không';
    case 'waiting':
      return 'chưa';
    case 'no_deliverables':
      return 'không có file bắt buộc';
    case 'not_run':
      return 'không chạy nộp';
  }
}

function matLabel(status: CollectionStatus): string {
  switch (status) {
    case 'complete':
    case 'unverified':
    case 'no_deliverables':
      return 'không';
    case 'lost':
      return 'có';
    case 'waiting':
      return 'chưa';
    case 'not_run':
      return 'không chạy nộp';
  }
}

function phaseLabel(phase: LoadReportSubmission['phase']): string {
  switch (phase) {
    case 'waiting_for_signal':
      return 'đang chờ lệnh thu bài';
    case 'in_progress':
      return 'đang nộp';
    case 'completed':
      return 'đã xong';
  }
}

function yesNo(value: boolean): string {
  return value ? 'có' : 'không';
}

function archiveStateLabel(state: FileArchiveState): string {
  switch (state) {
    case 'not_applicable':
      return '-';
    case 'passed':
      return 'đủ entry';
    case 'failed':
      return 'thiếu entry';
    case 'unreadable':
      return 'không đọc được';
    case 'pending':
      return 'đang chờ kiểm';
    case 'unchecked':
      return 'chưa kiểm';
    case 'no_result':
      return 'không có kết quả';
  }
}

function lostKindLabel(file: LoadReportFile): string {
  if (file.outcome === 'missing') return 'thiếu';
  if (file.outcome === 'failed') return 'lỗi';
  if (file.archive === 'failed') return 'thiếu entry';
  return 'không đọc được';
}

function lostReason(file: LoadReportFile): string {
  if (file.outcome === 'missing' || file.outcome === 'failed') {
    return file.reason ?? '-';
  }
  if (file.archive === 'failed') {
    return `thiếu: ${file.archiveMissingEntries.join(', ') || '(không rõ)'}`;
  }
  return file.archiveError ?? '-';
}

function archiveRunLine(run: LoadReportSetup['archiveCheck']): string {
  if (!run.enabled) {
    return `- Kiểm nội dung file nén: không kiểm được. ${run.reason ?? ''}`.trim();
  }
  const waited = `chờ ${run.waitedMs} ms`;
  return run.timedOut
    ? `- Kiểm nội dung file nén: hết thời gian chờ (${waited}), vẫn còn bài đang chờ kiểm.`
    : `- Kiểm nội dung file nén: đã kiểm xong (${waited}).`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${Math.round(bytes)} byte`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface DeliverableSizeRow {
  /** Tên mẫu, MSSV đã thay bằng {MSSV}. */
  filename: string;
  count: number;
  min: number;
  avg: number;
  max: number;
  total: number;
}

/** Gom dung lượng các file nộp thành công theo deliverable. */
export function deliverableSizeRows(agents: LoadReportAgent[]): DeliverableSizeRow[] {
  const groups = new Map<string, { label: string; sizes: number[] }>();
  for (const agent of agents) {
    for (const file of agent.files) {
      if (file.outcome !== 'uploaded' || typeof file.byteLength !== 'number') {
        continue;
      }
      const label = file.filename.split(agent.studentId).join('{MSSV}');
      const group = groups.get(file.deliverableId) ?? { label, sizes: [] };
      group.sizes.push(file.byteLength);
      groups.set(file.deliverableId, group);
    }
  }
  return [...groups.values()].map(({ label, sizes }) => {
    const total = sizes.reduce((sum, value) => sum + value, 0);
    return {
      filename: label,
      count: sizes.length,
      min: Math.min(...sizes),
      avg: total / sizes.length,
      max: Math.max(...sizes),
      total,
    };
  });
}

export function renderLoadReportMarkdown(report: LoadTestReport): string {
  const { host, setup, join, submission } = report;
  const lines: string[] = [
    '# Biên bản kiểm thử chịu tải',
    '',
    '## Máy chạy thử',
    '',
    `- Máy: ${cell(host.hostname)}`,
    `- CPU: ${cell(host.cpuModel)} (${host.logicalCpus} luồng)`,
    `- RAM: ${formatGib(host.totalMemoryBytes)}`,
    `- Hệ điều hành: ${host.platform} ${host.release}`,
    '',
    '## Thiết lập',
    '',
    `- Mã phiên: ${cell(setup.sessionCode)}`,
    `- Backend: ${cell(setup.backendUrl)}`,
    `- Số máy yêu cầu: ${setup.requestedAgents}`,
    `- Giả lập nộp bài: ${yesNo(setup.simulateSubmission)}`,
    `- Giữ kết nối: ${yesNo(setup.keepAlive)}`,
    `- Đệm file nộp tới tối thiểu: ${
      setup.fileSizeTargetBytes === null ? 'không đệm (nội dung giả vài trăm byte)' : `${formatBytes(setup.fileSizeTargetBytes)} mỗi file`
    }`,
    `- Bắt đầu chạy: ${setup.startedAt}`,
    `- Join xong: ${setup.joinFinishedAt}`,
    `- Ghi biên bản: ${report.writtenAt}`,
    '',
    '## Tham gia phiên',
    '',
    `- Thành công: ${join.succeeded}/${setup.requestedAgents}`,
    `- Thất bại: ${join.failed}`,
    `- Thời gian cả đợt join: ${formatMs(join.batchElapsedMs)}`,
    `- Thời gian ack trung bình: ${join.avgTimeToAckMs === null ? '-' : `${join.avgTimeToAckMs.toFixed(2)} ms`}`,
  ];

  const failureEntries = Object.entries(join.failuresByCode);
  if (failureEntries.length > 0) {
    lines.push('- Mã lỗi join:');
    for (const [code, count] of failureEntries) {
      lines.push(`  - ${code}: ${count}`);
    }
  }

  lines.push('', '## Nộp bài', '');
  if (!submission) {
    lines.push('Lượt này không bật giả lập nộp bài, nên không có số liệu thu bài.');
  } else {
    const archive = submission.archive;
    lines.push(
      `- Trạng thái đợt nộp: ${phaseLabel(submission.phase)}`,
      `- Nhận lệnh sớm nhất: ${submission.signalFirstAt ?? '-'}`,
      `- Nhận lệnh muộn nhất: ${submission.signalLastAt ?? '-'}`,
      `- Kết thúc (máy cuối nộp xong): ${submission.finishedAt ?? '-'}`,
      `- Thời gian từ lệnh sớm nhất đến lúc kết thúc: ${formatMs(submission.wallClockFromFirstSignalMs)}`,
      `- Thời gian nộp trung bình mỗi máy (từ lúc nhận lệnh): ${
        submission.avgElapsedFromSignalMs === null ? '-' : `${submission.avgElapsedFromSignalMs.toFixed(2)} ms`
      }`,
      `- Thời gian nộp lâu nhất một máy: ${formatMs(submission.maxElapsedFromSignalMs)}`,
      ...stepTimingLines(submission.stepTimings),
      `- Máy đã vào phiên: ${submission.machinesJoined}/${submission.machinesRequested}`,
      `- Máy nộp đủ: ${submission.machinesComplete}/${submission.machinesRequested}`,
      `- Máy nộp đủ file nhưng chưa kiểm nội dung: ${submission.machinesUnverified}`,
      `- Máy bị mất bài: ${submission.machinesLost}`,
      `- Máy còn chờ: ${submission.machinesWaiting}`,
      `- Máy không có file bắt buộc: ${submission.machinesNoDeliverables}`,
      `- File đã lưu: ${submission.filesUploaded}/${submission.filesExpected}`,
      `- File bị mất: ${submission.filesLost} (thiếu ${submission.filesMissing}, lỗi ${submission.filesFailed}, server báo thiếu entry hoặc không đọc được: ${
        submission.filesLost - submission.filesMissing - submission.filesFailed
      })`,
      archiveRunLine(setup.archiveCheck),
      `- Kết quả kiểm nội dung: đạt ${archive.passed}, thiếu entry ${archive.failed}, không đọc được ${archive.unreadable}, còn chờ ${archive.pending}, chưa có kết quả ${archive.unchecked}`,
      `- Dung lượng đã lưu: ${formatBytes(submission.bytesUploaded)} (trung bình ${
        submission.avgBytesPerFile === null ? '-' : formatBytes(submission.avgBytesPerFile)
      } mỗi file, nhỏ nhất ${submission.minBytesPerFile === null ? '-' : formatBytes(submission.minBytesPerFile)}, lớn nhất ${
        submission.maxBytesPerFile === null ? '-' : formatBytes(submission.maxBytesPerFile)
      })`,
      `- Cả phòng nộp đủ: ${yesNo(submission.allMachinesComplete)}`,
      `- Có bài bị mất: ${yesNo(submission.anyLost)}`,
      '',
      'Thời gian tính từ lúc từng máy nhận `exam:finalize`, không tính khoảng chờ trước lệnh đó.',
      'Thời gian từng bước là trung bình trên từng file đã đo được bước đó: đọc nội dung (tạo/đọc file), xin URL (`submission:request-upload-url`), PUT lên storage, xác nhận (`submission:confirm`).',
      setup.fileSizeTargetBytes === null
        ? 'File nộp là nội dung giả sinh trong bộ nhớ (vài trăm byte mỗi file; .zip là zip thật chứa đúng các entry khai báo). File .rar vẫn là text giả nên server luôn báo không đọc được.'
        : 'File nộp là nội dung giả sinh trong bộ nhớ, đã đệm tới kích thước tối thiểu ở trên (.zip là zip thật chứa đúng các entry khai báo). File .rar vẫn là text giả nên server luôn báo không đọc được.',
      setup.fileSizeTargetBytes === null
        ? 'Dung lượng là kích thước thực tế đã PUT lên server. File giả nhỏ hơn nhiều so với bài thật, nên số này không đại diện cho dung lượng bài thật.'
        : 'Dung lượng là kích thước thực tế đã PUT lên server, gồm phần đệm. Số này do cờ đệm quyết định, không phải dung lượng bài thật của sinh viên.',
      'File kỳ vọng chỉ tính trên máy đã nhận danh sách file lúc join.',
    );
  }

  lines.push(
    '',
    '## Từng máy',
    '',
    '| # | MSSV | Join | Lỗi | Nhận lệnh | Kết thúc | Từ lệnh đến xong (ms) | Đọc (ms) | Xin URL (ms) | PUT (ms) | Xác nhận (ms) | File lưu | Dung lượng | Nội dung | Đủ | Mất |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  );
  for (const agent of report.agents) {
    const fileCell =
      agent.collectionStatus === 'not_run' || agent.filesExpected === 0
        ? '-'
        : `${agent.filesUploaded}/${agent.filesExpected}`;
    const contentCell = agent.files.some((file) => file.archive !== 'not_applicable')
      ? agent.files
          .filter((file) => file.archive !== 'not_applicable')
          .map((file) => archiveStateLabel(file.archive))
          .join('; ')
      : '-';
    const step = agentStepTimings(agent);
    lines.push(
      `| ${agent.index} | ${cell(agent.studentId)} | ${agent.joinStatus === 'success' ? 'OK' : 'LỖI'} | ${cell(
        agent.errorCode ?? '-',
      )} | ${agent.signalReceivedAt ?? '-'} | ${agent.finishedAt ?? '-'} | ${
        agent.elapsedFromSignalMs ?? '-'
      } | ${formatStepCell(step.readContentMs)} | ${formatStepCell(step.requestUploadUrlMs)} | ${formatStepCell(
        step.putMs,
      )} | ${formatStepCell(step.confirmMs)} | ${fileCell} | ${
        agent.bytesUploaded > 0 ? formatBytes(agent.bytesUploaded) : '-'
      } | ${cell(contentCell)} | ${duLabel(agent.collectionStatus)} | ${matLabel(agent.collectionStatus)} |`,
    );
  }

  const sizeRows = deliverableSizeRows(report.agents);
  lines.push('', '## Kích thước file theo deliverable', '');
  if (sizeRows.length === 0) {
    lines.push('Chưa có file nào nộp thành công để đo kích thước.');
  } else {
    lines.push(
      'Kích thước là số byte thực tế đã PUT lên server. Với .zip, đó là kích thước zip nén.',
      '',
      '| File | Số file | Nhỏ nhất | Trung bình | Lớn nhất | Tổng |',
      '| --- | --- | --- | --- | --- | --- |',
    );
    for (const row of sizeRows) {
      lines.push(
        `| ${cell(row.filename)} | ${row.count} | ${formatBytes(row.min)} | ${formatBytes(row.avg)} | ${formatBytes(row.max)} | ${formatBytes(row.total)} |`,
      );
    }
  }

  const lostFiles = report.agents.flatMap((agent) =>
    agent.files.filter((file) => file.lost).map((file) => ({ studentId: agent.studentId, file })),
  );
  lines.push('', '## File không lưu được hoặc không đủ nội dung', '');
  if (lostFiles.length === 0) {
    lines.push('Không có file bị mất.');
  } else {
    lines.push('| MSSV | File | Kết quả | Lý do |', '| --- | --- | --- | --- |');
    for (const row of lostFiles) {
      lines.push(
        `| ${cell(row.studentId)} | ${cell(row.file.filename)} | ${lostKindLabel(row.file)} | ${cell(lostReason(row.file))} |`,
      );
    }
  }

  const lostMachines = report.agents.filter((agent) => agent.lost && agent.filesLost === 0);
  if (lostMachines.length > 0) {
    lines.push('', '## Máy không thu được bài', '');
    for (const agent of lostMachines) {
      const reason = agent.errorCode ? `${agent.errorCode}: ${agent.errorMessage ?? ''}`.trim() : 'không vào phiên';
      lines.push(`- ${agent.studentId}: ${cell(reason)}`);
    }
  }

  lines.push('');
  return lines.join('\n');
}

export function loadReportBasename(report: LoadTestReport): string {
  const session = report.setup.sessionCode.replace(/[^A-Za-z0-9_-]/g, '') || 'session';
  const stamp = report.setup.startedAt.replace(/[:.]/g, '-');
  return `${stamp}_${session}_n${report.setup.requestedAgents}`;
}

export function writeLoadReport(report: LoadTestReport, dir: string): { jsonPath: string; mdPath: string } {
  mkdirSync(dir, { recursive: true });
  const base = loadReportBasename(report);
  const jsonPath = join(dir, `${base}.json`);
  const mdPath = join(dir, `${base}.md`);
  writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  writeFileSync(mdPath, renderLoadReportMarkdown(report), 'utf8');
  return { jsonPath, mdPath };
}
