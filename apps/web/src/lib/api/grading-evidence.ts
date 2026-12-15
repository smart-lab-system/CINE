'use client';

import { getAccessToken } from '@/lib/auth-token';

const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');

export type EvidenceCaseStatus =
  | 'pass'
  | 'fail'
  | 'timeout'
  | 'runtime_crash'
  | 'compile_error'
  | 'unrun'
  | 'ran';

export interface MatrixCaseColumn {
  name: string;
  group: string;
  passCount: number;
  compiledCount: number;
  passRatePct: number;
  isAnomaly: boolean;
  isFlagged: boolean;
}

export interface MatrixCell {
  caseName: string;
  status: EvidenceCaseStatus;
  ms: number;
  captureId: string | null;
  diff: string | null;
}

export interface MatrixStudentRow {
  resultId: string;
  studentMssv: string;
  studentName: string;
  score: number | null;
  status: string;
  compileOk: boolean;
  aborted: boolean;
  injectionSuspected: boolean;
  passCount: number;
  totalCases: number;
  probeCount: number;
  probeIssues: number;
  cells: Record<string, MatrixCell>;
}

export interface SessionEvidenceMatrixView {
  sessionId: string;
  columns: MatrixCaseColumn[];
  rows: MatrixStudentRow[];
  anomalies: { caseName: string; group: string; failCount: number; compiledCount: number; message: string }[];
  flaggedCases: string[];
  summary: {
    totalSubmissions: number;
    compiledSubmissions: number;
    totalBundleRuns: number;
    totalBundlePass: number;
    totalProbes: number;
    probeIssues: number;
  };
}

export interface ReconciliationItemView {
  resultId: string;
  studentMssv: string;
  studentName: string;
  score: number | null;
  rubricErrors: { ruleKey: string; note: string }[];
  compileOk: boolean;
  effectivePass: number;
  effectiveTotal: number;
  probeCount: number;
  totalWallMs: number;
  reconcileStatus: 'match' | 'match_warn' | 'mismatch' | 'missing_rule' | 'flagged_impact';
  badge: string;
  detail: string;
  decision: 'review' | 'kept' | null;
}

export interface SessionReconciliationView {
  sessionId: string;
  excludeFlagged: boolean;
  flaggedCases: string[];
  counts: {
    total: number;
    matched: number;
    mismatched: number;
    flaggedImpacted: number;
  };
  items: ReconciliationItemView[];
}

export interface ResultEvidenceCaseView {
  key: string;
  name: string;
  group: string;
  origin: 'bundle' | 'ad_hoc';
  status: EvidenceCaseStatus;
  ms: number;
  input: string;
  expected: string | null;
  actual: string;
  diff: string | null;
  toolCallId: string | null;
  injectionSuspected: boolean;
  linkedRules: string[];
  capture: {
    id: string;
    sealId: string;
    workerNode: string;
    capturedAt: string;
    integrityValid: boolean;
    hasPng: boolean;
  } | null;
}

export interface ResultEvidenceView {
  resultId: string;
  sessionId: string;
  studentMssv: string;
  studentName: string;
  score: number | null;
  status: string;
  compile: {
    ok: boolean;
    compiler: string | null;
    ms: number;
    log: string;
  };
  host: {
    hostname: string;
    runtime: string;
    workerVersion: string;
    cpuModel: string;
  } | null;
  aborted: boolean;
  injectionSuspected: boolean;
  totalWallMs: number;
  cases: ResultEvidenceCaseView[];
  verdictErrors: {
    ruleKey: string;
    note: string;
    toolCallIds: string[];
    evidence: { file: string; startLine: number | null; endLine: number | null; quote: string; verified?: boolean }[];
  }[];
  hasSourceSnapshot: boolean;
}

export interface SourceSnapshotView {
  resultId: string;
  language: string;
  compilerInfo: string | null;
  sourceSha256: string;
  files: { path: string; content: string; sha256: string }[];
  highlightsByCase: Record<string, { file: string; lines: number[]; note: string }>;
}

export interface CaptureRawView {
  id: string;
  sealId: string;
  caseName: string;
  workerNode: string;
  capturedAt: string;
  integrityValid: boolean;
  integritySha256: string;
  transcript: string;
}

export interface PlaygroundRunResultView {
  executed: boolean;
  status: 'ok' | 'compile_error' | 'runtime_error' | 'timeout' | 'unavailable';
  statusLabel: string;
  exitCode: number | null;
  wallMs: number;
  stdout: string;
  stderr: string;
  matchedExpected: boolean | null;
}

function extractErrorMessage(raw: string, status: number): string {
  if (!raw) return `Lỗi máy chủ (${status})`;
  try {
    const parsed = JSON.parse(raw) as { message?: string | string[] };
    if (Array.isArray(parsed.message) && parsed.message.length > 0) {
      return parsed.message.join('; ');
    }
    if (typeof parsed.message === 'string' && parsed.message.trim()) {
      return parsed.message.trim();
    }
  } catch {
    // Plain-text error body
  }
  return raw;
}

async function authFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await getAccessToken();
  const headers = new Headers(init?.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    credentials: 'include',
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(extractErrorMessage(body, res.status));
  }
  return (await res.json()) as T;
}

export function fetchSessionEvidenceMatrix(sessionId: string): Promise<SessionEvidenceMatrixView> {
  return authFetch(`/exam-sessions/${encodeURIComponent(sessionId)}/evidence-matrix`);
}

export function fetchSessionReconciliation(
  sessionId: string,
  excludeFlagged: boolean,
): Promise<SessionReconciliationView> {
  const qs = excludeFlagged ? '?excludeFlagged=true' : '';
  return authFetch(`/exam-sessions/${encodeURIComponent(sessionId)}/evidence-reconciliation${qs}`);
}

export function toggleSessionEvidenceFlag(
  sessionId: string,
  caseName: string,
  reason?: string,
): Promise<{ flagged: boolean; caseName: string }> {
  return authFetch(`/exam-sessions/${encodeURIComponent(sessionId)}/evidence-flags/toggle`, {
    method: 'POST',
    body: JSON.stringify({ caseName, reason }),
  });
}

export function saveReconcileDecision(
  resultId: string,
  decision: 'review' | 'kept',
  note?: string,
): Promise<{ decision: 'review' | 'kept' }> {
  return authFetch(`/grading/results/${encodeURIComponent(resultId)}/reconcile-decision`, {
    method: 'POST',
    body: JSON.stringify({ decision, note }),
  });
}

export function fetchResultEvidence(resultId: string): Promise<ResultEvidenceView> {
  return authFetch(`/grading/results/${encodeURIComponent(resultId)}/evidence`);
}

export function fetchResultSourceSnapshot(resultId: string): Promise<SourceSnapshotView> {
  return authFetch(`/grading/results/${encodeURIComponent(resultId)}/source-snapshot`);
}

export function fetchCaptureRaw(captureId: string): Promise<CaptureRawView> {
  return authFetch(`/grading/captures/${encodeURIComponent(captureId)}/transcript`);
}

export async function fetchCapturePngBlob(captureId: string): Promise<Blob> {
  const token = await getAccessToken();
  const headers = new Headers();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(`${API_BASE}/grading/captures/${encodeURIComponent(captureId)}/image`, {
    headers,
    credentials: 'include',
  });
  if (!res.ok) {
    throw new Error(`Không tải được ảnh chụp console (${res.status})`);
  }
  return res.blob();
}

export function runEvidencePlayground(
  resultId: string,
  payload: { stdin: string; expected?: string },
): Promise<PlaygroundRunResultView> {
  return authFetch(`/grading/results/${encodeURIComponent(resultId)}/playground-run`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
