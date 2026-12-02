/**
 * Periodic snapshot of the student's working folder, and the rules for
 * putting one back.
 *
 * Reconnect splits into two cases that look alike and are not. A network
 * blip with the machine intact is ALREADY handled - `createSubmissionFiles`
 * (workspace-files.ts) creates files with the `wx` flag, so an agent that
 * comes back never truncates work that is already there. The case this file
 * exists for is the other
 * one: a machine wiped or swapped mid-exam, where the work is simply gone
 * and no amount of careful file handling brings it back.
 *
 * Everything here is deliberately free of sockets and of the archive
 * format, so the rules can be tested against a real filesystem without
 * either.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  classifyDirectory,
  isNonCodeInBuildOutput,
  SNAPSHOT_EXTENSIONS,
} from './pack-rules';

export { SNAPSHOT_EXTENSIONS } from './pack-rules';

/** Trần file lẻ khi đóng gói bài nộp chính thức (lớn hơn snapshot backup). */
export const PACK_MAX_FILE_BYTES = 20 * 1024 * 1024;

/** Trần tổng khi đóng gói bài nộp chính thức. */
export const PACK_MAX_TOTAL_BYTES = 100 * 1024 * 1024;

export type CollectPackResult =
  | { ok: true; files: SnapshotFile[]; notes: string[] }
  | { ok: false; reason: string };

/** Ghi chú liệt kê tối đa bấy nhiêu tên file rỗng. */
const MAX_EMPTY_NAMES_IN_NOTE = 20;

/**
 * Thu file để đóng gói deliverable `.zip`/`.rar`. Ba quy tắc (spec
 * 2026-12-02-pack-blocklist-and-empty-file §2):
 *  - Thư mục công cụ (node_modules, .git, obj…) bị bỏ ở mọi cấp.
 *  - Thư mục đầu ra build (bin, out, build…) được duyệt vào, nhưng chỉ giữ
 *    file có đuôi bài làm. File đã biên dịch bị bỏ.
 *  - File 0 byte không vào gói: chưa có nội dung nào để chấm.
 *
 * Vượt trần → fail rõ, không bỏ lặng.
 */
export function collectPackFiles(
  workspaceDir: string,
  opts: {
    /** Tên file ở root không đưa vào archive (archive đang đóng, deliverable khác, INSTRUCTIONS…). */
    excludeRootNames: ReadonlySet<string>;
  },
): CollectPackResult {
  const files: SnapshotFile[] = [];
  const toolDirNames = new Set<string>();
  const emptyNames: string[] = [];
  let emptyCount = 0;
  let toolDirCount = 0;
  let binaryCount = 0;
  let total = 0;

  const walk = (dir: string, prefix: string, inBuildOutput: boolean): string | null => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return null;
    }

    for (const entry of entries) {
      if (entry.isSymbolicLink()) {
        continue;
      }

      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const absolute = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        const rule = classifyDirectory(entry.name);
        if (rule === 'tool') {
          toolDirCount += 1;
          toolDirNames.add(entry.name);
          continue;
        }
        const err = walk(absolute, relative, inBuildOutput || rule === 'build-output');
        if (err) return err;
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      if (!prefix && opts.excludeRootNames.has(entry.name)) {
        continue;
      }

      if (inBuildOutput && isNonCodeInBuildOutput(entry.name)) {
        binaryCount += 1;
        continue;
      }

      let size: number;
      try {
        size = fs.statSync(absolute).size;
      } catch {
        continue;
      }

      if (size === 0) {
        // Chỉ giữ tên của vài file đầu. Đếm thì luôn đếm, nên bộ nhớ không
        // tăng theo số file rỗng trong một cây thư mục bất thường.
        emptyCount += 1;
        if (emptyNames.length < MAX_EMPTY_NAMES_IN_NOTE) {
          emptyNames.push(relative);
        }
        continue;
      }

      if (size > PACK_MAX_FILE_BYTES) {
        return `File quá lớn để đóng gói (${relative}, trần ${PACK_MAX_FILE_BYTES} byte).`;
      }
      if (total + size > PACK_MAX_TOTAL_BYTES) {
        return `Tổng dung lượng đóng gói vượt trần ${PACK_MAX_TOTAL_BYTES} byte.`;
      }

      total += size;
      files.push({ relativePath: relative, absolutePath: absolute, size });
    }
    return null;
  };

  const err = walk(workspaceDir, '', false);
  if (err) {
    return { ok: false, reason: err };
  }

  const notes: string[] = [];
  if (toolDirCount > 0) {
    notes.push(`Bỏ qua ${toolDirCount} thư mục công cụ (${[...toolDirNames].join(', ')}).`);
  }
  if (binaryCount > 0) {
    notes.push(`Bỏ qua ${binaryCount} file nhị phân trong thư mục đầu ra build.`);
  }
  if (emptyCount > 0) {
    const more = emptyCount - emptyNames.length;
    const tail = more > 0 ? ` và ${more} file khác` : '';
    notes.push(`Bỏ qua ${emptyCount} file rỗng: ${emptyNames.join(', ')}${tail}.`);
  }

  return { ok: true, files, notes };
}

/** One file is never someone's answer past this. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** And a whole snapshot is never worth more than this over a lab network. */
export const MAX_TOTAL_BYTES = 50 * 1024 * 1024;

/** Four minutes. One value, not a range - two agents must not disagree. */
export const SNAPSHOT_INTERVAL_MS = 4 * 60_000;

export interface SnapshotFile {
  /** Always forward-slashed, so an archive written on Windows restores anywhere. */
  relativePath: string;
  absolutePath: string;
  size: number;
}

/**
 * Everything in the workspace worth keeping, deepest paths included.
 *
 * A missing workspace is an empty snapshot, not an error: the agent may
 * take its first snapshot before the student has saved anything, and a
 * throw there would kill the timer for the rest of the exam.
 */
export function collectSnapshotFiles(workspaceDir: string): SnapshotFile[] {
  const files: SnapshotFile[] = [];
  let total = 0;

  const walk = (dir: string, prefix: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.isSymbolicLink()) {
        // A link can point anywhere, including outside the workspace. The
        // snapshot follows nothing it was not handed directly.
        continue;
      }

      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const absolute = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        // Cùng phân loại với đóng gói (pack-rules.ts). Thư mục đầu ra build
        // được duyệt vào, và SNAPSHOT_EXTENSIONS lọc file nhị phân ở dưới.
        if (classifyDirectory(entry.name) !== 'tool') {
          walk(absolute, relative);
        }
        continue;
      }

      if (!entry.isFile() || !SNAPSHOT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        continue;
      }

      let size: number;
      try {
        size = fs.statSync(absolute).size;
      } catch {
        continue;
      }

      if (size > MAX_FILE_BYTES || total + size > MAX_TOTAL_BYTES) {
        continue;
      }

      total += size;
      files.push({ relativePath: relative, absolutePath: absolute, size });
    }
  };

  walk(workspaceDir, '');
  return files;
}

/**
 * Where a zip entry is allowed to land, or null.
 *
 * The archive was written by this agent, but it comes back through storage,
 * and an entry that climbs out of its own directory is the oldest trick
 * there is. Resolving and then checking containment catches every spelling
 * of it - `../`, an absolute path, or a `..` buried mid-path - rather than
 * trying to enumerate them.
 */
export function resolveWithinWorkspace(
  workspaceDir: string,
  entryPath: string,
): string | null {
  if (!entryPath || entryPath.endsWith('/') || entryPath.endsWith('\\')) {
    return null;
  }
  // A Windows-style absolute path is not absolute to posix `path` on Linux,
  // so it would resolve INSIDE the workspace and pass the containment check.
  // Rejected explicitly rather than relied upon to fail.
  if (path.isAbsolute(entryPath) || /^[A-Za-z]:[\\/]/.test(entryPath)) {
    return null;
  }

  const root = path.resolve(workspaceDir);
  const resolved = path.resolve(root, entryPath);
  return resolved === root || resolved.startsWith(root + path.sep) ? resolved : null;
}

/**
 * Whether a restore may write over what is at this path.
 *
 * The rule is content-based, and that is the whole point. "Restore what is
 * missing" reads as the obvious rule and never fires: the agent creates
 * every required file as part of joining, so by the time a restore is
 * considered the files always exist - on a wiped machine they exist and are
 * EMPTY. The one case the backup was built for would have been the one case
 * it skipped.
 *
 * Empty or absent is replaced; anything with content is left alone. The
 * trade is deliberate: handing a student back their own earlier content is
 * recoverable, losing their work is not.
 */
export function shouldRestoreOver(absolutePath: string): boolean {
  try {
    return fs.statSync(absolutePath).size === 0;
  } catch {
    // Not there at all.
    return true;
  }
}
