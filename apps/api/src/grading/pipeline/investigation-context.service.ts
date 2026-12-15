import { resolveProblemConfig } from '../problem/resolve-problem-config';
import type { JavaHarness } from '../../sandbox/contract';
import { harnessGate } from './java-source';
import { resolveProblemConfigByProblem } from '../problem/problem-config-by-id';
import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { sandboxLanguage } from '../../sandbox/contract';
import { StorageService } from '../../storage/storage.service';
import { extractText } from '../extract-text';
import { GradingReferenceService } from '../grading-reference.service';
import { readInvestigationBudget } from '../investigator/budget';
import type { InvestigationBudget, InvestigationContext, QsContext } from '../investigator/types';
import { buildCustomGuidanceBlock } from '../ai-agents/grading-skills';
import { asRubricKind, loadQsApproaches } from '../scoring/rubric-kind';
import type { StoredInvestigation } from '../scoring/stored-investigation';
import { loadRuleEntries } from './rule-entries';
import { sourceFilesOf } from './source-files';

export type BuiltContext =
  | { kind: 'ok'; ctx: InvestigationContext; ruleTable: StoredInvestigation['ruleTable']; teacherId: string }
  | { kind: 'ungradable'; class: 'system' | 'submission'; reason: string };

const system = (reason: string): BuiltContext => ({ kind: 'ungradable', class: 'system', reason });

/**
 * Dựng `InvestigationContext` cho MỘT bài từ DB và kho lưu trữ — `investigate()` thì thuần, không
 * đọc gì (§12.5). Thiếu thứ gì thì nói ra đúng lớp (§4.4): thiếu thước, thiếu đề chữ, kho lỗi là
 * phía hệ thống (sửa xong thì chấm lại được); byte bài nộp không đọc được là của bài.
 */
@Injectable()
export class InvestigationContextService {
  private readonly logger = new Logger(InvestigationContextService.name);

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly storage: StorageService,
    private readonly references: GradingReferenceService,
  ) {}

  async build(resultId: string): Promise<BuiltContext> {
    const [row] = await this.ds.query(
      `SELECT s.storage_key, s.exam_session_id, es.teacher_id, es.ai_agent_id, g.problem_id, g.rubric_id_version,
              rd.required_filename, rd.language, rb.name AS rubric_name, rb.kind AS rubric_kind,
              (SELECT p.statement FROM examcollect.exam_problem p WHERE p.id = g.problem_id) AS problem_statement
         FROM examcollect.grading_result g
         JOIN examcollect.submission s ON s.id = g.submission_id
         JOIN examcollect.exam_session es ON es.id = s.exam_session_id
         JOIN examcollect.required_deliverable rd ON rd.id = s.required_deliverable_id
         JOIN examcollect.rubric rb ON rb.id = g.rubric_id_version
        WHERE g.id = $1`,
      [resultId],
    );
    if (!row) throw new Error(`không có kết quả chấm ${resultId}`);

    const language = sandboxLanguage.safeParse(row.language);
    if (!language.success) return system(`bài khai ngôn ngữ "${row.language}" — đường chấm điều tra chỉ chạy C++, Python và Java`);
    // 5.2: cấu hình của CÂU của kết quả (gói test, rubric), không phải câu mặc định của phiên.
    const cfg = row.problem_id
      ? await resolveProblemConfigByProblem(this.ds.manager, row.problem_id as string)
      : await resolveProblemConfig(this.ds.manager, row.exam_session_id as string);
    if (!cfg?.testBundleId) return system('phiên chưa ghim gói test — không có thước để chạy');

    // Spec B §5.2: rubric theo câu hỏi nạp cách giải và bước của phiên bản rubric ĐÃ GHIM cho kết quả (không theo tên,
    // không theo rubric hiện tại của câu). Không bước nào để xác minh thì không chấm được — lỗi cấu hình phía hệ thống,
    // kiểm trước khi đọc bài nộp.
    let qs: QsContext | null = null;
    if (asRubricKind(row.rubric_kind) === 'qs') {
      const approaches = await loadQsApproaches(this.ds.manager, row.rubric_id_version as string);
      if (approaches.every((a) => a.steps.length === 0)) {
        return system('rubric theo câu hỏi chưa có cách giải nào có bước để chấm — thêm bước cho rubric rồi chấm lại');
      }
      qs = { approaches };
    }

    const reference = await this.references.loadForGrading(row.exam_session_id);
    // Đề của CÂU của kết quả (P1b, §5.2): `exam_problem.statement` là đề riêng từng câu. `loadForGrading` chỉ đọc
    // tham chiếu của câu mặc định, nên đề câu 2 trở đi không được lấy từ đó. Câu không có đề riêng (phiên một câu,
    // đề gắn bằng tệp) thì đọc đề cấp phiên như trước.
    const ownStatement = typeof row.problem_statement === 'string' ? row.problem_statement.trim() : '';
    let problemStatement = ownStatement;
    if (problemStatement === '' && reference.questionText) {
      problemStatement = reference.questionText.trim();
    }
    if (problemStatement === '' && reference.questionPdf) {
      problemStatement = (await extractText(reference.questionPdf, reference.questionFilename ?? '')).trim();
    }
    if (!problemStatement) {
      const name = reference.questionFilename ? ` (${reference.questionFilename})` : '';
      return system(`đề bài chưa đọc được thành chữ${name} — đường chấm điều tra cần đề dạng DOCX hay TXT`);
    }

    if (!row.storage_key) return system('bài nộp chưa có file trên kho lưu trữ');
    let bytes: Buffer;
    try {
      bytes = await this.storage.getObject(row.storage_key);
    } catch (error) {
      this.logger.warn(`kết quả ${resultId}: không đọc được bài nộp — ${error instanceof Error ? error.message : String(error)}`);
      return system('không đọc được bài nộp từ kho lưu trữ');
    }
    const sources = await sourceFilesOf(bytes, row.required_filename, language.data);
    if (sources.kind === 'ungradable') return sources;

    // Java (spec C): bộ gọi hàm của gói đã ghim. Thiếu thì chặn nêu rõ, không chạy bừa (định tuyến đã loại trước).
    const [bundleRow] = cfg.testBundleId
      ? await this.ds.query(`SELECT harness FROM examcollect.grading_test_bundle WHERE id = $1`, [cfg.testBundleId])
      : [];
    const harness = ((bundleRow?.harness as JavaHarness | null | undefined) ?? null);
    const gate = harnessGate(language.data, harness);
    if (gate) return system(gate);

    const cases: { case_key: string; group: string; input: string; expected_output: string }[] = await this.ds.query(
      `SELECT case_key, "group", input, expected_output FROM examcollect.grading_test_case
        WHERE bundle_id = $1 AND auto_dropped_reason IS NULL ORDER BY case_key`,
      [cfg.testBundleId],
    );
    // Rubric theo câu hỏi không có bảng lỗi: KHÔNG đọc lỗi theo tên rubric (lỗi gán nhầm vào cùng tên không lọt vào).
    const { entries, ruleTable } = qs
      ? { entries: [], ruleTable: [] }
      : await loadRuleEntries(this.ds.manager, row.teacher_id, row.rubric_name);

    const defaultBudget = readInvestigationBudget(process.env).budget;
    let budget: InvestigationBudget = defaultBudget;
    let customGuidance: string | null = null;

    if (row.ai_agent_id) {
      const [agentRow]: {
        system_prompt: string | null;
        skills: string[] | null;
        max_tokens: number;
        max_rounds: number;
        max_tool_calls: number;
        max_wall_sec: number;
      }[] = await this.ds.query(
        `SELECT system_prompt, skills, max_tokens, max_rounds, max_tool_calls, max_wall_sec
           FROM examcollect.teacher_ai_agent
          WHERE id = $1 AND enabled = true`,
        [row.ai_agent_id],
      );
      if (agentRow) {
        budget = {
          maxTokens: Math.min(Number(agentRow.max_tokens) || defaultBudget.maxTokens, defaultBudget.maxTokens),
          maxRounds: Math.min(Number(agentRow.max_rounds) || defaultBudget.maxRounds, defaultBudget.maxRounds),
          maxToolCalls: Math.min(
            agentRow.max_tool_calls !== null && agentRow.max_tool_calls !== undefined
              ? Number(agentRow.max_tool_calls)
              : defaultBudget.maxToolCalls,
            defaultBudget.maxToolCalls,
          ),
          maxWallMs: Math.min(
            (Number(agentRow.max_wall_sec) || Math.round(defaultBudget.maxWallMs / 1000)) * 1000,
            defaultBudget.maxWallMs,
          ),
        };
        customGuidance = buildCustomGuidanceBlock(agentRow.system_prompt, agentRow.skills);
      }
    }

    return {
      kind: 'ok',
      teacherId: row.teacher_id,
      ruleTable,
      ctx: {
        language: language.data,
        problemStatement,
        // Bước 4 (`run_scaled`) mới đo được độ phức tạp; bài là chương trình trọn vẹn có `main`.
        requiredComplexity: null,
        driver: null,
        entry: sources.entry,
        harness,
        submission: { files: sources.files },
        testBundle: {
          id: cfg.testBundleId,
          cases: cases.map((c) => ({ name: c.case_key, group: c.group, input: c.input, expected: c.expected_output })),
        },
        modelAnswerAvailable: reference.modelAnswer !== undefined,
        rules: entries,
        budget,
        // Vắng mặt (không phải `undefined`) với rubric chung: hình ngữ cảnh của đường bảng lỗi giữ nguyên.
        ...(qs ? { qs } : {}),
        ...(customGuidance ? { customGuidance } : {}),
      },
    };
  }
}
