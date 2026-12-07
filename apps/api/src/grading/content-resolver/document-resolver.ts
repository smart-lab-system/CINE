import { Injectable } from '@nestjs/common';
import { DeliverableType } from '../../exam-session/entities/required-deliverable.entity';
import { GradingInputTooLargeError } from '../extract-text';
import { MAX_GRADING_INPUT_BYTES } from '../grading.types';
import { resolveCodeProjectText } from './code-project-text';
import { ResolvedContent, SubmissionContentResolver } from './submission-content-resolver';

/**
 * Bài tự luận: `.docx` qua mammoth, và các định dạng text thuần.
 *
 * Gói `.zip` khai nhầm loại `document` (form mặc định Tài liệu) nhưng bên
 * trong có mã nguồn (vd. `Main.java` bắt buộc) vẫn được giải nén lấy mã —
 * cùng luật với `CodeProjectResolver` / `resolveCodeProjectText`. Không đổi
 * form tạo phiên; RAR / zip không có nguồn / PDF vẫn trả chuỗi rỗng.
 */
@Injectable()
export class DocumentResolver implements SubmissionContentResolver {
  readonly handles: DeliverableType = 'document';

  async resolve(bytes: Buffer, declaredFilename: string): Promise<ResolvedContent> {
    // Trần kích thước áp Ở ĐÂY, không ở `extractText`.
    //
    // Đó chính là điều comment cũ trong `extractText` TUYÊN BỐ — "để mọi
    // provider, kể cả provider thêm sau này, đều đi qua cùng một cửa" —
    // nhưng không thực hiện được: ảnh không đi qua `extractText` (nó trả
    // rỗng cho ảnh), nên cái cửa ấy thủng đúng bằng nhánh chưa xây. Ở tầng
    // resolver thì MỌI nhánh đều phải qua, và nhánh thêm sau cũng vậy.
    if (bytes.byteLength > MAX_GRADING_INPUT_BYTES) {
      throw new GradingInputTooLargeError(bytes.byteLength);
    }

    // Zip → mã nguồn; không phải archive → `extractText` (docx / txt / …).
    return { text: await resolveCodeProjectText(bytes, declaredFilename) };
  }
}
