import { ArrayMaxSize, ArrayMinSize, IsArray, IsString, IsUUID, Length } from 'class-validator';

/** Trần số deliverable một lượt hỏi được phép mang theo. */
export const ARCHIVE_STATUS_MAX_DELIVERABLES = 50;

/**
 * Payload của `submission:archive-status`. Như các DTO khác, `examSessionId`
 * và `studentId` chỉ được kiểm hình dạng; gateway tin identity đã join, không
 * tin payload.
 */
export class ArchiveStatusDto {
  @IsUUID()
  examSessionId!: string;

  @IsString()
  @Length(1, 20)
  studentId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(ARCHIVE_STATUS_MAX_DELIVERABLES)
  @IsUUID('all', { each: true })
  requiredDeliverableIds!: string[];
}
