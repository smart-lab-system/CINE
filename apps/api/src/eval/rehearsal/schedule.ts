/**
 * Khung giờ của phiên diễn tập, khớp `examScheduleCoherenceError` (src/exam-session/school-periods.ts): API bắt buộc
 * tiết và thời lượng khi tạo phiên. 60 phút từ tiết 1 đến hết tiết 2. Thời điểm bắt đầu do kịch bản quyết định.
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
