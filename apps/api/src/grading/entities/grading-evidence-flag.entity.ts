import { Column, Entity } from 'typeorm';
import { BaseEntity } from '../../shared/base.entity';

@Entity({ name: 'grading_evidence_flag' })
export class GradingEvidenceFlagEntity extends BaseEntity {
  @Column({ name: 'exam_session_id', type: 'uuid' })
  examSessionId!: string;

  @Column({ name: 'case_name', type: 'varchar', length: 120 })
  caseName!: string;

  @Column({ name: 'flagged_by', type: 'uuid' })
  flaggedBy!: string;

  @Column({ type: 'text', nullable: true })
  reason!: string | null;
}

export type ReconcileDecisionValue = 'review' | 'kept';

@Entity({ name: 'grading_reconcile_decision' })
export class GradingReconcileDecisionEntity extends BaseEntity {
  @Column({ name: 'exam_session_id', type: 'uuid' })
  examSessionId!: string;

  @Column({ name: 'grading_result_id', type: 'uuid' })
  gradingResultId!: string;

  @Column({ type: 'varchar', length: 16 })
  decision!: ReconcileDecisionValue;

  @Column({ name: 'decided_by', type: 'uuid' })
  decidedBy!: string;

  @Column({ type: 'text', nullable: true })
  note!: string | null;
}
