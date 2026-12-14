import type { CaseLensNote } from '../investigator/challenge';
import type { StepVerdict } from './qs.types';

/**
 * Kiểu hồ sơ điều tra của rubric theo câu hỏi (QS). Đây là nơi DUY NHẤT định nghĩa các kiểu này:
 * bộ đọc, bộ dựng hồ sơ, bộ quyết định và giao diện đều import từ đây.
 * Không import typeorm / nest; chỉ `import type` để không tạo vòng.
 */

/** Loại bằng chứng của một bước — do CODE suy ra từ các lời gọi được dẫn, không do model khai. */
export type QsEvidenceKind = 'executed' | 'static' | 'none';

export type QsStepRejectReason = 'unknown_step' | 'fabricated_tool_call' | 'no_valid_tool_call';

export type QsApproachRejectReason = 'unknown_approach' | 'duplicate_approach' | 'extra_approach';

export interface QsStepRecord {
  stepKey: string;
  /** Sau sàn bằng chứng: bước bị từ chối là 'not_met'. */
  verdict: StepVerdict;
  /** Điều agent khẳng định, giữ để giao diện nói "agent nói đạt, bị từ chối". */
  claimedVerdict: StepVerdict;
  /** Đã lọc còn lời gọi 'ok'. */
  toolCallIds: string[];
  /** Do CODE suy ra. */
  evidenceKind: QsEvidenceKind;
  note: string | null;
  rejected?: QsStepRejectReason;
}

export interface QsApproachRecord {
  approachKey: string;
  steps: QsStepRecord[];
}

export interface QsStepChallenge {
  approachKey: string;
  stepKey: string;
  status: 'confirmed' | 'refuted' | 'unverified';
  toolCallIds: string[];
  reason?: string;
}

export interface QsStoredChallenge {
  perStep: QsStepChallenge[];
  caseNotes: CaseLensNote[];
}

export interface QsInvestigation {
  version: 1;
  /** Tối đa hai, theo thứ tự agent nêu. */
  approaches: QsApproachRecord[];
  selectionReason: string | null;
  rejectedApproaches: { approachKey: string; reason: QsApproachRejectReason }[];
  rejectedSteps: { approachKey: string; stepKey: string; reason: QsStepRejectReason }[];
  challenge: QsStoredChallenge | null;
}

export interface QsBreakdownStep {
  stepKey: string;
  description: string;
  maxHundredths: number;
  earnedHundredths: number;
  verdict: StepVerdict;
  claimedVerdict: StepVerdict | null;
  mentioned: boolean;
  evidenceKind: QsEvidenceKind;
  toolCallIds: string[];
  rejected?: QsStepRejectReason;
  challenge?: QsStepChallenge['status'];
}

export interface QsBreakdown {
  selectedApproachKey: string;
  selectionSource: 'code_highest_earned' | 'code_tie_sort_order';
  approachMaxHundredths: number;
  scaleMaxHundredths: number;
  earnedHundredths: number;
  /** Bằng scaleMaxHundredths (K1). */
  problemPointsHundredths: number;
  candidates: { approachKey: string; earnedHundredths: number; approachMaxHundredths: number }[];
  perStep: QsBreakdownStep[];
}
