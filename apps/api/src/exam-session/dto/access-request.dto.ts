import { IsBoolean, IsString, IsUUID, Length, Matches } from 'class-validator';
import { STUDENT_MSSV_REGEX } from './agent-join.dto';

/**
 * Agent -> Server. Phiên và MSSV phải khớp lượt vào thi đã kiểm tra;
 * họ tên do máy chủ tra từ danh mục sinh viên.
 */
export class RequestAccessDto {
  @IsString()
  @Length(1, 20)
  sessionCode!: string;

  @IsString()
  @Matches(STUDENT_MSSV_REGEX, {
    message: 'studentId must be 4-20 letters or digits',
  })
  studentId!: string;

  // Free text the invigilator reads before deciding. Bounded so one student
  // cannot push a wall of text into the pending list.
  @IsString()
  @Length(1, 300)
  reason!: string;
}

/** Duyệt hoặc từ chối. Lớp gốc do máy chủ tự suy từ enrollment / lớp của phiên. */
export class ResolveAccessRequestDto {
  @IsUUID()
  requestId!: string;

  @IsBoolean()
  approve!: boolean;
}
