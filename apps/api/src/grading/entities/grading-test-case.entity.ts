import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** Một ca của một phiên bản gói test. Chỉ thêm. */
@Entity({ name: 'grading_test_case' })
export class GradingTestCaseEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @Column({ name: 'bundle_id', type: 'uuid' })
  bundleId!: string;

  /** Tên ca của hợp đồng sandbox: chữ, số, "_", "-", tối đa 64 ký tự. */
  @Column({ name: 'case_key', type: 'text' })
  caseKey!: string;

  @Column({ name: 'group', type: 'text' })
  group!: string;

  @Column({ type: 'text' })
  input!: string;

  @Column({ name: 'expected_output', type: 'text' })
  expectedOutput!: string;

  /** Câu trong đề mà ca này dựa vào (§2.1) — null với ca giảng viên tự viết. */
  @Column({ name: 'constraint_quote', type: 'text', nullable: true })
  constraintQuote!: string | null;

  @Column({ name: 'auto_dropped_reason', type: 'text', nullable: true })
  autoDroppedReason!: string | null;

  /**
   * Đợt 2: kết quả đối chiếu hai đáp án. NULL = gói cũ hay ca giảng viên tự viết (chưa từng qua đối chiếu).
   * `pending` ở lại trong gói nhưng không được chấm cho tới khi giảng viên chọn.
   */
  @Column({ name: 'cross_check', type: 'text', nullable: true })
  crossCheck!: 'not_checked' | 'agreed' | 'pending' | 'resolved' | null;

  /** Output của đáp án kiểm cho ca `pending`/`resolved`. KHÔNG BAO GIỜ là `expected_output` trừ khi giảng viên chọn nó. */
  @Column({ name: 'check_output', type: 'text', nullable: true })
  checkOutput!: string | null;

  /** Chỉ có khi `crossCheck = 'resolved'`: giảng viên đã chọn gì. */
  @Column({ name: 'resolved_choice', type: 'text', nullable: true })
  resolvedChoice!: 'main' | 'check' | 'typed' | 'dropped' | null;
}
