# Kế hoạch triển khai — Giai đoạn 2, Lát cắt 3, PR 9 (`/teacher/rules` sửa tràn ngang `390px` & dọn thuật ngữ `QS`/`QA`)

- **Nhánh:** `feat/ui-p2-s9-rules-mobile-copy-polish`
- **Phạm vi:** Chỉ lớp trình bày trong `apps/web/src/app/teacher/rules/**`. Không chạm `apps/api/`, hook, query, route hay logic nghiệp vụ.

## Thay đổi dự kiến

1. **Chống tràn ngang `390px` ở `/teacher/rules`**
   - `RubricPicker.tsx`: thêm `flex-wrap` + `min-w-0 max-w-full` cho thanh `"Rubric đang mở"`, làm responsive ô chọn học kỳ và chân hộp thoại chọn rubric.
   - `teacher/rules/page.tsx`: thêm `overflow-x-auto` cho hàng tab `Nội dung`.
2. **Dọn thuật ngữ `QS` / `QA` / `checklist` / `(trần UI)` / `max cách giải`**
   - `RubricMeta.tsx` + `RubricMeta.test.tsx`: thay badge `QA` / `QS` sang `Theo tiêu chí` / `Theo câu hỏi`.
   - `RubricDialog.tsx`, `QsRubricForm.tsx`, `ErrorsTab.tsx`, `teacher/rules/page.tsx`: thay toàn bộ nhãn hiển thị cho giảng viên sang tiếng Việt tự nhiên.
3. **Kiểm chứng**
   - `static-gates.sh origin/main`, Vitest toàn bộ `teacher/rules`, ESLint, `tsc --noEmit`, `next build`.
   - Chụp ảnh Playwright AFTER (`1280px` & `390px`) cho `/teacher/rules` (cả khi có nhiều rubric để kiểm chứng thanh `"Rubric đang mở"` không tràn ngang `390px`), kiểm tra trực quan bằng `read_image`.
   - Review độc lập trước khi mở PR.
