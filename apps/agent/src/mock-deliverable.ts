/**
 * Sinh nội dung giả cho một deliverable của mock-agent, trong bộ nhớ.
 *
 * - Deliverable thường (.docx, .java, ...): một đoạn text UTF-8 nhận diện được.
 * - Deliverable .zip: file zip THẬT, chứa đúng các entry mà server đã render
 *   cho sinh viên này (`deliverable.entries`), để luồng kiểm nội dung
 *   archive-check đối chiếu được như với bài thật. Không khai entry thì zip
 *   chỉ chứa một file.
 * - Deliverable .rar: vẫn là text. Không có thư viện nào trong agent tạo được
 *   .rar hợp lệ (WinRAR chỉ có trên máy thi), nên server sẽ đánh dấu
 *   `unreadable` cho loại này. Đây là giới hạn đã biết của mock.
 *
 * Đệm kích thước (`minBytes`): mỗi file được đệm tới đúng `minBytes` byte nếu
 * nội dung tự nhiên nhỏ hơn. Không bao giờ cắt bớt. Với .zip, phần đệm nằm
 * trong entry đầu tiên và được lưu KHÔNG nén, nên kích thước zip khớp chính
 * xác với `minBytes` (nội dung đệm là dữ liệu lặp, nén sẽ làm mất ý nghĩa).
 *
 * Không đọc đĩa, không dùng MSSV thật. Thuần theo đầu vào, dễ kiểm thử.
 */

import JSZip from 'jszip';
import type { RequiredDeliverable } from './submission-uploader';
import { archiveKindOf } from './workspace-files';

export interface MockStudent {
  fullName: string;
  studentId: string;
}

export interface MockDeliverableOptions {
  /**
   * Kích thước tối thiểu (byte) của MỖI file nộp. Không đặt, hoặc nhỏ hơn
   * kích thước tự nhiên, thì giữ nguyên nội dung gốc.
   */
  minBytes?: number;
}

/** Tên entry mặc định khi deliverable .zip không khai danh sách file bên trong. */
const DEFAULT_ZIP_ENTRY = 'bai-lam.txt';

/** Dòng lặp dùng để đệm file text. Chỉ ASCII để độ dài byte bằng số ký tự. */
const PAD_LINE = '[dem noi dung mock-agent]\n';
/** Byte đệm cho entry zip. Khoảng trắng: nội dung không quan trọng vì entry được lưu không nén. */
const PAD_BYTE = 0x20;

function headerText(student: MockStudent, deliverable: RequiredDeliverable): string {
  return [
    `# Bai lam gia lap (mock-agent)`,
    `Sinh vien: ${student.fullName} (${student.studentId})`,
    `File bat buoc: ${deliverable.requiredFilename}`,
    `Deliverable id: ${deliverable.id}`,
    `Sinh luc: ${new Date().toISOString()}`,
    ``,
  ].join('\n');
}

function padText(buffer: Buffer, minBytes: number): Buffer {
  const missing = minBytes - buffer.length;
  if (missing <= 0) {
    return buffer;
  }
  const filler = Buffer.from(PAD_LINE.repeat(Math.ceil(missing / PAD_LINE.length)), 'utf8').subarray(0, missing);
  return Buffer.concat([buffer, filler]);
}

/**
 * Tạo zip với các entry đã cho. `padBytes` thêm đúng từng ấy byte đệm vào
 * entry đầu tiên. Entry đầu luôn lưu KHÔNG nén (kể cả khi không đệm), nên
 * kích thước zip tăng đúng bằng padBytes, không phụ thuộc độ nén.
 */
async function buildZip(names: string[], header: string, padBytes: number): Promise<Buffer> {
  const zip = new JSZip();
  names.forEach((name, index) => {
    const body = Buffer.from(`${header}Entry: ${name}\n`, 'utf8');
    if (index === 0) {
      zip.file(name, Buffer.concat([body, Buffer.alloc(padBytes, PAD_BYTE)]), { compression: 'STORE' });
    } else {
      zip.file(name, body);
    }
  });
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export async function buildMockDeliverable(
  student: MockStudent,
  deliverable: RequiredDeliverable,
  options: MockDeliverableOptions = {},
): Promise<Buffer> {
  const header = headerText(student, deliverable);
  const minBytes = options.minBytes ?? 0;

  if (archiveKindOf(deliverable.requiredFilename) !== 'zip') {
    return padText(Buffer.from(header, 'utf8'), minBytes);
  }

  const names =
    deliverable.entries && deliverable.entries.length > 0 ? deliverable.entries : [DEFAULT_ZIP_ENTRY];
  const natural = await buildZip(names, header, 0);
  if (natural.length >= minBytes) {
    return natural;
  }
  // Entry đầu lưu không nén nên zip đệm dài đúng bằng minBytes.
  return buildZip(names, header, minBytes - natural.length);
}
