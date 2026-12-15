'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileArchive,
  FileCode2,
  FileImage,
  FileText,
  Folder,
  FolderOpen,
  RefreshCw,
  RotateCw,
  Search,
  WrapText,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { ExtractTreeNode } from '@/lib/api/submission-browse';
import { cn } from '@/lib/utils';
import {
  detectPreviewKind,
  findMatchingLineNumbers,
  formatPreviewFileSize,
  safeCopyToClipboard,
  triggerFileDownload,
  type PreviewKind,
  type ZipTreeNode,
} from './submission-preview-utils';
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


export {
  collectInitialExpanded,
  convertExtractTree,
  findFirstFilePath,
  FileIcon,
  CodeViewer,
  ImageViewer,
  FallbackCard,
  TreeList,
};
