import { apiClient } from '@/lib/api-client';

/** Mirrors RubricView (apps/api/src/grading/rubric.service.ts). */
export interface Rubric {
  id: string;
  teacherId: string;
  /** Neo ngân hàng môn - null với legacy. */
  courseId?: string | null;
  /** Tên do giảng viên đặt. Thay vai trò định danh mà môn học từng giữ. */
  name: string;
  version: number;
  isActive: boolean;
  /** Soft-deactivate admin - độc lập versioning; optional cho fixture cũ. */
  isArchived?: boolean;
  /** `qa` (mặc định) hoặc `qs` - checklist nhiều hướng theo câu (DSA). */
  kind?: 'qa' | 'qs';
  /** `false` = rubric của giảng viên khác (chỉ có khi API biết người gọi). */
  owned?: boolean;
  teacherName?: string | null;
  totalPoints: number;
  updatedAt?: string;
  /**
   * `key` là định danh ỔN ĐỊNH của tiêu chí - luật trỏ vào nó (`criterionKey`). Lưu rubric mà bỏ `key`
   * thì server sinh lại từ mô tả, và sửa một mô tả có thể âm thầm cắt liên kết luật → tiêu chí.
   */
  /** Thời điểm tạo bản này (ISO). Server luôn trả; tuỳ chọn để không phá fixture. */
  createdAt?: string;
  criteria: {
    id: string;
    key: string;
    description: string;
    maxPoints: number;
    approachKey?: string | null;
  }[];
  /** QS: các hướng làm. QA: mảng rỗng hoặc không có. */
  approaches?: {
    key: string;
    name: string;
    maxPoints: number;
    steps: { key: string; description: string; maxPoints: number }[];
  }[];
}

/** Một tiêu chí trong một lần duyệt của giảng viên. */
export interface ReviewCriterion {
  criterionId: string;
  verdict: 'met' | 'partially_met' | 'not_met';
  points: number;
  /**
   * Đoạn giảng viên tự bôi đen làm minh chứng, khi AI trích sai hoặc không
   * trích được. Đi cùng `verdict` và `points` của chính tiêu chí đó - server
   * đòi payload phủ đủ mọi tiêu chí, nên không có đường gán minh chứng mà
   * bỏ trống đánh giá.
   */
  pinnedEvidence?: string;
}

/** Mirrors AdvocateOpinion (apps/api/src/grading/ai-provider/advocate.types.ts). */
export interface AdvocateOpinion {
  isCorrect: 'yes' | 'partially' | 'no';
  /** Văn xuôi, viết cho giảng viên đọc - không phải cho máy parse. */
  reasoning: string;
  evidence: string[];
  suggestedVerdicts: {
    criterionId: string;
    suggestedVerdict: 'met' | 'partially_met' | 'not_met';
    why: string;
  }[];
  /**
   * Dẫn chứng KHÔNG định vị được trong bài.
   *
   * `null` = CHƯA đối chiếu, `[]` = đã đối chiếu và không mẩu nào trượt.
   * Hiển thị hai thứ đó giống nhau là sai đúng ở chỗ nguy hiểm nhất: lượt
   * phản biện đang lập luận để NÂNG điểm, và một giảng viên ở bài thứ 35
   * sẽ có xu hướng đồng ý.
   */
  unverifiedEvidence: string[] | null;
}

/** Một mẩu dẫn chứng đã được server định vị, theo offset TRONG MỘT ĐOẠN. */
export interface SubmissionTextSpan {
  criterionId: string;
  paragraph: number;
  start: number;
  end: number;
}

/**
 * Bài làm kèm toạ độ dẫn chứng.
 *
 * Client KHÔNG tự so chuỗi. Server đối chiếu trên cả bài đã làm phẳng, nên
 * chỉ nó mới định vị đúng được - kể cả trích dẫn vắt qua ranh giới đoạn.
 */
export interface SubmissionText {
  paragraphs: string[];
  spans: SubmissionTextSpan[];
  /** Tiêu chí có dẫn chứng nhưng không tìm thấy trong bài làm. */
  unlocatable: string[];
  /** Bài đã bị cắt LÚC CHẤM - phần sau đó model chưa bao giờ đọc. */
  truncatedByGrading: boolean;
}

export type ReadinessLevel = 'rubric_only' | 'with_question' | 'with_model_answer';

/**
 * Mirror `GradingSourceInfo` ở `apps/api/src/grading/grading-reference.service.ts`.
 *
 * `sources` là **tuỳ chọn** (`?`) vì `useGradingReadiness` phải chạy được với
 * một API chưa regenerate - nếu không, mọi màn chuẩn bị vỡ ngay lúc deploy
 * lệch phiên bản.
 */
export interface GradingSourceInfo {
  present: boolean;
  kind: 'teacher_upload' | 'authoring';
  fileName: string | null;
  setAt: string | null;
}

export interface GradingReadiness {
  level: ReadinessLevel;
  /** `null` khi đủ tài liệu. Chuỗi này để UI hiện nguyên văn. */
  warning: string | null;
  hasQuestion: boolean;
  hasModelAnswer: boolean;
  /** Phiên có mã đáp án để chạy thử (G2b-R). Không phải tài liệu AI đọc. */
  hasAnswerSource?: boolean;
  /** Nguyên văn ghi chú đã lưu. `null` khi không có. API cũ có thể chưa gửi trường này. */
  modelAnswerNote?: string | null;
  sources?: {
    question: GradingSourceInfo;
    /** `refuted`: giảng viên đã bác đáp án này khi xác nhận ca chờ của gói test (đợt 2) — xác nhận thước bị khoá tới khi đáp án đổi. */
    modelAnswer: GradingSourceInfo & { unverified: boolean; refuted: boolean };
  };
}

/** Mirrors GradingResultView (apps/api/src/grading/grading.service.ts). */
/** Mirrors ResultTriage (apps/api/src/grading/scoring/result-triage.ts) - tóm tắt bảng lỗi trên mỗi dòng danh sách. */
export interface ResultTriage {
  caseFlags: { code: string; detail: string }[];
  errorFlags: { ruleKey: string; code: string }[];
  counts: { counted: number; unpriced: number; refuted: number; excluded: number };
  /**
   * Mirrors `ResultTriage.qs` (apps/api/src/grading/scoring/result-triage.ts): có (và chỉ là `true`) khi bài chấm theo
   * rubric theo câu hỏi (spec B §5.9). Khi đó `counts` toàn 0 vì không có lỗi để tìm, không phải "không lỗi nào". Vắng
   * mặt ở bài rubric chung.
   */
  qs?: true;
}

export interface GradingResult {
  id: string;
  submissionId: string;
  studentMssv: string;
  studentName: string;
  /** Lớp GỐC của bài. Khác lớp của phiên nghĩa là THI BÙ. */
  homeClassId: string;
  homeClassName: string | null;
  status: string;
  modelUsed: string | null;
  aiTotalScore: number | null;
  confidence: number | null;
  flagForReview: boolean;
  /**
   * Lúc xếp hàng / đưa về `ai_grading` lần gần nhất (ISO).
   * Hồ sơ đang chấm dùng để hiện "đã X phút Y giây". Tuỳ chọn vì API cũ / fixture test có thể thiếu.
   */
  gradingTriggeredAt?: string;
  /**
   * Vì sao AI KHÔNG chấm được bài này - `null` với mọi bài chấm bình
   * thường. Đã qua `describeError()` ở backend trước khi tới đây, an
   * toàn hiển thị thẳng: không chứa bài làm của sinh viên hay khoá API.
   */
  ungradableReason: string | null;
  /**
   * Lớp lý do không chấm được (§4.4): `system` chấm lại được, `submission` thì không. `null` khi bài không dừng.
   * **Tuỳ chọn** vì API cũ không gửi nó - và khi vắng, không dòng nào được coi là `system` (không đoán).
   */
  ungradableClass?: 'system' | 'submission' | null;
  criterionResults: {
    criterionId: string;
    verdict: 'met' | 'partially_met' | 'not_met';
    points: number;
    evidence: string;
    /**
     * Máy có định vị được `evidence` trong bài làm không (từ 2026-09-15).
     *
     * `null`/thiếu = chấm trước khi hệ thống ghi lại điều này, KHÁC `'ok'`.
     * UI chưa dùng, nhưng kiểu phải nói đúng thứ API trả về - một kiểu nói
     * thiếu là một kiểu sẽ được tin.
     */
    check?: 'ok' | 'empty' | 'unverified' | null;
  }[];
  /** UC33 QS: key cách giải đã chọn. `null`/thiếu = QA hoặc bài cũ. */
  selectedApproachKey?: string | null;
  /**
   * Ý kiến của lượt phản biện.
   *
   * `null` nghĩa là cổng KHÔNG kích hoạt - không có tiêu chí chưa đạt, hoặc
   * phiên chưa có đề bài. Khác hẳn "đã chạy và không bênh được gì", và màn
   * hình phải nói ra khác biệt đó thay vì vẽ một khối rỗng.
   */
  advocateOpinion: AdvocateOpinion | null;
  /**
   * Ngữ cảnh lượt chấm THỰC SỰ đọc được, không phải ngữ cảnh đã cấu hình.
   *
   * `null` = chấm trước khi hệ thống ghi lại điều này; `false` = đã đo và
   * không có. Hai giá trị đó dẫn tới hai câu khác nhau trên màn hình.
   */
  contextUsedQuestion: boolean | null;
  contextUsedModelAnswer: boolean | null;
  /**
   * Điểm cuối cùng - dòng `teacher_review` mới nhất.
   *
   * `null` nghĩa là "AI đã chấm, chưa ai duyệt", KHÔNG phải "điểm bằng 0".
   * Hai thứ đó không được hiển thị giống nhau.
   */
  finalScore: number | null;
  reviewedAt: string | null;
  reviewedByName: string | null;
  editedCriteria: ReviewCriterion[] | null;
  /**
   * Đường chấm của bài - gán một lần lúc bắt đầu chấm (§14.1).
   *
   * Tuỳ chọn để không phá vỡ mọi fixture của màn chấm cũ (đường `one_shot`,
   * chưa từng cần biết trường này) - server LUÔN trả nó thật.
   */
  pipeline?: 'one_shot' | 'investigator';
  /** Điểm hiện tại theo §14.2 - MỌI màn đọc điểm từ đây, không phải `aiTotalScore`. */
  currentScore?: number | null;
  currentScoreSource?: string;
  /** Loại yêu cầu nộp của bài. Server LUÔN trả nó; tuỳ chọn chỉ để không phá fixture cũ. */
  deliverableType?: 'document' | 'code_project' | 'image' | null;
  /**
   * Tên file yêu cầu nộp (vd `{SOMAY}_{MSSV}.zip`). Server trả kèm kết quả;
   * dùng để nhận gói nén khai nhầm `document` nhưng nội dung chấm là mã nguồn.
   */
  requiredFilename?: string | null;
  /** Ngôn ngữ đã khai. `code_project` + `pipeline: 'one_shot'` = chấm bằng đọc mã, không chạy. */
  deliverableLanguage?:
    | 'python'
    | 'cpp'
    | 'java'
    | 'node'
    | 'javascript'
    | 'typescript'
    | null;
  /** Tóm tắt bảng lỗi (G1 §2). `null`/thiếu = không có bảng lỗi để tóm tắt - KHÔNG phải "không lỗi nào". */
  triage?: ResultTriage | null;
}

export interface StartGradingResult {
  rubricId: string;
  rubricVersion: number;
  queued: number;
  alreadyGraded: number;
  /** `manual` = không xếp hàng AI; thiếu field (API cũ) coi như `ai`. */
  mode?: 'ai' | 'manual';
}

function fail(error: unknown, response: Response): Error {
  const body = error as { message?: string | string[] } | undefined;
  const message = Array.isArray(body?.message) ? body!.message.join('; ') : body?.message;
  return new Error(message ?? `Yêu cầu thất bại (HTTP ${response.status})`);
}

export async function listRubrics(courseId?: string): Promise<Rubric[]> {
  const { data, error, response } = await apiClient.GET(
    '/rubrics',
    courseId ? { params: { query: { courseId } } } : {},
  );
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as Rubric[];
}

/** Rubric theo câu hỏi: của mình, và QS đang dùng của giảng viên khác cùng môn. */
export async function listQuestionRubrics(): Promise<Rubric[]> {
  const { data, error, response } = await apiClient.GET('/rubrics', {
    params: { query: { scope: 'question' } },
  });
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as Rubric[];
}

export async function getRubric(id: string): Promise<Rubric> {
  const { data, error, response } = await apiClient.GET('/rubrics/{id}', {
    params: { path: { id } },
  });
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as Rubric;
}

export type SaveRubricInput =
  | {
      name: string;
      courseId?: string;
      kind?: 'qa';
      criteria: { description: string; maxPoints: number; key?: string }[];
    }
  | {
      name: string;
      courseId?: string;
      kind: 'qs';
      approaches: {
        name: string;
        key?: string;
        steps: { description: string; maxPoints: number; key?: string }[];
      }[];
    };

/**
 * Always a NEW version - there is no update endpoint, because editing
 * criteria that existing results cite is what Security rule 7 forbids.
 */
/**
 * Đổi tên rubric. Path chưa có trong schema.d.ts cho tới khi regenerate OpenAPI.
 * Không tạo phiên bản mới.
 */
export async function renameRubric(id: string, name: string): Promise<Rubric> {
  const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(
    /\/$/,
    "",
  );
  const { getAccessToken } = await import("@/lib/auth-token");
  const token = await getAccessToken();
  const res = await fetch(`${API_BASE}/rubrics/${id}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) {
    let message = `Yêu cầu thất bại (HTTP ${res.status})`;
    try {
      const body = (await res.json()) as { message?: string | string[] };
      if (typeof body.message === "string") message = body.message;
      else if (Array.isArray(body.message)) message = body.message.join(", ");
    } catch {
      /* ignore */
    }
    throw new Error(message);
  }
  return (await res.json()) as Rubric;
}

export async function saveRubric(input: SaveRubricInput): Promise<Rubric> {
  const body =
    input.kind === 'qs'
      ? {
          name: input.name,
          kind: 'qs' as const,
          approaches: input.approaches,
          ...(input.courseId ? { courseId: input.courseId } : {}),
        }
      : {
          name: input.name,
          kind: 'qa' as const,
          criteria: input.criteria,
          ...(input.courseId ? { courseId: input.courseId } : {}),
        };
  const { data, error, response } = await apiClient.POST('/rubrics', {
    body: body as never,
  });
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as Rubric;
}

/**
 * Đổi rubric của một phiên thi. `null` để gỡ.
 *
 * Server trả 409 khi phiên đã có kết quả chấm - từ lúc đó, đổi rubric là
 * viết lại lịch sử chấm điểm. UI phải tắt nút trước khi tới đó, nhưng lỗi
 * này vẫn là lớp chặn cuối.
 */
export async function setSessionRubric(
  examSessionId: string,
  rubricId: string | null,
): Promise<void> {
  const { error, response } = await apiClient.PATCH('/exam-sessions/{id}/rubric', {
    params: { path: { id: examSessionId } },
    body: { rubricId },
  });
  if (error || !response.ok) throw fail(error, response);
}

export async function startGrading(examSessionId: string): Promise<StartGradingResult> {
  const { data, error, response } = await apiClient.POST(
    '/exam-sessions/{id}/start-grading',
    { params: { path: { id: examSessionId } } },
  );
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as StartGradingResult;
}

/**
 * Tiến độ của một lượt chấm đang chạy.
 *
 * `total`/`pending`/`done` đếm bản ghi chấm của CHÍNH phiên này.
 * `queue` là câu hỏi khác - hàng đợi toàn hệ thống có đang kẹt không -
 * và cố ý tách riêng: trộn chúng lại sẽ cho giảng viên A thấy con số
 * của giảng viên B.
 */
export interface GradingProgress {
  total: number;
  pending: number;
  done: number;
  byStatus: Record<string, number>;
  queue: { waiting: number; active: number; failed: number };
}

export async function getGradingProgress(examSessionId: string): Promise<GradingProgress> {
  const { data, error, response } = await apiClient.GET(
    '/exam-sessions/{id}/grading-progress',
    { params: { path: { id: examSessionId } } },
  );
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as GradingProgress;
}

/** Mirrors GradingSessionSummary (apps/api/src/grading/grading-summary.service.ts). */
export interface GradingSessionSummary {
  examSessionId: string;
  /** Số bài theo `status`; chỉ chứa trạng thái có ít nhất một dòng. */
  byStatus: Record<string, number>;
  /** Trong `flagged_for_review`: số bài có lý do "không chấm được". */
  ungradable: number;
  /** Đã chỉ định đề bài. */
  hasQuestion: boolean;
}

/** Tóm tắt chấm điểm của mọi phiên của giảng viên, một lần gọi. Phiên chưa có kết quả vẫn có mục. */
export async function listGradingSessionSummaries(): Promise<GradingSessionSummary[]> {
  const { data, error, response } = await apiClient.GET('/grading/sessions-summary');
  if (error || !response.ok) throw fail(error, response);
  return (data as unknown as { items: GradingSessionSummary[] }).items;
}

/**
 * Một lần duyệt bài. Server tự tính tổng - client KHÔNG gửi `finalScore`.
 *
 * 409 khi bài còn đang chấm (`ai_grading`/`ai_graded`); 400 khi thiếu tiêu chí
 * hoặc điểm vượt thang.
 */
export async function submitReview(
  gradingResultId: string,
  criteria: ReviewCriterion[],
  notes?: { privateNote?: string; studentFeedback?: string },
): Promise<{ finalScore: number }> {
  const { data, error, response } = await apiClient.POST(
    '/grading-results/{id}/review',
    {
      params: { path: { id: gradingResultId } },
      body: {
        criteria,
        // Bỏ trống thì KHÔNG gửi, để server lưu `null` thay vì chuỗi rỗng:
        // "đã viết rồi xoá" và "chưa bao giờ viết" là hai chuyện khác nhau
        // ở một trường tồn tại để tra lý do sáu tháng sau.
        ...(notes?.privateNote ? { privateNote: notes.privateNote } : {}),
        ...(notes?.studentFeedback ? { studentFeedback: notes.studentFeedback } : {}),
      },
    },
  );
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as { finalScore: number };
}

/**
 * Chốt điểm cả phiên. 409 khi còn bài chưa duyệt xong; 400 khi phiên chưa chấm
 * bài nào. Gọi lần hai là vô hại - trả `{0, 0}`.
 */
export async function finalizeGrades(
  examSessionId: string,
): Promise<{ reviewedByHand: number; acceptedAsProposed: number; finalizedDirectly: number }> {
  const { data, error, response } = await apiClient.POST(
    '/exam-sessions/{id}/finalize-grades',
    { params: { path: { id: examSessionId } } },
  );
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as { reviewedByHand: number; acceptedAsProposed: number; finalizedDirectly: number };
}

export async function listGradingResults(examSessionId: string): Promise<GradingResult[]> {
  const { data, error, response } = await apiClient.GET(
    '/exam-sessions/{id}/grading-results',
    { params: { path: { id: examSessionId } } },
  );
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as GradingResult[];
}

/**
 * Bài làm kèm vị trí dẫn chứng.
 *
 * Trả về toạ độ, không phải chuỗi thô để client tự tìm. Xem
 * `docs/superpowers/specs/2026-09-16-grading-ui-design.md` §5.2 cho lý do:
 * phép đối chiếu chạy trên cả bài đã làm phẳng, nên client chẻ đoạn rồi tự
 * so sẽ trượt đúng những trích dẫn vắt qua ranh giới đoạn - và báo "không
 * tìm thấy" cho câu mà hệ thống đã xác nhận có thật.
 */
export async function getSubmissionText(gradingResultId: string): Promise<SubmissionText> {
  const { data, error, response } = await apiClient.GET(
    '/grading-results/{id}/submission-text',
    { params: { path: { id: gradingResultId } } },
  );
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as SubmissionText;
}

/** Mức ngữ cảnh mà phiên này sẽ được chấm với. */
export async function getGradingReadiness(examSessionId: string): Promise<GradingReadiness> {
  const { data, error, response } = await apiClient.GET(
    '/exam-sessions/{id}/grading-readiness',
    { params: { path: { id: examSessionId } } },
  );
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as GradingReadiness;
}

export interface GradingReferenceInput {
  questionMaterialId?: string | null;
  modelAnswerStorageKey?: string | null;
  modelAnswerFilename?: string | null;
  modelAnswerNote?: string | null;
}

/**
 * Đặt tài liệu tham chiếu cho một phiên.
 *
 * BỎ TRỐNG một trường = GIỮ NGUYÊN; gửi `null` = XOÁ. Hai thứ đó khác nhau,
 * và gộp chúng sẽ khiến giảng viên chỉ sửa ghi chú lại mất luôn lựa chọn đề
 * bài - một mất mát họ không thấy cho tới lượt chấm sau.
 *
 * Server trả 409 khi phiên đã có kết quả chấm: từ lúc đó, đổi tài liệu là
 * viết lại ngữ cảnh mà những bài đã chấm đã dùng.
 */
export async function setGradingReference(
  examSessionId: string,
  body: GradingReferenceInput,
): Promise<void> {
  const { error, response } = await apiClient.PUT('/exam-sessions/{id}/grading-reference', {
    params: { path: { id: examSessionId } },
    body,
  });
  if (error || !response.ok) throw fail(error, response);
}

/**
 * Xin URL để tải đáp án mẫu thẳng lên kho.
 *
 * File KHÔNG đi qua API server (Security rule 5). Khoá do server cấp, client
 * không được tự đặt - một khoá tuỳ ý sẽ cho phép trỏ bản ghi này vào bất kỳ
 * object nào trong bucket.
 */
export async function requestAnswerKeyUpload(
  examSessionId: string,
): Promise<{ storageKey: string; uploadUrl: string; expiresIn: number }> {
  const { data, error, response } = await apiClient.POST(
    '/exam-sessions/{id}/grading-reference/answer-key-upload',
    { params: { path: { id: examSessionId } } },
  );
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as { storageKey: string; uploadUrl: string; expiresIn: number };
}

/** Đuôi file mã đáp án - ba ngôn ngữ mà sandbox nhận (Java chạy qua bộ chạy gọi hàm khi gói có harness, spec C). */
export type AnswerSourceExtension = 'cpp' | 'py' | 'java';

/**
 * Xin URL để tải MÃ NGUỒN đáp án mẫu thẳng lên kho (G2b-R). Khác `requestAnswerKeyUpload` (file đáp án dạng tài liệu): mã
 * này là thứ server chạy trong sandbox. File không đi qua API server (Security rule 5); khoá do server cấp.
 */
export async function requestAnswerSourceUpload(
  examSessionId: string,
  extension: AnswerSourceExtension,
): Promise<{ storageKey: string; uploadUrl: string; expiresIn: number }> {
  const { data, error, response } = await apiClient.POST('/exam-sessions/{id}/grading-reference/answer-source/upload-url', {
    params: { path: { id: examSessionId } },
    body: { extension },
  });
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as { storageKey: string; uploadUrl: string; expiresIn: number };
}

/** Xác nhận mã đã lên kho: server đọc object, băm, đặt khoá theo băm và ghi cột nguồn của đáp án mẫu. */
export async function confirmAnswerSource(examSessionId: string, storageKey: string): Promise<{ sourceKey: string; sha256: string }> {
  const { data, error, response } = await apiClient.POST('/exam-sessions/{id}/grading-reference/answer-source/confirm', {
    params: { path: { id: examSessionId } },
    body: { storageKey },
  });
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as { sourceKey: string; sha256: string };
}

/**
 * Tải cả luồng: xin URL, PUT file thẳng lên kho, rồi xác nhận. PUT hỏng thì DỪNG, không xác nhận - lưu một tham chiếu
 * tới object không có thì lượt chạy thử sau đó sẽ báo "không khớp băm" mà giảng viên không hiểu vì sao. Đuôi sai bị từ
 * chối ngay ở đây, trước khi tốn một lời gọi.
 */
export async function uploadAnswerSource(examSessionId: string, file: File): Promise<{ sourceKey: string; sha256: string }> {
  const extension = /\.(cpp|py|java)$/i.exec(file.name)?.[1].toLowerCase() as AnswerSourceExtension | undefined;
  if (!extension) throw new Error('Mã đáp án phải là file .cpp, .py hoặc .java.');
  const { storageKey, uploadUrl } = await requestAnswerSourceUpload(examSessionId, extension);
  const put = await fetch(uploadUrl, { method: 'PUT', body: file });
  if (!put.ok) throw new Error('Chưa tải được file mã đáp án lên kho lưu trữ. Thử lại giúp tôi.');
  return confirmAnswerSource(examSessionId, storageKey);
}

/**
 * Xếp lại những bài kẹt ở `ai_grading` mà KHÔNG còn job sống.
 *
 * `stuck` là số bài đang kẹt, `requeued` là số bài thật sự được xếp lại -
 * hai con số có thể khác nhau, và trộn chúng sẽ báo cho giảng viên một
 * tiến độ chưa xảy ra.
 */
export async function regradeStuck(
  examSessionId: string,
): Promise<{ stuck: number; requeued: number }> {
  const { data, error, response } = await apiClient.POST(
    '/exam-sessions/{id}/regrade-stuck',
    { params: { path: { id: examSessionId } } },
  );
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as { stuck: number; requeued: number };
}

export type BulkRule =
  | { kind: 'keep_ai' }
  | { kind: 'apply_advocate' }
  | { kind: 'criterion_full_marks'; criterionId: string }
  | { kind: 'criterion_bonus'; criterionId: string; points: number };

export type SkipReason = 'not_reviewable' | 'no_advocate' | 'unchanged';

export interface BulkReviewOutcome {
  applied: number;
  /**
   * LÝ DO, không chỉ số đếm.
   *
   * `skipped: 3` bắt giảng viên tự đi tìm ba bài nào trong bốn mươi lăm bài.
   */
  skipped: { resultId: string; reason: SkipReason }[];
  /** Bài đã công bố - mỗi bài một dòng nhật ký. */
  audited: number;
}

/**
 * Áp một luật cho nhiều bài.
 *
 * `resultIds` LUÔN tường minh, kể cả khi là cả phiên - "cho điểm tối đa cả
 * lớp" là thao tác mà *cả lớp* phải do người gửi khai ra, không do server suy.
 *
 * 400 khi có id không thuộc phiên, hoặc tiêu chí không thuộc rubric của phiên
 * - cả hai đều KHÔNG áp gì cả.
 */
export async function bulkReview(
  examSessionId: string,
  body: { resultIds: string[]; rule: BulkRule; privateNote?: string },
): Promise<BulkReviewOutcome> {
  const { data, error, response } = await apiClient.POST('/exam-sessions/{id}/bulk-review', {
    params: { path: { id: examSessionId } },
    body: body as never,
  });
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as BulkReviewOutcome;
}

/** Mirrors RulePredicate (apps/api/src/grading/decision/types.ts). `null` ở chỗ dùng = luật bằng lời. */
export type RulePredicate =
  | { kind: 'test_group_failed'; group: string }
  | { kind: 'calls_function'; name: string }
  | { kind: 'complexity_exceeds_required' }
  | { kind: 'no_recursion'; functionName?: string };

/** Mirrors Agreement (apps/api/src/grading/scoring/result-detail.ts) - độ khớp với giảng viên, §5.8b. */
export interface Agreement {
  n: number;
  disagreements: number;
  paused: boolean;
}

/** Mirrors ConfidenceTerm (apps/api/src/grading/decision/confidence.ts) - một dòng của bảng đóng góp, §5.8. */
export interface ConfidenceTerm {
  ruleKey: string;
  source: 'deterministic' | 'llm_with_tools' | 'llm_only';
  cap: number;
  deductionHundredths: number;
}

/** Mirrors ResultDetailError (apps/api/src/grading/scoring/result-detail.ts). */
export interface ResultDetailError {
  ruleId: string;
  ruleKey: string;
  ruleName: string;
  ruleDescription: string | null;
  predicate: RulePredicate | null;
  criterionKey: string;
  source: 'deterministic' | 'llm_with_tools' | 'llm_only';
  toolCallIds: string[];
  deductionHundredths: number | null;
  counted: 'counted' | 'excluded' | 'unpriced' | 'refuted';
  agreement: Agreement;
}

/** Mirrors TestBundleView (apps/api/src/grading/scoring/test-bundle-view.ts) - gói test của bài, §5.8c. */
export interface TestBundleCase {
  caseKey: string;
  status: 'pass' | 'fail' | 'timeout' | 'error' | 'not_run';
  ms: number | null;
  constraintQuote: string | null;
  input: string;
  expectedOutput: string;
  diff: string | null;
}

export interface TestBundleView {
  id: string;
  version: number;
  origin: 'teacher' | 'from_model_answer' | 'generated';
  filename: string | null;
  approved: boolean;
  caseCount: number;
  droppedCount: number;
  groups: {
    group: string;
    cases: TestBundleCase[];
    rules: { ruleId: string; ruleKey: string; deductionHundredths: number | null; triggered: boolean }[];
  }[];
  unmeasuredRules: { ruleId: string; ruleKey: string; group: string }[];
  uncoveredFailingCases: string[];
}

/** Phần có cấu trúc của một lời gọi `run_tests` - chỉ các trường giao diện dùng. */
export interface StructuredRunTests {
  kind: 'run_tests';
  aborted: boolean;
  cases: { name: string; group: string | null; status: string; diff: string | null; ms: number }[];
}

/** Mirrors CaseLensNote (apps/api/src/grading/investigator/challenge.ts) - bước 6. */
export interface ChallengeNote {
  lens: string;
  suspected: boolean;
  note: string;
}

/** Mirrors ChallengeVerdictDetail (apps/api/src/grading/scoring/result-detail.ts) - bước 6. */
export interface ChallengeVerdict {
  lens: string;
  ruleKey: string;
  status: 'confirmed' | 'refuted' | 'unverified';
  reason: string | null;
  toolCallIds: string[];
}

export interface ToolCallView {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  status: string;
  output: string;
  /** Khoá vào `structuredResults` của hồ sơ; null khi lời gọi không có phần có cấu trúc. */
  structuredRef: string | null;
  startedAt: string;
  wallMs: number;
  injectionSuspected: boolean;
}

/** Mirrors ResultDetail (apps/api/src/grading/scoring/result-detail.ts). */
export interface ResultDetail {
  pipeline: 'one_shot' | 'investigator';
  currentScore: number | null;
  currentScoreSource: string;
  status: string;
  ungradableClass: string | null;
  ungradableReason: string | null;
  breakdown: {
    errors: ResultDetailError[];
    perCriterion: { key: string; maxHundredths: number; deductedHundredths: number; capped: boolean }[];
    caseFlags: { code: string; detail: string }[];
    errorFlags: { ruleKey: string; code: string }[];
    confidence: number | null;
    mismatchedRules: { ruleId: string; ruleKey: string; criterionKey: string }[];
    notConsidered: { ruleId: string; ruleKey: string }[];
    /** Khác null = lượt tính ra DƯỚI SÀN (§4.4): dòng tính lại không mang điểm, lý do nằm ở đây. */
    ungradable: { class: 'system' | 'submission'; reason: string } | null;
    /** Bài rubric theo câu hỏi: số đo theo bước và cách giải được chấm (spec B §5.10). Vắng/null với rubric chung. */
    qs?: QsBreakdown | null;
  } | null;
  investigation: {
    kind: 'verdict' | 'ungradable';
    summary: string;
    flags: string[];
    verdict: { errors: { ruleKey: string; toolCallIds: string[]; note: string | null }[] } | null;
    replay: { toolCallId: string; matched: boolean | null } | null;
    investigation: {
      toolCalls: ToolCallView[];
      /** Khoá là `ToolCallView.id` (`structuredRef`). Hồ sơ cũ không có phần này. */
      structuredResults?: Record<string, { kind: string } | StructuredRunTests>;
    };
  } | null;
  /** Bước 6 - ghi chú của lăng kính Bỏ sót/Gian lận. Rỗng khi chưa bật phản biện hay hồ sơ cũ. */
  challengeNotes: ChallengeNote[];
  /** Bước 6 - kết luận từng lăng kính per-error (Tính đúng, Quá tay), kể cả khi xác nhận. */
  challengeVerdicts: ChallengeVerdict[];
  /** Bảng đóng góp vào confidence (§5.8). Rỗng khi hồ sơ không lưu trần của model. */
  confidenceTerms: ConfidenceTerm[];
  /** Độ khớp với giảng viên trên bài không có lỗi nào (§5.8b). */
  noErrorAgreement: Agreement;
  /** Gói test và quy tắc trừ điểm (§5.8c). `null` khi bài không ghim gói test. */
  testBundle: TestBundleView | null;
  /**
   * Bài rubric theo câu hỏi: hồ sơ từng bước (spec B §5.10). `null` với rubric chung và khi điều tra không chấm được.
   * Tuỳ chọn vì hồ sơ mù (bài đang kiểm mẫu, `blindResultDetail` ở máy chủ) không mang trường này: kiểm bằng `!= null`,
   * không bằng `!== null`.
   */
  qs?: ResultDetailQs | null;
}

/** Mirrors `StepVerdict` (apps/api/src/grading/qs/qs.types.ts). */
export type QsStepVerdict = 'met' | 'partially_met' | 'not_met';
/** Loại bằng chứng của một bước, do máy chủ suy ra: `executed` = đã chạy, `static` = chỉ đọc mã, `none` = không có. */
export type QsEvidenceKind = 'executed' | 'static' | 'none';
export type QsStepRejectReason = 'unknown_step' | 'fabricated_tool_call' | 'no_valid_tool_call';
export type QsApproachRejectReason = 'unknown_approach' | 'duplicate_approach' | 'extra_approach';

/** Mirrors `QsStepRecord` (apps/api/src/grading/qs/investigation-types.ts). */
export interface QsStepRecord {
  stepKey: string;
  /** Sau sàn bằng chứng: bước bị từ chối là `not_met`. */
  verdict: QsStepVerdict;
  /** Điều hệ thống điều tra khẳng định, trước sàn bằng chứng. */
  claimedVerdict: QsStepVerdict;
  toolCallIds: string[];
  evidenceKind: QsEvidenceKind;
  note: string | null;
  /** Có = bước bị từ chối. Nhãn "bị từ chối" lấy từ đây, không từ `rejectedSteps` (một danh sách báo cáo). */
  rejected?: QsStepRejectReason;
}

/** Mirrors `QsApproachRecord` (apps/api/src/grading/qs/investigation-types.ts). */
export interface QsApproachRecord {
  approachKey: string;
  steps: QsStepRecord[];
}

/** Mirrors `QsStepChallenge` (apps/api/src/grading/qs/investigation-types.ts) - phản biện theo bước. */
export interface QsStepChallenge {
  approachKey: string;
  stepKey: string;
  status: 'confirmed' | 'refuted' | 'unverified';
  toolCallIds: string[];
  reason?: string;
}

/** Mirrors `ResultDetailQs` (apps/api/src/grading/scoring/result-detail.ts). */
export interface ResultDetailQs {
  selectionReason: string | null;
  /** Tối đa hai cách giải đã xác minh, theo thứ tự được nêu. */
  approaches: QsApproachRecord[];
  rejectedApproaches: { approachKey: string; reason: QsApproachRejectReason }[];
  /** Danh sách báo cáo: một bước có thể xuất hiện hai lần - đếm theo cặp khoá riêng, không đếm mục. */
  rejectedSteps: { approachKey: string; stepKey: string; reason: QsStepRejectReason }[];
  challenge: { perStep: QsStepChallenge[]; caseNotes: (ChallengeNote & { concluded?: boolean })[] } | null;
}

/** Mirrors QsBreakdownStep (apps/api/src/grading/qs/investigation-types.ts). Điểm do máy chủ tính. */
export interface QsBreakdownStep {
  stepKey: string;
  description: string;
  maxHundredths: number;
  earnedHundredths: number;
  /** Sau sàn bằng chứng và sau phản biện: bước bị bác là `not_met`. */
  verdict: QsStepVerdict;
  claimedVerdict: QsStepVerdict | null;
  /** Có = agent nhắc tới bước này. Không nhắc tới thì bước là "chưa được xét". */
  mentioned: boolean;
  evidenceKind: QsEvidenceKind;
  toolCallIds: string[];
  rejected?: QsStepRejectReason;
  challenge?: QsStepChallenge['status'];
}

/** Mirrors QsBreakdown (apps/api/src/grading/qs/investigation-types.ts). */
export interface QsBreakdown {
  selectedApproachKey: string;
  selectionSource: 'code_highest_earned' | 'code_tie_sort_order';
  approachMaxHundredths: number;
  /** Mẫu số quy đổi: tổng điểm của cách giải có tổng cao nhất trong rubric. */
  scaleMaxHundredths: number;
  earnedHundredths: number;
  problemPointsHundredths: number;
  candidates: { approachKey: string; earnedHundredths: number; approachMaxHundredths: number }[];
  perStep: QsBreakdownStep[];
}

/** Chi tiết một lượt tính điểm + đường điều tra - Hồ sơ một bài (§5). */
export async function getResultInvestigation(gradingResultId: string): Promise<ResultDetail> {
  const { data, error, response } = await apiClient.GET('/grading-results/{id}/investigation', {
    params: { path: { id: gradingResultId } },
  });
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as ResultDetail;
}

export type ExceptionDirection = 'exclude' | 'include';

/** Bỏ hoặc giữ một lỗi cho riêng bài này (§2.2 spec chấm; POST /grading-results/:id/error-exceptions). */
export async function setErrorException(
  gradingResultId: string,
  ruleId: string,
  direction: ExceptionDirection,
): Promise<{ scoreHundredths: number | null; status: string }> {
  const { data, error, response } = await apiClient.POST('/grading-results/{id}/error-exceptions', {
    params: { path: { id: gradingResultId } },
    body: { ruleId, direction } as never,
  });
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as { scoreHundredths: number | null; status: string };
}

/**
 * Chấm thủ công bài này - điểm không đổi theo luật hay giá nữa (§2.2 spec chấm;
 * POST /grading-results/:id/manual-score). `score` PHẢI là chuỗi thập phân
 * ("7", "7.5", "7.25"), không phải số - server 400 nếu gửi number.
 */
export async function setManualScore(
  gradingResultId: string,
  score: string,
): Promise<{ score: string; status: string }> {
  const { data, error, response } = await apiClient.POST('/grading-results/{id}/manual-score', {
    params: { path: { id: gradingResultId } },
    body: { score } as never,
  });
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as { score: string; status: string };
}

/** Mirrors ReapplyPlan (apps/api/src/grading/scoring/score.service.ts). */
export interface ReapplyPlan {
  changes: {
    resultId: string;
    /** Chuỗi thập phân theo ĐIỂM ("8.50"), không phải phần trăm điểm. */
    oldScore: string;
    newScore: string;
    changedRules: { ruleId: string; ruleKey: string; oldDeduction: string | null; newDeduction: string | null }[];
  }[];
  /** Bài không áp được: luật lúc chốt có giá nay chưa có - lượt áp thật từ chối khi danh sách này khác rỗng. */
  skipped: { resultId: string; reason: 'unpriced'; ruleKeys: string[] }[];
}

/** Xem trước "áp giá mới cho phiên đã chốt" - KHÔNG ghi gì. 409 khi phiên chưa chốt hết. */
export async function previewReapplyPrices(examSessionId: string): Promise<ReapplyPlan> {
  const { data, error, response } = await apiClient.POST('/exam-sessions/{id}/reapply-prices/preview', {
    params: { path: { id: examSessionId } },
  });
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as ReapplyPlan;
}

/**
 * Đường DUY NHẤT đổi điểm bài đã công bố theo bảng giá hiện hành; mỗi bài đổi có một dòng nhật ký. 409 khi
 * phiên chưa chốt hết, hoặc còn bài dính luật lúc chốt có giá mà nay chưa có giá (từ chối cả lượt).
 */
export async function reapplyPrices(examSessionId: string): Promise<{ changed: number }> {
  const { data, error, response } = await apiClient.POST('/exam-sessions/{id}/reapply-prices', {
    params: { path: { id: examSessionId } },
  });
  if (error || !response.ok) throw fail(error, response);
  return data as unknown as { changed: number };
}
