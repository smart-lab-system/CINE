import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../shared/base.entity';
import { AccountEntity } from '../../identity/entities/account.entity';
import { ExamSessionEntity } from '../../exam-session/entities/exam-session.entity';
import { ExamMaterialEntity } from '../../exam-session/entities/exam-material.entity';
import { MODEL_ANSWER_ORIGINS, ModelAnswerOrigin } from '../grading-model.types';

/**
 * Đề bài và đáp án mẫu của MỘT phiên thi — ngữ cảnh mà model cần để phán
 * đoán một bài làm lệch rubric.
 *
 * Bảng này tồn tại vì một câu hỏi mà rubric không trả lời được: *"bài này
 * không làm theo hướng rubric mong đợi, nhưng nó có ĐÚNG không?"* Trả lời
 * được câu đó đòi hỏi biết đề hỏi gì và thầy chấm thế nào — hai thứ chưa
 * từng đi vào prompt.
 *
 * ĐÁP ÁN MẪU TUYỆT ĐỐI KHÔNG ĐƯỢC LƯU Ở `exam_material`.
 * `ExamMaterialService.listForAgent()` trả về mọi dòng của bảng đó kèm URL
 * tải ngay khi qua `start_time`, không lọc theo loại — để nhầm chỗ là gửi
 * đáp án về máy cả 40 sinh viên. Khoá storage của nó nằm dưới prefix
 * `grading-reference/`, và không đường code nào ở phía agent ký URL cho
 * prefix ấy.
 *
 * Đề bài thì ngược lại: nó VỐN ĐÃ ở `exam_material` vì sinh viên phải tải
 * được. Bảng này chỉ TRỎ tới nó (`question_material_id`), không chép lại —
 * hai bản sao của cùng một file là cách chúng lệch nhau.
 *
 * Một phiên MỘT bản (`uq_grading_reference_session`), và bản ấy bị ĐÓNG
 * BĂNG khi phiên đã có kết quả chấm: 20 bài đầu chấm có đáp án mẫu, 20 bài
 * sau chấm với đáp án đã sửa, là hai kỳ thi khác nhau đội lốt một. Cùng
 * luật với `setSessionRubric`.
 */
@Entity({ name: 'grading_reference' })
@Index('uq_grading_reference_session', ['examSessionId'], { unique: true })
export class GradingReferenceEntity extends BaseEntity {
  /** Câu của tham chiếu (P1a). */
  @Column({ name: 'problem_id', type: 'uuid', nullable: true })
  problemId!: string | null;

  /** Độ tin cậy của thước (§6.3b): teacher | verified | unverified. Chỉ thêm ở P1a; hành vi chưa đổi. */
  @Column({ name: 'ruler_trust', type: 'varchar', length: 12, nullable: true })
  rulerTrust!: 'teacher' | 'verified' | 'unverified' | null;

  /** Giảng viên xác nhận thước (5.3, §6.3b): ai và khi nào. Rỗng khi chưa xác nhận. Đổi đáp án thì xoá hai cột này. */
  @Column({ name: 'ruler_confirmed_by', type: 'uuid', nullable: true })
  rulerConfirmedBy!: string | null;

  @Column({ name: 'ruler_confirmed_at', type: 'timestamptz', nullable: true })
  rulerConfirmedAt!: Date | null;

  /** Đợt 2: băm của đáp án mẫu mà giảng viên đã BÁC (chọn đáp án kiểm hay tự nhập ở một ca chờ). Đổi đáp án thì xoá. */
  @Column({ name: 'ruler_refuted_sha256', type: 'varchar', length: 64, nullable: true })
  rulerRefutedSha256!: string | null;

  @Column({ name: 'exam_session_id', type: 'uuid' })
  examSessionId!: string;

  @ManyToOne(() => ExamSessionEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'exam_session_id' })
  examSession?: ExamSessionEntity;

  /**
   * File nào trong số đã upload LÀ đề bài.
   *
   * Giảng viên chỉ rõ, hệ thống KHÔNG đoán theo tên file — một phiên có
   * thể có đề + dataset + starter code, và Security rule 9 cấm đúng loại
   * suy đoán này (`GradeExport` cũng bắt chỉ rõ cột dù header ghi "MSSV"
   * rành rành).
   */
  @Column({ name: 'question_material_id', type: 'uuid', nullable: true })
  questionMaterialId!: string | null;

  @ManyToOne(() => ExamMaterialEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'question_material_id' })
  questionMaterial?: ExamMaterialEntity | null;

  /** Dưới prefix `grading-reference/` — không bao giờ qua `listForAgent`. */
  @Column({ name: 'model_answer_storage_key', type: 'text', nullable: true })
  modelAnswerStorageKey!: string | null;

  @Column({ name: 'model_answer_filename', type: 'varchar', length: 255, nullable: true })
  modelAnswerFilename!: string | null;

  /**
   * Gói đáp án mẫu: `file` (một tài liệu), `zip` / `rar` (gói nén đã chuẩn hoá).
   * Null khi chưa có file đáp án (chỉ ghi chú / mã nguồn).
   */
  @Column({ name: 'model_answer_package_kind', type: 'varchar', length: 8, nullable: true })
  modelAnswerPackageKind!: 'file' | 'zip' | 'rar' | null;

  /**
   * Lối vào rẻ nhất cho giảng viên: một câu, không cần file.
   *
   * Nhiều khi thứ cần nói không phải cả trang đáp án mà là một dòng:
   * *"Câu 2 chấp nhận cả cách dùng quy hoạch động, không bắt buộc đệ quy."*
   * Dòng đó đáng giá hơn cả trang đáp án, và nó vào thẳng phần cache.
   */
  @Column({ name: 'model_answer_note', type: 'text', nullable: true })
  modelAnswerNote!: string | null;

  /**
   * `true` = đáp án mẫu đến từ agent soạn đề và CHƯA từng được chạy.
   *
   * Chuẩn để chấm được rút từ đáp án mẫu (spec chấm §2.1). Nếu nó không biên
   * dịch nổi thì chuẩn đó là rác, và mọi bài của phiên bị đo bằng một cái
   * thước bịa — hỏng IM LẶNG, vì bài nào cũng "lệch chuẩn" nên không có tín
   * hiệu nào nói vấn đề nằm ở cái thước. Cột này là thứ duy nhất phân biệt
   * được hai chuyện đó về sau.
   */
  @Column({ name: 'model_answer_unverified', type: 'boolean', default: false })
  modelAnswerUnverified!: boolean;

  /** Ai đưa đáp án mẫu (§14.1). Null khi phiên chưa có đáp án. */
  @Column({ name: 'model_answer_origin', type: 'enum', enum: MODEL_ANSWER_ORIGINS, enumName: 'model_answer_origin', nullable: true })
  modelAnswerOrigin!: ModelAnswerOrigin | null;

  /**
   * LÚC ĐÁP ÁN MẪU ĐƯỢC ĐẶT — khác `updated_at` có chủ đích: `updated_at` cũng
   * đổi khi chỉ chọn lại đề bài. Cột này đổi ở đúng lúc khoá đáp án hoặc ghi
   * chú được gửi lên, cùng nhịp với `modelAnswerOrigin` ở `upsert`.
   */
  @Column({ name: 'model_answer_set_at', type: 'timestamptz', nullable: true })
  modelAnswerSetAt!: Date | null;

  /**
   * MÃ NGUỒN của đáp án mẫu (cpp hoặc python), lưu theo BĂM nội dung:
   * `grading-reference/<sessionId>/source-<sha256>.<cpp|py>` (G2b A2b). Bản cũ không bị ghi đè; cột chỉ trỏ
   * tới bản hiện hành. Đây là mã, không phải output mong đợi, nên không phá nguyên tắc "thước không do LLM viết".
   * Không bao giờ đi qua HTTP DTO hay `listForAgent`.
   */
  @Column({ name: 'model_answer_source_key', type: 'text', nullable: true })
  modelAnswerSourceKey!: string | null;

  @Column({ name: 'model_answer_source_sha256', type: 'varchar', length: 64, nullable: true })
  modelAnswerSourceSha256!: string | null;

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy!: string;

  @ManyToOne(() => AccountEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by' })
  createdByAccount?: AccountEntity;
}
