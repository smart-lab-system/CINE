'use client';

import { CircleMinus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { RegradeButton } from '@/app/teacher/grading/_components/RegradeButton';
import { InvestigationTrail } from './InvestigationTrail';
import type { ResultDetail } from '@/lib/api/grading';

/** Không tự giữ `ManualScoreDialog` - `InvestigatorDossier` (Task 8) giữ đúng MỘT hộp thoại cho cả trang. */
export function UngradableView({
  sessionId,
  resultId,
  sameReasonCount,
  ungradableClass,
  ungradableReason,
  investigation,
  onOpenManualScore,
}: {
  sessionId: string;
  resultId: string;
  /** Bao nhiêu bài lớp system của phiên mang ĐÚNG câu lý do này (kể cả bài này). */
  sameReasonCount: number;
  ungradableClass: 'system' | 'submission';
  ungradableReason: string;
  investigation: ResultDetail['investigation'];
  onOpenManualScore: () => void;
}) {
  const touchedCalls = investigation?.investigation.toolCalls.length ?? 0;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
      <section className="flex flex-col gap-4 rounded-xl border border-border border-l-4 border-l-danger bg-surface p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex flex-col gap-1">
            <span className="text-caption font-semibold uppercase tracking-wider text-muted-foreground">Điểm</span>
            <span className="text-3xl font-bold tabular-nums text-muted-foreground">
              - <span className="text-body font-medium">chưa có điểm nào cho bài này</span>
            </span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-danger-subtle px-3 py-1 text-caption font-semibold text-danger-strong">
            <CircleMinus className="h-3.5 w-3.5" aria-hidden="true" />
            Không chấm được
          </div>
        </div>
        <div className="rounded-lg border border-danger/30 bg-danger-subtle px-3.5 py-2.5 text-small font-medium text-danger-strong">
          {ungradableReason}
        </div>
        <div className="rounded-lg border border-border bg-surface-2 p-4 text-small">
          <strong>Vì sao không cho điểm, thay vì cho một điểm tạm.</strong> Một cuộc điều tra không chạy được gì thì
          không có căn cứ để chấm. Chấm theo kiểu trừ lỗi, không tìm ra lỗi nào nên bài ra <strong>điểm tối đa</strong>;
          chấm theo bước của cách giải, nếu cứ tính thì không xác minh được bước nào nên bài ra <strong>0 điểm</strong>. Cả hai đều là
          điểm không có căn cứ: "không tìm thấy lỗi" không có nghĩa là "không có lỗi", và "chưa xác minh được" không có
          nghĩa là "làm sai".
        </div>
        <div className="flex flex-col gap-2.5 pt-1">
          <span className="text-caption font-semibold uppercase tracking-wider text-foreground">Bạn có thể</span>
          <div className="flex flex-wrap gap-2">
            {ungradableClass === 'system' && (
              <>
                <RegradeButton
                  scope={{ kind: 'result', sessionId, resultId }}
                  label="Chấm lại bài này"
                  variant="default"
                  size="default"
                />
                {sameReasonCount > 1 && (
                  <RegradeButton
                    scope={{ kind: 'session', sessionId, reason: ungradableReason, count: sameReasonCount }}
                    label={`Chấm lại cả ${sameReasonCount} bài cùng lý do`}
                    size="default"
                  />
                )}
              </>
            )}
            <Button variant="outline" onClick={onOpenManualScore}>
              Chấm thủ công bài này
            </Button>
          </div>
          <p className="text-caption text-muted-foreground">
            {ungradableClass === 'system'
              ? 'Lỗi ở phía hệ thống, không phải ở bài làm.'
              : 'Bài làm không đọc được - chấm lại sẽ ra đúng kết quả cũ, nên lối duy nhất là chấm thủ công.'}
          </p>
        </div>
      </section>
      <section className="rounded-xl border border-border bg-surface p-4 shadow-sm">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="section-label">Những gì đã chạy</h2>
          <span className="rounded-full bg-surface-2 px-2 py-0.5 text-caption font-semibold tabular-nums text-muted-foreground">
            {touchedCalls} lượt kiểm tra
          </span>
        </div>
        {investigation ? (
          <InvestigationTrail investigation={investigation} />
        ) : (
          <p className="text-small text-muted-foreground">Chưa có lượt kiểm tra nào được ghi lại.</p>
        )}
      </section>
    </div>
  );
}
