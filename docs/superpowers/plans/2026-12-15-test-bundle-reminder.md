# Nhắc thiếu gói test — kế hoạch thực hiện

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Phiên có bài code cần gói test mà chưa có gói được ghim thì hiện thành một dòng nhắc ở Hộp ưu tiên của dashboard và một lý do chặn ở danh sách chấm điểm, không gọi model ở đâu.

**Architecture:** Backend thêm một trường đếm `testBundleMissingCount` vào `GET /submissions/overview`, tính bằng một truy vấn phụ rồi áp `pipelineFor` bằng mã (không chép danh sách ngôn ngữ vào SQL). Web đọc trường đó ở hai chỗ thuần: `classifyDashboardSessions` (loại mới `missing_test_bundle`) và `buildRows` của danh sách chấm (lý do chặn `no-bundle`). Dòng nhắc là liên kết thường tới màn chuẩn bị chấm, nơi nút sinh gói đã có.

**Tech Stack:** NestJS + TypeORM `DataSource.query` (SQL thô), jest (unit và e2e trên Postgres thật); Next.js + vitest.

**Spec:** `docs/superpowers/specs/2026-12-15-test-bundle-reminder-design.md` (đọc cả mục 5A: nút sinh gói làm gì, phần này KHÔNG sửa nó).

## Global Constraints

- Không gọi model, không sinh, duyệt hay ghim gói ở bất kỳ đâu. Không đổi cổng 400 ở `startGrading` (`grading-run.service.ts`).
- **Không commit, không `git add`.** Cây làm việc có thay đổi dở của người khác và nhiều phiên Claude ghi cùng lúc (HEAD đã nhích từ `9f3438ed` lên `52a3e167` trong lúc lập plan). Chỉ commit khi người dùng bảo; mỗi task kết thúc bằng bước chạy test, không bằng bước commit.
- Trước khi sửa mỗi symbol: GitNexus `impact({target, direction: "upstream"})`, báo kết quả; dừng và báo nếu HIGH hoặc CRITICAL. Symbol sẽ sửa: `SessionOverviewItem` (API), `SubmissionOverviewService.overviewForTeacher`, `SessionOverviewItem` (web), `classifyDashboardSessions`, `PriorityCategory`, `DashboardMetrics`, `buildRows`, `Blocker`, `rowNote`.
- `pnpm check:cycles` phải còn 0 (chạy ở Task 5; `submission/` import thêm `grading/pipeline.ts` là cùng chiều với các import `grading/*` sẵn có).
- Bản sao viết tay của web: `testBundleMissingCount` là **trường tuỳ chọn**; vắng hoặc `undefined` hiểu là 0 (máy chủ cũ không gửi). Không sinh lại client OpenAPI (route này không có khuôn trả về trong OpenAPI).
- Chữ hiển thị, đúng từng ký tự: huy hiệu `Thiếu gói test`; nút `Chuẩn bị gói test`; phụ đề `N bài code chưa có gói test — chưa bắt đầu chấm được` (dấu gạch dài "—"); lý do chặn trong danh sách `Thiếu gói test`.
- Liên kết của dòng nhắc: `/teacher/grading?sessionId=<id>` (mã hoá bằng `encodeURIComponent` như dòng "Sẵn sàng chấm"). KHÔNG dùng `view=prepare`: đó là màn xem lại chỉ-đọc của phiên đã chấm.
- Thứ tự ưu tiên của một phiên: sự cố > thiếu rubric > thiếu gói test > sẵn sàng chấm > khác; mỗi phiên đúng một dòng.
- e2e chạy tuần tự, cần Postgres + MinIO đang chạy và bucket `examcollect-submissions` tạo tay; dùng Kiri, KHÔNG mở Docker Desktop. Chạy từ `apps/api`: `pnpm exec jest --config ./test/jest-e2e.json <tệp>`. Test đơn vị: `pnpm exec jest <tệp>`. Web, từ `apps/web`: `pnpm exec vitest run <đường dẫn>`.

## Review Focus

Những đầu vào mà spec ngầm hiểu nhưng task nào cũng dễ bỏ sót, theo thứ tự dễ cắn nhất. Mỗi dòng đã có test ở task ghi trong ngoặc.

1. Bài code chưa khai ngôn ngữ, hoặc Java chưa có gói, không được đếm: đếm nhầm là nhắc một việc cổng không đòi (Task 1).
2. Máy chủ cũ không gửi trường mới: web phải ra đúng như trước, không dòng nhắc, không vỡ (Task 3).
3. Phiên vừa có sự cố vừa thiếu gói, hoặc vừa thiếu rubric vừa thiếu gói: đúng một dòng, loại cao hơn thắng, ở cả dashboard lẫn danh sách (Task 3, Task 4).
4. Môn chấm tay, và phiên đã có kết quả chấm dù gói sau đó bị bỏ ghim: đều là 0 (Task 2).
5. Phiên nhiều bài code: cổng hiện hành cho bài không có câu riêng rơi về gói của câu mặc định (`routeOf(...)?.test_bundle_id ?? cfg.testBundleId`), nên đếm theo đúng luật đó, không theo "mỗi câu một gói" (Task 2).

---

### Task 1: Bộ đếm thuần `countMissingBundles`

**Files:**
- Create: `apps/api/src/submission/test-bundle-missing.ts`
- Test: `apps/api/src/submission/test-bundle-missing.spec.ts`

**Interfaces:**
- Consumes: `pipelineFor` từ `apps/api/src/grading/pipeline.ts` (gọi KHÔNG truyền `bundleHarness`, nên Java luôn ra `one_shot`); kiểu `DeliverableType` từ `apps/api/src/exam-session/entities/required-deliverable.entity.ts`; kiểu `DeclaredLanguage` từ `apps/api/src/exam-session/declared-language.ts`.
- Produces (Task 2 dùng):
  ```ts
  export interface MissingBundleCandidate {
    examSessionId: string;
    deliverableType: DeliverableType;
    language: DeclaredLanguage | null;
  }
  /** Số yêu cầu nộp đi đường investigator mà chưa có gói, theo phiên. Phiên không có bài nào thiếu thì KHÔNG có khoá. */
  export function countMissingBundles(candidates: readonly MissingBundleCandidate[]): Map<string, number>;
  ```

- [ ] **Step 0: `impact` cho `pipelineFor`** (chỉ đọc; xác nhận không đổi nó).

- [ ] **Step 1: Viết test thất bại** trong `test-bundle-missing.spec.ts`, bốn test, ứng viên dựng bằng một hàm `cand(over)` mặc định `{ examSessionId: 's1', deliverableType: 'code_project', language: 'cpp' }`:
  - `'cpp và python chưa có gói: mỗi yêu cầu nộp tính một'`: hai ứng viên cùng phiên `s1` (cpp, python) → `map.get('s1')` bằng 2.
  - `'Java không bao giờ được đếm (không gói thì one_shot)'`: ứng viên `language: 'java'` → `map.size` bằng 0.
  - `'document, image và code chưa khai ngôn ngữ không được đếm'`: ba ứng viên (`document`/`cpp`, `image`/`null`, `code_project`/`null`) → `map.size` bằng 0.
  - `'đếm riêng từng phiên, phiên không thiếu không có khoá'`: `s1` hai ứng viên cpp, `s2` một ứng viên java → `map.get('s1')` bằng 2 và `map.has('s2')` là `false`.

- [ ] **Step 2: Chạy, phải đỏ.** `pnpm exec jest src/submission/test-bundle-missing.spec.ts` (từ `apps/api`). Mong đợi: FAIL, "Cannot find module './test-bundle-missing'".

- [ ] **Step 3: Cài `countMissingBundles` và `MissingBundleCandidate`** như khối Interfaces, trong `test-bundle-missing.ts`. Một ứng viên được đếm khi `pipelineFor({ deliverableType, language }) === 'investigator'`. Đặt một dòng chú thích nói vì sao không truyền `bundleHarness` (ứng viên này, theo định nghĩa, chưa có gói).

- [ ] **Step 4: Chạy, phải xanh.** Cùng lệnh. Mong đợi: 4 passed.

---

### Task 2: Trường `testBundleMissingCount` trong `GET /submissions/overview`

**Files:**
- Modify: `apps/api/src/submission/submission-overview.types.ts` (thêm trường vào `SessionOverviewItem`)
- Modify: `apps/api/src/submission/submission-overview.service.ts` (`overviewForTeacher`, khoảng dòng 56-311)
- Create: `apps/api/test/overview-test-bundle-missing.e2e-spec.ts`

**Interfaces:**
- Consumes: `countMissingBundles`, `MissingBundleCandidate` (Task 1); `usesAiGrading` (đã import trong service).
- Produces (Task 3 và 4 đọc qua HTTP): mỗi phần tử của `items` có `testBundleMissingCount: number`, `0` nghĩa là không cần nhắc.

- [ ] **Step 0: `impact`** cho `SessionOverviewItem` và `overviewForTeacher`; báo kết quả.

- [ ] **Step 1: Viết e2e thất bại** `overview-test-bundle-missing.e2e-spec.ts`. Sao khung từ `apps/api/test/start-grading-java-routing.e2e-spec.ts`: `beforeAll`, `login`, `createRubric`, `pinBundle`, `seedSubmission`, `startGrading`; sửa `javaSession` thành `codeSession(label, files)` nhận danh sách `{ filename, deliverableType, language }` (mặc định một tệp `bai1.cpp`, `code_project`, `cpp`) và dùng `liveSessionWindow()`. Thêm hai hàm:
  - `countOf(token, sessionId)`: `GET /submissions/overview`, trả `testBundleMissingCount` của phần tử có `id` đó.
  - mỗi test dùng một giảng viên riêng (`login(label)`) để khỏi vướng luật cách giờ giữa các phiên.

  Bảy test:
  1. `'bài cpp đã thu chưa ghim gói: đếm 1 và start-grading trả 400; ghim gói thì về 0 và start-grading chạy'`: `seedSubmission`; `countOf` bằng 1; `startGrading` trả 400 và `JSON.stringify(res.body)` khớp `/chưa ghim gói test/`; `pinBundle`; `countOf` bằng 0; `startGrading` lần hai trả 200.
  2. `'phiên chưa có bài nào đã thu vẫn được nhắc (sớm hơn cổng)'`: không `seedSubmission`; `countOf` bằng 1.
  3. `'Java, văn bản, và code chưa khai ngôn ngữ đều bằng 0'`: ba phiên (`java` / `document` với `language` null / `code_project` với `language` null); cả ba `countOf` bằng 0.
  4. `'môn chấm tay bằng 0'`: tạo phiên cpp (đếm 1), chèn một dòng `course` với mã không có trong `AI_GRADING_COURSE_CODES` (như `beforeAll` của tệp mẫu, mã `TBM-${stamp}`) rồi `UPDATE examcollect.class SET course_id = <id đó> WHERE id = <classId của phiên>`; `countOf` bằng 0.
  5. `'phiên đã có kết quả chấm bằng 0, kể cả khi gói sau đó bị bỏ ghim'`: `pinBundle`, `seedSubmission`, `startGrading` (200), `unpinBundle(ds, sessionId)` từ `test/helpers/investigator-seed.ts`; `countOf` bằng 0.
  6. `'hai bài code, gói của câu mặc định phủ cả hai'`: `codeSession` hai tệp cpp (`bai1.cpp`, `bai2.cpp`); `countOf` bằng 2; `pinBundle`; `countOf` bằng 0.
  7. `'gói riêng của câu 2 chỉ phủ bài của câu 2'`: như test 6 trước khi ghim; chèn câu 2 bằng SQL (`INSERT INTO examcollect.exam_problem (exam_session_id, ordinal, title, points_hundredths, required_deliverable_id, language, rubric_id, test_bundle_id)` với `ordinal` 2, `required_deliverable_id` là yêu cầu nộp thứ hai, `test_bundle_id` NULL; lấy cột còn lại theo `ensureDefaultProblem` trong `resolve-problem-config.ts`); chèn một `grading_test_bundle` có `problem_id` = câu 2 rồi `UPDATE exam_problem SET test_bundle_id` (khuôn ở `pinApprovedBundlePerProblem` trong `multi-problem-p1b-routing.e2e-spec.ts:73-90`); `countOf` bằng 1.

- [ ] **Step 2: Chạy, phải đỏ.** `pnpm exec jest --config ./test/jest-e2e.json test/overview-test-bundle-missing.e2e-spec.ts`. Mong đợi: các test đếm FAIL vì `testBundleMissingCount` là `undefined`.

- [ ] **Step 3: Thêm trường vào `SessionOverviewItem`** (`submission-overview.types.ts`): `testBundleMissingCount: number`, kèm chú thích tiếng Việt: số yêu cầu nộp đi đường investigator mà chưa có gói hiệu lực; 0 với môn chấm tay và phiên đã có kết quả chấm; xem spec 2026-12-15.

- [ ] **Step 4: Cài trong `overviewForTeacher`.** Thêm phương thức riêng tư `loadMissingBundleCandidates(teacherId: string, schema: string): Promise<MissingBundleCandidate[]>` chạy truy vấn dưới đây (tên schema nội suy như các CTE sẵn có), rồi đổi tên cột thô sang `MissingBundleCandidate`. Gọi nó cùng lượt với truy vấn chính (`Promise.all`), đếm bằng `countMissingBundles`, và ở phần `rows.map` đặt `testBundleMissingCount: usesAiGrading(courseCode) ? (missing.get(row.id) ?? 0) : 0` (dùng lại giá trị `usesAiGrading` đã tính cho trường cùng tên, đừng gọi hai lần).

  ```sql
  SELECT rd.exam_session_id, rd.deliverable_type::text AS deliverable_type, rd.language::text AS language
    FROM ${schema}.required_deliverable rd
    JOIN ${schema}.exam_session s ON s.id = rd.exam_session_id
    LEFT JOIN ${schema}.exam_problem routed
           ON routed.exam_session_id = s.id AND routed.required_deliverable_id = rd.id
    LEFT JOIN ${schema}.exam_problem dflt
           ON dflt.exam_session_id = s.id AND dflt.ordinal = 1
   WHERE s.teacher_id = $1
     AND rd.deliverable_type = 'code_project'
     AND COALESCE(routed.test_bundle_id, dflt.test_bundle_id) IS NULL
     AND NOT EXISTS (
           SELECT 1 FROM ${schema}.grading_result gr
             JOIN ${schema}.submission sub ON sub.id = gr.submission_id
            WHERE sub.exam_session_id = s.id)
  ```
  `COALESCE` sao đúng cổng ở `startGrading` (`routeOf(...)?.test_bundle_id ?? cfg.testBundleId`). Viết một dòng chú thích nói điều đó và trỏ tới `grading-run.service.ts`.

- [ ] **Step 5: Chạy, phải xanh.** Lệnh ở Step 2 (7 passed), rồi hồi quy: `pnpm exec jest --config ./test/jest-e2e.json test/submission-overview.e2e-spec.ts test/start-grading-java-routing.e2e-spec.ts`, và `pnpm exec tsc --noEmit -p tsconfig.json` từ `apps/api` (không lỗi kiểu).

---

### Task 3: Web — dữ liệu và Hộp ưu tiên ở dashboard

**Files:**
- Modify: `apps/web/src/lib/api/submissions.ts` (thêm vào `SessionOverviewItem`)
- Modify: `apps/web/src/app/teacher/dashboard/dashboard-triage.ts`
- Modify: `apps/web/src/app/teacher/dashboard/_components/PriorityInbox.tsx`
- Modify: `apps/web/src/app/teacher/dashboard/_components/DashboardKpiGrid.tsx`
- Test: `apps/web/src/app/teacher/dashboard/dashboard-triage.test.ts`, `apps/web/src/app/teacher/dashboard/page.test.tsx`

**Interfaces:**
- Consumes: `SessionOverviewItem.testBundleMissingCount?: number` (Task 2).
- Produces: `PriorityCategory` có thêm `'missing_test_bundle'`; `DashboardMetrics.missingTestBundleCount: number`; `classifyDashboardSessions(...).counts` có khoá `missing_test_bundle`; `PriorityItem` của loại mới có `id` `missing_test_bundle:<sessionId>`.

- [ ] **Step 0: `impact`** cho `classifyDashboardSessions`, `PriorityCategory`, `DashboardMetrics`.

- [ ] **Step 1: Viết test thất bại** trong `dashboard-triage.test.ts` (dùng `makeSession` có sẵn):
  - `'phiên hoàn thành có rubric và thiếu gói: dòng missing_test_bundle, không còn là sẵn sàng chấm'`: `makeSession({ testBundleMissingCount: 2 })`; khớp `{ category: 'missing_test_bundle', badgeLabel: 'Thiếu gói test', ctaLabel: 'Chuẩn bị gói test', subtitle: '2 bài code chưa có gói test — chưa bắt đầu chấm được', href: '/teacher/grading?sessionId=ses-1', issueCount: 0 }`; không có phần tử `ready_to_grade` cho phiên đó.
  - `'status active cũng được nhắc (cùng tập trạng thái với thiếu rubric)'`: `status: 'active'`, `testBundleMissingCount: 1` → loại `missing_test_bundle`; còn `status: 'draft'` hay `'cancelled'` → loại `other`.
  - `'thứ tự: sự cố, thiếu rubric, thiếu gói, sẵn sàng chấm; mỗi phiên một dòng'`: bốn phiên, mỗi phiên rơi một loại; `items.map(i => i.category)` bằng `['issues','missing_rubric','missing_test_bundle','ready_to_grade']`.
  - `'sự cố thắng thiếu gói; thiếu rubric thắng thiếu gói'`: hai phiên, mỗi phiên có `testBundleMissingCount: 1`; loại lần lượt `issues` và `missing_rubric`, và mỗi phiên chỉ một phần tử.
  - `'trường vắng hoặc bằng 0: như cũ'`: `makeSession()` (không có trường) và `makeSession({ testBundleMissingCount: 0 })` đều ra `ready_to_grade`.
  - `'KPI: attentionCount cộng cả thiếu gói'`: một phiên thiếu gói → `metrics.missingTestBundleCount` bằng 1 và `metrics.attentionCount` bằng 1.
  - Sửa hai khẳng định CÓ SẴN của test parity (khoảng dòng 433-444): thêm `metrics.missingTestBundleCount` vào tổng, thêm `missing_test_bundle: 0` vào `toEqual` của `counts`. Đây là cập nhật theo hình dữ liệu mới, không phải hồi quy.

- [ ] **Step 2: Chạy, phải đỏ.** `pnpm exec vitest run src/app/teacher/dashboard/dashboard-triage.test.ts` (từ `apps/web`). Mong đợi: các test mới FAIL.

- [ ] **Step 3: Cài `dashboard-triage.ts`.** Thêm trường tuỳ chọn vào bản sao `SessionOverviewItem` (`submissions.ts`) kèm chú thích như chú thích của `qsInvestigationEnabled`. Trong `dashboard-triage.ts`: thêm `'missing_test_bundle'` vào `PriorityCategory`, vào `PRIORITY_RANK` (giữa `missing_rubric` và `ready_to_grade`, đánh lại số), vào `counts` khởi tạo; thêm nhánh `else if` ngay sau nhánh `missing_rubric`: `(session.testBundleMissingCount ?? 0) > 0 && RUBRIC_REQUIRED_STATUSES.has(session.status)` với `href` `/teacher/grading?sessionId=${encodeURIComponent(session.id)}`; thêm `missingTestBundleCount` vào `DashboardMetrics` và `attentionCount = issues + missing_rubric + missing_test_bundle`.

- [ ] **Step 4: Giao diện.** `PriorityInbox.tsx`: thêm tab `{ key: 'missing_test_bundle', label: 'Thiếu gói test', dotClass: 'bg-warning' }` giữa "Thiếu Rubric" và "Sẵn sàng chấm"; `CATEGORY_STYLE` (`badgeVariant: 'warning'`, `dotClass: 'bg-warning'`); bộ đếm `counts`; `EMPTY_COPY.missing_test_bundle` = `{ title: 'Mọi phiên đã có gói test', description: 'Không có phiên thi nào có bài code mà chưa ghim gói test trong phạm vi lọc hiện tại.' }`; thêm cụm "chuẩn bị gói test" vào dòng mô tả dưới tiêu đề và vào `EMPTY_COPY.all.description`. `DashboardKpiGrid.tsx`: `attentionTargetFilter` thành chuỗi ưu tiên `issues` nếu `issueSessionCount > 0`, rồi `missing_rubric` nếu `missingRubricCount > 0`, rồi `missing_test_bundle` nếu `missingTestBundleCount > 0`, còn lại `issues` (giữ hành vi cũ); dòng phụ thành `{issueSessionCount} sự cố thu bài · {missingRubricCount} thiếu Rubric · {missingTestBundleCount} thiếu gói test`.

- [ ] **Step 5: Test giao diện.** Trong `page.test.tsx`, theo khuôn test ở khoảng dòng 330 (`'falls back KPI Card 2 ...'`): thêm `'hiện tab và dòng Thiếu gói test với liên kết tới màn chấm'` (một phiên `completed` có rubric và `testBundleMissingCount: 1`; mong thấy tab "Thiếu gói test" kèm số 1, và liên kết "Chuẩn bị gói test" có `href` `/teacher/grading?sessionId=<id>`). Nếu test CÓ SẴN nào ghim đúng chuỗi dòng phụ cũ của KPI, chỉ sửa chuỗi đó.

- [ ] **Step 6: Chạy, phải xanh.** `pnpm exec vitest run src/app/teacher/dashboard` (từ `apps/web`) và `pnpm exec tsc --noEmit` (không lỗi kiểu: mọi `Record<PriorityCategory, ...>` đã đủ khoá).

---

### Task 4: Web — lý do chặn "Thiếu gói test" ở danh sách chấm

**Files:**
- Modify: `apps/web/src/lib/session-list.ts` (`Blocker` ~dòng 31, `buildRows` ~93-100, `rowNote` ~347-349)
- Test: `apps/web/src/lib/session-list.test.ts` (dùng `session`, `summary`, `NOW` từ `session-list.fixtures.ts`)

**Interfaces:**
- Consumes: `SessionOverviewItem.testBundleMissingCount?: number`.
- Produces: `Blocker` có thêm `'no-bundle'`; `rowNote` trả `{ text: 'Thiếu gói test', tone: 'warn' }` cho nó.

- [ ] **Step 0: `impact`** cho `buildRows`, `Blocker`, `rowNote`.

- [ ] **Step 1: Viết test thất bại**, bằng `rowsOf(...)` hoặc `buildRows(..., NOW)`:
  - `'phiên chưa chấm, đủ rubric và đề, thiếu gói: blocker no-bundle'`: `session({ testBundleMissingCount: 1 })` với `summary('s1')` → `row.blocker` bằng `'no-bundle'`.
  - `'thứ tự chặn: no-rubric, no-question, no-bundle, in-progress'`: thiếu rubric và thiếu gói → `'no-rubric'`; có rubric, `summary('s1', {}, { hasQuestion: false })` và thiếu gói → `'no-question'`; thiếu gói và `endTime` còn ở tương lai (như test `'end time in the future ...'` có sẵn) → `'no-bundle'`.
  - `'trường vắng hoặc 0: không chặn'`: `blocker` là `null`.
  - `'hàng loạt: phiên thiếu gói không vào danh sách bắt đầu'`: `bulkPlan` của hai hàng (một thiếu gói, một không) → `plan.start` chỉ chứa hàng còn lại, và hàng thiếu gói cũng không vào `plan.assignRubric`.
  - `'ghi chú và nút'`: `rowNote(row, NOW)` bằng `{ text: 'Thiếu gói test', tone: 'warn' }`; `rowActionOf(row)` là liên kết `Chuẩn bị` tới `sessionHref(id)`.

- [ ] **Step 2: Chạy, phải đỏ.** `pnpm exec vitest run src/lib/session-list.test.ts`. Mong đợi: các test mới FAIL.

- [ ] **Step 3: Cài.** `type Blocker = 'no-rubric' | 'no-question' | 'no-bundle' | 'in-progress'`; trong `buildRows` thêm nhánh `else if ((session.testBundleMissingCount ?? 0) > 0) blocker = 'no-bundle'` sau `no-question` và trước `in-progress`; trong `rowNote` thêm dòng cho `'no-bundle'` giữa `no-question` và `in-progress`. Cập nhật câu chú thích của `Blocker` ("Hai điều kiện ... DANH SÁCH biết được") cho đúng với ba điều kiện.

- [ ] **Step 3b: Rà các nơi tiêu thụ `Blocker`.** `Grep` `blocker` trong `apps/web/src` ngoài `session-list.ts`; nếu có chỗ `switch` hay `Record<Blocker, ...>` thì thêm `'no-bundle'`, còn không thì ghi "không có" vào báo cáo.

- [ ] **Step 4: Chạy, phải xanh.** `pnpm exec vitest run src/lib/session-list.test.ts` và `pnpm exec tsc --noEmit`.

---

### Task 5: Kiểm toàn bộ và kiểm giao diện thật

**Files:** không sửa mã (trừ khi một bước dưới phát hiện lỗi; khi đó sửa trong đúng task sở hữu và chạy lại task đó).

- [ ] **Step 1: Chạy toàn bộ.** Từ gốc repo: `pnpm check:cycles` (mong đợi: 0 vòng, cả `apps/api/src` và `apps/agent/src`). Từ `apps/web`: `pnpm exec vitest run` và `pnpm lint`. Từ `apps/api`: `pnpm lint` và `pnpm exec jest src/submission`. Đọc kết quả thật; báo số test đỏ có từ trước (nếu có) tách khỏi số đỏ do thay đổi này.

- [ ] **Step 2: Kiểm giao diện bằng skill `cine-verify-ui`** trên stack chạy thật, ảnh 390px và 1280px, console và mạng sạch. Dựng một phiên cpp chưa có gói (kể cả một phiên KHÔNG có bài nộp nào). Kiểm: dòng "Thiếu gói test" ở dashboard; lý do "Thiếu gói test" ở danh sách chấm (với phiên có bài đã thu); bấm "Chuẩn bị gói test" mở `/teacher/grading?sessionId=<id>` và **thấy khối gói test cùng nút "Sinh đáp án mẫu và gói test từ đề"**, kể cả với phiên chưa có bài nộp nào. Nếu màn chuẩn bị không hiện khối gói với phiên chưa có bài, DỪNG và báo người dùng: đừng tự vá, đừng thu hẹp lời nhắc để né.

- [ ] **Step 3: `detect_changes`** của GitNexus (phạm vi thay đổi chưa commit): chỉ các symbol đã nêu trong Global Constraints bị chạm. Nếu hiện thêm symbol nào ngoài danh sách, xem đó là thay đổi của phiên khác trong cùng cây làm việc hay của mình, và báo.

- [ ] **Step 4: Báo cáo cuối.** Liệt kê tệp đã đổi, kết quả từng lệnh ở Step 1, ảnh của Step 2, và nhắc rằng không có gì được commit. Gọi `@code-reviewer` chỉ sau khi người dùng bảo commit (quy tắc "commit xong mới review" của dự án).
