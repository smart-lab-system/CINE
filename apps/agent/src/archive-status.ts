/**
 * Đọc kết quả kiểm nội dung file nén (archive-check) từ API cho biên bản
 * mock-agent.
 *
 * Server kiểm file .zip/.rar BẤT ĐỒNG BỘ sau khi xác nhận nộp. Mock phải chờ
 * tới khi không còn dòng nào `pending` (hoặc hết thời gian chờ) rồi mới đọc,
 * nếu không biên bản sẽ ghi lại một trạng thái chưa chốt.
 *
 * Cần tài khoản giảng viên sở hữu phiên thi: đặt qua biến môi trường
 * MOCK_TEACHER_EMAIL và MOCK_TEACHER_PASSWORD, không đưa mật khẩu lên dòng
 * lệnh (để không lọt vào lịch sử shell).
 *
 * Phần thuần (gom kết quả, điều kiện dừng chờ) nhận tham số để test được mà
 * không cần mạng hay đồng hồ thật.
 */

export type ArchiveStatus = 'not_applicable' | 'pending' | 'passed' | 'failed' | 'unreadable';

/** Một dòng từ GET /exam-sessions/:id/submissions, đã rút gọn các trường cần thiết. */
export interface SubmissionCheckItem {
  studentMssv: string;
  requiredDeliverableId: string;
  archiveCheckStatus: ArchiveStatus;
  archiveMissingEntries: string[] | null;
  archiveCheckError: string | null;
}

export interface ArchiveResult {
  status: ArchiveStatus;
  missingEntries: string[];
  error: string | null;
}

export interface ArchiveCheckRun {
  /** False khi không đọc được kết quả (thiếu tài khoản, lỗi đăng nhập, lỗi mạng). */
  enabled: boolean;
  /** Lý do khi không chạy, hoặc khi dừng khi còn dòng pending. */
  reason: string | null;
  waitedMs: number;
  timedOut: boolean;
  items: SubmissionCheckItem[];
}

export function resultKey(studentMssv: string, requiredDeliverableId: string): string {
  return `${studentMssv}|${requiredDeliverableId}`;
}

export function indexArchiveResults(items: SubmissionCheckItem[]): Map<string, ArchiveResult> {
  const index = new Map<string, ArchiveResult>();
  for (const item of items) {
    index.set(resultKey(item.studentMssv, item.requiredDeliverableId), {
      status: item.archiveCheckStatus,
      missingEntries: item.archiveMissingEntries ?? [],
      error: item.archiveCheckError,
    });
  }
  return index;
}

export function countPending(items: SubmissionCheckItem[]): number {
  return items.filter((item) => item.archiveCheckStatus === 'pending').length;
}

export interface WaitOptions {
  fetchItems: () => Promise<SubmissionCheckItem[]>;
  timeoutMs: number;
  intervalMs: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Hỏi server cho tới khi không còn dòng pending, hoặc hết `timeoutMs`.
 * Trả về snapshot cuối cùng, kèm cờ `timedOut` nếu vẫn còn pending.
 */
export async function waitForArchiveResults(options: WaitOptions): Promise<ArchiveCheckRun> {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const startedAt = now();

  for (;;) {
    const items = await options.fetchItems();
    const waitedMs = now() - startedAt;
    const pending = countPending(items);
    if (pending === 0) {
      return { enabled: true, reason: null, waitedMs, timedOut: false, items };
    }
    if (waitedMs >= options.timeoutMs) {
      return {
        enabled: true,
        reason: `Còn ${pending} bài đang chờ kiểm khi hết thời gian chờ ${options.timeoutMs}ms.`,
        waitedMs,
        timedOut: true,
        items,
      };
    }
    await sleep(options.intervalMs);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const ARCHIVE_STATUSES: readonly ArchiveStatus[] = ['not_applicable', 'pending', 'passed', 'failed', 'unreadable'];

/** Bỏ qua dòng hỏng thay vì ném lỗi: một dòng lạ không được làm hỏng cả biên bản. */
export function parseSubmissionItems(body: unknown): SubmissionCheckItem[] {
  if (!isRecord(body) || !Array.isArray(body.items)) {
    throw new Error('Phản hồi GET submissions không có mảng items.');
  }
  const items: SubmissionCheckItem[] = [];
  for (const raw of body.items) {
    if (!isRecord(raw)) continue;
    const status = raw.archiveCheckStatus;
    if (typeof raw.studentMssv !== 'string' || typeof raw.requiredDeliverableId !== 'string') continue;
    if (typeof status !== 'string' || !ARCHIVE_STATUSES.includes(status as ArchiveStatus)) continue;
    items.push({
      studentMssv: raw.studentMssv,
      requiredDeliverableId: raw.requiredDeliverableId,
      archiveCheckStatus: status as ArchiveStatus,
      archiveMissingEntries: Array.isArray(raw.archiveMissingEntries)
        ? raw.archiveMissingEntries.filter((v): v is string => typeof v === 'string')
        : null,
      archiveCheckError: typeof raw.archiveCheckError === 'string' ? raw.archiveCheckError : null,
    });
  }
  return items;
}

export async function loginTeacher(
  baseUrl: string,
  email: string,
  password: string,
  fetchFn: typeof fetch = fetch,
): Promise<string> {
  const response = await fetchFn(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) {
    throw new Error(`đăng nhập giảng viên thất bại (HTTP ${response.status})`);
  }
  const body: unknown = await response.json();
  if (!isRecord(body) || typeof body.accessToken !== 'string') {
    throw new Error('phản hồi đăng nhập không có accessToken');
  }
  return body.accessToken;
}

export async function fetchSessionItems(
  baseUrl: string,
  accessToken: string,
  examSessionId: string,
  fetchFn: typeof fetch = fetch,
): Promise<SubmissionCheckItem[]> {
  const response = await fetchFn(`${baseUrl}/exam-sessions/${examSessionId}/submissions`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    throw new Error(`GET submissions thất bại (HTTP ${response.status})`);
  }
  return parseSubmissionItems(await response.json());
}

export interface ArchiveCheckConfig {
  backendUrl: string;
  examSessionId: string | null;
  email: string | undefined;
  password: string | undefined;
  timeoutMs: number;
  intervalMs?: number;
}

/**
 * Điểm vào duy nhất của mock-agent. Không bao giờ ném lỗi: mọi lý do không
 * kiểm được đều trở thành `enabled: false` kèm `reason`, để biên bản vẫn được ghi.
 */
export async function runArchiveCheck(config: ArchiveCheckConfig, fetchFn: typeof fetch = fetch): Promise<ArchiveCheckRun> {
  const empty = (reason: string): ArchiveCheckRun => ({ enabled: false, reason, waitedMs: 0, timedOut: false, items: [] });

  if (!config.examSessionId) {
    return empty('Không có phiên nào vào được để kiểm nội dung.');
  }
  if (!config.email || !config.password) {
    return empty('Thiếu MOCK_TEACHER_EMAIL hoặc MOCK_TEACHER_PASSWORD, nên không kiểm được nội dung file nén.');
  }

  try {
    const token = await loginTeacher(config.backendUrl, config.email, config.password, fetchFn);
    const run = await waitForArchiveResults({
      fetchItems: () => fetchSessionItems(config.backendUrl, token, config.examSessionId as string, fetchFn),
      timeoutMs: config.timeoutMs,
      intervalMs: config.intervalMs ?? 2000,
    });
    return run;
  } catch (error) {
    return empty(`Không đọc được kết quả kiểm nội dung: ${error instanceof Error ? error.message : String(error)}`);
  }
}
