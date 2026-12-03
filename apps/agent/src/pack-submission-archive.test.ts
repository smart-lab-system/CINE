import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import JSZip from 'jszip';
import {
  collectPackFiles,
  collectSnapshotFiles,
  PACK_MAX_FILE_BYTES,
} from './snapshot';
import { packSubmissionArchives } from './pack-submission-archive';

function tmpWorkspace(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'examcollect-pack-'));
}

function write(root: string, relative: string, content: string): void {
  const full = path.join(root, relative);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

describe('collectPackFiles', () => {
  it('lấy source + pom, bỏ node_modules/target/.gradle', () => {
    const root = tmpWorkspace();
    write(root, 'pom.xml', '<project/>');
    write(root, 'src/main/java/Main.java', 'class Main {}');
    write(root, 'node_modules/left-pad/index.js', 'x');
    write(root, 'target/classes/Main.class', 'x');
    write(root, '.gradle/caches/x', 'x');

    const result = collectPackFiles(root, { excludeRootNames: new Set() });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.files.map((f) => f.relativePath).sort()).toEqual([
      'pom.xml',
      'src/main/java/Main.java',
    ]);
  });

  it('fail khi một file vượt trần pack', () => {
    const root = tmpWorkspace();
    write(root, 'huge.bin', 'x'.repeat(PACK_MAX_FILE_BYTES + 1));

    const result = collectPackFiles(root, { excludeRootNames: new Set() });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toMatch(/quá lớn/i);
  });

  it('giữ mã nguồn nằm trong thư mục tên trùng đầu ra build (src/build/Util.java)', () => {
    const root = tmpWorkspace();
    write(root, 'src/build/Util.java', 'class Util {}');
    write(root, 'Main.java', 'class Main {}');

    const result = collectPackFiles(root, { excludeRootNames: new Set() });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.files.map((f) => f.relativePath).sort()).toEqual([
      'Main.java',
      'src/build/Util.java',
    ]);
  });

  it('giữ mã trong bin/ nhưng bỏ file đã biên dịch (bin/Main.class)', () => {
    // bin/Helper.java phải vào gói. Nếu bin bị xếp nhầm thành thư mục công cụ
    // thì ca này fail, còn ca chỉ kiểm file nhị phân vẫn pass.
    const root = tmpWorkspace();
    write(root, 'bin/Main.class', 'x');
    write(root, 'bin/Helper.java', 'class Helper {}');
    write(root, 'Main.java', 'class Main {}');

    const result = collectPackFiles(root, { excludeRootNames: new Set() });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.files.map((f) => f.relativePath).sort()).toEqual([
      'Main.java',
      'bin/Helper.java',
    ]);
  });

  it('bỏ thư mục công cụ lồng nhau (a/node_modules/x/index.js)', () => {
    const root = tmpWorkspace();
    write(root, 'a/node_modules/x/index.js', 'x');
    write(root, 'a/Main.java', 'class Main {}');

    const result = collectPackFiles(root, { excludeRootNames: new Set() });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.files.map((f) => f.relativePath)).toEqual(['a/Main.java']);
  });

  it('bỏ file 0 byte và ghi chú có tên file, không có nội dung', () => {
    const root = tmpWorkspace();
    const secret = 'class SecretBody {}';
    write(root, 'Main.java', secret);
    write(root, 'Empty.java', '');

    const result = collectPackFiles(root, { excludeRootNames: new Set() });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.files.map((f) => f.relativePath)).toEqual(['Main.java']);
    expect(result.notes.some((n) => n.includes('1 file rỗng') && n.includes('Empty.java'))).toBe(
      true,
    );
    expect(result.notes.join('\n')).not.toContain(secret);
  });

  it('ghi chú đếm đủ: thư mục công cụ, file nhị phân, file rỗng', () => {
    const root = tmpWorkspace();
    write(root, 'node_modules/x.js', 'x');
    write(root, 'obj/Debug/a.cs', 'x');
    write(root, 'bin/Main.class', 'x');
    write(root, 'bin/Other.class', 'x');
    write(root, 'Main.java', 'class Main {}');
    write(root, 'Empty.java', '');

    const result = collectPackFiles(root, { excludeRootNames: new Set() });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const joined = result.notes.join('\n');
    // Thứ tự liệt kê tên thư mục phụ thuộc readdir, nên chỉ kiểm có đủ hai tên.
    expect(joined).toMatch(/Bỏ qua 2 thư mục công cụ \(.*node_modules.*\)/);
    expect(joined).toMatch(/Bỏ qua 2 thư mục công cụ \(.*obj.*\)/);
    expect(joined).toMatch(/Bỏ qua 2 file nhị phân trong thư mục đầu ra build/);
    expect(joined).toMatch(/Bỏ qua 1 file rỗng: Empty\.java/);
  });

  it('ghi chú liệt kê tối đa 20 tên file rỗng, phần còn lại chỉ đếm', () => {
    const root = tmpWorkspace();
    for (let i = 1; i <= 22; i++) {
      write(root, `Empty${String(i).padStart(2, '0')}.java`, '');
    }

    const result = collectPackFiles(root, { excludeRootNames: new Set() });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const note = result.notes.find((n) => n.includes('file rỗng'));
    expect(note).toBeDefined();
    expect(note).toMatch(/^Bỏ qua 22 file rỗng: /);
    expect(note).toMatch(/ và 2 file khác\.$/);
    // 20 tên, phân cách bằng ", ".
    expect(note!.replace(/^Bỏ qua 22 file rỗng: /, '').split(', ')).toHaveLength(20);
  });

  it('pack và snapshot loại cùng thư mục công cụ và cùng file nhị phân', () => {
    // Cùng một cây thư mục. Hai đường phải dùng chung một phân loại: nếu lệch,
    // một bên sẽ lấy thứ bên kia đã bỏ.
    const root = tmpWorkspace();
    write(root, 'Main.java', 'class Main {}');
    write(root, 'notes.txt', 'ghi chu');
    write(root, 'src/build/Util.java', 'class Util {}');
    write(root, 'dist/bundle.js', 'x');
    write(root, 'bin/Main.class', 'x');
    write(root, 'node_modules/left-pad/index.js', 'x');
    write(root, '.git/HEAD', 'ref');
    write(root, 'Empty.java', '');

    const packed = collectPackFiles(root, { excludeRootNames: new Set() });
    expect(packed.ok).toBe(true);
    if (!packed.ok) return;
    const packPaths = new Set(packed.files.map((f) => f.relativePath));
    const snapshotPaths = collectSnapshotFiles(root).map((f) => f.relativePath);

    // Snapshot giữ file rỗng (shouldRestoreOver xử lý), pack thì không.
    // Với file có đuôi trong SNAPSHOT_EXTENSIONS, đó là khác biệt duy nhất.
    // Pack còn lấy cả file đuôi lạ ngoài thư mục build (blocklist, không whitelist).
    expect(snapshotPaths.filter((p) => !packPaths.has(p))).toEqual(['Empty.java']);
    expect(snapshotPaths.some((p) => p.startsWith('node_modules/') || p.startsWith('.git/'))).toBe(
      false,
    );
    expect(snapshotPaths).not.toContain('bin/Main.class');
  });
});

describe('packSubmissionArchives', () => {
  it('nén chỉ nội dung stem - zip không có lớp folder bọc', async () => {
    const root = tmpWorkspace();
    write(root, 'BaiThi/package.json', '{"name":"app"}');
    write(root, 'BaiThi/src/index.js', 'console.log(1)');
    write(root, 'BaiThi/node_modules/x/index.js', 'dep');
    write(root, 'outside.txt', 'khong-vao-zip');

    const result = await packSubmissionArchives(root, [
      { requiredFilename: 'BaiThi.zip' },
    ]);

    expect(result.failed).toEqual([]);
    expect(result.packed).toEqual(['BaiThi.zip']);

    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(root, 'BaiThi.zip')));
    const names = Object.keys(zip.files).filter((n) => !zip.files[n]!.dir).sort();
    expect(names).toEqual(['package.json', 'src/index.js']);
    expect(names.some((n) => n.startsWith('BaiThi/'))).toBe(false);
  });

  it('không đụng deliverable không phải archive', async () => {
    const root = tmpWorkspace();
    write(root, 'Cau1.docx', 'doc');

    const result = await packSubmissionArchives(root, [
      { requiredFilename: 'Cau1.docx' },
    ]);
    expect(result.packed).toEqual([]);
    expect(result.failed).toEqual([]);
    expect(fs.readFileSync(path.join(root, 'Cau1.docx'), 'utf8')).toBe('doc');
  });

  it('thiếu thư mục stem → failed', async () => {
    const root = tmpWorkspace();

    const result = await packSubmissionArchives(root, [
      { requiredFilename: 'BaiThi.zip' },
    ]);
    expect(result.packed).toEqual([]);
    expect(result.failed[0]!.reason).toMatch(/không thấy thư mục/i);
  });

  it('stem trống (chỉ ignore) → failed', async () => {
    const root = tmpWorkspace();
    write(root, 'BaiThi/node_modules/x/a.js', 'x');

    const result = await packSubmissionArchives(root, [
      { requiredFilename: 'BaiThi.zip' },
    ]);
    expect(result.packed).toEqual([]);
    expect(result.failed[0]!.reason).toMatch(/không có file/i);
  });

  it('stem chỉ có file rỗng → failed, không tạo zip', async () => {
    // Trước đợt này, file rỗng vẫn được nén và server coi là đã nộp, vì kiểm
    // archive chỉ so tên. Không còn nội dung nào thì không có gì để nộp.
    const root = tmpWorkspace();
    write(root, 'BaiThi/Main.java', '');
    write(root, 'BaiThi/Util.java', '');

    const result = await packSubmissionArchives(root, [
      { requiredFilename: 'BaiThi.zip' },
    ]);

    expect(result.packed).toEqual([]);
    expect(result.failed[0]!.filename).toBe('BaiThi.zip');
    expect(result.failed[0]!.reason).toMatch(/không có file nào có nội dung/);
    expect(fs.existsSync(path.join(root, 'BaiThi.zip'))).toBe(false);
  });

  it('stem có một file có nội dung và một file rỗng → zip chỉ có file có nội dung, kèm ghi chú', async () => {
    const root = tmpWorkspace();
    write(root, 'BaiThi/Main.java', 'class Main {}');
    write(root, 'BaiThi/Empty.java', '');

    const result = await packSubmissionArchives(root, [
      { requiredFilename: 'BaiThi.zip' },
    ]);

    expect(result.failed).toEqual([]);
    expect(result.packed).toEqual(['BaiThi.zip']);
    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(root, 'BaiThi.zip')));
    const names = Object.keys(zip.files).filter((n) => !zip.files[n]!.dir).sort();
    expect(names).toEqual(['Main.java']);
    expect(result.notes).toEqual(['BaiThi.zip: Bỏ qua 1 file rỗng: Empty.java.']);
  });

  it('ghi chú không chứa nội dung file', async () => {
    const root = tmpWorkspace();
    const secret = 'class SecretBody {}';
    write(root, 'BaiThi/Main.java', secret);
    write(root, 'BaiThi/node_modules/x/a.js', 'dep');

    const result = await packSubmissionArchives(root, [
      { requiredFilename: 'BaiThi.zip' },
    ]);

    expect(result.packed).toEqual(['BaiThi.zip']);
    expect(result.notes.join('\n')).not.toContain(secret);
    expect(result.notes.join('\n')).toContain('BaiThi.zip: ');
  });

  it('.rar thiếu WinRAR → failed rõ ràng', async () => {
    const root = tmpWorkspace();
    write(root, 'BaiThi/src/Main.java', 'class Main {}');

    const result = await packSubmissionArchives(
      root,
      [{ requiredFilename: 'BaiThi.rar' }],
      { findRar: () => null },
    );

    expect(result.packed).toEqual([]);
    expect(result.failed[0]!.filename).toBe('BaiThi.rar');
    expect(result.failed[0]!.reason).toMatch(/winrar/i);
  });

  it('.rar dùng packRar inject khi có findRar giả', async () => {
    const root = tmpWorkspace();
    write(root, 'BaiThi/src/Main.java', 'class Main {}');
    const calls: string[] = [];

    const result = await packSubmissionArchives(
      root,
      [{ requiredFilename: 'BaiThi.rar' }],
      {
        findRar: () => 'C:\\fake\\Rar.exe',
        packRar: async ({ destPath, files, workspaceDir }) => {
          calls.push(destPath);
          expect(workspaceDir).toBe(path.join(root, 'BaiThi'));
          fs.writeFileSync(destPath, `rar:${files.map((f) => f.relativePath).join(',')}`);
        },
      },
    );

    expect(result.packed).toEqual(['BaiThi.rar']);
    expect(result.failed).toEqual([]);
    expect(calls).toHaveLength(1);
    expect(fs.readFileSync(path.join(root, 'BaiThi.rar'), 'utf8')).toBe(
      'rar:src/Main.java',
    );
  });
});
