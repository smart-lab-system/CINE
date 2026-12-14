'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  fetchCapturePngBlob,
  fetchCaptureRaw,
  fetchResultEvidence,
  fetchResultSourceSnapshot,
  fetchSessionEvidenceMatrix,
  fetchSessionReconciliation,
  runEvidencePlayground,
  saveReconcileDecision,
  toggleSessionEvidenceFlag,
} from '@/lib/api/grading-evidence';

export function useSessionEvidenceMatrix(sessionId: string | undefined) {
  return useQuery({
    queryKey: ['grading-evidence-matrix', sessionId],
    queryFn: () => fetchSessionEvidenceMatrix(sessionId!),
    enabled: Boolean(sessionId),
    staleTime: 15_000,
  });
}

export function useSessionReconciliation(sessionId: string | undefined, excludeFlagged: boolean) {
  return useQuery({
    queryKey: ['grading-evidence-reconciliation', sessionId, excludeFlagged],
    queryFn: () => fetchSessionReconciliation(sessionId!, excludeFlagged),
    enabled: Boolean(sessionId),
    staleTime: 15_000,
  });
}

export function useToggleEvidenceFlag(sessionId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ caseName, reason }: { caseName: string; reason?: string }) =>
      toggleSessionEvidenceFlag(sessionId, caseName, reason),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['grading-evidence-matrix', sessionId] });
      void qc.invalidateQueries({ queryKey: ['grading-evidence-reconciliation', sessionId] });
    },
  });
}

export function useSaveReconcileDecision(sessionId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ resultId, decision, note }: { resultId: string; decision: 'review' | 'kept'; note?: string }) =>
      saveReconcileDecision(resultId, decision, note),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['grading-evidence-reconciliation', sessionId] });
    },
  });
}

export function useResultEvidence(resultId: string | undefined) {
  return useQuery({
    queryKey: ['grading-result-evidence', resultId],
    queryFn: () => fetchResultEvidence(resultId!),
    enabled: Boolean(resultId),
    staleTime: 15_000,
  });
}

export function useResultSourceSnapshot(resultId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['grading-result-source-snapshot', resultId],
    queryFn: () => fetchResultSourceSnapshot(resultId!),
    enabled: Boolean(resultId) && enabled,
    staleTime: 60_000,
  });
}

export function useCaptureRaw(captureId: string | null | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['grading-evidence-capture-raw', captureId],
    queryFn: () => fetchCaptureRaw(captureId!),
    enabled: Boolean(captureId) && enabled,
    staleTime: 60_000,
  });
}

export function useRunEvidencePlayground(resultId: string) {
  return useMutation({
    mutationFn: (payload: { stdin: string; expected?: string }) => runEvidencePlayground(resultId, payload),
  });
}

/**
 * Tải ảnh PNG bất biến từ máy chấm bằng Bearer token và tạo Object URL an toàn (tự thu hồi khi unmount).
 */
export function useCapturePngObjectUrl(captureId: string | null | undefined, enabled: boolean) {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!captureId || !enabled) {
      setUrl(null);
      setError(null);
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    setLoading(true);
    setError(null);

    fetchCapturePngBlob(captureId)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Không tải được ảnh chụp console');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [captureId, enabled]);

  return { url, loading, error };
}
