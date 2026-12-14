import type { InvestigationResult } from '../investigator/types';
import type { StoredChallenge } from '../investigator/challenge';
import type { QsInvestigation } from '../qs/investigation-types';

/**
 * Hợp đồng của cột `grading_attempt.investigation` với đường `investigator` — 3d ghi, 3c đọc.
 * Đổi hình dạng là một migration DỮ LIỆU: lượt chấm bất biến, nên hồ sơ cũ sống mãi ở phiên bản
 * cũ. `rulesSeen` và `modelCeiling` đi kèm vì lượt tính lại (bậc 1, 2) gọi lại `decide()` trên hồ
 * sơ đã lưu, và hai thứ đó không suy lại được sau này.
 */
export interface StoredInvestigation {
  version: 1;
  result: InvestigationResult;
  /** Phần bảng lỗi model ĐÃ ĐƯỢC XEM lúc điều tra (review I3 của 3a) — sau phép truy hồi §2.1. */
  rulesSeen: { ruleKey: string; checkedBy: 'machine' | 'model' }[];
  /**
   * TOÀN BỘ bảng lỗi đang dùng của giảng viên lúc cuộc điều tra BẮT ĐẦU — không phụ thuộc phép truy
   * hồi (§2.1 cắt còn ~5 luật khi bảng lớn), nên `rulesSeen ⊆ ruleTable`. Luật lời của CHÍNH bài này
   * đọc từ đây: một luật lời "có" với bài khi nó nằm trong bảng lúc bài đó bắt đầu, dù model có được
   * xem nó hay không (review 3c I1). Không đọc bài khác của phiên.
   */
  ruleTable: { ruleKey: string; checkedBy: 'machine' | 'model' }[];
  /** Trần thấp nhất của các bậc model đã trả lời (§4.2). */
  modelCeiling: number;
  /** Bước 6 (§6) — `null`/vắng mặt cho hồ sơ chấm TRƯỚC bước 6 và cho pipeline one_shot. */
  challenge?: StoredChallenge | null;
  /**
   * Hồ sơ từng bước của đường điều tra rubric theo câu hỏi (spec B §5.8): cách giải đã xác minh, bước, phản biện
   * theo bước. Vắng mặt ở hồ sơ rubric chung và hồ sơ cũ; `decideQs` coi vắng mặt là thiếu dữ liệu bước
   * (ungradable). `readStoredInvestigation` kiểm khuôn của nó.
   */
  qs?: QsInvestigation;
}

const isObject = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x);

/**
 * Khuôn của khối `qs` đủ để `decideQs`/`scoreQsInvestigation` duyệt mà không văng `TypeError` (review task 3, mục c):
 * phiên bản 1, mảng cách giải (mỗi cách có khoá và mảng bước), hai danh sách bị từ chối là mảng, phản biện là `null`
 * hoặc đối tượng có `perStep` và `caseNotes` là mảng. Không kiểm từng bước: bản ghi bước do sàn bằng chứng dựng.
 */
function isQsInvestigation(x: unknown): x is QsInvestigation {
  if (!isObject(x)) return false;
  const challenge = x.challenge;
  return (
    x.version === 1 &&
    Array.isArray(x.approaches) &&
    x.approaches.every((a) => isObject(a) && typeof a.approachKey === 'string' && Array.isArray(a.steps)) &&
    Array.isArray(x.rejectedApproaches) &&
    Array.isArray(x.rejectedSteps) &&
    (challenge === null || (isObject(challenge) && Array.isArray(challenge.perStep) && Array.isArray(challenge.caseNotes)))
  );
}

export function readStoredInvestigation(json: unknown): StoredInvestigation {
  const o = json as Partial<StoredInvestigation> | null;
  const ok =
    o !== null &&
    typeof o === 'object' &&
    o.version === 1 &&
    o.result !== null &&
    typeof o.result === 'object' &&
    (o.result.kind === 'verdict' || o.result.kind === 'ungradable') &&
    Array.isArray(o.rulesSeen) &&
    Array.isArray(o.ruleTable) &&
    typeof o.modelCeiling === 'number';
  if (!ok) throw new Error('hồ sơ lượt chấm không đúng khuôn StoredInvestigation v1');
  // Khối `qs` (spec B, task 8): vắng mặt — hồ sơ rubric chung và hồ sơ cũ — thì đọc nguyên như trước. JSON `null` coi
  // như vắng mặt (kiểu không có null; `decideQs` ra ungradable "thiếu dữ liệu bước", không ném). Có mà sai khuôn → ném.
  const qs: unknown = (o as { qs?: unknown }).qs;
  if (qs === undefined) return o as StoredInvestigation;
  if (qs === null) {
    const copy: Partial<StoredInvestigation> & { qs?: unknown } = { ...o };
    delete copy.qs;
    return copy as StoredInvestigation;
  }
  if (!isQsInvestigation(qs)) throw new Error('hồ sơ lượt chấm không đúng khuôn StoredInvestigation v1 (khối qs)');
  return o as StoredInvestigation;
}
