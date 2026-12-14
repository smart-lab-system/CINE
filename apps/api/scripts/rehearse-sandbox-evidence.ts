/**
 * Diễn tập thực tế (Live Rehearsal) cho tính năng Sandbox Test Evidence Hub.
 *
 * Kiểm chứng 4 kịch bản thực tế end-to-end:
 * 1. Bài đạt chuẩn + Bất thường bộ đề (`tc_edge_empty` 0% đạt) + Gắn cờ cột + Đối chiếu mô phỏng `excludeFlagged=true`
 * 2. Bài O(N²) Quá giờ (TLE) + Ca kiểm tra AI tự tạo thêm (`probe_negative_n`)
 * 3. Bài lỗi biên dịch (Compile Error) — sinh ảnh PNG nguyên bản chứa log biên dịch
 * 4. Cách ly Playground (không ghi/sửa DB) + Kiểm chứng toàn vẹn SHA-256 & phát hiện giả mạo 1 ký tự
 *
 * Chạy: npx ts-node -r tsconfig-paths/register scripts/rehearse-sandbox-evidence.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DataSource } from 'typeorm';
import {
  buildConsoleTranscriptLines,
  buildSealId,
  computeCaptureIntegrityHash,
  renderConsolePng,
  verifyCaptureIntegrity,
} from '../src/grading/evidence/console-png-renderer';
import { GradingEvidenceService } from '../src/grading/evidence/grading-evidence.service';
import { SandboxCaptureService } from '../src/grading/evidence/sandbox-capture.service';
import type { InvestigationContext, InvestigationResult } from '../src/grading/investigator/types';

function assert(condition: unknown, label: string): void {
  if (!condition) {
    throw new Error(`[REHEARSAL FAILED] ${label}`);
  }
  console.log(`  [PASS] ${label}`);
}

async function main() {
  console.log('=== CINE SANDBOX TEST EVIDENCE HUB — LIVE REHEARSAL ===\n');

  const outDir = join(__dirname, '..', 'tmp');
  mkdirSync(outDir, { recursive: true });

  // -------------------------------------------------------------------------
  // KỊCH BẢN 1 & 2 & 3: Ghi nhận bản chụp bất biến (PNG + SHA-256) từ Worker
  // -------------------------------------------------------------------------
  console.log('1) Kịch bản ghi nhận ảnh PNG & mã niêm phong bất biến (Đạt / Sai biên / Quá giờ + AI Probe / Lỗi dịch):');
  const savedSnapshots: Array<Record<string, unknown>> = [];
  const savedCaptures: Array<Record<string, unknown>> = [];

  const captureDs = {
    getRepository: (entity: { name?: string }) => {
      if (entity.name === 'GradingSourceSnapshotEntity') {
        return {
          create: (x: Record<string, unknown>) => x,
          save: async (x: Record<string, unknown>) => {
            savedSnapshots.push(x);
            return x;
          },
        };
      }
      return {
        create: (x: Record<string, unknown>) => x,
        insert: async (x: Record<string, unknown>[]) => {
          savedCaptures.push(...x);
          return x;
        },
      };
    },
  } as unknown as DataSource;

  const captureSvc = new SandboxCaptureService(captureDs);

  // Sinh viên 1: Đạt cơ bản, sai ca biên tc_edge_empty, quá giờ tc_large_10k + 1 AI probe
  const ctxStudent1 = {
    language: 'cpp',
    submission: {
      files: [
        {
          path: 'main.cpp',
          content: '#include <iostream>\nusing namespace std;\nint main(){ int n; cin>>n; if(n==0) cout<<"Danh sach rong\\n"; return 0; }\n',
        },
      ],
    },
    testBundle: {
      cases: [
        { name: 'tc_basic_io', group: 'basic', input: '2\n221201 8.5\n221202 9.0\n', expected: '221202 9.0\n221201 8.5\n' },
        { name: 'tc_edge_empty', group: 'edge', input: '0\n', expected: '' },
        { name: 'tc_large_10k', group: 'perf', input: '10000\n...', expected: '...' },
      ],
    },
  } as unknown as InvestigationContext;

  const resStudent1 = {
    investigation: {
      toolCalls: [
        { id: 'tc-run-1', tool: 'run_tests', structuredRef: 'tc-run-1', args: {} },
        { id: 'tc-probe-1', tool: 'run', structuredRef: 'tc-probe-1', args: { stdin: '-3\n', note: 'probe_negative_n' } },
      ],
      structuredResults: {
        'tc-run-1': {
          kind: 'run_tests',
          host: { hostname: 'cine-worker-01', runtime: 'linux-x64', workerVersion: '2.4.1' },
          compile: { ok: true, log: '', ms: 145 },
          cases: [
            { name: 'tc_basic_io', group: 'basic', status: 'pass', ms: 12, diff: null },
            { name: 'tc_edge_empty', group: 'edge', status: 'fail', ms: 11, diff: '--- expected\n+++ actual\n+Danh sach rong' },
            { name: 'tc_large_10k', group: 'perf', status: 'timeout', ms: 2000, diff: null },
          ],
        },
        'tc-probe-1': {
          kind: 'run',
          host: { hostname: 'cine-worker-01', runtime: 'linux-x64', workerVersion: '2.4.1' },
          compile: { ok: true, log: '', ms: 12 },
          status: 'ran',
          ms: 19,
          stdout: 'Segmentation fault / invalid n\n',
          input: '-3\n',
        },
      },
    },
  } as unknown as InvestigationResult;

  const r1 = await captureSvc.recordAttemptEvidence({
    examSessionId: 'rehearsal-session-1',
    gradingResultId: 'rehearsal-res-1',
    gradingAttemptId: 'rehearsal-att-1',
    studentLabel: 'Nguyễn Minh Khôi',
    studentMssv: '22120145',
    ctx: ctxStudent1,
    result: resStudent1,
  });
  assert(r1.capturesCreated === 4, `Sinh viên 1 tạo đủ 4 bản chụp PNG (3 bundle + 1 AI probe), nhận ${r1.capturesCreated}`);

  // Sinh viên 2: Lỗi biên dịch (Compile Error)
  const resStudentCompileErr = {
    investigation: {
      toolCalls: [{ id: 'tc-ce-1', tool: 'run_tests', structuredRef: 'tc-ce-1', args: {} }],
      structuredResults: {
        'tc-ce-1': {
          kind: 'run_tests',
          host: { hostname: 'cine-worker-02', runtime: 'linux-x64', workerVersion: '2.4.1' },
          compile: {
            ok: false,
            log: "main.cpp:14:5: error: expected ';' before 'return'\n",
            ms: 92,
          },
          cases: [],
        },
      },
    },
  } as unknown as InvestigationResult;

  const r2 = await captureSvc.recordAttemptEvidence({
    examSessionId: 'rehearsal-session-1',
    gradingResultId: 'rehearsal-res-2',
    gradingAttemptId: 'rehearsal-att-2',
    studentLabel: 'Phạm Gia Huy',
    studentMssv: '22120304',
    ctx: ctxStudent1,
    result: resStudentCompileErr,
  });
  assert(r2.capturesCreated === 1, `Sinh viên 2 (Lỗi biên dịch) tạo 1 bản chụp PNG chứa log biên dịch`);

  // Xuất 1 ảnh PNG thật ra đĩa để kiểm tra magic bytes & dung lượng
  const edgeCapture = savedCaptures.find((c) => c.caseName === 'tc_edge_empty') as {
    consolePng: Buffer;
    sealId: string;
    integritySha256: string;
  };
  const pngPath = join(outDir, 'rehearsal-console-evidence.png');
  writeFileSync(pngPath, edgeCapture.consolePng);
  assert(
    edgeCapture.consolePng.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    `Ảnh PNG thật hợp lệ (${edgeCapture.consolePng.length} bytes, seal=${edgeCapture.sealId}) -> ${pngPath}`,
  );

  // -------------------------------------------------------------------------
  // KỊCH BẢN 4A: Ma trận bất thường (>=80% sai) + Gắn cờ + Đối chiếu mô phỏng
  // -------------------------------------------------------------------------
  console.log('\n2) Kịch bản Ma trận bất thường + Gắn cờ cột + Đối chiếu mô phỏng bỏ qua ca gắn cờ:');
  const evidenceDs = {
    query: async (sql: string) => {
      if (sql.includes('FROM examcollect.grading_result gr')) {
        return [
          {
            result_id: 'rehearsal-res-1',
            student_mssv: '22120145',
            student_name: 'Nguyễn Minh Khôi',
            status: 'ai_graded',
            ai_total_score: '7.5',
            investigation: { version: 1, result: { verdict: { errors: [{ ruleKey: 'R05', note: 'Quá giờ 10k' }], confidence: 0.88 }, investigation: resStudent1.investigation } },
            structured_results: null,
            sandbox_host: null,
          },
          {
            result_id: 'rehearsal-res-3',
            student_mssv: '22120089',
            student_name: 'Trần Thị Ngọc Ánh',
            status: 'ai_graded',
            ai_total_score: '9.5',
            investigation: {
              version: 1,
              result: {
                verdict: { errors: [], confidence: 0.96 },
                investigation: {
                  toolCalls: [{ id: 'tc-r3', tool: 'run_tests', structuredRef: 'tc-r3', args: {} }],
                  structuredResults: {
                    'tc-r3': {
                      kind: 'run_tests',
                      compile: { ok: true, log: '', ms: 100 },
                      cases: [
                        { name: 'tc_basic_io', group: 'basic', status: 'pass', ms: 9, diff: null },
                        { name: 'tc_edge_empty', group: 'edge', status: 'fail', ms: 8, diff: '+Danh sach rong' },
                        { name: 'tc_large_10k', group: 'perf', status: 'pass', ms: 84, diff: null },
                      ],
                    },
                  },
                },
              },
            },
            structured_results: null,
            sandbox_host: null,
          },
        ];
      }
      return [];
    },
    getRepository: (entity: { name?: string }) => {
      if (entity.name === 'GradingEvidenceFlagEntity') {
        return {
          find: async () => [{ examSessionId: 'rehearsal-session-1', caseName: 'tc_edge_empty', reason: 'Đáp án rỗng nghi sai' }],
        };
      }
      if (entity.name === 'GradingReconcileDecisionEntity') {
        return { find: async () => [] };
      }
      if (entity.name === 'GradingSourceSnapshotEntity') {
        return {
          findOne: async () => ({
            language: 'cpp',
            files: ctxStudent1.submission.files.map((f) => ({ ...f, sha256: 'abc' })),
          }),
        };
      }
      return { find: async () => [], findOne: async () => null };
    },
  } as unknown as DataSource;

  let playgroundMutatedDb = false;
  const evidenceSvc = new GradingEvidenceService(
    {
      ...evidenceDs,
      query: async (sql: string) => {
        if (/INSERT|UPDATE|DELETE/i.test(sql)) playgroundMutatedDb = true;
        return evidenceDs.query(sql);
      },
    } as unknown as DataSource,
    {
      models: [],
      sandbox: {
        exec: async () => ({
          host: { runtime: 'cine-worker-01' },
          compile: { ok: true, log: '', ms: 80 },
          cases: [{ name: 'playground_custom', group: null, status: 'pass', ms: 10, stdout: 'Danh sach rong\n', diff: null }],
          totalMs: 90,
          aborted: false,
          unavailable: null,
        }),
      },
      challengers: [],
      caseLenses: [],
      ceilingOf: () => 1,
    } as never,
  );

  const matrix = await evidenceSvc.getSessionEvidenceMatrix('rehearsal-session-1');
  const edgeCol = matrix.columns.find((c) => c.name === 'tc_edge_empty');
  assert(edgeCol?.isAnomaly === true && edgeCol.passRatePct === 0, 'Phát hiện bất thường tc_edge_empty (0% đạt trên toàn lớp)');
  assert(edgeCol?.isFlagged === true, 'Cột tc_edge_empty được gắn cờ rà soát để highlight toàn bộ cột');

  const reconBefore = await evidenceSvc.getSessionReconciliation('rehearsal-session-1', false);
  const reconAfter = await evidenceSvc.getSessionReconciliation('rehearsal-session-1', true);
  assert(reconBefore.items[1].effectivePass === 2 && reconBefore.items[1].effectiveTotal === 3, 'Trước mô phỏng: Trần Thị Ngọc Ánh đạt 2/3 ca');
  assert(reconAfter.items[1].effectivePass === 2 && reconAfter.items[1].effectiveTotal === 2, 'Sau mô phỏng bỏ qua ca gắn cờ: đạt 2/2 ca (100%)');

  // -------------------------------------------------------------------------
  // KỊCH BẢN 4B: Cách ly Playground + Phát hiện giả mạo 1 ký tự (Tamper Check)
  // -------------------------------------------------------------------------
  console.log('\n3) Kịch bản Cách ly Playground & Kiểm chứng toàn vẹn chống giả mạo:');
  const pgOut = await evidenceSvc.runPlayground('rehearsal-res-1', {
    stdin: '0\n',
    expected: 'Danh sach rong\n',
  });
  assert(pgOut.executed && pgOut.matchedExpected === true, 'Playground chạy trực tiếp và tự đối chiếu Khớp đáp án kỳ vọng');
  assert(!playgroundMutatedDb, 'Playground tuyệt đối không ghi/sửa DB (0 mutation)');

  const integrityPayload = {
    workerNode: 'cine-worker-01',
    capturedAtIso: '2026-12-14T08:00:00.000Z',
    caseName: 'tc_edge_empty',
    status: 'fail',
    compilerCmd: 'g++ -std=c++17 -O2 main.cpp',
    runCmd: './student_bin < tc_edge_empty.in',
    stdinText: '0\n',
    rawStdout: 'Danh sach rong\n',
    rawStderr: '',
    exitCode: 0,
    wallMs: 11,
  };
  const sha = computeCaptureIntegrityHash(integrityPayload);
  const seal = buildSealId('22120145', 'tc_edge_empty', sha);
  const lines = buildConsoleTranscriptLines({
    ...integrityPayload,
    studentLabel: 'Nguyễn Minh Khôi (22120145)',
    compileOk: true,
    compileMs: 145,
    compileLog: '',
    peakMemKb: 3120,
    sealId: seal,
  });
  const renderedPng = renderConsolePng(lines, 'CINE Sandbox Worker Console');
  assert(renderedPng.length > 500, `Render PNG độc lập thành công (${renderedPng.length} bytes)`);
  assert(verifyCaptureIntegrity(integrityPayload, sha).valid === true, 'Kiểm chứng toàn vẹn SHA-256 trên dữ liệu gốc: HỢP LỆ');
  assert(
    verifyCaptureIntegrity({ ...integrityPayload, rawStdout: 'Danh sach rong!\n' }, sha).valid === false,
    'Giả mạo 1 ký tự (!) trong rawStdout -> PHÁT HIỆN SAI LỆCH TOÀN VẸN NGAY LẬP TỨC',
  );

  console.log('\n=== TẤT CẢ 4 KỊCH BẢN DIỄN TẬP THỰC TẾ ĐỀU ĐẠT 100% ===');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
