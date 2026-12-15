import type { UsageByModel } from './usage-sink';
import type { QsApproach } from '../qs/qs.types';
import { CaseStatus, CompileInfo, HostFingerprint, JavaHarness, SandboxLanguage } from '../../sandbox/contract';

/**
 * Kiểu dữ liệu của vòng điều tra (spec 2026-09-20 §5). Bước 2 cài bốn công cụ đầu; các
 * tên còn lại của §5 thêm ở bước 4 (`run_scaled`) và bước 5 (`ast_query`, `probe`,
 * `compare_peers`). Thêm một tên là một quyết định thiết kế, không phải một dòng thêm vào
 * mảng (§3, "bảy phải là bảy thật").
 */
export const TOOL_NAMES = ['run', 'run_tests', 'read_file', 'list_files'] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export type ToolCallStatus = 'ok' | 'error' | 'blocked_duplicate' | 'unavailable';

/** Một lời gọi công cụ. `id` do harness sinh (`tc-N`), không bao giờ do model (§5). */
export interface ToolCall {
  id: string;
  tool: ToolName;
  /** Đã chuẩn hoá — cũng là khoá chống trùng (§7.1). */
  args: Record<string, unknown>;
  status: ToolCallStatus;
  /** Văn bản thô, trần 8 KB, cắt lúc ghi (§5.3). */
  output: string;
  /** Khoá vào `Investigation.structuredResults`; null khi lời gọi không có phần có cấu trúc. */
  structuredRef: string | null;
  startedAt: string;
  wallMs: number;
  /** Nội dung do bài sinh ra mang hình dạng đánh dấu (§3.3 luật 2). Báo, không tự hạ điểm. */
  injectionSuspected: boolean;
}

export interface TestCaseResult {
  name: string;
  group: string | null;
  status: CaseStatus;
  diff: string | null;
  ms: number;
}

/** Phần CÓ CẤU TRÚC của một lời gọi — lưu đủ, không cắt (§5.3, T-STRUCT-1). */
export type StructuredResult =
  | {
      kind: 'run_tests';
      compile: CompileInfo | null;
      cases: TestCaseResult[];
      /** Worker dừng vì hết ngân sách của job — `cases` chỉ gồm phần đã chạy. */
      aborted: boolean;
      host: HostFingerprint | null;
    }
  | {
      kind: 'run';
      compile: CompileInfo | null;
      status: CaseStatus | null;
      /** Băm của stdout đầy đủ — để chạy lại đối chiếu mà không lưu stdout thô ngoài trần 8 KB. */
      stdoutSha256: string | null;
      host: HostFingerprint | null;
    };

/**
 * Đoạn mã model dẫn làm bằng chứng cho một lỗi (E2, §5.9). `verified` do HARNESS đặt sau khi đối chiếu với bài nộp
 * (`verifyEvidence`), không tin lời model; vắng mặt ở đầu ra thô của model.
 */
export interface EvidenceClaim {
  file: string;
  startLine: number | null;
  endLine: number | null;
  quote: string;
  verified?: boolean;
}

export interface VerdictError {
  ruleKey: string;
  toolCallIds: string[];
  note: string | null;
  /** Đoạn mã dẫn làm bằng chứng; rỗng khi model không dẫn. Chỉ hiển thị — không đổi điểm hay cờ. */
  evidence?: EvidenceClaim[];
}

/** Thứ model trả về (§5). Harness lọc (T-AG-2) trước khi bất cứ ai đọc. */
export interface Verdict {
  errors: VerdictError[];
  missingRules: { description: string; toolCallIds: string[] }[];
  injectionAttempt: { detected: boolean; excerpt: string | null };
}

/** Trần của §7. */
export interface InvestigationBudget {
  maxToolCalls: number;
  maxWallMs: number;
  maxTokens: number;
  maxRounds: number;
}

export type StopReason =
  | 'verdict'
  | 'max_tool_calls'
  | 'max_wall'
  | 'max_tokens'
  | 'max_rounds'
  | 'stalled'
  | 'blocked_repeatedly'
  | 'models_exhausted'
  /** Bài nộp không dựng được thành một job sandbox hợp lệ — dừng trước lời gọi model đầu tiên. */
  | 'invalid_program'
  /** Bài không có dòng mã nào (T-EMPTY-1) — dừng trước lời gọi model đầu tiên. */
  | 'empty_submission'
  /**
   * Bài gửi được sang sandbox nhưng chế độ điều tra chưa hỗ trợ bộ chấm của nó (rubric theo câu hỏi với bộ gọi hàm
   * Java, R-S) — dừng trước lời gọi model đầu tiên. Không phải `invalid_program`: nhãn đó nói bài không gửi được.
   */
  | 'unsupported_harness';

export interface RuleEntry {
  ruleKey: string;
  title: string;
  criterionKey: string;
  priced: boolean;
  /** `machine`: code quyết từ kết quả công cụ, model KHÔNG đề xuất (§4.1 luật 2). */
  checkedBy: 'machine' | 'model';
  /** Máy kiểm bằng gì, hay vì sao chưa kiểm được (Q1) — model đọc dòng này. */
  machineNote: string | null;
  /** Mô tả của luật (bản sửa hiện hành). Agent phải thấy nó để nhận ra lỗi; vắng mặt thì dòng không có mô tả. */
  description?: string | null;
}

export interface BundleCase {
  name: string;
  group: string;
  input: string;
  expected: string;
}

/**
 * Rubric theo câu hỏi (spec B §5.2): MỌI cách giải của rubric đã ghim cho kết quả, theo `sort_order`, mỗi cách với
 * các bước (khoá, nội dung, điểm). Agent đọc chúng ở `buoc-cham.md` và chọn tối đa hai cách để xác minh.
 */
export interface QsContext {
  approaches: QsApproach[];
}

/**
 * Đầu vào THUẦN của `investigate()` — không có gì đọc từ DB bên trong hàm (§12.5).
 * Mở rộng hình dạng ở §5 bằng những thứ công cụ cần để chạy thật: file bài nộp, driver của
 * đề, và các ca của gói test đã đóng băng (thay cho `testBundleId` trần).
 */
export interface InvestigationContext {
  language: SandboxLanguage;
  problemStatement: string;
  requiredComplexity: string | null;
  submission: { files: { path: string; content: string }[] };
  /** C++: file có `main` gọi hàm của bài. null = bài là chương trình trọn vẹn. */
  driver: string | null;
  /** Python không driver: file chạy. */
  entry: string | null;
  /** Java (spec C): bộ gọi hàm của gói đã ghim; null với cpp/python. */
  harness?: JavaHarness | null;
  testBundle: { id: string; cases: BundleCase[] };
  modelAnswerAvailable: boolean;
  rules: RuleEntry[];
  budget: InvestigationBudget;
  /**
   * Có mặt = rubric theo câu hỏi: workspace có `buoc-cham.md` thay `bang-loi.md`, và `rules` rỗng. Vắng mặt = đường
   * bảng lỗi, hành vi cũ không đổi.
   */
  qs?: QsContext;
  /**
   * Chỉ dẫn và checklist kỹ năng bổ sung (append-only) từ Teacher AI Agent gắn vào phiên thi.
   * Vắng mặt hoặc rỗng thì giữ nguyên system prompt cốt lõi từng byte.
   */
  customGuidance?: string;
}

export interface Investigation {
  toolCalls: ToolCall[];
  structuredResults: Record<string, StructuredResult>;
  /** Bước 4. */
  complexity: null;
  /** Bước 5. */
  minimalFailingCase: null;
  approach: null;
  peerCluster: null;
  /** §7: đã dùng bao nhiêu, và VÌ SAO dừng. */
  budget: {
    toolCalls: number;
    wallMs: number;
    tokens: number;
    rounds: number;
    forcedFinal: boolean;
    stopReason: StopReason;
    limits: InvestigationBudget;
  };
  modelsUsed: string[];
  tierRotations: { round: number; from: string; reason: string }[];
}

export type RejectReason = 'unknown_rule' | 'fabricated_tool_call' | 'no_valid_tool_call';
/**
 * `replay_unverified`: lượt chạy lại không chạy được hay bị cắt — không đối chiếu được (T-AG-3).
 * `evidence_rejected`: có lỗi bị loại vì luật lạ hay bằng chứng không hợp lệ (T-AG-2) — lỗi đó có
 * thể là lỗi thật mất bằng chứng, nên điểm có thể cao hơn thật.
 */
export type InvestigationFlag =
  | 'replay_mismatch'
  | 'replay_unverified'
  | 'budget_exhausted'
  | 'injection_suspected'
  | 'evidence_rejected';

/**
 * Nguồn làm bật `injection_suspected` (Task 10A). Chỉ để GHI: điều kiện bắn cờ không đổi. Lần diễn tập kế tiếp dùng
 * nguồn để biết cờ trên bài sạch (HS2410019) đến từ đâu.
 */
export type InjectionSource = 'submission_pattern' | 'tool_output' | 'model_claim_with_quote' | 'model_claim_without_quote';

export interface InvestigationResult {
  kind: 'verdict' | 'ungradable';
  /**
   * Đã lọc (T-AG-2). null khi `kind = 'ungradable'`, và LUÔN null với rubric theo câu hỏi: kết luận QS nằm ở
   * `QsInvestigateOutput.qs` của `investigateQs` (`qs/investigate-qs.ts`), không ở đây.
   */
  verdict: Verdict | null;
  rejected: { ruleKey: string; reason: RejectReason }[];
  ungradable: { class: 'system' | 'submission'; reason: string } | null;
  flags: InvestigationFlag[];
  /** Mọi nguồn đã khớp để bắn `injection_suspected`. Vắng mặt trong hồ sơ cũ, coi là rỗng. */
  injectionSources?: InjectionSource[];
  /** Trần confidence mà cuộc điều tra này biện minh được; bước 3 lấy min với công thức §4.2. */
  confidenceCap: number;
  /** `matched: null` = lượt chạy lại không chạy được (sandbox) — không đối chiếu được, không phải lệch (review M7). */
  replay: { toolCallId: string; matched: boolean | null } | null;
  /** Do HARNESS render từ toolCalls thật (§5.1). */
  summary: string;
  investigation: Investigation;
  usage: { inputTokens: number; outputTokens: number };
  /**
   * Cùng số token của `usage` nhưng tách theo model đã tiêu (P0 đo nền). Tuỳ chọn để mọi nơi dựng
   * `InvestigationResult` bằng tay (test, fixture) không phải đổi. Token của lượt hỏng nằm ở bậc đã
   * tiêu chúng; chỉ khi không biết bậc nào mới vào khoá `UNATTRIBUTED`.
   */
  usageByModel?: UsageByModel;
}
