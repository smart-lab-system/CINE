import { ExamSessionStatus, ExamType } from '../entities/exam-session.entity';
import { DeliverableType } from '../entities/required-deliverable.entity';
import type { DeclaredLanguage } from '../declared-language';
import type { GradingPipeline } from '../../grading/grading-model.types';

export class RequiredDeliverableResponseDto {
  id!: string;
  requiredFilename!: string;
  deliverableType!: DeliverableType;
  /** Null = chưa khai (§14.1) — bài đi đường `one_shot`. Hệ thống không đoán ngôn ngữ từ đuôi file. */
  language!: DeclaredLanguage | null;
  /**
   * Đường chấm của yêu cầu nộp này — BACKEND tính bằng `pipelineFor`, cùng hàm mà `startGrading` dùng để gán
   * `grading_result.pipeline`. Giao diện đọc chứ không tự cài lại luật "code + python/cpp ⇒ điều tra".
   */
  pipeline!: GradingPipeline;
  /**
   * Tên các file phải nằm BÊN TRONG, nếu deliverable này là một file nén và
   * giảng viên đã khai — spec 2026-09-21-archive-content-validation-design.md
   * §8.4. Mảng rỗng = không khai file bên trong, KHÔNG phải "chưa nạp xong".
   */
  entries!: string[];
}

export class ExamSessionResponseDto {
  id!: string;
  name!: string;
  code!: string;
  teacherId!: string;
  classId!: string;
  /**
   * FK catalog phòng — null nếu tạo bằng text hoặc catalog đã xoá (SET NULL).
   */
  roomId!: string | null;
  /**
   * FK catalog học kỳ — null nếu tạo bằng text hoặc catalog đã xoá.
   */
  semesterId!: string | null;
  /**
   * Môn và phòng dạng VĂN BẢN, chụp lúc tạo phiên.
   * Sống cạnh `roomId` / `semesterId` (dual-write); overlap / filter vẫn text.
   */
  courseName!: string;
  roomName!: string;
  examType!: ExamType;
  /** Tên học kỳ chụp lúc tạo phiên — xem ExamSessionEntity.semesterName.
   *  KHÔNG đổi theo khi học kỳ bị đổi tên sau đó. */
  semesterName!: string;
  startTime!: Date;
  endTime!: Date;
  /** Tiết 1-16; null = phiên cũ chưa gắn tiết. */
  startPeriod!: number | null;
  /** Tiết 1-16; null = phiên cũ chưa gắn tiết. */
  endPeriod!: number | null;
  /** Thời gian thi (phút): 45/60/75/90; null = phiên cũ. */
  durationMinutes!: number | null;
  status!: ExamSessionStatus;
  /**
   * Thời điểm phiên rời `collecting`, và ai chốt.
   *
   * `completedBy = null` mang nghĩa CỤ THỂ: **không người nào xác nhận** —
   * lượt quét dự phòng đã đóng nó. Màn hình phiên đọc đúng cặp này để
   * quyết định có hiện dòng "có bài về sau khi BẠN xác nhận" hay không:
   * không có ai để xưng "bạn" thì không có dòng đó (spec §7.3).
   *
   * Với phiên tạo trước 2026-09-11 thì cả hai đều `null` và phải đọc là
   * "không biết", không phải "chưa xác nhận" (spec §9.3).
   */
  completedAt!: Date | null;
  completedBy!: string | null;
  /**
   * Rubric đã ghim cho phiên này, hoặc null nếu phiên không chấm bằng AI.
   *
   * Ghim chứ không tra lại: sửa rubric của môn sau khi phiên này đã tạo
   * KHÔNG được đổi cách chấm phiên này.
   */
  rubricId!: string | null;
  /** Phiên bản của rubric đã ghim — để UI nói "phiên bản N" mà không gọi thêm API. */
  rubricVersion!: number | null;
  /** Gói test đã ghim cho đường điều tra (§14.1) — null nếu chưa ghim. */
  testBundleId!: string | null;
  /** AI Agent tùy chỉnh đã gắn cho phiên chấm (null = dùng mặc định hệ thống). */
  aiAgentId!: string | null;
  /**
   * Thời điểm giảng viên xác nhận đề cương. Null = chưa xác nhận.
   * Chọn file đề hay đáp án mẫu không ghi cột này.
   */
  blueprintConfirmedAt!: Date | null;
  requiredDeliverables!: RequiredDeliverableResponseDto[];
}

// Deliberately leaner than ExamSessionResponseDto — GET /exam-sessions
// (the "Quản lý kỳ thi" list) doesn't need requiredDeliverables per row,
// so the query behind it never fetches them (avoids an N+1 the detail
// view's single-session fetch doesn't have to worry about). courseName/
// roomName are denormalized here (via a single JOIN in the list query) so
// the frontend table doesn't need a second round-trip per row either.
export class ExamSessionListItemDto {
  id!: string;
  name!: string;
  code!: string;
  courseName!: string;
  /** Mã lớp học phần (`class.name`). */
  className!: string;
  /** Mã lớp danh nghĩa, nếu lớp học phần đã gắn. */
  nominalClassCode!: string | null;
  /** Tên phòng chụp lúc tạo phiên. */
  roomName!: string;
  /** Mã phòng trong danh mục. Null khi phiên chỉ có tên phòng gõ tay. */
  roomCode!: string | null;
  /** Bản chụp lúc tạo phiên — nguồn cho bộ lọc kỳ và cho gợi ý ở biểu mẫu. */
  semesterName!: string;
  examType!: ExamType;
  startTime!: Date;
  endTime!: Date;
  /** Tiết 1-16; null = phiên cũ chưa gắn tiết. */
  startPeriod!: number | null;
  /** Tiết 1-16; null = phiên cũ chưa gắn tiết. */
  endPeriod!: number | null;
  /** Thời gian thi (phút): 45/60/75/90; null = phiên cũ. */
  durationMinutes!: number | null;
  status!: ExamSessionStatus;
  /**
   * Đã có dòng `session_roster` (sau POST …/open hoặc thêm tay).
   * UI dùng để ẩn nút sửa lịch / huỷ phiên nháp.
   */
  rosterFrozen!: boolean;
}
