'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import mammoth from 'mammoth';
import {
  AlertTriangle,
  Download,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  getSubmissionBrowse,
  getSubmissionBrowseFile,
  requestSubmissionExtract,
} from '@/lib/api/submission-browse';
import {
  MAX_TEXT_PREVIEW_BYTES,
  MAX_ZIP_ENTRIES,
  MAX_ZIP_PREVIEW_BYTES,
  detectPreviewKind,
  formatPreviewFileSize,
  inspectZipBlob,
  isProbablyText,
  readBlobArrayBuffer,
  sanitizePreviewHtml,
  triggerFileDownload,
  type ZipInspectionResult,
  type ZipTreeNode,
} from './submission-preview-utils';
import {
  defaultFetchBlob,
  type LeafContent,
  type SubmissionPreviewItem,
} from './submission-browse-types';
import {
  CodeViewer,
  FallbackCard,
  ImageViewer,
  collectInitialExpanded,
  convertExtractTree,
  findFirstFilePath,
} from './submission-browse-viewers';

export type UseSubmissionBrowseResult = {
  loadingRoot: boolean;
  loadError: string | null;
  archiveMode: 'none' | 'zip' | 'rar';
  treeNodes: ZipTreeNode[];
  zipEntryCount: number;
  missingRequired: string[];
  expandedDirs: Set<string>;
  selectedPath: string | null;
  setSelectedPath: (path: string) => void;
  toggleDir: (path: string) => void;
  leafContent: LeafContent | null;
  resolvedUrl: string | null;
  resolvedFileName: string;
  resolvedSize: number | null;
  reload: () => void;
  downloadPrimary: () => void;
  openNewTab: () => void;
  renderLeafPane: () => ReactNode;
};

export function useSubmissionBrowse(opts: {
  item: SubmissionPreviewItem | null;
  active: boolean;
  fetchBlob?: (url: string) => Promise<Blob>;
}): UseSubmissionBrowseResult {
  const { item, active, fetchBlob = defaultFetchBlob } = opts;

  const [reloadNonce, setReloadNonce] = useState(0);
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [resolvedFileName, setResolvedFileName] = useState<string>('');
  const [resolvedSize, setResolvedSize] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingRoot, setLoadingRoot] = useState(false);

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

  useEffect(() => {
    if (!active) {
      revokeAllBlobUrls();
    }
    return () => {
      revokeAllBlobUrls();
    };
  }, [active, revokeAllBlobUrls]);

  useEffect(() => {
    if (!active || !item) return;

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
  }, [active, item, reloadNonce, fetchBlob, renderLeafFromBlob, revokeAllBlobUrls]);

  useEffect(() => {
    if (!active || !selectedArchivePath) return;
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
  }, [
    active,
    archiveMode,
    selectedArchivePath,
    zipData,
    item?.resultId,
    fetchBlob,
    renderLeafFromBlob,
    resolvedUrl,
    revokeAllBlobUrls,
  ]);

  const toggleDir = useCallback((path: string) => {
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const downloadPrimary = useCallback(() => {
    if (!resolvedUrl) return;
    triggerFileDownload(resolvedUrl, resolvedFileName || 'submission');
  }, [resolvedUrl, resolvedFileName]);

  const openNewTab = useCallback(() => {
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

  const treeNodes =
    archiveMode === 'zip' ? zipData?.tree ?? [] : archiveMode === 'rar' ? rarTree : [];
  const missingRequired = archiveMode === 'zip' ? zipData?.missingRequired ?? [] : [];

  const renderLeafPane = useCallback((): ReactNode => {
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
              <Button type="button" size="sm" variant="default" onClick={downloadPrimary}>
                <Download className="h-4 w-4" aria-hidden="true" />
                Tải về máy
              </Button>
            )}
          </div>
        </div>
      );
    }

    if (!leafContent) {
      return (
        <div className="flex h-full min-h-[200px] items-center justify-center p-6 text-center text-small text-muted-foreground">
          Chọn một tệp ở cột cấu trúc để xem nội dung.
        </div>
      );
    }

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
        onDownload={resolvedUrl ? downloadPrimary : undefined}
        onRetry={leafContent.canRetry ? () => setReloadNonce((n) => n + 1) : undefined}
      />
    );
  }, [
    loadingRoot,
    leafContent,
    loadError,
    resolvedUrl,
    downloadPrimary,
    archiveMode,
    handleDownloadSelectedZipLeaf,
  ]);

  return {
    loadingRoot,
    loadError,
    archiveMode,
    treeNodes,
    zipEntryCount: zipData?.totalEntryCount ?? 0,
    missingRequired,
    expandedDirs,
    selectedPath: selectedArchivePath,
    setSelectedPath: setSelectedArchivePath,
    toggleDir,
    leafContent,
    resolvedUrl,
    resolvedFileName,
    resolvedSize,
    reload: () => setReloadNonce((n) => n + 1),
    downloadPrimary,
    openNewTab,
    renderLeafPane,
  };
}
