import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildLoadReport,
  deliverableSizeRows,
  loadReportBasename,
  renderLoadReportMarkdown,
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
    fileSizeTargetBytes: null,
    agents: [],
    archiveCheck: null,
    ...overrides,
  };
}

function zipAgent(
  studentId: string,
  filesOutcome: 'uploaded' | 'failed' = 'uploaded',
): LoadReportInput['agents'][number] {
  return {
    index: 1,
    studentId,
    fullName: `Sinh viên ${studentId}`,
    joinStatus: 'success',
    timeToAckMs: 10,
    expectedFiles: [
      {
        filename: 'BaiThi.zip',
        deliverableId: 'z1',
        deliverableType: 'code_project',
        entries: ['Main.java', 'BaoCao.docx'],
      },
    ],
    submission: {
      signalReceivedAt: '2026-12-03T00:00:02.000Z',
      finishedAt: '2026-12-03T00:00:02.300Z',
      elapsedFromSignalMs: 300,
      settled: true,
      files: [
        {
          filename: 'BaiThi.zip',
          deliverableId: 'z1',
          deliverableType: 'code_project',
          outcome: filesOutcome,
          byteLength: filesOutcome === 'uploaded' ? 400 : undefined,
          reason: filesOutcome === 'failed' ? 'PUT trả về HTTP 500' : undefined,
        },
      ],
    },
  };
}

function archiveRun(
  items: Array<{
    studentMssv: string;
    status: 'pending' | 'passed' | 'failed' | 'unreadable';
    missing?: string[];
    error?: string | null;
  }>,
  overrides: { enabled?: boolean; timedOut?: boolean; reason?: string | null } = {},
): NonNullable<LoadReportInput['archiveCheck']> {
  return {
    enabled: overrides.enabled ?? true,
    reason: overrides.reason ?? null,
    waitedMs: 4000,
    timedOut: overrides.timedOut ?? false,
    items: items.map((item) => ({
      studentMssv: item.studentMssv,
      requiredDeliverableId: 'z1',
      archiveCheckStatus: item.status,
      archiveMissingEntries: item.missing ?? null,
      archiveCheckError: item.error ?? null,
    })),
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

describe('archive content check on zip deliverables', () => {
  it('a zip the server marks as missing entries makes the machine lost, not complete', () => {
    const report = buildLoadReport(
      input({
        requestedAgents: 1,
        archiveCheck: archiveRun([{ studentMssv: 'MSSVTEST01', status: 'failed', missing: ['Main.java'] }]),
        agents: [zipAgent('MSSVTEST01')],
      }),
      host,
      writtenAt,
    );

    expect(report.agents[0]).toMatchObject({ collectionStatus: 'lost', lost: true, complete: false, filesLost: 1 });
    expect(report.agents[0].files[0]).toMatchObject({
      archive: 'failed',
      archiveMissingEntries: ['Main.java'],
      lost: true,
    });
    expect(report.submission).toMatchObject({
      machinesLost: 1,
      filesLost: 1,
      allMachinesComplete: false,
      anyLost: true,
      archive: { checked: 1, passed: 0, failed: 1 },
    });
  });

  it('a zip the server passes makes the machine complete', () => {
    const report = buildLoadReport(
      input({
        requestedAgents: 1,
        archiveCheck: archiveRun([{ studentMssv: 'MSSVTEST01', status: 'passed' }]),
        agents: [zipAgent('MSSVTEST01')],
      }),
      host,
      writtenAt,
    );

    expect(report.agents[0]).toMatchObject({ collectionStatus: 'complete', complete: true, lost: false });
    expect(report.submission).toMatchObject({ allMachinesComplete: true, anyLost: false, archive: { passed: 1 } });
  });

  it('a zip the server cannot open counts as lost', () => {
    const report = buildLoadReport(
      input({
        requestedAgents: 1,
        archiveCheck: archiveRun([
          { studentMssv: 'MSSVTEST01', status: 'unreadable', error: 'Không mở được file nén: header lỗi' },
        ]),
        agents: [zipAgent('MSSVTEST01')],
      }),
      host,
      writtenAt,
    );

    expect(report.agents[0]).toMatchObject({ collectionStatus: 'lost', lost: true });
    expect(report.agents[0].files[0].archiveError).toBe('Không mở được file nén: header lỗi');
  });

  it('a server result still pending after the wait leaves the machine waiting, not lost', () => {
    const report = buildLoadReport(
      input({
        requestedAgents: 1,
        archiveCheck: archiveRun([{ studentMssv: 'MSSVTEST01', status: 'pending' }], {
          timedOut: true,
          reason: 'Còn 1 bài đang chờ kiểm.',
        }),
        agents: [zipAgent('MSSVTEST01')],
      }),
      host,
      writtenAt,
    );

    expect(report.agents[0]).toMatchObject({ collectionStatus: 'waiting', lost: false, complete: false });
    expect(report.setup.archiveCheck).toMatchObject({ enabled: true, timedOut: true });
  });

  it('without a readable server result, an uploaded zip is unverified rather than complete', () => {
    const report = buildLoadReport(
      input({
        requestedAgents: 1,
        archiveCheck: archiveRun([], {
          enabled: false,
          reason: 'Thiếu MOCK_TEACHER_EMAIL hoặc MOCK_TEACHER_PASSWORD.',
        }),
        agents: [zipAgent('MSSVTEST01')],
      }),
      host,
      writtenAt,
    );

    expect(report.agents[0]).toMatchObject({ collectionStatus: 'unverified', complete: false, lost: false });
    expect(report.agents[0].files[0].archive).toBe('unchecked');
    expect(report.submission).toMatchObject({ machinesUnverified: 1, allMachinesComplete: false });
    expect(report.setup.archiveCheck).toMatchObject({ enabled: false });
  });

  it('a zip that declares no entries is not_applicable and does not need a server check', () => {
    const agent = zipAgent('MSSVTEST01');
    agent.expectedFiles = [{ filename: 'Cau1.docx', deliverableId: 'd1', deliverableType: 'document' }];
    if (agent.submission) {
      agent.submission.files = [
        { filename: 'Cau1.docx', deliverableId: 'd1', deliverableType: 'document', outcome: 'uploaded', byteLength: 9 },
      ];
    }
    const report = buildLoadReport(
      input({ requestedAgents: 1, archiveCheck: null, agents: [agent] }),
      host,
      writtenAt,
    );

    expect(report.agents[0]).toMatchObject({ collectionStatus: 'complete', complete: true });
    expect(report.agents[0].files[0].archive).toBe('not_applicable');
  });
});

describe('file sizes', () => {
  it('sums uploaded bytes per machine and across the batch, and reports min/avg/max per file', () => {
    const report = buildLoadReport(
      input({
        requestedAgents: 2,
        agents: [
          {
            ...zipAgent('MSSVTEST01'),
            index: 1,
          },
          {
            ...zipAgent('MSSVTEST02'),
            index: 2,
          },
        ].map((agent, i) => ({
          ...agent,
          submission: agent.submission && {
            ...agent.submission,
            files: agent.submission.files.map((file) => ({ ...file, byteLength: i === 0 ? 400 : 1000 })),
          },
        })),
      }),
      host,
      writtenAt,
    );

    expect(report.agents[0].bytesUploaded).toBe(400);
    expect(report.agents[1].bytesUploaded).toBe(1000);
    expect(report.submission).toMatchObject({
      bytesUploaded: 1400,
      minBytesPerFile: 400,
      maxBytesPerFile: 1000,
      avgBytesPerFile: 700,
    });
  });

  it('leaves size fields null when no file was uploaded', () => {
    const report = buildLoadReport(
      input({
        requestedAgents: 1,
        agents: [zipAgent('MSSVTEST01', 'failed')],
      }),
      host,
      writtenAt,
    );

    expect(report.submission).toMatchObject({
      bytesUploaded: 0,
      avgBytesPerFile: null,
      minBytesPerFile: null,
      maxBytesPerFile: null,
    });
  });

  it('groups per-deliverable sizes under the template name, not one student name', () => {
    const withMssvName = (studentId: string, index: number, bytes: number): LoadReportInput['agents'][number] => {
      const agent = zipAgent(studentId);
      agent.index = index;
      agent.expectedFiles = agent.expectedFiles.map((file) => ({ ...file, filename: `${studentId}.zip` }));
      if (agent.submission) {
        agent.submission.files = agent.submission.files.map((file) => ({
          ...file,
          filename: `${studentId}.zip`,
          byteLength: bytes,
        }));
      }
      return agent;
    };
    const report = buildLoadReport(
      input({
        requestedAgents: 2,
        agents: [withMssvName('20000001', 1, 500), withMssvName('20000002', 2, 600)],
      }),
      host,
      writtenAt,
    );

    const rows = deliverableSizeRows(report.agents);
    expect(rows).toEqual([
      { filename: '{MSSV}.zip', count: 2, min: 500, avg: 550, max: 600, total: 1100 },
    ]);
  });

  it('records the padding target in the setup, and says so in the markdown', () => {
    const padded = buildLoadReport(
      input({ requestedAgents: 1, agents: [zipAgent('MSSVTEST01')], fileSizeTargetBytes: 2 * 1024 * 1024 }),
      host,
      writtenAt,
    );
    expect(padded.setup.fileSizeTargetBytes).toBe(2 * 1024 * 1024);
    expect(renderLoadReportMarkdown(padded)).toContain('- Đệm file nộp tới tối thiểu: 2.00 MB mỗi file');

    const plain = buildLoadReport(input({ requestedAgents: 1, agents: [zipAgent('MSSVTEST01')] }), host, writtenAt);
    expect(plain.setup.fileSizeTargetBytes).toBeNull();
    expect(renderLoadReportMarkdown(plain)).toContain('- Đệm file nộp tới tối thiểu: không đệm');
  });

  it('writes the size columns and the per-deliverable table into the markdown', () => {
    const report = buildLoadReport(
      input({
        requestedAgents: 1,
        agents: [zipAgent('MSSVTEST01')],
      }),
      host,
      writtenAt,
    );
    const markdown = renderLoadReportMarkdown(report);

    expect(markdown).toContain('| Dung lượng |');
    expect(markdown).toContain('## Kích thước file theo deliverable');
    expect(markdown).toContain('| BaiThi.zip | 1 | 400 byte | 400 byte | 400 byte | 400 byte |');
    expect(markdown).toContain('Dung lượng đã lưu: 400 byte');
  });

  it('aggregates per-step upload timings and prints them in the markdown', () => {
    const withTimings = (studentId: string, index: number, timings: {
      readContentMs: number;
      requestUploadUrlMs: number;
      putMs: number;
      confirmMs: number;
    }): LoadReportInput['agents'][number] => {
      const agent = zipAgent(studentId);
      agent.index = index;
      if (agent.submission) {
        agent.submission.files = agent.submission.files.map((file) => ({ ...file, timings }));
      }
      return agent;
    };

    const report = buildLoadReport(
      input({
        requestedAgents: 2,
        agents: [
          withTimings('MSSVTEST01', 1, {
            readContentMs: 10,
            requestUploadUrlMs: 100,
            putMs: 200,
            confirmMs: 50,
          }),
          withTimings('MSSVTEST02', 2, {
            readContentMs: 30,
            requestUploadUrlMs: 300,
            putMs: 400,
            confirmMs: 70,
          }),
        ],
      }),
      host,
      writtenAt,
    );

    expect(report.schemaVersion).toBe(4);
    expect(report.submission?.stepTimings).toMatchObject({
      sampleCount: 2,
      readContent: { sampleCount: 2, avgMs: 20, minMs: 10, maxMs: 30 },
      requestUploadUrl: { sampleCount: 2, avgMs: 200, minMs: 100, maxMs: 300 },
      put: { sampleCount: 2, avgMs: 300, minMs: 200, maxMs: 400 },
      confirm: { sampleCount: 2, avgMs: 60, minMs: 50, maxMs: 70 },
    });
    expect(report.agents[0].files[0].timings).toEqual({
      readContentMs: 10,
      requestUploadUrlMs: 100,
      putMs: 200,
      confirmMs: 50,
    });

    const markdown = renderLoadReportMarkdown(report);
    expect(markdown).toContain('Thời gian từng bước nộp (trung bình mỗi file, 2 file có đo)');
    expect(markdown).toContain('Đọc nội dung: trung bình 20.00 ms');
    expect(markdown).toContain('Xin URL: trung bình 200.00 ms');
    expect(markdown).toContain('PUT lên storage: trung bình 300.00 ms');
    expect(markdown).toContain('Xác nhận: trung bình 60.00 ms');
    expect(markdown).toContain('| Đọc (ms) | Xin URL (ms) | PUT (ms) | Xác nhận (ms) |');
    expect(markdown).toContain('| 10 | 100 | 200 | 50 |');
    expect(markdown).not.toContain('\u2014');
  });

  it('reports empty step timings when no file recorded them', () => {
    const report = buildLoadReport(
      input({ requestedAgents: 1, agents: [zipAgent('MSSVTEST01')] }),
      host,
      writtenAt,
    );
    expect(report.submission?.stepTimings).toEqual({
      sampleCount: 0,
      readContent: { sampleCount: 0, avgMs: null, minMs: null, maxMs: null },
      requestUploadUrl: { sampleCount: 0, avgMs: null, minMs: null, maxMs: null },
      put: { sampleCount: 0, avgMs: null, minMs: null, maxMs: null },
      confirm: { sampleCount: 0, avgMs: null, minMs: null, maxMs: null },
    });
    expect(renderLoadReportMarkdown(report)).toContain(
      'Thời gian từng bước nộp: chưa đo được (không có file nào ghi timing)',
    );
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
