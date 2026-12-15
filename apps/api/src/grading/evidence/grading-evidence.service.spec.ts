import type { DataSource } from 'typeorm';
import { GradingEvidenceService } from './grading-evidence.service';

describe('GradingEvidenceService', () => {
  const makeStored = (cases: Array<{ name: string; group: string; status: string; ms: number; stdout?: string }>) => ({
    version: 1,
    result: {
      verdict: {
        errors: [],
        confidence: 0.9,
      },
      investigation: {
        modelsUsed: ['model-a'],
        toolCalls: [{ id: 'tc-1', tool: 'run_tests', structuredRef: 'tc-1', args: {} }],
        structuredResults: {
          'tc-1': {
            kind: 'run_tests',
            compile: { ok: true, log: '', ms: 100 },
            cases: cases.map((c) => ({
              name: c.name,
              group: c.group,
              status: c.status,
              ms: c.ms,
              stdout: c.stdout ?? '',
              diff: c.status === 'fail' ? '+Danh sach rong' : null,
            })),
            aborted: false,
          },
        },
      },
    },
  });

  it('builds session matrix, detects >=80% fail anomaly, and reflects flagged column in reconciliation simulation', async () => {
    const queryMock = jest.fn(async (sql: string) => {
      if (sql.includes('FROM examcollect.grading_result gr')) {
        return [
          {
            result_id: 'r1',
            student_mssv: '22120145',
            student_name: 'Nguyễn Minh Khôi',
            status: 'ai_graded',
            ai_total_score: '8.0',
            investigation: makeStored([
              { name: 'tc_basic', group: 'basic', status: 'pass', ms: 12 },
              { name: 'tc_edge_empty', group: 'edge', status: 'fail', ms: 11 },
            ]),
            structured_results: null,
            sandbox_host: null,
          },
          {
            result_id: 'r2',
            student_mssv: '22120089',
            student_name: 'Trần Thị Ngọc Ánh',
            status: 'ai_graded',
            ai_total_score: '9.0',
            investigation: makeStored([
              { name: 'tc_basic', group: 'basic', status: 'pass', ms: 9 },
              { name: 'tc_edge_empty', group: 'edge', status: 'fail', ms: 8 },
            ]),
            structured_results: null,
            sandbox_host: null,
          },
        ];
      }
      if (sql.includes('FROM examcollect.grading_sandbox_capture')) {
        return [];
      }
      return [];
    });

    const ds = {
      query: queryMock,
      getRepository: jest.fn((entity: { name?: string }) => {
        if (entity.name === 'GradingEvidenceFlagEntity') {
          return {
            find: jest.fn(async () => [
              { examSessionId: 'sess-1', caseName: 'tc_edge_empty', reason: 'Đáp án rỗng nghi sai' },
            ]),
          };
        }
        if (entity.name === 'GradingReconcileDecisionEntity') {
          return {
            find: jest.fn(async () => []),
          };
        }
        return { find: jest.fn(async () => []), findOne: jest.fn(async () => null) };
      }),
    } as unknown as DataSource;

    const service = new GradingEvidenceService(ds);

    const matrix = await service.getSessionEvidenceMatrix('sess-1');
    expect(matrix.summary.totalSubmissions).toBe(2);
    expect(matrix.summary.compiledSubmissions).toBe(2);
    expect(matrix.columns).toHaveLength(2);

    const edgeCol = matrix.columns.find((c) => c.name === 'tc_edge_empty');
    expect(edgeCol?.passRatePct).toBe(0);
    expect(edgeCol?.isAnomaly).toBe(true);
    expect(edgeCol?.isFlagged).toBe(true);
    expect(matrix.anomalies.some((a) => a.caseName === 'tc_edge_empty')).toBe(true);

    const reconNoSim = await service.getSessionReconciliation('sess-1', false);
    expect(reconNoSim.items[0].effectivePass).toBe(1);
    expect(reconNoSim.items[0].effectiveTotal).toBe(2);

    const reconWithSim = await service.getSessionReconciliation('sess-1', true);
    expect(reconWithSim.excludeFlagged).toBe(true);
    expect(reconWithSim.items[0].effectivePass).toBe(1);
    expect(reconWithSim.items[0].effectiveTotal).toBe(1);
  });

  it('runs playground in isolated read-only mode without mutating DB tables', async () => {
    const queryMock = jest.fn(async () => []);
    const execMock = jest.fn(async () => ({
      host: { runtime: 'sandbox-worker-01' },
      compile: { ok: true, log: '', ms: 85 },
      cases: [{ name: 'playground_custom', group: 'custom', status: 'pass', ms: 14, stdout: 'OK\n', diff: null }],
      totalMs: 99,
      aborted: false,
      unavailable: null,
    }));

    const ds = {
      query: queryMock,
      getRepository: jest.fn(() => ({
        findOne: jest.fn(async () => ({
          language: 'cpp',
          files: [{ path: 'main.cpp', content: 'int main(){return 0;}', sha256: 'abc' }],
        })),
      })),
    } as unknown as DataSource;

    const service = new GradingEvidenceService(ds, {
      models: [],
      sandbox: { exec: execMock },
      challengers: [],
      caseLenses: [],
      ceilingOf: () => 1,
    } as never);

    const out = await service.runPlayground('res-1', {
      stdin: '5\n',
      expected: 'OK\n',
    });

    expect(out.executed).toBe(true);
    expect(out.matchedExpected).toBe(true);
    expect(out.status).toBe('ok');
    expect(out.stdout).toBe('OK\n');
    expect(execMock).toHaveBeenCalledTimes(1);
    // Never executes INSERT/UPDATE/DELETE during playground
    expect(queryMock).not.toHaveBeenCalled();
  });

  it('falls back to original submission storage when grading_source_snapshot is missing', async () => {
    const queryMock = jest.fn(async (sql: string) => {
      if (sql.includes('SELECT s.storage_key')) {
        return [{ storage_key: 'submissions/sub-1.cpp', required_filename: 'main.cpp', language: 'cpp' }];
      }
      return [];
    });
    const execMock = jest.fn(async () => ({
      host: { runtime: 'sandbox-worker-01' },
      compile: { ok: true, log: '', ms: 50 },
      cases: [{ name: 'playground_custom', group: 'custom', status: 'pass', ms: 10, stdout: '42\n', diff: null }],
      totalMs: 60,
      aborted: false,
      unavailable: null,
    }));
    const storageMock = {
      getObject: jest.fn(async () => Buffer.from('#include <iostream>\nint main(){std::cout<<42<<"\\n";}\n', 'utf8')),
    };

    const ds = {
      query: queryMock,
      getRepository: jest.fn(() => ({
        findOne: jest.fn(async () => null),
      })),
    } as unknown as DataSource;

    const service = new GradingEvidenceService(
      ds,
      {
        models: [],
        sandbox: { exec: execMock },
        challengers: [],
        caseLenses: [],
        ceilingOf: () => 1,
      } as never,
      storageMock as never,
    );

    const out = await service.runPlayground('res-legacy', { stdin: '0\n', expected: '42\n' });
    expect(storageMock.getObject).toHaveBeenCalledWith('submissions/sub-1.cpp');
    expect(out.executed).toBe(true);
    expect(out.status).toBe('ok');
    expect(out.matchedExpected).toBe(true);
    expect(out.stdout).toBe('42\n');
  });
});
