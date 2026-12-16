import { apiClient } from '@/lib/api-client';
import { apiStatusFailure } from './error';

/**
 * Trạng thái đối chiếu hai đáp án của một ca (đợt 2). `agreed` hai đáp án cho cùng output; `pending` chờ giảng viên chọn (ca này CHƯA được chấm);
 * `resolved` giảng viên đã chọn; `not_checked` không đối chiếu được (ca lớn, hết thời gian, máy chạy lỗi). `null` ở ca không qua đối chiếu.
 */
export type CaseCrossCheck = 'not_checked' | 'agreed' | 'pending' | 'resolved';

/** Lựa chọn đã ghi ở một ca `resolved`: `check` = output của lượt kiểm, `typed` = chữ giảng viên gõ, `dropped` = bỏ ca. */
export type ResolvedChoice = 'main' | 'check' | 'typed' | 'dropped';

/** Mirrors TestBundleService.list() (apps/api/src/grading/test-bundle/test-bundle.service.ts). */
export interface TestBundleSummary {
  id: string;
  version: number;
  approvedAt: string | null;
  /** `examcollect.test_bundle_origin` - ai viết các ca trong gói này. */
  origin: 'teacher' | 'from_model_answer' | 'generated';
  caseCount: number;
  /** Số ca còn chờ giảng viên xác nhận (đợt 2). Gói còn ca chờ thì chưa duyệt được. */
  pendingCount: number;
}

/**
 * Độ phủ rubric của một nhóm test (đợt 1): nhóm mà một luật máy trong rubric của câu kiểm, và gói có bao nhiêu ca ở nhóm đó.
 * Mirrors `RubricCoverageEntry` (apps/api/src/grading/rules/rubric-coverage.ts).
 */
export interface RubricCoverageEntry {
  group: string;
  ruleKeys: string[];
  caseCount: number;
  agreedCount: number;
  pendingCount: number;
  notCheckedCount: number;
}

/** Mirrors TestBundleService.get(). */
export interface TestBundleCase {
  caseKey: string;
  group: string;
  input: string;
  expectedOutput: string;
  /** Trích nguyên văn ràng buộc trong đề mà ca này kiểm. `null` khi giảng viên tự gõ. */
  constraintQuote: string | null;
  autoDroppedReason: string | null;
  /** Đợt 2. `null` ở ca không qua đối chiếu hai đáp án (gói giảng viên tự viết, gói sinh từ đáp án). */
  crossCheck: CaseCrossCheck | null;
  /** Output của lượt kiểm độc lập: chỉ có ở ca đã đối chiếu và lệch (`pending`, hoặc `resolved` sau đó). */
  checkOutput: string | null;
  /** Giảng viên đã chọn gì ở ca này. `null` khi chưa xác nhận. */
  resolvedChoice: ResolvedChoice | null;
}

export interface TestBundleDetail {
  id: string;
  version: number;
  approvedAt: string | null;
  cases: TestBundleCase[];
  /** Số ca còn chờ xác nhận (đợt 2). */
  pendingCount: number;
  /** Tuỳ chọn: máy chủ cũ không gửi thì không vẽ gì. */
  rubricCoverage?: RubricCoverageEntry[];
}

export interface TestBundleCaseInput {
  caseKey: string;
  group: string;
  input: string;
  expectedOutput: string;
  constraintQuote?: string;
}

function fail(error: unknown, response: Response): Error {
  const body = error as { message?: string | string[] } | undefined;
  const message = Array.isArray(body?.message) ? body!.message.join('; ') : body?.message;
  return new Error(message ?? `Yêu cầu thất bại (HTTP ${response.status})`);
}

export async function listTestBundles(examSessionId: string): Promise<TestBundleSummary[]> {
  const { data, error, response } = await apiClient.GET('/exam-sessions/{id}/test-bundles', {
    params: { path: { id: examSessionId } },
  });
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as TestBundleSummary[];
}

export async function getTestBundle(examSessionId: string, bundleId: string): Promise<TestBundleDetail> {
  const { data, error, response } = await apiClient.GET('/exam-sessions/{id}/test-bundles/{bundleId}', {
    params: { path: { id: examSessionId, bundleId } },
  });
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as TestBundleDetail;
}

/** Tạo một PHIÊN BẢN gói test mới, ca giảng viên tự viết (§14.1) - chưa duyệt. */
export async function createTestBundle(
  examSessionId: string,
  cases: TestBundleCaseInput[],
  /** Gói gốc của phiên bản dẫn xuất: server kế thừa origin của nó (xem `CreateTestBundleDto`). Vắng thì phiên bản tạo tay. */
  derivedFromBundleId?: string,
): Promise<{ id: string; version: number }> {
  const { data, error, response } = await apiClient.POST('/exam-sessions/{id}/test-bundles', {
    params: { path: { id: examSessionId } },
    body: derivedFromBundleId === undefined ? { cases } : { cases, derivedFromBundleId },
  });
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as { id: string; version: number };
}

export async function approveTestBundle(examSessionId: string, bundleId: string): Promise<void> {
  const { error, response } = await apiClient.POST('/exam-sessions/{id}/test-bundles/{bundleId}/approve', {
    params: { path: { id: examSessionId, bundleId } },
  });
  if (error || !response.ok) throw fail(error, response);
}

/** Chỉ gói ĐÃ duyệt mới ghim được (§14.1) - server tự chặn, đây chỉ gọi. */
export async function pinTestBundle(examSessionId: string, bundleId: string): Promise<void> {
  const { error, response } = await apiClient.POST('/exam-sessions/{id}/test-bundles/{bundleId}/pin', {
    params: { path: { id: examSessionId, bundleId } },
  });
  if (error || !response.ok) throw fail(error, response);
}

export type RunStatus = 'pass' | 'fail' | 'compile_error' | 'unavailable' | 'aborted';

/** Một ca trong kết quả chạy thử. Không có stdout; `diff` đã bị server cắt còn 200 ký tự. */
export interface RunCaseResult {
  name: string;
  status: string;
  ms: number;
  diff: string | null;
  /** Đợt 2: ca còn chờ xác nhận thì giao diện không được nói "đạt". Máy chủ cũ không gửi. */
  crossCheck?: CaseCrossCheck | null;
}

/** Mirrors `TestRunService.run()`. `compileLog` chỉ có khi `compile_error` và không được lưu ở server. */
export interface TestRunResult {
  runId: string;
  status: RunStatus;
  cases: RunCaseResult[];
  compileLog?: string;
}

/**
 * Chạy thử đáp án mẫu của giảng viên trên MỘT phiên bản gói: mọi ca đang dùng, hay một ca khi có `caseKey`. Không đổi
 * duyệt, ghim hay độ tin cậy của thước. Mã đáp án không đi qua đây: server tự đọc nó từ kho.
 */
export async function runTestBundle(examSessionId: string, bundleId: string, caseKey?: string): Promise<TestRunResult> {
  const { data, error, response } = await apiClient.POST('/exam-sessions/{id}/test-bundles/{bundleId}/runs', {
    params: { path: { id: examSessionId, bundleId } },
    body: caseKey === undefined ? {} : { caseKey },
  });
  if (error || !response.ok) throw apiStatusFailure(error, response);
  return data as unknown as TestRunResult;
}

export type GenerateMode = 'statement' | 'answer';

/** Mirrors `RulerGenerateService.generate()`. `ruler` chỉ có khi sinh từ đề (đáp án do hệ thống viết nên có độ tin cậy). */
export interface GenerateResult {
  testBundle: { id: string; version: number; caseCount: number; droppedCount: number };
  ruler?: { trust: 'verified' | 'unverified'; examplesChecked: number };
  run: { runId: string; status: 'pass' };
  warnings: string[];
  /** Tuỳ chọn: máy chủ cũ không gửi thì không vẽ gì. */
  rubricCoverage?: RubricCoverageEntry[];
  /** Đợt 2 (chỉ khi sinh từ đề, cpp/python): kết quả đối chiếu hai đáp án. `skipped` = lượt kiểm không chạy được nên không ca nào được đối chiếu. */
  crossCheck?: { status: 'done' | 'skipped'; agreed: number; pending: number; notChecked: number };
}

/**
 * Sinh một phiên bản gói test. `statement`: hệ thống viết đáp án mẫu và đề xuất ca từ đề. `answer`: hệ thống chỉ đề xuất ca,
 * output lấy từ chạy mã đáp án của giảng viên. Gói sinh ra luôn CHƯA duyệt và chưa ghim. Đồng bộ và chậm (model và hai lượt
 * chạy đáp án): có thể mất cả phút.
 */
export async function generateTestBundle(examSessionId: string, mode: GenerateMode): Promise<GenerateResult> {
  const path =
    mode === 'statement'
      ? '/exam-sessions/{id}/test-bundles/generate-from-statement'
      : '/exam-sessions/{id}/test-bundles/generate-from-answer';
  const { data, error, response } = await apiClient.POST(path, { params: { path: { id: examSessionId } } });
  if (error || !response.ok) throw apiStatusFailure(error, response);
  return data as unknown as GenerateResult;
}

/** Một lựa chọn của giảng viên ở một ca chờ. `typed` bắt buộc kèm `output` (chữ họ gõ); các lựa chọn khác không có. */
export interface ResolveCaseInput {
  caseKey: string;
  choice: 'main' | 'check' | 'typed' | 'drop';
  output?: string;
}

/**
 * `id`/`version` là PHIÊN BẢN MỚI chứa các ca đã xác nhận (gói là append-only). `refuted`: có ca chọn output khác đáp án chính, tức đáp án chính
 * bị bác. `trustChanged`: độ tin cậy của đáp án mẫu vì thế đã bị hạ; `note` nói vì sao không hạ (đáp án hiện hành không phải đáp án đã sinh gói).
 */
export interface ResolveCasesResult {
  id: string;
  version: number;
  refuted: boolean;
  trustChanged: boolean;
  note: string | null;
}

/**
 * Xác nhận các ca chờ của một phiên bản gói, một lượt cho cả lô: tạo phiên bản mới, chưa duyệt. 409 khi gói đã duyệt, không còn ca chờ, phiên đã
 * chấm, hay bỏ hết ca; 400 khi lựa chọn sai khuôn (trùng ca, thiếu chữ gõ, ca không chờ).
 */
export async function resolveCases(examSessionId: string, bundleId: string, resolutions: ResolveCaseInput[]): Promise<ResolveCasesResult> {
  const { data, error, response } = await apiClient.POST('/exam-sessions/{id}/test-bundles/{bundleId}/resolve-cases', {
    params: { path: { id: examSessionId, bundleId } },
    body: { resolutions },
  });
  if (error || !response.ok) throw apiStatusFailure(error, response);
  return data as unknown as ResolveCasesResult;
}
