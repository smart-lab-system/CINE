import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { InvestigationContext, InvestigationResult, StructuredResult } from '../investigator/types';
import { GradingSandboxCaptureEntity } from '../entities/grading-sandbox-capture.entity';
import { GradingSourceSnapshotEntity, SourceSnapshotFile } from '../entities/grading-source-snapshot.entity';
import {
  buildConsoleTranscriptLines,
  buildSealId,
  computeCaptureIntegrityHash,
  renderConsolePng,
} from './console-png-renderer';

export interface RecordAttemptEvidenceInput {
  examSessionId: string;
  gradingResultId: string;
  gradingAttemptId: string | null;
  studentLabel: string;
  studentMssv: string;
  ctx: InvestigationContext;
  result: InvestigationResult;
}

function defaultCompileCmd(language: string): string | null {
  if (language === 'cpp') return 'g++ -std=c++17 -O2 main.cpp -o /sandbox/run/student_bin';
  if (language === 'java') return 'javac Main.java';
  return null;
}

function defaultRunCmd(language: string, caseName: string): string {
  if (language === 'cpp') return `timeout 2.0s /sandbox/run/student_bin < /sandbox/tests/${caseName}.in`;
  if (language === 'java') return `timeout 6.0s java -Xmx307m Main < /sandbox/tests/${caseName}.in`;
  return `timeout 2.0s python3 main.py < /sandbox/tests/${caseName}.in`;
}

function exitCodeFromStatus(status: string | null): number {
  if (status === 'pass' || status === 'ran') return 0;
  if (status === 'timeout') return 124;
  if (status === 'runtime_crash') return 139;
  if (status === 'recursion_limit') return 86;
  if (status === 'output_limit') return 141;
  return 1;
}

/**
 * Ghi nhận bản chụp mã nguồn và bằng chứng chạy thực bất biến (ảnh PNG + nhật ký nguyên bản + SHA-256)
 * từ kết quả thực thi sandbox của Worker. Chỉ INSERT, tuyệt đối không UPDATE/DELETE.
 */
@Injectable()
export class SandboxCaptureService {
  private readonly logger = new Logger(SandboxCaptureService.name);

  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async recordAttemptEvidence(input: RecordAttemptEvidenceInput): Promise<{ capturesCreated: number }> {
    const { ctx, result, examSessionId, gradingResultId, gradingAttemptId, studentLabel, studentMssv } = input;

    // 1. Lưu bản chụp mã nguồn đã biên dịch
    const files: SourceSnapshotFile[] = ctx.submission.files.map((f) => ({
      path: f.path,
      content: f.content,
      sha256: createHash('sha256').update(f.content, 'utf8').digest('hex'),
    }));
    const sourceSha256 = createHash('sha256')
      .update(files.map((f) => `${f.path}:${f.sha256}`).join('\n'), 'utf8')
      .digest('hex');

    const snapshotRepo = this.ds.getRepository(GradingSourceSnapshotEntity);
    await snapshotRepo.save(
      snapshotRepo.create({
        gradingResultId,
        gradingAttemptId,
        language: ctx.language,
        compilerInfo: defaultCompileCmd(ctx.language),
        files,
        sourceSha256,
      }),
    );

    // 2. Lưu từng bản chụp thực thi Worker bất biến cho run_tests và run (ad-hoc)
    const bundleByName = new Map(ctx.testBundle.cases.map((c) => [c.name, c]));
    const captureRepo = this.ds.getRepository(GradingSandboxCaptureEntity);
    const toInsert: GradingSandboxCaptureEntity[] = [];

    for (const tc of result.investigation.toolCalls) {
      if (tc.tool !== 'run_tests' && tc.tool !== 'run') continue;
      const sr = tc.structuredRef ? (result.investigation.structuredResults[tc.structuredRef] as StructuredResult | undefined) : undefined;
      if (!sr) continue;

      const host = sr.host;
      const workerNode = host ? `${host.hostname} (${host.runtime} · ${host.workerVersion})` : 'cine-sandbox-worker';
      const capturedAt = tc.startedAt ? new Date(tc.startedAt) : new Date();
      const capturedAtIso = capturedAt.toISOString();
      const compileOk = sr.compile ? sr.compile.ok : true;
      const compileMs = sr.compile?.ms ?? 0;
      const compileLog = sr.compile?.log ?? '';
      const compilerCmd = defaultCompileCmd(ctx.language);

      if (sr.kind === 'run_tests') {
        if (!compileOk) {
          const caseName = ctx.testBundle.cases[0]?.name ?? 'compile_check';
          toInsert.push(
            this.buildCaptureEntity(captureRepo, {
              examSessionId,
              gradingResultId,
              gradingAttemptId,
              caseName,
              origin: 'bundle',
              toolCallId: tc.id,
              status: 'compile_error',
              workerNode,
              language: ctx.language,
              compilerCmd,
              compileOk: false,
              compileMs,
              compileLog,
              runCmd: null,
              stdinText: '',
              expectedText: null,
              rawStdout: '',
              rawStderr: compileLog,
              diffText: null,
              exitCode: 1,
              wallMs: compileMs,
              peakMemKb: null,
              capturedAt,
              capturedAtIso,
              studentLabel,
              studentMssv,
            }),
          );
          continue;
        }

        for (const c of sr.cases) {
          const def = bundleByName.get(c.name);
          const stdinText = def?.input ?? '';
          const expectedText = def?.expected ?? null;
          const rawStdout = c.status === 'pass' ? (expectedText ?? '') : (c.diff ?? '');
          const runCmd = defaultRunCmd(ctx.language, c.name);
          toInsert.push(
            this.buildCaptureEntity(captureRepo, {
              examSessionId,
              gradingResultId,
              gradingAttemptId,
              caseName: c.name,
              origin: 'bundle',
              toolCallId: tc.id,
              status: c.status,
              workerNode,
              language: ctx.language,
              compilerCmd,
              compileOk: true,
              compileMs,
              compileLog: '',
              runCmd,
              stdinText,
              expectedText,
              rawStdout,
              rawStderr: '',
              diffText: c.diff,
              exitCode: exitCodeFromStatus(c.status),
              wallMs: c.ms,
              peakMemKb: null,
              capturedAt,
              capturedAtIso,
              studentLabel,
              studentMssv,
            }),
          );
        }
      } else if (sr.kind === 'run') {
        const stdinText = typeof tc.args?.input === 'string' ? tc.args.input : '';
        const caseName = `probe_${tc.id}`;
        const runCmd = compileOk ? defaultRunCmd(ctx.language, caseName) : null;
        const status = !compileOk ? 'compile_error' : (sr.status ?? 'ran');
        toInsert.push(
          this.buildCaptureEntity(captureRepo, {
            examSessionId,
            gradingResultId,
            gradingAttemptId,
            caseName,
            origin: 'ad_hoc',
            toolCallId: tc.id,
            status,
            workerNode,
            language: ctx.language,
            compilerCmd,
            compileOk,
            compileMs,
            compileLog,
            runCmd,
            stdinText,
            expectedText: null,
            rawStdout: compileOk ? tc.output : '',
            rawStderr: compileOk ? '' : compileLog,
            diffText: null,
            exitCode: compileOk ? exitCodeFromStatus(sr.status) : 1,
            wallMs: tc.wallMs,
            peakMemKb: null,
            capturedAt,
            capturedAtIso,
            studentLabel,
            studentMssv,
          }),
        );
      }
    }

    if (toInsert.length > 0) {
      await captureRepo.insert(toInsert);
    }
    this.logger.debug(`Recorded ${toInsert.length} immutable sandbox capture(s) for result ${gradingResultId}`);
    return { capturesCreated: toInsert.length };
  }

  private buildCaptureEntity(
    repo: ReturnType<DataSource['getRepository']>,
    p: {
      examSessionId: string;
      gradingResultId: string;
      gradingAttemptId: string | null;
      caseName: string;
      origin: 'bundle' | 'ad_hoc';
      toolCallId: string | null;
      status: string;
      workerNode: string;
      language: string;
      compilerCmd: string | null;
      compileOk: boolean;
      compileMs: number;
      compileLog: string;
      runCmd: string | null;
      stdinText: string;
      expectedText: string | null;
      rawStdout: string;
      rawStderr: string;
      diffText: string | null;
      exitCode: number | null;
      wallMs: number;
      peakMemKb: number | null;
      capturedAt: Date;
      capturedAtIso: string;
      studentLabel: string;
      studentMssv: string;
    },
  ): GradingSandboxCaptureEntity {
    const integritySha256 = computeCaptureIntegrityHash({
      workerNode: p.workerNode,
      capturedAtIso: p.capturedAtIso,
      caseName: p.caseName,
      status: p.status,
      compilerCmd: p.compilerCmd,
      runCmd: p.runCmd,
      stdinText: p.stdinText,
      rawStdout: p.rawStdout,
      rawStderr: p.rawStderr,
      exitCode: p.exitCode,
      wallMs: p.wallMs,
    });
    const sealId = buildSealId(p.studentMssv, p.caseName, integritySha256);
    const lines = buildConsoleTranscriptLines({
      workerNode: p.workerNode,
      capturedAtIso: p.capturedAtIso,
      studentLabel: p.studentLabel,
      caseName: p.caseName,
      status: p.status,
      compilerCmd: p.compilerCmd,
      compileOk: p.compileOk,
      compileMs: p.compileMs,
      compileLog: p.compileLog,
      runCmd: p.runCmd,
      stdinText: p.stdinText,
      rawStdout: p.rawStdout,
      rawStderr: p.rawStderr,
      exitCode: p.exitCode,
      wallMs: p.wallMs,
      peakMemKb: p.peakMemKb,
      sealId,
    });
    const consoleTranscript = lines.map((l) => l.text).join('\n');
    const consolePng = renderConsolePng(lines, `CINE SANDBOX WORKER - ${p.caseName}`);

    return repo.create({
      examSessionId: p.examSessionId,
      gradingResultId: p.gradingResultId,
      gradingAttemptId: p.gradingAttemptId,
      caseName: p.caseName,
      origin: p.origin,
      toolCallId: p.toolCallId,
      status: p.status,
      workerNode: p.workerNode,
      language: p.language,
      compilerCmd: p.compilerCmd,
      runCmd: p.runCmd,
      stdinText: p.stdinText,
      expectedText: p.expectedText,
      rawStdout: p.rawStdout,
      rawStderr: p.rawStderr,
      diffText: p.diffText,
      exitCode: p.exitCode,
      wallMs: p.wallMs,
      peakMemKb: p.peakMemKb,
      capturedAt: p.capturedAt,
      consoleTranscript,
      consolePng,
      integritySha256,
      sealId,
    }) as GradingSandboxCaptureEntity;
  }
}
