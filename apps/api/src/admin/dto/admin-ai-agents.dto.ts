import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export type SpendPeriod = '7d' | '30d' | 'semester';
export type AuditSpendStatus = 'ok' | 'capped' | 'unpriced';
export type AuditSpendSource = 'local' | 'provider';

export class GetAiAgentsOverviewQueryDto {
  @IsOptional()
  @IsIn(['7d', '30d', 'semester'])
  period?: SpendPeriod;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  refresh?: boolean;
}

export class UpdateAiAgentDto {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsString()
  @Length(1, 100)
  primaryModel?: string;

  @IsOptional()
  @IsString()
  @Length(1, 100)
  fallbackModel?: string;
}

export class InvestigationBudgetDto {
  @Type(() => Number)
  @IsInt()
  @Min(1_000)
  @Max(5_000_000)
  maxTokens!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  maxToolCalls!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  maxRounds!: number;

  @Type(() => Number)
  @IsInt()
  @Min(5_000)
  @Max(3_600_000)
  maxWallMs!: number;
}

export class UpdateAiBudgetDto {
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1_000_000)
  monthlyCapUsd!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(100)
  warnPct!: number;

  @IsBoolean()
  autoPause!: boolean;

  @ValidateNested()
  @Type(() => InvestigationBudgetDto)
  investigationBudget!: InvestigationBudgetDto;
}

export class ListAiAuditSpendQueryDto {
  @IsOptional()
  @IsIn(['local', 'provider'])
  source?: AuditSpendSource;

  @IsOptional()
  @IsString()
  @Length(1, 120)
  q?: string;

  @IsOptional()
  @IsString()
  @Length(1, 80)
  agent?: string;

  @IsOptional()
  @IsIn(['ok', 'capped', 'unpriced'])
  status?: AuditSpendStatus;

  @IsOptional()
  @IsISO8601()
  before?: string;

  @IsOptional()
  @IsString()
  @Length(1, 512)
  pageToken?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}
