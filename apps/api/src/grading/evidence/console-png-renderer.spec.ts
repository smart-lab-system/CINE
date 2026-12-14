import {
  buildConsoleTranscriptLines,
  buildSealId,
  computeCaptureIntegrityHash,
  renderConsolePng,
  verifyCaptureIntegrity,
} from './console-png-renderer';

describe('console-png-renderer', () => {
  const samplePayload = {
    workerNode: 'worker-sandbox-01',
    capturedAtIso: '2026-12-14T08:00:00.000Z',
    studentLabel: 'Nguyen Minh Khoi (22120145)',
    caseName: 'tc_edge_empty',
    status: 'fail',
    compilerCmd: 'g++ -std=c++17 -O2 main.cpp -o /sandbox/run/student_bin',
    compileOk: true,
    compileMs: 120,
    compileLog: '',
    runCmd: 'timeout 2.0s /sandbox/run/student_bin < /sandbox/tests/tc_edge_empty.in',
    stdinText: '0\n',
    rawStdout: 'Danh sach rong\n',
    rawStderr: '',
    exitCode: 0,
    wallMs: 11,
    peakMemKb: 3200,
    sealId: 'SEAL-22120145-TC_EDGE_EM-A1B2C3D4',
  };

  it('renders a valid PNG buffer with PNG magic signature', () => {
    const lines = buildConsoleTranscriptLines(samplePayload);
    const pngBuffer = renderConsolePng(lines, 'CINE Sandbox Worker Console');

    expect(Buffer.isBuffer(pngBuffer)).toBe(true);
    expect(pngBuffer.length).toBeGreaterThan(200);
    // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
    expect(pngBuffer.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  });

  it('produces deterministic SHA-256 integrity hash and detects any tampering', () => {
    const hashInput = {
      workerNode: samplePayload.workerNode,
      capturedAtIso: samplePayload.capturedAtIso,
      caseName: samplePayload.caseName,
      status: samplePayload.status,
      compilerCmd: samplePayload.compilerCmd,
      runCmd: samplePayload.runCmd,
      stdinText: samplePayload.stdinText,
      rawStdout: samplePayload.rawStdout,
      rawStderr: samplePayload.rawStderr,
      exitCode: samplePayload.exitCode,
      wallMs: samplePayload.wallMs,
    };

    const hash = computeCaptureIntegrityHash(hashInput);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(verifyCaptureIntegrity(hashInput, hash).valid).toBe(true);

    // Tamper 1 character in rawStdout -> must fail verification
    const tampered = verifyCaptureIntegrity(
      {
        ...hashInput,
        rawStdout: 'Danh sach rong (da sua)\n',
      },
      hash,
    );
    expect(tampered.valid).toBe(false);
    expect(tampered.expectedSha256).not.toBe(tampered.storedSha256);
  });

  it('generates a clean seal ID', () => {
    const seal = buildSealId('22120145', 'tc_edge_empty', 'abcdef0123456789');
    expect(seal).toBe('SEAL-22120145-TC_EDGE_EM-ABCDEF01');
  });
});
