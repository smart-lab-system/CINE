import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsIn, IsOptional, IsString, Matches, MaxLength, ValidateNested } from 'class-validator';
import { MAX_TYPED_OUTPUT_CHARS } from '../cross-check-types';
import { CASE_KEY_REGEX } from './create-test-bundle.dto';

export const RESOLVE_CHOICES = ['main', 'check', 'typed', 'drop'] as const;

/** Một ca chờ và lựa chọn của giảng viên cho nó. `output` chỉ có nghĩa với `typed`; thiếu thì service trả 400. */
export class ResolutionDto {
  @IsString()
  @Matches(CASE_KEY_REGEX, { message: 'caseKey chỉ gồm chữ, số, "_", "-", tối đa 64 ký tự' })
  caseKey!: string;

  @IsIn(RESOLVE_CHOICES)
  choice!: (typeof RESOLVE_CHOICES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(MAX_TYPED_OUTPUT_CHARS)
  output?: string;
}

/** Xác nhận MỌI ca chờ của một gói trong một lần: một phiên bản mới cho cả lô. */
export class ResolveCasesDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ResolutionDto)
  resolutions!: ResolutionDto[];
}
