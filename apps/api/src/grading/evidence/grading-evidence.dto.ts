import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class ToggleEvidenceFlagDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  caseName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class ReconcileDecisionDto {
  @IsIn(['review', 'kept'])
  decision!: 'review' | 'kept';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class EvidencePlaygroundRunDto {
  @IsString()
  @MaxLength(65_536)
  stdin!: string;

  @IsOptional()
  @IsString()
  @MaxLength(65_536)
  expected?: string;
}
