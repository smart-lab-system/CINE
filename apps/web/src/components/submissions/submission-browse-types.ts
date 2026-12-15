'use client';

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

export type LeafContent =
  | { kind: 'loading' }
  | { kind: 'code'; fileName: string; text: string; size: number }
  | { kind: 'pdf'; fileName: string; blobUrl: string; size: number }
  | { kind: 'docx'; fileName: string; html: string; size: number }
  | { kind: 'image'; fileName: string; blobUrl: string; size: number }
  | {
      kind: 'fallback';
      fileName: string;
      size: number | null;
      reason: string;
      downloadUrl?: string | null;
      canRetry?: boolean;
    };

export async function defaultFetchBlob(url: string): Promise<Blob> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Không tải được tệp bài nộp (HTTP ${res.status})`);
  }
  return res.blob();
}
