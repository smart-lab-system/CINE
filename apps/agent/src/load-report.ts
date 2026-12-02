/**
 * Biên bản một lượt mock-agent.
 *
 * Ghi lại thiết lập, số máy, từng bài nộp, mốc nhận lệnh `exam:finalize`,
 * mốc kết thúc, và bài nào đủ / mất. Thời gian nộp tính từ lúc socket nhận
 * lệnh, không tính khoảng ngồi chờ giảng viên bấm chốt bài.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { hostname, cpus, platform, release, totalmem } from 'node:os';
import { join } from 'node:path';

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
}

export interface LoadReportExpectedFile {
  filename: string;
  deliverableId: string;
  deliverableType: string;
}

export interface LoadReportProducedFile extends LoadReportExpectedFile {
  outcome: 'uploaded' | 'missing' | 'failed';
  byteLength?: number;
  reason?: string;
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
  agents: LoadReportAgentInput[];
}

export type CollectionStatus = 'not_run' | 'waiting' | 'complete' | 'lost' | 'no_deliverables';

export interface LoadReportFile extends LoadReportExpectedFile {
  outcome: 'uploaded' | 'missing' | 'failed' | 'not_attempted';
  byteLength?: number;
  reason?: string;
  stored: boolean;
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
  files: LoadReportFile[];
}

export interface LoadReportJoin {
  succeeded: number;
  failed: number;
  batchElapsedMs: number;
  avgTimeToAckMs: number | null;
  failuresByCode: Record<string, number>;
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
  machinesLost: number;
  machinesWaiting: number;
  machinesNoDeliverables: number;
  filesExpected: number;
  filesUploaded: number;
  filesMissing: number;
  filesFailed: number;
  filesLost: number;
  allMachinesComplete: boolean;
  anyLost: boolean;
}

export interface LoadTestReport {
  schemaVersion: 1;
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

function resolveFiles(agent: LoadReportAgentInput): LoadReportFile[] {
  const produced = agent.submission?.files ?? [];
  if (produced.length > 0) {
    return produced.map((file) => ({
      filename: file.filename,
      deliverableId: file.deliverableId,
      deliverableType: file.deliverableType,
      outcome: file.outcome,
      byteLength: file.byteLength,
      reason: file.reason,
      stored: file.outcome === 'uploaded',
      lost: file.outcome === 'missing' || file.outcome === 'failed',
    }));
  }

  if (agent.submission?.settled && agent.expectedFiles.length > 0) {
    const reason = agent.submission.uploadError ?? 'không có kết quả từng file';
    return agent.expectedFiles.map((file) => ({
      ...file,
      outcome: 'failed' as const,
      reason,
      stored: false,
      lost: true,
    }));
  }

  return agent.expectedFiles.map((file) => ({
    ...file,
    outcome: 'not_attempted' as const,
    stored: false,
    lost: false,
  }));
}

function collectionStatus(input: LoadReportInput, agent: LoadReportAgentInput, files: LoadReportFile[]): CollectionStatus {
  if (!input.simulateSubmission) {
    return 'not_run';
  }
  if (agent.joinStatus !== 'success') {
    return 'lost';
  }
  if (!agent.submission?.settled) {
    return 'waiting';
  }
  if (files.length === 0) {
    return 'no_deliverables';
  }
  if (files.every((file) => file.outcome === 'uploaded')) {
    return 'complete';
  }
  return 'lost';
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

function buildAgent(input: LoadReportInput, agent: LoadReportAgentInput): LoadReportAgent {
  const files = resolveFiles(agent);
  const status = collectionStatus(input, agent, files);
  const filesUploaded = files.filter((file) => file.outcome === 'uploaded').length;
  const filesMissing = files.filter((file) => file.outcome === 'missing').length;
  const filesFailed = files.filter((file) => file.outcome === 'failed').length;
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
    filesLost: filesMissing + filesFailed,
    files,
  };
}

function buildSubmission(agents: LoadReportAgent[], requestedAgents: number, writtenAt: string): LoadReportSubmission {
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
  const filesLost = filesMissing + filesFailed;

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
    machinesLost: agents.filter((agent) => agent.lost).length,
    machinesWaiting: agents.filter((agent) => agent.collectionStatus === 'waiting').length,
    machinesNoDeliverables: agents.filter((agent) => agent.collectionStatus === 'no_deliverables').length,
    filesExpected,
    filesUploaded,
    filesMissing,
    filesFailed,
    filesLost,
    allMachinesComplete: requestedAgents > 0 && agents.length === requestedAgents && agents.every((agent) => agent.complete),
    anyLost: agents.some((agent) => agent.lost) || filesLost > 0,
  };
}

export function buildLoadReport(
  input: LoadReportInput,
  host: LoadReportHost = currentHost(),
  writtenAt: string = new Date().toISOString(),
): LoadTestReport {
  const agents = input.agents.map((agent) => buildAgent(input, agent));
  const successes = agents.filter((agent) => agent.joinStatus === 'success');
  const failures = agents.filter((agent) => agent.joinStatus === 'error');
  const failuresByCode: Record<string, number> = {};
  for (const agent of failures) {
    const code = agent.errorCode ?? 'UNKNOWN';
    failuresByCode[code] = (failuresByCode[code] ?? 0) + 1;
  }

  return {
    schemaVersion: 1,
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

function cell(value: string): string {
  return value.replace(/\|/g, '/').replace(/\r?\n/g, ' ');
}

function duLabel(status: CollectionStatus): string {
  switch (status) {
    case 'complete':
      return 'có';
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
      return 'không';
    case 'lost':
      return 'có';
    case 'waiting':
      return 'chưa';
    case 'no_deliverables':
      return 'không';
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
      `- Máy đã vào phiên: ${submission.machinesJoined}/${submission.machinesRequested}`,
      `- Máy nộp đủ: ${submission.machinesComplete}/${submission.machinesRequested}`,
      `- Máy bị mất bài: ${submission.machinesLost}`,
      `- Máy còn chờ: ${submission.machinesWaiting}`,
      `- Máy không có file bắt buộc: ${submission.machinesNoDeliverables}`,
      `- File đã lưu: ${submission.filesUploaded}/${submission.filesExpected}`,
      `- File bị mất: ${submission.filesLost} (thiếu ${submission.filesMissing}, lỗi ${submission.filesFailed})`,
      `- Cả phòng nộp đủ: ${yesNo(submission.allMachinesComplete)}`,
      `- Có bài bị mất: ${yesNo(submission.anyLost)}`,
      '',
      'Thời gian tính từ lúc từng máy nhận `exam:finalize`, không tính khoảng chờ trước lệnh đó.',
      'File nộp là nội dung giả sinh trong bộ nhớ (vài trăm byte mỗi file), đo độ nghẽn giao thức nộp bài.',
      'File kỳ vọng chỉ tính trên máy đã nhận danh sách file lúc join.',
    );
  }

  lines.push(
    '',
    '## Từng máy',
    '',
    '| # | MSSV | Join | Lỗi | Nhận lệnh | Kết thúc | Từ lệnh đến xong (ms) | File lưu | Đủ | Mất |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  );
  for (const agent of report.agents) {
    const fileCell =
      agent.collectionStatus === 'not_run' || agent.filesExpected === 0
        ? '-'
        : `${agent.filesUploaded}/${agent.filesExpected}`;
    lines.push(
      `| ${agent.index} | ${cell(agent.studentId)} | ${agent.joinStatus === 'success' ? 'OK' : 'LỖI'} | ${cell(
        agent.errorCode ?? '-',
      )} | ${agent.signalReceivedAt ?? '-'} | ${agent.finishedAt ?? '-'} | ${
        agent.elapsedFromSignalMs ?? '-'
      } | ${fileCell} | ${duLabel(agent.collectionStatus)} | ${matLabel(agent.collectionStatus)} |`,
    );
  }

  const lostFiles = report.agents.flatMap((agent) =>
    agent.files
      .filter((file) => file.lost)
      .map((file) => ({ studentId: agent.studentId, file })),
  );
  lines.push('', '## File không lưu được', '');
  if (lostFiles.length === 0) {
    lines.push('Không có file bị mất.');
  } else {
    lines.push('| MSSV | File | Kết quả | Lý do |', '| --- | --- | --- | --- |');
    for (const row of lostFiles) {
      const outcome = row.file.outcome === 'missing' ? 'thiếu' : 'lỗi';
      lines.push(`| ${cell(row.studentId)} | ${cell(row.file.filename)} | ${outcome} | ${cell(row.file.reason ?? '-')} |`);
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
