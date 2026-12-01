'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import mammoth from 'mammoth';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  FileCode2,
  FileImage,
  FileText,
  Folder,
  FolderOpen,
  Loader2,
  RefreshCw,
  RotateCw,
  Search,
  WrapText,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  getSubmissionBrowse,
  getSubmissionBrowseFile,
  requestSubmissionExtract,
  type ExtractTreeNode,
} from '@/lib/api/submission-browse';
import { cn } from '@/lib/utils';
import {
  MAX_TEXT_PREVIEW_BYTES,
  MAX_ZIP_ENTRIES,
  MAX_ZIP_PREVIEW_BYTES,
  detectPreviewKind,
  findMatchingLineNumbers,
  formatPreviewFileSize,
  inspectZipBlob,
  isProbablyText,
  readBlobArrayBuffer,
  safeCopyToClipboard,
  sanitizePreviewHtml,
  triggerFileDownload,
  type PreviewKind,
  type ZipInspectionResult,
  type ZipTreeNode,
} from './submission-preview-utils';

export interface SubmissionPreviewItem {
  id: string;
  studentMssv: string;
  studentName: string;
  statusLabel?: string;
  statusVariant?: 'default' | 'accent' | 'success' | 'warning' | 'destructive' | 'info' | 'outline';
  fileName?: string | null;
  fileSizeBytes?: number | null;
  submittedAtLabel?: string | null;
  currentScore?: number | null;
  archiveCheckStatus?: string | null;
  archiveCheckError?: string | null;
  requiredEntries?: string[];
  downloadUrl?: string | null;
  resolveDownload?: () => Promise<{ downloadUrl: string; fileName: string }>;
  resultId?: string;
}

export interface SubmissionPreviewModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: SubmissionPreviewItem[];
  activeIndex: number;
  onActiveIndexChange?: (nextIndex: number) => void;
  onCloseAutoFocus?: (event: Event) => void;
  fetchBlob?: (url: string) => Promise<Blob>;
}

type LeafContent =
  | { kind: 'loading' }
  | { kind: 'code'; fileName: string; text: string; size: number }
  | { kind: 'pdf'; fileName: string; blobUrl: string; size: number }
  | { kind: 'docx'; fileName: string; html: string; size: number }
  | { kind: 'image'; fileName: string; blobUrl: string; size: number }
  | { kind: 'fallback'; fileName: string; size: number | null; reason: string; downloadUrl?: string | null; canRetry?: boolean };

async function defaultFetchBlob(url: string): Promise<Blob> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Không tải được tệp bài nộp (HTTP ${res.status})`);
  }
  return res.blob();
}

function collectInitialExpanded(nodes: ZipTreeNode[], depth = 0, out = new Set<string>()): Set<string> {
  for (const node of nodes) {
    if (node.type === 'dir') {
      if (depth < 2) out.add(node.path);
      collectInitialExpanded(node.children, depth + 1, out);
    }
  }
  return out;
}

function convertExtractTree(nodes: ExtractTreeNode[], prefix = ''): ZipTreeNode[] {
  return nodes.map((node) => {
    const path = prefix ? `${prefix}/${node.name}` : node.name;
    if (node.type === 'dir') {
      return {
        type: 'dir',
        name: node.name,
        path,
        children: convertExtractTree(node.children, path),
      };
    }
    return {
      type: 'file',
      name: node.name,
      path,
      size: node.size,
      kind: detectPreviewKind(node.name),
      isRequired: false,
    };
  });
}

function findFirstFilePath(nodes: ZipTreeNode[]): string | null {
  for (const node of nodes) {
    if (node.type === 'file') return node.path;
  }
  for (const node of nodes) {
    if (node.type === 'dir') {
      const hit = findFirstFilePath(node.children);
      if (hit) return hit;
    }
  }
  return null;
}

function FileIcon({ kind }: { kind: PreviewKind }) {
  if (kind === 'code') return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />;
  if (kind === 'image') return <FileImage className="h-3.5 w-3.5 shrink-0 text-info" aria-hidden="true" />;
  if (kind === 'zip' || kind === 'rar') {
    return <FileArchive className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />;
  }
  return <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />;
}

function CodeViewer({
  fileName,
  text,
  size,
  onDownloadLeaf,
}: {
  fileName: string;
  text: string;
  size: number;
  onDownloadLeaf?: () => void;
}) {
  const [query, setQuery] = useState('');
  const [wrap, setWrap] = useState(false);
  const [fontSize, setFontSize] = useState(13);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setQuery('');
    setCopied(false);
  }, [fileName, text]);

  const lines = useMemo(() => text.split(/\r?\n/), [text]);
  const matchedLines = useMemo(() => findMatchingLineNumbers(text, query), [text, query]);

  const handleCopy = async () => {
    const ok = await safeCopyToClipboard(text);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <FileCode2 className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <span className="truncate font-mono text-caption font-medium text-foreground">{fileName}</span>
          <span className="text-caption text-muted-foreground tabular-nums">
            {lines.length} dòng · {formatPreviewFileSize(size)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              aria-label="Tìm trong tệp"
              placeholder="Tìm trong tệp..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-7 w-40 pl-7 pr-2 text-caption"
            />
          </div>
          {query.trim() !== '' && (
            <span className="text-caption text-muted-foreground tabular-nums" data-testid="code-match-count">
              {matchedLines.size} dòng khớp
            </span>
          )}
          <Button
            type="button"
            size="sm"
            variant={wrap ? 'default' : 'outline'}
            className="h-7 px-2 text-caption"
            aria-pressed={wrap}
            onClick={() => setWrap((prev) => !prev)}
          >
            <WrapText className="h-3.5 w-3.5" aria-hidden="true" />
            Wrap
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-caption"
            aria-label="Giảm cỡ chữ"
            onClick={() => setFontSize((s) => Math.max(11, s - 1))}
          >
            A-
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-caption"
            aria-label="Tăng cỡ chữ"
            onClick={() => setFontSize((s) => Math.min(18, s + 1))}
          >
            A+
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-caption"
            onClick={() => void handleCopy()}
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-success-strong" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {copied ? 'Đã chép' : 'Sao chép'}
          </Button>
          {onDownloadLeaf && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2 text-caption"
              onClick={onDownloadLeaf}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Tải tệp
            </Button>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-0" data-testid="code-viewer-body">
        <table className="w-full border-collapse font-mono" style={{ fontSize: `${fontSize}px`, lineHeight: 1.55 }}>
          <tbody>
            {lines.map((line, index) => {
              const lineNo = index + 1;
              const isMatch = matchedLines.has(lineNo);
              return (
                <tr
                  key={lineNo}
                  data-matched={isMatch ? 'true' : undefined}
                  className={cn(isMatch && 'bg-warning/15')}
                >
                  <td className="w-12 select-none border-r border-border/60 bg-muted/30 px-2.5 py-0.5 text-right text-muted-foreground tabular-nums align-top">
                    {lineNo}
                  </td>
                  <td
                    className={cn(
                      'px-3 py-0.5 text-foreground align-top',
                      wrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre',
                    )}
                  >
                    {line || ' '}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ImageViewer({
  fileName,
  blobUrl,
  size,
}: {
  fileName: string;
  blobUrl: string;
  size: number;
}) {
  const [zoom, setZoom] = useState(100);
  const [rotation, setRotation] = useState(0);

  useEffect(() => {
    setZoom(100);
    setRotation(0);
  }, [blobUrl]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <FileImage className="h-4 w-4 shrink-0 text-info" aria-hidden="true" />
          <span className="truncate font-mono text-caption font-medium text-foreground">{fileName}</span>
          <span className="text-caption text-muted-foreground tabular-nums">{formatPreviewFileSize(size)}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-caption"
            aria-label="Thu nhỏ"
            onClick={() => setZoom((z) => Math.max(50, z - 25))}
          >
            <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <span className="w-11 text-center text-caption text-foreground tabular-nums" data-testid="image-zoom-value">
            {zoom}%
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-caption"
            aria-label="Phóng to"
            onClick={() => setZoom((z) => Math.min(200, z + 25))}
          >
            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-caption"
            aria-label="Xoay 90 độ"
            onClick={() => setRotation((r) => (r + 90) % 360)}
          >
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
            Xoay 90°
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-caption"
            onClick={() => {
              setZoom(100);
              setRotation(0);
            }}
          >
            Vừa khung
          </Button>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[radial-gradient(hsl(var(--border))_1px,transparent_1px)] [background-size:16px_16px] p-6">
        <img
          src={blobUrl}
          alt={fileName}
          data-testid="preview-image"
          style={{
            transform: `scale(${zoom / 100}) rotate(${rotation}deg)`,
          }}
          className="max-h-full max-w-full rounded border border-border bg-card object-contain shadow-sm transition-transform duration-150 motion-reduce:transition-none"
        />
      </div>
    </div>
  );
}

function FallbackCard({
  fileName,
  size,
  reason,
  downloadUrl,
  onDownload,
  onRetry,
}: {
  fileName: string;
  size: number | null;
  reason: string;
  downloadUrl?: string | null;
  onDownload?: () => void;
  onRetry?: () => void;
}) {
  return (
    <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-3 p-6 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full border border-border bg-muted/50 text-warning-strong">
        <AlertTriangle className="h-6 w-6" aria-hidden="true" />
      </div>
      <div className="flex max-w-md flex-col gap-1">
        <p className="font-mono text-small font-semibold text-foreground break-all">{fileName}</p>
        {size != null && (
          <p className="text-caption text-muted-foreground tabular-nums">{formatPreviewFileSize(size)}</p>
        )}
        <p className="mt-1 text-body text-muted-foreground">{reason}</p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {onRetry && (
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Thử lại
          </Button>
        )}
        {(onDownload || downloadUrl) && (
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => {
              if (onDownload) {
                onDownload();
              } else if (downloadUrl) {
                triggerFileDownload(downloadUrl, fileName);
              }
            }}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Tải về máy để kiểm tra
          </Button>
        )}
      </div>
    </div>
  );
}

function TreeList({
  nodes,
  depth,
  expanded,
  selectedPath,
  onToggleDir,
  onSelectFile,
}: {
  nodes: ZipTreeNode[];
  depth: number;
  expanded: Set<string>;
  selectedPath: string | null;
  onToggleDir: (path: string) => void;
  onSelectFile: (path: string) => void;
}) {
  return (
    <>
      {nodes.map((node) => {
        if (node.type === 'dir') {
          const isOpen = expanded.has(node.path);
          return (
            <div key={node.path}>
              <button
                type="button"
                onClick={() => onToggleDir(node.path)}
                style={{ paddingLeft: `${depth * 12 + 8}px` }}
                className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-caption text-foreground hover:bg-muted/70"
              >
                {isOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                )}
                {isOpen ? (
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
                ) : (
                  <Folder className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                )}
                <span className="truncate font-mono">{node.name}</span>
              </button>
              {isOpen && (
                <TreeList
                  nodes={node.children}
                  depth={depth + 1}
                  expanded={expanded}
                  selectedPath={selectedPath}
                  onToggleDir={onToggleDir}
                  onSelectFile={onSelectFile}
                />
              )}
            </div>
          );
        }

        const isSelected = selectedPath === node.path;
        return (
          <button
            key={node.path}
            type="button"
            onClick={() => onSelectFile(node.path)}
            style={{ paddingLeft: `${depth * 12 + 22}px` }}
            className={cn(
              'flex w-full items-center justify-between gap-1.5 rounded px-2 py-1 text-left text-caption transition-colors',
              isSelected
                ? 'bg-accent/15 font-medium text-foreground'
                : 'text-foreground/90 hover:bg-muted/70',
            )}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <FileIcon kind={node.kind} />
              <span className="truncate font-mono">{node.name}</span>
            </span>
            {node.isRequired && (
              <span className="shrink-0 text-success-strong" title="Có trong danh sách bắt buộc">
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            )}
          </button>
        );
      })}
    </>
  );
}

export function SubmissionPreviewModal({
  open,
  onOpenChange,
  items,
  activeIndex,
  onActiveIndexChange,
  onCloseAutoFocus,
  fetchBlob = defaultFetchBlob,
}: SubmissionPreviewModalProps) {
  const safeIndex = Math.max(0, Math.min(activeIndex, Math.max(0, items.length - 1)));
  const item = items[safeIndex] ?? null;

  const [reloadNonce, setReloadNonce] = useState(0);
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [resolvedFileName, setResolvedFileName] = useState<string>('');
  const [resolvedSize, setResolvedSize] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingRoot, setLoadingRoot] = useState(false);

  // Archive state (ZIP client-side or RAR server-side)
  const [archiveMode, setArchiveMode] = useState<'none' | 'zip' | 'rar'>('none');
  const [zipData, setZipData] = useState<ZipInspectionResult | null>(null);
  const [rarTree, setRarTree] = useState<ZipTreeNode[]>([]);
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => new Set());
  const [selectedArchivePath, setSelectedArchivePath] = useState<string | null>(null);
  const [leafContent, setLeafContent] = useState<LeafContent | null>(null);

  const activeBlobUrlsRef = useRef<string[]>([]);

  const revokeAllBlobUrls = useCallback(() => {
    for (const url of activeBlobUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    activeBlobUrlsRef.current = [];
  }, []);

  const registerBlobUrl = useCallback((blob: Blob) => {
    const url = URL.createObjectURL(blob);
    activeBlobUrlsRef.current.push(url);
    return url;
  }, []);

  const renderLeafFromBlob = useCallback(
    async (fileName: string, blob: Blob, fallbackDownloadUrl?: string | null): Promise<LeafContent> => {
      const kind = detectPreviewKind(fileName, blob.type);

      if (kind === 'pdf') {
        const blobUrl = registerBlobUrl(blob);
        return { kind: 'pdf', fileName, blobUrl, size: blob.size };
      }

      if (kind === 'image') {
        const blobUrl = registerBlobUrl(blob);
        return { kind: 'image', fileName, blobUrl, size: blob.size };
      }

      if (kind === 'docx') {
        const arrayBuffer = await readBlobArrayBuffer(blob);
        const converted = await mammoth.convertToHtml({ arrayBuffer });
        const cleanHtml = sanitizePreviewHtml(converted.value);
        return { kind: 'docx', fileName, html: cleanHtml, size: blob.size };
      }

      if (kind === 'code') {
        if (blob.size > MAX_TEXT_PREVIEW_BYTES) {
          return {
            kind: 'fallback',
            fileName,
            size: blob.size,
            reason: `Tệp vượt quá giới hạn xem trước trực tiếp (${formatPreviewFileSize(MAX_TEXT_PREVIEW_BYTES)}). Vui lòng tải về máy để mở.`,
            downloadUrl: fallbackDownloadUrl,
          };
        }
        const buffer = await readBlobArrayBuffer(blob);
        const bytes = new Uint8Array(buffer);
        if (!isProbablyText(fileName, bytes)) {
          return {
            kind: 'fallback',
            fileName,
            size: blob.size,
            reason: 'Tệp chứa dữ liệu nhị phân, không thể hiển thị dạng văn bản.',
            downloadUrl: fallbackDownloadUrl,
          };
        }
        const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        return { kind: 'code', fileName, text, size: blob.size };
      }

      // Binary or nested archive
      return {
        kind: 'fallback',
        fileName,
        size: blob.size,
        reason: 'Định dạng tệp nhị phân không hỗ trợ xem trước trực tiếp trên trình duyệt.',
        downloadUrl: fallbackDownloadUrl,
      };
    },
    [registerBlobUrl],
  );

  // Cleanup all Blob URLs when modal closes or unmounts
  useEffect(() => {
    if (!open) {
      revokeAllBlobUrls();
    }
    return () => {
      revokeAllBlobUrls();
    };
  }, [open, revokeAllBlobUrls]);

  // Main loader whenever modal opens, active item changes, or retry is clicked
  useEffect(() => {
    if (!open || !item) return;

    let cancelled = false;
    revokeAllBlobUrls();
    setLoadError(null);
    setLoadingRoot(true);
    setArchiveMode('none');
    setZipData(null);
    setRarTree([]);
    setSelectedArchivePath(null);
    setLeafContent(null);

    const run = async () => {
      try {
        let downloadUrl = item.downloadUrl ?? null;
        let fileName = item.fileName ?? 'submission';

        if (!downloadUrl && item.resolveDownload) {
          const resolved = await item.resolveDownload();
          if (cancelled) return;
          downloadUrl = resolved.downloadUrl;
          fileName = resolved.fileName || fileName;
        }

        if (cancelled) return;
        setResolvedUrl(downloadUrl);
        setResolvedFileName(fileName);
        setResolvedSize(item.fileSizeBytes ?? null);

        const kind = detectPreviewKind(fileName);

        // Nếu bài nén đã biết là unreadable/failed ở backend
        if (
          (kind === 'zip' || kind === 'rar') &&
          item.archiveCheckStatus &&
          (item.archiveCheckStatus === 'unreadable' || item.archiveCheckStatus === 'failed')
        ) {
          setLeafContent({
            kind: 'fallback',
            fileName,
            size: item.fileSizeBytes ?? null,
            reason:
              item.archiveCheckError?.trim() ||
              'Tệp nén không đọc được hoặc bị hỏng cấu trúc.',
            downloadUrl,
          });
          setLoadingRoot(false);
          return;
        }

        // Nhóm 2: RAR qua API submission-browse nếu có resultId
        if (kind === 'rar') {
          if (item.resultId) {
            try {
              let browse = await getSubmissionBrowse(item.resultId);
              if (cancelled) return;
              if (browse.status === 'none') {
                await requestSubmissionExtract(item.resultId);
                if (cancelled) return;
                browse = await getSubmissionBrowse(item.resultId);
              }
              if (cancelled) return;
              if (browse.status === 'ready' && browse.tree?.root) {
                const converted = convertExtractTree(browse.tree.root);
                setArchiveMode('rar');
                setRarTree(converted);
                setExpandedDirs(collectInitialExpanded(converted));
                const firstFile = findFirstFilePath(converted);
                setSelectedArchivePath(firstFile);
                setLoadingRoot(false);
                return;
              }
              const isExtracting = browse.status === 'pending' || browse.status === 'extracting';
              setLeafContent({
                kind: 'fallback',
                fileName,
                size: item.fileSizeBytes ?? null,
                reason:
                  browse.error ||
                  (isExtracting
                    ? 'Máy chủ đang giải nén tệp .rar, vui lòng thử lại sau giây lát hoặc tải về máy.'
                    : 'Không thể xem trực tiếp nội dung tệp .rar này.'),
                downloadUrl,
                canRetry: isExtracting,
              });
              setLoadingRoot(false);
              return;
            } catch {
              if (cancelled) return;
              setLeafContent({
                kind: 'fallback',
                fileName,
                size: item.fileSizeBytes ?? null,
                reason: 'Không thể giải nén tệp .rar trên máy chủ. Vui lòng tải về máy để kiểm tra.',
                downloadUrl,
              });
              setLoadingRoot(false);
              return;
            }
          }

          setLeafContent({
            kind: 'fallback',
            fileName,
            size: item.fileSizeBytes ?? null,
            reason: 'Trình duyệt không hỗ trợ giải nén trực tiếp định dạng .rar. Vui lòng tải về máy.',
            downloadUrl,
          });
          setLoadingRoot(false);
          return;
        }

        if (!downloadUrl) {
          setLoadError('Không có đường dẫn tải bài nộp cho sinh viên này.');
          setLoadingRoot(false);
          return;
        }

        // Kiểm tra nhanh kích thước trước khi tải nếu đã biết metadata
        if (kind === 'code' && item.fileSizeBytes != null && item.fileSizeBytes > MAX_TEXT_PREVIEW_BYTES) {
          setLeafContent({
            kind: 'fallback',
            fileName,
            size: item.fileSizeBytes,
            reason: `Tệp vượt quá giới hạn xem trước trực tiếp (${formatPreviewFileSize(MAX_TEXT_PREVIEW_BYTES)}). Vui lòng tải về máy để mở.`,
            downloadUrl,
          });
          setLoadingRoot(false);
          return;
        }

        if (kind === 'zip' && item.fileSizeBytes != null && item.fileSizeBytes > MAX_ZIP_PREVIEW_BYTES) {
          setLeafContent({
            kind: 'fallback',
            fileName,
            size: item.fileSizeBytes,
            reason: `Gói .zip vượt giới hạn giải nén trực tiếp (${formatPreviewFileSize(MAX_ZIP_PREVIEW_BYTES)}). Vui lòng tải về máy.`,
            downloadUrl,
          });
          setLoadingRoot(false);
          return;
        }

        if (kind === 'binary') {
          setLeafContent({
            kind: 'fallback',
            fileName,
            size: item.fileSizeBytes ?? null,
            reason: 'Định dạng tệp nhị phân không hỗ trợ xem trước trực tiếp trên trình duyệt.',
            downloadUrl,
          });
          setLoadingRoot(false);
          return;
        }

        const blob = await fetchBlob(downloadUrl);
        if (cancelled) return;
        setResolvedSize(blob.size);

        // Nhóm 1: ZIP client-side qua jszip
        if (kind === 'zip') {
          try {
            const inspected = await inspectZipBlob(blob, {
              requiredEntries: item.requiredEntries,
            });
            if (cancelled) return;

            if (inspected.exceededLimit === 'size') {
              setLeafContent({
                kind: 'fallback',
                fileName,
                size: blob.size,
                reason: `Gói .zip vượt giới hạn giải nén trực tiếp (${formatPreviewFileSize(MAX_ZIP_PREVIEW_BYTES)}). Vui lòng tải về máy.`,
                downloadUrl,
              });
              setLoadingRoot(false);
              return;
            }

            if (inspected.exceededLimit === 'entries') {
              setLeafContent({
                kind: 'fallback',
                fileName,
                size: blob.size,
                reason: `Gói .zip có ${inspected.totalEntryCount} tệp (vượt giới hạn ${MAX_ZIP_ENTRIES} tệp để bảo vệ trình duyệt). Vui lòng tải về máy.`,
                downloadUrl,
              });
              setLoadingRoot(false);
              return;
            }

            setArchiveMode('zip');
            setZipData(inspected);
            setExpandedDirs(collectInitialExpanded(inspected.tree));
            const firstFile = findFirstFilePath(inspected.tree);
            setSelectedArchivePath(firstFile);
            if (!firstFile) {
              setLeafContent({
                kind: 'fallback',
                fileName,
                size: blob.size,
                reason: 'Gói .zip không chứa tệp nào có thể hiển thị.',
                downloadUrl,
              });
            }
            setLoadingRoot(false);
            return;
          } catch {
            if (cancelled) return;
            setLeafContent({
              kind: 'fallback',
              fileName,
              size: blob.size,
              reason: 'Tệp .zip bị hỏng hoặc không đúng chuẩn nén. Vui lòng tải về máy để kiểm tra.',
              downloadUrl,
            });
            setLoadingRoot(false);
            return;
          }
        }

        // Nhóm 3, 4, 5, 6: Code / PDF / DOCX / Image
        const leaf = await renderLeafFromBlob(fileName, blob, downloadUrl);
        if (cancelled) return;
        setLeafContent(leaf);
        setLoadingRoot(false);
      } catch (err) {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Không tải được bài nộp.');
        setLoadingRoot(false);
      }
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [open, item, reloadNonce, fetchBlob, renderLeafFromBlob, revokeAllBlobUrls]);

  // Load selected inner file inside ZIP or RAR
  useEffect(() => {
    if (!open || !selectedArchivePath) return;
    if (archiveMode === 'none') return;

    let cancelled = false;
    revokeAllBlobUrls();
    setLeafContent({ kind: 'loading' });

    const loadInner = async () => {
      try {
        if (archiveMode === 'zip' && zipData?.zip) {
          const rawKey = zipData.rawPathByNormalized[selectedArchivePath] ?? selectedArchivePath;
          const entryMeta = zipData.entries.find((e) => e.path === selectedArchivePath);
          if (entryMeta && entryMeta.size > MAX_ZIP_PREVIEW_BYTES) {
            setLeafContent({
              kind: 'fallback',
              fileName: selectedArchivePath,
              size: entryMeta.size,
              reason: `Tệp bên trong gói .zip vượt giới hạn giải nén (${formatPreviewFileSize(MAX_ZIP_PREVIEW_BYTES)}). Vui lòng tải gói về máy.`,
              downloadUrl: resolvedUrl,
            });
            return;
          }
          const zipObj = zipData.zip.file(rawKey);
          if (!zipObj) {
            setLeafContent({
              kind: 'fallback',
              fileName: selectedArchivePath,
              size: null,
              reason: 'Không tìm thấy tệp trong gói .zip.',
              downloadUrl: resolvedUrl,
            });
            return;
          }
          const blob = await zipObj.async('blob');
          if (cancelled) return;
          const leaf = await renderLeafFromBlob(selectedArchivePath, blob, resolvedUrl);
          if (!cancelled) setLeafContent(leaf);
          return;
        }

        if (archiveMode === 'rar' && item?.resultId) {
          const meta = await getSubmissionBrowseFile(item.resultId, selectedArchivePath);
          if (cancelled) return;
          const blob = await fetchBlob(meta.downloadUrl);
          if (cancelled) return;
          const leaf = await renderLeafFromBlob(selectedArchivePath, blob, meta.downloadUrl);
          if (!cancelled) setLeafContent(leaf);
        }
      } catch (err) {
        if (cancelled) return;
        setLeafContent({
          kind: 'fallback',
          fileName: selectedArchivePath,
          size: null,
          reason: err instanceof Error ? err.message : 'Không đọc được tệp này.',
          downloadUrl: resolvedUrl,
        });
      }
    };

    void loadInner();
    return () => {
      cancelled = true;
    };
  }, [open, archiveMode, selectedArchivePath, zipData, item?.resultId, fetchBlob, renderLeafFromBlob, resolvedUrl, revokeAllBlobUrls]);

  const handleToggleDir = useCallback((path: string) => {
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const handleDownloadPrimary = useCallback(() => {
    if (!resolvedUrl) return;
    triggerFileDownload(resolvedUrl, resolvedFileName || 'submission');
  }, [resolvedUrl, resolvedFileName]);

  const handleOpenNewTab = useCallback(() => {
    if (!resolvedUrl) return;
    window.open(resolvedUrl, '_blank', 'noopener,noreferrer');
  }, [resolvedUrl]);

  const handleDownloadSelectedZipLeaf = useCallback(async () => {
    if (archiveMode !== 'zip' || !zipData?.zip || !selectedArchivePath) return;
    const rawKey = zipData.rawPathByNormalized[selectedArchivePath] ?? selectedArchivePath;
    const file = zipData.zip.file(rawKey);
    if (!file) return;
    const blob = await file.async('blob');
    const url = URL.createObjectURL(blob);
    triggerFileDownload(url, selectedArchivePath.split('/').pop() ?? 'file');
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [archiveMode, zipData, selectedArchivePath]);

  if (!item) return null;

  const canNavigate = items.length > 1 && Boolean(onActiveIndexChange);
  const canPrev = canNavigate && safeIndex > 0;
  const canNext = canNavigate && safeIndex < items.length - 1;
  const treeNodes = archiveMode === 'zip' ? zipData?.tree ?? [] : archiveMode === 'rar' ? rarTree : [];
  const missingRequired = archiveMode === 'zip' ? zipData?.missingRequired ?? [] : [];

  const renderLeafPane = () => {
    if (loadingRoot || leafContent?.kind === 'loading') {
      return (
        <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-2 text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin text-accent" aria-hidden="true" />
          <p className="text-small">Đang tải bài nộp...</p>
        </div>
      );
    }

    if (loadError) {
      return (
        <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-3 p-6 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full border border-danger/30 bg-danger/10 text-danger-strong">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </div>
          <p role="alert" className="max-w-md text-body text-foreground">
            {loadError}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setReloadNonce((n) => n + 1)}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Thử lại
            </Button>
            {resolvedUrl && (
              <Button type="button" size="sm" variant="default" onClick={handleDownloadPrimary}>
                <Download className="h-4 w-4" aria-hidden="true" />
                Tải về máy
              </Button>
            )}
          </div>
        </div>
      );
    }

    if (!leafContent) return null;

    if (leafContent.kind === 'code') {
      return (
        <CodeViewer
          fileName={leafContent.fileName}
          text={leafContent.text}
          size={leafContent.size}
          onDownloadLeaf={archiveMode === 'zip' ? () => void handleDownloadSelectedZipLeaf() : undefined}
        />
      );
    }

    if (leafContent.kind === 'pdf') {
      return (
        <div className="flex h-full min-h-0 flex-col bg-surface">
          <iframe
            src={leafContent.blobUrl}
            title={leafContent.fileName}
            data-testid="preview-pdf-iframe"
            className="h-full min-h-[420px] w-full flex-1 border-0 bg-surface"
          />
        </div>
      );
    }

    if (leafContent.kind === 'docx') {
      return (
        <div className="h-full min-h-0 overflow-auto bg-muted/30 p-4 sm:p-6">
          <article
            data-testid="preview-docx-content"
            className="mx-auto max-w-3xl rounded-lg border border-border bg-card p-6 text-body text-foreground shadow-sm [&_h1]:mb-3 [&_h1]:text-h1 [&_h2]:mb-2 [&_h2]:mt-4 [&_h2]:text-h2 [&_h3]:mb-2 [&_h3]:mt-3 [&_h3]:text-h3 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-2 [&_table]:my-3 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-border [&_td]:px-2.5 [&_td]:py-1.5 [&_th]:border [&_th]:border-border [&_th]:bg-muted/50 [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:text-left [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6"
            dangerouslySetInnerHTML={{ __html: leafContent.html }}
          />
        </div>
      );
    }

    if (leafContent.kind === 'image') {
      return (
        <ImageViewer
          fileName={leafContent.fileName}
          blobUrl={leafContent.blobUrl}
          size={leafContent.size}
        />
      );
    }

    return (
      <FallbackCard
        fileName={leafContent.fileName}
        size={leafContent.size}
        reason={leafContent.reason}
        downloadUrl={leafContent.downloadUrl ?? resolvedUrl}
        onDownload={resolvedUrl ? handleDownloadPrimary : undefined}
        onRetry={leafContent.canRetry ? () => setReloadNonce((n) => n + 1) : undefined}
      />
    );
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-foreground/45 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onCloseAutoFocus={onCloseAutoFocus}
          className="fixed left-1/2 top-1/2 z-50 flex h-[88vh] w-[96vw] max-w-6xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl focus:outline-none"
        >
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-4 py-3">
            <div className="flex min-w-0 flex-wrap items-center gap-3">
              {canNavigate && (
                <div className="flex items-center gap-1 rounded-md border border-border bg-surface p-0.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-caption"
                    disabled={!canPrev}
                    onClick={() => onActiveIndexChange?.(safeIndex - 1)}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    SV trước
                  </Button>
                  <span
                    className="px-1.5 text-caption font-medium text-muted-foreground tabular-nums"
                    data-testid="preview-nav-counter"
                  >
                    {safeIndex + 1}/{items.length}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-caption"
                    disabled={!canNext}
                    onClick={() => onActiveIndexChange?.(safeIndex + 1)}
                  >
                    SV sau
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              )}

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <DialogPrimitive.Title className="truncate text-h3 font-semibold text-foreground">
                    {item.studentName}
                  </DialogPrimitive.Title>
                  <span className="font-mono text-caption text-muted-foreground">
                    {item.studentMssv}
                  </span>
                  {item.statusLabel && (
                    <Badge variant={item.statusVariant ?? 'default'}>{item.statusLabel}</Badge>
                  )}
                </div>
                <p className="mt-0.5 truncate text-caption text-muted-foreground">
                  <span className="font-mono text-foreground/90">
                    {resolvedFileName || item.fileName || 'Chưa rõ tên tệp'}
                  </span>
                  {resolvedSize != null && ` · ${formatPreviewFileSize(resolvedSize)}`}
                  {item.submittedAtLabel && ` · Nộp ${item.submittedAtLabel}`}
                  {item.currentScore != null && ` · Điểm ${item.currentScore}`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!resolvedUrl}
                onClick={handleDownloadPrimary}
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Tải về máy
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!resolvedUrl}
                onClick={handleOpenNewTab}
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                Mở tab mới
              </Button>
              <DialogPrimitive.Close asChild>
                <Button type="button" size="icon" variant="ghost" aria-label="Đóng trình xem bài nộp">
                  <X className="h-4 w-4" aria-hidden="true" />
                </Button>
              </DialogPrimitive.Close>
            </div>
          </div>

          {/* Body */}
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
            {archiveMode !== 'none' && (
              <aside
                aria-label="Cây thư mục bài nộp"
                className="flex max-h-48 w-full shrink-0 flex-col border-b border-border bg-surface md:max-h-none md:w-64 md:border-b-0 md:border-r"
              >
                <div className="flex items-center justify-between border-b border-border/70 px-3 py-2">
                  <span className="text-caption font-semibold text-foreground">
                    Cấu trúc gói nộp
                  </span>
                  <span className="text-caption text-muted-foreground tabular-nums">
                    {archiveMode === 'zip' ? `${zipData?.totalEntryCount ?? 0} tệp` : 'RAR'}
                  </span>
                </div>
                {missingRequired.length > 0 && (
                  <div className="border-b border-border/70 bg-danger/10 px-3 py-2 text-caption text-danger-strong">
                    <p className="font-medium">Thiếu tệp bắt buộc:</p>
                    <ul className="mt-1 space-y-0.5 font-mono">
                      {missingRequired.map((req) => (
                        <li key={req} className="flex items-center gap-1 truncate">
                          <X className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">{req}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
                  <TreeList
                    nodes={treeNodes}
                    depth={0}
                    expanded={expandedDirs}
                    selectedPath={selectedArchivePath}
                    onToggleDir={handleToggleDir}
                    onSelectFile={setSelectedArchivePath}
                  />
                </div>
              </aside>
            )}

            <div className="min-h-0 min-w-0 flex-1 overflow-hidden">{renderLeafPane()}</div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
