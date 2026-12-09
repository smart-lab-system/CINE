import { InvestigationResult } from '../investigator/types';
import { StoredChallenge } from '../investigator/challenge';

/**
 * Đúng bốn mẫu điều kiện của spec UI mục 3.2 (§4.1). Không có mẫu thứ năm nào ngoài code:
 * mỗi mẫu được lập trình sẵn cho từng ngôn ngữ (rủi ro 10). Cùng hình dạng với
 * `eval/manifest.schema.ts` — module này không import từ `eval/`.
 */
export type RulePredicate =
  | { kind: 'test_group_failed'; group: string }
  | { kind: 'calls_function'; name: string }
  | { kind: 'complexity_exceeds_required' }
  | { kind: 'no_recursion'; functionName?: string };

/**
 * Một luật của bảng lỗi, đúng những gì `decide()` cần (§4.1). Định danh là `ruleKey` cho tới
 * plan 3c (bảng lỗi có uuid) — Q7.
 */
export interface ErrorRule {
  ruleKey: string;
  criterionKey: string;
  /** null = chưa có giá (§2.1). Số nguyên phần trăm điểm (§13.2). */
  deductionHundredths: number | null;
  predicate: RulePredicate | null;
}

export type VerdictSource = 'deterministic' | 'llm_with_tools' | 'llm_only';

export interface DiagnosedError {
  ruleKey: string;
  criterionKey: string;
  /** Lấy TỪ BẢNG, không do model đặt (§4.1). */
  deductionHundredths: number | null;
  source: VerdictSource;
  toolCallIds: string[];
}

export interface PredicateOutcome {
  /** `unmeasured`: không kết luận được — không bao giờ được đọc như `absent`. */
  state: 'present' | 'absent' | 'unmeasured';
  toolCallIds: string[];
  reason: string | null;
}

export interface Diagnosis {
  errors: DiagnosedError[];
  /** Đề xuất của model bị bỏ qua — luật máy kiểm được (§4.1 luật 2). Ghi, không lặng lẽ. */
  ignored: { ruleKey: string; reason: 'machine_checked_rule' }[];
  /** Kết quả đo của mọi luật có `predicate`, kể cả `absent` và `unmeasured`. */
  measurements: { ruleKey: string; criterionKey: string; outcome: PredicateOutcome }[];
}

/** Điều kiện của CẢ BÀI trượt → gắn cờ cả bài, nêu đích danh (§0.3). */
export type CaseFlagCode =
  | 'criterion_untouched'
  | 'criterion_without_rules'
  | 'nothing_passed'
  | 'investigation_flag'
  | 'low_confidence'
  | 'not_code_pipeline'
  | 'challenge_suspected'
  | 'challenge_incomplete'
  | 'ruler_unverified'
  /** Lỗi thuộc luật đang bị chặn tự chốt (cầu dao theo luật, hay env khẩn cấp) — một cờ cho mỗi khoá. */
  | 'type_auto_disabled'
  /** Bài không lỗi trong khi tự chốt lớp bài không lỗi đang tắt (cầu dao cấp lớp, hay env). */
  | 'no_error_auto_disabled'
  /** Rubric theo câu hỏi: hai cách giải đứng đầu sát điểm (`QS_AMBIGUITY_RATIO` của M) — `decideQs`. */
  | 'approach_ambiguous'
  /** Rubric theo câu hỏi: cách tốt nhất đã xác minh đạt dưới `QS_APPROACH_UNVERIFIED_RATIO` của chính nó mà còn cách chưa xác minh. */
  | 'approach_unverified'
  /** Rubric theo câu hỏi: cờ chính sách D5 — bản đầu không bao giờ tự chốt, `decideQs` luôn gắn. */
  | 'qs_auto_disabled'
  /** Rubric theo câu hỏi: bài không biên dịch — mọi bước tính 0 điểm, `decideQs` gắn khi mọi run_tests hỏng biên dịch. */
  | 'qs_compile_failed';

export interface CaseFlag {
  code: CaseFlagCode;
  detail: string;
}

/** Điều kiện gắn với MỘT lỗi trượt → gắn cờ đúng lỗi đó (§0.3, §6.3). */
export interface ErrorFlag {
  ruleKey: string;
  code: 'unpriced' | 'refuted' | 'unverified';
}

export interface DecisionInput {
  pipeline: 'investigator' | 'one_shot';
  result: InvestigationResult;
  bundle: { cases: { name: string; group: string }[] };
  rubric: { key: string; maxHundredths: number }[];
  rules: ErrorRule[];
  /**
   * Bảng lỗi model ĐÃ ĐƯỢC XEM lúc điều tra (review I3): quyết lại trên hồ sơ cũ với một bảng lỗi
   * mới thì luật lời model chưa từng thấy — hay luật model được dặn KHÔNG đề xuất — không được
   * trông như "đã xét và đạt" (§2.2).
   */
  rulesSeen: { ruleKey: string; checkedBy: 'machine' | 'model' }[];
  /** Tiêu chí giảng viên đánh dấu *"không có luật trừ"* (§4.2, T-FLOOR-6). */
  waivedCriteria: string[];
  /** Trần thấp nhất của các bậc model đã trả lời — chỉ kéo được `llm_only` xuống (§4.2). */
  modelCeiling: number;
  theta: number;
  /** Bước 6 (§6.2) — `null` = phản biện chưa chạy (hồ sơ cũ, hay pipeline one_shot). */
  challenge: StoredChallenge | null;
  /**
   * Độ tin cậy của thước (§6.3b, P1b). `unverified` = đáp án mẫu của đề chưa kiểm chứng: bài đủ bằng chứng vẫn không
   * tự quyết. Tuỳ chọn để mọi nơi gọi cũ giữ nguyên hành vi; `null`/`teacher`/`verified`/vắng mặt đều không chặn.
   */
  rulerTrust?: 'teacher' | 'verified' | 'unverified' | null;
  /**
   * Khoá luật bị chặn tự chốt: mỗi lỗi có `ruleKey` thuộc tập → cờ `type_auto_disabled`. Vắng mặt = rỗng = không
   * chặn gì, giữ hành vi cũ. Nơi gọi dựng tập (cầu dao của giảng viên ∪ env khẩn cấp); `decide()` không đọc env.
   */
  autoBlockedRuleKeys?: ReadonlySet<string>;
  /**
   * Tự chốt bài không lỗi có được bật không. Vắng mặt = `true`, giữ hành vi cũ; chỉ `false` mới gắn cờ
   * `no_error_auto_disabled`. Nơi gọi dựng giá trị (env ∧ cầu dao cấp lớp chưa mở); `decide()` không đọc env.
   */
  autoNoErrorEnabled?: boolean;
}

export interface Decision {
  /** `auto` = tự quyết; `flagged` = về giảng viên; `ungradable` = dưới sàn, không có điểm. */
  outcome: 'auto' | 'flagged' | 'ungradable';
  ungradable: { class: 'system' | 'submission'; reason: string } | null;
  scoreHundredths: number | null;
  maxHundredths: number;
  errors: DiagnosedError[];
  confidence: number | null;
  caseFlags: CaseFlag[];
  errorFlags: ErrorFlag[];
  diagnosis: Diagnosis | null;
}
