import { Column, Entity } from 'typeorm';
import { BaseEntity } from '../../shared/base.entity';

export type SandboxCaptureOrigin = 'bundle' | 'ad_hoc';

/**
 * Bản ghi bằng chứng chạy thực trên máy chấm (Worker) — bất biến 100% ở tầng DB
 * (`trg_grading_sandbox_capture_immutable` chặn mọi UPDATE/DELETE).
 */
@Entity({ name: 'grading_sandbox_capture' })
export class GradingSandboxCaptureEntity extends BaseEntity {
  @Column({ name: 'exam_session_id', type: 'uuid' })
  examSessionId!: string;

  @Column({ name: 'grading_result_id', type: 'uuid' })
  gradingResultId!: string;

  @Column({ name: 'grading_attempt_id', type: 'uuid', nullable: true })
  gradingAttemptId!: string | null;

  @Column({ name: 'case_name', type: 'varchar', length: 120 })
  caseName!: string;

  @Column({ type: 'varchar', length: 16, default: 'bundle' })
  origin!: SandboxCaptureOrigin;

  @Column({ name: 'tool_call_id', type: 'varchar', length: 40, nullable: true })
  toolCallId!: string | null;

  @Column({ type: 'varchar', length: 32 })
  status!: string;

  @Column({ name: 'worker_node', type: 'varchar', length: 160 })
  workerNode!: string;

  @Column({ type: 'varchar', length: 32 })
  language!: string;

  @Column({ name: 'compiler_cmd', type: 'text', nullable: true })
  compilerCmd!: string | null;

  @Column({ name: 'run_cmd', type: 'text', nullable: true })
  runCmd!: string | null;

  @Column({ name: 'stdin_text', type: 'text', default: '' })
  stdinText!: string;

  @Column({ name: 'expected_text', type: 'text', nullable: true })
  expectedText!: string | null;

  @Column({ name: 'raw_stdout', type: 'text', default: '' })
  rawStdout!: string;

  @Column({ name: 'raw_stderr', type: 'text', default: '' })
  rawStderr!: string;

  @Column({ name: 'diff_text', type: 'text', nullable: true })
  diffText!: string | null;

  @Column({ name: 'exit_code', type: 'int', nullable: true })
  exitCode!: number | null;

  @Column({ name: 'wall_ms', type: 'int', default: 0 })
  wallMs!: number;

  @Column({ name: 'peak_mem_kb', type: 'int', nullable: true })
  peakMemKb!: number | null;

  @Column({ name: 'captured_at', type: 'timestamptz', default: () => 'now()' })
  capturedAt!: Date;

  @Column({ name: 'console_transcript', type: 'text' })
  consoleTranscript!: string;

  @Column({ name: 'console_png', type: 'bytea', nullable: true })
  consolePng!: Buffer | null;

  @Column({ name: 'integrity_sha256', type: 'varchar', length: 64 })
  integritySha256!: string;

  @Column({ name: 'seal_id', type: 'varchar', length: 80 })
  sealId!: string;
}
