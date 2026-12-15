import { formatVnPoints } from '@/lib/format';
import type { ResultDetail } from '@/lib/api/grading';

type Breakdown = NonNullable<ResultDetail['breakdown']>;

export function ScoreCard({
  currentScore,
  currentScoreSource,
  breakdown,
}: {
  currentScore: number | null;
  currentScoreSource: string;
  breakdown: Breakdown | null;
}) {
  // Chấm thủ công thắng mọi thứ: đã có người đặt điểm thì bài CÓ điểm, dù breakdown còn mang lý do "dưới sàn"
  // (setManualScore không xoá nó - review I2).
  if (currentScoreSource === 'manual') {
    return (
      <section className="flex flex-col justify-between gap-2.5 rounded-xl border border-border bg-surface p-5 shadow-sm">
        <div className="flex flex-col gap-1">
          <span className="text-caption font-semibold uppercase tracking-wider text-muted-foreground">Điểm - do bạn chấm thủ công</span>
          <span className="text-[44px] font-bold leading-none tracking-tight tabular-nums text-foreground">
            {formatVnPoints(currentScore)}
          </span>
        </div>
        <p className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-caption text-muted-foreground">
          Điểm này không theo công thức quy tắc/giá - bạn đã chấm thủ công bài này.
        </p>
      </section>
    );
  }

  // "Dưới sàn" (§4.4): điều tra CHẠY XONG, nhưng chấm điểm từ chối công bố
  // một con số - khác hẳn "không chấm được" (điều tra không chạy được gì).
  // Nói nhầm cái này thành cái kia là nói với giảng viên rằng sandbox chết
  // trong khi nó chạy bình thường.
  if (breakdown?.ungradable) {
    return (
      <section className="flex flex-col justify-between gap-2.5 rounded-xl border border-warning/60 bg-warning-subtle p-5 shadow-sm">
        <div className="flex flex-col gap-1">
          <span className="text-caption font-semibold uppercase tracking-wider text-muted-foreground">Điểm</span>
          <span className="text-[44px] font-bold leading-none tabular-nums text-muted-foreground">-</span>
        </div>
        <p className="text-small font-medium text-warning-strong">{breakdown.ungradable.reason}</p>
        <p className="text-caption text-muted-foreground">
          Cuộc điều tra đã đọc và chạy được bài làm này - hệ thống chỉ từ chối tự cho điểm. Chấm thủ công để bài này có
          điểm.
        </p>
      </section>
    );
  }

  const total = breakdown?.perCriterion.reduce((sum, c) => sum + c.maxHundredths, 0) ?? 0;
  const totalDeducted = breakdown?.perCriterion.reduce((sum, c) => sum + c.deductedHundredths, 0) ?? 0;
  const terms = (breakdown?.perCriterion ?? []).filter((c) => c.deductedHundredths > 0);

  return (
    <section className="flex flex-col justify-between gap-3.5 rounded-xl border border-border bg-surface p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <span className="text-caption font-semibold uppercase tracking-wider text-muted-foreground">
            {currentScoreSource === 'finalized' ? 'Điểm - đã chốt' : 'Điểm tạm tính'}
          </span>
          <div className="flex items-baseline gap-1.5">
            <span className="text-[44px] font-bold leading-none tracking-tight tabular-nums text-foreground">
              {formatVnPoints(currentScore)}
            </span>
            {breakdown && total > 0 && (
              <span className="text-body font-semibold tabular-nums text-muted-foreground">
                / {formatVnPoints(total / 100)}
              </span>
            )}
          </div>
        </div>
        {breakdown && totalDeducted > 0 && (
          <span className="rounded-full bg-danger-subtle px-2.5 py-0.5 text-caption font-semibold tabular-nums text-danger-strong">
            −{formatVnPoints(totalDeducted / 100)} điểm trừ
          </span>
        )}
      </div>

      {breakdown && (
        <div className="flex flex-col gap-2">
          <p className="rounded-lg border border-border bg-surface-2 px-3 py-2 font-mono text-small tabular-nums text-foreground">
            {formatVnPoints(total / 100)}
            {terms.map((c) => ` − ${formatVnPoints(c.deductedHundredths / 100)}`).join('')} = {formatVnPoints(currentScore)}
          </p>
          {terms.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {terms.map((c) => (
                <p
                  key={c.key}
                  className="rounded-md border border-danger/25 bg-danger-subtle px-2 py-0.5 text-caption font-medium tabular-nums text-danger-strong"
                >
                  {c.key}: −{formatVnPoints(c.deductedHundredths / 100)}
                  {c.capped && ' (chạm trần)'}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
      <p className="text-caption text-muted-foreground">Điểm bị trừ lấy từ Bảng lỗi - hệ thống không tự đặt con số nào.</p>
    </section>
  );
}
