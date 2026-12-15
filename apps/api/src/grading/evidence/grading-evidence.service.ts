import { createHash } from 'node:crypto';
import { Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { sandboxLanguage, type SandboxLanguage } from '../../sandbox/contract';
import { StorageService } from '../../storage/storage.service';
import { GradingEvidenceFlagEntity, GradingReconcileDecisionEntity } from '../entities/grading-evidence-flag.entity';
import { GradingSandboxCaptureEntity } from '../entities/grading-sandbox-capture.entity';
import { GradingSourceSnapshotEntity } from '../entities/grading-source-snapshot.entity';
import type { StoredInvestigation } from '../scoring/stored-investigation';
import type { StructuredResult, ToolCall, VerdictError } from '../investigator/types';
import { INVESTIGATOR_DEPS, type InvestigatorDeps } from '../pipeline/investigator-deps';
import { sourceFilesOf } from '../pipeline/source-files';
import {
  buildConsoleTranscriptLines,
  buildSealId,
  renderConsolePng,
  verifyCaptureIntegrity,
} from './console-png-renderer';
import type { EvidencePlaygroundRunDto, ReconcileDecisionDto, ToggleEvidenceFlagDto } from './grading-evidence.dto';

export type EvidenceCaseStatus = 'pass' | 'fail' | 'timeout' | 'runtime_crash' | 'compile_error' | 'unrun' | 'ran';

export interface MatrixCaseColumn {
  name: string;
  group: string;
  passCount: number;
  compiledCount: number;
  passRatePct: number;
  isAnomaly: boolean;
  isFlagged: boolean;
}

export interface MatrixCell {
  caseName: string;
  status: EvidenceCaseStatus;
  ms: number;
  captureId: string | null;
  diff: string | null;
}

export interface MatrixStudentRow {
  resultId: string;
  studentMssv: string;
  studentName: string;
  score: number | null;
  status: string;
  compileOk: boolean;
  aborted: boolean;
  injectionSuspected: boolean;
  passCount: number;
  totalCases: number;
  probeCount: number;
  probeIssues: number;
  cells: Record<string, MatrixCell>;
}

export interface SessionEvidenceMatrixView {
  sessionId: string;
  columns: MatrixCaseColumn[];
  rows: MatrixStudentRow[];
  anomalies: { caseName: string; group: string; failCount: number; compiledCount: number; message: string }[];
  flaggedCases: string[];
  summary: {
    totalSubmissions: number;
    compiledSubmissions: number;
    totalBundleRuns: number;
    totalBundlePass: number;
    totalProbes: number;
    probeIssues: number;
  };
}

export interface ReconciliationItemView {
  resultId: string;
  studentMssv: string;
  studentName: string;
  score: number | null;
  rubricErrors: { ruleKey: string; note: string }[];
  compileOk: boolean;
  effectivePass: number;
  effectiveTotal: number;
  probeCount: number;
  totalWallMs: number;
  reconcileStatus: 'match' | 'match_warn' | 'mismatch' | 'missing_rule' | 'flagged_impact';
  badge: string;
  detail: string;
  decision: 'review' | 'kept' | null;
}

export interface SessionReconciliationView {
  sessionId: string;
  excludeFlagged: boolean;
  flaggedCases: string[];
  counts: {
    total: number;
    matched: number;
    mismatched: number;
    flaggedImpacted: number;
  };
  items: ReconciliationItemView[];
}

export interface ResultEvidenceCaseView {
  key: string;
  name: string;
  group: string;
  origin: 'bundle' | 'ad_hoc';
  status: EvidenceCaseStatus;
  ms: number;
  input: string;
  expected: string | null;
  actual: string;
  diff: string | null;
  toolCallId: string | null;
  injectionSuspected: boolean;
  linkedRules: string[];
  capture: {
    id: string;
    sealId: string;
    workerNode: string;
    capturedAt: string;
    integrityValid: boolean;
    hasPng: boolean;
  } | null;
}

export interface ResultEvidenceView {
  resultId: string;
  sessionId: string;
  studentMssv: string;
  studentName: string;
  score: number | null;
  status: string;
  compile: {
    ok: boolean;
    compiler: string | null;
    ms: number;
    log: string;
  };
  host: {
    hostname: string;
    runtime: string;
    workerVersion: string;
    cpuModel: string;
  } | null;
  aborted: boolean;
  injectionSuspected: boolean;
  totalWallMs: number;
  cases: ResultEvidenceCaseView[];
  verdictErrors: {
    ruleKey: string;
    note: string;
    toolCallIds: string[];
    evidence: { file: string; startLine: number | null; endLine: number | null; quote: string; verified?: boolean }[];
  }[];
  hasSourceSnapshot: boolean;
}

export interface SourceSnapshotView {
  resultId: string;
  language: string;
  compilerInfo: string | null;
  sourceSha256: string;
  files: { path: string; content: string; sha256: string }[];
  highlightsByCase: Record<string, { file: string; lines: number[]; note: string }>;
}

export interface PlaygroundRunResultView {
  executed: boolean;
  status: 'ok' | 'compile_error' | 'runtime_error' | 'timeout' | 'unavailable';
  statusLabel: string;
  exitCode: number | null;
  wallMs: number;
  stdout: string;
  stderr: string;
  matchedExpected: boolean | null;
}

function normalizeStatus(raw: string | null | undefined): EvidenceCaseStatus {
  if (raw === 'pass') return 'pass';
  if (raw === 'fail') return 'fail';
  if (raw === 'timeout') return 'timeout';
  if (raw === 'runtime_crash' || raw === 'recursion_limit' || raw === 'output_limit') return 'runtime_crash';
  if (raw === 'compile_error') return 'compile_error';
  if (raw === 'ran') return 'ran';
  return 'unrun';
}

interface SessionResultRow {
  result_id: string;
  student_mssv: string;
  student_name: string | null;
  status: string;
  ai_total_score: string | null;
  investigation: StoredInvestigation | null;
  structured_results: Record<string, StructuredResult> | null;
  sandbox_host: Record<string, unknown> | null;
}

@Injectable()
export class GradingEvidenceService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    @Optional() @Inject(INVESTIGATOR_DEPS) private readonly deps?: InvestigatorDeps,
    @Optional() private readonly storage?: StorageService,
  ) {}

  async getSessionEvidenceMatrix(sessionId: string): Promise<SessionEvidenceMatrixView> {
    const resultRows = await this.loadSessionResults(sessionId);
    const flags = await this.ds.getRepository(GradingEvidenceFlagEntity).find({ where: { examSessionId: sessionId } });
    const flaggedSet = new Set(flags.map((f) => f.caseName));

    const captures = await this.ds.getRepository(GradingSandboxCaptureEntity).find({
      where: { examSessionId: sessionId },
      select: ['id', 'gradingResultId', 'caseName', 'origin', 'status', 'wallMs', 'diffText'],
    });
    const captureMap = new Map<string, GradingSandboxCaptureEntity>();
    for (const c of captures) {
      captureMap.set(`${c.gradingResultId}:${c.caseName}`, c);
    }

    // Thu thập danh sách cột từ mọi bài trong phiên
    const colOrder: { name: string; group: string }[] = [];
    const seenCols = new Set<string>();
    const parsedByResult = new Map<string, ReturnType<typeof this.extractAttemptEvidence>>();

    for (const row of resultRows) {
      const parsed = this.extractAttemptEvidence(row);
      parsedByResult.set(row.result_id, parsed);
      for (const c of parsed.bundleCases) {
        if (!seenCols.has(c.name)) {
          seenCols.add(c.name);
          colOrder.push({ name: c.name, group: c.group });
        }
      }
    }

    const rows: MatrixStudentRow[] = [];
    let compiledSubmissions = 0;
    let totalBundleRuns = 0;
    let totalBundlePass = 0;
    let totalProbes = 0;
    let probeIssues = 0;

    for (const row of resultRows) {
      const parsed = parsedByResult.get(row.result_id)!;
      if (parsed.compileOk) compiledSubmissions++;

      const cells: Record<string, MatrixCell> = {};
      let passCount = 0;
      for (const col of colOrder) {
        const found = parsed.bundleCases.find((c) => c.name === col.name);
        const cap = captureMap.get(`${row.result_id}:${col.name}`);
        const status: EvidenceCaseStatus = !parsed.compileOk
          ? 'compile_error'
          : found
            ? found.status
            : 'unrun';
        if (status === 'pass') passCount++;
        totalBundleRuns++;
        if (status === 'pass') totalBundlePass++;
        cells[col.name] = {
          caseName: col.name,
          status,
          ms: found?.ms ?? cap?.wallMs ?? 0,
          captureId: cap?.id ?? null,
          diff: found?.diff ?? cap?.diffText ?? null,
        };
      }

      const pIssues = parsed.probes.filter((p) => p.status !== 'pass' && p.status !== 'ran' || p.injectionSuspected).length;
      totalProbes += parsed.probes.length;
      probeIssues += pIssues;

      rows.push({
        resultId: row.result_id,
        studentMssv: row.student_mssv,
        studentName: row.student_name ?? row.student_mssv,
        score: row.ai_total_score !== null ? Number(row.ai_total_score) : null,
        status: row.status,
        compileOk: parsed.compileOk,
        aborted: parsed.aborted,
        injectionSuspected: parsed.injectionSuspected,
        passCount,
        totalCases: colOrder.length,
        probeCount: parsed.probes.length,
        probeIssues: pIssues,
        cells,
      });
    }

    const compiledRows = rows.filter((r) => r.compileOk);
    const anomalies: SessionEvidenceMatrixView['anomalies'] = [];
    const columns: MatrixCaseColumn[] = colOrder.map((col) => {
      const passCount = compiledRows.filter((r) => r.cells[col.name]?.status === 'pass').length;
      const compiledCount = compiledRows.length;
      const passRatePct = compiledCount > 0 ? Math.round((passCount / compiledCount) * 100) : 0;
      const failCount = compiledCount - passCount;
      const isAnomaly = compiledCount >= 2 && passRatePct <= 20;
      if (isAnomaly) {
        anomalies.push({
          caseName: col.name,
          group: col.group,
          failCount,
          compiledCount,
          message: `${failCount}/${compiledCount} bài biên dịch được đều không đạt ca "${col.name}". Nên kiểm tra lại đề bài hoặc đáp án chuẩn.`,
        });
      }
      return {
        name: col.name,
        group: col.group,
        passCount,
        compiledCount,
        passRatePct,
        isAnomaly,
        isFlagged: flaggedSet.has(col.name),
      };
    });

    return {
      sessionId,
      columns,
      rows,
      anomalies,
      flaggedCases: [...flaggedSet],
      summary: {
        totalSubmissions: rows.length,
        compiledSubmissions,
        totalBundleRuns,
        totalBundlePass,
        totalProbes,
        probeIssues,
      },
    };
  }

  async getSessionReconciliation(sessionId: string, excludeFlagged: boolean): Promise<SessionReconciliationView> {
    const matrix = await this.getSessionEvidenceMatrix(sessionId);
    const resultRows = await this.loadSessionResults(sessionId);
    const decisions = await this.ds.getRepository(GradingReconcileDecisionEntity).find({
      where: { examSessionId: sessionId },
    });
    const decisionByResult = new Map(decisions.map((d) => [d.gradingResultId, d.decision]));
    const flaggedSet = new Set(matrix.flaggedCases);

    const parsedByResult = new Map<string, ReturnType<typeof this.extractAttemptEvidence>>();
    for (const r of resultRows) parsedByResult.set(r.result_id, this.extractAttemptEvidence(r));

    const effectiveCols = matrix.columns.filter((c) => !(excludeFlagged && flaggedSet.has(c.name)));
    const items: ReconciliationItemView[] = [];
    let matched = 0;
    let mismatched = 0;
    let flaggedImpacted = 0;

    for (const row of matrix.rows) {
      const parsed = parsedByResult.get(row.resultId)!;
      const effectiveTotal = effectiveCols.length;
      const effectivePass = effectiveCols.filter((c) => row.cells[c.name]?.status === 'pass').length;
      const failedFlagged = matrix.columns.some(
        (c) => flaggedSet.has(c.name) && row.cells[c.name]?.status === 'fail',
      );
      const failedNonFlagged = effectiveCols.filter(
        (c) => row.cells[c.name]?.status && row.cells[c.name].status !== 'pass' && row.cells[c.name].status !== 'unrun',
      );

      let reconcileStatus: ReconciliationItemView['reconcileStatus'] = 'match';
      let badge = 'Khớp hoàn toàn';
      let detail = 'Điểm phiên chấm và quy tắc trừ điểm khớp với kết quả chạy kiểm thử.';

      if (!row.compileOk) {
        if (row.score !== null && row.score > 0) {
          reconcileStatus = 'mismatch';
          badge = 'Lệch: Biên dịch lỗi nhưng có điểm';
          detail = `Bài không biên dịch được nhưng điểm phiên chấm đang là ${row.score.toFixed(1)}đ.`;
        } else {
          reconcileStatus = 'match';
          badge = 'Khớp hoàn toàn';
          detail = 'Bài lỗi biên dịch (0 ca đạt) tương ứng với kết quả phiên chấm.';
        }
      } else if (effectiveTotal > 0 && effectivePass === effectiveTotal && row.score !== null && row.score < 9 && parsed.verdictErrors.length === 0) {
        reconcileStatus = 'mismatch';
        badge = 'Lệch điểm so với kiểm thử';
        detail = `Đạt ${effectivePass}/${effectiveTotal} ca chuẩn và không có lỗi trừ điểm, nhưng điểm phiên chấm chỉ là ${row.score.toFixed(1)}đ.`;
      } else if (failedNonFlagged.length > 0 && parsed.verdictErrors.length === 0) {
        reconcileStatus = 'missing_rule';
        badge = 'Có ca sai chưa gắn quy tắc trừ';
        detail = `Không đạt ${failedNonFlagged.length} ca (${failedNonFlagged.map((c) => c.name).slice(0, 3).join(', ')}) nhưng chưa ghi nhận quy tắc trừ tương ứng.`;
      } else if (failedFlagged) {
        reconcileStatus = 'flagged_impact';
        badge = excludeFlagged ? 'Đã loại ca gắn cờ' : 'Ảnh hưởng bởi ca gắn cờ';
        detail = excludeFlagged
          ? `Sau khi bỏ qua ca gắn cờ, bài đạt ${effectivePass}/${effectiveTotal} ca chuẩn.`
          : 'Bài bị trượt ở ca kiểm thử đang được gắn cờ rà soát đề.';
      } else if (row.injectionSuspected) {
        reconcileStatus = 'match_warn';
        badge = 'Khớp · Có cảnh báo bảo mật';
        detail = 'Điểm khớp kết quả chạy nhưng đầu ra chứa chuỗi nghi can thiệp chấm điểm.';
      }

      if (reconcileStatus === 'mismatch' || reconcileStatus === 'missing_rule') mismatched++;
      else if (reconcileStatus === 'flagged_impact') flaggedImpacted++;
      else matched++;

      items.push({
        resultId: row.resultId,
        studentMssv: row.studentMssv,
        studentName: row.studentName,
        score: row.score,
        rubricErrors: parsed.verdictErrors.map((e) => ({ ruleKey: e.ruleKey, note: e.note ?? '' })),
        compileOk: row.compileOk,
        effectivePass,
        effectiveTotal,
        probeCount: row.probeCount,
        totalWallMs: parsed.totalWallMs,
        reconcileStatus,
        badge,
        detail,
        decision: decisionByResult.get(row.resultId) ?? null,
      });
    }

    return {
      sessionId,
      excludeFlagged,
      flaggedCases: matrix.flaggedCases,
      counts: { total: items.length, matched, mismatched, flaggedImpacted },
      items,
    };
  }

  async toggleCaseFlag(
    sessionId: string,
    teacherId: string,
    dto: ToggleEvidenceFlagDto,
  ): Promise<{ caseName: string; flagged: boolean; flaggedCases: string[] }> {
    const repo = this.ds.getRepository(GradingEvidenceFlagEntity);
    const existing = await repo.findOne({ where: { examSessionId: sessionId, caseName: dto.caseName } });
    let flagged: boolean;
    if (existing) {
      await repo.remove(existing);
      flagged = false;
    } else {
      await repo.save(
        repo.create({
          examSessionId: sessionId,
          caseName: dto.caseName,
          flaggedBy: teacherId,
          reason: dto.reason ?? null,
        }),
      );
      flagged = true;
    }
    const all = await repo.find({ where: { examSessionId: sessionId } });
    return { caseName: dto.caseName, flagged, flaggedCases: all.map((f) => f.caseName) };
  }

  async saveReconcileDecision(
    resultId: string,
    examSessionId: string,
    teacherId: string,
    dto: ReconcileDecisionDto,
  ): Promise<{ resultId: string; decision: 'review' | 'kept' }> {
    const repo = this.ds.getRepository(GradingReconcileDecisionEntity);
    const existing = await repo.findOne({ where: { gradingResultId: resultId } });
    if (existing) {
      existing.decision = dto.decision;
      existing.decidedBy = teacherId;
      existing.note = dto.note ?? null;
      await repo.save(existing);
    } else {
      await repo.save(
        repo.create({
          examSessionId,
          gradingResultId: resultId,
          decision: dto.decision,
          decidedBy: teacherId,
          note: dto.note ?? null,
        }),
      );
    }
    return { resultId, decision: dto.decision };
  }

  async getResultEvidence(resultId: string): Promise<ResultEvidenceView> {
    const [row] = (await this.ds.query(
      `SELECT gr.id AS result_id,
              s.exam_session_id AS exam_session_id,
              s.student_mssv AS student_mssv,
              s.student_name_input AS student_name,
              s.storage_key AS storage_key,
              gr.status AS status,
              gr.ai_total_score AS ai_total_score,
              ga.investigation AS investigation,
              ga.structured_results AS structured_results,
              ga.sandbox_host AS sandbox_host
         FROM examcollect.grading_result gr
         JOIN examcollect.submission s ON s.id = gr.submission_id
         LEFT JOIN examcollect.grading_attempt ga ON ga.id = gr.current_attempt_id
        WHERE gr.id = $1`,
      [resultId],
    )) as (SessionResultRow & { exam_session_id: string; storage_key?: string | null })[];

    if (!row) throw new NotFoundException('Không tìm thấy kết quả chấm.');

    const parsed = this.extractAttemptEvidence(row);
    const captures = await this.ds.getRepository(GradingSandboxCaptureEntity).find({
      where: { gradingResultId: resultId },
      order: { capturedAt: 'DESC' },
    });
    const capByCase = new Map<string, GradingSandboxCaptureEntity>();
    for (const c of captures) {
      if (!capByCase.has(c.caseName)) capByCase.set(c.caseName, c);
    }

    const snapshotCount = await this.ds.getRepository(GradingSourceSnapshotEntity).count({
      where: { gradingResultId: resultId },
    });

    const cases: ResultEvidenceCaseView[] = [];

    for (const c of parsed.bundleCases) {
      const cap = capByCase.get(c.name);
      const integrityValid = cap
        ? verifyCaptureIntegrity(
            {
              workerNode: cap.workerNode,
              capturedAtIso: cap.capturedAt.toISOString(),
              caseName: cap.caseName,
              status: cap.status,
              compilerCmd: cap.compilerCmd,
              runCmd: cap.runCmd,
              stdinText: cap.stdinText,
              rawStdout: cap.rawStdout,
              rawStderr: cap.rawStderr,
              exitCode: cap.exitCode,
              wallMs: cap.wallMs,
            },
            cap.integritySha256,
          ).valid
        : true;
      const linkedRules = parsed.verdictErrors
        .filter((e) => (c.toolCallId ? e.toolCallIds.includes(c.toolCallId) : false))
        .map((e) => e.ruleKey);

      cases.push({
        key: `bundle:${c.name}`,
        name: c.name,
        group: c.group,
        origin: 'bundle',
        status: !parsed.compileOk ? 'compile_error' : c.status,
        ms: c.ms,
        input: cap?.stdinText ?? '',
        expected: cap?.expectedText ?? null,
        actual: cap?.rawStdout || c.diff || (c.status === 'pass' ? (cap?.expectedText ?? '') : ''),
        diff: c.diff,
        toolCallId: c.toolCallId,
        injectionSuspected: false,
        linkedRules,
        capture: cap
          ? {
              id: cap.id,
              sealId: cap.sealId,
              workerNode: cap.workerNode,
              capturedAt: cap.capturedAt.toISOString(),
              integrityValid,
              hasPng: Boolean(cap.consolePng),
            }
          : null,
      });
    }

    for (const p of parsed.probes) {
      const cap = capByCase.get(p.name);
      const integrityValid = cap
        ? verifyCaptureIntegrity(
            {
              workerNode: cap.workerNode,
              capturedAtIso: cap.capturedAt.toISOString(),
              caseName: cap.caseName,
              status: cap.status,
              compilerCmd: cap.compilerCmd,
              runCmd: cap.runCmd,
              stdinText: cap.stdinText,
              rawStdout: cap.rawStdout,
              rawStderr: cap.rawStderr,
              exitCode: cap.exitCode,
              wallMs: cap.wallMs,
            },
            cap.integritySha256,
          ).valid
        : true;
      const linkedRules = parsed.verdictErrors
        .filter((e) => (p.toolCallId ? e.toolCallIds.includes(p.toolCallId) : false))
        .map((e) => e.ruleKey);

      cases.push({
        key: `probe:${p.name}`,
        name: p.name,
        group: 'AI kiểm tra thêm',
        origin: 'ad_hoc',
        status: p.status,
        ms: p.ms,
        input: cap?.stdinText ?? p.input,
        expected: null,
        actual: cap?.rawStdout ?? p.output,
        diff: null,
        toolCallId: p.toolCallId,
        injectionSuspected: p.injectionSuspected,
        linkedRules,
        capture: cap
          ? {
              id: cap.id,
              sealId: cap.sealId,
              workerNode: cap.workerNode,
              capturedAt: cap.capturedAt.toISOString(),
              integrityValid,
              hasPng: Boolean(cap.consolePng),
            }
          : null,
      });
    }

    return {
      resultId: row.result_id,
      sessionId: row.exam_session_id,
      studentMssv: row.student_mssv,
      studentName: row.student_name ?? row.student_mssv,
      score: row.ai_total_score !== null ? Number(row.ai_total_score) : null,
      status: row.status,
      compile: parsed.compile,
      host: parsed.host,
      aborted: parsed.aborted,
      injectionSuspected: parsed.injectionSuspected,
      totalWallMs: parsed.totalWallMs,
      cases,
      verdictErrors: parsed.verdictErrors.map((e) => ({
        ruleKey: e.ruleKey,
        note: e.note ?? '',
        toolCallIds: e.toolCallIds,
        evidence: e.evidence ?? [],
      })),
      hasSourceSnapshot: snapshotCount > 0 || Boolean(row.storage_key),
    };
  }

  private async resolveSourceSnapshot(resultId: string): Promise<{
    language: string;
    compilerInfo: string | null;
    sourceSha256: string;
    files: { path: string; content: string; sha256: string }[];
  } | null> {
    const snap = await this.ds.getRepository(GradingSourceSnapshotEntity).findOne({
      where: { gradingResultId: resultId },
      order: { createdAt: 'DESC' },
    });
    if (snap && snap.files.length > 0) {
      return {
        language: snap.language,
        compilerInfo: snap.compilerInfo,
        sourceSha256: snap.sourceSha256,
        files: snap.files,
      };
    }

    if (!this.storage) return null;

    const [row] = (await this.ds.query(
      `SELECT s.storage_key, rd.required_filename, rd.language
         FROM examcollect.grading_result gr
         JOIN examcollect.submission s ON s.id = gr.submission_id
         JOIN examcollect.required_deliverable rd ON rd.id = s.required_deliverable_id
        WHERE gr.id = $1`,
      [resultId],
    )) as { storage_key?: string | null; required_filename?: string | null; language?: string | null }[];

    if (!row?.storage_key) return null;

    const parsedLang = sandboxLanguage.safeParse(row.language ?? 'cpp');
    const lang: SandboxLanguage = parsedLang.success ? parsedLang.data : 'cpp';
    let bytes: Buffer;
    try {
      bytes = await this.storage.getObject(row.storage_key);
    } catch {
      return null;
    }

    const extracted = await sourceFilesOf(bytes, row.required_filename ?? 'main', lang);
    if (extracted.kind !== 'ok' || extracted.files.length === 0) return null;

    const files = extracted.files.map((f) => ({
      path: f.path,
      content: f.content,
      sha256: createHash('sha256').update(f.content).digest('hex'),
    }));
    const sourceSha256 = createHash('sha256')
      .update(files.map((f) => `${f.path}:${f.sha256}`).join('\n'))
      .digest('hex');

    return {
      language: lang,
      compilerInfo: null,
      sourceSha256,
      files,
    };
  }

  async getResultSourceSnapshot(resultId: string): Promise<SourceSnapshotView> {
    const snap = await this.resolveSourceSnapshot(resultId);
    if (!snap) {
      throw new NotFoundException('Chưa có bản chụp mã nguồn cho bài làm này.');
    }

    const evidence = await this.getResultEvidence(resultId);
    const highlightsByCase: SourceSnapshotView['highlightsByCase'] = {};
    for (const c of evidence.cases) {
      const matchedErr = evidence.verdictErrors.find(
        (e) => c.toolCallId && e.toolCallIds.includes(c.toolCallId) && e.evidence.length > 0,
      );
      if (matchedErr && matchedErr.evidence[0]) {
        const ev = matchedErr.evidence[0];
        const lines: number[] = [];
        if (ev.startLine != null && ev.endLine != null) {
          for (let ln = ev.startLine; ln <= ev.endLine; ln++) lines.push(ln);
        }
        highlightsByCase[c.name] = { file: ev.file, lines, note: matchedErr.note };
      }
    }

    return {
      resultId,
      language: snap.language,
      compilerInfo: snap.compilerInfo,
      sourceSha256: snap.sourceSha256,
      files: snap.files,
      highlightsByCase,
    };
  }

  async getCaptureForTeacher(captureId: string): Promise<{
    capture: GradingSandboxCaptureEntity;
    integrityValid: boolean;
    pngBuffer: Buffer;
  }> {
    const cap = await this.ds.getRepository(GradingSandboxCaptureEntity).findOne({ where: { id: captureId } });
    if (!cap) throw new NotFoundException('Không tìm thấy bản chụp bằng chứng.');

    const check = verifyCaptureIntegrity(
      {
        workerNode: cap.workerNode,
        capturedAtIso: cap.capturedAt.toISOString(),
        caseName: cap.caseName,
        status: cap.status,
        compilerCmd: cap.compilerCmd,
        runCmd: cap.runCmd,
        stdinText: cap.stdinText,
        rawStdout: cap.rawStdout,
        rawStderr: cap.rawStderr,
        exitCode: cap.exitCode,
        wallMs: cap.wallMs,
      },
      cap.integritySha256,
    );

    let pngBuffer = cap.consolePng;
    if (!pngBuffer) {
      const lines = buildConsoleTranscriptLines({
        workerNode: cap.workerNode,
        capturedAtIso: cap.capturedAt.toISOString(),
        studentLabel: cap.gradingResultId,
        caseName: cap.caseName,
        status: cap.status,
        compilerCmd: cap.compilerCmd,
        compileOk: cap.status !== 'compile_error',
        compileMs: cap.wallMs,
        compileLog: cap.rawStderr,
        runCmd: cap.runCmd,
        stdinText: cap.stdinText,
        rawStdout: cap.rawStdout,
        rawStderr: cap.rawStderr,
        exitCode: cap.exitCode,
        wallMs: cap.wallMs,
        peakMemKb: cap.peakMemKb,
        sealId: cap.sealId || buildSealId('RUN', cap.caseName, cap.integritySha256),
      });
      pngBuffer = renderConsolePng(lines, `CINE SANDBOX WORKER - ${cap.caseName}`);
    }

    return { capture: cap, integrityValid: check.valid, pngBuffer };
  }

  async runPlayground(resultId: string, dto: EvidencePlaygroundRunDto): Promise<PlaygroundRunResultView> {
    const snap = await this.resolveSourceSnapshot(resultId);
    if (!snap) {
      throw new NotFoundException('Bài làm chưa có bản chụp mã nguồn để chạy thử.');
    }

    const sandbox = this.deps?.sandbox ?? null;
    if (!sandbox) {
      return {
        executed: false,
        status: 'unavailable',
        statusLabel: 'Máy chấm sandbox hiện chưa kết nối (SANDBOX_REDIS_URL chưa cấu hình)',
        exitCode: null,
        wallMs: 0,
        stdout: '',
        stderr: '',
        matchedExpected: null,
      };
    }

    const parsedLang = sandboxLanguage.safeParse(snap.language);
    const language: SandboxLanguage = parsedLang.success ? parsedLang.data : 'cpp';
    const r = await sandbox.exec({
      language,
      program: {
        files: snap.files.map((f) => ({ path: f.path, ref: { kind: 'inline', content: f.content } })),
        driver: null,
        entry: language === 'python' ? (snap.files[0]?.path ?? 'main.py') : null,
        harness: null,
      },
      cases: [{ name: 'playground_custom', group: null, stdin: { kind: 'inline', content: dto.stdin }, expected: null }],
      budgetMs: 8_000,
    });

    if (r.unavailable !== null) {
      return {
        executed: false,
        status: 'unavailable',
        statusLabel: `Máy chấm không phản hồi: ${r.unavailable}`,
        exitCode: null,
        wallMs: r.totalMs,
        stdout: '',
        stderr: r.unavailable,
        matchedExpected: null,
      };
    }

    if (r.compile && !r.compile.ok) {
      return {
        executed: true,
        status: 'compile_error',
        statusLabel: 'Biên dịch thất bại',
        exitCode: 1,
        wallMs: r.compile.ms,
        stdout: '',
        stderr: r.compile.log,
        matchedExpected: dto.expected !== undefined ? false : null,
      };
    }

    const c = r.cases[0];
    const stdout = c?.stdout ?? '';
    const isTimeout = c?.status === 'timeout';
    const isCrash = c?.status === 'runtime_crash' || c?.status === 'recursion_limit' || c?.status === 'output_limit';
    const matchedExpected =
      dto.expected !== undefined && dto.expected.trim() !== ''
        ? stdout.trim() === dto.expected.trim()
        : null;

    return {
      executed: true,
      status: isTimeout ? 'timeout' : isCrash ? 'runtime_error' : 'ok',
      statusLabel: isTimeout
        ? 'Quá giới hạn thời gian'
        : isCrash
          ? `Lỗi thực thi (${c?.status})`
          : 'Chạy hoàn tất (không lỗi)',
      exitCode: isTimeout ? 124 : isCrash ? 139 : 0,
      wallMs: c?.ms ?? r.totalMs,
      stdout,
      stderr: '',
      matchedExpected,
    };
  }

  private async loadSessionResults(sessionId: string): Promise<SessionResultRow[]> {
    return this.ds.query(
      `SELECT gr.id AS result_id,
              s.student_mssv AS student_mssv,
              s.student_name_input AS student_name,
              gr.status AS status,
              gr.ai_total_score AS ai_total_score,
              ga.investigation AS investigation,
              ga.structured_results AS structured_results,
              ga.sandbox_host AS sandbox_host
         FROM examcollect.grading_result gr
         JOIN examcollect.submission s ON s.id = gr.submission_id
         LEFT JOIN examcollect.grading_attempt ga ON ga.id = gr.current_attempt_id
        WHERE s.exam_session_id = $1
        ORDER BY s.student_mssv ASC`,
      [sessionId],
    );
  }

  private extractAttemptEvidence(row: SessionResultRow): {
    compileOk: boolean;
    compile: { ok: boolean; compiler: string | null; ms: number; log: string };
    host: { hostname: string; runtime: string; workerVersion: string; cpuModel: string } | null;
    aborted: boolean;
    injectionSuspected: boolean;
    totalWallMs: number;
    bundleCases: { name: string; group: string; status: EvidenceCaseStatus; ms: number; diff: string | null; toolCallId: string | null }[];
    probes: { name: string; status: EvidenceCaseStatus; ms: number; input: string; output: string; toolCallId: string; injectionSuspected: boolean }[];
    verdictErrors: VerdictError[];
  } {
    const stored = row.investigation;
    const inv = stored?.result?.investigation;
    const toolCalls: ToolCall[] = inv?.toolCalls ?? [];
    const structuredMap: Record<string, StructuredResult> =
      (inv?.structuredResults as Record<string, StructuredResult> | undefined) ?? row.structured_results ?? {};
    const verdictErrors: VerdictError[] = stored?.result?.verdict?.errors ?? [];

    let compileOk = true;
    let compileMs = 0;
    let compileLog = '';
    let aborted = false;
    let injectionSuspected = false;
    let totalWallMs = 0;
    let host: { hostname: string; runtime: string; workerVersion: string; cpuModel: string } | null = null;

    const bundleMap = new Map<
      string,
      { name: string; group: string; status: EvidenceCaseStatus; ms: number; diff: string | null; toolCallId: string | null }
    >();
    const probes: {
      name: string;
      status: EvidenceCaseStatus;
      ms: number;
      input: string;
      output: string;
      toolCallId: string;
      injectionSuspected: boolean;
    }[] = [];

    for (const tc of toolCalls) {
      if (tc.injectionSuspected) injectionSuspected = true;
      if (tc.tool !== 'run_tests' && tc.tool !== 'run') continue;
      totalWallMs += tc.wallMs ?? 0;
      const sr = tc.structuredRef ? structuredMap[tc.structuredRef] : undefined;
      if (!sr) continue;
      if (sr.host && !host) {
        host = {
          hostname: sr.host.hostname,
          runtime: sr.host.runtime,
          workerVersion: sr.host.workerVersion,
          cpuModel: sr.host.cpuModel,
        };
      }
      if (sr.compile) {
        compileMs = sr.compile.ms;
        if (!sr.compile.ok) {
          compileOk = false;
          compileLog = sr.compile.log;
        }
      }
      if (sr.kind === 'run_tests') {
        if (sr.aborted) aborted = true;
        for (const c of sr.cases) {
          bundleMap.set(c.name, {
            name: c.name,
            group: c.group ?? 'Chung',
            status: normalizeStatus(c.status),
            ms: c.ms,
            diff: c.diff,
            toolCallId: tc.id,
          });
        }
      } else if (sr.kind === 'run') {
        probes.push({
          name: `probe_${tc.id}`,
          status: !compileOk ? 'compile_error' : normalizeStatus(sr.status),
          ms: tc.wallMs ?? 0,
          input: typeof tc.args?.input === 'string' ? tc.args.input : '',
          output: tc.output ?? '',
          toolCallId: tc.id,
          injectionSuspected: Boolean(tc.injectionSuspected),
        });
      }
    }

    return {
      compileOk,
      compile: { ok: compileOk, compiler: host ? `Sandbox ${host.workerVersion}` : null, ms: compileMs, log: compileLog },
      host,
      aborted,
      injectionSuspected,
      totalWallMs,
      bundleCases: [...bundleMap.values()],
      probes,
      verdictErrors,
    };
  }
}
