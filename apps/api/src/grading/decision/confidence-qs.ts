import type { QsEvidenceKind } from '../qs/investigation-types';
import { capOf } from './confidence';
import type { VerdictSource } from './types';

/**
 * Nguồn của một bước theo loại bằng chứng do CODE suy ra (spec B §5.4), cùng cách `diagnose.ts` phân biệt nguồn lỗi:
 * có lời gọi `run`/`run_tests` (`executed`) là `llm_with_tools`; còn lại là `llm_only`. `none` mà vẫn có điểm chỉ xảy
 * ra khi hồ sơ lệch sàn bằng chứng: không được tin hơn `static`.
 */
function sourceOf(kind: QsEvidenceKind): VerdictSource {
  return kind === 'executed' ? 'llm_with_tools' : 'llm_only';
}

/**
 * Độ tin cậy HIỂN THỊ của điểm rubric theo câu hỏi (spec B §5.6): trung bình có trọng số theo ĐIỂM ĐẠT của trần
 * nguồn từng bước (`capOf`): `executed` → 0,8, `static` → min(0,5, trần bậc model). Bước đạt 0 điểm không có trọng
 * số. Tổng điểm đạt bằng 0 → `null`: không có điểm nào để tin hay ngờ. Không dùng để chặn hay cho qua ở bản đầu (D5).
 */
export function qsConfidence(
  steps: { earnedHundredths: number; evidenceKind: QsEvidenceKind }[],
  opts: { modelCeiling: number },
): number | null {
  const counted = steps.filter((s) => s.earnedHundredths > 0);
  const weight = counted.reduce((sum, s) => sum + s.earnedHundredths, 0);
  if (weight === 0) return null;
  return (
    counted.reduce((sum, s) => sum + capOf(sourceOf(s.evidenceKind), opts.modelCeiling) * s.earnedHundredths, 0) /
    weight
  );
}
