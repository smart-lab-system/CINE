import type { DeliverableType } from '../exam-session/entities/required-deliverable.entity';
import type { DeclaredLanguage } from '../exam-session/declared-language';
import type { GradingPipeline } from './grading-model.types';
import type { JavaHarness } from '../sandbox/contract';

/** Ngôn ngữ sandbox chạy được (§3.5). */
export const INVESTIGATOR_LANGUAGES: ReadonlySet<DeclaredLanguage> = new Set<DeclaredLanguage>(['cpp', 'python']);

/**
 * Đường chấm của một bài, gán MỘT lần lúc `startGrading` tạo dòng (§14.1): `investigator` khi bài
 * là `code_project` và khai `cpp`/`python`; mọi trường hợp khác là `one_shot`. Chấm lại giữ nguyên
 * đường (§2.3 luật 8) — trigger vòng đời chặn đổi cột.
 *
 * Java (spec C, D4): đi `investigator` khi và chỉ khi gói test đã ghim của câu có `harness` (bộ chạy gọi hàm).
 * Không có harness (gói cũ, dự án Spring Boot, nhiều lớp) thì `one_shot`, như trước. Harness không có nghĩa với bài
 * tự luận, nên `document` vẫn `one_shot`.
 */
export function pipelineFor(d: {
  deliverableType: DeliverableType;
  language: DeclaredLanguage | null;
  /** Bộ chạy gọi hàm của gói test đã ghim cho câu của bài; null khi không có. */
  bundleHarness?: JavaHarness | null;
}): GradingPipeline {
  if (d.deliverableType !== 'code_project' || d.language === null) return 'one_shot';
  if (d.language === 'java') return d.bundleHarness ? 'investigator' : 'one_shot';
  return INVESTIGATOR_LANGUAGES.has(d.language) ? 'investigator' : 'one_shot';
}
