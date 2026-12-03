import { ANSWER_SOURCE_EXTENSIONS } from './dto/answer-source.dto';

/** Các đuôi dựng thành một nhóm regex, lấy từ MỘT danh sách để thêm ngôn ngữ chỉ sửa một chỗ. */
const EXTENSION_GROUP = `(${ANSWER_SOURCE_EXTENSIONS.join('|')})`;
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/**
 * Khoá tạm `pending-<uuid>.<đuôi>` của đúng phiên. Nhóm 1 là đuôi. Khoá của phiên khác hay uuid sai khuôn thì không khớp.
 */
export function pendingKeyPattern(sessionId: string): RegExp {
  return new RegExp(`^grading-reference/${sessionId}/pending-${UUID}\\.${EXTENSION_GROUP}$`);
}

/**
 * Khoá theo băm `source-<sha256>.<đuôi>` của đúng phiên. Nhóm 1 là băm (64 ký tự hex), nhóm 2 là đuôi.
 */
export function sourceKeyPattern(sessionId: string): RegExp {
  return new RegExp(`^grading-reference/${sessionId}/source-([0-9a-f]{64})\\.${EXTENSION_GROUP}$`);
}
