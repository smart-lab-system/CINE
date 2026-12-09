'use client';

import { useEffect, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { countSystemUngradable } from '@/lib/regrade-triage';
import { addSample, describeRate, describeStall, estimate, stalledSeconds, type RateSample } from '@/lib/progress-rate';
import { stateOf } from '@/lib/session-triage';
import { SessionIncidents, aiServiceIncident } from './SessionIncidents';
import { isStuck } from './stuck';
import type { GradingProgress, GradingResult } from '@/lib/api/grading';

/**
 * Đang chấm và sự cố giữa chừng (spec §3.8; bố cục theo spec Giai đoạn 2 §5.2).
 *
 * Số liệu lấy từ `grading-progress` (đếm `grading_result` của CHÍNH phiên này, nên đúng cả khi Redis mất). Bài
 * dừng vì lỗi hệ thống KHÔNG được đếm vào "đã có kết quả" (T-UI-13): nó chưa có điểm. `queue` là hàng đợi toàn
 * hệ thống, nên "đang chạy" và "chờ lượt" của riêng phiên không suy ra được - thanh chỉ có ba phần thật.
 *
 * Thứ tự: băng của máy bạn / máy chủ (khác nguyên nhân, có nút riêng) → MỘT thông báo sự cố (lỗi dịch vụ AI, bài
 * bị kẹt, bài đã dừng - `SessionIncidents`) → MỘT khối tình trạng (tiêu đề tóm tắt, thanh, chú giải, ước tính).
 * Mỗi băng nói CÁI GÌ HỎNG và BÀI LÀM CÓ BỊ ẢNH HƯỞNG KHÔNG; không băng nào chỉ ghi "đã xảy ra lỗi". Cái API chưa nói
 * được (bài nào đang chạy công cụ gì) mang nhãn, không được vẽ thành số liệu. Chấm lại bài dừng vì lỗi hệ thống và
 * bài bị kẹt có MỘT nút, đặt ở đầu phiên (`SessionHeader`), nên không băng nào ở đây có nút chấm lại.
 */
export function RunningPanel({
  progress,
  progressError,
  lastReadAt,
  onRetry,
  results,
  online,
}: {
  progress: GradingProgress | undefined;
  /** Lỗi của lần hỏi tiến độ gần nhất; `null` khi ổn. */
  progressError: Error | null;
  /** Lần đọc thành công gần nhất (ms), hoặc `null` khi chưa đọc được lần nào. */
  lastReadAt: number | null;
  onRetry: () => void;
  results: GradingResult[];
  online: boolean;
}) {
  const [samples, setSamples] = useState<RateSample[]>([]);
  useEffect(() => {
    if (!progress) return;
    setSamples((prev) => addSample(prev, { t: Date.now(), done: progress.done }));
    // Mỗi lần ĐỌC được thêm một mẫu, kể cả khi số không đổi - không có nó thì không đo được khoảng thời gian.
  }, [progress?.done, lastReadAt]);

  if (!progress) {
    return (
      <p className="text-small text-muted-foreground">
        {progressError ? 'Chưa đọc được tiến độ chấm.' : 'Đang đọc tiến độ chấm…'}
      </p>
    );
  }

  const total = Math.max(progress.total, 1);
  const stoppedCount = results.filter((r) => stateOf(r) === 'ungradable').length;
  const stopped = Math.min(stoppedCount, progress.done);
  // Chỉ lớp `system` chấm lại được; lớp `submission` chấm lại ra đúng kết quả cũ.
  const systemStopped = countSystemUngradable(results);
  const withResult = Math.max(0, progress.done - stopped);
  const parts = [
    { key: 'result', label: 'Đã có kết quả', count: withResult, className: 'bg-success' },
    { key: 'grading', label: 'Đang chấm', count: progress.pending, className: 'bg-info' },
    { key: 'stopped', label: 'Không chấm được / dừng', count: stopped, className: 'bg-muted-foreground bg-stripes' },
  ];

  const stale = !online || progressError !== null;
  const serverDown = online && progressError !== null;
  const stuck = isStuck(progress, online, progressError);
  const stuckCount = progress.byStatus.ai_grading ?? progress.pending;
  const stall = stuck ? stalledSeconds(samples, Date.now()) : null;
  const lastRead = lastReadAt === null ? null : new Date(lastReadAt).toLocaleTimeString('vi-VN');
  // Danh sách kết quả có thể đi trước tiến độ một nhịp (ngay sau khi chấm lại): số bài lỗi AI không vượt số bài dừng đang hiện.
  const ai = aiServiceIncident(results);
  const aiCount = ai ? Math.min(ai.count, stopped) : 0;
  const aiShown = ai && aiCount >= 2 ? { count: aiCount, reason: ai.reason } : null;

  return (
    <div className="flex flex-col gap-4">
      {!online && (
        <Alert variant="info" role="status">
          <AlertDescription>
            <span className="block font-semibold">Máy bạn đang mất mạng.</span>
            <span className="block">
              Việc chấm vẫn chạy trên máy chủ - không bài nào bị ảnh hưởng. Trang sẽ tự cập nhật khi có mạng lại.
            </span>
            {lastRead && <span className="block text-caption">Số liệu dưới đây đọc lần cuối lúc {lastRead}.</span>}
          </AlertDescription>
        </Alert>
      )}

      {serverDown && (
        <Alert variant="warning">
          <AlertDescription className="flex flex-col gap-2">
            <span>
              <strong>Máy chủ không trả lời.</strong> Không biết việc chấm có chạy tiếp không. Khi máy chủ trở lại, số
              liệu được đếm lại từ cơ sở dữ liệu; bài dở dang sẽ hiện ở dòng bài bị treo.
            </span>
            {lastRead && <span className="text-caption">Số liệu dưới đây đọc lần cuối lúc {lastRead}.</span>}
            <span>
              <Button type="button" size="sm" variant="outline" onClick={onRetry}>
                Thử lại ngay
              </Button>
            </span>
          </AlertDescription>
        </Alert>
      )}

      <SessionIncidents
        aiService={aiShown}
        stuck={stuck ? { count: stuckCount, stall: stall === null ? null : describeStall(stall) } : null}
        stopped={online && stopped > 0 ? { count: stopped, regradable: Math.min(systemStopped, stopped) } : null}
      />

      <div
        data-stale={stale}
        className={`flex flex-col gap-3 rounded-xl border border-border bg-surface p-5 shadow-sm ${stale ? 'opacity-60' : ''}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-body font-semibold tabular-nums">
            {withResult}/{progress.total} bài đã có kết quả · {progress.pending} đang chấm
          </p>
          <span className="rounded-full bg-info-subtle px-2.5 py-0.5 text-caption font-semibold tabular-nums text-info-strong">
            {progress.total > 0
              ? progress.done < progress.total
                ? `${Math.min(99, Math.floor((progress.done / progress.total) * 100))}%`
                : '100%'
              : '0%'}
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="Tiến độ chấm"
          aria-valuenow={progress.done}
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuetext={`${withResult} có kết quả, ${progress.pending} đang chấm, ${stopped} dừng`}
          className="flex h-3 w-full overflow-hidden rounded-full bg-surface-2"
        >
          {parts
            .filter((p) => p.count > 0)
            .map((p) => (
              <span
                key={p.key}
                data-part={p.key}
                title={`${p.label}: ${p.count}`}
                className={`transition-[width] duration-500 ${p.className}`}
                style={{ width: `${(p.count / total) * 100}%` }}
              />
            ))}
        </div>
        <ul aria-label="Các phần của lượt chấm" className="flex flex-wrap gap-x-6 gap-y-1.5 text-small">
          {parts.map((p) => (
            <li key={p.key} className="flex items-center gap-2">
              <span className={`h-2 w-2 rounded-full ${p.className}`} aria-hidden="true" />
              <span className="text-muted-foreground">{p.label}</span>
              <span className="font-semibold tabular-nums text-foreground">{p.count}</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-1 border-t border-border pt-2.5">
          <p className="text-caption text-muted-foreground">{describeRate(estimate(samples, progress.pending))}</p>
          <p className="text-caption text-muted-foreground">
            Bài đã có kết quả mở được ngay trong danh sách bên dưới - không phải đợi hết lượt.
          </p>
        </div>
      </div>
    </div>
  );
}
