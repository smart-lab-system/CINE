'use client';

import { useExamSessionDetail } from '@/hooks/useExamSession';
import { useGradingReadiness } from '@/hooks/useGrading';
import { useTestBundles } from '@/hooks/useTestBundle';
import { useTestBundleDetail } from '@/hooks/useTestBundleDetail';

/**
 * Ghi chú về THƯỚC của phiên - nguồn gốc của nó, và (đợt 2) việc nó đã bị bác (UI spec §3.7, T-UI-17).
 *
 * MỘT lần mỗi trang, không mỗi dòng bài: `grading_result` không mang `test_bundle_id`, nên đẩy xuống từng dòng là
 * N lần lặp một câu không đổi và N request thừa. Câu này có mặt ở mọi trang hiển thị kết quả bài CODE (danh sách
 * và hồ sơ) - đó là cách thoả "mọi dòng" của spec. Bài tự luận chấm theo rubric, không dùng gói test, nên không
 * có dòng này ở màn tự luận.
 *
 * Câu nguồn gốc là một DÒNG trung tính, không phải cảnh báo. Không nói gì khi gói do giảng viên tự viết, khi chưa có gói ghim, khi đang tải,
 * hoặc khi API không trả `origin` - không bao giờ đoán.
 *
 * Câu "đã bị bác" thì khác: nó giải thích vì sao bài của phiên không tự quyết, nên nó chỉ cần `readiness` và hiện CẢ KHI phiên chưa có gói ghim.
 * Danh sách ca bị bác lấy từ chi tiết gói đang GHIM - nguồn duy nhất của nó, vì trang chấm và hồ sơ bài không có gói nào "đang mở". Thiếu gói
 * ghim, hay gói ghim chưa có ca nào bị bác, thì chỉ có câu chung. Chi tiết gói chỉ được tải khi đáp án đã bị bác: trang nào cũng mang ghi chú
 * này, nên không được tải thêm một request ở những phiên chưa bị bác.
 */
export function RulerOriginNote({ sessionId }: { sessionId: string }) {
  const detail = useExamSessionDetail(sessionId);
  const bundles = useTestBundles(sessionId);
  const readiness = useGradingReadiness(sessionId);

  const refuted = readiness.data?.sources?.modelAnswer.refuted === true;
  const pinnedId = detail.data?.testBundleId ?? null;
  const pinned = pinnedId ? bundles.data?.find((b) => b.id === pinnedId) : undefined;
  const systemMade = pinned !== undefined && (pinned.origin === 'generated' || pinned.origin === 'from_model_answer');
  const pinnedDetail = useTestBundleDetail(sessionId, refuted ? pinnedId : null);

  const cases = refuted ? (pinnedDetail.data?.cases ?? []) : [];
  const refutedKeys = cases.filter((c) => c.resolvedChoice === 'check' || c.resolvedChoice === 'typed').map((c) => c.caseKey);
  // Ca lớn không đối chiếu được (đầu vào quá dài để chạy đáp án kiểm), nên output của nó chỉ có đáp án chính làm chứng, mà đáp án đó đã bị bác.
  // Chỉ đúng với gói mà output đến từ đáp án của hệ thống: gói giảng viên tự viết không dính.
  const untrustedBigKeys = systemMade ? cases.filter((c) => c.group === 'lon' && c.crossCheck === 'not_checked').map((c) => c.caseKey) : [];

  if (!systemMade && !refuted) return null;

  return (
    <div className="flex flex-col gap-1">
      {systemMade && (
        <p className="text-caption text-muted-foreground">
          Thước do hệ thống sinh - bạn duyệt lúc{' '}
          {pinned.approvedAt ? new Date(pinned.approvedAt).toLocaleString('vi-VN') : 'không rõ lúc'}.
        </p>
      )}
      {refuted && (
        <p className="text-caption font-medium text-warning-strong">
          Đáp án mẫu của hệ thống đã bị bác: bạn đã chọn một output khác với nó khi xác nhận gói test. Độ tin cậy của nó hạ về chưa kiểm chứng, nên bài của
          phiên này không tự chốt được mà về giảng viên, cho tới khi có đáp án mới.
        </p>
      )}
      {refuted && refutedKeys.length > 0 && <p className="text-caption text-muted-foreground">Ca đã bị bác: {refutedKeys.join(', ')}.</p>}
      {refuted && untrustedBigKeys.length > 0 && (
        <p className="text-caption text-muted-foreground">
          Ca lớn chưa đối chiếu ({untrustedBigKeys.join(', ')}) có output do chính đáp án đó tính, nên không đáng tin.
        </p>
      )}
    </div>
  );
}
