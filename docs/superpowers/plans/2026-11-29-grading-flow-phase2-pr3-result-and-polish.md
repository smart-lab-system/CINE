# Giai đoạn 2, PR 3: trang một bài đang chấm và các lỗi nhỏ — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hoàn thiện màn chi tiết một bài đang chấm (không còn khung thang chấm trống, banner có lối về phiên chấm và đồng hồ gọn từ 1 giờ trở lên) cùng năm lỗi trình bày nhỏ đã ghi trong spec §5.3 (`SessionHeader`, ngoặc trích dẫn, nhãn "Về phiên chấm", `EmptyState` danh sách phiên rỗng, bỏ mô tả trùng ở trang chốt điểm).

**Architecture:** Toàn bộ thay đổi nằm ở lớp trình bày và một hàm định dạng thời gian thuần (`formatGradingElapsed`). `GradingInProgressAlert` nhận thêm `sessionId` tùy chọn để hiện liên kết quay về phiên chấm; `[resultId]/page.tsx` hiển thị skeleton kèm câu giải thích khi bài đang chấm và chưa có tiêu chí; `SessionHeader` nhận thêm cờ `allFinalized` để hạ nút "Chốt điểm phiên" xuống `outline`; `SessionList` dùng component `EmptyState` dùng chung khi chưa có phiên nào thu bài; `finalize/page.tsx` bỏ dòng `description` trùng với hộp công bố bên dưới. Không chạm vùng E1 (`[resultId]/_components/investigator/*`).

**Tech Stack:** Next.js 15 App Router, React 19, Tailwind (token HSL), Vitest + Testing Library (jsdom), Lucide icons.

**Spec:** `docs/superpowers/specs/2026-11-27-grading-flow-phase2-design.md` §5.3 (và §2, §3, §8). Nhánh `feat/ui-p2-s3-grading-polish`, tách từ `origin/main` `a8e43f8e` (sau khi merge PR #118 và PR #123).

## Global Constraints

- Chỉ lớp trình bày: không đổi hook dữ liệu, query, API, route, quyền hay validation.
- **Vùng E1 ngoài phạm vi:** KHÔNG sửa `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/*` (kể cả chuỗi `"màn Điều phối"` ở `InvestigatorDossier.tsx:82`) cho tới khi chủ dự án quyết định E1; ghi rõ điều này trong mô tả PR.
- Một nút chấm lại duy nhất đặt ở đầu phiên (`SessionHeader`): trong `GradingInProgressAlert` chỉ thêm liên kết `"Mở phiên để chấm lại"` tới `/teacher/grading?sessionId=…`, KHÔNG thêm `<button>`.
- Chữ theo `docs/ui-refactor/glossary.md`; tiếng Việt đủ dấu, sentence case; không emoji làm icon; chỉ dùng token màu; không lộ mã nội bộ.
- Mỗi mục lỗi nhỏ một commit riêng (theo spec §5.3).
- Thư mục làm việc `apps/web`. Lệnh: `./node_modules/.bin/vitest run <đường dẫn>`, `./node_modules/.bin/eslint .`, `./node_modules/.bin/tsc --noEmit -p .`. Mốc có sẵn trên `origin/main`: `tsc` 5 lỗi có sẵn; thư mục chấm điểm có 22 test lỗi có sẵn (từ #119/#120, không do PR này).
- `static-gates.sh` có thể đánh dấu `src/lib/grading-elapsed.ts` là "chạm logic": đây là hàm định dạng chuỗi đồng hồ thuần theo spec §5.3, giải thích rõ trong mô tả PR.
- File nguồn hiện có dùng CRLF: sửa nhiều dòng cẩn thận giữ đúng EOL (dùng `edit_file` hoặc `C:/tmp/crlf-edit.cjs`).
- Commit bằng danh tính git hiện có (`ThinhVinhPhat`); KHÔNG `Co-Authored-By`, KHÔNG "Generated with Claude Code". `git push` ghi rõ nhánh đích (`git push -u origin feat/ui-p2-s3-grading-polish`). KHÔNG merge PR: chờ chủ dự án duyệt.
- Trước khi báo xong: `code-reviewer` và VERDICT PASS (quy tắc `CLAUDE.md`); nếu có Critical/Important thì sửa bằng RED→GREEN rồi nhờ reviewer kiểm lại.

## Review Focus

Năm điều kiện biên dễ sót; mỗi mục có test ở task sở hữu mã:
1. `formatGradingElapsed`: ranh giới đúng 59 phút 59 giây (vẫn hiện giây) và đúng 1 giờ 0 phút 0 giây (`1 giờ 0 phút`, không hiện giây) (Task 1).
2. `GradingInProgressAlert`: có `sessionId` thì hiện liên kết `"Mở phiên để chấm lại"` tới `/teacher/grading?sessionId=<id>` và không có `<button>`; không có `sessionId` (hoặc rỗng) thì không hiện liên kết vỡ (Task 1).
3. `[resultId]/page.tsx`: bài `ai_grading` / `ai_graded` chưa có tiêu chí hiện skeleton + đúng câu `"AI đang chấm bài này; kết quả hiện ở đây khi xong"`; bài đã có tiêu chí (`criterionResults` khác rỗng) hoặc `aiFailedToGrade` KHÔNG hiện skeleton này (Task 2).
4. `SessionHeader`: ba trạng thái rõ ràng của `"Chốt điểm phiên"` — còn bài chưa xong (`remaining > 0`) → `outline` + chú thích `"Còn N bài chưa xong"`; sẵn sàng chốt (`remaining === 0`, `!allFinalized`) → `default`; đã chốt hết (`remaining === 0`, `allFinalized`) → `outline` và KHÔNG có chú thích `"Còn … bài chưa xong"` (Task 3).
5. `SessionList` rỗng: dùng `EmptyState` với `titleAs` không dùng `h1` (vì `PageHeader` đã có `h1`), giữ câu `"Chưa có phiên thi nào thu được bài"`, và nút `"Mở quản lý bài thu"` trỏ `/teacher/submissions`; khi đang `loading` hoặc có `error` thì không hiện `EmptyState` (Task 6).

---

### Task 1: Đồng hồ bỏ giây từ 1 giờ và banner đang chấm có liên kết về phiên

**Files:**
- Modify: `apps/web/src/lib/grading-elapsed.ts`
- Modify: `apps/web/src/lib/grading-elapsed.test.ts`
- Modify: `apps/web/src/app/teacher/grading/_components/GradingInProgressAlert.tsx`
- Create: `apps/web/src/app/teacher/grading/_components/GradingInProgressAlert.test.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/page.tsx`

**Interfaces:**
- `formatGradingElapsed(ms: number): string`:
  - `hours > 0` → `` `${hours} giờ ${minutes} phút` `` (không hiện giây).
  - `hours === 0 && minutes > 0` → `` `${minutes} phút ${seconds} giây` ``.
  - `hours === 0 && minutes === 0` → `` `${seconds} giây` ``.
- `GradingInProgressAlert`:
  ```ts
  export function GradingInProgressAlert({
    gradingTriggeredAt,
    status,
    sessionId,
  }: {
    gradingTriggeredAt?: string | null;
    status?: string;
    sessionId?: string;
  }): JSX.Element
  ```
  Khi `sessionId` có giá trị khác rỗng, nối liên kết `<Link href={`/teacher/grading?sessionId=${sessionId}`} className="font-semibold underline underline-offset-2">Mở phiên để chấm lại</Link>` trong `AlertDescription`. Không thêm nút `<button>`.
- `[resultId]/page.tsx`: truyền `sessionId={sessionId || undefined}` vào `<GradingInProgressAlert ... />`.

- [ ] **Step 1: Viết test thất bại (RED)**
  - Sửa `apps/web/src/lib/grading-elapsed.test.ts`:
    - Cập nhật case `'giờ khi quá dài'`: `formatGradingElapsed(3600_000 + 5 * 60_000 + 7_000)` → `'1 giờ 5 phút'`.
    - Thêm case ranh giới: `59 * 60_000 + 59_000` → `'59 phút 59 giây'`; `3600_000` → `'1 giờ 0 phút'`.
  - Tạo `apps/web/src/app/teacher/grading/_components/GradingInProgressAlert.test.tsx`:
    - Có `sessionId="s1"` → có link `role="link"` tên `'Mở phiên để chấm lại'` với `href="/teacher/grading?sessionId=s1"`, và `queryByRole('button')` là `null`.
    - Không có `sessionId` (hoặc `sessionId=""`) → không có link `'Mở phiên để chấm lại'`.
    - Quá 1 giờ → thông báo không chứa `'giây'`, vẫn có `'giờ'` và `'phút'`.
- [ ] **Step 2: Chạy test, xác nhận RED:**
  ```bash
  ./node_modules/.bin/vitest run src/lib/grading-elapsed.test.ts src/app/teacher/grading/_components/GradingInProgressAlert.test.tsx
  ```
  Expected: FAIL ở case `1 giờ 5 phút` và các case link trong `GradingInProgressAlert.test.tsx`.
- [ ] **Step 3: Cài đặt (GREEN)**
  - Sửa `formatGradingElapsed` trong `apps/web/src/lib/grading-elapsed.ts` (và cập nhật comment đầu hàm).
  - Sửa `GradingInProgressAlert.tsx` thêm prop `sessionId?: string` và render `<Link>` khi có `sessionId`.
  - Sửa dòng gọi `<GradingInProgressAlert>` trong `apps/web/src/app/teacher/grading/[resultId]/page.tsx` để truyền `sessionId={sessionId || undefined}`.
- [ ] **Step 4: Chạy lại test + lint:**
  ```bash
  ./node_modules/.bin/vitest run src/lib/grading-elapsed.test.ts src/app/teacher/grading/_components/GradingInProgressAlert.test.tsx src/app/teacher/grading/[resultId]/page.test.tsx
  ./node_modules/.bin/eslint src/lib/grading-elapsed.ts src/lib/grading-elapsed.test.ts src/app/teacher/grading/_components/GradingInProgressAlert.tsx src/app/teacher/grading/_components/GradingInProgressAlert.test.tsx src/app/teacher/grading/[resultId]/page.tsx
  ```
  Expected: tất cả test PASS, 0 lỗi eslint.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/web/src/lib/grading-elapsed.ts apps/web/src/lib/grading-elapsed.test.ts apps/web/src/app/teacher/grading/_components/GradingInProgressAlert.tsx apps/web/src/app/teacher/grading/_components/GradingInProgressAlert.test.tsx apps/web/src/app/teacher/grading/[resultId]/page.tsx
  git commit -m "feat(ui): đồng hồ bỏ giây từ 1 giờ và thêm liên kết mở phiên trong banner đang chấm (Giai đoạn 2)"
  ```

---

### Task 2: Khung "Thang chấm & giải trình" hiện skeleton và câu giải thích khi bài đang chấm chưa có tiêu chí

**Files:**
- Modify: `apps/web/src/app/teacher/grading/[resultId]/page.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/page.test.tsx`

**Interfaces:**
- Điều kiện hiển thị: `const waitingForCriteria = readOnly && !aiFailedToGrade && visibleRows.length === 0;`
- Nội dung bên trong `CardContent[data-criteria-scroll]` khi `waitingForCriteria` đúng:
  - Một câu `<p role="status" className="text-small text-muted-foreground">AI đang chấm bài này; kết quả hiện ở đây khi xong.</p>`
  - Ba thanh `<Skeleton aria-hidden="true" ... />` mô phỏng danh sách tiêu chí đang nạp (chiều cao hợp lý `h-20 w-full`, `h-20 w-full`, `h-16 w-4/5`).
- Khi `waitingForCriteria` sai: giữ nguyên nhánh `aiFailedToGrade` (`ManualCriterionCard`) và nhánh `CriterionCard`.

- [ ] **Step 1: Viết test thất bại (RED)** trong `apps/web/src/app/teacher/grading/[resultId]/page.test.tsx`:
  - `'bài đang chấm chưa có tiêu chí → khung Thang chấm hiện câu chờ và skeleton thay vì trống'`: `status: 'ai_grading'`, `criterionResults: []` → có text `'AI đang chấm bài này; kết quả hiện ở đây khi xong.'`, có ít nhất 1 phần tử skeleton (ví dụ `aria-hidden="true"` bên trong vùng `[data-criteria-scroll]`), và banner có link `'Mở phiên để chấm lại'` trỏ `/teacher/grading?sessionId=e1`.
  - `'bài đang chấm nhưng đã có tiêu chí → vẫn hiện các tiêu chí, không đè skeleton'`: `status: 'ai_graded'` kèm `criterionResults` có `c1` → không hiện `'AI đang chấm bài này; kết quả hiện ở đây khi xong.'`, vẫn hiện tiêu chí `'Xử lý nhất quán dữ liệu'`.
- [ ] **Step 2: Chạy test, xác nhận RED:**
  ```bash
  ./node_modules/.bin/vitest run src/app/teacher/grading/[resultId]/page.test.tsx
  ```
  Expected: test mới FAIL vì chưa có câu chờ và skeleton.
- [ ] **Step 3: Cài đặt (GREEN)** trong `apps/web/src/app/teacher/grading/[resultId]/page.tsx`.
- [ ] **Step 4: Chạy lại test + lint:**
  ```bash
  ./node_modules/.bin/vitest run src/app/teacher/grading/[resultId]/page.test.tsx
  ./node_modules/.bin/eslint src/app/teacher/grading/[resultId]/page.tsx src/app/teacher/grading/[resultId]/page.test.tsx
  ```
  Expected: toàn bộ test trong `page.test.tsx` PASS, 0 lỗi eslint.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/web/src/app/teacher/grading/[resultId]/page.tsx apps/web/src/app/teacher/grading/[resultId]/page.test.tsx
  git commit -m "feat(ui): hiện skeleton và giải thích thay khung thang chấm trống khi bài đang chấm (Giai đoạn 2)"
  ```

---

### Task 3: `SessionHeader` — "Chốt điểm phiên" thành nút phụ khi mọi bài đã chốt

**Files:**
- Modify: `apps/web/src/app/teacher/grading/_components/SessionHeader.tsx`
- Create: `apps/web/src/app/teacher/grading/_components/SessionHeader.test.tsx`
- Modify: `apps/web/src/app/teacher/grading/page.tsx`
- Modify: `apps/web/src/app/teacher/grading/page.test.tsx`

**Interfaces:**
- `SessionHeader` thêm prop tùy chọn `allFinalized?: boolean` (mặc định `false`).
- Logic variant của nút `"Chốt điểm phiên"` khi `resultCount > 0`:
  `variant={remaining > 0 || allFinalized ? 'outline' : 'default'}`.
  Dòng `"Còn {remaining} bài chưa xong"` chỉ hiện khi `remaining > 0` (không hiện khi `allFinalized` và `remaining === 0`).
- `apps/web/src/app/teacher/grading/page.tsx`: tính `const allFinalized = list.length > 0 && counts.finalised === list.length;` và truyền `allFinalized={allFinalized}` vào `<SessionHeader ... />`.

- [ ] **Step 1: Viết test thất bại (RED)**
  - Tạo `apps/web/src/app/teacher/grading/_components/SessionHeader.test.tsx`:
    - `resultCount: 5, remaining: 0, allFinalized: false` → link `'Chốt điểm phiên'` dùng variant chính (có class `bg-primary`, không có `border-input` của outline).
    - `resultCount: 5, remaining: 2, allFinalized: false` → link `'Chốt điểm phiên'` dùng variant `outline` (không có `bg-primary`), hiện `'Còn 2 bài chưa xong'`.
    - `resultCount: 5, remaining: 0, allFinalized: true` → link `'Chốt điểm phiên'` dùng variant `outline` (không có `bg-primary`), KHÔNG hiện `'Còn'`.
  - Thêm test trong `apps/web/src/app/teacher/grading/page.test.tsx`: khi mọi bài trong phiên đều `finalized` / `exported`, link `'Chốt điểm phiên'` dùng variant phụ (`outline`, không mang `bg-primary`).
- [ ] **Step 2: Chạy test, xác nhận RED:**
  ```bash
  ./node_modules/.bin/vitest run src/app/teacher/grading/_components/SessionHeader.test.tsx src/app/teacher/grading/page.test.tsx
  ```
  Expected: case `allFinalized: true` FAIL (vẫn đang mang `bg-primary`).
- [ ] **Step 3: Cài đặt (GREEN)** trong `SessionHeader.tsx` và `page.tsx`.
- [ ] **Step 4: Chạy lại test + lint:**
  ```bash
  ./node_modules/.bin/vitest run src/app/teacher/grading/_components/SessionHeader.test.tsx src/app/teacher/grading/page.test.tsx
  ./node_modules/.bin/eslint src/app/teacher/grading/_components/SessionHeader.tsx src/app/teacher/grading/_components/SessionHeader.test.tsx src/app/teacher/grading/page.tsx src/app/teacher/grading/page.test.tsx
  ```
  Expected: toàn bộ test PASS, 0 lỗi eslint.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/web/src/app/teacher/grading/_components/SessionHeader.tsx apps/web/src/app/teacher/grading/_components/SessionHeader.test.tsx apps/web/src/app/teacher/grading/page.tsx apps/web/src/app/teacher/grading/page.test.tsx
  git commit -m "fix(ui): nút Chốt điểm phiên chuyển thành nút phụ khi mọi bài đã chốt (Giai đoạn 2)"
  ```

---

### Task 4: Đổi ngoặc trích dẫn `„…”` sang `“…”` ở `AdvocatePanel` và `CriterionCard`

**Files:**
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/AdvocatePanel.tsx` (dòng 92)
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/AdvocatePanel.test.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/CriterionCard.tsx` (dòng 165)
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/CriterionCard.test.tsx`

- [ ] **Step 1: Viết test thất bại (RED)**
  - `AdvocatePanel.test.tsx`: thêm case `'trích dẫn dùng ngoặc kép mở/đóng kiểu “…”'`: kiểm `screen.getByText('“ghi một bản ghi trạng thái trung gian”')` có mặt và `container.textContent` không chứa `\u201e`.
  - `CriterionCard.test.tsx`: thêm case `'trích dẫn dùng ngoặc kép mở/đóng kiểu “…”'`: kiểm `screen.getByText(/“ghi một bản ghi trạng thái trung gian”/)` có mặt và `container.textContent` không chứa `\u201e`.
- [ ] **Step 2: Chạy test, xác nhận RED:**
  ```bash
  ./node_modules/.bin/vitest run src/app/teacher/grading/[resultId]/_components/AdvocatePanel.test.tsx src/app/teacher/grading/[resultId]/_components/CriterionCard.test.tsx
  ```
  Expected: 2 case mới FAIL vì vẫn dùng `„`.
- [ ] **Step 3: Cài đặt (GREEN)** đổi `„` (`\u201e`) → `“` (`\u201c`) tại `AdvocatePanel.tsx:92` và `CriterionCard.tsx:165`.
- [ ] **Step 4: Chạy lại test + lint:**
  ```bash
  ./node_modules/.bin/vitest run src/app/teacher/grading/[resultId]/_components/AdvocatePanel.test.tsx src/app/teacher/grading/[resultId]/_components/CriterionCard.test.tsx
  ./node_modules/.bin/eslint src/app/teacher/grading/[resultId]/_components/AdvocatePanel.tsx src/app/teacher/grading/[resultId]/_components/AdvocatePanel.test.tsx src/app/teacher/grading/[resultId]/_components/CriterionCard.tsx src/app/teacher/grading/[resultId]/_components/CriterionCard.test.tsx
  ```
  Expected: toàn bộ test PASS, 0 lỗi eslint.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/web/src/app/teacher/grading/[resultId]/_components/AdvocatePanel.tsx apps/web/src/app/teacher/grading/[resultId]/_components/AdvocatePanel.test.tsx apps/web/src/app/teacher/grading/[resultId]/_components/CriterionCard.tsx apps/web/src/app/teacher/grading/[resultId]/_components/CriterionCard.test.tsx
  git commit -m "fix(ui): đổi ngoặc trích dẫn sang kiểu “…” ở AdvocatePanel và CriterionCard (Giai đoạn 2)"
  ```

---

### Task 5: Đổi "Về màn Điều phối" thành "Về phiên chấm" và bổ sung glossary

**Files:**
- Modify: `docs/ui-refactor/glossary.md`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/page.tsx` (dòng 173 và 222)
- Modify: `apps/web/src/app/teacher/grading/[resultId]/page.test.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/AuditReview.tsx` (dòng 61)
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/AuditReview.test.tsx`

**Lưu ý E1:** `InvestigatorDossier.tsx:82` (`màn Điều phối`) thuộc vùng E1 nên KHÔNG sửa trong PR này; ghi rõ trong mô tả PR.

- [ ] **Step 1: Viết test thất bại (RED)**
  - `page.test.tsx`: thêm case kiểm link quay lại có tên `'Về phiên chấm'` (trỏ `/teacher/grading?sessionId=e1`), và ở trạng thái `!result` có link `'phiên chấm'` (không còn `'Điều phối'`).
  - `AuditReview.test.tsx`: thêm case kiểm link quay lại có tên `'Về phiên chấm'` và không còn `'Điều phối'`.
- [ ] **Step 2: Chạy test, xác nhận RED:**
  ```bash
  ./node_modules/.bin/vitest run src/app/teacher/grading/[resultId]/page.test.tsx src/app/teacher/grading/[resultId]/_components/AuditReview.test.tsx
  ```
  Expected: các case mới FAIL vì vẫn hiển thị `'Về màn Điều phối'`.
- [ ] **Step 3: Cài đặt (GREEN)**
  - Thêm dòng vào bảng Chấm điểm trong `docs/ui-refactor/glossary.md`: `| Về phiên chấm | Về màn Điều phối | Liên kết quay lại phiên chấm từ trang chi tiết bài | đã áp dụng |`.
  - Đổi `Về màn Điều phối` → `Về phiên chấm` và `màn Điều phối` → `phiên chấm` ở `[resultId]/page.tsx` và `AuditReview.tsx`.
- [ ] **Step 4: Chạy lại test + lint:**
  ```bash
  ./node_modules/.bin/vitest run src/app/teacher/grading/[resultId]/page.test.tsx src/app/teacher/grading/[resultId]/_components/AuditReview.test.tsx
  ./node_modules/.bin/eslint src/app/teacher/grading/[resultId]/page.tsx src/app/teacher/grading/[resultId]/page.test.tsx src/app/teacher/grading/[resultId]/_components/AuditReview.tsx src/app/teacher/grading/[resultId]/_components/AuditReview.test.tsx
  ```
  Expected: toàn bộ test PASS, 0 lỗi eslint.
- [ ] **Step 5: Commit**
  ```bash
  git add docs/ui-refactor/glossary.md apps/web/src/app/teacher/grading/[resultId]/page.tsx apps/web/src/app/teacher/grading/[resultId]/page.test.tsx apps/web/src/app/teacher/grading/[resultId]/_components/AuditReview.tsx apps/web/src/app/teacher/grading/[resultId]/_components/AuditReview.test.tsx
  git commit -m "fix(ui): đổi Về màn Điều phối thành Về phiên chấm và bổ sung glossary (Giai đoạn 2)"
  ```

---

### Task 6: Danh sách phiên rỗng dùng `EmptyState` có hành động "Mở quản lý bài thu"

**Files:**
- Modify: `apps/web/src/app/teacher/grading/_components/session-list/SessionList.tsx`
- Modify: `apps/web/src/app/teacher/grading/_components/session-list/SessionList.test.tsx`

**Interfaces:**
- Consumes: `EmptyState` từ `@/components/layout/empty-state`, `Inbox` (hoặc `FolderOpen`) từ `lucide-react`, `Link` từ `next/link`, `Button` từ `@/components/ui/button`.
- Khi `!loading && !error && rows.length === 0`:
  ```tsx
  <EmptyState
    icon={Inbox}
    title="Chưa có phiên thi nào thu được bài"
    titleAs="h2"
    description="Chấm điểm chỉ làm việc với bài đã thu. Mở quản lý bài thu để theo dõi và thu bài trước khi chấm."
    action={
      <Button asChild variant="outline">
        <Link href="/teacher/submissions">Mở quản lý bài thu</Link>
      </Button>
    }
  />
  ```
  Giữ `titleAs="h2"` (không dùng `h1` vì `PageHeader` phía trên đã có `<h1>Chấm điểm</h1>`).

- [ ] **Step 1: Viết test thất bại (RED)** trong `SessionList.test.tsx`:
  - Trong case `'nothing to grade → says so; loading → no empty message; error → the alert'`: thêm khẳng định `screen.getByRole('heading', { level: 2, name: 'Chưa có phiên thi nào thu được bài' })` và `screen.getByRole('link', { name: 'Mở quản lý bài thu' })` có `href="/teacher/submissions"`; khi `loading` hoặc `error` thì không có link này.
- [ ] **Step 2: Chạy test, xác nhận RED:**
  ```bash
  ./node_modules/.bin/vitest run src/app/teacher/grading/_components/session-list/SessionList.test.tsx src/app/teacher/grading/page.test.tsx
  ```
  Expected: FAIL vì chưa có heading `h2` và link `'Mở quản lý bài thu'`.
- [ ] **Step 3: Cài đặt (GREEN)** trong `SessionList.tsx`.
- [ ] **Step 4: Chạy lại test + lint:**
  ```bash
  ./node_modules/.bin/vitest run src/app/teacher/grading/_components/session-list/SessionList.test.tsx src/app/teacher/grading/page.test.tsx
  ./node_modules/.bin/eslint src/app/teacher/grading/_components/session-list/SessionList.tsx src/app/teacher/grading/_components/session-list/SessionList.test.tsx
  ```
  Expected: toàn bộ test PASS, 0 lỗi eslint.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/web/src/app/teacher/grading/_components/session-list/SessionList.tsx apps/web/src/app/teacher/grading/_components/session-list/SessionList.test.tsx
  git commit -m "feat(ui): dùng EmptyState có hành động mở quản lý bài thu khi danh sách phiên rỗng (Giai đoạn 2)"
  ```

---

### Task 7: Trang chốt điểm — bỏ câu mô tả trùng với hộp "Chốt là mốc công bố"

**Files:**
- Modify: `apps/web/src/app/teacher/grading/finalize/page.tsx`
- Modify: `apps/web/src/app/teacher/grading/finalize/page.test.tsx`

- [ ] **Step 1: Viết test thất bại (RED)** trong `finalize/page.test.tsx`:
  - Thêm case `'does not repeat the publish-milestone description in PageHeader'`: `expect(screen.queryByText(/Công bố điểm chính thức của cả phiên/)).not.toBeInTheDocument()`.
- [ ] **Step 2: Chạy test, xác nhận RED:**
  ```bash
  ./node_modules/.bin/vitest run src/app/teacher/grading/finalize/page.test.tsx
  ```
  Expected: case mới FAIL vì `PageHeader` vẫn đang có `description`.
- [ ] **Step 3: Cài đặt (GREEN)**: bỏ prop `description` khỏi `<PageHeader title="Chốt điểm phiên" />` trong `apps/web/src/app/teacher/grading/finalize/page.tsx`.
- [ ] **Step 4: Chạy lại test + lint:**
  ```bash
  ./node_modules/.bin/vitest run src/app/teacher/grading/finalize/page.test.tsx
  ./node_modules/.bin/eslint src/app/teacher/grading/finalize/page.tsx src/app/teacher/grading/finalize/page.test.tsx
  ```
  Expected: toàn bộ test PASS, 0 lỗi eslint.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/web/src/app/teacher/grading/finalize/page.tsx apps/web/src/app/teacher/grading/finalize/page.test.tsx
  git commit -m "fix(ui): bỏ câu mô tả trùng lặp trên đầu trang Chốt điểm phiên (Giai đoạn 2)"
  ```

---

### Task 8: Kiểm chứng, chụp ảnh SAU, review và mở PR

- [ ] **Step 1: Cổng tĩnh, lint, typecheck, test, build:**
  - Chạy `static-gates.sh origin/main --full` (skill `cine-verify-ui`).
  - Chạy `./node_modules/.bin/eslint .` → 0 lỗi.
  - Chạy `./node_modules/.bin/tsc --noEmit -p .` → chỉ đúng 5 lỗi có sẵn.
  - Chạy toàn bộ test các file chạm tới và đối chiếu thư mục `grading/` (chỉ 22 lỗi có sẵn như `origin/main`).
  - Chạy `next build` (chạy nền, chờ xong, không bật bản thứ hai) → thành công.
- [ ] **Step 2: Chụp ảnh SAU trên stack thật và đọc từng ảnh:**
  - Đảm bảo Docker (`cine-postgres-1`, `cine-redis-1`, `cine-minio-1`), API 4011 và web 3011 chạy.
  - Chụp các route bị ảnh hưởng (`s1-list-empty`, `s2-session-stack`, `s3-result-grading`, `s3-result-ai-graded`, `s3-result-flagged`, `s4-finalize-stack`, `s4-finalize-sort`) ở 390px và 1280px vào `C:/tmp/ui-evidence/phase2-pr3/after`.
  - Mở và đọc trực tiếp từng ảnh SAU (sau lần sửa cuối) để xác nhận không khung trống, không tràn, đúng bố cục.
  - Tắt server 3011 và 4011 sau khi chụp xong.
- [ ] **Step 3: Gọi `code-reviewer` cho cả nhánh:**
  - Chờ `VERDICT`. Nếu FAIL hoặc có Critical/Important, sửa theo RED→GREEN, chụp lại ảnh liên quan nếu đổi UI, rồi nhờ reviewer kiểm lại cho tới khi PASS.
  - Điểm Minor (nếu có) ghi sổ và báo chủ dự án.
- [ ] **Step 4: Dọn sổ tay, push và mở PR:**
  - Xoá `.superpowers/sdd/2026-11-29-grading-flow-phase2-pr3-result-and-polish` bằng `rm -rf`.
  - Push nhánh: `git push -u origin feat/ui-p2-s3-grading-polish`.
  - Mở PR: `gh pr create --repo smart-lab-system/CINE --base main --head feat/ui-p2-s3-grading-polish ...` (kiểm body không có "Generated with Claude Code" hay `Co-Authored-By`, ghi rõ vùng E1 `InvestigatorDossier.tsx` được giữ nguyên). KHÔNG merge.
