import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../shared/base.entity';
import { AccountEntity } from '../../identity/entities/account.entity';
import type { GradingSkillId } from '../ai-agents/grading-skills';

export type TeacherAgentDeliverableType = 'code_project' | 'document' | 'mixed';
export type TeacherAgentPipeline = 'investigator' | 'advocate' | 'one_shot';
export type TeacherAgentTool = 'sandbox_exec' | 'read_files' | 'static_lint' | 'rubric_check';

export const TEACHER_AGENT_ALLOWED_TOOLS: readonly TeacherAgentTool[] = [
  'sandbox_exec',
  'read_files',
  'static_lint',
  'rubric_check',
] as const;

/**
 * AI Agent tùy chỉnh do giảng viên tạo để chấm bài theo đặc thù môn học/rubric.
 *
 * Dùng hard-delete chuẩn của schema (`ON DELETE RESTRICT` từ `exam_session.ai_agent_id`)
 * để không thể xoá agent đang gắn vào phiên thi.
 */
@Entity({ name: 'teacher_ai_agent' })
@Index('uq_teacher_ai_agent_owner_slug', ['ownerId', 'slug'], { unique: true })
@Index('idx_teacher_ai_agent_owner_enabled', ['ownerId', 'enabled'])
@Check(
  'ck_teacher_ai_agent_pipeline',
  "pipeline IN ('investigator', 'advocate', 'one_shot')",
)
@Check(
  'ck_teacher_ai_agent_deliverable_type',
  "deliverable_type IN ('code_project', 'document', 'mixed')",
)
@Check(
  'ck_teacher_ai_agent_confidence',
  'confidence_threshold >= 0.500 AND confidence_threshold <= 0.990',
)
export class TeacherAiAgentEntity extends BaseEntity {
  @Column({ name: 'owner_id', type: 'uuid' })
  ownerId!: string;

  @ManyToOne(() => AccountEntity, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'owner_id' })
  owner!: AccountEntity;

  @Column({ name: 'slug', type: 'varchar', length: 80 })
  slug!: string;

  @Column({ name: 'name', type: 'varchar', length: 160 })
  name!: string;

  @Column({ name: 'role', type: 'varchar', length: 300 })
  role!: string;

  /** NULL = áp dụng cho mọi học phần của giảng viên. */
  @Column({ name: 'course_name', type: 'varchar', length: 200, nullable: true })
  courseName!: string | null;

  @Column({ name: 'deliverable_type', type: 'varchar', length: 32, default: 'code_project' })
  deliverableType!: TeacherAgentDeliverableType;

  @Column({ name: 'pipeline', type: 'varchar', length: 32, default: 'investigator' })
  pipeline!: TeacherAgentPipeline;

  @Column({ name: 'primary_model', type: 'varchar', length: 120 })
  primaryModel!: string;

  @Column({ name: 'fallback_model', type: 'varchar', length: 120, nullable: true })
  fallbackModel!: string | null;

  @Column({ name: 'system_prompt', type: 'text' })
  systemPrompt!: string;

  @Column({
    name: 'confidence_threshold',
    type: 'numeric',
    precision: 4,
    scale: 3,
    default: '0.850',
  })
  confidenceThreshold!: string;

  @Column({ name: 'tools', type: 'jsonb', default: () => "'[]'::jsonb" })
  tools!: TeacherAgentTool[];

  @Column({ name: 'skills', type: 'text', array: true, default: () => "'{}'" })
  skills!: GradingSkillId[];

  @Column({ name: 'max_tokens', type: 'int', default: 100000 })
  maxTokens!: number;

  @Column({ name: 'max_rounds', type: 'int', default: 10 })
  maxRounds!: number;

  @Column({ name: 'max_tool_calls', type: 'int', default: 15 })
  maxToolCalls!: number;

  @Column({ name: 'max_wall_sec', type: 'int', default: 180 })
  maxWallSec!: number;

  @Column({ name: 'enabled', type: 'boolean', default: true })
  enabled!: boolean;

  /** ID của system agent (`sys-investigator`...) hoặc custom agent gốc nếu được nhân bản. */
  @Column({ name: 'cloned_from_id', type: 'varchar', length: 80, nullable: true })
  clonedFromId!: string | null;
}
