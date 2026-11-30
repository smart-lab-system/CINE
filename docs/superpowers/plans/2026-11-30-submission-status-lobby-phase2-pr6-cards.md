# Kế hoạch triển khai Giai đoạn 2 — Lát cắt 2, PR 6: Thẻ `< 820px` & làm sạch tiêu đề cột nộp bài cho `SubmissionStatusTable` và `LobbyRosterTable`

- **Nhánh:** `feat/ui-p2-s6-submission-status-lobby-cards` (tách từ `origin/main` `6600c0b5`)
- **Phạm vi:** Chỉ tầng trình bày (`apps/web`), không đụng `apps/api/`, hook, query, route, auth hay business logic.

## Mục tiêu
1. **Dùng chung trình bày file nộp & làm sạch tiêu đề cột (`deliverable-display.ts`)**:
   - Gom chung `STATE_PRESENTATION`, `formatTime`, `formatFileExtension`, `describeArchiveCheck`, `formatFileSize` vốn đang lặp giữa `SubmissionStatusTable.tsx` và `LobbyRosterTable.tsx`.
   - Thêm `formatDeliverableColumnLabel(requiredFilename)` để chuyển mẫu kỹ thuật có token `{MSSV}` / `*` (như `{MSSV}_*.ZIP`, `{MSSV}_ERD.PNG`, `{MSSV}.cpp`) thành nhãn dễ đọc (`File nộp (ZIP)`, `ERD (PNG)`, `File nộp (CPP)`), đồng thời giữ `title={deliverable.requiredFilename}` khi hover và giữ nguyên tên file thuần (`Cau1.docx`, `bai.zip`).
2. **`SubmissionStatusTable.tsx` (dùng chung cho `/teacher/submissions/[sessionId]` và `/(exam-live)/exam-sessions/[id]`)**:
   - Đổi `DEFAULT_EMPTY_STUDENTS_DESCRIPTION` bỏ từ kỹ thuật `"agent"`: `"Bảng sẽ tự cập nhật ngay khi sinh viên nộp bài - không cần tải lại trang."`.
   - Dưới `820px` (`useMediaQuery(NARROW_LIST_QUERY)`), chuyển bảng ma trận sang danh sách thẻ `<ul role="list">` (`SubmissionStatusCards.tsx`) nằm trong cùng `SCROLL_CONTAINER`, giữ đủ `id={rowDomId(...)}`, `aria-current`, `id={viewButtonDomId(...)}` (để `focusStudentMssv` và trả focus sau khi đóng Dialog hoạt động y hệt desktop) và nút `Xem bài nộp` `min-h-10`.
3. **`LobbyRosterTable.tsx` (`/(exam-live)/exam-sessions/[id]`)**:
   - Dưới `820px` (`useMediaQuery(NARROW_LIST_QUERY)`), chuyển bảng gộp sang danh sách thẻ `<ul role="list">` (`LobbyRosterCards.tsx`) giữ đủ badge trạng thái phòng, `StudentMarks`, badge `Lớp gốc` / `Thêm tay`, trạng thái từng file nộp, nút `Xem bài nộp` (`min-h-10`, giữ `id={viewButtonDomId(...)}`) và nút gỡ SV thêm tay (`min-h-10`) nếu `canRemoveManual`.
   - Dùng `formatDeliverableColumnLabel` cho cả tiêu đề cột desktop và nhãn trong thẻ mobile.

## Các bước triển khai
- **Task 1:** Tạo `deliverable-display.ts` + `deliverable-display.test.ts`, chạy Vitest xác nhận PASS.
- **Task 2:** Tạo `SubmissionStatusCards.tsx`, cập nhật `SubmissionStatusTable.tsx` & `SubmissionStatusTable.test.tsx`, chạy Vitest + ESLint + commit.
- **Task 3:** Tạo `LobbyRosterCards.tsx`, cập nhật `LobbyRosterTable.tsx` & `LobbyRosterTable.test.tsx`, chạy Vitest + ESLint + commit.
- **Task 4:** Chạy `static-gates.sh`, Vitest, ESLint, `tsc --noEmit`, chụp & duyệt mắt ảnh thực `1280px`/`390px` cho `/teacher/submissions/[sessionId]` và `/exam-sessions/[id]`, chạy `next build`, independent code review (`VERDICT: PASS`), đẩy nhánh và mở PR 6.
