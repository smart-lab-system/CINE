import JSZip from 'jszip';
import { describe, expect, it, vi } from 'vitest';
import {
  buildZipTree,
  detectPreviewKind,
  findMatchingLineNumbers,
  formatPreviewFileSize,
  getFileExtension,
  inspectZipBlob,
  isProbablyText,
  matchRequiredEntries,
  normalizeArchivePath,
  safeCopyToClipboard,
  sanitizePreviewHtml,
  shouldIgnoreArchivePath,
} from './submission-preview-utils';

describe('submission-preview-utils', () => {
  // T1-VIEW-01: Nhận diện định dạng chính xác, kể cả hoa/thường và phần mở rộng kép
  describe('detectPreviewKind & getFileExtension', () => {
    it('classifies all 7 preview groups accurately and handles double extensions & uppercase', () => {
      expect(detectPreviewKind('bai_lam.ZIP')).toBe('zip');
      expect(detectPreviewKind('file.cpp.zip')).toBe('zip');
      expect(detectPreviewKind('archive.RAR')).toBe('rar');
      expect(detectPreviewKind('report.PDF')).toBe('pdf');
      expect(detectPreviewKind('HS2410018.DOCX')).toBe('docx');

      for (const codeFile of ['main.c', 'tree.CPP', 'app.py', 'Main.java', 'README.md', 'notes.txt', 'Makefile']) {
        expect(detectPreviewKind(codeFile)).toBe('code');
      }
      for (const imgFile of ['diagram.png', 'shot.JPG', 'ui.webp', 'icon.SVG', 'anim.gif']) {
        expect(detectPreviewKind(imgFile)).toBe('image');
      }
      for (const binFile of ['a.exe', 'Main.class', 'kernel.bin', 'dump.obj']) {
        expect(detectPreviewKind(binFile)).toBe('binary');
      }
    });

    it('falls back to mimeType when extension is missing', () => {
      expect(detectPreviewKind('blob', 'application/pdf')).toBe('pdf');
      expect(detectPreviewKind('blob', 'image/png')).toBe('image');
      expect(detectPreviewKind('blob', 'text/plain')).toBe('code');
      expect(detectPreviewKind('blob', 'application/zip')).toBe('zip');
      expect(detectPreviewKind('blob', 'application/octet-stream')).toBe('binary');
      expect(getFileExtension('')).toBe('');
      expect(getFileExtension('.hidden')).toBe('');
    });
  });

  // T1-VIEW-02 & T1-VIEW-03: Giải nén .zip thật + lọc __MACOSX + đối chiếu requiredEntries + giới hạn an toàn
  describe('inspectZipBlob & tree helpers', () => {
    it('extracts a real zip blob, ignores __MACOSX/.DS_Store, and marks required & missing entries', async () => {
      const zip = new JSZip();
      zip.file('src/main.cpp', 'int main() { return 0; }\n');
      zip.file('__MACOSX/._main.cpp', 'junk');
      zip.file('.DS_Store', 'junk');
      zip.file('docs/report.pdf', '%PDF-1.4');
      const blob = await zip.generateAsync({ type: 'blob' });

      const result = await inspectZipBlob(blob, {
        requiredEntries: ['src/main.cpp', 'README.txt'],
      });

      expect(result.exceededLimit).toBeNull();
      expect(result.zip).not.toBeNull();
      expect(result.entries.map((e) => e.path)).toEqual(['src/main.cpp', 'docs/report.pdf']);
      expect(result.entries.find((e) => e.path === 'src/main.cpp')?.isRequired).toBe(true);
      expect(result.missingRequired).toEqual(['README.txt']);
      expect(result.tree[0]?.type).toBe('dir');
    });

    it('stops safely when zip exceeds maxBytes without decompressing', async () => {
      const bigBlob = new Blob([new Uint8Array(128)], { type: 'application/zip' });
      const result = await inspectZipBlob(bigBlob, { maxBytes: 64 });
      expect(result.exceededLimit).toBe('size');
      expect(result.zip).toBeNull();
    });

    it('stops safely when zip exceeds maxEntries', async () => {
      const zip = new JSZip();
      for (let i = 0; i < 6; i += 1) {
        zip.file(`f${i}.txt`, `line ${i}`);
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      const result = await inspectZipBlob(blob, { maxEntries: 5 });
      expect(result.exceededLimit).toBe('entries');
      expect(result.totalEntryCount).toBe(6);
      expect(result.zip).toBeNull();
    });

    it('normalizes paths and ignores macOS/Windows junk files', () => {
      expect(normalizeArchivePath('.\\src\\main.cpp/')).toBe('src/main.cpp');
      expect(shouldIgnoreArchivePath('__MACOSX/a.txt')).toBe(true);
      expect(shouldIgnoreArchivePath('folder/.DS_Store')).toBe(true);
      expect(shouldIgnoreArchivePath('folder/._hidden')).toBe(true);
      expect(shouldIgnoreArchivePath('folder/Thumbs.db')).toBe(true);
      expect(shouldIgnoreArchivePath('src/index.ts')).toBe(false);
    });

    it('matches required entries by basename or relative path and sorts folders before files', () => {
      const matched = matchRequiredEntries(['nested/Main.java', 'notes.txt'], ['main.java', 'missing.md']);
      expect(matched.matchedPaths.has('nested/Main.java')).toBe(true);
      expect(matched.missingRequired).toEqual(['missing.md']);

      const tree = buildZipTree([
        { path: 'z.txt', name: 'z.txt', size: 10, kind: 'code', isRequired: false },
        { path: 'a/b.cpp', name: 'b.cpp', size: 20, kind: 'code', isRequired: true },
      ]);
      expect(tree[0]).toMatchObject({ type: 'dir', name: 'a' });
      expect(tree[1]).toMatchObject({ type: 'file', name: 'z.txt' });
    });
  });

  // T1-VIEW-06: Sanitize HTML .docx chống XSS tuyệt đối
  describe('sanitizePreviewHtml', () => {
    it('strips script, iframe, svg, event handlers, and javascript: links while preserving safe Word markup', () => {
      const dirty = `
        <h1>Báo cáo bài thi</h1>
        <script>alert(1)</script>
        <iframe src="https://evil.test"></iframe>
        <svg onload="alert(2)"><circle /></svg>
        <p onclick="steal()">Nội dung <strong>quan trọng</strong></p>
        <img src="data:image/png;base64,AAAA" onerror="x()" alt="Minh hoa" />
        <img src="data:image/svg+xml;base64,PHN2Zz4=" alt="SVG blocked" />
        <a href="javascript:evil()">Link xấu</a>
        <a href="https://example.com/doc">Link tốt</a>
        <table><tr><th colspan="2">Cột</th></tr><tr><td>1</td><td>2</td></tr></table>
      `;
      const clean = sanitizePreviewHtml(dirty);

      expect(clean).not.toContain('<script');
      expect(clean).not.toContain('<iframe');
      expect(clean).not.toContain('<svg');
      expect(clean).not.toContain('onerror');
      expect(clean).not.toContain('onclick');
      expect(clean).not.toContain('javascript:');
      expect(clean).not.toContain('image/svg+xml');

      expect(clean).toContain('<h1>Báo cáo bài thi</h1>');
      expect(clean).toContain('<strong>quan trọng</strong>');
      expect(clean).toContain('<table>');
      expect(clean).toContain('colspan="2"');
      expect(clean).toContain('data:image/png;base64,AAAA');
      expect(clean).toContain('href="https://example.com/doc"');
      expect(clean).toContain('rel="noopener noreferrer"');
    });

    it('returns empty string for empty input', () => {
      expect(sanitizePreviewHtml('')).toBe('');
    });
  });

  describe('text, search, formatting & clipboard helpers', () => {
    it('detects binary vs text buffers accurately', () => {
      expect(isProbablyText('main.py', new TextEncoder().encode('print("ok")\n'))).toBe(true);
      expect(isProbablyText('unknown.dat', new Uint8Array([0x00, 0x01, 0x02]))).toBe(false);
      expect(isProbablyText('unknown.dat', new TextEncoder().encode('hello world'))).toBe(true);
      expect(isProbablyText('empty.dat', new Uint8Array([]))).toBe(true);
    });

    it('finds 1-based matching line numbers case-insensitively', () => {
      const lines = findMatchingLineNumbers('int a = 1;\nint B = 2;\nreturn a + b;', 'b');
      expect(Array.from(lines)).toEqual([2, 3]);
      expect(findMatchingLineNumbers('abc', '   ').size).toBe(0);
    });

    it('formats file sizes safely', () => {
      expect(formatPreviewFileSize(null)).toBe('—');
      expect(formatPreviewFileSize(512)).toBe('512 B');
      expect(formatPreviewFileSize(2048)).toBe('2.0 KB');
      expect(formatPreviewFileSize(2 * 1024 * 1024)).toBe('2.00 MB');
    });

    it('copies via navigator.clipboard and falls back to execCommand when clipboard is unavailable', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText },
        configurable: true,
      });
      expect(await safeCopyToClipboard('hello')).toBe(true);
      expect(writeText).toHaveBeenCalledWith('hello');

      Object.defineProperty(navigator, 'clipboard', {
        value: undefined,
        configurable: true,
      });
      const execSpy = vi.fn().mockReturnValue(true);
      Object.defineProperty(document, 'execCommand', {
        value: execSpy,
        configurable: true,
      });
      expect(await safeCopyToClipboard('fallback')).toBe(true);
      expect(execSpy).toHaveBeenCalledWith('copy');
    });
  });
});
