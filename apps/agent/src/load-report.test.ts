import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildLoadReport,
  loadReportBasename,
  writeLoadReport,
  type LoadReportHost,
  type LoadReportInput,
} from './load-report';

const host: LoadReportHost = {
  hostname: 'lab-laptop',
  platform: 'win32',
  release: '10.0.26300',
  cpuModel: 'AMD Ryzen 7 5800H',
  logicalCpus: 16,
  totalMemoryBytes: 64 * 1024 * 1024 * 1024,
};

const writtenAt = '2026-12-03T00:00:10.000Z';

function input(overrides: Partial<LoadReportInput> = {}): LoadReportInput {
  return {
    sessionCode: 'ABCD12',
    backendUrl: 'http://localhost:4000',
    requestedAgents: 2,
    simulateSubmission: true,
    keepAlive: true,
    startedAt: '2026-12-03T00:00:00.000Z',
    joinFinishedAt: '2026-12-03T00:00:01.000Z',
    joinBatchElapsedMs: 1000,
    agents: [],
    ...overrides,
  };
}

describe('buildLoadReport', () => {
  it('measures the batch from the first finalize signal to the last finish', () => {
    const report = buildLoadReport(
      input({
        agents: [
          {
            index: 1,
            studentId: 'MSSVTEST01',
            fullName: 'Sinh viên test 01',
            joinStatus: 'success',
            timeToAckMs: 40,
            expectedFiles: [{ filename: 'bai.docx', deliverableId: 'd1', deliverableType: 'docx' }],
            submission: {
              signalReceivedAt: '2026-12-03T00:00:02.000Z',
              finishedAt: '2026-12-03T00:00:02.500Z',
              elapsedFromSignalMs: 500,
              settled: true,
              files: [
                {
                  filename: 'bai.docx',
                  deliverableId: 'd1',
                  deliverableType: 'docx',
                  outcome: 'uploaded',
                  byteLength: 120,
                },
              ],
            },
          },
          {
            index: 2,
            studentId: 'MSSVTEST02',
            fullName: 'Sinh viên test 02',
            joinStatus: 'success',
            timeToAckMs: 55,
            expectedFiles: [{ filename: 'bai.docx', deliverableId: 'd1', deliverableType: 'docx' }],
            submission: {
              signalReceivedAt: '2026-12-03T00:00:02.100Z',
              finishedAt: '2026-12-03T00:00:02.900Z',
              elapsedFromSignalMs: 800,
              settled: true,
              files: [
                {
                  filename: 'bai.docx',
                  deliverableId: 'd1',
                  deliverableType: 'docx',
                  outcome: 'uploaded',
                  byteLength: 120,
                },
              ],
            },
          },
        ],
      }),
      host,
      writtenAt,
    );

    expect(report.submission).toMatchObject({
      phase: 'completed',
      signalFirstAt: '2026-12-03T00:00:02.000Z',
      signalLastAt: '2026-12-03T00:00:02.100Z',
      finishedAt: '2026-12-03T00:00:02.900Z',
      wallClockFromFirstSignalMs: 900,
      machinesComplete: 2,
      machinesLost: 0,
      filesUploaded: 2,
      filesLost: 0,
      allMachinesComplete: true,
      anyLost: false,
    });
    expect(report.agents.every((agent) => agent.complete && !agent.lost)).toBe(true);
  });

  it('counts a failed join and a failed file as lost, and a waiting agent as not lost yet', () => {
    const report = buildLoadReport(
      input({
        requestedAgents: 3,
        agents: [
          {
            index: 1,
            studentId: 'MSSVTEST01',
            fullName: 'Sinh viên test 01',
            joinStatus: 'error',
            timeToAckMs: 12,
            errorCode: 'NOT_ENROLLED',
            errorMessage: 'không có trong danh sách',
            expectedFiles: [],
            submission: null,
          },
          {
            index: 2,
            studentId: 'MSSVTEST02',
            fullName: 'Sinh viên test 02',
            joinStatus: 'success',
            timeToAckMs: 20,
            expectedFiles: [
              { filename: 'a.docx', deliverableId: 'd1', deliverableType: 'docx' },
              { filename: 'b.docx', deliverableId: 'd2', deliverableType: 'docx' },
            ],
            submission: {
              signalReceivedAt: '2026-12-03T00:00:03.000Z',
              finishedAt: '2026-12-03T00:00:03.400Z',
              elapsedFromSignalMs: 400,
              settled: true,
              files: [
                {
                  filename: 'a.docx',
                  deliverableId: 'd1',
                  deliverableType: 'docx',
                  outcome: 'uploaded',
                  byteLength: 10,
                },
                {
                  filename: 'b.docx',
                  deliverableId: 'd2',
                  deliverableType: 'docx',
                  outcome: 'failed',
                  reason: 'PUT trả về HTTP 500',
                },
              ],
            },
          },
          {
            index: 3,
            studentId: 'MSSVTEST03',
            fullName: 'Sinh viên test 03',
            joinStatus: 'success',
            timeToAckMs: 22,
            expectedFiles: [{ filename: 'a.docx', deliverableId: 'd1', deliverableType: 'docx' }],
            submission: {
              signalReceivedAt: null,
              finishedAt: null,
              elapsedFromSignalMs: null,
              settled: false,
              files: [],
            },
          },
        ],
      }),
      host,
      writtenAt,
    );

    expect(report.submission).toMatchObject({
      phase: 'in_progress',
      wallClockFromFirstSignalMs: 7000,
      machinesJoined: 2,
      machinesComplete: 0,
      machinesLost: 2,
      machinesWaiting: 1,
      filesUploaded: 1,
      filesLost: 1,
      allMachinesComplete: false,
      anyLost: true,
    });
    expect(report.agents[0]).toMatchObject({ lost: true, complete: false, collectionStatus: 'lost' });
    expect(report.agents[1]).toMatchObject({ lost: true, complete: false, filesLost: 1 });
    expect(report.agents[2]).toMatchObject({ lost: false, complete: false, collectionStatus: 'waiting' });
    expect(report.agents[2].files[0]).toMatchObject({ outcome: 'not_attempted', lost: false });
  });

  it('marks every expected file lost when the upload loop throws before per-file results', () => {
    const report = buildLoadReport(
      input({
        requestedAgents: 1,
        agents: [
          {
            index: 1,
            studentId: 'MSSVTEST01',
            fullName: 'Sinh viên test 01',
            joinStatus: 'success',
            timeToAckMs: 10,
            expectedFiles: [{ filename: 'bai.docx', deliverableId: 'd1', deliverableType: 'docx' }],
            submission: {
              signalReceivedAt: '2026-12-03T00:00:03.000Z',
              finishedAt: '2026-12-03T00:00:03.050Z',
              elapsedFromSignalMs: 50,
              settled: true,
              uploadError: 'socket đã đóng',
              files: [],
            },
          },
        ],
      }),
      host,
      writtenAt,
    );

    expect(report.agents[0].files[0]).toMatchObject({
      outcome: 'failed',
      lost: true,
      reason: 'socket đã đóng',
    });
    expect(report.submission?.anyLost).toBe(true);
    expect(report.submission?.allMachinesComplete).toBe(false);
  });

  it('omits submission numbers when the run did not simulate uploads', () => {
    const report = buildLoadReport(
      input({
        simulateSubmission: false,
        keepAlive: false,
        requestedAgents: 1,
        agents: [
          {
            index: 1,
            studentId: 'MSSVTEST01',
            fullName: 'Sinh viên test 01',
            joinStatus: 'success',
            timeToAckMs: 15,
            expectedFiles: [],
            submission: null,
          },
        ],
      }),
      host,
      writtenAt,
    );

    expect(report.submission).toBeNull();
    expect(report.agents[0].collectionStatus).toBe('not_run');
    expect(report.agents[0].lost).toBe(false);
  });
});

describe('writeLoadReport', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs) {
      rmSync(dir, { recursive: true, force: true });
    }
    dirs.length = 0;
  });

  it('writes json and markdown under a stable name and overwrites the same run', () => {
    const dir = mkdtempSync(join(tmpdir(), 'load-report-'));
    dirs.push(dir);
    const report = buildLoadReport(
      input({
        requestedAgents: 1,
        agents: [
          {
            index: 1,
            studentId: 'MSSVTEST01',
            fullName: 'Sinh viên test 01',
            joinStatus: 'success',
            timeToAckMs: 10,
            expectedFiles: [{ filename: 'bai.docx', deliverableId: 'd1', deliverableType: 'docx' }],
            submission: {
              signalReceivedAt: '2026-12-03T00:00:02.000Z',
              finishedAt: '2026-12-03T00:00:02.200Z',
              elapsedFromSignalMs: 200,
              settled: true,
              files: [
                {
                  filename: 'bai.docx',
                  deliverableId: 'd1',
                  deliverableType: 'docx',
                  outcome: 'uploaded',
                  byteLength: 80,
                },
              ],
            },
          },
        ],
      }),
      host,
      writtenAt,
    );

    const first = writeLoadReport(report, dir);
    const second = writeLoadReport(report, dir);
    expect(second).toEqual(first);
    expect(loadReportBasename(report)).toBe('2026-12-03T00-00-00-000Z_ABCD12_n1');
    const markdown = readFileSync(first.mdPath, 'utf8');
    expect(markdown).toContain('ABCD12');
    expect(markdown).toContain('MSSVTEST01');
    expect(markdown).toContain('Cả phòng nộp đủ: có');
    expect(markdown).toContain('Có bài bị mất: không');
    expect(markdown).not.toContain('\u2014');
    const saved = JSON.parse(readFileSync(first.jsonPath, 'utf8')) as { setup: { requestedAgents: number } };
    expect(saved.setup.requestedAgents).toBe(1);
  });
});
