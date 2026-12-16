import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'node:crypto';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { ExamSessionEntity } from '../exam-session/entities/exam-session.entity';
import { extractText } from '../grading/extract-text';
import { ANSWER_SOURCE_MAX_BYTES, AnswerSource, GradingReferenceService } from '../grading/grading-reference.service';
import { SandboxPort } from '../grading/investigator/tools';
import { costOf } from '../grading/investigator/pricing';
import { INVESTIGATOR_DEPS, InvestigatorDeps } from '../grading/pipeline/investigator-deps';
import { ensureDefaultProblem, resolveProblemConfig } from '../grading/problem/resolve-problem-config';
import { computeRubricCoverage, RubricCoverageEntry } from '../grading/rules/rubric-coverage';
import { loadRubricGroupIntents, RubricGroupIntent } from '../grading/rules/rubric-group-intents';
import { assertSessionRouteAllowed } from '../grading/problem/session-route-guard';
import { TestRunStatus } from '../grading/entities/grading-test-run.entity';
import { buildExecRequest, MAX_CASES_PER_JOB, RunnableCase } from '../grading/test-bundle/run-source';
import { BundleCaseInput, TestBundleService } from '../grading/test-bundle/test-bundle.service';
import { busyMessage, CheckTrace, FinishRun, RunUsage, TestRunStore } from '../grading/test-bundle/test-run.store';
import { JAVA_MAX_CASES_PER_JOB, SandboxLanguage, sandboxLanguage } from '../sandbox/contract';
import { StorageService } from '../storage/storage.service';
import { AiUsageEntity } from './entities/ai-usage.entity';
import { GenerateQuotaService } from './generate-quota.service';
import { AuthoringUsage } from './ai-provider/exam-authoring-provider';
import {
  buildRubricGroupMap,
  checkExamples,
  coverageWarnings,
  describeDropped,
  DroppedRef,
  exampleIsInStatement,
  interpretRuns,
  javaArgsProblem,
  KeptCase,
  prefilterCases,
  rubricCoverageWarnings,
} from './ruler/ruler-core';
import { RULER_PROMPT_VERSION, RulerMode } from './ruler/ruler-prompt';
import { RULER_PROVIDER, RulerCheckOutcome, RulerProvider, RulerProviderFailure } from './ruler/ruler-provider';
import { selectCandidates, shouldAbort } from './ruler/ruler-crosscheck';
import {
  caseStates,
  CHECKER_UNAVAILABLE_WARNING,
  CrossCheckRun,
  clip,
  CrossCheckSummary,
  disagreementError,
  EXAMPLE_PREFIX,
  MAX_MISMATCHES_SHOWN,
  runCrossCheck,
} from './ruler/cross-check-run';
import { execOrStop, harnessOf, liveSandbox } from './ruler/ruler-exec';

/** Đuôi file mã đáp án theo ngôn ngữ (khoá kho: `source-<băm>.<đuôi>`). Khớp `ANSWER_SOURCE_EXTENSIONS`. */
const SOURCE_EXTENSION: Record<SandboxLanguage, string> = { cpp: 'cpp', python: 'py', java: 'java' };
/** Cảnh báo luôn có với bài Java: ví dụ trong đề là dạng nhập/xuất nên thước không được kiểm bằng ví dụ. */
const JAVA_UNVERIFIED_WARNING =
  'Bài Java: không kiểm được bằng ví dụ trong đề (ví dụ trong đề là dạng nhập/xuất). Hãy xem các ca và kết quả trước khi duyệt gói.';

export interface RulerGenerateResult {
  testBundle: { id: string; version: number; caseCount: number; droppedCount: number };
  /** Chỉ có khi sinh từ đề: đáp án mẫu do hệ thống viết nên có độ tin cậy cần báo. */
  ruler?: { trust: 'verified' | 'unverified'; examplesChecked: number };
  run: { runId: string; status: 'pass' };
  warnings: string[];
  /** Mỗi nhóm test của rubric có bao nhiêu ca trong gói; rỗng khi rubric của câu không có luật máy. */
  rubricCoverage: RubricCoverageEntry[];
  /** Chỉ có khi sinh từ đề cho cpp/python (đợt 2): số ca mỗi trạng thái đối chiếu hai đáp án. Java và đường `answer` không có. */
  crossCheck?: CrossCheckSummary;
}

/** Kết quả lượt model kiểm: mã để chạy, hay lý do bỏ đối chiếu. `null` = lượt này không có lượt kiểm (Java, đường `answer`). */
type CheckLeg = { kind: 'code'; code: string } | { kind: 'skipped'; warning: string } | null;

interface Plan {
  problemId: string;
  language: SandboxLanguage;
  statement: string;
  /** Có ở chế độ `answer`: mã của giảng viên đã đọc từ kho và đối chiếu băm. */
  teacher: (AnswerSource & { code: string }) | null;
  /** Nhóm test của các luật máy trong rubric của CÂU (không phải của phiên); rỗng nếu không có. */
  rubricGroups: RubricGroupIntent[];
}

/**
 * Sinh gói test cho MỘT câu (G2b-R Task 3), theo hai đường:
 * - `statement`: model viết đáp án mẫu và đề xuất ca từ đề; đáp án do hệ thống sinh, độ tin cậy do bước kiểm ví dụ quyết;
 * - `answer`: model chỉ đề xuất ca từ đề, output lấy từ chạy mã đáp án của giảng viên.
 *
 * Bất biến (spec §3): output mong đợi CHỈ là stdout của sandbox; không đường nào duyệt hay ghim gói; mọi cổng kiểm chặn
 * TRƯỚC khi gọi model; không chạy được hay lệch ví dụ thì KHÔNG ghi gói hay đáp án nào. Lệnh sandbox nằm NGOÀI transaction
 * (một job có thể chạy 60 giây, không giữ khoá giảng viên suốt thời gian đó); ghi gói, đáp án và đóng dòng chạy là một transaction.
 */
@Injectable()
export class RulerGenerateService {
  private readonly logger = new Logger(RulerGenerateService.name);

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    @InjectRepository(AiUsageEntity) private readonly usage: Repository<AiUsageEntity>,
    @Inject(INVESTIGATOR_DEPS) private readonly deps: InvestigatorDeps,
    @Inject(RULER_PROVIDER) private readonly provider: RulerProvider,
    private readonly references: GradingReferenceService,
    private readonly bundles: TestBundleService,
    private readonly store: TestRunStore,
    private readonly storage: StorageService,
    private readonly quota: GenerateQuotaService,
  ) {}

  async generate(session: ExamSessionEntity, teacherId: string, mode: RulerMode): Promise<RulerGenerateResult> {
    const plan = await this.precheck(session, mode);
    const sandbox = await liveSandbox(this.deps.sandbox, plan.language, this.logger);
    await this.quota.assertWithin(teacherId);

    const runId = await this.store.begin({
      sessionId: session.id,
      problemId: plan.problemId,
      bundleId: null,
      kind: mode === 'statement' ? 'generate_statement' : 'generate_answer',
      caseKey: null,
      sourceSha256: plan.teacher?.sha256 ?? null,
      teacherId,
    });
    // Dấu vết lượt kiểm, do `produce` điền dần: để cả lỗi bất ngờ ở dưới đây cũng đóng dòng chạy với token lượt kiểm đã tiêu.
    const check: CheckTrace = { sourceSha256: null, usage: null };
    try {
      return await this.produce(session, teacherId, mode, plan, sandbox, runId, check);
    } catch (error) {
      // Dòng `running` không bao giờ được treo: lỗi bất ngờ, hay transaction hoàn tác, đều để dòng ở `running`. Đã đóng
      // rồi thì UPDATE này không đổi gì (`WHERE status = 'running'`).
      await this.closeAborted(runId, undefined, check).catch((e: unknown) => this.logger.error(`không đóng được dòng chạy ${runId}: ${String(e)}`));
      throw error;
    }
  }

  /** MỘT chỗ đóng dòng chạy bằng `aborted`, luôn mang dấu vết lượt kiểm (`check`) và token lượt chính nếu đã biết. */
  private closeAborted(runId: string, usage: RunUsage | undefined, check: CheckTrace): Promise<boolean> {
    return this.store.finish(runId, 'aborted', { ...(usage ? { usage } : {}), check });
  }

  /** Mọi kiểm tra không tốn tiền, theo thứ tự rẻ → đắt. Không gì ở đây gọi model hay chạy sandbox. */
  private async precheck(session: ExamSessionEntity, mode: RulerMode): Promise<Plan> {
    await this.references.assertNotGradedYet(session);
    // Giao dịch ngắn: cổng route (phiên nhiều câu, đề cương đã xác nhận → 409) và tạo câu mặc định nếu chưa có.
    const problemId = await this.ds.transaction(async (m) => {
      await assertSessionRouteAllowed(m, session.id);
      return ensureDefaultProblem(m, session.id);
    });

    const cfg = await resolveProblemConfig(this.ds.manager, session.id);
    const language = sandboxLanguage.safeParse(cfg?.language);
    if (!language.success) {
      throw new BadRequestException('Sinh gói test chỉ hỗ trợ bài C++, Python hoặc Java; câu này chưa khai ngôn ngữ nào trong ba thứ đó.');
    }

    // Rubric của câu 1 (`exam_problem.rubric_id`), không đọc cột bí danh của phiên. Một lần đọc rẻ, trước mọi lệnh tốn tiền.
    const rubricGroups = await loadRubricGroupIntents(this.ds.manager, session.teacherId, cfg?.rubricId ?? null);

    const live = await this.store.liveRunKind(session.id);
    if (live !== null) throw new ConflictException(busyMessage(live));

    let teacher: Plan['teacher'] = null;
    if (mode === 'statement') {
      if ((await this.references.answerState(session.id)).teacherOwned) {
        throw new ConflictException(
          'Phiên đã có đáp án mẫu của giảng viên — không ghi đè. Dùng "Sinh gói test từ đáp án của bạn" để sinh gói từ chính đáp án đó.',
        );
      }
    } else {
      teacher = await this.readTeacherSource(session.id);
    }

    const loaded = await this.references.loadForGrading(session.id);
    if (loaded.questionText === undefined && loaded.questionPdf === undefined) {
      throw new ConflictException('Phiên chưa có đề bài (hoặc không đọc được file đề) — hãy chọn đề bài trước khi sinh gói test.');
    }
    // loadForGrading đã trích chữ của DOCX/TXT vào questionText. PDF chỉ có bytes, và extractText trả rỗng cho PDF,
    // nên rơi xuống nhánh 422 bên dưới — đúng như thông báo ghi.
    const statement = (
      loaded.questionText ?? (loaded.questionPdf ? await extractText(loaded.questionPdf, loaded.questionFilename ?? '') : '')
    ).trim();
    if (!statement) {
      const name = loaded.questionFilename ? ` (${loaded.questionFilename})` : '';
      throw new UnprocessableEntityException(`Đề bài chưa đọc được thành chữ${name} — cần đề dạng DOCX hoặc TXT.`);
    }

    return { problemId, language: language.data, statement, teacher, rubricGroups };
  }

  /** Mã đáp án của giảng viên: đọc từ kho bằng khoá theo băm rồi đối chiếu băm, cùng luật với chạy thử. */
  private async readTeacherSource(sessionId: string): Promise<AnswerSource & { code: string }> {
    const source = await this.references.getAnswerSource(sessionId);
    if (!source) throw new ConflictException('Chưa có mã đáp án để sinh gói test — hãy tải mã đáp án lên trước.');
    // Băm BYTE thô, đúng thứ `confirmAnswerSource` đã băm (xem `TestRunService`).
    const bytes = await this.storage.getObject(source.key);
    const code = bytes.toString('utf8');
    if (createHash('sha256').update(bytes).digest('hex') !== source.sha256) {
      this.logger.error(`Mã đáp án của phiên ${sessionId}: object ${source.key} không khớp băm đã ghi`);
      throw new ConflictException('Mã đáp án trên kho không khớp băm đã ghi — hãy tải mã lên lại.');
    }
    return { ...source, code };
  }

  private async produce(
    session: ExamSessionEntity,
    teacherId: string,
    mode: RulerMode,
    plan: Plan,
    sandbox: SandboxPort,
    runId: string,
    check: CheckTrace,
  ): Promise<RulerGenerateResult> {
    // 1. Hai lượt model ĐỘC LẬP chạy song song: model đề xuất, và (chỉ đường đề, cpp/python) model kiểm viết một đáp án brute-force
    // chỉ từ đề. Token đã tiêu thì ghi TRƯỚC mọi việc khác, kể cả khi lượt chính hỏng: lượt hỏng sau đó vẫn tốn tiền thật.
    const [mainResult, checkResult] = await Promise.allSettled([
      this.provider.propose({
        statement: plan.statement,
        language: plan.language,
        ...(plan.teacher ? { teacherAnswer: plan.teacher.code } : {}),
        // Vắng hẳn khi không có nhóm: request tới model không đổi so với trước.
        ...(plan.rubricGroups.length > 0 ? { rubricGroups: plan.rubricGroups } : {}),
      }),
      mode === 'statement' && plan.language !== 'java' ? this.provider.proposeChecker({ statement: plan.statement, language: plan.language }) : Promise.resolve(null),
    ]);
    const leg = await this.settleChecker(teacherId, checkResult, check);
    if (mainResult.status === 'rejected') return this.failMain(runId, teacherId, mainResult.reason, check);
    const { proposal } = mainResult.value;
    const usage = this.usageOf(mainResult.value.usage, mainResult.value.promptVersion);
    await this.recordUsage(teacherId, mainResult.value.usage, usage.costUsd);

    const close = (status: TestRunStatus, extra: FinishRun = {}, manager?: EntityManager): Promise<boolean> =>
      this.store.finish(runId, status, { usage, check, ...extra }, manager);
    const stop = async (status: TestRunStatus, error: HttpException, extra: FinishRun = {}): Promise<never> => {
      await close(status, extra);
      throw error;
    };

    // 2. Mã chạy: của model (chế độ đề) hay của giảng viên.
    const code = plan.teacher ? plan.teacher.code : proposal.modelAnswer;
    if (code === null || code.trim() === '') {
      return stop('fail', new UnprocessableEntityException('Model không trả mã đáp án — thử lại hoặc tự tạo gói test.'));
    }
    if (Buffer.byteLength(code, 'utf8') > ANSWER_SOURCE_MAX_BYTES) {
      return stop('fail', new UnprocessableEntityException('Mã đáp án model viết quá lớn — thử lại hoặc tự tạo gói test.'));
    }

    // Java: đáp án là một phương thức được bộ chạy gọi theo tên, nên phải có tên đó.
    if (plan.language === 'java' && proposal.harnessMethod === null) {
      return stop('fail', new UnprocessableEntityException('Model không khai tên phương thức đáp án cho bài Java — thử lại.'));
    }

    // 3. Lọc TRƯỚC khi chạy. Java: ví dụ trong đề là dạng nhập/xuất (stdin), không gọi được qua bộ chạy đối số, nên không
    // kiểm ví dụ và trần ca là trần Java đã đo (spec D9). Ví dụ chạy chung job với ca nên chiếm chỗ trong trần.
    const java = plan.language === 'java';
    const examples = java ? [] : proposal.examples;
    const runnableExamples = examples
      .map((example, index) => ({ example, index }))
      .filter(({ example }) => exampleIsInStatement(example, plan.statement));
    const caseCap = java ? JAVA_MAX_CASES_PER_JOB : MAX_CASES_PER_JOB;
    const filtered = prefilterCases(
      proposal.cases,
      plan.statement,
      caseCap - runnableExamples.length,
      java ? javaArgsProblem : undefined,
    );
    // Chấm so nhóm bằng `===`: ca của nhóm rubric phải mang ĐÚNG chuỗi nhóm của luật ('Biên âm'), không phải slug ('bien_am').
    // Áp lên cả ca bị bỏ: giảng viên thấy chúng trong gói và có thể giữ lại, và nhóm của chúng phải đúng như ca thường.
    const groupMap = buildRubricGroupMap(plan.rubricGroups);
    const kept = filtered.kept.map((k) => ({ ...k, group: groupMap.resolve(k.group) }));
    const dropped = filtered.dropped.map((d) => ({ ...d, group: groupMap.resolve(d.group) }));
    if (kept.length === 0) {
      return stop('dropped_all', new ConflictException(this.droppedAllMessage(proposal.cases.length, dropped.map((d) => ({ name: d.name, reason: d.reason })))));
    }

    // 4. Chạy đáp án hai lần: output ổn định hay bỏ ca (D-C).
    const jobCases: RunnableCase[] = [
      ...kept.map((k) => ({ name: k.key, group: k.group, input: k.input, expected: null })),
      ...runnableExamples.map(({ example, index }) => ({ name: `${EXAMPLE_PREFIX}${index}`, group: null, input: example.input, expected: null })),
    ];
    const harness = harnessOf(plan.language, proposal.harnessMethod);
    const request = buildExecRequest(plan.language, code, jobCases, undefined, harness);
    const first = await execOrStop(sandbox, request, stop, this.logger);
    const second = await execOrStop(sandbox, request, stop, this.logger);
    const runCases = first.cases.map((c) => ({ name: c.name, status: c.status, ms: c.ms, diff: null }));
    const host = first.host ? { ...first.host } : null;

    const { stable, dropped: unstable } = interpretRuns(first, second, jobCases.map((c) => c.name));

    // 5. Ví dụ trong đề: đáp án chạy thật phải tái tạo đúng chúng. Lệch → không ghi gì; hệ thống không kết luận đáp án sai.
    const checked = checkExamples(examples, plan.statement, (index) => stable.get(`${EXAMPLE_PREFIX}${index}`) ?? null);
    if (checked.mismatches.length > 0) {
      return stop(
        'fail',
        new UnprocessableEntityException({
          message:
            'Đáp án chạy thật không tái tạo đúng ví dụ trong đề. Hệ thống không kết luận đáp án sai (ví dụ trong đề có thể sai chính tả) — hãy xem và quyết định.',
          mismatches: checked.mismatches.slice(0, MAX_MISMATCHES_SHOWN).map((m) => ({
            input: clip(m.input),
            expected: clip(m.expected),
            actual: clip(m.actual),
          })),
        }),
        { host, cases: runCases },
      );
    }

    // 6. Dựng ca của gói: ca ổn định, ca bị bỏ trước khi chạy, ca bị bỏ vì không ổn định — hai loại sau vẫn nằm trong gói
    // kèm lý do, để giảng viên thấy hệ thống đã bỏ gì.
    const unstableReason = new Map(unstable.map((d) => [d.name, d.reason]));
    const stableKept = kept.filter((k) => stable.has(k.key));
    const unstableKept = kept.filter((k) => !stable.has(k.key));
    if (stableKept.length === 0) {
      const reasons = [
        ...dropped.map((d) => ({ name: d.name, reason: d.reason })),
        ...unstableKept.map((k) => ({ name: k.key, reason: unstableReason.get(k.key) ?? 'không chạy ổn định' })),
      ];
      return stop('dropped_all', new ConflictException(this.droppedAllMessage(proposal.cases.length, reasons)), { host, cases: runCases });
    }

    // 6b. Đối chiếu với đáp án kiểm độc lập (đợt 2), chỉ trên ca nhỏ. Hỏng hóc của lượt kiểm chỉ BỎ đối chiếu (ca not_checked kèm cảnh báo),
    // không bao giờ dừng lượt sinh; chỉ bất đồng ở ĐA SỐ ca mới dừng (422). Output của đáp án kiểm không bao giờ thành expected_output.
    const candidates = leg === null ? [] : selectCandidates(kept, stable);
    let crossRun: CrossCheckRun | null = null;
    if (leg?.kind === 'skipped') crossRun = { status: 'skipped', warning: leg.warning };
    else if (leg?.kind === 'code' && plan.language !== 'java') {
      crossRun = await runCrossCheck({
        sandbox,
        language: plan.language,
        checkCode: leg.code,
        statement: plan.statement,
        examples,
        runnableExamples,
        candidates,
        onJobFailure: (detail) => this.logger.warn(detail),
      });
      if (crossRun.status === 'done' && shouldAbort(crossRun.result)) {
        return stop('fail', disagreementError(candidates, crossRun.result), { host, cases: runCases });
      }
    }
    const crossed = crossRun ? caseStates(stableKept.map((k) => k.key), crossRun) : null;
    const stateOf = (key: string) => {
      const one = crossed?.states.get(key);
      return one ? { crossCheck: one.state, checkOutput: one.checkOutput } : {};
    };
    const bundleCases: BundleCaseInput[] = [
      ...stableKept.map((k) => ({ caseKey: k.key, group: k.group, input: k.input, expectedOutput: stable.get(k.key) as string, constraintQuote: k.quote, ...stateOf(k.key) })),
      ...unstableKept.map((k) => this.droppedCase(k, unstableReason.get(k.key) ?? 'không chạy ổn định')),
      ...dropped.map((d) => ({ caseKey: d.key, group: d.group, input: d.input, expectedOutput: '', constraintQuote: null, autoDroppedReason: d.reason })),
    ];
    const rubricCoverage = computeRubricCoverage(
      plan.rubricGroups,
      bundleCases.map((c) => ({ group: c.group, autoDropped: c.autoDroppedReason != null, crossCheck: c.crossCheck })),
    );
    const warnings = [
      ...coverageWarnings(
        proposal.cases.length,
        stableKept,
        [...dropped.map((d) => ({ name: d.name, reason: d.reason })), ...unstableKept.map((k) => ({ name: k.key, reason: unstableReason.get(k.key) ?? 'không chạy ổn định' }))],
        plan.rubricGroups.length > 0,
      ),
      ...rubricCoverageWarnings(rubricCoverage, groupMap.collisions),
    ];
    if (java) warnings.unshift(JAVA_UNVERIFIED_WARNING);
    if (crossRun?.warning) warnings.push(crossRun.warning);

    // 7. Ghi. Mã của model lên kho TRƯỚC transaction (như đường gắn đề): lỗi DB để lại object mồ côi, chấp nhận.
    const trust: 'verified' | 'unverified' = checked.checked > 0 ? 'verified' : 'unverified';
    const source: AnswerSource = plan.teacher
      ? { key: plan.teacher.key, sha256: plan.teacher.sha256 }
      : await this.putSource(session.id, plan.language, code, 'source');
    // Mã kiểm lên kho khi đối chiếu đã chạy (lựa chọn của giảng viên về sau truy được tới đúng chương trình đã đối chiếu). Băm chỉ vào `check`
    // SAU khi object đã lên kho: nhánh dừng sớm đóng dòng chạy với `check_source_sha256` null.
    if (crossRun?.status === 'done' && leg?.kind === 'code') check.sourceSha256 = (await this.putSource(session.id, plan.language, leg.code, 'check-source')).sha256;
    const bundle = await this.ds.transaction(async (m) => {
      const created = await this.bundles.createGeneratedWithin(m, {
        sessionId: session.id,
        teacherId,
        origin: mode === 'statement' ? 'generated' : 'from_model_answer',
        cases: bundleCases,
        harness,
        sourceRunId: runId,
      });
      // Đáp án của giảng viên KHÔNG đổi (nguồn gốc, mã, độ tin cậy): chỉ đường đề mới ghi `grading_reference`.
      if (mode === 'statement') await this.references.writeGeneratedSource(m, session, teacherId, source, trust);
      // Dòng chạy phải còn `running`. Đã bị đóng (lượt này chạy quá hạn `STALE_RUNNING_MINUTES` và lượt kế tiếp đã dọn nó) thì ghi gói
      // lúc này tạo ra một gói không dòng chạy nào trỏ tới, và hai lượt cùng ghi `grading_reference`: hoàn tác.
      if (!(await close('pass', { host, cases: runCases, testBundleId: created.id, sourceSha256: source.sha256 }, m))) {
        throw new ConflictException('Lượt sinh này đã bị đóng vì quá hạn trong lúc chạy — không ghi gói. Hãy bấm sinh lại.');
      }
      return created;
    });

    return {
      testBundle: { id: bundle.id, version: bundle.version, caseCount: stableKept.length, droppedCount: bundleCases.length - stableKept.length },
      ...(mode === 'statement' ? { ruler: { trust, examplesChecked: checked.checked } } : {}),
      run: { runId, status: 'pass' },
      warnings,
      rubricCoverage,
      ...(crossed ? { crossCheck: crossed.summary } : {}),
    };
  }

  /**
   * Lượt model kiểm: ghi token đã tiêu (ai_usage `ruler_check` và `check.usage`) cho MỌI kết cục, TRƯỚC khi lượt chính được xử lý, để
   * lượt chính hỏng cũng để lại dấu vết lượt kiểm. Kể cả mã kiểm trống hay quá lớn thì token đã tiêu thật.
   */
  private async settleChecker(teacherId: string, settled: PromiseSettledResult<RulerCheckOutcome | null>, check: CheckTrace): Promise<CheckLeg> {
    if (settled.status === 'fulfilled') {
      const outcome = settled.value;
      if (outcome === null) return null;
      check.usage = this.usageOf(outcome.usage, outcome.promptVersion);
      await this.recordUsage(teacherId, outcome.usage, check.usage.costUsd, 'ruler_check');
      const unusable = outcome.checkAnswer.trim() === '' || Buffer.byteLength(outcome.checkAnswer, 'utf8') > ANSWER_SOURCE_MAX_BYTES;
      return unusable ? { kind: 'skipped', warning: CHECKER_UNAVAILABLE_WARNING } : { kind: 'code', code: outcome.checkAnswer };
    }
    const error: unknown = settled.reason;
    if (error instanceof RulerProviderFailure && error.usage) {
      check.usage = this.usageOf(error.usage, RULER_PROMPT_VERSION);
      await this.recordUsage(teacherId, error.usage, check.usage.costUsd, 'ruler_check');
    }
    this.logger.warn(`lượt model kiểm hỏng, bỏ đối chiếu: ${error instanceof Error ? error.message : 'lỗi không rõ'}`);
    return { kind: 'skipped', warning: CHECKER_UNAVAILABLE_WARNING };
  }

  /** Lượt chính hỏng: giữ nguyên mã lỗi của provider; token đã tiêu (nếu có) vẫn được ghi. Lỗi khác ném tiếp để `generate` đóng dòng chạy. */
  private async failMain(runId: string, teacherId: string, error: unknown, check: CheckTrace): Promise<never> {
    if (error instanceof RulerProviderFailure) {
      if (error.usage) {
        // Lượt hỏng không có `promptVersion` từ provider, nhưng khuôn prompt đã dùng là khuôn hiện hành.
        const failed = this.usageOf(error.usage, RULER_PROMPT_VERSION);
        await this.recordUsage(teacherId, error.usage, failed.costUsd);
        await this.closeAborted(runId, failed, check);
      }
      throw error.httpError;
    }
    throw error;
  }

  private droppedCase(k: KeptCase, reason: string): BundleCaseInput {
    return { caseKey: k.key, group: k.group, input: k.input, expectedOutput: '', constraintQuote: k.quote, autoDroppedReason: reason };
  }

  private droppedAllMessage(proposed: number, reasons: DroppedRef[]): string {
    return `Không còn ca nào chấm được sau khi lọc (${proposed} ca đề xuất${reasons.length ? ` — ${describeDropped(reasons)}` : ''}). Không ghi gói test; hãy tự tạo gói bằng route tạo gói test.`;
  }

  /** `prefix` 'source' = mã đáp án mẫu; 'check-source' = mã kiểm (khác mẫu khoá đáp án nên không lẫn với nó). */
  private async putSource(sessionId: string, language: SandboxLanguage, code: string, prefix: 'source' | 'check-source'): Promise<AnswerSource> {
    const sha256 = createHash('sha256').update(code, 'utf8').digest('hex');
    const key = `grading-reference/${sessionId}/${prefix}-${sha256}.${SOURCE_EXTENSION[language]}`;
    await this.storage.putObject(key, Buffer.from(code, 'utf8'), 'text/plain; charset=utf-8');
    return { key, sha256 };
  }

  /** Chi phí theo đúng cách của đường chấm (`costOf` + `priceOf`): `null` khi chưa khai giá model, KHÔNG phải 0. */
  private usageOf(u: AuthoringUsage, promptVersion: string): NonNullable<FinishRun['usage']> {
    const costUsd = costOf({ [u.modelUsed]: { inputTokens: u.inputTokens, outputTokens: u.outputTokens } }, (model) => this.deps.priceOf?.(model));
    return { promptVersion, modelUsed: u.modelUsed, tokensIn: u.inputTokens, tokensOut: u.outputTokens, costUsd };
  }

  /**
   * Dấu vết vận hành, NUỐT lỗi ghi (cùng luật với soạn đề): giảng viên đã có kết quả trong tay, không làm hỏng lượt vì không
   * ghi được một dòng thống kê — nhưng phải kêu trong log. `verification_status` là `unchecked`: lúc gọi model chưa có bước
   * kiểm nào; kết cục thật của lượt nằm ở `grading_test_run.status`.
   */
  private async recordUsage(teacherId: string, u: AuthoringUsage, costUsd: number | null, feature: 'ruler_generate' | 'ruler_check' = 'ruler_generate'): Promise<void> {
    try {
      await this.usage.save(
        this.usage.create({
          teacherId,
          feature,
          modelUsed: u.modelUsed,
          inputTokens: u.inputTokens,
          outputTokens: u.outputTokens,
          costUsd: costUsd === null ? null : String(costUsd),
          questionCount: 0,
          verificationStatus: 'unchecked',
        }),
      );
    } catch (error) {
      this.logger.error(`không ghi được ai_usage cho giảng viên ${teacherId}: ${String(error)}`);
    }
  }
}
