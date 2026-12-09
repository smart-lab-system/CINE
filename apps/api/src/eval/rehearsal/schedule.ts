/**
 * Khung giờ của phiên diễn tập, khớp `examScheduleCoherenceError` (src/exam-session/school-periods.ts): API bắt buộc
 * tiết và thời lượng khi tạo phiên. 60 phút từ tiết 1 đến hết tiết 2. Thời điểm bắt đầu do kịch bản quyết định.
 *
 * Tiết luôn cố định là 1–2, KHÔNG suy từ đồng hồ. API chỉ kiểm tính nhất quán giữa tiết và thời lượng, không kiểm
 * giờ thực có nằm trong khung tiết hay không. Vì vậy một thời điểm như 03:52Z (10:52 giờ Việt Nam) vẫn qua kiểm tra
 * dù nằm ngoài khung tiết 1–2 (06:30–08:10). Diễn tập chỉ cần API chấp nhận phiên; không dùng lịch này cho dữ liệu thật.
 */
export function scheduleOf(startMs: number) {
  const durationMinutes = 60;
  return {
    startTime: new Date(startMs).toISOString(),
    endTime: new Date(startMs + durationMinutes * 60_000).toISOString(),
    startPeriod: 1,
    endPeriod: 2,
    durationMinutes,
  };
}
