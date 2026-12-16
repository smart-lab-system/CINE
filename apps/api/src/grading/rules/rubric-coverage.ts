import type { RubricGroupIntent } from './rubric-group-intents';

/** Trạng thái đối chiếu hai đáp án của một ca (đợt 2); đợt 1 chưa có nên ca không mang trạng thái nào. */
export type CoverageState = 'not_checked' | 'agreed' | 'pending' | 'resolved';

export interface CoverageCase {
  group: string;
  /** Hệ thống đã tự bỏ ca này (`auto_dropped_reason` khác null): nó không đo được gì nên không tính. */
  autoDropped: boolean;
  /** Vắng hoặc null nghĩa là "không áp dụng": không vào cột nào. */
  crossCheck?: CoverageState | null;
}

export interface RubricCoverageEntry {
  group: string;
  ruleKeys: string[];
  caseCount: number;
  /** Ca đã đối chiếu xong: `agreed` và `resolved`. */
  agreedCount: number;
  pendingCount: number;
  notCheckedCount: number;
}

/**
 * Với mỗi nhóm của rubric: gói có bao nhiêu ca ở nhóm đó. Nhóm 0 ca nghĩa là luật của nhóm KHÔNG đo được (nhóm
 * vắng trong gói được chấm là "chưa đo", không trừ điểm, không gắn cờ). Thứ tự theo `intents`; so nhóm bằng chuỗi chính xác.
 */
export function computeRubricCoverage(intents: RubricGroupIntent[], cases: CoverageCase[]): RubricCoverageEntry[] {
  return intents.map((intent) => {
    const mine = cases.filter((c) => !c.autoDropped && c.group === intent.group);
    return {
      group: intent.group,
      ruleKeys: [...intent.ruleKeys],
      caseCount: mine.length,
      agreedCount: mine.filter((c) => c.crossCheck === 'agreed' || c.crossCheck === 'resolved').length,
      pendingCount: mine.filter((c) => c.crossCheck === 'pending').length,
      notCheckedCount: mine.filter((c) => c.crossCheck === 'not_checked').length,
    };
  });
}
