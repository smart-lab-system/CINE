'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, FlaskConical, Scale, Table2 } from 'lucide-react';
import { EmptyState } from '@/components/layout/empty-state';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  useSaveReconcileDecision,
  useSessionEvidenceMatrix,
  useSessionReconciliation,
  useToggleEvidenceFlag,
} from '@/hooks/useGradingEvidence';
import { useSessionOverview } from '@/hooks/useSubmissionOverview';
import { GradingReconciliationView } from '../_components/GradingReconciliationView';
import { TestEvidenceMatrix } from '../_components/TestEvidenceMatrix';

/**
 * Trang riêng: Trung tâm bằng chứng kiểm thử (Sandbox Test Evidence Hub) cho một phiên chấm.
 * Gồm 2 góc nhìn chính: Ma trận Ca kiểm thử × Sinh viên và Đối chiếu điểm chấm ↔ Kiểm thử.
 */
export default function GradingEvidencePage() {
  return (
    <Suspense fallback={<Skeleton className="h-48 w-full" />}>
      <GradingEvidenceContent />
    </Suspense>
  );
}

function GradingEvidenceContent() {
  const params = useSearchParams();
  const sessionId = params.get('sessionId') ?? '';
  const initialTab = params.get('tab') === 'reconcile' ? 'reconcile' : 'matrix';
  const [activeTab, setActiveTab] = useState<'matrix' | 'reconcile'>(initialTab);
  const [excludeFlagged, setExcludeFlagged] = useState(false);

  const overview = useSessionOverview();
  const session = overview.data?.find((s) => s.id === sessionId);

  const matrix = useSessionEvidenceMatrix(sessionId || undefined);
  const reconciliation = useSessionReconciliation(sessionId || undefined, excludeFlagged);
  const toggleFlag = useToggleEvidenceFlag(sessionId);
  const saveDecision = useSaveReconcileDecision(sessionId);

  if (!sessionId) {
    return (
      <EmptyState
        icon={FlaskConical}
        title="Chưa chọn phiên thi"
        titleAs="h1"
        description="Bằng chứng kiểm thử được xem theo từng phiên chấm. Chọn một phiên từ màn Chấm điểm để bắt đầu."
        action={
          <Button asChild variant="outline">
            <Link href="/teacher/grading">Chọn phiên</Link>
          </Button>
        }
      />
    );
  }

  if (!session) {
    if (overview.isLoading) return <Skeleton className="h-40 w-full" />;
    return (
      <Alert variant="destructive">
        <AlertDescription>
          Không tìm thấy phiên thi này.{' '}
          <Link href="/teacher/grading" className="font-semibold underline underline-offset-2">
            Chọn phiên khác
          </Link>
        </AlertDescription>
      </Alert>
    );
  }

  const summary = matrix.data?.summary;

  return (
    <div className="flex flex-col gap-5">
      {/* Breadcrumb */}
      <nav aria-label="Vị trí" className="flex flex-wrap items-center gap-1.5 text-caption text-muted-foreground">
        <Link
          href={`/teacher/grading?sessionId=${sessionId}`}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium transition-colors hover:bg-surface-2 hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Chấm điểm
        </Link>
        <span aria-hidden="true">›</span>
        <Link
          href={`/teacher/grading?sessionId=${sessionId}`}
          className="font-medium text-foreground hover:underline"
        >
          {session.name}
        </Link>
        {session.code && (
          <Badge variant="default" className="font-mono">
            {session.code}
          </Badge>
        )}
        <span aria-hidden="true">›</span>
        <span className="font-medium text-foreground">Kiểm tra kiểm thử</span>
      </nav>

      {/* Header */}
      <div className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5 shadow-sm sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <FlaskConical className="h-5 w-5 text-accent-strong" />
            <h1 className="text-h1 text-foreground">Kiểm tra kiểm thử — {session.name}</h1>
          </div>
          <p className="mt-1 text-small text-muted-foreground">
            Theo dõi toàn bộ kết quả chạy kiểm thử trên máy chấm, phát hiện ca bất thường và đối chiếu với điểm chấm phiên.
          </p>
        </div>

        <Button asChild variant="outline">
          <Link href={`/teacher/grading?sessionId=${sessionId}`}>
            <ArrowLeft className="mr-1.5 h-4 w-4" />
            Quay lại danh sách bài
          </Link>
        </Button>
      </div>

      {/* KPI tổng quan nhanh */}
      {summary && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-border bg-surface p-4 shadow-xs">
            <p className="text-caption text-muted-foreground">Bài biên dịch thành công</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
              {summary.compiledSubmissions}/{summary.totalSubmissions}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-surface p-4 shadow-xs">
            <p className="text-caption text-muted-foreground">Tổng lượt ca chuẩn đạt</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-700">
              {summary.totalBundlePass}/{summary.totalBundleRuns}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-surface p-4 shadow-xs">
            <p className="text-caption text-muted-foreground">Ca kiểm tra AI tự tạo thêm</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-indigo-700">
              {summary.totalProbes}{' '}
              <span className="text-caption font-normal text-muted-foreground">
                ({summary.probeIssues} phát hiện lỗi)
              </span>
            </p>
          </div>
          <div className="rounded-xl border border-border bg-surface p-4 shadow-xs">
            <p className="text-caption text-muted-foreground">Ca bất thường cần rà soát</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-amber-700">
              {matrix.data?.anomalies.length ?? 0}
            </p>
          </div>
        </div>
      )}

      {/* Chuyển 2 tab lớn: Ma trận & Đối chiếu */}
      <div
        role="tablist"
        aria-label="Khu vực kiểm tra kiểm thử"
        className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-surface p-1.5 shadow-sm"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'matrix'}
          onClick={() => setActiveTab('matrix')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-small font-semibold transition-colors ${
            activeTab === 'matrix'
              ? 'bg-accent-subtle text-accent-strong'
              : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'
          }`}
        >
          <Table2 className="h-4 w-4" />
          <span>Ma trận Ca kiểm thử × Sinh viên</span>
          {(matrix.data?.anomalies.length ?? 0) > 0 && (
            <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-900">
              {matrix.data!.anomalies.length} bất thường
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'reconcile'}
          onClick={() => setActiveTab('reconcile')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-small font-semibold transition-colors ${
            activeTab === 'reconcile'
              ? 'bg-accent-subtle text-accent-strong'
              : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'
          }`}
        >
          <Scale className="h-4 w-4" />
          <span>Đối chiếu điểm chấm ↔ Kiểm thử</span>
          {(reconciliation.data?.counts.mismatched ?? 0) > 0 && (
            <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[11px] font-bold text-rose-800">
              {reconciliation.data!.counts.mismatched} cần rà soát
            </span>
          )}
        </button>
      </div>

      {/* Nội dung */}
      {activeTab === 'matrix' &&
        (matrix.isLoading ? (
          <Skeleton className="h-72 w-full" />
        ) : matrix.data ? (
          <TestEvidenceMatrix
            sessionId={sessionId}
            matrix={matrix.data}
            togglingCase={toggleFlag.isPending ? (toggleFlag.variables?.caseName ?? null) : null}
            onToggleFlag={(caseName, reason) => toggleFlag.mutate({ caseName, reason })}
          />
        ) : (
          <Alert variant="destructive">
            <AlertDescription>
              Không tải được ma trận kiểm thử — {matrix.error instanceof Error ? matrix.error.message : 'Lỗi kết nối'}.
            </AlertDescription>
          </Alert>
        ))}

      {activeTab === 'reconcile' &&
        (reconciliation.isLoading ? (
          <Skeleton className="h-72 w-full" />
        ) : reconciliation.data ? (
          <GradingReconciliationView
            sessionId={sessionId}
            data={reconciliation.data}
            excludeFlagged={excludeFlagged}
            onToggleExcludeFlagged={setExcludeFlagged}
            savingResultId={saveDecision.isPending ? (saveDecision.variables?.resultId ?? null) : null}
            onDecide={(resultId, decision) => saveDecision.mutate({ resultId, decision })}
          />
        ) : (
          <Alert variant="destructive">
            <AlertDescription>
              Không tải được bảng đối chiếu điểm chấm và kết quả kiểm thử.
            </AlertDescription>
          </Alert>
        ))}
    </div>
  );
}
