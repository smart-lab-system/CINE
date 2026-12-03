/**
 * Quy tắc phân loại thư mục và đuôi file, dùng chung cho đóng gói bài nộp
 * (pack-submission-archive.ts) và backup snapshot (snapshot.ts).
 *
 * Module thuần: không import module nào khác trong agent, để không tạo vòng
 * với snapshot.ts. Spec: docs/superpowers/specs/2026-12-02-pack-blocklist-and-empty-file-design.md §2.1.
 */

import * as path from 'node:path';

/**
 * Extensions a submission could plausibly be - documents, code, data and
 * photographed answers.
 *
 * A whitelist rather than a blocklist, following the same stance the rest of
 * the project takes: a file nobody thought about is excluded rather than
 * uploaded. A student whose work is in an unusual format still submits it
 * normally at finalize; only the safety net skips it.
 */
export const SNAPSHOT_EXTENSIONS: ReadonlySet<string> = new Set([
  '.txt', '.md', '.rtf', '.csv', '.json', '.xml', '.yml', '.yaml',
  '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.pdf', '.odt',
  '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp', '.heic',
  '.py', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.java', '.kt',
  '.c', '.h', '.cpp', '.hpp', '.cc', '.cs', '.go', '.rs', '.rb', '.php',
  '.swift', '.m', '.r', '.scala', '.pl', '.lua', '.dart',
  '.html', '.htm', '.css', '.scss', '.sql', '.sh', '.bat', '.ps1',
  '.ipynb', '.env.example',
]);

/**
 * Thư mục công cụ hoặc thư mục sinh ra, bỏ ở mọi cấp, không duyệt vào.
 *
 * Mục đích là chặn cây phụ thuộc bị upload từ 40 máy. Danh sách không cố đầy
 * đủ. `obj` là đầu ra .NET, và mã trung gian giống nhau giữa các bài.
 */
export const TOOL_DIRECTORIES: ReadonlySet<string> = new Set([
  'node_modules',
  '.git',
  '__pycache__',
  '.venv',
  'venv',
  '.gradle',
  '.idea',
  '.vscode',
  '.settings',
  '.svn',
  '.turbo',
  '.cache',
  '.next',
  'obj',
]);

/**
 * Thư mục đầu ra build. Được duyệt vào, nhưng chỉ giữ file có đuôi bài làm.
 * File đã biên dịch hoặc nhị phân (`.class`, `.jar`, `.dll`…) bị bỏ, vì đó là
 * sản phẩm của trình biên dịch, không phải bài của sinh viên.
 */
export const BUILD_OUTPUT_DIRECTORIES: ReadonlySet<string> = new Set([
  'build',
  'dist',
  'target',
  'out',
  'bin',
  'classes',
  'coverage',
]);

export type DirectoryRule = 'tool' | 'build-output' | 'walk';

/**
 * Phân loại một tên thư mục (chỉ tên, không phải đường dẫn). So khớp không
 * phân biệt hoa thường, vì Windows không phân biệt và sinh viên có thể gõ
 * `Bin` hay `OUT`.
 */
export function classifyDirectory(name: string): DirectoryRule {
  const lower = name.toLowerCase();
  if (TOOL_DIRECTORIES.has(lower)) return 'tool';
  if (BUILD_OUTPUT_DIRECTORIES.has(lower)) return 'build-output';
  return 'walk';
}

/**
 * Trong thư mục đầu ra build, file có đuôi ngoài `SNAPSHOT_EXTENSIONS` không
 * phải bài làm và bị bỏ.
 */
export function isNonCodeInBuildOutput(filename: string): boolean {
  return !SNAPSHOT_EXTENSIONS.has(path.extname(filename).toLowerCase());
}
