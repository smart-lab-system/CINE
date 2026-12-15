'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, FlaskConical, FolderOpen } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { StatusPill } from '@/components/status-pill';
import {
  SubmissionPreviewModal,
  type SubmissionPreviewItem,
} from '@/components/submissions/SubmissionPreviewModal';
import { getSubmissionDownload } from '@/lib/api/audit';
import { canOfferPlaygroundFromResult } from '@/lib/playground-offer';
import { PlaygroundFromSubmissionButton } from '../../../_components/PlaygroundFromSubmissionButton';

export function DossierHeader({
  resultId,
  sessionId,
  sessionName,
  roomName,
  mssv,
  studentName,
  status,
  ungradableReason,
  onOpenManualScore,
  onOpenEvidence,
  courseCode,
  deliverableType,
  deliverableLanguage,
}: {
  sessionId: string;
  sessionName: string;
  roomName: string | null;
  mssv: string;
  studentName: string;
  status: string;
  ungradableReason: string | null;
  /** Bài nộp gốc được mở trực tiếp trong modal xem bài nộp (kèm nút tải về máy bên trong). */
  resultId: string;
  /** Bấm "Chấm thủ công bài này" - hộp thoại thật do `InvestigatorDossier` giữ, để cả trang chỉ có MỘT hộp. Bỏ trống khi trang đã có DecisionBlock hoặc UngradableView. */
  onOpenManualScore?: () => void;
  /** Bấm để mở nhanh tab Bằng chứng kiểm thử của bài làm này. */
  onOpenEvidence?: () => void;
  courseCode?: string | null;
  deliverableType?: string | null;
  deliverableLanguage?: string | null;
}) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const openBtnRef = useRef<HTMLButtonElement | null>(null);

  const previewItems = useMemo<SubmissionPreviewItem[]>(
    () => [
      {
        id: resultId,
        resultId,
        studentMssv: mssv,
        studentName,
        resolveDownload: () => getSubmissionDownload(resultId),
      },
    ],
    [resultId, mssv, studentName],
  );

  const initials = studentName
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'SV';

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5">
      <nav aria-label="Vị trí" className="flex flex-wrap items-center gap-1.5 text-caption text-muted-foreground">
        <Link href={`/teacher/grading?sessionId=${sessionId}`} className="flex items-center gap-1 font-medium text-accent-strong hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Chấm điểm
        </Link>
        <span aria-hidden="true">›</span>
        <span>{sessionName}</span>
        <span aria-hidden="true">›</span>
        <span className="font-mono font-medium text-foreground">{mssv}</span>
      </nav>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div
            aria-hidden="true"
            className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-accent/30 bg-accent-subtle text-small font-bold text-accent-strong sm:flex"
          >
            {initials}
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-h1">
                {mssv} · {studentName}
              </h1>
              <StatusPill status={status} ungradableReason={ungradableReason} />
            </div>
            <p className="text-caption text-muted-foreground">
              {sessionName}
              {roomName && ` · Phòng ${roomName}`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/teacher/grading/evidence?sessionId=${sessionId}`}
            className={buttonVariants({ variant: 'outline' })}
          >
            <FlaskConical className="h-4 w-4" aria-hidden="true" />
            Kiểm tra kiểm thử phiên
          </Link>
          {onOpenEvidence && (
            <Button type="button" variant="outline" onClick={onOpenEvidence}>
              <FlaskConical className="h-4 w-4" aria-hidden="true" />
              Bằng chứng bài này
            </Button>
          )}
          {canOfferPlaygroundFromResult({ deliverableType, deliverableLanguage }) && (
            <PlaygroundFromSubmissionButton resultId={resultId} sessionId={sessionId} />
          )}
          <Button ref={openBtnRef} type="button" variant="outline" onClick={() => setPreviewOpen(true)}>
            <FolderOpen className="h-4 w-4" aria-hidden="true" />
            Mở bài nộp
          </Button>
          {onOpenManualScore && (
            <Button variant="outline" onClick={onOpenManualScore}>
              Chấm thủ công bài này
            </Button>
          )}
        </div>
      </div>

      <SubmissionPreviewModal
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        items={previewItems}
        activeIndex={0}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          openBtnRef.current?.focus();
        }}
      />
    </div>
  );
}
