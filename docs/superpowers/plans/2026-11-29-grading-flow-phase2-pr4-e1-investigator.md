# Giai đoạn 2, PR 4: hoàn thiện E1 hồ sơ lỗi (`investigator`) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Khép kín luồng chấm điểm Giai đoạn 2 bằng cách hoàn thiện màn hồ sơ lỗi của pipeline `investigator` (E1) theo bốn điểm chủ dự án đã chốt: dùng tên lỗi đọc được (`ruleName`) làm tiêu đề chính và đẩy mã nội bộ (`ruleKey`) xuống nhãn phụ nhỏ; gộp nút "Chấm tay" về duy nhất `DecisionBlock` khi khối này có mặt; đưa `DecisionBlock` lên ngay sau `CertaintyHero` + `ScoreCard` trên viewport `< lg` (390px) mà giữ nguyên bố cục 2 cột sticky ở `lg` (1280px); và khép nốt các chi tiết còn thiếu của §5.8 / §5.8a / §5.8b (`Về phiên chấm`, `sessionId` cho `GradingInProgressAlert`, con số `%` mức chắc chắn trong `DecisionBlock`, nhắc chạm trần tiêu chí trên thẻ lỗi, mở rộng tại chỗ `call.output` > 240 ký tự, đồng bộ từ ngữ §5.8a).

**Architecture:** Toàn bộ thay đổi nằm ở lớp trình bày trong `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/*` và bảng từ ngữ hiển thị thuần `apps/web/src/lib/grading-vocab.ts` — không đổi hook dữ liệu, query, API, route, quyền hay logic tính điểm. `InvestigatorDossier` dựng bản đồ `ruleNames: Record<string, string>` từ `d.breakdown.errors` để truyền cho `CertaintyHero` và `ConfidenceBreakdown` (vì `ConfidenceTerm` từ API chỉ mang `ruleKey`), ẩn nút "Chấm tay bài này" ở `DossierHeader` khi có `DecisionBlock` hoặc `UngradableView`, và dùng CSS Grid với `contents lg:flex` + `order-* lg:order-none` để giữ duy nhất MỘT `DecisionBlock` trong DOM (không nhân đôi node) cho cả 390px lẫn 1280px. `ErrorList` nhận thêm `perCriterion` tùy chọn để gắn nhãn chạm trần tiêu chí; `CallEvidence` (hàm nội bộ trong `ErrorEvidence.tsx`) thêm trạng thái mở rộng cục bộ khi `call.output.length > 240`.

**Tech Stack:** Next.js 15 App Router, React 19, Tailwind CSS (token HSL trong `apps/web/tailwind.config.ts` và `apps/web/src/app/globals.css`), Vitest + Testing Library (jsdom), Lucide icons.

**Spec:** `docs/superpowers/specs/2026-10-21-cham-diem-duyet-nhanh-design.md` §5.8, §5.8a, §5.8b và `docs/superpowers/specs/2026-11-27-grading-flow-phase2-design.md` §2, §3, §5.3. Nhánh `feat/ui-p2-s4-e1-investigator-dossier`, tách từ `origin/main` `b6978d9e` (sau khi merge PR #124 — PR 3).

## Global Constraints

- Chỉ lớp trình bày: không đổi hook dữ liệu, query, API, route, quyền hay validation. Không sửa `apps/api/`.
- **Token màu & cỡ chữ:** `apps/web/tailwind.config.ts` KHÔNG có `text-ink-muted`; dùng cặp token chuẩn sẵn có trong vùng `investigator/` là `font-mono text-caption text-muted-foreground` (tương phản 4,79:1 trên `--surface`, cỡ `0.75rem`). Không dùng màu hex hay lớp màu Tailwind ngoài hệ token.
- **Giữ tương thích test `T-UI-23`:** giữ nguyên dòng phụ `flag.detail` (`font-mono text-caption text-muted-foreground`) trong `CaseFlagsBanner.tsx`; không xóa hay ẩn `flag.detail`.
- **Không nhân đôi `DecisionBlock` trong DOM:** dùng CSS Grid + `contents lg:flex` + `order-* lg:order-none` để chỉ có một `<aside aria-label="Quyết định của bạn">` duy nhất trong DOM.
- **Ngoại lệ `static-gates.sh`:** `apps/web/src/lib/grading-vocab.ts` nằm trong `src/lib/` nên `static-gates.sh` sẽ đánh dấu là "chạm logic": đây chỉ là bảng ánh xạ nhãn hiển thị tiếng Việt thuần theo spec §5.8a (`CASE_FLAG_LABEL`), không đổi hàm tính toán hay hành vi nghiệp vụ — giải thích rõ ngoại lệ này trong mô tả PR (tương tự `src/lib/grading-elapsed.ts` ở PR 3).
- Chữ theo `docs/ui-refactor/glossary.md` và bảng §5.8a; tiếng Việt đủ dấu, sentence case; không emoji làm icon; không dùng từ `model`, `AI`, `agent`, `lăng kính`, `sandbox` trong chuỗi hiển thị cho giảng viên.
- Thư mục làm việc `apps/web`. Lệnh: `./node_modules/.bin/vitest run <đường dẫn>`, `./node_modules/.bin/eslint .`, `./node_modules/.bin/tsc --noEmit -p .`. Mốc có sẵn trên `origin/main`: `tsc` 5 lỗi có sẵn (ở file test); thư mục chấm điểm có 22 test lỗi có sẵn (không do PR này).
- File nguồn hiện có dùng CRLF: sửa cẩn thận giữ đúng EOL.
- Commit bằng danh tính git hiện có (`ThinhVinhPhat`); tuyệt đối KHÔNG `Co-Authored-By`, KHÔNG "Generated with Claude Code". `git push` ghi rõ nhánh đích (`git push -u origin feat/ui-p2-s4-e1-investigator-dossier`). KHÔNG merge PR: chờ chủ dự án duyệt.
- Trước khi báo xong: chạy `code-reviewer` cho cả nhánh và đạt `VERDICT: PASS`; nếu có Critical/Important thì sửa bằng RED→GREEN, chụp lại ảnh liên quan nếu đổi UI, rồi nhờ reviewer kiểm lại.

## Review Focus

Sáu điều kiện biên dễ sót; mỗi mục có test ở task sở hữu mã:
1. **Fallback `ruleName` → `ruleKey`:** khi `ruleName` rỗng, chỉ có khoảng trắng, hoặc thiếu trong `ruleNames`, cả `ErrorList`, `CertaintyHero` và `ConfidenceBreakdown` đều rơi về `ruleKey` và KHÔNG lặp `ruleKey` hai lần cạnh nhau (Task 1).
2. **Đúng một nút "Chấm tay" ở màn thường:** khi `InvestigatorDossier` vẽ `DecisionBlock` (kể cả bài đã `finalized` hay `handGraded`) hoặc `UngradableView`, `DossierHeader` KHÔNG vẽ `"Chấm tay bài này"`; `CaseFlagsBanner` vẫn giữ `"Chấm tay bài này"` cho cờ không sửa ở tầng quy tắc, và `UngradableView` vẫn giữ nút của mình (Task 2).
3. **`DecisionBlock` mức chắc chắn:** hiện `Mức chắc chắn: 90%` khi `confidence = 0.9` và `!paused`; hiện `Chưa đo được` khi `confidence === null` hoặc `paused === true`, không bịa số `%` (Task 2).
4. **Thứ tự DOM & lưới ở 390px vs 1280px:** chỉ có MỘT `<aside aria-label="Quyết định của bạn">` trong DOM; trên `< lg` thứ tự hiển thị là `CertaintyHero` → `ScoreCard` → `DecisionBlock` → `ErrorList` → `ConfidenceBreakdown` → `TestBundleMap` → `ChallengeNotes` → `InvestigationTrail` → `CriteriaTable` → `CoverageSection`; trên `lg` `DecisionBlock` vẫn `lg:sticky lg:top-4` ở cột phải cùng `CriteriaTable` và `CoverageSection` (Task 3).
5. **Mở rộng `call.output` trong `CallEvidence`:** đầu ra `<= 240` ký tự hiện nguyên và KHÔNG có nút `"Xem thêm đầu ra"`; đầu ra `> 240` ký tự cắt ở 240 ký tự kèm nút `"Xem thêm đầu ra"`, bấm mở toàn bộ và đổi thành `"Thu gọn đầu ra"` (Task 4).
6. **Đồng bộ §5.8a không phá test ngoài `investigator/`:** đổi `CASE_FLAG_LABEL` trong `apps/web/src/lib/grading-vocab.ts` phải cập nhật đồng bộ `grading-vocab.test.ts`, `session-triage.test.ts` (dòng 226) và `CaseFlagsBanner.test.tsx`, đồng thời giữ nguyên `flag.detail` cho `T-UI-23` (Task 5).

---

### Task 1: Tiêu đề lỗi dùng `ruleName` (fallback `ruleKey`), đẩy `ruleKey` xuống nhãn phụ nhỏ

**Files:**
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ErrorList.tsx` (dòng 75–80)
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ErrorList.test.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/CertaintyHero.tsx` (dòng 48–62, 97–101)
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/CertaintyHero.test.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ConfidenceBreakdown.tsx` (dòng 25–35, 51–61)
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ConfidenceBreakdown.test.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.tsx` (dòng 150–200)
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.test.tsx`

**Interfaces:**
- `ErrorList`: giữ nguyên chữ ký `errors: ResultDetailError[]`. Với mỗi lỗi:
  - `const title = error.ruleName?.trim() || error.ruleKey;`
  - Tiêu đề chính: `<span className={`font-medium ${notCounted ? 'line-through' : ''}`}>{title}</span>`
  - Khi `title !== error.ruleKey`, hiển thị mã nội bộ dạng nhãn phụ nhỏ riêng: `<span className="font-mono text-caption text-muted-foreground">{error.ruleKey}</span>`
  - Tiêu chí: `<span className="text-caption text-muted-foreground">· {error.criterionKey}</span>`
- `CertaintyHero`: thêm prop tùy chọn `ruleNames?: Record<string, string>`.
  - `const lowestName = lowest ? (ruleNames?.[lowest.ruleKey]?.trim() || lowest.ruleKey) : null;`
  - Hiện `<span className="font-medium text-foreground">{lowestName}</span>`, và khi `lowestName !== lowest.ruleKey`, nối `<span className="ml-1 font-mono text-caption text-muted-foreground">{lowest.ruleKey}</span>`.
- `ConfidenceBreakdown`: thêm prop tùy chọn `ruleNames?: Record<string, string>`.
  - Trong cột `Lỗi`: `const name = ruleNames?.[t.ruleKey]?.trim() || t.ruleKey;`, hiện `<span className="font-medium">{name}</span>`, và khi `name !== t.ruleKey`, nối `<span className="ml-1.5 font-mono text-caption text-muted-foreground">{t.ruleKey}</span>`.
- `InvestigatorDossier`: tính `const ruleNames = Object.fromEntries(errors.map((e) => [e.ruleKey, e.ruleName]));` và truyền `ruleNames={ruleNames}` vào cả `<CertaintyHero />` lẫn `<ConfidenceBreakdown />`.
- `CaseFlagsBanner`: KHÔNG xóa `flag.detail` (giữ `T-UI-23`).

- [ ] **Step 1: Viết test thất bại (RED)**
  - `ErrorList.test.tsx`:
    - Thêm case `'dùng ruleName làm tiêu đề chính và đẩy ruleKey xuống nhãn phụ nhỏ; rơi về ruleKey khi ruleName rỗng'`: khẳng định `'Sai biên'` mang lớp `font-medium`, `'sai_bien'` mang lớp `font-mono text-caption text-muted-foreground`; với `ruleName: ''`, `'sai_bien'` mang `font-medium` và chỉ xuất hiện đúng 1 lần.
    - Cập nhật 2 case `line-through` hiện có (dòng 66 và 127) từ `expect(screen.getByText('sai_bien')).toHaveClass('line-through')` sang `expect(screen.getByText('Sai biên')).toHaveClass('line-through')`.
  - `CertaintyHero.test.tsx`:
    - Thêm case `'dùng ruleName làm tên lỗi kéo mức thấp nhất khi có ruleNames, đẩy ruleKey xuống nhãn phụ nhỏ'`: truyền `ruleNames={{ ro_ri_bo_nho: 'Rò rỉ bộ nhớ' }}`, khẳng định `'Rò rỉ bộ nhớ'` mang `font-medium text-foreground` và `'ro_ri_bo_nho'` mang `font-mono text-caption text-muted-foreground`.
  - `ConfidenceBreakdown.test.tsx`:
    - Thêm case `'dùng ruleName làm tiêu đề cột Lỗi khi có ruleNames, đẩy ruleKey xuống nhãn phụ nhỏ'`: truyền `ruleNames={{ sai_ca_bien: 'Sai ca biên' }}`, khẳng định hàng đầu có `'Sai ca biên'` (`font-medium`) và `'sai_ca_bien'` (`font-mono text-caption text-muted-foreground`), còn hàng không có trong `ruleNames` vẫn hiện `ro_ri_bo_nho` một lần duy nhất.
  - `InvestigatorDossier.test.tsx`:
    - Trong case `'renders the full dossier for a normal flagged result'` (dòng 85–103): bổ sung `confidenceTerms: [{ ruleKey: 'sai_bien', source: 'deterministic', cap: 1, deductionHundredths: 150 }]`, khẳng định `'Sai biên'` xuất hiện ở cả `ErrorList`, `CertaintyHero` và `ConfidenceBreakdown`.
- [ ] **Step 2: Chạy test, xác nhận RED:**
  ```bash
  ./node_modules/.bin/vitest run src/app/teacher/grading/[resultId]/_components/investigator/ErrorList.test.tsx src/app/teacher/grading/[resultId]/_components/investigator/CertaintyHero.test.tsx src/app/teacher/grading/[resultId]/_components/investigator/ConfidenceBreakdown.test.tsx src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.test.tsx
  ```
  Expected: FAIL ở các case mới về `ruleName` làm tiêu đề chính và `ruleKey` là nhãn phụ `font-mono`.
- [ ] **Step 3: Cài đặt (GREEN)** trong `ErrorList.tsx`, `CertaintyHero.tsx`, `ConfidenceBreakdown.tsx`, `InvestigatorDossier.tsx`.
- [ ] **Step 4: Chạy lại test + lint:**
  ```bash
  ./node_modules/.bin/vitest run src/app/teacher/grading/[resultId]/_components/investigator/ErrorList.test.tsx src/app/teacher/grading/[resultId]/_components/investigator/CertaintyHero.test.tsx src/app/teacher/grading/[resultId]/_components/investigator/ConfidenceBreakdown.test.tsx src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.test.tsx
  ./node_modules/.bin/eslint src/app/teacher/grading/[resultId]/_components/investigator/ErrorList.tsx src/app/teacher/grading/[resultId]/_components/investigator/ErrorList.test.tsx src/app/teacher/grading/[resultId]/_components/investigator/CertaintyHero.tsx src/app/teacher/grading/[resultId]/_components/investigator/CertaintyHero.test.tsx src/app/teacher/grading/[resultId]/_components/investigator/ConfidenceBreakdown.tsx src/app/teacher/grading/[resultId]/_components/investigator/ConfidenceBreakdown.test.tsx src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.tsx src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.test.tsx
  ```
  Expected: toàn bộ test PASS, 0 lỗi eslint.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ErrorList.tsx apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ErrorList.test.tsx apps/web/src/app/teacher/grading/[resultId]/_components/investigator/CertaintyHero.tsx apps/web/src/app/teacher/grading/[resultId]/_components/investigator/CertaintyHero.test.tsx apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ConfidenceBreakdown.tsx apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ConfidenceBreakdown.test.tsx apps/web/src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.tsx apps/web/src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.test.tsx
  git commit -m "feat(ui): dùng ruleName làm tiêu đề chính và đẩy ruleKey xuống nhãn phụ trong hồ sơ lỗi (Giai đoạn 2, E1)"
  ```

---

### Task 2: Gộp nút "Chấm tay" về `DecisionBlock` và hiện `%` mức chắc chắn trong `DecisionBlock`

**Files:**
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/DossierHeader.tsx` (dòng 10–67)
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/DossierHeader.test.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/DecisionBlock.tsx` (dòng 24–74)
- Create: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/DecisionBlock.test.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.tsx` (dòng 89–150, 200–216)
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.test.tsx`

**Interfaces:**
- `DossierHeader`: đổi prop `onOpenManualScore` thành tùy chọn `onOpenManualScore?: () => void`. Chỉ render `<Button variant="outline" onClick={onOpenManualScore}>Chấm tay bài này</Button>` khi `onOpenManualScore` được truyền vào.
- `InvestigatorDossier`: hàm phụ `header(status, ungradableReason, showManualScore)`:
  - Nhánh đang chấm (`ai_grading` / `ai_graded`, không có `DecisionBlock` và không có `UngradableView`): truyền `onOpenManualScore={() => setOpenManual(true)}`.
  - Nhánh `UngradableView` (bản thân `UngradableView` đã có nút `"Chấm tay bài này"`): KHÔNG truyền `onOpenManualScore` cho `DossierHeader`.
  - Nhánh hồ sơ đầy đủ (có `DecisionBlock`): KHÔNG truyền `onOpenManualScore` cho `DossierHeader`; `CaseFlagsBanner` vẫn giữ `onManualScore={() => setOpenManual(true)}` cho cờ không sửa được ở tầng quy tắc.
- `DecisionBlock`: thêm hai prop tùy chọn:
  ```ts
  confidence?: number | null;
  paused?: boolean;
  ```
  Khi `confidence !== undefined`, ngay dưới `<h2 className="section-label">Quyết định của bạn</h2>`, hiển thị dòng mức chắc chắn (§5.8b):
  ```tsx
  <p className="text-caption text-muted-foreground">
    Mức chắc chắn:{' '}
    <span className="font-semibold text-foreground tabular-nums">
      {paused || confidence === null ? 'Chưa đo được' : percentOf(confidence)}
    </span>
  </p>
  ```
  `InvestigatorDossier` truyền `confidence={d.breakdown?.confidence ?? null}` và `paused={agreement.paused}`.

- [ ] **Step 1: Viết test thất bại (RED)**
  - `DossierHeader.test.tsx`: thêm case `'ẩn nút "Chấm tay bài này" khi không truyền onOpenManualScore (đã gộp vào DecisionBlock)'`: render không có `onOpenManualScore` → `queryByRole('button', { name: 'Chấm tay bài này' })` là `null`.
  - Tạo `DecisionBlock.test.tsx`:
    - Hiện `Mức chắc chắn:` và `90%` khi `confidence={0.9}` và `paused={false}`.
    - Hiện `Chưa đo được` khi `confidence={null}` hoặc `paused={true}`.
    - Bài chưa ghi nhận và thuộc nhóm duyệt nhanh → hiện nút `"Chấp nhận điểm 6,0"` + `"Chấm tay…"`; bấm `"Chấm tay…"` gọi `onOpenManualScore`.
    - Bài đã `finalized` → hiện `"Bạn đã ghi nhận bài này."`, ẩn nút `"Chấp nhận điểm"`, vẫn giữ nút `"Chấm tay…"` hoạt động (Review Focus #2).
  - `InvestigatorDossier.test.tsx`:
    - Thêm case khẳng định ở hồ sơ đầy đủ (không có cờ bài) KHÔNG có nút `"Chấm tay bài này"` trên header, chỉ có duy nhất nút `"Chấm tay…"` trong khối `"Quyết định của bạn"`, và khối này hiện mức chắc chắn `90%`.
    - Cập nhật 2 case mở hộp thoại chấm tay (dòng 184 và 208) sang bấm `screen.getByRole('button', { name: 'Chấm tay…' })`.
- [ ] **Step 2: Chạy test, xác nhận RED:**
  ```bash
  ./node_modules/.bin/vitest run src/app/teacher/grading/[resultId]/_components/investigator/DossierHeader.test.tsx src/app/teacher/grading/[resultId]/_components/investigator/DecisionBlock.test.tsx src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.test.tsx
  ```
  Expected: FAIL ở case ẩn nút header, case mức chắc chắn trong `DecisionBlock.test.tsx`, và case gộp nút trong `InvestigatorDossier.test.tsx`.
- [ ] **Step 3: Cài đặt (GREEN)** trong `DossierHeader.tsx`, `DecisionBlock.tsx`, `InvestigatorDossier.tsx`.
- [ ] **Step 4: Chạy lại test + lint:**
  ```bash
  ./node_modules/.bin/vitest run src/app/teacher/grading/[resultId]/_components/investigator/DossierHeader.test.tsx src/app/teacher/grading/[resultId]/_components/investigator/DecisionBlock.test.tsx src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.test.tsx
  ./node_modules/.bin/eslint src/app/teacher/grading/[resultId]/_components/investigator/DossierHeader.tsx src/app/teacher/grading/[resultId]/_components/investigator/DossierHeader.test.tsx src/app/teacher/grading/[resultId]/_components/investigator/DecisionBlock.tsx src/app/teacher/grading/[resultId]/_components/investigator/DecisionBlock.test.tsx src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.tsx src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.test.tsx
  ```
  Expected: toàn bộ test PASS, 0 lỗi eslint.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/web/src/app/teacher/grading/[resultId]/_components/investigator/DossierHeader.tsx apps/web/src/app/teacher/grading/[resultId]/_components/investigator/DossierHeader.test.tsx apps/web/src/app/teacher/grading/[resultId]/_components/investigator/DecisionBlock.tsx apps/web/src/app/teacher/grading/[resultId]/_components/investigator/DecisionBlock.test.tsx apps/web/src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.tsx apps/web/src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.test.tsx
  git commit -m "feat(ui): gộp nút Chấm tay về DecisionBlock và hiện mức chắc chắn % trong khối quyết định (Giai đoạn 2, E1)"
  ```

---

### Task 3: Thứ tự khối ở `390px` (`DecisionBlock` ngay sau `CertaintyHero` + `ScoreCard`), nhãn `"Về phiên chấm"` và `sessionId` cho `GradingInProgressAlert`

**Files:**
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.tsx` (dòng 76–86, 113–121, 170–218)
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.test.tsx`

**Interfaces:**
- Không đổi props công khai của `InvestigatorDossier`.
- **Liên kết quay lại khi `!result` (dòng 78–85):**
  Đổi `Quay lại <Link ...>màn Điều phối</Link> và chọn lại.` → `<Link href={\`/teacher/grading?sessionId=${sessionId}\`} className="font-semibold underline underline-offset-2">Về phiên chấm</Link> và chọn lại.`
- **Banner đang chấm (dòng 117):**
  Truyền `sessionId={sessionId || undefined}` vào `<GradingInProgressAlert gradingTriggeredAt={result.gradingTriggeredAt} status={result.status} sessionId={sessionId || undefined} />`.
- **Bố cục lưới responsive (dòng 171–217), chỉ MỘT `DecisionBlock` trong DOM:**
  ```tsx
  <div className="grid gap-4 lg:grid-cols-[1fr_404px]">
    <div className="order-1 flex flex-col gap-4 lg:order-none lg:col-start-1 lg:row-start-1">
      {d.breakdown && <CertaintyHero ... />}
      <ScoreCard ... />
    </div>
    <div className="contents lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:flex lg:flex-col lg:gap-4">
      <div className="order-2 lg:order-none">
        <DecisionBlock ... />
      </div>
      <div className="order-4 flex flex-col gap-4 lg:order-none">
        {d.breakdown && <CriteriaTable perCriterion={d.breakdown.perCriterion} />}
        {d.investigation && <CoverageSection investigation={d.investigation} />}
      </div>
    </div>
    <div className="order-3 flex flex-col gap-4 lg:order-none lg:col-start-1 lg:row-start-2">
      {d.breakdown && <ErrorList ... />}
      {d.breakdown && <ConfidenceBreakdown ... />}
      {d.testBundle && <TestBundleMap ... />}
      <ChallengeNotes ... />
      {d.investigation && <InvestigationTrail ... />}
    </div>
  </div>
  ```
  Kiểm tra:
  - Trên `< lg` (390px): `contents` hòa hai con của cột phải vào lưới cha → thứ tự hiển thị là `order-1` (`CertaintyHero` + `ScoreCard`) → `order-2` (`DecisionBlock`) → `order-3` (`ErrorList`, `ConfidenceBreakdown`, `TestBundleMap`, `ChallengeNotes`, `InvestigationTrail`) → `order-4` (`CriteriaTable`, `CoverageSection`).
  - Trên `lg` (1280px): `lg:flex` dựng lại cột phải kéo dài hết `lg:row-span-2`; `DecisionBlock` giữ `lg:sticky lg:top-4` nằm ở cột phải như cũ (lưu ý đặt `lg:sticky lg:top-4` trên chính wrapper `order-2` hoặc giữ trên `<aside>` và bỏ wrapper thừa — nếu đặt `order-2 lg:order-none` trực tiếp lên `<DecisionBlock>` hoặc qua prop `className` thì `lg:sticky lg:top-4` bám thẳng vào cột phải `lg:flex`!).
  - **Cập nhật nhỏ ở `DecisionBlock.tsx` nếu cần:** cho `DecisionBlock` nhận thêm `className?: string` (mặc định `''`) để gắn `order-2 lg:order-none` trực tiếp lên `<aside>` mà không cần bọc `<div>`, đảm bảo `lg:sticky lg:top-4` hoạt động trực tiếp trong flex column cột phải trên `lg`.

- [ ] **Step 1: Viết test thất bại (RED)** trong `InvestigatorDossier.test.tsx`:
  - Trong case đang chấm (`ai_grading`): khẳng định có link `'Mở phiên để chấm lại'` trỏ `/teacher/grading?sessionId=s1`.
  - Trong case `'shows "not found"'`: khẳng định có link `'Về phiên chấm'` trỏ `/teacher/grading?sessionId=s1` và `container.textContent` không chứa `'Điều phối'`.
  - Thêm case `'thứ tự DOM đặt DecisionBlock sau CertaintyHero/ScoreCard và trước ErrorList, chỉ có đúng một DecisionBlock'`:
    - `screen.getAllByRole('complementary', { name: 'Quyết định của bạn' })` có độ dài `1`.
    - So sánh `compareDocumentPosition`: `CertaintyHero` đứng trước `DecisionBlock`, và `DecisionBlock` đứng trước danh sách lỗi (`ErrorList`).
- [ ] **Step 2: Chạy test, xác nhận RED:**
  ```bash
  ./node_modules/.bin/vitest run src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.test.tsx
  ```
  Expected: FAIL ở link `'Mở phiên để chấm lại'`, link `'Về phiên chấm'`, và thứ tự DOM của `DecisionBlock`.
- [ ] **Step 3: Cài đặt (GREEN)** trong `InvestigatorDossier.tsx` (và thêm prop tùy chọn `className?: string` vào `DecisionBlock.tsx` nếu gắn `order-2 lg:order-none` trực tiếp lên `<aside>`).
- [ ] **Step 4: Chạy lại test + lint:**
  ```bash
  ./node_modules/.bin/vitest run src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.test.tsx src/app/teacher/grading/[resultId]/_components/investigator/DecisionBlock.test.tsx
  ./node_modules/.bin/eslint src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.tsx src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.test.tsx src/app/teacher/grading/[resultId]/_components/investigator/DecisionBlock.tsx
  ```
  Expected: toàn bộ test PASS, 0 lỗi eslint.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/web/src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.tsx apps/web/src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.test.tsx apps/web/src/app/teacher/grading/[resultId]/_components/investigator/DecisionBlock.tsx
  git commit -m "feat(ui): đưa DecisionBlock lên sớm ở 390px, đổi Về phiên chấm và truyền sessionId cho banner đang chấm (Giai đoạn 2, E1)"
  ```

---

### Task 4: Hoàn thiện §5.8 — nhắc chạm trần tiêu chí trong `ErrorList` và mở rộng tại chỗ `call.output` > 240 ký tự trong `CallEvidence`

**Files:**
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ErrorList.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ErrorList.test.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ErrorEvidence.tsx` (hàm `CallEvidence`, dòng 113–137)
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ErrorEvidence.test.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.tsx` (truyền `perCriterion` vào `ErrorList`)

**Interfaces:**
- `ErrorList`: thêm prop tùy chọn `perCriterion?: { key: string; maxHundredths: number; deductedHundredths: number; capped: boolean }[]` (mặc định `[]`).
  - `const cappedCriteria = new Set(perCriterion.filter((c) => c.capped).map((c) => c.key));`
  - Trên thẻ lỗi, khi `!notCounted && !unpriced && cappedCriteria.has(error.criterionKey)`, hiện nhãn nhắc chạm trần tiêu chí (§5.8 mục 4):
    `<Badge variant="outline">Tiêu chí chạm trần</Badge>`
- `InvestigatorDossier`: truyền `perCriterion={d.breakdown.perCriterion}` vào `<ErrorList />`.
- `CallEvidence` (trong `ErrorEvidence.tsx`):
  - `const OUTPUT_PREVIEW_LIMIT = 240;`
  - `const [expanded, setExpanded] = useState(false);`
  - `const longOutput = call.output.length > OUTPUT_PREVIEW_LIMIT;`
  - Khi `call.output` khác rỗng và không có `cases`:
    - Nếu `longOutput && !expanded`: hiển thị `${call.output.slice(0, OUTPUT_PREVIEW_LIMIT)}…` trong `<pre className="max-h-24 overflow-hidden rounded bg-muted p-1.5 font-mono text-caption">`.
    - Nếu `!longOutput || expanded`: hiển thị toàn bộ `call.output` trong `<pre className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded bg-muted p-1.5 font-mono text-caption">`.
    - Khi `longOutput`: hiện nút `<Button variant="link" className="h-auto justify-start p-0" onClick={() => setExpanded((v) => !v)}>{expanded ? 'Thu gọn đầu ra' : 'Xem thêm đầu ra'}</Button>`.

- [ ] **Step 1: Viết test thất bại (RED)**
  - `ErrorList.test.tsx`:
    - Thêm case `'nhắc chạm trần tiêu chí trên thẻ lỗi khi perCriterion[].capped đúng (§5.8 mục 4)'`: truyền `perCriterion={[{ key: 'tinh_dung', maxHundredths: 400, deductedHundredths: 400, capped: true }]}`, khẳng định có `'Tiêu chí chạm trần'`; khi `capped: false` hoặc lỗi đã `excluded` thì không hiện.
  - `ErrorEvidence.test.tsx`:
    - Thêm case `'đầu ra lời gọi dài hơn 240 ký tự cho phép mở rộng và thu gọn tại chỗ (§5.8 mục 3)'`: tạo `output` dài 320 ký tự có chuỗi đánh dấu `'PHAN_CUOI_OUTPUT'` ở cuối → ban đầu không hiện `'PHAN_CUOI_OUTPUT'`, có nút `'Xem thêm đầu ra'`; bấm nút → hiện `'PHAN_CUOI_OUTPUT'` và nút đổi thành `'Thu gọn đầu ra'`; bấm lại → ẩn `'PHAN_CUOI_OUTPUT'`.
    - Thêm case `'đầu ra lời gọi ngắn (<= 240 ký tự) hiện nguyên, không có nút Xem thêm đầu ra'`.
- [ ] **Step 2: Chạy test, xác nhận RED:**
  ```bash
  ./node_modules/.bin/vitest run src/app/teacher/grading/[resultId]/_components/investigator/ErrorList.test.tsx src/app/teacher/grading/[resultId]/_components/investigator/ErrorEvidence.test.tsx
  ```
  Expected: FAIL ở case `'Tiêu chí chạm trần'` và case mở rộng `call.output`.
- [ ] **Step 3: Cài đặt (GREEN)** trong `ErrorList.tsx`, `ErrorEvidence.tsx`, `InvestigatorDossier.tsx`.
- [ ] **Step 4: Chạy lại test + lint:**
  ```bash
  ./node_modules/.bin/vitest run src/app/teacher/grading/[resultId]/_components/investigator/ErrorList.test.tsx src/app/teacher/grading/[resultId]/_components/investigator/ErrorEvidence.test.tsx src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.test.tsx
  ./node_modules/.bin/eslint src/app/teacher/grading/[resultId]/_components/investigator/ErrorList.tsx src/app/teacher/grading/[resultId]/_components/investigator/ErrorList.test.tsx src/app/teacher/grading/[resultId]/_components/investigator/ErrorEvidence.tsx src/app/teacher/grading/[resultId]/_components/investigator/ErrorEvidence.test.tsx src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.tsx
  ```
  Expected: toàn bộ test PASS, 0 lỗi eslint.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ErrorList.tsx apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ErrorList.test.tsx apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ErrorEvidence.tsx apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ErrorEvidence.test.tsx apps/web/src/app/teacher/grading/[resultId]/_components/investigator/InvestigatorDossier.tsx
  git commit -m "feat(ui): nhắc chạm trần tiêu chí trên thẻ lỗi và cho mở rộng đầu ra lời gọi trong CallEvidence (Giai đoạn 2, E1)"
  ```

---

### Task 5: Đồng bộ từ ngữ bảng §5.8a trên hồ sơ lỗi và `grading-vocab.ts`

**Files:**
- Modify: `apps/web/src/lib/grading-vocab.ts` (dòng 100–113, `CASE_FLAG_LABEL` — ghi chú ngoại lệ `static-gates.sh`)
- Modify: `apps/web/src/lib/grading-vocab.test.ts`
- Modify: `apps/web/src/lib/session-triage.test.ts` (dòng 226)
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ErrorList.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ErrorList.test.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ErrorEvidence.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ErrorEvidence.test.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ConfidenceBreakdown.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ChallengeNotes.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ChallengeNotes.test.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/CoverageSection.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/CoverageSection.test.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/CaseFlagsBanner.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/CaseFlagsBanner.test.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ScoreCard.tsx`
- Modify: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/ManualScoreDialog.tsx`

**Interfaces (bảng ánh xạ nhãn §5.8a):**
| Vị trí | Chuỗi cũ | Chuỗi chuẩn §5.8a |
|---|---|---|
| `ErrorList.tsx:47` | `Lỗi chẩn đoán được` | `Lỗi hệ thống tìm thấy` |
| `ErrorList.tsx:50` | `bị bác bỏ` | `đề nghị bỏ` |
| `ErrorList.tsx:85` | `Chưa xác minh - vẫn bị trừ, nhưng bài không được tự duyệt` | `Chưa kiểm tra lại được — vẫn bị trừ, nhưng bài không được tự chốt` |
| `ErrorList.tsx:115` | `Đồng ý bác bỏ` | `Đồng ý bỏ lỗi này` |
| `ErrorList.tsx:149` | `Sửa luật này` | `Sửa quy tắc này` |
| `ErrorEvidence.tsx:48` | `Điều kiện:` | `Cách nhận biết:` |
| `ErrorEvidence.tsx:54` | `Cách phát hiện:` | `Cách hệ thống tìm ra lỗi:` |
| `ErrorEvidence.tsx:80` | `Hệ thống kiểm lại:` | `Hệ thống tự kiểm tra lại:` |
| `ErrorEvidence.tsx:157` | `Đã kiểm tra: đoạn này đúng là có trong bài.` | `Đã đối chiếu: đoạn này đúng là có trong bài.` |
| `ConfidenceBreakdown.tsx:46` | `Cách phát hiện` | `Cách hệ thống tìm ra lỗi` |
| `ChallengeNotes.tsx:25` | `Góc kiểm phản biện nghi ngờ` | `Hệ thống kiểm tra toàn bài thấy nghi vấn` |
| `ChallengeNotes.tsx:37` | `Góc kiểm cấp bài đã kiểm, không thấy vấn đề ({clear.length})` | `Hệ thống kiểm tra toàn bài, không thấy vấn đề ({clear.length})` |
| `CoverageSection.tsx:13` | `Mức kiểm tra bài` | `Hệ thống đã kiểm tra những gì` |
| `CaseFlagsBanner.tsx:30` | `Luật {ruleKey} chưa có giá` | `Quy tắc {ruleKey} chưa có giá` |
| `CaseFlagsBanner.tsx:41` | `Tạo luật cho tiêu chí này` | `Tạo quy tắc cho tiêu chí này` |
| `ScoreCard.tsx:21` | `công thức luật/giá` | `công thức quy tắc/giá` |
| `ScoreCard.tsx:68` | `Mức trừ lấy từ Bảng lỗi - mô hình không đặt con số nào.` | `Điểm bị trừ lấy từ Bảng lỗi - hệ thống không tự đặt con số nào.` |
| `ManualScoreDialog.tsx:94` | `không đổi theo luật hay giá nữa` | `không đổi theo quy tắc hay giá nữa` |
| `grading-vocab.ts:102` | `Tiêu chí chưa có luật nào` | `Tiêu chí chưa có quy tắc nào` |
| `grading-vocab.ts:105` | `Độ tin dưới ngưỡng tự quyết` | `Mức chắc chắn dưới ngưỡng tự chốt` |
| `grading-vocab.ts:107` | `Góc kiểm phản biện nêu nghi vấn` | `Hệ thống kiểm tra toàn bài nêu nghi vấn` |
| `grading-vocab.ts:108` | `Góc kiểm chưa kết luận được - bài chưa được tự quyết` | `Hệ thống kiểm tra chưa kết luận được - bài chưa được tự chốt` |
| `grading-vocab.ts:109` | `Đáp án mẫu chưa được kiểm chứng - bài chưa được tự quyết` | `Đáp án mẫu chưa được kiểm chứng - bài chưa được tự chốt` |

- [ ] **Step 1: Cập nhật & viết test thất bại (RED)** cho các nhãn chuẩn §5.8a trong:
  - `grading-vocab.test.ts` (khẳng định `criterion_without_rules` → `'Tiêu chí chưa có quy tắc nào'`, `low_confidence` → `'Mức chắc chắn dưới ngưỡng tự chốt'`, `challenge_suspected` → `'Hệ thống kiểm tra toàn bài nêu nghi vấn'`).
  - `session-triage.test.ts` (cập nhật dòng 226 sang `'Tiêu chí chưa có quy tắc nào · ...'`).
  - `ErrorList.test.tsx` (khẳng định `'Lỗi hệ thống tìm thấy'`, `'Đồng ý bỏ lỗi này'`, `'Sửa quy tắc này'`, `'Chưa kiểm tra lại được — vẫn bị trừ, nhưng bài không được tự chốt'`).
  - `ErrorEvidence.test.tsx` (khẳng định `'Cách nhận biết:'`, `'Cách hệ thống tìm ra lỗi:'`, `'Hệ thống tự kiểm tra lại: “Lỗi có thật không?”'`, `'Đã đối chiếu: đoạn này đúng là có trong bài.'`).
  - `ChallengeNotes.test.tsx` (khẳng định `'Hệ thống kiểm tra toàn bài thấy nghi vấn'`, `'Hệ thống kiểm tra toàn bài, không thấy vấn đề (1)'`).
  - `CoverageSection.test.tsx` (khẳng định heading `'Hệ thống đã kiểm tra những gì'`).
  - `CaseFlagsBanner.test.tsx` (khẳng định `'Tiêu chí chưa có quy tắc nào'`, link `'Tạo quy tắc cho tiêu chí này'`, và giữ nguyên assertion `T-UI-23` trên `flag.detail`).
- [ ] **Step 2: Chạy test, xác nhận RED:**
  ```bash
  ./node_modules/.bin/vitest run src/lib/grading-vocab.test.ts src/lib/session-triage.test.ts src/app/teacher/grading/[resultId]/_components/investigator/
  ```
  Expected: FAIL ở các case nhãn mới §5.8a.
- [ ] **Step 3: Cài đặt (GREEN)** theo bảng ánh xạ ở trên trên tất cả các file nguồn trong danh sách.
- [ ] **Step 4: Chạy lại toàn bộ test + lint:**
  ```bash
  ./node_modules/.bin/vitest run src/lib/grading-vocab.test.ts src/lib/session-triage.test.ts src/app/teacher/grading/[resultId]/_components/investigator/
  ./node_modules/.bin/eslint src/lib/grading-vocab.ts src/lib/grading-vocab.test.ts src/lib/session-triage.test.ts src/app/teacher/grading/[resultId]/_components/investigator/
  ```
  Expected: toàn bộ test trong `investigator/`, `grading-vocab.test.ts`, `session-triage.test.ts` PASS, 0 lỗi eslint.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/web/src/lib/grading-vocab.ts apps/web/src/lib/grading-vocab.test.ts apps/web/src/lib/session-triage.test.ts apps/web/src/app/teacher/grading/[resultId]/_components/investigator/
  git commit -m "fix(ui): đồng bộ từ ngữ bảng §5.8a trên hồ sơ lỗi investigator và grading-vocab (Giai đoạn 2, E1)"
  ```

---

### Task 6: Kiểm chứng, chụp ảnh BEFORE/AFTER, duyệt mắt ảnh, review và mở PR

- [ ] **Step 1: Cổng tĩnh, lint, typecheck, test, build:**
  - Chạy `static-gates.sh origin/main --full` (ghi nhận duy nhất cảnh báo dự kiến ở `apps/web/src/lib/grading-vocab.ts` — bảng từ ngữ hiển thị thuần §5.8a).
  - Chạy `./node_modules/.bin/eslint .` → 0 lỗi.
  - Chạy `./node_modules/.bin/tsc --noEmit -p .` → chỉ đúng 5 lỗi có sẵn ở file test.
  - Chạy toàn bộ test trong `src/app/teacher/grading/[resultId]/_components/investigator/`, `src/lib/grading-vocab.test.ts`, `src/lib/session-triage.test.ts` → 100% PASS; đối chiếu thư mục `src/app/teacher/grading/` (chỉ các lỗi có sẵn trên `origin/main`, không thêm lỗi mới).
  - Chạy `next build` (chạy nền, chờ xong, không bật bản thứ hai) → thành công.
- [ ] **Step 2: Chụp ảnh BEFORE/AFTER trên stack thật và duyệt mắt từng ảnh qua `read_image`:**
  - Đảm bảo Docker (`cine-postgres-1`, `cine-redis-1`, `cine-minio-1`), API cổng 4011 và web cổng 3011 đang chạy.
  - Route chính: `http://localhost:3011/teacher/grading/96572282-4567-4ce8-a611-4121ee353855?sessionId=0071d902-0f8a-4513-858f-d3584562d1b0` (cả hai viewport `390px` và `1280px`), lưu vào `C:/tmp/ui-evidence/phase2-pr4/before` (từ `origin/main` nếu chưa có) và `C:/tmp/ui-evidence/phase2-pr4/after`.
  - **Chụp trạng thái `flagged_for_review` (nếu cần):** nếu bài `96572282-...` trên DB seed đang ở trạng thái khác (`auto_approved` / `teacher_reviewed`), kiểm tra thêm một bài `flagged_for_review` cùng phiên `0071d902-...` (hoặc dùng Playwright `page.route` chặn `GET /grading-results/*/investigation` trên trình duyệt chụp ảnh để ép `status: 'flagged_for_review'` + `perCriterion[].capped: true` + `call.output` > 240 ký tự) để xác nhận cả khối `"Vì sao bị trừ điểm"` mở sẵn, badge `"Tiêu chí chạm trần"` và nút `"Xem thêm đầu ra"` ở cả 390px và 1280px.
  - Mở và duyệt mắt từng ảnh SAU bằng `read_image`:
    - 1280px: tiêu đề lỗi là `ruleName` (không còn `ruleKey` làm tiêu đề), header không còn nút `"Chấm tay bài này"`, `DecisionBlock` sticky ở cột phải có dòng `Mức chắc chắn: N%`, từ ngữ §5.8a sạch sẽ, không tràn ngang.
    - 390px: `DecisionBlock` nằm ngay dưới `CertaintyHero` + `ScoreCard` và phía trên `ErrorList`, không còn nút Chấm tay trùng ở header, `scrollers = 0`, 0 lỗi console, 0 request lỗi ngoài dự kiến.
  - Tắt server 3011 và 4011 sau khi chụp xong.
- [ ] **Step 3: Gọi `code-reviewer` cho cả nhánh:**
  - Chờ `VERDICT: PASS`. Nếu FAIL hoặc có Critical/Important, sửa theo RED→GREEN, chụp lại ảnh liên quan nếu đổi UI, rồi nhờ reviewer kiểm lại cho tới khi PASS.
  - Điểm Minor (nếu có) ghi sổ và báo chủ dự án.
- [ ] **Step 4: Dọn sổ tay, push và mở PR:**
  - Xoá thư mục sổ tay `.superpowers/sdd/2026-11-29-grading-flow-phase2-pr4-e1-investigator` (nếu có) bằng `rm -rf`.
  - Push nhánh: `git push -u origin feat/ui-p2-s4-e1-investigator-dossier`.
  - Mở PR: `gh pr create --repo smart-lab-system/CINE --base main --head feat/ui-p2-s4-e1-investigator-dossier ...` (kiểm body KHÔNG có "Generated with Claude Code" hay `Co-Authored-By`, giải thích rõ ngoại lệ `static-gates.sh` cho `apps/web/src/lib/grading-vocab.ts`, đính kèm tóm tắt kiểm chứng ảnh 390px/1280px). KHÔNG merge.
