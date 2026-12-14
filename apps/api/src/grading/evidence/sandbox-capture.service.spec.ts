import type { DataSource } from 'typeorm';
import type { InvestigationContext, InvestigationResult } from '../investigator/types';
import { SandboxCaptureService } from './sandbox-capture.service';

describe('SandboxCaptureService', () => {
  it('saves source snapshot and immutable PNG captures for run_tests and ad-hoc run', async () => {
    const savedSnapshots: unknown[] = [];
    const savedCaptures: unknown[] = [];

    const ds = {
      getRepository: jest.fn((entity: { name?: string }) => {
        if (entity.name === 'GradingSourceSnapshotEntity') {
          return {
            create: jest.fn((x: unknown) => x),
            save: jest.fn(async (x: unknown) => {
              savedSnapshots.push(x);
              return x;
            }),
          };
        }
        return {
          create: jest.fn((x: unknown) => x),
          insert: jest.fn(async (x: unknown) => {
            if (Array.isArray(x)) savedCaptures.push(...x);
            else savedCaptures.push(x);
            return x;
          }),
          save: jest.fn(async (x: unknown) => {
            if (Array.isArray(x)) savedCaptures.push(...x);
            else savedCaptures.push(x);
            return x;
          }),
        };
      }),
    } as unknown as DataSource;

    const service = new SandboxCaptureService(ds);

    const ctx = {
      language: 'cpp',
      submission: {
        files: [{ path: 'main.cpp', content: '#include <iostream>\nint main(){return 0;}\n' }],
      },
      testBundle: {
        cases: [
          { name: 'tc_basic', group: 'basic', input: '1\n', expected: '1\n' },
          { name: 'tc_edge_empty', group: 'edge', input: '0\n', expected: '' },
        ],
      },
    } as unknown as InvestigationContext;

    const result = {
      investigation: {
        structuredResults: {
          'call-1': {
            kind: 'run_tests',
            host: { hostname: 'worker-node-01', runtime: 'linux', workerVersion: '2.4' },
            compile: { ok: true, log: '', ms: 120 },
            cases: [
              { name: 'tc_basic', group: 'basic', status: 'pass', ms: 12, stdout: '1\n', diff: null },
              {
                name: 'tc_edge_empty',
                group: 'edge',
                status: 'fail',
                ms: 11,
                stdout: 'Danh sach rong\n',
                diff: '--- expected\n+++ actual\n+Danh sach rong',
              },
            ],
          },
          'call-2': {
            kind: 'run',
            host: { hostname: 'worker-node-01', runtime: 'linux', workerVersion: '2.4' },
            compile: { ok: true, log: '', ms: 10 },
            status: 'ran',
            ms: 19,
            stdout: 'ERR\n',
            input: '-3\n',
          },
        },
        toolCalls: [
          { id: 'call-1', tool: 'run_tests', structuredRef: 'call-1', args: {} },
          { id: 'call-2', tool: 'run', structuredRef: 'call-2', args: { stdin: '-3\n', note: 'probe_negative_n' } },
        ],
      },
    } as unknown as InvestigationResult;

    const out = await service.recordAttemptEvidence({
      examSessionId: 'sess-1',
      gradingResultId: 'res-1',
      gradingAttemptId: 'att-1',
      studentLabel: 'Nguyen Minh Khoi',
      studentMssv: '22120145',
      ctx,
      result,
    });

    expect(out.capturesCreated).toBe(3);
    expect(savedSnapshots).toHaveLength(1);
    expect(savedCaptures).toHaveLength(3);

    const firstCapture = savedCaptures[0] as {
      caseName: string;
      consolePng: Buffer;
      integritySha256: string;
      sealId: string;
    };
    expect(firstCapture.caseName).toBe('tc_basic');
    expect(firstCapture.consolePng.subarray(0, 8)).toEqual(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    );
    expect(firstCapture.integritySha256).toMatch(/^[a-f0-9]{64}$/);
    expect(firstCapture.sealId).toMatch(/^SEAL-/);
  });
});
