# Kế hoạch triển khai — Giai đoạn 2, Lát cắt 2, PR 7 (`SetupStepper` cuộn ngang trên `390px` & dọn thuật ngữ kỹ thuật)

- **Nhánh:** `feat/ui-p2-s7-setup-stepper-copy-polish`
- **Phạm vi:** Chỉ lớp trình bày trong `apps/web/src/app/teacher/exam-sessions/**` và `apps/web/src/app/(exam-live)/exam-sessions/[id]/_components/FinalizeSessionButton.tsx`. Không chạm `apps/api/`, hook, query, route hay logic nghiệp vụ.

## Thay đổi dự kiến

1. **`SetupStepper.tsx` + `SetupStepper.test.tsx`**
   - Bổ sung chỉ báo tiến độ `Bước X/5` gọn trên màn hẹp (`sm:hidden`) kèm gợi ý cuộn và hai vùng mờ chuyển sắc trái/phải (`from-background to-transparent`) khi thanh bước vượt chiều rộng khung nhìn (`scrollWidth > clientWidth`).
   - Giữ nguyên `<nav aria-label="Các bước thiết lập">`, `aria-current="step"`, trạng thái `error`/`dirty` và hành vi `scrollIntoView`.
2. **`teacher/exam-sessions/new/page.tsx`**
   - Bỏ thuật ngữ kỹ thuật lộ ra giao diện: `"Snapshot tên phòng..."`, `"phòng active"`, `"học kỳ catalog"`, `"Không map được..."` sang tiếng Việt tự nhiên cho giảng viên.
3. **`FinalizeSessionButton.tsx` & `RequiredFilenamesInput.tsx`**
   - Thay chữ `"agent"` lộ ra giao diện sang `"máy sinh viên"` / `"phần mềm thi"` và `"hostname"` sang `"tên máy"`.
4. **Kiểm chứng**
   - `static-gates.sh origin/main`, Vitest toàn bộ bộ test `exam-sessions`, ESLint, `tsc --noEmit`, `next build`.
   - Chụp ảnh Playwright AFTER trên `1280px` và `390px` cho `/teacher/exam-sessions/new` và `/teacher/exam-sessions/[id]` và kiểm tra trực quan bằng `read_image`.
   - Review độc lập trước khi mở PR.
