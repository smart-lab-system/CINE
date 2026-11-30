# Kế hoạch triển khai — Giai đoạn 2, Lát cắt 3, PR 8 (`/teacher/rubrics` thẻ dưới `820px` & dọn thuật ngữ `QS`)

- **Nhánh:** `feat/ui-p2-s8-rubrics-cards-copy`
- **Phạm vi:** Chỉ lớp trình bày trong `apps/web/src/app/teacher/rubrics/**`. Không chạm `apps/api/`, hook, query, route hay logic lọc dữ liệu.

## Thay đổi dự kiến

1. **`RubricCards.tsx` + `RubricCards.test.tsx`**
   - Tạo danh sách thẻ `<ul role="list">` cho viewport hẹp (`< 820px`) hiển thị tên rubric, huy hiệu số cách giải, môn học, người tạo và thời điểm tạo; thẻ là `<Link>` đầy đủ hỗ trợ `focus-visible:ring-2`.
2. **`teacher/rubrics/page.tsx` + `page.test.tsx`**
   - Dùng `useMediaQuery(NARROW_LIST_QUERY)` chuyển sang `<RubricCards />` dưới `820px`, giữ nguyên bảng desktop.
   - Dọn từ kỹ thuật `QS` / `checklist` ở mô tả trang và trạng thái trống.
3. **`teacher/rubrics/[id]/page.tsx` + `[id]/page.test.tsx`**
   - Thay `Cấu trúc QS` / `Rubric QS chấm theo checklist` bằng tiếng Việt rõ nghĩa cho giảng viên (`Cấu trúc cách giải`, `Rubric theo câu hỏi`).
4. **Kiểm chứng**
   - `static-gates.sh origin/main`, Vitest toàn bộ `teacher/rubrics`, ESLint, `tsc --noEmit`, `next build`.
   - Chụp ảnh Playwright AFTER (`1280px` & `390px`) cho `/teacher/rubrics` và `/teacher/rubrics/r1`, kiểm tra trực quan bằng `read_image`.
   - Review độc lập trước khi mở PR.
