import JSZip from 'jszip';

export const MAX_TEXT_PREVIEW_BYTES = 2 * 1024 * 1024;
export const MAX_ZIP_PREVIEW_BYTES = 25 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 300;

export type PreviewKind = 'zip' | 'rar' | 'code' | 'pdf' | 'docx' | 'image' | 'binary';

export interface ZipTreeEntry {
  path: string;
  name: string;
  size: number;
  kind: PreviewKind;
  isRequired: boolean;
}

export type ZipTreeNode =
  | { type: 'dir'; name: string; path: string; children: ZipTreeNode[] }
  | {
      type: 'file';
      name: string;
      path: string;
      size: number;
      kind: PreviewKind;
      isRequired: boolean;
    };

export interface ZipInspectionResult {
  entries: ZipTreeEntry[];
  tree: ZipTreeNode[];
  missingRequired: string[];
  totalEntryCount: number;
  exceededLimit: 'entries' | 'size' | null;
  zip: JSZip | null;
  rawPathByNormalized: Record<string, string>;
}

const CODE_EXTENSIONS = new Set([
  'c',
  'cpp',
  'cc',
  'cxx',
  'h',
  'hpp',
  'hh',
  'py',
  'java',
  'js',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'jsx',
  'cs',
  'go',
  'rs',
  'rb',
  'php',
  'kt',
  'kts',
  'scala',
  'sql',
  'json',
  'xml',
  'html',
  'htm',
  'css',
  'scss',
  'less',
  'md',
  'markdown',
  'txt',
  'yml',
  'yaml',
  'toml',
  'ini',
  'cfg',
  'conf',
  'sh',
  'bash',
  'zsh',
  'bat',
  'cmd',
  'ps1',
  'csv',
  'tsv',
  'log',
  'gitignore',
  'dockerfile',
  'makefile',
  'cmake',
]);

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'ico']);

export function normalizeArchivePath(rawPath: string): string {
  return rawPath.replace(/\\/g, '/').replace(/^(\.\/|\/)+/, '').replace(/\/+$/, '');
}

export function getFileExtension(fileName: string): string {
  const normalized = normalizeArchivePath(fileName);
  const base = normalized.split('/').pop() ?? normalized;
  if (!base) return '';
  const lower = base.toLowerCase();
  if (lower === 'makefile' || lower === 'dockerfile') return lower;
  const dotIdx = lower.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === lower.length - 1) return '';
  return lower.slice(dotIdx + 1);
}

export function detectPreviewKind(fileName: string, mimeType?: string | null): PreviewKind {
  const ext = getFileExtension(fileName);
  if (ext === 'zip') return 'zip';
  if (ext === 'rar') return 'rar';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'docx') return 'docx';
  if (IMAGE_EXTENSIONS.has(ext)) return 'image';
  if (CODE_EXTENSIONS.has(ext)) return 'code';

  const mime = (mimeType ?? '').toLowerCase();
  if (mime.includes('application/zip') || mime.includes('x-zip-compressed')) return 'zip';
  if (mime.includes('rar')) return 'rar';
  if (mime === 'application/pdf') return 'pdf';
  if (mime.includes('wordprocessingml.document')) return 'docx';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('text/') || mime === 'application/json' || mime === 'application/xml') {
    return 'code';
  }
  return 'binary';
}

export function isProbablyText(fileName: string, sample: Uint8Array): boolean {
  const limit = Math.min(sample.length, 800);
  let suspicious = 0;
  for (let i = 0; i < limit; i += 1) {
    const byte = sample[i];
    if (byte === 0) return false;
    if (byte < 7 || (byte > 13 && byte < 32)) {
      suspicious += 1;
    }
  }
  if (detectPreviewKind(fileName) === 'code') {
    return true;
  }
  if (limit === 0) return true;
  return suspicious / limit < 0.1;
}

export function shouldIgnoreArchivePath(rawPath: string): boolean {
  const normalized = normalizeArchivePath(rawPath);
  if (!normalized) return true;
  const segments = normalized.split('/');
  for (const seg of segments) {
    if (seg === '__MACOSX' || seg === '.DS_Store' || seg === 'Thumbs.db') {
      return true;
    }
    if (seg.startsWith('._')) {
      return true;
    }
  }
  return false;
}

export function matchRequiredEntries(
  paths: string[],
  requiredEntries?: string[],
): { matchedPaths: Set<string>; missingRequired: string[] } {
  const matchedPaths = new Set<string>();
  const missingRequired: string[] = [];
  if (!requiredEntries || requiredEntries.length === 0) {
    return { matchedPaths, missingRequired };
  }

  const normalizedList = paths.map((p) => {
    const norm = normalizeArchivePath(p);
    return {
      original: norm,
      lower: norm.toLowerCase(),
      baseLower: (norm.split('/').pop() ?? norm).toLowerCase(),
    };
  });

  for (const req of requiredEntries) {
    const normReq = normalizeArchivePath(req);
    if (!normReq) continue;
    const reqLower = normReq.toLowerCase();
    const hasSlash = reqLower.includes('/');
    const hit = normalizedList.find((item) =>
      hasSlash
        ? item.lower === reqLower || item.lower.endsWith(`/${reqLower}`)
        : item.baseLower === reqLower,
    );
    if (hit) {
      matchedPaths.add(hit.original);
    } else {
      missingRequired.push(normReq);
    }
  }

  return { matchedPaths, missingRequired };
}

export function buildZipTree(entries: ZipTreeEntry[]): ZipTreeNode[] {
  const root: ZipTreeNode[] = [];

  for (const entry of entries) {
    const parts = entry.path.split('/').filter(Boolean);
    if (parts.length === 0) continue;
    let level = root;
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      const currentPath = parts.slice(0, i + 1).join('/');
      const isLast = i === parts.length - 1;
      if (isLast) {
        level.push({
          type: 'file',
          name: part,
          path: currentPath,
          size: entry.size,
          kind: entry.kind,
          isRequired: entry.isRequired,
        });
      } else {
        let dir = level.find(
          (node): node is Extract<ZipTreeNode, { type: 'dir' }> =>
            node.type === 'dir' && node.name === part,
        );
        if (!dir) {
          dir = { type: 'dir', name: part, path: currentPath, children: [] };
          level.push(dir);
        }
        level = dir.children;
      }
    }
  }

  const sortNodes = (nodes: ZipTreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name, 'vi');
    });
    for (const node of nodes) {
      if (node.type === 'dir') sortNodes(node.children);
    }
  };

  sortNodes(root);
  return root;
}

export async function inspectZipBlob(
  blob: Blob,
  options?: {
    requiredEntries?: string[];
    maxBytes?: number;
    maxEntries?: number;
  },
): Promise<ZipInspectionResult> {
  const maxBytes = options?.maxBytes ?? MAX_ZIP_PREVIEW_BYTES;
  const maxEntries = options?.maxEntries ?? MAX_ZIP_ENTRIES;

  if (blob.size > maxBytes) {
    return {
      entries: [],
      tree: [],
      missingRequired: [],
      totalEntryCount: 0,
      exceededLimit: 'size',
      zip: null,
      rawPathByNormalized: {},
    };
  }

  const zip = await JSZip.loadAsync(blob);
  const rawFiles: Array<{ path: string; rawPath: string; size: number }> = [];

  zip.forEach((relativePath, file) => {
    if (file.dir) return;
    if (shouldIgnoreArchivePath(relativePath)) return;
    const normalized = normalizeArchivePath(relativePath);
    if (!normalized) return;
    const internal = file as unknown as { _data?: { uncompressedSize?: number } };
    const size = internal._data?.uncompressedSize ?? 0;
    rawFiles.push({ path: normalized, rawPath: relativePath, size });
  });

  if (rawFiles.length > maxEntries) {
    return {
      entries: [],
      tree: [],
      missingRequired: [],
      totalEntryCount: rawFiles.length,
      exceededLimit: 'entries',
      zip: null,
      rawPathByNormalized: {},
    };
  }

  const rawPathByNormalized: Record<string, string> = {};
  for (const f of rawFiles) {
    rawPathByNormalized[f.path] = f.rawPath;
  }

  const { matchedPaths, missingRequired } = matchRequiredEntries(
    rawFiles.map((f) => f.path),
    options?.requiredEntries,
  );

  const entries: ZipTreeEntry[] = rawFiles.map((f) => ({
    path: f.path,
    name: f.path.split('/').pop() ?? f.path,
    size: f.size,
    kind: detectPreviewKind(f.path),
    isRequired: matchedPaths.has(f.path),
  }));

  const tree = buildZipTree(entries);
  return {
    entries,
    tree,
    missingRequired,
    totalEntryCount: entries.length,
    exceededLimit: null,
    zip,
    rawPathByNormalized,
  };
}

const FORBIDDEN_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'option',
  'svg',
  'math',
  'link',
  'meta',
  'base',
  'noscript',
  'template',
]);

const ALLOWED_TAGS = new Set([
  'p',
  'br',
  'hr',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'ins',
  'sub',
  'sup',
  'blockquote',
  'pre',
  'code',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  'colgroup',
  'col',
  'a',
  'img',
  'span',
  'div',
  'figure',
  'figcaption',
]);

function isSafeHref(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('#')) return true;
  const lower = trimmed.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
  return (
    lower.startsWith('http://') ||
    lower.startsWith('https://') ||
    lower.startsWith('mailto:')
  );
}

function isSafeImageSrc(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const lower = trimmed.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
  return (
    lower.startsWith('data:image/png;base64,') ||
    lower.startsWith('data:image/jpeg;base64,') ||
    lower.startsWith('data:image/jpg;base64,') ||
    lower.startsWith('data:image/webp;base64,') ||
    lower.startsWith('data:image/gif;base64,') ||
    lower.startsWith('blob:') ||
    lower.startsWith('https://')
  );
}

function sanitizeDomNode(node: Node, doc: Document): Node | null {
  if (node.nodeType === 3) {
    return doc.createTextNode(node.textContent ?? '');
  }
  if (node.nodeType !== 1) {
    return null;
  }
  const el = node as Element;
  const tag = el.tagName.toLowerCase();

  if (FORBIDDEN_TAGS.has(tag)) {
    return null;
  }

  if (!ALLOWED_TAGS.has(tag)) {
    const frag = doc.createDocumentFragment();
    for (const child of Array.from(el.childNodes)) {
      const cleanChild = sanitizeDomNode(child, doc);
      if (cleanChild) frag.appendChild(cleanChild);
    }
    return frag;
  }

  const cleanEl = doc.createElement(tag);

  if (tag === 'a') {
    const href = el.getAttribute('href');
    if (href && isSafeHref(href)) {
      cleanEl.setAttribute('href', href.trim());
      if (!href.trim().startsWith('#')) {
        cleanEl.setAttribute('target', '_blank');
        cleanEl.setAttribute('rel', 'noopener noreferrer');
      }
    }
  } else if (tag === 'img') {
    const src = el.getAttribute('src');
    if (!src || !isSafeImageSrc(src)) {
      return null;
    }
    cleanEl.setAttribute('src', src.trim());
    const alt = el.getAttribute('alt');
    if (alt) cleanEl.setAttribute('alt', alt);
  } else if (tag === 'td' || tag === 'th') {
    const colspan = el.getAttribute('colspan');
    const rowspan = el.getAttribute('rowspan');
    if (colspan && /^\d+$/.test(colspan)) cleanEl.setAttribute('colspan', colspan);
    if (rowspan && /^\d+$/.test(rowspan)) cleanEl.setAttribute('rowspan', rowspan);
  }

  for (const child of Array.from(el.childNodes)) {
    const cleanChild = sanitizeDomNode(child, doc);
    if (cleanChild) cleanEl.appendChild(cleanChild);
  }

  return cleanEl;
}

/**
 * Lọc HTML sinh từ `.docx` (mammoth) theo whitelist nghiêm ngặt để chống XSS tuyệt đối.
 */
export function sanitizePreviewHtml(rawHtml: string): string {
  if (!rawHtml) return '';
  if (typeof DOMParser !== 'undefined') {
    const parser = new DOMParser();
    const parsed = parser.parseFromString(rawHtml, 'text/html');
    const outDoc = parsed.implementation.createHTMLDocument('');
    const container = outDoc.createElement('div');
    for (const child of Array.from(parsed.body.childNodes)) {
      const clean = sanitizeDomNode(child, outDoc);
      if (clean) container.appendChild(clean);
    }
    return container.innerHTML;
  }

  // Fallback cực đoan cho môi trường không có DOMParser
  return rawHtml
    .replace(/<(script|style|iframe|object|embed|svg|math)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');
}

export function formatPreviewFileSize(bytes: number | null | undefined): string {
  if (bytes == null || Number.isNaN(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function findMatchingLineNumbers(content: string, query: string): Set<number> {
  const matches = new Set<number>();
  const needle = query.trim().toLowerCase();
  if (!needle) return matches;
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].toLowerCase().includes(needle)) {
      matches.add(i + 1);
    }
  }
  return matches;
}

export async function safeCopyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback sang execCommand bên dưới (LAN HTTP không có secure context).
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function triggerFileDownload(url: string, fileName: string): void {
  if (typeof document === 'undefined') return;
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName || 'submission';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Đọc ArrayBuffer từ Blob an toàn trên cả trình duyệt cũ và jsdom (nơi `blob.arrayBuffer` có thể chưa tồn tại).
 */
export function readBlobArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(reader.result);
      } else {
        reject(new Error('Không thể đọc dữ liệu nhị phân từ tệp.'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('Không thể đọc dữ liệu từ tệp.'));
    reader.readAsArrayBuffer(blob);
  });
}
