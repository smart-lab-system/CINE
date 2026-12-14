import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { PostgresExceptionFilter } from '../src/common/postgres-exception.filter';
import type { ChatTextRequest } from '../src/grading/ai-provider/openai-chat';
import { GradingService } from '../src/grading/grading.service';
import type { GradeSubmissionJob } from '../src/grading/grading.queue';
import type { ModelTier } from '../src/grading/investigator/model-pool';
import type { QsCaseLens, QsStepChallenger } from '../src/grading/investigator/qs/challenge-phase';
import { execResult, fakeSandbox } from '../src/grading/investigator/testing/fake-sandbox';
import { INVESTIGATOR_DEPS, InvestigatorDeps } from '../src/grading/pipeline/investigator-deps';
import { ensureDefaultProblem, setSessionTestBundleAndProblem } from '../src/grading/problem/resolve-problem-config';
import { QS_INVESTIGATION_ENV, QS_ON_INVESTIGATOR_MESSAGE } from '../src/grading/qs-investigator-guard';
import type { ExecRequest } from '../src/sandbox/sandbox.client';
import { StorageService } from '../src/storage/storage.service';
import { createTestAccount } from './helpers/create-account';
import { putObject, seedCodeSession, seedCodeSubmission, SOURCE } from './helpers/code-session-seed';
import { seedResult, seedSession, SeedSession } from './helpers/grading-seed';
import { seedQsRubric, SeedQsApproach } from './helpers/investigator-seed';

/**
 * Spec B, Task 14 — đường điều tra rubric theo câu hỏi chạy đầu đến cuối qua cờ `QS_INVESTIGATION_ENABLED`, và khoá
 * phía worker khi cờ tắt (K6). Model, sandbox và hai lăng kính QS là kịch bản; mọi con số kỳ vọng suy từ rubric đã
 * seed bằng tay, không chép từ kết quả chạy.
 *
 * Rubric QS mẫu (`QS_V1`), đơn vị hundredths:
 *   - `cua_so_truot`: bước 200 + 300 + 275 = 775 (M = max các cách giải = 775, tức 7,75 điểm);
 *   - `vet_can`: bước 100 + 200 + 200 = 500.
 * Bài "một phần": `cua_so_truot` đạt, đạt hết hai bước đầu và đạt một phần bước 3 → 200 + 300 + round(275/2) = 638
 * (6,38 điểm). `vet_can` chỉ đạt bước 1 → 100. Cách được chọn: `cua_so_truot`.
 *
 * Lượt chấm trên đường HTTP dùng `POST /exam-sessions/:id/start-grading` và hàng đợi thật; lượt khác dùng
 * `gradeOneById` trên bài đã seed (ghi lý do trong báo cáo). `process.env[QS_INVESTIGATION_ENV]` được đặt trong từng ca
 * và TRẢ LẠI giá trị cũ ở `afterEach`; không cờ nào được bật ở tệp env.
 */

const USAGE = { inputTokens: 100, outputTokens: 20, cacheReadTokens: 0, cacheCreationTokens: 0 };
const FLAG = QS_INVESTIGATION_ENV;
const D10 = /Rubric theo câu hỏi chưa chấm được bằng đường điều tra/;
const PASSWORD = 'correct-horse-battery';

const QS_V1: SeedQsApproach[] = [
  { key: 'cua_so_truot', name: 'Cửa sổ trượt', steps: [2, 3, 2.75] },
  { key: 'vet_can', name: 'Vét cạn', steps: [1, 2, 2] },
];
const QS_QUESTION_STATEMENT = 'Tìm tích lớn nhất của k phần tử liên tiếp.';
/** Gói test của phiên QS (không trùng tên với gói của rubric chung, để sandbox phân biệt được hai đường). */
const QS_CASES = [
  { key: 'q_a', group: 'co_ban', input: '1', expected: '1' },
  { key: 'q_b', group: 'bien', input: '2', expected: '2' },
];

// Kịch bản model: lời gọi `tc-1` = run_tests, `tc-2` = read_file (harness cấp theo thứ tự). Bài nộp nằm dưới `bai-nop/`:
// chỉ `read_file` có đường dẫn `bai-nop/…` mới được tính là bằng chứng (decide.ts), nên đường dẫn phải có tiền tố đó.
const call = (tool: string, extra: Record<string, unknown> = {}) => ({ tool, input: null, group: null, path: null, fromLine: null, toLine: null, ...extra });
const turn = (...calls: object[]) => JSON.stringify({ action: 'call', calls, verdict: null });
const READ_AND_RUN = turn(call('run_tests'), call('read_file', { path: 'bai-nop/main.cpp' }));
const ruleFinal = (errors: object[]) =>
  JSON.stringify({ action: 'final', calls: [], verdict: { errors, missingRules: [], injectionAttempt: { detected: false, excerpt: null } } });
const step = (stepKey: string, verdict: 'met' | 'partially_met' | 'not_met', toolCallIds: string[]) => ({ stepKey, verdict, toolCallIds, note: null });
const approach = (approachKey: string, ...steps: object[]) => ({ approachKey, steps });
const qsFinal = (approaches: object[]) =>
  JSON.stringify({
    action: 'final',
    calls: [],
    verdict: { approaches, selectionReason: 'Bài dùng cửa sổ trượt.', injectionAttempt: { detected: false, excerpt: null } },
  });

/** Bài "một phần": cửa sổ trượt 638/775, vét cạn 100/500 → chọn cửa sổ trượt, 6,38 điểm. */
const QS_PARTIAL = [
  READ_AND_RUN,
  qsFinal([
    approach('cua_so_truot', step('cua_so_truot_s1', 'met', ['tc-1']), step('cua_so_truot_s2', 'met', ['tc-1']), step('cua_so_truot_s3', 'partially_met', ['tc-2'])),
    approach('vet_can', step('vet_can_s1', 'met', ['tc-1']), step('vet_can_s2', 'not_met', []), step('vet_can_s3', 'not_met', [])),
  ]),
];
/** Bài hoàn hảo: cửa sổ trượt đủ 775/775 → 7,75 điểm (bằng M). */
const QS_PERFECT = [
  READ_AND_RUN,
  qsFinal([approach('cua_so_truot', step('cua_so_truot_s1', 'met', ['tc-1']), step('cua_so_truot_s2', 'met', ['tc-1']), step('cua_so_truot_s3', 'met', ['tc-2']))]),
];
/** Bảng lỗi (rubric chung): một lỗi lời `ten_bien` không có bằng chứng → không trừ; `sai_bien` trừ qua luật máy. */
const RULES_SCRIPT = [READ_AND_RUN, ruleFinal([{ ruleKey: 'ten_bien', toolCallIds: ['tc-2'], note: null }])];

/** Model kịch bản đa năng: rẽ theo `schemaName` (đường QS dùng `qs_investigator_turn`, bảng lỗi `investigator_turn`). */
function routedModel(qs: string[], rules: string[]): ModelTier & { requests: ChatTextRequest[] } {
  const requests: ChatTextRequest[] = [];
  let qsTurn = 0;
  let rulesTurn = 0;
  return {
    label: 'kịch bản',
    model: 'kich-ban',
    ceiling: 1,
    requests,
    async call(req) {
      requests.push(req);
      let content: string;
      if (req.schemaName === 'qs_investigator_turn') content = qs[Math.min(qsTurn++, qs.length - 1)];
      else if (req.schemaName === 'investigator_turn') content = rules[Math.min(rulesTurn++, rules.length - 1)];
      else throw new Error(`model kịch bản không biết schema ${req.schemaName}`);
      return { content, usage: USAGE };
    },
  };
}

/** Sandbox giả: ca `c2` (nhóm bien) fail — khớp luật máy `sai_bien`; mọi ca khác đạt. Ghi lại mọi request. */
const sandboxBienFailsC2 = () =>
  fakeSandbox((req: ExecRequest) => execResult(req.cases.map((c) => ({ name: c.name, group: c.group, status: c.name === 'c2' ? 'fail' : 'pass' }))));

/** Hai lăng kính QS kịch bản: Tính đúng xác nhận mọi bước; Bỏ sót và Gian lận đều kết luận, không đáng ngờ. */
const confirmAll: QsStepChallenger = { name: 'tinh_dung', review: async () => ({ status: 'confirmed', toolCallIds: [] }) };
const cleanLens = (name: string): QsCaseLens => ({
  name,
  review: async () => ({ lens: name, suspected: false, concluded: true, note: 'Không có gì đáng ngờ.' }),
});

describe('Đường điều tra rubric theo câu hỏi — đầu đến cuối với cờ (e2e, spec B task 14)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let storage: StorageService;
  let grading: GradingService;
  const savedFlag = process.env[FLAG];
  // Provider đổi được giữa các ca: service đọc nó lúc chạy.
  const deps: InvestigatorDeps = { models: [], sandbox: null, challengers: [], caseLenses: [], ceilingOf: () => 1, close: async () => undefined };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(INVESTIGATOR_DEPS).useValue(deps).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.useGlobalFilters(new PostgresExceptionFilter());
    await app.init();
    ds = app.get(DataSource);
    storage = app.get(StorageService);
    grading = app.get(GradingService);
  }, 60_000);

  afterEach(() => {
    if (savedFlag === undefined) delete process.env[FLAG];
    else process.env[FLAG] = savedFlag;
  });
  afterAll(async () => app.close());

  // ---------- dựng dữ liệu ----------

  async function login(label: string): Promise<{ id: string; token: string }> {
    const email = `qse2e_${label}_${Date.now()}_${randomUUID().slice(0, 6)}@example.com`;
    const id = await createTestAccount(ds, { email, password: PASSWORD, role: 'teacher' });
    const res = await request(app.getHttpServer()).post('/auth/login').send({ email, password: PASSWORD });
    return { id, token: res.body.accessToken as string };
  }
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });

  /** Bộ gói test của phiên QS, ghim vào câu mặc định (cùng đường ghi kép như API). */
  async function pinQsBundle(ctx: SeedSession): Promise<string> {
    const [b] = await ds.query(
      `INSERT INTO examcollect.grading_test_bundle (exam_session_id, version, origin, created_by, approved_by, approved_at)
       VALUES ($1, 1, 'teacher', $2, $2, now()) RETURNING id`,
      [ctx.sessionId, ctx.teacherId],
    );
    for (const c of QS_CASES) {
      await ds.query(
        `INSERT INTO examcollect.grading_test_case (bundle_id, case_key, "group", input, expected_output) VALUES ($1, $2, $3, $4, $5)`,
        [b.id, c.key, c.group, c.input, c.expected],
      );
    }
    await ds.transaction((m) => setSessionTestBundleAndProblem(m, ctx.sessionId, b.id as string));
    return b.id as string;
  }

  /** Câu mặc định của phiên, dựng như `start-grading` (`ensureDefaultProblem`): mang rubric và đề của phiên. */
  const defaultProblemOf = (sessionId: string): Promise<string> =>
    ds.transaction((m) => ensureDefaultProblem(m, sessionId));

  /** Phiên C++ rubric theo câu hỏi (`QS_V1`); `pinned` quyết định có ghim gói test không. */
  async function qsSession(label: string, opts: { teacherId?: string; pinned?: boolean } = {}): Promise<SeedSession> {
    const ctx = await seedSession(ds, label, { teacherId: opts.teacherId, deliverableType: 'code_project', language: 'cpp' });
    await seedQsRubric(ds, ctx.rubricId, QS_V1);
    await defaultProblemOf(ctx.sessionId);
    if (opts.pinned !== false) await pinQsBundle(ctx);
    await ds.query(`UPDATE examcollect.exam_problem SET statement = $2 WHERE exam_session_id = $1 AND ordinal = 1`, [
      ctx.sessionId,
      QS_QUESTION_STATEMENT,
    ]);
    return ctx;
  }

  /** Bài đã nộp và đã thu (`collected`), CHƯA có dòng chấm; byte thật trong kho lưu trữ. */
  async function collectedSubmission(ctx: SeedSession): Promise<string> {
    const key = `e2e/qs-investigation/${randomUUID()}`;
    await putObject(storage, key, SOURCE);
    const mssv = `QE${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    await ds.query(
      `INSERT INTO examcollect.enrollment (student_mssv, student_name, home_class_id, home_teacher_id) VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING`,
      [mssv, 'Sinh viên e2e QS', ctx.classId, ctx.teacherId],
    );
    const [row] = await ds.query(
      `INSERT INTO examcollect.submission
         (exam_session_id, required_deliverable_id, student_mssv, student_name_input,
          home_class_id, home_teacher_id, storage_key, checksum, file_size, submitted_via, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'normal', 'received') RETURNING id`,
      [ctx.sessionId, ctx.deliverableId, mssv, 'Sinh viên e2e QS', ctx.classId, ctx.teacherId, key, 'a'.repeat(64), SOURCE.length],
    );
    await ds.query(`UPDATE examcollect.submission SET status = 'validated' WHERE id = $1`, [row.id]);
    await ds.query(`UPDATE examcollect.submission SET status = 'collected' WHERE id = $1`, [row.id]);
    return row.id as string;
  }

  /**
   * Dòng chấm đã nằm sẵn ở `ai_grading` (như hàng đợi sau `start-grading`), byte thật trong kho, gắn câu mặc định như
   * `startGrading` (`problemId`); không gắn thì ngữ cảnh điều tra rơi về đề của phiên và báo "đề chưa đọc được".
   */
  async function queuedResult(
    ctx: SeedSession,
    opts: { rubricId?: string; problemId?: string } = {},
  ): Promise<{ resultId: string; submissionId: string }> {
    const key = `e2e/qs-investigation/${randomUUID()}`;
    await putObject(storage, key, SOURCE);
    const seeded = await seedResult(ds, { ...ctx, rubricId: opts.rubricId ?? ctx.rubricId }, 'investigator', key);
    // Gắn câu MỘT lần: trigger không cho đổi `problem_id` sau khi dòng đã có câu.
    await ds.query(`UPDATE examcollect.grading_result SET problem_id = $2 WHERE id = $1`, [
      seeded.resultId,
      opts.problemId ?? (await defaultProblemOf(ctx.sessionId)),
    ]);
    return seeded;
  }

  function jobOf(resultId: string, submissionId: string, rubricId: string, teacherId: string): GradeSubmissionJob {
    return { deliverableType: 'code_project', resultId, submissionId, requiredFilename: 'Cau1.docx', rubricId, teacherId };
  }

  const start = (token: string, sessionId: string) => request(app.getHttpServer()).post(`/exam-sessions/${sessionId}/start-grading`).set(as(token));

  async function waitForGrading(sessionId: string, token: string, timeoutMs = 90_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const res = await request(app.getHttpServer()).get(`/exam-sessions/${sessionId}/grading-progress`).set(as(token));
      if (res.body.total > 0 && res.body.pending === 0) return;
      if (Date.now() > deadline) throw new Error(`chưa chấm xong sau ${timeoutMs}ms: ${JSON.stringify(res.body)}`);
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  const resultOf = async (submissionId: string) =>
    (
      await ds.query(
        `SELECT id, status, ai_total_score, ungradable_class, selected_approach_key, criterion_results, problem_id
           FROM examcollect.grading_result WHERE submission_id = $1`,
        [submissionId],
      )
    )[0];
  const computationsOf = (resultId: string) =>
    ds.query(`SELECT reason, score, breakdown FROM examcollect.score_computation WHERE grading_result_id = $1 ORDER BY created_at`, [resultId]);
  const attemptsOf = (resultId: string) =>
    ds.query(`SELECT outcome, ungradable_class, ungradable_reason FROM examcollect.grading_attempt WHERE grading_result_id = $1 ORDER BY attempt_no`, [resultId]);
  const resultCountOf = async (sessionId: string): Promise<number> => {
    const [{ n }] = await ds.query(
      `SELECT COUNT(*)::int AS n FROM examcollect.grading_result g JOIN examcollect.submission s ON s.id = g.submission_id WHERE s.exam_session_id = $1`,
      [sessionId],
    );
    return n as number;
  };

  // ---------- 1. cờ bật, đầu đến cuối ----------

  describe('1. cờ bật: chấm đầu đến cuối', () => {
    it('start-grading → bài rubric theo câu hỏi ra điểm theo cách giải đã chọn, flagged_for_review, hồ sơ có bằng chứng từng bước', async () => {
      process.env[FLAG] = 'true';
      const owner = await login('g1');
      const ctx = await qsSession('g1', { teacherId: owner.id });
      const submissionId = await collectedSubmission(ctx);
      deps.models = [routedModel(QS_PARTIAL, RULES_SCRIPT)];
      deps.sandbox = sandboxBienFailsC2();
      deps.qsLenses = { challenger: confirmAll, caseLenses: [cleanLens('bo_sot'), cleanLens('gian_lan')] };

      const res = await start(owner.token, ctx.sessionId);
      expect(res.status).toBe(200);
      expect(res.body.queued).toBe(1);
      await waitForGrading(ctx.sessionId, owner.token);

      const r = await resultOf(submissionId);
      expect(r.ungradable_class).toBeNull();
      expect(r.status).toBe('flagged_for_review');
      // 638 / 775 của M = 775 → 6,38 điểm, trên thang M (K1: điểm câu = M).
      expect(Number(r.ai_total_score)).toBeCloseTo(6.38, 2);
      expect(r.selected_approach_key).toBe('cua_so_truot');
      expect(r.criterion_results).toEqual([]);

      const [c] = await computationsOf(r.id);
      expect(c.reason).toBe('initial');
      expect(Number(c.score)).toBeCloseTo(6.38, 2);
      expect(c.breakdown.errors).toEqual([]);
      expect(c.breakdown.perCriterion).toEqual([]);
      expect(c.breakdown.ungradable).toBeNull();
      expect(c.breakdown.qs).toMatchObject({
        selectedApproachKey: 'cua_so_truot',
        selectionSource: 'code_highest_earned',
        approachMaxHundredths: 775,
        scaleMaxHundredths: 775,
        earnedHundredths: 638,
      });
      const steps = c.breakdown.qs.perStep as { stepKey: string; maxHundredths: number; earnedHundredths: number; verdict: string; evidenceKind: string }[];
      expect(steps.find((s) => s.stepKey === 'cua_so_truot_s3')).toMatchObject({
        maxHundredths: 275,
        earnedHundredths: 138, // Math.round(275 / 2): đạt một phần bằng nửa điểm bước
        verdict: 'partially_met',
        evidenceKind: 'static',
      });
      expect(steps.find((s) => s.stepKey === 'cua_so_truot_s1')).toMatchObject({ earnedHundredths: 200, verdict: 'met', evidenceKind: 'executed' });
      expect(steps.find((s) => s.stepKey === 'cua_so_truot_s2')).toMatchObject({ earnedHundredths: 300, verdict: 'met' });

      // Trang hồ sơ của giảng viên trả khối `qs` kèm bằng chứng từng bước.
      const detail = await request(app.getHttpServer()).get(`/grading-results/${r.id}/investigation`).set(as(owner.token));
      expect(detail.status).toBe(200);
      expect(detail.body.qs.approaches.map((a: { approachKey: string }) => a.approachKey)).toEqual(['cua_so_truot', 'vet_can']);
      const cua = detail.body.qs.approaches[0];
      expect(cua.steps.map((s: { stepKey: string }) => s.stepKey)).toEqual(['cua_so_truot_s1', 'cua_so_truot_s2', 'cua_so_truot_s3']);
      expect(cua.steps[0].toolCallIds).toEqual(['tc-1']);
      expect(cua.steps[2].toolCallIds).toEqual(['tc-2']);
      expect(detail.body.qs.challenge.perStep.some((p: { stepKey: string; status: string }) => p.stepKey === 'cua_so_truot_s1' && p.status === 'confirmed')).toBe(true);
    }, 120_000);

    it('rubric CHUNG trong phiên cạnh bên, cờ bật → đi đường bảng lỗi nguyên vẹn: điểm như e2e cũ, không có khoá cách giải', async () => {
      process.env[FLAG] = 'true';
      const s = await seedCodeSession(ds, storage, 'g1-chung');
      const sub = await seedCodeSubmission(ds, storage, s);
      deps.models = [routedModel(QS_PARTIAL, RULES_SCRIPT)];
      deps.sandbox = sandboxBienFailsC2();
      deps.qsLenses = { challenger: confirmAll, caseLenses: [cleanLens('bo_sot'), cleanLens('gian_lan')] };

      await grading.gradeOneById(jobOf(sub.resultId, sub.submissionId, s.ctx.rubricId, s.ctx.teacherId));

      const r = await resultOf(sub.submissionId);
      expect(r.ungradable_class).toBeNull();
      // Từ rubric: tinh_dung 6 − 1,50 (sai_bien, luật máy trên nhóm bien) = 4,50; trinh_bay 4 − 0,50 (ten_bien, lời model
      // có bằng chứng read_file dưới bai-nop/) = 3,50. Tổng 8,00.
      expect(Number(r.ai_total_score)).toBeCloseTo(8, 2);
      expect(r.selected_approach_key).toBeNull();
      const [c] = await computationsOf(r.id);
      expect(c.breakdown.qs).toBeUndefined();
      expect(c.breakdown.perCriterion.length).toBeGreaterThan(0);
    }, 120_000);
  });

  // ---------- 2. cờ bật, bài hoàn hảo ----------

  it('cờ bật, bài hoàn hảo, mọi lăng kính xác nhận → vẫn flagged_for_review; KHÔNG auto_approved, KHÔNG audit_pending (D5)', async () => {
    process.env[FLAG] = 'true';
    const owner = await login('g2');
    const ctx = await qsSession('g2', { teacherId: owner.id });
    const submissionId = await collectedSubmission(ctx);
    deps.models = [routedModel(QS_PERFECT, RULES_SCRIPT)];
    deps.sandbox = sandboxBienFailsC2();
    deps.qsLenses = { challenger: confirmAll, caseLenses: [cleanLens('bo_sot'), cleanLens('gian_lan')] };

    const res = await start(owner.token, ctx.sessionId);
    expect(res.status).toBe(200);
    await waitForGrading(ctx.sessionId, owner.token);

    const r = await resultOf(submissionId);
    expect(Number(r.ai_total_score)).toBeCloseTo(7.75, 2); // 775 / 775 × M
    expect(r.status).toBe('flagged_for_review');
    expect(r.status).not.toBe('auto_approved');
    expect(r.status).not.toBe('audit_pending');
    const [c] = await computationsOf(r.id);
    expect(c.breakdown.caseFlags.map((f: { code: string }) => f.code)).toContain('qs_auto_disabled');
    expect(c.breakdown.caseFlags.map((f: { code: string }) => f.code)).not.toContain('challenge_suspected');
  }, 120_000);

  // ---------- 3. cờ bật, chưa ghim gói test ----------

  it('cờ bật, phiên chưa ghim gói test → 400 nêu thiếu gói test, KHÔNG phải thông báo D10; không tạo dòng chấm', async () => {
    process.env[FLAG] = 'true';
    const owner = await login('g3');
    const ctx = await qsSession('g3', { teacherId: owner.id, pinned: false });
    await collectedSubmission(ctx);

    const res = await start(owner.token, ctx.sessionId);

    expect(res.status).toBe(400);
    const body = JSON.stringify(res.body);
    expect(body).toMatch(/chưa ghim gói test/);
    expect(body).not.toMatch(D10);
    expect(await resultCountOf(ctx.sessionId)).toBe(0);
  }, 60_000);

  // ---------- 4. cờ tắt (K6) ----------

  describe('4. cờ tắt (K6)', () => {
    it('start-grading → 400 với thông báo D10; không tạo dòng chấm', async () => {
      delete process.env[FLAG];
      const owner = await login('g4a');
      const ctx = await qsSession('g4a', { teacherId: owner.id });
      await collectedSubmission(ctx);

      const res = await start(owner.token, ctx.sessionId);

      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toContain(QS_ON_INVESTIGATOR_MESSAGE);
      expect(await resultCountOf(ctx.sessionId)).toBe(0);
    }, 60_000);

    it('job QS đã nằm sẵn trong hàng đợi, cờ tắt → lượt ungradable lớp system nhắc cờ; không gọi model, không có điểm nào', async () => {
      delete process.env[FLAG];
      const ctx = await qsSession('g4b');
      const model = routedModel(QS_PERFECT, RULES_SCRIPT);
      const sandbox = sandboxBienFailsC2();
      deps.models = [model];
      deps.sandbox = sandbox;
      deps.qsLenses = { challenger: confirmAll, caseLenses: [cleanLens('bo_sot'), cleanLens('gian_lan')] };
      const { resultId, submissionId } = await queuedResult(ctx);

      await grading.gradeOneById(jobOf(resultId, submissionId, ctx.rubricId, ctx.teacherId));

      expect(await attemptsOf(resultId)).toEqual([
        expect.objectContaining({ outcome: 'ungradable', ungradable_class: 'system', ungradable_reason: expect.stringMatching(/chưa bật/) }),
      ]);
      const r = await resultOf(submissionId);
      expect(r).toMatchObject({ status: 'flagged_for_review', ai_total_score: null, ungradable_class: 'system' });
      expect(await computationsOf(resultId)).toEqual([]);
      expect(model.requests).toHaveLength(0);
      expect(sandbox.requests).toHaveLength(0);
    }, 60_000);
  });

  // ---------- 5. phiên nhiều câu ----------

  it('phiên hai câu: câu 1 rubric chung, câu 2 rubric QS, mỗi câu gói test RIÊNG → mỗi bài đi đúng đường và đúng gói của câu mình', async () => {
    process.env[FLAG] = 'true';
    // Câu 1: rubric chung và gói `c1`/`c2` (ghim vào câu mặc định, như `seedCodeSession`).
    const s = await seedCodeSession(ds, storage, 'g5');
    await ds.query(`UPDATE examcollect.exam_problem SET statement = 'Đề câu 1: tổng mảng.' WHERE exam_session_id = $1 AND ordinal = 1`, [
      s.ctx.sessionId,
    ]);
    const [p1] = await ds.query(`SELECT id FROM examcollect.exam_problem WHERE exam_session_id = $1 AND ordinal = 1`, [s.ctx.sessionId]);
    // Câu 2: rubric theo câu hỏi riêng (`QS_V1`) và gói `q2_*` riêng.
    const [r2] = await ds.query(`INSERT INTO examcollect.rubric (version, teacher_id, name) VALUES (1, $1, $2) RETURNING id`, [
      s.ctx.teacherId,
      `Rubric câu 2 ${Date.now()}`,
    ]);
    const rubric2 = r2.id as string;
    await seedQsRubric(ds, rubric2, QS_V1);
    const [p2] = await ds.query(
      `INSERT INTO examcollect.exam_problem (exam_session_id, ordinal, title, points_hundredths, rubric_id, statement, language)
       VALUES ($1, 2, 'Câu 2', 700, $2, 'Đề câu 2: tích lớn nhất của k phần tử liên tiếp.', 'cpp') RETURNING id`,
      [s.ctx.sessionId, rubric2],
    );
    const [b2] = await ds.query(
      `INSERT INTO examcollect.grading_test_bundle (exam_session_id, version, origin, created_by, approved_by, approved_at, problem_id)
       VALUES ($1, 2, 'teacher', $2, $2, now(), $3) RETURNING id`,
      [s.ctx.sessionId, s.ctx.teacherId, p2.id],
    );
    await ds.query(
      `INSERT INTO examcollect.grading_test_case (bundle_id, case_key, "group", input, expected_output)
       VALUES ($1, 'q2_a', 'co_ban', '3 2\n1 2 3', '6'), ($1, 'q2_b', 'bien', '1 1\n5', '5'), ($1, 'q2_c', 'lon', '2 2\n9 9', '81')`,
      [b2.id],
    );
    await ds.query(`UPDATE examcollect.exam_problem SET test_bundle_id = $2 WHERE id = $1`, [p2.id, b2.id]);

    const sub1 = await seedCodeSubmission(ds, storage, s);
    await ds.query(`UPDATE examcollect.grading_result SET problem_id = $2 WHERE id = $1`, [sub1.resultId, p1.id]);
    const sub2 = await queuedResult(s.ctx, { rubricId: rubric2, problemId: p2.id as string });

    const sandbox = sandboxBienFailsC2();
    const model = routedModel(QS_PARTIAL, RULES_SCRIPT);
    deps.models = [model];
    deps.sandbox = sandbox;
    deps.qsLenses = { challenger: confirmAll, caseLenses: [cleanLens('bo_sot'), cleanLens('gian_lan')] };

    await grading.gradeOneById(jobOf(sub1.resultId, sub1.submissionId, s.ctx.rubricId, s.ctx.teacherId));
    await grading.gradeOneById(jobOf(sub2.resultId, sub2.submissionId, rubric2, s.ctx.teacherId));

    // Câu 1: đường bảng lỗi của rubric chung, không khoá cách giải.
    const c1 = await resultOf(sub1.submissionId);
    expect(c1.ungradable_class).toBeNull();
    expect(Number(c1.ai_total_score)).toBeCloseTo(8, 2); // như nhánh 1b: 4,50 + 3,50
    expect(c1.selected_approach_key).toBeNull();
    // Câu 2: đường điều tra QS, cùng điểm cách giải như bài một phần ở trên.
    const c2 = await resultOf(sub2.submissionId);
    expect(c2.ungradable_class).toBeNull();
    expect(c2.status).toBe('flagged_for_review');
    expect(Number(c2.ai_total_score)).toBeCloseTo(6.38, 2);
    expect(c2.selected_approach_key).toBe('cua_so_truot');

    // Sandbox ghi lại mọi lượt chạy: mỗi lượt chỉ mang ca của MỘT gói, và đủ cả hai gói.
    const caseNames = sandbox.requests.map((r) => r.cases.map((c) => c.name).sort().join(','));
    expect(caseNames.length).toBeGreaterThan(0);
    expect(caseNames.every((names) => names === 'c1,c2' || names === 'q2_a,q2_b,q2_c')).toBe(true);
    expect(caseNames).toContain('q2_a,q2_b,q2_c');
    expect(caseNames).toContain('c1,c2');
  }, 180_000);
});
