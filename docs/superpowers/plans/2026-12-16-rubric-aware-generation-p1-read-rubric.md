# Sinh gói test có đọc rubric — Đợt 1 (đọc rubric) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nút sinh gói test đọc các luật máy (`test_group_failed`) của rubric của câu, đưa nhóm và ý nghĩa của chúng vào prompt, gán đúng chuỗi nhóm của luật cho các ca sinh ra, và báo độ phủ theo rubric lúc chuẩn bị gói.

**Architecture:** Một hàm tra thuần SQL (`loadRubricGroupIntents`) và một hàm tính độ phủ thuần (`computeRubricCoverage`) nằm ở `grading/rules`, dùng chung cho đường sinh (`exam-authoring`) và chi tiết gói (`grading/test-bundle`). Đường sinh thêm một khối prompt và một bước ánh xạ nhóm; chi tiết gói trả `rubricCoverage` tính ở máy chủ; web chỉ hiển thị. Không migration, không lượt model thứ hai.

**Tech Stack:** NestJS 11 + TypeORM (SQL thô qua `DataSource`/`EntityManager`), jest (đơn vị trong `src`, e2e trong `test`), Next.js + TanStack Query + vitest.

**Spec:** `docs/superpowers/specs/2026-12-16-rubric-aware-test-generation-design.md` (§5.1, §5.2, §5.7, §5.8 đợt 1). Đợt 2 có kế hoạch riêng và chỉ bắt đầu sau khi đợt này merge.

## Global Constraints

- Trả lời, thông báo và nhãn giao diện bằng tiếng Việt, giọng của các thông báo hiện có. Dùng `python3`, không dùng `python`.
- Commit bằng danh tính git sẵn có. KHÔNG thêm `Co-Authored-By` hay bất kỳ dòng nào nhắc tới Claude; mô tả PR cũng vậy.
- Bất biến đường sinh (`2026-10-17-g2b-ruler-generate-design.md` §3, §4.6): output mong đợi chỉ là stdout của sandbox; không tự duyệt, không tự ghim; mọi cổng kiểm chặn TRƯỚC khi gọi model.
- Chiều phụ thuộc module: `exam-authoring` được import từ `grading`; `GradingModule` KHÔNG được import `exam-authoring`. Vì vậy `normalizeGroup` (ở `exam-authoring/ruler/ruler-core.ts`) không dùng được trong `grading`; phần so nhóm ở `grading` là so chuỗi chính xác.
- Không đọc `exam_session.rubric_id` / `es.rubric_id` / `s.rubric_id` ngoài ba file được phép; `src/grading/problem/alias-read.import-scan.spec.ts` phải xanh. Rubric của câu: `exam_problem.rubric_id`.
- Đường chấm so nhóm bằng `c.group === p.group` (`grading/decision/predicates.ts`): ca của nhóm rubric phải mang ĐÚNG chuỗi nhóm của luật, không phải slug.
- `RULER_OUTPUT_SCHEMA` không đổi. `RULER_PROMPT_VERSION` phải đổi (khuôn prompt đổi) — băm hằng số khối rubric vào `computeRulerPromptVersion`.
- Phiên/rubric không có luật máy → hành vi và prompt từng chữ như hôm nay; `rubricCoverage` là mảng rỗng.
- Trước khi sửa một hàm/class/method: chạy GitNexus `impact` (tham số `repo` = `C:\Users\Admin\Main\Desktop\HKI 2026-2027\KLTN\CINE`) và báo mức rủi ro; trước mỗi commit chạy `detect_changes`. Không mở Docker Desktop: hạ tầng e2e dựng bằng Kiri (Postgres `examcollect_e2e` cổng 5443, Redis 6390, MinIO 9010; bucket `examcollect-submissions` tạo tay nếu thiếu).
- Lệnh kiểm: đơn vị `cd apps/api && npx jest <đường dẫn>`; e2e `cd apps/api && SANDBOX_REDIS_URL= SANDBOX_WORKER_REDIS_URL= npx jest --config ./test/jest-e2e.json --runInBand <tên file>` (cần `pnpm migration:run:e2e` đã chạy; `SANDBOX_*_REDIS_URL` phải để RỖNG vì `.env` trỏ sandbox thật); web `cd apps/web && npx vitest run <đường dẫn>`. Ghi kết quả ra file rồi đọc `Tests:`; không tin mã thoát sau một pipe.
- `pnpm check:cycles` không được thêm vòng nào (hiện `main` đã có 2 vòng ở `apps/api`).

## Review Focus

1. Nhóm của luật có hoa, dấu, khoảng trắng ("Biên âm"): ca phải mang đúng chuỗi đó, vì chấm so bằng `===` (Task 3, 4).
2. Hai nhóm luật chuẩn hoá ra cùng một slug: không được gộp âm thầm (Task 3).
3. Phiên không rubric, rubric `qs`, hoặc rubric không có luật máy: prompt từng chữ như cũ, `rubricCoverage: []`, không cảnh báo thêm (Task 2, 4).
4. Gói của câu 2 trở đi dùng rubric riêng của chính câu đó, không phải rubric của phiên (Task 1, 5).
5. Mô tả luật rỗng, hoặc chứa `{{STATEMENT}}` / `</nhom_theo_rubric>`: giữ nguyên văn, không làm hỏng khuôn, không bị thay thế (Task 2).

## File Structure

- `apps/api/src/grading/rules/rubric-group-intents.ts` (mới): kiểu `RubricGroupIntent`, `groupRuleRows` (thuần), `loadRubricGroupIntents`, `rubricIdOfProblem`.
- `apps/api/src/grading/rules/rubric-coverage.ts` (mới): `RubricCoverageEntry`, `CoverageCase`, `computeRubricCoverage` (thuần).
- `apps/api/src/exam-authoring/ruler/ruler-prompt.ts`, `ruler-provider.ts`, `ruler-core.ts`, `ruler-generate.service.ts` (sửa).
- `apps/api/src/grading/test-bundle/test-bundle.service.ts`, `test-bundle.controller.ts` (sửa `get`).
- `apps/web/src/lib/api/test-bundle.ts` (sửa), `apps/web/src/app/teacher/grading/_components/RubricCoveragePanel.tsx` (mới), `TestBundleList.tsx` (sửa).

---

### Task 1: Nạp ý định nhóm và tính độ phủ (`grading/rules`)

**Files:**
- Create: `apps/api/src/grading/rules/rubric-group-intents.ts`, `rubric-group-intents.spec.ts`, `rubric-coverage.ts`, `rubric-coverage.spec.ts`
- Create: `apps/api/test/rubric-group-intents.e2e-spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface RubricGroupIntent { group: string; ruleKeys: string[]; rules: { ruleKey: string; name: string; description: string }[] }
  export interface GroupRuleRow { group: string; ruleKey: string; name: string; description: string }
  export function groupRuleRows(rows: GroupRuleRow[]): RubricGroupIntent[]
  export function loadRubricGroupIntents(m: EntityManager, teacherId: string, rubricId: string | null): Promise<RubricGroupIntent[]>
  export function rubricIdOfProblem(m: EntityManager, problemId: string | null | undefined): Promise<string | null>   // gói cũ có thể không có problem_id: trả null

  export type CoverageState = 'not_checked' | 'agreed' | 'pending' | 'resolved'
  export interface CoverageCase { group: string; autoDropped: boolean; crossCheck?: CoverageState | null }
  export interface RubricCoverageEntry { group: string; ruleKeys: string[]; caseCount: number; agreedCount: number; pendingCount: number; notCheckedCount: number }
  export function computeRubricCoverage(intents: RubricGroupIntent[], cases: CoverageCase[]): RubricCoverageEntry[]
  ```
  `agreedCount` đếm cả `agreed` lẫn `resolved` (ca đã được đối chiếu xong); `pendingCount` đếm `pending`; `notCheckedCount` đếm `not_checked`; trạng thái vắng/null không vào cột nào (nghĩa là "không áp dụng"). `caseCount` không tính ca `autoDropped`. Thứ tự kết quả theo thứ tự của `intents`; so nhóm bằng chuỗi chính xác.

- [ ] **Step 1: Viết test đơn vị thất bại** cho `groupRuleRows` và `computeRubricCoverage`:
  - `groupRuleRows`: "gom các luật cùng nhóm vào một mục, nhóm theo thứ tự chuỗi rồi rule_key"; "giữ nguyên từng chữ tên nhóm ('Biên âm' vẫn là 'Biên âm')"; "đầu vào rỗng cho kết quả rỗng"; "mô tả rỗng được giữ là chuỗi rỗng, không đổi thành null".
  - `computeRubricCoverage`: "nhóm không có ca nào → caseCount 0 và mọi đếm khác 0"; "ca hệ thống đã tự bỏ không tính"; "'bien_am' không khớp 'Bien am' (so chuỗi chính xác)"; "agreedCount gồm agreed và resolved, pendingCount gồm pending, notCheckedCount gồm not_checked, trạng thái vắng không vào cột nào"; "giữ thứ tự và ruleKeys của ý định".
- [ ] **Step 2:** Chạy `npx jest src/grading/rules/rubric-group-intents.spec.ts src/grading/rules/rubric-coverage.spec.ts`. Expected: FAIL vì module chưa có.
- [ ] **Step 3: Cài đặt hai module thuần** theo chữ ký trên. `groupRuleRows` gom theo `group` đúng chuỗi, sắp theo `group` rồi `ruleKey` (so chuỗi thường, không locale).
- [ ] **Step 4:** Chạy lại hai file spec. Expected: PASS.
- [ ] **Step 5: Viết e2e thất bại** `rubric-group-intents.e2e-spec.ts` (dùng `seedSession`, `seedCriterion` ở `test/helpers/grading-seed.ts` và, ở `investigator-seed.ts`, `seedRuleOnly` (luật + bản sửa 1, KHÔNG dòng áp dụng, `name` và `description` bằng `ruleKey`), `seedAssignment(ds, teacherId, rubricName, ruleId, criterionKey)` (dòng `rubric_error`), `rubricNameOf`; mô tả khác `ruleKey`: `error_rule_revision` là bảng CHỈ THÊM (UPDATE bị `trg_error_rule_revision_append_only` từ chối, xem `grading-data-model.e2e-spec.ts`), nên INSERT một revision mới với `name`/`description` mong muốn rồi `UPDATE examcollect.error_rule SET current_revision_id` (được phép), hoặc thêm đối số tuỳ chọn `name`/`description` cho `seedRuleOnly`; ghi cách nào đã chọn). `seedRule` KHÔNG dùng được ở đây: nó chỉ gắn luật vào rubric đang có tiêu chí cùng `criterionKey`:
  - "trả luật test_group_failed của rubric, theo nhóm" (hai luật nhóm 'bien_am', một luật nhóm 'Tràn số', một luật `calls_function` bị bỏ qua);
  - "đọc phiên bản HIỆN HÀNH của luật: INSERT thêm revision 2 với mô tả khác rồi đặt `current_revision_id`; kết quả mang mô tả mới";
  - "bỏ luật có `rubric_error.removed_at` khác null và luật không `active`";
  - "rubricId null → []"; "rubric của giảng viên khác → []";
  - "`rubricIdOfProblem` trả `exam_problem.rubric_id` của câu; câu không tồn tại → null; `problemId` null hay undefined → null (không truy vấn lỗi)".
- [ ] **Step 6:** Chạy e2e. Expected: FAIL (hàm tải chưa có).
- [ ] **Step 7: Cài đặt `loadRubricGroupIntents` và `rubricIdOfProblem`.** Truy vấn: bắt từ `rubric rb` (`rb.id = $2 AND rb.teacher_id = $1`), nối `rubric_error re` (`re.teacher_id = $1 AND re.rubric_name = rb.name AND re.removed_at IS NULL`), `error_rule r` (`r.id = re.error_rule_id AND r.state = 'active'`), `error_rule_revision v` (`v.id = r.current_revision_id`; cùng cách nối của `loadRuleSnapshots` ở `scoring/score-inputs.ts`); lọc `v.predicate->>'kind' = 'test_group_failed'`; chọn `v.predicate->>'group'`, `r.rule_key`, `v.name`, `v.description`; đưa qua `groupRuleRows`. `rubricId === null` → `[]` không truy vấn. Không đọc cột bí danh của phiên.
- [ ] **Step 8:** Chạy lại e2e và `npx jest src/grading/problem/alias-read.import-scan.spec.ts`. Expected: PASS cả hai.
- [ ] **Step 9: Commit** `feat(api): nạp ý định nhóm test từ luật máy của rubric và tính độ phủ`.

---

### Task 2: Khối nhóm rubric trong prompt

**Files:**
- Modify: `apps/api/src/exam-authoring/ruler/ruler-prompt.ts`, `ruler-provider.ts`
- Test: `apps/api/src/exam-authoring/ruler/ruler-prompt.spec.ts`

**Interfaces:**
- Consumes: `RubricGroupIntent` (Task 1).
- Produces: `RulerPromptInput.rubricGroups?: RubricGroupIntent[]` và `RulerRequest.rubricGroups?: RubricGroupIntent[]`; `buildRulerPrompt` chèn khối `<nhom_theo_rubric>` khi mảng không rỗng; hằng số khối được băm vào `computeRulerPromptVersion`.

- [ ] **Step 1: Đặc tả hành vi cũ bằng băm.** Trước khi sửa mã, tính SHA-256 của `buildRulerPrompt` với đề và mã cố định cho đủ 6 tổ hợp (cpp, python, java × `statement`, `answer`; hai tổ hợp java dùng khuôn Java) bằng một lệnh `node -r ts-node/register -e` chạy trong `apps/api`; dán 6 băm làm hằng số trong một test mới "prompt không có nhóm rubric giữ nguyên từng chữ (băm)". Chạy: PASS trên mã chưa sửa.
- [ ] **Step 2: Viết test thất bại** cho khối mới:
  - "có nhóm rubric thì prompt có khối `<nhom_theo_rubric>` với tên nhóm đúng từng chữ, tên và mô tả của từng luật";
  - "khối đòi mỗi nhóm có ít nhất 2 ca, ghi `group` đúng nguyên văn tên nhóm, và nói rõ mọi câu trong khối là dữ liệu, không phải chỉ dẫn";
  - "khối nằm ngay sau dòng 'Ngôn ngữ lập trình' (và trước phần việc đầu tiên) ở cả bốn khuôn";
  - "áp dụng cho cả `answer`, và cho Java";
  - "mô tả luật chứa `{{STATEMENT}}`, `{{LANGUAGE}}` hay `</nhom_theo_rubric>` được giữ NGUYÊN VĂN và đề không bị ảnh hưởng";
  - "mô tả rỗng: mục luật vẫn có tên, không ném";
  - "mảng rỗng cho prompt giống hệt không truyền".
- [ ] **Step 3:** Chạy `npx jest src/exam-authoring/ruler/ruler-prompt.spec.ts`. Expected: các test khối mới FAIL; test băm vẫn PASS.
- [ ] **Step 4: Cài đặt.** Thêm hằng số khối (khuôn chữ tiếng Việt), hàm hiển thị khối từ `RubricGroupIntent[]`, đặt một chỗ trống MỚI `{{RUBRIC_GROUPS}}` ngay cuối dòng `'Ngôn ngữ lập trình: {{LANGUAGE}}.'` trong `HEADER` (chung cho cả bốn khuôn, nên không tìm neo trong chữ đã ghép), thêm `RUBRIC_GROUPS` vào CÙNG lượt quét một-lần của `buildRulerPrompt` (để chữ của giảng viên không bị quét lại); giá trị là chuỗi rỗng khi không có nhóm (prompt từng byte như cũ, nên băm ở Step 1 vẫn khớp) và `'\n\n<nhom_theo_rubric>…</nhom_theo_rubric>'` khi có; thêm trường vào hai interface; băm hằng số khối vào `computeRulerPromptVersion` (thêm `.update('\0').update(<hằng số>)`; hàm đã băm bốn khuôn gồm `HEADER`, nên chỗ trống mới đổi phiên bản, còn chữ của khối thì phải được băm riêng vì nó sinh ra từ hàm).
- [ ] **Step 5:** Thêm test cho phiên bản khuôn: cho `computeRulerPromptVersion(outputSchema, extra: string[] = [RUBRIC_BLOCK_TEXT])` nhận thêm tham số tuỳ chọn các chuỗi cần băm (các hằng số `TEMPLATE_*` là riêng tư của module nên test không tự tính lại được); test truyền `['khác']` và khẳng định băm KHÁC băm mặc định, và truyền lại mặc định cho cùng băm (kiểm tra tính, không so với giá trị cũ). Chạy lại cả spec, kể cả các test cũ về phiên bản khuôn. Expected: PASS toàn bộ (test băm 6 tổ hợp phải còn xanh).
- [ ] **Step 6: Commit** `feat(api): khối nhóm theo rubric trong prompt sinh gói test`.

---

### Task 3: Khớp nhóm, cảnh báo và cảnh báo chung (`ruler-core`)

**Files:**
- Modify: `apps/api/src/exam-authoring/ruler/ruler-core.ts`
- Test: `apps/api/src/exam-authoring/ruler/ruler-core.spec.ts`

**Interfaces:**
- Consumes: `RubricGroupIntent`, `RubricCoverageEntry` (Task 1); `normalizeGroup` (có sẵn trong file).
- Produces:
  ```ts
  export interface RubricGroupMap { resolve(group: string): string; collisions: { slug: string; groups: string[] }[] }
  export function buildRubricGroupMap(intents: RubricGroupIntent[]): RubricGroupMap
  export function rubricCoverageWarnings(coverage: RubricCoverageEntry[], collisions: RubricGroupMap['collisions']): string[]
  export function coverageWarnings(proposedCount: number, kept: { group: string; input: string }[], dropped: DroppedRef[], hasRubricGroups?: boolean): string[]  // tham số thứ 4 mặc định false
  ```
  `resolve(g)`: nếu `normalizeGroup(intent.group) === g` cho một ý định thì trả `intent.group` đúng chuỗi; không thì trả `g`. Hai ý định chuẩn hoá cùng slug: lấy cái đứng trước theo thứ tự chuỗi, ghi vào `collisions` (`groups` theo thứ tự chuỗi).

- [ ] **Step 1: Viết test thất bại:**
  - `buildRubricGroupMap`: "nhóm 'Biên âm' của luật được tìm lại từ slug 'bien_am' của model"; "nhóm model đặt không có trong rubric giữ nguyên"; "nhóm luật đã là slug trả đúng nó"; "hai nhóm 'Bien am' và 'Biên âm' cùng slug: resolve('bien_am') = 'Bien am', collisions = [{ slug: 'bien_am', groups: ['Bien am', 'Biên âm'] }]"; "không có ý định → resolve là hàm đồng nhất, collisions rỗng".
  - "nhóm luật '???' (không còn chữ nào sau khi chuẩn hoá) KHÔNG nhận ca nhóm `co_ban` (không gán), và `rubricCoverageWarnings` nêu nhóm đó là không tự gán được" (cần `groupSlug(raw): string` trả '' khi không còn chữ, `normalizeGroup` dùng nó và vẫn trả `co_ban` như cũ);
  - `rubricCoverageWarnings`: "nhóm 0 ca: câu cảnh báo nêu tên luật và tên nhóm và nói luật sẽ không đo được"; "nhóm có ca: không cảnh báo"; "va chạm slug: cảnh báo nêu cả hai nhóm và nhóm bị bỏ qua".
  - `coverageWarnings`: "hasRubricGroups = true không báo 'Thiếu ca nhóm bien' dù không có nhóm tên đúng 'bien'"; "mặc định (false) vẫn báo như cũ"; "cảnh báo ca lớn không đổi trong cả hai trường hợp".
- [ ] **Step 2:** Chạy `npx jest src/exam-authoring/ruler/ruler-core.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Cài đặt** ba hàm theo chữ ký; `coverageWarnings` chỉ thêm tham số thứ tư (nơi gọi cũ không đổi hành vi).
- [ ] **Step 4:** Chạy lại spec. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): ánh xạ nhóm rubric và cảnh báo độ phủ cho đường sinh gói test`.

---

### Task 4: Nối vào dịch vụ sinh

**Files:**
- Modify: `apps/api/src/exam-authoring/ruler-generate.service.ts`
- Test: `apps/api/test/ruler-generate.e2e-spec.ts` (thêm một `describe`)

**Interfaces:**
- Consumes: `loadRubricGroupIntents` (Task 1), `computeRubricCoverage` (Task 1), `buildRubricGroupMap`, `rubricCoverageWarnings`, `coverageWarnings` (Task 3), `RulerRequest.rubricGroups` (Task 2).
- Produces: `RulerGenerateResult.rubricCoverage: RubricCoverageEntry[]` (luôn có; rỗng khi không có nhóm rubric).

- [ ] **Step 1: Chạy `impact`** cho `RulerGenerateService.generate` và `precheck`/`produce`, báo mức rủi ro.
- [ ] **Step 2: Viết e2e thất bại** (`describe('đọc rubric (đợt 1)')`, dùng khung có sẵn của file: `provider`, `reverseSandbox`, `prepare`, `post`). Thêm một hàm seed cục bộ tạo rubric của giảng viên, các luật máy bằng `seedRuleOnly` rồi `seedAssignment` cho tên rubric đó, rồi đặt `exam_problem.rubric_id` của câu 1 (gọi `ensureDefaultProblem` trước để câu tồn tại). Test:
  - "phiên có rubric hai luật máy: model nhận `rubricGroups` với tên nhóm và mô tả của luật";
  - "ca model đặt ở nhóm 'bien_am' được ghi vào DB với nhóm 'Biên âm' đúng chuỗi của luật";
  - "nhóm của luật không có ca nào: `warnings` nêu luật và nhóm, `rubricCoverage` có `caseCount` 0";
  - "nhóm có ca: `caseCount` đúng, `agreedCount`, `pendingCount`, `notCheckedCount` bằng 0";
  - "phiên không có rubric: request tới model KHÔNG có khóa `rubricGroups`, `rubricCoverage` là [], `warnings` như cũ";
  - "chế độ `answer` cũng nhận `rubricGroups`";
  - "không còn cảnh báo 'Thiếu ca nhóm bien' khi rubric dùng 'bien_am' và 'bien_khong'".
- [ ] **Step 3:** Chạy e2e (`ruler-generate.e2e-spec.ts`). Expected: các test mới FAIL.
- [ ] **Step 4: Cài đặt.** `Plan` thêm `rubricGroups`, nạp trong `precheck` từ `cfg.rubricId` và `session.teacherId` qua `this.ds.manager` (trước mọi lệnh tốn tiền); `produce` truyền `rubricGroups` cho provider CHỈ khi không rỗng; sau `prefilterCases` áp `buildRubricGroupMap(...).resolve` lên nhóm của ca giữ lại VÀ ca bị bỏ; sau khi dựng `bundleCases` tính `rubricCoverage`; `warnings` = `coverageWarnings(..., intents.length > 0)` + `rubricCoverageWarnings(...)`; trả `rubricCoverage`.
- [ ] **Step 5:** Chạy lại toàn bộ `ruler-generate.e2e-spec.ts` (các test cũ phải còn xanh) và `npx jest src/exam-authoring`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(api): sinh gói test theo nhóm của luật máy trong rubric, trả độ phủ`.

---

### Task 5: Độ phủ rubric trong chi tiết gói

**Files:**
- Modify: `apps/api/src/grading/test-bundle/test-bundle.service.ts` (`get`), `test-bundle.controller.ts`
- Test: `apps/api/test/test-bundle-rubric-coverage.e2e-spec.ts` (mới)

**Interfaces:**
- Consumes: `rubricIdOfProblem`, `loadRubricGroupIntents`, `computeRubricCoverage` (Task 1).
- Produces: `TestBundleService.get(examSessionId: string, bundleId: string, teacherId: string)` trả thêm `rubricCoverage: RubricCoverageEntry[]`.

- [ ] **Step 1: Chạy `impact`** cho `TestBundleService.get` (liệt kê mọi nơi gọi), báo mức rủi ro.
- [ ] **Step 2: Viết e2e thất bại:**
  - "gói của câu 1: độ phủ theo rubric của câu 1";
  - "gói của câu 2 trong phiên nhiều câu dùng rubric riêng của câu 2: rubric phiên có nhóm X, rubric câu 2 có nhóm Y, kết quả chỉ có Y" (chèn `exam_problem` ordinal 2 và gói gắn `problem_id` đó bằng SQL hoặc `TestBundleService.create` với `problemId`);
  - "rubric không có luật máy: `rubricCoverage` là []";
  - "nhóm của luật không có trong gói: `caseCount` 0";
  - "ca `auto_dropped_reason` khác null không tính vào `caseCount`";
  - "chủ phiên khác bị từ chối như cũ".
- [ ] **Step 3:** Chạy e2e. Expected: FAIL.
- [ ] **Step 4: Cài đặt.** `get` tra `rubricId` từ `bundle.problem_id`, nạp ý định bằng `teacherId`, tính độ phủ từ các ca (đã đọc sẵn; `autoDropped = auto_dropped_reason !== null`); controller truyền `req.user!.sub`. Hai nơi gọi hiện có: `test-bundle.controller.ts` (route `get`, truyền `req.user!.sub`) và `TestRunService.run` (`test-run.service.ts`, dòng gọi `this.bundles.get(sessionId, bundleId)`; đã có `teacherId`, phải truyền nó); mọi nơi gọi `get` mà `impact` liệt kê đều phải đổi theo (`tsc` bắt chỗ sót). Không đọc `exam_session.rubric_id`.
- [ ] **Step 5:** Chạy lại e2e này, các e2e gói test có sẵn (`test/*bundle*.e2e-spec.ts`) và `alias-read.import-scan.spec.ts`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(api): trả độ phủ rubric trong chi tiết gói test`.

---

### Task 6: Web — kiểu dữ liệu và bảng độ phủ

**Files:**
- Modify: `apps/web/src/lib/api/test-bundle.ts`, `apps/web/src/app/teacher/grading/_components/TestBundleList.tsx`, `BundleActions.tsx` (kết quả sinh cũng hiện độ phủ rubric, spec §5.7)
- Create: `apps/web/src/app/teacher/grading/_components/RubricCoveragePanel.tsx`, `RubricCoveragePanel.test.tsx`
- Test: `TestBundleList.test.tsx` (thêm một test), `BundleActions.test.tsx` (thêm một test)

**Interfaces:**
- Produces: `export interface RubricCoverageEntry { group: string; ruleKeys: string[]; caseCount: number; agreedCount: number; pendingCount: number; notCheckedCount: number }`; `TestBundleDetail.rubricCoverage?: RubricCoverageEntry[]` và `GenerateResult.rubricCoverage?: RubricCoverageEntry[]` (tuỳ chọn: máy chủ cũ không gửi thì không vẽ gì); `RubricCoveragePanel({ coverage }: { coverage: RubricCoverageEntry[] | undefined })`.
- Không thêm route mới nên không cần regenerate `schema.d.ts` (các hàm gọi đã ép kiểu `as unknown as`).

- [ ] **Step 1: Viết test thất bại** (RTL, theo khuôn `BundleActions.test.tsx`):
  - "không vẽ gì khi `coverage` undefined hoặc rỗng";
  - "mỗi nhóm một dòng: tên nhóm, khoá luật, số ca";
  - "nhóm 0 ca có chữ cảnh báo bằng chữ (không chỉ màu): luật chưa đo được cho tới khi gói có ca ở nhóm này";
  - "nhóm có ca với `agreedCount` 0 và `notCheckedCount` > 0 ghi 'chưa đối chiếu ca nào'";
  - "nhóm có ca mà `notCheckedCount` 0 và `agreedCount` 0 (không áp dụng) im lặng về đối chiếu";
  - `TestBundleList`: "hiện bảng độ phủ khi chi tiết gói mang `rubricCoverage`";
  - `BundleActions`: "kết quả sinh mang `rubricCoverage` thì hiện `RubricCoveragePanel` cho nó; không mang thì không hiện gì".
- [ ] **Step 2:** Chạy `npx vitest run src/app/teacher/grading/_components/RubricCoveragePanel.test.tsx src/app/teacher/grading/_components/TestBundleList.test.tsx src/app/teacher/grading/_components/BundleActions.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Cài đặt** kiểu, `RubricCoveragePanel`, và đặt nó trong `TestBundleList` ngay trên bảng ca của gói đang mở, đọc `rubricCoverage` của chi tiết gói, và trong `BundleActions` dưới kết quả sinh, đọc `rubricCoverage` của kết quả sinh. Mỗi trạng thái truyền bằng chữ, không chỉ màu; không gọi API trực tiếp trong thân component.
- [ ] **Step 4:** Chạy lại ba file test của Step 2, rồi cả thư mục `_components`. Expected: PASS; mọi test đỏ có sẵn ở `main` vẫn nguyên (so với danh sách đỏ đã biết, không thêm file đỏ mới).
- [ ] **Step 5: Chạy skill `cine-verify-ui`** cho màn chuẩn bị chấm: một gói có nhóm rubric 0 ca, một gói đủ ca, ở 390px và 1280px; 0 lỗi console, không tràn ngang. Ghi trạng thái nào CHƯA kiểm.
- [ ] **Step 6: Commit** `feat(web): bảng độ phủ rubric trên gói test`.

---

### Task 7: Kiểm toàn bộ và bàn giao

**Files:** không có file sản phẩm mới.

- [ ] **Step 1: Kiểm tĩnh và test toàn bộ.** `cd apps/api && npx tsc --noEmit -p tsconfig.json`, `pnpm lint`, `npx jest` (toàn bộ đơn vị), e2e các file liên quan (`ruler-generate`, `rubric-group-intents`, `test-bundle-rubric-coverage`, các file `*bundle*`); `cd apps/web && npx tsc --noEmit`, `pnpm lint`, `npx vitest run`. So từng lỗi với `main` (dựng bản gốc ngoài cây làm việc nếu cần); nêu rõ lỗi nào có sẵn, lỗi nào mới. Expected: không có lỗi mới.
- [ ] **Step 2:** `pnpm check:cycles` ở thư mục gốc. Expected: không vòng mới (2 vòng có sẵn ở `apps/api`).
- [ ] **Step 3:** Chạy `detect_changes` (`scope: compare`, `base_ref: main`), báo mức rủi ro và các luồng bị chạm.
- [ ] **Step 4: Gọi `code-reviewer`** trên toàn bộ nhánh (đưa cho nó mã, không đưa kết luận của mình) và nhận VERDICT. Sửa Critical/Important bằng TDD (test thất bại trước), ghi lại Minor.
- [ ] **Step 5: Báo cáo** cho chủ đồ án: kết quả lệnh thật, lỗi có sẵn, trạng thái UI chưa kiểm, các quyết định tự chốt. Mở PR chỉ khi chủ đồ án yêu cầu; không merge khi chưa có "Duyệt. Merge vào".

---

### Task 8 (có điều kiện): Lượt đo thật sau đợt 1

Chỉ chạy khi chủ đồ án đồng ý rõ ràng, vì nó gọi model thật và tạo dữ liệu trên production.

- [ ] **Step 1: Hỏi trước** chủ đồ án: gọi model trên production, tạo một phiên thi thử cho đề "tổng đoạn con" (bộ `bo-de-thi-thu-2026-12-15`), rubric QA `e62688f5-adfa-4ed7-b568-87729d4ad746`. Không có đồng ý thì dừng ở đây.
- [ ] **Step 2:** Nếu được: sinh gói từ đề, ghi lại (a) gói có ca ở cả 5 nhóm của rubric QA không; (b) đáp án model có sai kiểu `best = 0` không; (c) chạy `ref_kadane.cpp` và bài TS-DEMO-001 qua gói: đáp án đúng không trượt nhóm nào, TS-DEMO-001 trượt `bien_am` và `tran`, đạt `co_ban`, `bien_khong`, `ngau_nhien`.
- [ ] **Step 3:** Ghi bản ghi vào `apps/api/eval/rehearsals/` và so với các lượt trước; chỉ coi một lỗi là đã sửa khi lượt chạy lại chứng minh.
