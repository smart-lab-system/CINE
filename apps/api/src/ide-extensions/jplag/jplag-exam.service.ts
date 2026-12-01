import { createHash } from 'node:crypto';
import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import JSZip from 'jszip';
import { In, Repository } from 'typeorm';
import type { DeclaredLanguage } from '../../exam-session/declared-language';
import { RequiredDeliverableEntity } from '../../exam-session/entities/required-deliverable.entity';
import { GradingReferenceService } from '../../grading/grading-reference.service';
import { sourceFilesOf } from '../../grading/pipeline/source-files';
import { StorageService } from '../../storage/storage.service';
import { IDE_EXTENSION_KEY_PREFIX } from '../../storage/storage.types';
import { detectArchiveFormat } from '../../submission/archive-check/archive-reader';
import { SubmissionEntity } from '../../submission/entities/submission.entity';
import { IdeExtensionEntity } from '../entities/ide-extension.entity';
import {
  IdeExtensionJplagRunEntity,
  type IdeExtensionJplagRunTrigger,
} from '../entities/ide-extension-jplag-run.entity';
import { IdeExtensionVersionEntity } from '../entities/ide-extension-version.entity';
import { IdeExtensionsService } from '../ide-extensions.service';
import {
  JPLAG_DEMO_EXT_BY_LANGUAGE,
  type JplagDemoLanguage,
  isJplagDemoLanguage,
} from './jplag.constants';
import {
  IDE_EXTENSION_JPLAG_JOB_OPTIONS,
  IDE_EXTENSION_JPLAG_QUEUE,
  type JplagExamVsModelJob,
  type JplagExamVsStudentJob,
} from './jplag-exam.constants';
import {
  type JplagCompareFile,
  JplagRunnerService,
  sanitizeRelativePath,
} from './jplag-runner.service';

export type BlockedScanHint = {
  extensionId: string;
  version: string | null;
  studentMssv?: string | null;
};

@Injectable()
export class JplagExamService {
  private readonly logger = new Logger(JplagExamService.name);

  constructor(
    private readonly ideExtensions: IdeExtensionsService,
    private readonly jplagRunner: JplagRunnerService,
    private readonly storage: StorageService,
    private readonly gradingReference: GradingReferenceService,
    @InjectQueue(IDE_EXTENSION_JPLAG_QUEUE)
    private readonly jplagQueue: Queue<JplagExamVsModelJob | JplagExamVsStudentJob>,
    @InjectRepository(IdeExtensionJplagRunEntity)
    private readonly runs: Repository<IdeExtensionJplagRunEntity>,
    @InjectRepository(IdeExtensionEntity)
    private readonly extensions: Repository<IdeExtensionEntity>,
    @InjectRepository(IdeExtensionVersionEntity)
    private readonly versions: Repository<IdeExtensionVersionEntity>,
    @InjectRepository(RequiredDeliverableEntity)
    private readonly deliverables: Repository<RequiredDeliverableEntity>,
    @InjectRepository(SubmissionEntity)
    private readonly submissions: Repository<SubmissionEntity>,
  ) {}

  /** After scans/batch: enqueue vs_model for each distinct blocked extension (with version). */
  async enqueueFromBlockedScans(
    examSessionId: string | null | undefined,
    blocked: BlockedScanHint[],
    trigger: IdeExtensionJplagRunTrigger = 'scan',
  ): Promise<void> {
    if (!examSessionId || blocked.length === 0) return;

    const seen = new Set<string>();
    for (const b of blocked) {
      if (!b.version) continue;
      const key = `${b.extensionId}@${b.version}`;
      if (seen.has(key)) continue;
      seen.add(key);
      try {
        await this.enqueueVsModel({
          examSessionId,
          extensionIdentifier: b.extensionId,
          extensionVersion: b.version,
          trigger,
        });
      } catch (error) {
        this.logger.warn(
          `enqueue vs_model ${key} session=${examSessionId}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
  }

  /** After submission confirm: if student has blocked extensions, enqueue vs_student. */
  async enqueueFromSubmission(opts: {
    examSessionId: string;
    studentMssv: string;
    submissionId: string;
    requiredDeliverableId: string;
  }): Promise<void> {
    const blocked = await this.findBlockedExtensionsForStudent(
      opts.examSessionId,
      opts.studentMssv,
    );
    for (const b of blocked) {
      if (!b.version) continue;
      try {
        await this.enqueueVsStudent({
          ...opts,
          extensionIdentifier: b.extensionId,
          extensionVersion: b.version,
          trigger: 'submission',
        });
      } catch (error) {
        this.logger.warn(
          `enqueue vs_student ${b.extensionId}@${b.version} mssv=${opts.studentMssv}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
  }

  async enqueueVsModel(opts: {
    examSessionId: string;
    extensionIdentifier: string;
    extensionVersion: string;
    trigger: IdeExtensionJplagRunTrigger;
  }): Promise<IdeExtensionJplagRunEntity> {
    const resolved = await this.resolveCatalogVersion(
      opts.extensionIdentifier,
      opts.extensionVersion,
    );

    if (resolved?.versionId) {
      const existing = await this.runs.findOne({
        where: {
          examSessionId: opts.examSessionId,
          versionId: resolved.versionId,
          kind: 'vs_model',
          status: In(['pending', 'running', 'completed']),
        },
      });
      if (existing) {
        // Manual retry: giữ run completed cũ (không đánh failed "superseded"),
        // tạo run mới bên cạnh. Pending/running → tái sử dụng.
        if (existing.status === 'completed' && opts.trigger === 'manual') {
          // fall through
        } else {
          return existing;
        }
      }
    }

    const language = await this.resolveJplagLanguage(opts.examSessionId);
    const run = await this.runs.save(
      this.runs.create({
        examSessionId: opts.examSessionId,
        extensionPk: resolved?.extensionPk ?? null,
        versionId: resolved?.versionId ?? null,
        extensionIdentifier: opts.extensionIdentifier,
        extensionVersion: opts.extensionVersion,
        kind: 'vs_model',
        status: 'pending',
        trigger: opts.trigger,
        language,
      }),
    );

    await this.jplagQueue.add(
      'vs-model',
      { runId: run.id },
      { ...IDE_EXTENSION_JPLAG_JOB_OPTIONS, jobId: `jplag-vs-model-${run.id}` },
    );
    return run;
  }

  async enqueueVsStudent(opts: {
    examSessionId: string;
    studentMssv: string;
    submissionId: string;
    requiredDeliverableId: string;
    extensionIdentifier: string;
    extensionVersion: string;
    trigger: IdeExtensionJplagRunTrigger;
  }): Promise<IdeExtensionJplagRunEntity> {
    const resolved = await this.resolveCatalogVersion(
      opts.extensionIdentifier,
      opts.extensionVersion,
    );

    if (resolved?.versionId) {
      const existing = await this.runs.findOne({
        where: {
          examSessionId: opts.examSessionId,
          versionId: resolved.versionId,
          studentMssv: opts.studentMssv,
          requiredDeliverableId: opts.requiredDeliverableId,
          kind: 'vs_student',
          status: In(['pending', 'running', 'completed']),
        },
      });
      if (existing) {
        if (existing.status === 'completed' && opts.trigger === 'manual') {
          // fall through - tạo run mới, giữ completed cũ
        } else {
          return existing;
        }
      }
    }

    const language = await this.resolveJplagLanguage(
      opts.examSessionId,
      opts.requiredDeliverableId,
    );

    const run = await this.runs.save(
      this.runs.create({
        examSessionId: opts.examSessionId,
        extensionPk: resolved?.extensionPk ?? null,
        versionId: resolved?.versionId ?? null,
        extensionIdentifier: opts.extensionIdentifier,
        extensionVersion: opts.extensionVersion,
        kind: 'vs_student',
        status: 'pending',
        trigger: opts.trigger,
        language,
        studentMssv: opts.studentMssv,
        requiredDeliverableId: opts.requiredDeliverableId,
        submissionId: opts.submissionId,
      }),
    );

    await this.jplagQueue.add(
      'vs-student',
      { runId: run.id },
      { ...IDE_EXTENSION_JPLAG_JOB_OPTIONS, jobId: `jplag-vs-student-${run.id}` },
    );
    return run;
  }

  /**
   * After VSIX extract becomes ready: bind versionId onto waiting vs_model runs
   * and re-enqueue so JPlag does not stay failed from the scans/batch race.
   */
  async onVersionExtractReady(versionId: string): Promise<void> {
    const ver = await this.versions.findOne({
      where: { id: versionId },
      relations: { extension: true },
    });
    if (!ver?.extension) return;

    const identifier = ver.extension.identifier;
    const version = ver.version;

    const candidates = await this.runs.find({
      where: [
        { versionId, kind: 'vs_model', status: In(['pending', 'failed']) },
        {
          extensionIdentifier: identifier,
          extensionVersion: version,
          kind: 'vs_model',
          status: In(['pending', 'failed']),
        },
      ],
    });

    for (const run of candidates) {
      if (run.status === 'failed' && !isRetryableVsModelError(run.error)) {
        continue;
      }
      if (!run.versionId) {
        run.versionId = versionId;
        run.extensionPk = ver.extensionPk;
      }
      run.status = 'pending';
      run.error = null;
      await this.runs.save(run);
      await this.enqueueVsModelJob(run.id, 0);
    }
  }

  async processVsModel(runId: string): Promise<void> {
    const run = await this.runs.findOne({ where: { id: runId } });
    if (!run || run.kind !== 'vs_model') return;
    if (run.status === 'completed') return;

    run.status = 'running';
    run.error = null;
    await this.runs.save(run);

    try {
      if (!run.versionId && run.extensionVersion) {
        const resolved = await this.resolveCatalogVersion(
          run.extensionIdentifier,
          run.extensionVersion,
        );
        if (resolved) {
          run.versionId = resolved.versionId;
          run.extensionPk = resolved.extensionPk;
          await this.runs.save(run);
        }
      }

      if (!run.versionId) {
        await this.deferVsModel(
          run,
          `Chờ catalog/VSIX cho ${run.extensionIdentifier}@${run.extensionVersion}.`,
        );
        return;
      }

      const verRow = await this.versions.findOne({ where: { id: run.versionId } });
      if (!verRow) {
        await this.deferVsModel(run, 'Chờ catalog/VSIX…');
        return;
      }
      if (verRow.extractStatus === 'failed') {
        throw new BadRequestException('Giải nén VSIX thất bại.');
      }
      if (verRow.extractStatus !== 'ready') {
        await this.deferVsModel(run, 'Chờ giải nén VSIX…');
        return;
      }

      const language = await this.resolveRunLanguage(run);
      const normalized = await this.ideExtensions.getNormalizedSources(run.versionId);
      if (normalized.mode === 'none' || normalized.items.length === 0) {
        throw new BadRequestException('Extension không có snippet đã chuẩn hóa.');
      }

      const answer = await this.gradingReference.getAnswerCompareObject(run.examSessionId);
      if (!answer) {
        // Chờ GV upload zip/source - không fail cứng (scan thường chạy trước đáp án).
        await this.deferVsModel(
          run,
          'Chờ mã đáp án mẫu (file nguồn hoặc gói .zip)…',
        );
        return;
      }
      const compareFiles = await loadCompareFilesFromBytes(
        answer.bytes,
        answer.filename,
        language,
      );
      if (compareFiles.length === 0) {
        throw new BadRequestException(
          'Đáp án mẫu không có file mã nguồn phù hợp ngôn ngữ.',
        );
      }

      const dual = await this.jplagRunner.runDualComparison({
        language,
        extensionItems: normalized.items,
        compareFiles,
      });
      await this.persistDualResult(run, dual.runs);
    } catch (error) {
      run.status = 'failed';
      run.error = (error instanceof Error ? error.message : String(error)).slice(0, 2000);
      await this.runs.save(run);
      this.logger.warn(`vs_model run ${runId} failed: ${run.error}`);
    }
  }

  /** Leave run pending and re-queue after a short delay (catalog/extract race). */
  private async deferVsModel(run: IdeExtensionJplagRunEntity, reason: string): Promise<void> {
    const ageMs = Date.now() - new Date(run.createdAt).getTime();
    const maxWaitMs = 30 * 60 * 1000;
    if (ageMs > maxWaitMs) {
      run.status = 'failed';
      run.error = `${reason} (hết thời gian chờ pipeline).`.slice(0, 2000);
      await this.runs.save(run);
      this.logger.warn(`vs_model run ${run.id} gave up waiting: ${run.error}`);
      return;
    }

    run.status = 'pending';
    run.error = reason.slice(0, 2000);
    await this.runs.save(run);
    await this.enqueueVsModelJob(run.id, 10_000);
  }

  private async enqueueVsModelJob(runId: string, delayMs: number): Promise<void> {
    await this.jplagQueue.add(
      'vs-model',
      { runId },
      {
        ...IDE_EXTENSION_JPLAG_JOB_OPTIONS,
        delay: delayMs > 0 ? delayMs : undefined,
        // Unique jobId so re-enqueue after extract ready is not swallowed.
        jobId: `jplag-vs-model-${runId}-${Date.now()}`,
      },
    );
  }

  async processVsStudent(runId: string): Promise<void> {
    const run = await this.runs.findOne({ where: { id: runId } });
    if (!run || run.kind !== 'vs_student') return;
    if (run.status === 'completed') return;

    run.status = 'running';
    run.error = null;
    await this.runs.save(run);

    try {
      if (!run.versionId) {
        throw new BadRequestException(
          `Chưa có bản VSIX trong catalog cho ${run.extensionIdentifier}@${run.extensionVersion}.`,
        );
      }
      if (!run.submissionId) {
        throw new BadRequestException('Thiếu submissionId.');
      }
      const language = await this.resolveRunLanguage(
        run,
        run.requiredDeliverableId,
      );
      const normalized = await this.ideExtensions.getNormalizedSources(run.versionId);
      if (normalized.mode === 'none' || normalized.items.length === 0) {
        throw new BadRequestException('Extension không có snippet đã chuẩn hóa.');
      }

      const submission = await this.submissions.findOne({ where: { id: run.submissionId } });
      if (!submission?.storageKey) {
        throw new BadRequestException('Không tìm thấy bài nộp.');
      }
      const bytes = await this.storage.getObject(submission.storageKey);
      const compareFiles = await loadCompareFilesFromBytes(
        bytes,
        submission.storageKey.split('/').pop() ?? 'submission.zip',
        language,
      );
      if (compareFiles.length === 0) {
        throw new BadRequestException('Bài nộp không có file mã nguồn phù hợp ngôn ngữ.');
      }

      const dual = await this.jplagRunner.runDualComparison({
        language,
        extensionItems: normalized.items,
        compareFiles,
      });
      await this.persistDualResult(run, dual.runs);
    } catch (error) {
      run.status = 'failed';
      run.error = (error instanceof Error ? error.message : String(error)).slice(0, 2000);
      await this.runs.save(run);
      this.logger.warn(`vs_student run ${runId} failed: ${run.error}`);
    }
  }

  async listRuns(examSessionId: string): Promise<IdeExtensionJplagRunEntity[]> {
    return this.runs.find({
      where: { examSessionId },
      order: { createdAt: 'DESC' },
    });
  }

  async getRun(runId: string): Promise<IdeExtensionJplagRunEntity> {
    const run = await this.runs.findOne({ where: { id: runId } });
    if (!run) throw new NotFoundException('Không tìm thấy JPlag run.');
    return run;
  }

  async getRunComparison(
    runId: string,
    profile: 'text' | 'language',
  ): Promise<{
    run: IdeExtensionJplagRunEntity;
    profile: 'text' | 'language';
    cliLanguage: string;
    similarity: number;
    firstSubmission: string | null;
    secondSubmission: string | null;
    comparison: {
      files: Array<{ id: string; path: string; content: string }>;
      matches: unknown[];
    } | null;
    reportUrl: string | null;
  }> {
    const run = await this.getRun(runId);
    const key = profile === 'text' ? run.comparisonTextKey : run.comparisonLanguageKey;
    const reportKey = profile === 'text' ? run.reportTextKey : run.reportLanguageKey;
    if (!key) {
      throw new BadRequestException(`Chưa có comparison cho profile ${profile}.`);
    }
    const buf = await this.storage.getObject(key);
    const stored = JSON.parse(buf.toString('utf8')) as {
      files?: Array<{ id: string; path: string; content: string }>;
      matches?: unknown[];
      firstSubmission?: string | null;
      secondSubmission?: string | null;
      similarity?: number;
      cliLanguage?: string;
      profile?: string;
    };
    let reportUrl: string | null = null;
    if (reportKey) {
      const { downloadUrl } = await this.storage.generateDownloadUrl(reportKey, {
        filename: `jplag-${run.kind}-${profile}.jplag`,
      });
      reportUrl = downloadUrl;
    }
    const similarity =
      typeof stored.similarity === 'number'
        ? stored.similarity
        : profile === 'text'
          ? (run.similarityText ?? 0)
          : (run.similarityLanguage ?? 0);
    return {
      run,
      profile,
      cliLanguage: stored.cliLanguage ?? run.language ?? profile,
      similarity,
      firstSubmission: stored.firstSubmission ?? null,
      secondSubmission: stored.secondSubmission ?? null,
      comparison:
        stored.files || stored.matches
          ? { files: stored.files ?? [], matches: stored.matches ?? [] }
          : null,
      reportUrl,
    };
  }

  async retryVsModel(examSessionId: string, runId: string): Promise<IdeExtensionJplagRunEntity> {
    const prev = await this.getRun(runId);
    if (prev.examSessionId !== examSessionId) {
      throw new NotFoundException('Không tìm thấy JPlag run.');
    }
    if (!prev.extensionVersion) {
      throw new BadRequestException('Run thiếu extension version.');
    }
    return this.enqueueVsModel({
      examSessionId,
      extensionIdentifier: prev.extensionIdentifier,
      extensionVersion: prev.extensionVersion,
      trigger: 'manual',
    });
  }

  private async persistDualResult(
    run: IdeExtensionJplagRunEntity,
    dualRuns: Awaited<ReturnType<JplagRunnerService['runDualComparison']>>['runs'],
  ): Promise<void> {
    const text = dualRuns.find((r) => r.profile === 'text');
    const language = dualRuns.find((r) => r.profile === 'language');
    const prefix = [
      IDE_EXTENSION_KEY_PREFIX,
      run.extensionPk ?? 'unknown',
      run.versionId ?? 'unknown',
      'jplag-exam',
      run.id,
    ].join('/');

    if (text) {
      run.similarityText = text.similarity;
      run.reportTextKey = `${prefix}/text.jplag`;
      run.comparisonTextKey = `${prefix}/text-comparison.json`;
      await this.storage.putObject(run.reportTextKey, text.reportBuffer, 'application/octet-stream');
      await this.storage.putObject(
        run.comparisonTextKey,
        Buffer.from(
          JSON.stringify({
            ...(text.comparison ?? { files: [], matches: [] }),
            firstSubmission: text.firstSubmission,
            secondSubmission: text.secondSubmission,
            similarity: text.similarity,
            cliLanguage: text.cliLanguage,
            profile: 'text',
          }),
          'utf8',
        ),
        'application/json',
      );
    }
    if (language) {
      run.similarityLanguage = language.similarity;
      run.reportLanguageKey = `${prefix}/language.jplag`;
      run.comparisonLanguageKey = `${prefix}/language-comparison.json`;
      await this.storage.putObject(
        run.reportLanguageKey,
        language.reportBuffer,
        'application/octet-stream',
      );
      await this.storage.putObject(
        run.comparisonLanguageKey,
        Buffer.from(
          JSON.stringify({
            ...(language.comparison ?? { files: [], matches: [] }),
            firstSubmission: language.firstSubmission,
            secondSubmission: language.secondSubmission,
            similarity: language.similarity,
            cliLanguage: language.cliLanguage,
            profile: 'language',
          }),
          'utf8',
        ),
        'application/json',
      );
    }

    run.status = 'completed';
    run.error = null;
    await this.runs.save(run);
  }

  private async resolveCatalogVersion(
    identifier: string,
    version: string,
  ): Promise<{ extensionPk: string; versionId: string } | null> {
    const ext = await this.extensions.findOne({ where: { identifier } });
    if (!ext) return null;
    const ver = await this.versions.findOne({
      where: { extensionPk: ext.id, version },
    });
    if (!ver) return null;
    return { extensionPk: ext.id, versionId: ver.id };
  }

  /**
   * Lúc chạy job: nếu run còn thiếu language (gắn đề kho sau khi enqueue, hoặc
   * enqueue lúc chưa có language), resolve lại từ đề / deliverable rồi ghi run.
   */
  private async resolveRunLanguage(
    run: IdeExtensionJplagRunEntity,
    requiredDeliverableId?: string | null,
  ): Promise<JplagDemoLanguage> {
    const fresh = await this.resolveJplagLanguage(
      run.examSessionId,
      requiredDeliverableId ?? run.requiredDeliverableId,
    );
    const chosen = fresh ?? run.language;
    if (fresh && fresh !== run.language) {
      run.language = fresh;
      await this.runs.save(run);
    }
    return requireJplagLanguage(chosen);
  }

  /**
   * JPlag language: ưu tiên đề (`exam_problem`), thiếu thì fallback gói nộp
   * `code_project`. Không đổi đường chấm / sandbox.
   */
  private async resolveJplagLanguage(
    examSessionId: string,
    requiredDeliverableId?: string | null,
  ): Promise<string | null> {
    const problems: Array<{
      ordinal: number;
      language: string | null;
      required_deliverable_id: string | null;
    }> = await this.runs.manager.query(
      `
      SELECT ordinal, language, required_deliverable_id
        FROM examcollect.exam_problem
       WHERE exam_session_id = $1
       ORDER BY ordinal ASC
      `,
      [examSessionId],
    );

    const deliverableRows = await this.deliverables.find({
      where: { examSessionId },
      order: { createdAt: 'ASC' },
    });

    return pickJplagLanguage({
      problems: problems.map((p) => ({
        ordinal: p.ordinal,
        language: p.language,
        requiredDeliverableId: p.required_deliverable_id,
      })),
      deliverables: deliverableRows.map((d) => ({
        id: d.id,
        deliverableType: d.deliverableType,
        language: d.language,
      })),
      requiredDeliverableId: requiredDeliverableId ?? null,
    });
  }

  private async findBlockedExtensionsForStudent(
    examSessionId: string,
    studentMssv: string,
  ): Promise<BlockedScanHint[]> {
    const rows: Array<{ extension_id: string; version: string | null }> =
      await this.runs.manager.query(
        `
        SELECT DISTINCT i.extension_id, i.version
        FROM examcollect.ide_extension_scan_item i
        INNER JOIN examcollect.ide_extension_scan s ON s.id = i.scan_id
        WHERE s.exam_session_id = $1
          AND s.student_mssv = $2
          AND i.verdict = 'blocked'
        `,
        [examSessionId, studentMssv],
      );
    return rows.map((r) => ({
      extensionId: r.extension_id,
      version: r.version,
      studentMssv,
    }));
  }

}

/**
 * Bytes bài nộp / đáp án mẫu → file so JPlag. Nhận .zip (lọc đuôi theo ngôn ngữ)
 * hoặc một file nguồn đơn. Zip hợp lệ nhưng không có mã phù hợp → lỗi, không
 * nhét cả archive nhị phân vào một file giả.
 */
export async function loadCompareFilesFromBytes(
  bytes: Buffer,
  filename: string,
  language: JplagDemoLanguage,
): Promise<JplagCompareFile[]> {
  if (language === 'cpp' || language === 'python3') {
    const extracted = await sourceFilesOf(
      bytes,
      filename,
      language === 'python3' ? 'python' : 'cpp',
    );
    if (extracted.kind !== 'ok') {
      throw new BadRequestException(extracted.reason);
    }
    return extracted.files;
  }

  // JS/TS/Java: unzip allowed suffixes (or treat as single text file).
  const format = detectArchiveFormat(bytes);
  if (format === 'rar') {
    throw new BadRequestException(
      'Gói RAR chưa hỗ trợ cho JPlag - hãy dùng .zip hoặc file mã nguồn.',
    );
  }
  if (format === 'zip') {
    const allowed = JPLAG_DEMO_EXT_BY_LANGUAGE[language];
    const zip = await JSZip.loadAsync(bytes);
    const out: JplagCompareFile[] = [];
    for (const name of Object.keys(zip.files)) {
      const entry = zip.files[name];
      if (!entry || entry.dir) continue;
      const rel = sanitizeRelativePath(name);
      if (!rel) continue;
      const lower = rel.toLowerCase();
      if (!allowed.some((e) => lower.endsWith(e))) continue;
      out.push({ path: rel, content: await entry.async('string') });
    }
    if (out.length === 0) {
      throw new BadRequestException(
        'Gói nén không có file mã nguồn phù hợp ngôn ngữ.',
      );
    }
    return out;
  }

  return [{ path: guessSourcePath(filename, language), content: bytes.toString('utf8') }];
}

export function mapDeclaredToJplag(
  lang: DeclaredLanguage | string | null,
): JplagDemoLanguage | null {
  if (!lang) return null;
  const v = lang.trim().toLowerCase();
  if (v === 'python') return 'python3';
  if (v === 'cpp' || v === 'c') return 'cpp';
  if (v === 'java') return 'java';
  if (v === 'node' || v === 'javascript') return 'javascript';
  if (v === 'typescript') return 'typescript';
  // Stack web / Spring trong kho đề - so khớp khi exam_problem còn giữ giá trị thô.
  if (v === 'static' || v === 'vite-react' || v === 'express') return 'javascript';
  if (v === 'spring-boot') return 'java';
  if (isJplagDemoLanguage(v)) return v;
  return null;
}

export type JplagLanguageProblemHint = {
  ordinal: number;
  language: string | null;
  requiredDeliverableId: string | null;
};

export type JplagLanguageDeliverableHint = {
  id: string;
  deliverableType: string;
  language: string | null;
};

/**
 * Ưu tiên ngôn ngữ đề (`exam_problem`), thiếu thì fallback gói nộp code_project.
 * Pure - dùng cho unit test và `resolveJplagLanguage`.
 */
export function pickJplagLanguage(input: {
  problems: JplagLanguageProblemHint[];
  deliverables: JplagLanguageDeliverableHint[];
  requiredDeliverableId?: string | null;
}): JplagDemoLanguage | null {
  const fromExam = languageFromExamProblems(
    input.problems,
    input.requiredDeliverableId ?? null,
  );
  if (fromExam) return fromExam;

  const delivId = input.requiredDeliverableId ?? null;
  if (delivId) {
    const matched = input.deliverables.find((d) => d.id === delivId);
    const mapped = mapDeclaredToJplag(matched?.language ?? null);
    if (mapped) return mapped;
  }

  const code = input.deliverables.find(
    (d) => d.deliverableType === 'code_project' && d.language,
  );
  return mapDeclaredToJplag(code?.language ?? null);
}

function languageFromExamProblems(
  problems: JplagLanguageProblemHint[],
  requiredDeliverableId: string | null,
): JplagDemoLanguage | null {
  if (problems.length === 0) return null;

  if (requiredDeliverableId) {
    const linked = problems.find((p) => p.requiredDeliverableId === requiredDeliverableId);
    const linkedMapped = mapDeclaredToJplag(linked?.language ?? null);
    if (linkedMapped) return linkedMapped;
    const first = problems.find((p) => p.ordinal === 1) ?? problems[0];
    return mapDeclaredToJplag(first?.language ?? null);
  }

  if (problems.length === 1) {
    return mapDeclaredToJplag(problems[0]?.language ?? null);
  }

  const mapped = problems.map((p) => mapDeclaredToJplag(p.language));
  if (mapped.some((m) => m === null)) return null;
  const distinct = new Set(mapped);
  if (distinct.size === 1) return mapped[0] ?? null;
  return null;
}

/** Errors from catalog/extract / missing model-answer race - safe to retry. */
function isRetryableVsModelError(error: string | null): boolean {
  if (!error) return true;
  return /chờ|catalog|vsix|giải nén|extract|chưa có bản|đáp án mẫu|model_answer/i.test(
    error,
  );
}

function requireJplagLanguage(lang: string | null): JplagDemoLanguage {
  const mapped = mapDeclaredToJplag(lang);
  if (!mapped) {
    throw new BadRequestException(
      'Chưa xác định ngôn ngữ JPlag (cần exam_problem.language hoặc required_deliverable.code_project.language).',
    );
  }
  return mapped;
}

function guessSourcePath(storageKey: string, language: JplagDemoLanguage): string {
  const base = storageKey.split('/').pop() ?? 'model';
  if (/\.(cpp|cc|cxx|h|hpp|py|java|js|jsx|ts|tsx)$/i.test(base)) return base;
  if (language === 'python3') return 'main.py';
  if (language === 'java') return 'Main.java';
  if (language === 'javascript' || language === 'typescript') return 'main.js';
  return 'main.cpp';
}

/** Stable short id for job keys (unused currently but handy). */
export function shortHash(input: string): string {
  return createHash('sha256').update(input).digest('hex').slice(0, 12);
}
