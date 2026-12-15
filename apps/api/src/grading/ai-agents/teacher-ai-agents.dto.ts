import { Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import {
  TEACHER_AGENT_ALLOWED_TOOLS,
  type TeacherAgentDeliverableType,
  type TeacherAgentPipeline,
  type TeacherAgentTool,
} from '../entities/teacher-ai-agent.entity';
import { GRADING_SKILL_IDS, type GradingSkillId } from './grading-skills';

export type TeacherAgentScopeFilter = 'all' | 'custom' | 'system';

export class TeacherAgentBudgetDto {
  @Type(() => Number)
  @IsInt()
  @Min(1_000)
  @Max(10_000_000)
  maxTokens!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  maxRounds!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(200)
  maxToolCalls!: number;

  @Type(() => Number)
  @IsInt()
  @Min(10)
  @Max(3_600)
  maxWallSec!: number;
}

export class ListTeacherAiAgentsQueryDto {
  @IsOptional()
  @IsIn(['all', 'custom', 'system'])
  scope?: TeacherAgentScopeFilter;

  @IsOptional()
  @IsIn(['all', 'investigator', 'advocate', 'one_shot'])
  pipeline?: 'all' | TeacherAgentPipeline;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;
}

export class CreateTeacherAiAgentDto {
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  slug?: string;

  @IsString()
  @MinLength(4)
  @MaxLength(300)
  role!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  courseName?: string | null;

  @IsIn(['code_project', 'document', 'mixed'])
  deliverableType!: TeacherAgentDeliverableType;

  @IsIn(['investigator', 'advocate', 'one_shot'])
  pipeline!: TeacherAgentPipeline;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  primaryModel!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  fallbackModel?: string | null;

  @IsString()
  @MinLength(10)
  @MaxLength(12_000)
  systemPrompt!: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.5)
  @Max(0.99)
  confidenceThreshold!: number;

  @IsArray()
  @ArrayUnique()
  @IsIn(TEACHER_AGENT_ALLOWED_TOOLS, { each: true })
  tools!: TeacherAgentTool[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(GRADING_SKILL_IDS, { each: true })
  skills?: GradingSkillId[];

  @ValidateNested()
  @Type(() => TeacherAgentBudgetDto)
  budget!: TeacherAgentBudgetDto;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  clonedFromId?: string | null;
}

export class UpdateTeacherAiAgentDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  slug?: string;

  @IsOptional()
  @IsString()
  @MinLength(4)
  @MaxLength(300)
  role?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  courseName?: string | null;

  @IsOptional()
  @IsIn(['code_project', 'document', 'mixed'])
  deliverableType?: TeacherAgentDeliverableType;

  @IsOptional()
  @IsIn(['investigator', 'advocate', 'one_shot'])
  pipeline?: TeacherAgentPipeline;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  primaryModel?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  fallbackModel?: string | null;

  @IsOptional()
  @IsString()
  @MinLength(10)
  @MaxLength(12_000)
  systemPrompt?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.5)
  @Max(0.99)
  confidenceThreshold?: number;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(TEACHER_AGENT_ALLOWED_TOOLS, { each: true })
  tools?: TeacherAgentTool[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(GRADING_SKILL_IDS, { each: true })
  skills?: GradingSkillId[];

  @IsOptional()
  @ValidateNested()
  @Type(() => TeacherAgentBudgetDto)
  budget?: TeacherAgentBudgetDto;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

export class DryRunTeacherAiAgentDto {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  name?: string;

  @IsIn(['investigator', 'advocate', 'one_shot'])
  pipeline!: TeacherAgentPipeline;

  @IsIn(['code_project', 'document', 'mixed'])
  deliverableType!: TeacherAgentDeliverableType;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  primaryModel!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  fallbackModel?: string | null;

  @IsString()
  @MaxLength(12_000)
  systemPrompt!: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.5)
  @Max(0.99)
  confidenceThreshold!: number;

  @IsArray()
  @ArrayUnique()
  @IsIn(TEACHER_AGENT_ALLOWED_TOOLS, { each: true })
  tools!: TeacherAgentTool[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(GRADING_SKILL_IDS, { each: true })
  skills?: GradingSkillId[];

  @ValidateNested()
  @Type(() => TeacherAgentBudgetDto)
  budget!: TeacherAgentBudgetDto;
}

export class SetSessionAiAgentDto {
  @IsOptional()
  @IsUUID()
  aiAgentId!: string | null;
}
