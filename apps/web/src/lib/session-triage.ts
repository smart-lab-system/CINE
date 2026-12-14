import type { GradingResult, GradingSessionSummary, ResultDetail, ResultTriage } from './api/grading';
import { formatVnPoints } from './format';
import { caseFlagLabel } from './grading-vocab';

/**
 * Bảy trạng thái hiển thị của một bài trong phiên (spec §3.3) - suy từ `status` và `ungradableReason`, vì
 * không trường nào nói thẳng: "cần bạn xem" và "không chấm được" đều là `flagged_for_review` (§4.4).
 *
 * Toàn bộ file là hàm thuần, không chạm DOM hay mạng: một phép phân loại sai không làm đỏ test nào khác, nó
 * chỉ đưa bài vào nhầm ô và giảng viên tin con số.
 */
export type SessionState = 'needsYou' | 'audit' | 'ungradable' | 'grading' | 'auto' | 'reviewed' | 'finalised';

/** Việc cần làm trước, việc đã xong sau - "cần bạn và kiểm mẫu trước, tự quyết sau". */
export const STATE_ORDER: SessionState[] = ['needsYou', 'audit', 'ungradable', 'grading', 'auto', 'reviewed', 'finalised'];

export const STATE_LABEL: Record<SessionState, string> = {
  needsYou: 'Cần bạn xem',
  audit: 'Kiểm mẫu',
  ungradable: 'Không chấm được',
  grading: 'Đang chấm',
  auto: 'AI tự chốt',
  reviewed: 'Đã duyệt',
  finalised: 'Đã chốt',
};

export function stateOf(result: Pick<GradingResult, 'status' | 'ungradableReason'>): SessionState {
  switch (result.status) {
    case 'auto_approved':
      return 'auto';
    case 'audit_pending':
      return 'audit';
    case 'teacher_reviewed':
      return 'reviewed';
    case 'finalized':
    case 'exported':
      return 'finalised';
    case 'flagged_for_review':
      return result.ungradableReason !== null ? 'ungradable' : 'needsYou';
    case 'ai_grading':
    case 'ai_graded':
      return 'grading';
    default:
      // Mọi giá trị thêm về sau: vẫn HIỆN và vẫn CHẶN chốt - cái giá của việc giấu một bài lớn hơn hẳn việc xếp
      // nó nhầm nhóm.
      return 'grading';
  }
}

export function countStates(results: GradingResult[]): Record<SessionState, number> {
  const counts = Object.fromEntries(STATE_ORDER.map((s) => [s, 0])) as Record<SessionState, number>;
  for (const r of results) counts[stateOf(r)] += 1;
  return counts;
}

/**
 * Bảy con số của một phiên, từ bảng tóm tắt của server - cùng phép phân loại với `stateOf`, đếm theo
 * số lượng thay vì theo từng bài. Hai bản phải khớp nhau: bài test đối chiếu chúng trên mọi trạng thái.
 * Trạng thái lạ rơi vào `grading` (giống nhánh mặc định của `stateOf`): giấu một bài đắt hơn xếp nhầm nhóm.
 */
export function countsFromSummary(
  summary: Pick<GradingSessionSummary, 'byStatus' | 'ungradable'>,
): Record<SessionState, number> {
  const counts = Object.fromEntries(STATE_ORDER.map((s) => [s, 0])) as Record<SessionState, number>;
  for (const [status, n] of Object.entries(summary.byStatus)) {
    switch (status) {
      case 'auto_approved':
        counts.auto += n;
        break;
      case 'audit_pending':
        counts.audit += n;
        break;
      case 'teacher_reviewed':
        counts.reviewed += n;
        break;
      case 'finalized':
      case 'exported':
        counts.finalised += n;
        break;
      case 'flagged_for_review': {
        const stopped = Math.min(summary.ungradable, n);
        counts.ungradable += stopped;
        counts.needsYou += n - stopped;
        break;
      }
      default:
        counts.grading += n;
    }
  }
  return counts;
}

/** Theo trạng thái rồi theo MSSV (so như số). Không đổi mảng đầu vào. */
export function sortByState(results: GradingResult[]): GradingResult[] {
  return [...results].sort(
    (a, b) =>
      STATE_ORDER.indexOf(stateOf(a)) - STATE_ORDER.indexOf(stateOf(b)) ||
      a.studentMssv.localeCompare(b.studentMssv, 'vi', { numeric: true }),
  );
}

export type ScoreTag = 'tạm tính' | 'chấm thủ công' | 'đã chốt' | 'chưa có điểm' | 'chờ nhận xét của bạn';

/**
 * Ô điểm. MỌI điểm đọc từ `currentScore` (§14.2) - không `aiTotalScore`, không `finalScore`. `null` là "-",
 * không bao giờ 0: "chưa có điểm" và "điểm 0" là hai chuyện khác nhau.
 */
export function scoreCell(result: Pick<GradingResult, 'currentScore' | 'currentScoreSource'>, state: SessionState): { text: string; tag: ScoreTag } {
  // Bài kiểm mẫu chưa kiểm: điểm hệ thống bị ẩn tới khi giảng viên ghi nhận xét (parent spec §8.1 luật 2). API đã bỏ
  // điểm khỏi payload - dòng này là khoá thứ hai, để một cache cũ hay một lỗi sau này cũng không lộ con số.
  if (state === 'audit') return { text: 'ẩn', tag: 'chờ nhận xét của bạn' };
  const score = result.currentScore ?? null;
  if (score === null) return { text: '-', tag: 'chưa có điểm' };
  const text = formatVnPoints(score);
  if (state === 'finalised') return { text, tag: 'đã chốt' };
  if (result.currentScoreSource === 'manual') return { text, tag: 'chấm thủ công' };
  return { text, tag: 'tạm tính' };
}

/** Đúng tập mà `BLOCKS_FINALIZE` của server chặn (lifecycle/grading-transitions.ts). */
export function blockers(results: GradingResult[]) {
  const c = countStates(results);
  return {
    needsYou: c.needsYou,
    audit: c.audit,
    ungradable: c.ungradable,
    grading: c.grading,
    remaining: c.needsYou + c.audit + c.ungradable + c.grading,
  };
}

/** Hai con số của hộp xác nhận chốt (T-UI-16): cộng lại bằng số bài khi không còn gì chặn. */
export function finalizeCounts(results: GradingResult[]) {
  const c = countStates(results);
  return { acceptedUnopened: c.auto, reviewed: c.reviewed, alreadyFinal: c.finalised };
}

/** Gói nộp nén - form hub chỉ nhận `.zip`/`.rar`. */
const ARCHIVE_FILENAME = /\.(zip|rar)$/i;

/**
 * Bài code chấm bằng đọc mã, không chạy (spec T-UI-19): đường `one_shot` cho
 * `code_project`, HOẶC gói `.zip`/`.rar` khai nhầm `document` (mặc định form)
 * mà bước chấm vẫn trích mã nguồn - cần layout `<pre>` giữ thụt lề.
 */
export function isReadingCode(
  result: Pick<GradingResult, 'pipeline' | 'deliverableType' | 'requiredFilename'>,
): boolean {
  if (result.pipeline !== 'one_shot') return false;
  if (result.deliverableType === 'code_project') return true;
  if (result.deliverableType !== 'document') return false;
  const name = result.requiredFilename?.trim() ?? '';
  return ARCHIVE_FILENAME.test(name);
}

const distinct = (flags: { ruleKey: string; code: string }[], code: string) =>
  new Set(flags.filter((f) => f.code === code).map((f) => f.ruleKey)).size;

export function errorCounts(
  triage: ResultTriage | null | undefined,
): { counted: number; unpriced: number; refuted: number; unverified: number } | null {
  if (!triage) return null;
  return {
    counted: triage.counts.counted,
    unpriced: triage.counts.unpriced,
    refuted: triage.counts.refuted,
    unverified: distinct(triage.errorFlags, 'unverified'),
  };
}

/**
 * "Vì sao cần bạn" - MỘT câu, ghép từ `triage` mà danh sách đã mang sẵn. `null` = chưa biết; màn hình chỉ đường mở
 * hồ sơ, không đoán.
 */
export function reasonOf(
  result: GradingResult,
  opts?: { manualCourse?: boolean },
): string | null {
  const state = stateOf(result);
  if (state === 'ungradable') return result.ungradableReason;
  if (state === 'audit') return 'Kiểm mẫu ngẫu nhiên - ghi nhận xét của bạn trước, điểm hệ thống hiện sau.';
  if (state !== 'needsYou') return null;
  if (opts?.manualCourse) return 'Bài chấm thủ công';
  if (result.pipeline === 'one_shot') {
    return isReadingCode(result) ? 'Bài code chấm bằng đọc mã - luôn do bạn duyệt' : 'Bài tự luận - luôn do bạn duyệt';
  }

  const triage = result.triage;
  if (!triage) return null;

  const parts: string[] = triage.caseFlags.map((f) => caseFlagLabel(f.code, f.detail));
  const unpriced = distinct(triage.errorFlags, 'unpriced');
  if (unpriced > 0) parts.push(`${unpriced} luật chưa có giá`);
  const unverified = distinct(triage.errorFlags, 'unverified');
  if (unverified > 0) parts.push(`${unverified} lỗi chưa kiểm được`);
  const refuted = distinct(triage.errorFlags, 'refuted');
  if (refuted > 0) parts.push(`${refuted} lỗi bị bác bỏ`);

  return parts.length > 0 ? parts.join(' · ') : 'Hồ sơ không nêu lý do cụ thể - mở hồ sơ để xem.';
}

/**
 * Dòng nhắc đòn bẩy (spec §3.3): "W trong T bài cần xem đang chờ bạn đặt giá cho R luật".
 *
 * KHÔNG nói gì (`null`) chừng nào còn một bài đường điều tra chưa có `triage` - một lời khẳng định dựng trên dữ liệu
 * thiếu là lời khẳng định sai. Bài tự luận tính vào T nhưng không bao giờ "chờ giá" (nó luôn do người duyệt).
 *
 * "Chờ giá" ở đây nghĩa là: lý do DUY NHẤT đang hiện ra là giá. Nó KHÔNG hứa rằng đặt giá là đủ - `decide()` giấu cờ
 * `low_confidence` khi còn cờ khác (decide.ts:188), nên sau khi đặt giá, lý do đó có thể lộ ra (đã kiểm trên API
 * thật). Lời hiển thị vì vậy nói "đang chờ", không nói "chỉ chờ".
 *
 * Bài rubric theo câu hỏi (`triage.qs`, spec B) không dùng bảng lỗi nên cũng không bao giờ "chờ giá": như bài tự luận,
 * nó tính vào T và bị bỏ qua khi đếm W.
 */
export function leverageOf(needsYou: GradingResult[]): { waiting: number; total: number; ruleKeys: string[] } | null {
  const investigators = needsYou.filter((r) => r.pipeline !== 'one_shot' && r.triage?.qs !== true);
  if (investigators.some((r) => !r.triage)) return null;

  const ruleKeys = new Set<string>();
  let waiting = 0;
  for (const r of investigators) {
    const triage = r.triage;
    if (!triage) continue;
    const unpriced = triage.errorFlags.filter((f) => f.code === 'unpriced');
    const onlyPrices =
      unpriced.length > 0 && triage.caseFlags.length === 0 && triage.errorFlags.every((f) => f.code === 'unpriced');
    if (!onlyPrices) continue;
    waiting += 1;
    for (const f of unpriced) ruleKeys.add(f.ruleKey);
  }
  return waiting > 0 ? { waiting, total: needsYou.length, ruleKeys: [...ruleKeys].sort() } : null;
}
