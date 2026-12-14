import { Column, Entity } from 'typeorm';
import { BaseEntity } from '../../shared/base.entity';

export interface SourceSnapshotFile {
  path: string;
  content: string;
  sha256: string;
}

@Entity({ name: 'grading_source_snapshot' })
export class GradingSourceSnapshotEntity extends BaseEntity {
  @Column({ name: 'grading_result_id', type: 'uuid' })
  gradingResultId!: string;

  @Column({ name: 'grading_attempt_id', type: 'uuid', nullable: true })
  gradingAttemptId!: string | null;

  @Column({ type: 'varchar', length: 32 })
  language!: string;

  @Column({ name: 'compiler_info', type: 'text', nullable: true })
  compilerInfo!: string | null;

  @Column({ type: 'jsonb', default: [] })
  files!: SourceSnapshotFile[];

  @Column({ name: 'source_sha256', type: 'varchar', length: 64 })
  sourceSha256!: string;
}
