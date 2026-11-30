# Giai đoạn 2, Lát cắt 2, PR 5: thẻ `< 820px` cho Danh sách Phiên thi & Bài thu — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xoá tình trạng bảng bị cắt cột trạng thái, thời gian và nút thao tác trên viewport hẹp (`390px`) ở hai màn danh sách lõi của Lát cắt 2 (`/teacher/exam-sessions` và `/teacher/submissions`) bằng cùng mẫu thiết kế đã chứng minh ở PR #118 (dưới 820px vẽ thẻ qua `useMediaQuery(NARROW_LIST_QUERY)`, từ 820px giữ nguyên bảng), đồng thời thu gọn thanh 5 bộ lọc của `/teacher/exam-sessions` trên `< sm` và nâng vùng chạm nút thao tác ở `SessionTable`.

**Architecture:** Toàn bộ thay đổi nằm ở lớp trình bày trong `apps/web/src/app/teacher/exam-sessions/*` và `apps/web/src/app/teacher/submissions/*` — tái sử dụng nguyên `useMediaQuery` + `NARROW_LIST_QUERY` (`'(max-width: 819px)'`) từ `apps/web/src/hooks/useMediaQuery.ts`, không sửa `apps/api/`, không sửa `src/lib/` hay `src/hooks/`, không đổi query, route, quyền hay logic lọc/nhóm.
- Ở `teacher/exam-sessions`: tách `ExamSessionCards` thành component riêng đặt tại `_components/ExamSessionCards.tsx`, vẽ `<ul role="list">` các thẻ phiên thi khi `narrow && view === 'table'`. Trên `< sm`, thanh bộ lọc chỉ mở sẵn ô tìm kiếm + nút gập `"Bộ lọc"` (kèm số bộ lọc đang bật); trên `sm:` trở lên luôn hiện đầy đủ như cũ.
- Ở `teacher/submissions`: tách `SubmissionSessionCards` đặt tại `_components/SubmissionSessionCards.tsx` (dùng chung `StatusCell` đã tách nội bộ trong `SessionTable.tsx`), vẽ theo từng nhóm lớp khi `narrow` (`< 820px`), giữ đúng phân biệt `<a>` cho điều hướng (`Xem chi tiết phiên`, `Chấm điểm`) và `<button>` cho hành động ghi (`Khép phiên`/`Mở lại phiên`, `Lưu trữ phiên`/`Bỏ lưu trữ`) với vùng chạm `min-h-10` trên thẻ và nâng nút icon bảng desktop từ `h-7 w-7` lên `h-9 w-9`.

**Tech Stack:** Next.js 15 App Router, React 19, Tailwind CSS (token HSL trong `apps/web/tailwind.config.ts` và `apps/web/src/app/globals.css`), Vitest + Testing Library (jsdom), Lucide icons.

**Base:** Nhánh `feat/ui-p2-s5-sessions-submissions-cards`, tách từ `origin/main` `bf51d6b3` (sau khi merge PR #125 — khép kín Lát cắt 1).

## Global Constraints

- Chỉ lớp trình bày: không sửa `apps/api/`, `src/hooks/`, `src/lib/`, route, quyền hay logic nghiệp vụ. `static-gates.sh origin/main --full` phải đạt sạch 0 ngoại lệ chạm logic.
- Không dùng màu thô/hex ngoài hệ token; không dùng emoji làm icon chức năng; tiếng Việt đủ dấu, sentence case.
- Mỗi danh sách thẻ `<ul>` phải có `role="list"` (Safari VoiceOver).
- Mọi nút thao tác trên thẻ `390px` phải có chiều cao chạm tối thiểu `min-h-10` (≥ 40px), không cắt chữ, không tràn ngang (`scrollWidth <= innerWidth`).
- Commit bằng danh tính git hiện có (`ThinhVinhPhat`); tuyệt đối KHÔNG `Co-Authored-By`, KHÔNG "Generated with Claude Code". `git push` ghi rõ nhánh đích (`git push -u origin feat/ui-p2-s5-sessions-submissions-cards`). KHÔNG merge PR: chờ chủ dự án duyệt.
- Trước khi báo xong: chạy `code-reviewer` độc lập cho cả nhánh và đạt `VERDICT: PASS`.

## Review Focus

Năm điều kiện biên cần khóa bằng test:
1. **Đúng một bố cục trong DOM (`useMediaQuery`):** ở `>= 820px` chỉ có `<table>` (không vẽ thẻ); ở `< 820px` chỉ có `<ul role="list">` thẻ (không vẽ `<table>`).
2. **Đủ thông tin & hành động trên thẻ Phiên thi (`ExamSessionCards`):** mỗi thẻ hiện tên phiên, badge trạng thái (`displayStatus.label`), nút sao chép mã phiên (`aria-label="Sao chép mã phiên thi <code>"`, `stopPropagation` để không kích hoạt điều hướng thẻ), lớp · phòng · loại · thời gian bắt đầu, và hai nút link `Thiết lập` + `Vận hành` trỏ đúng URL.
3. **Bộ lọc gập trên `< sm` ở `/teacher/exam-sessions`:** nút `"Bộ lọc"` có `type="button"` và `aria-expanded`, hiện số lượng bộ lọc phụ đang bật (khác mặc định), mở ra cho phép chọn học kỳ/lớp/trạng thái/loại như cũ mà không phá bất kỳ test bộ lọc nào ở `page.test.tsx`.
4. **Đủ nhóm lớp & đúng vai thẻ/nút ở `SubmissionSessionCards`:** giữ nguyên tiêu đề nhóm lớp (`tên lớp`, `N phiên · M sinh viên · K cần chú ý`), giữ đúng `<a>` cho `Xem chi tiết phiên` & `Chấm điểm`, `<button type="button">` cho `Khép phiên`/`Mở lại phiên` & `Lưu trữ phiên`/`Bỏ lưu trữ`, và `opacity-60` khi phiên đã khép.
5. **Không chạm logic hay phá test cũ:** toàn bộ test hiện có của `teacher/exam-sessions/page.test.tsx` và `teacher/submissions/_components/SessionTable.test.tsx` + `teacher/submissions/page.test.tsx` phải PASS 100%.

---

### Task 1: Tạo `ExamSessionCards` và tích hợp `< 820px` + bộ lọc gập mobile vào `teacher/exam-sessions/page.tsx`

**Files:**
- Create: `apps/web/src/app/teacher/exam-sessions/_components/ExamSessionCards.tsx`
- Create: `apps/web/src/app/teacher/exam-sessions/_components/ExamSessionCards.test.tsx`
- Modify: `apps/web/src/app/teacher/exam-sessions/page.tsx`
- Modify: `apps/web/src/app/teacher/exam-sessions/page.test.tsx`

**Interfaces:**
- `ExamSessionCards`:
  ```ts
  interface ExamSessionCardsProps {
    sessions: ExamSession[];
    statusNow: number;
    onOpenSession: (href: string) => void;
    onCopyCode: (code: string) => void;
  }
  ```
  - Render `<ul role="list" className="flex flex-col gap-3">`.
  - Mỗi thẻ `<li key={session.id}>`:
    - Hàng 1: tên phiên (`<Link href={rowHref} className="font-semibold text-foreground hover:underline">`) + `<Badge variant={displayStatus.variant} className={EXAM_SESSION_STATUS_BADGE_CLASS}>{displayStatus.label}</Badge>`.
    - Hàng 2: nút sao chép mã phiên (`min-h-10`, `font-mono`, `aria-label={`Sao chép mã phiên thi ${session.code}`}`) + loại kỳ thi + thời gian bắt đầu (`tabular-nums`).
    - Hàng 3: lớp (`formatSectionAndNominalClass`) · phòng (`font-mono`).
    - Hàng 4: hai nút `Thiết lập` (`/teacher/exam-sessions/${session.id}`) và `Vận hành` (`/exam-sessions/${session.id}`) dạng `Button asChild variant="outline" size="sm" className="min-h-10 flex-1"`.
- Trong `teacher/exam-sessions/page.tsx`:
  - Thêm `const isNarrow = useMediaQuery(NARROW_LIST_QUERY);` và `const [filtersOpen, setFiltersOpen] = useState(false);`.
  - Đếm `activeExtraFilterCount` (lớp !== `'all'`, trạng thái !== `'all'`, loại !== `'all'`, cộng 1 nếu `semesterFilter.semesterName !== null`? Chỉ đếm 3 bộ lọc phụ trạng thái/loại/lớp để không báo badge giả khi đang ở học kỳ mặc định).
  - Trên `< sm`: ô Tìm kiếm + nút `<Button type="button" variant="outline" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((v) => !v)} className="min-h-10 sm:hidden">Bộ lọc{activeExtraFilterCount > 0 ? ` (${activeExtraFilterCount})` : ''}</Button>`.
  - Khối 4 bộ lọc phụ (`SemesterFilter`, Lớp, Trạng thái, Loại) dùng `className={cn(filtersOpen ? 'flex flex-col gap-3 sm:contents' : 'hidden sm:contents')}` để trên `sm:` trở lên luôn hiện phẳng như cũ và trong jsdom (test desktop mặc định) vẫn truy cập được ngay!
  - Khi `isNarrow` là `true` ở chế độ `view === 'table'`, vẽ `<ExamSessionCards />` thay cho `<Card><Table>...</Table></Card>`.

- [ ] **Step 1: Viết test RED** trong `ExamSessionCards.test.tsx` (render đủ tên, badge trạng thái, nút chép mã gọi `onCopyCode`, lớp/phòng/loại/thời gian, 2 link `Thiết lập` & `Vận hành`, `role="list"`) và thêm test ở `teacher/exam-sessions/page.test.tsx` (kiểm `isNarrow = true` vẽ thẻ thay bảng, `isNarrow = false` giữ bảng, và nút `"Bộ lọc"` mở/đóng `aria-expanded`).
- [ ] **Step 2: Chạy vitest xác nhận RED.**
- [ ] **Step 3: Cài đặt GREEN** `ExamSessionCards.tsx` và cập nhật `teacher/exam-sessions/page.tsx`.
- [ ] **Step 4: Chạy lại vitest + eslint** cho `teacher/exam-sessions/` → 100% PASS, 0 lỗi eslint.
- [ ] **Step 5: Commit:**
  `feat(ui): chuyển danh sách phiên thi sang thẻ dưới 820px và thu gọn bộ lọc trên màn hẹp (Giai đoạn 2, PR 5)`

---

### Task 2: Tạo `SubmissionSessionCards`, tích hợp `< 820px` và nâng vùng chạm ở `teacher/submissions/_components/SessionTable.tsx`

**Files:**
- Create: `apps/web/src/app/teacher/submissions/_components/SubmissionSessionCards.tsx`
- Create: `apps/web/src/app/teacher/submissions/_components/SubmissionSessionCards.test.tsx`
- Modify: `apps/web/src/app/teacher/submissions/_components/SessionTable.tsx`
- Modify: `apps/web/src/app/teacher/submissions/_components/SessionTable.test.tsx`

**Interfaces:**
- Export `SessionStatusCell` (từ `StatusCell` trong `SessionTable.tsx`) để cả `SessionTable` và `SubmissionSessionCards` dùng chung một nguồn chân lý hiển thị cột Tình trạng.
- `SubmissionSessionCards` nhận đúng props của `SessionTableProps` (`groups`, `now`, `onArchive`, `onCloseAttention`):
  - Với mỗi `group`: `<section key={group.key}>` gồm thanh tiêu đề nhóm (`group.className ?? 'Không gắn lớp'` + `N phiên · M sinh viên · K cần chú ý`) và `<ul role="list" className="flex flex-col gap-2.5">`.
  - Mỗi thẻ `<li key={item.id}>` (mang `opacity-60` nếu `item.attentionClosedAt !== null`):
    - Hàng 1: tên phiên (`font-medium text-foreground`) + loại (`EXAM_TYPE_LABELS`).
    - Hàng 2: thời gian (`tabular-nums`) · phòng (`item.roomName`).
    - Hàng 3: `<SessionStatusCell item={item} now={now} />`.
    - Hàng 4: 4 hành động rõ nhãn với `min-h-10`:
      - `<Link href={/teacher/submissions/${item.id}} aria-label="Xem chi tiết phiên">` (`Chi tiết`)
      - `<Link href={/teacher/grading?sessionId=${item.id}} aria-label="Chấm điểm">` (`Chấm điểm`)
      - `<button type="button" aria-label={...} onClick={() => onCloseAttention(...)}>` (`Khép` / `Mở lại`)
      - `<button type="button" aria-label={...} onClick={() => onArchive(...)}>` (`Lưu trữ` / `Bỏ lưu trữ`)
- Trong `SessionTable.tsx`:
  - `const isNarrow = useMediaQuery(NARROW_LIST_QUERY);` → nếu `isNarrow`, return `<SubmissionSessionCards groups={groups} now={now} onArchive={onArchive} onCloseAttention={onCloseAttention} />`.
  - Ở bảng desktop (`>= 820px`): nâng nút `IconAction` từ `h-7 w-7` lên `h-9 w-9` (`h-4 w-4` icon).

- [ ] **Step 1: Viết test RED** trong `SubmissionSessionCards.test.tsx` (đủ tiêu đề nhóm lớp, trạng thái, 2 link `<a>` + 2 nút `<button>`, đảo nhãn khi đã lưu trữ/khép, gọi `onArchive`/`onCloseAttention`, `role="list"`) và thêm test ở `SessionTable.test.tsx` xác nhận ở `< 820px` vẽ `<ul role="list">` không có `<table>`, ở `>= 820px` giữ đúng 1 `<table>`.
- [ ] **Step 2: Chạy vitest xác nhận RED.**
- [ ] **Step 3: Cài đặt GREEN** `SubmissionSessionCards.tsx` và cập nhật `SessionTable.tsx`.
- [ ] **Step 4: Chạy lại vitest + eslint** cho `teacher/submissions/` → 100% PASS, 0 lỗi eslint.
- [ ] **Step 5: Commit:**
  `feat(ui): chuyển bảng bài thu sang thẻ dưới 820px và nâng vùng chạm thao tác (Giai đoạn 2, PR 5)`

---

### Task 3: Kiểm tra & tối ưu `FilterRail` / bố cục `teacher/submissions/page.tsx` trên `390px` (nếu cần)

**Files:**
- Inspect & (if needed) Modify: `apps/web/src/app/teacher/submissions/_components/FilterRail.tsx`, `apps/web/src/app/teacher/submissions/page.tsx`

- [ ] **Step 1:** Đọc `FilterRail.tsx` và phần JSX cuối `teacher/submissions/page.tsx` kiểm tra xem trên `390px` có tràn ngang, nút nhỏ `< 40px` hay khối lọc chiếm quá nhiều chiều cao không. Nếu có, viết test RED → sửa GREEN → commit riêng; nếu đã gọn sạch thì ghi nhận và chuyển thẳng sang Task 4.

---

### Task 4: Kiểm chứng, chụp ảnh thực BEFORE/AFTER (390px & 1280px), duyệt mắt ảnh, review độc lập và mở PR

- [ ] **Step 1: Cổng tĩnh, lint, typecheck, test, build:**
  - `static-gates.sh origin/main --full` → 0 vi phạm chạm logic, màu thô sạch, emoji sạch.
  - `./node_modules/.bin/eslint .` → 0 lỗi.
  - `./node_modules/.bin/tsc --noEmit -p .` → 0 lỗi mới (chỉ đúng 5 lỗi có sẵn).
  - `vitest` cho toàn bộ `teacher/exam-sessions/` và `teacher/submissions/` → 100% PASS.
  - `next build` → thành công.
- [ ] **Step 2: Chụp ảnh AFTER trên stack thật (`examcollect_ui`, API 4011 + Web 3011 `next dev`) và duyệt mắt bằng `read_image`:**
  - Route 1: `/teacher/exam-sessions` (`390px` & `1280px`) — xác nhận `overflowX: false`, thẻ hiển thị đầy đủ trạng thái/mã/nút ở `390px`, bộ lọc gập gọn, bảng giữ nguyên ở `1280px`, 0 lỗi console/network.
  - Route 2: `/teacher/submissions` (`390px` & `1280px`) — xác nhận `overflowX: false`, thẻ theo nhóm lớp ở `390px`, nút thao tác đạt chuẩn chạm, bảng giữ nguyên ở `1280px`, 0 lỗi console/network.
  - Tắt server 4011 & 3011 sau khi chụp xong.
- [ ] **Step 3: Chạy `code-reviewer` độc lập** → đạt `VERDICT: PASS`.
- [ ] **Step 4: Dọn sổ tay SDD, push `feat/ui-p2-s5-sessions-submissions-cards`, mở PR (KHÔNG merge).**
