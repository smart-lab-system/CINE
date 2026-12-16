import { EntityManager } from 'typeorm';
import { ExamSessionEntity } from '../exam-session/entities/exam-session.entity';

/** 409 khi giảng viên xác nhận lại một đáp án mẫu mà chính họ đã bác ở bước xác nhận ca chờ của gói test. */
export const RULER_REFUTED_MESSAGE =
  'Đáp án mẫu này đã bị bác khi bạn xác nhận gói test (bạn chọn đáp án của lượt kiểm) nên không xác nhận lại được. ' +
  'Hãy tải đáp án của chính bạn lên, hoặc sinh lại đáp án mới.';

/** `note` của lượt xác nhận ca khi đáp án hiện hành KHÔNG phải đáp án đã sinh gói: độ tin cậy của nó không bị đụng tới. */
export const REFUTE_NOT_CURRENT_NOTE =
  'Đáp án mẫu hiện tại không phải đáp án đã sinh gói này nên độ tin cậy của nó không đổi.';

/**
 * Đáp án mẫu hiện hành đã bị giảng viên bác? Chỉ khi băm đã bác BẰNG băm đáp án hiện hành: đổi đáp án (tải mã riêng, sinh lại, lưu đáp án
 * mới) làm hai băm lệch nhau nên dấu bác tự hết hiệu lực. Cả hai cùng rỗng (đáp án chỉ có ghi chú) KHÔNG phải là "đã bác": so thẳng hai
 * cột trong SQL (`NULL IS DISTINCT FROM NULL` là FALSE) sẽ 409 oan một đáp án chưa từng bị bác.
 */
export function isRefuted(ref: { rulerRefutedSha256?: string | null; modelAnswerSourceSha256?: string | null } | null | undefined): boolean {
  return Boolean(ref?.rulerRefutedSha256) && ref?.rulerRefutedSha256 === ref?.modelAnswerSourceSha256;
}

/**
 * Bác đáp án mẫu đã sinh gói `bundleId`, trong transaction của NGƯỜI GỌI (cùng phiên bản gói mới và khoá giảng viên đã giữ).
 *
 * Gói truy về đáp án đã sinh ra nó qua `grading_test_bundle.source_run_id` → `grading_test_run.source_sha256`. Chỉ khi đáp án HIỆN HÀNH vẫn là
 * đáp án đó (origin `generated` VÀ cùng băm) thì mới hạ về `unverified`, xoá xác nhận thước và ghi băm đã bác. Gói của một lần sinh trước (đáp án
 * đã được sinh lại hay thay), gói không do hệ thống sinh, hay đáp án giảng viên tự tải (dù trùng băm) thì không đổi gì — xác nhận ca vẫn
 * thành công, `note` cho biết đã không đụng tới độ tin cậy.
 */
export async function refuteRuler(
  m: EntityManager,
  session: ExamSessionEntity,
  bundleId: string,
): Promise<{ trustChanged: boolean; note: string | null }> {
  const [lineage] = await m.query(
    `SELECT r.source_sha256 AS run_sha256
       FROM examcollect.grading_test_bundle b
       JOIN examcollect.grading_test_run r ON r.id = b.source_run_id
      WHERE b.id = $1`,
    [bundleId],
  );
  // Khoá hàng đáp án: `confirmRuler` cập nhật cùng hàng này, nên một lần xác nhận đồng thời hoặc thấy dấu bác (rồi 409) hoặc xong trước khi ta đọc.
  const [ref] = await m.query(
    `SELECT model_answer_origin, model_answer_source_sha256 FROM examcollect.grading_reference WHERE exam_session_id = $1 FOR UPDATE`,
    [session.id],
  );
  const runSha256: string | null = lineage?.run_sha256 ?? null;
  if (!runSha256 || ref?.model_answer_origin !== 'generated' || ref.model_answer_source_sha256 !== runSha256) {
    return { trustChanged: false, note: REFUTE_NOT_CURRENT_NOTE };
  }
  await m.query(
    `UPDATE examcollect.grading_reference
        SET ruler_trust = 'unverified', model_answer_unverified = true,
            ruler_confirmed_by = NULL, ruler_confirmed_at = NULL, ruler_refuted_sha256 = $2
      WHERE exam_session_id = $1`,
    [session.id, runSha256],
  );
  return { trustChanged: true, note: null };
}
