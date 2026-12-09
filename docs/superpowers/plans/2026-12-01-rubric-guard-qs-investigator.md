# Chốt chặn rubric theo câu hỏi trên đường điều tra (D10) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Không cho bắt đầu chấm, chấm lại hay xếp lại hàng một bài đi đường điều tra (`pipeline = 'investigator'`) mà rubric đã ghim của chính bài đó là rubric theo câu hỏi (`kind = 'qs'`), cho tới khi spec B bật.

**Architecture:** Một module thuần `qs-investigator-guard.ts` quyết định "bị chặn hay không" và dựng câu thông báo; ba cửa vào của backend (`startGrading`, `regradeStuck`, `RegradeService`) gọi nó trước khi ghi dòng hay xếp job; màn chuẩn bị chấm của web (`preflightOf`) thêm một dòng chặn cho rubric đang ghim của phiên. Chốt chặn **cứng** (không đọc cờ); plan của spec B có task đầu tiên đổi nó sang đọc cờ `QS_INVESTIGATION_ENABLED`.

**Tech Stack:** NestJS 11 + TypeORM + Postgres + BullMQ (jest, e2e cần Postgres/Redis/MinIO), Next.js 15 + vitest.

**Spec:** `docs/superpowers/specs/2026-12-01-rubric-unified-page-design.md` mục 3 (D10), mục 7 và tiêu chí nghiệm thu 8. Đọc cả mục 7 của spec trước khi làm: spec nêu `startGrading` và `regradeStuck`, plan này thêm cửa thứ ba (`RegradeService`) vì code có thêm lối xếp job `grade-submission` mà spec chưa kể tên (xem "Điểm lệch so với spec").

## Global Constraints

- Thông báo từ chối, nguyên văn: `Rubric theo câu hỏi chưa chấm được bằng đường điều tra bài code. Dùng rubric chung cho câu này, hoặc đợi tính năng này.` (spec mục 7).
- Phạm vi kiểm là **từng bài nộp cần chấm** theo rubric đã giải ra của chính bài đó (`rubricOf(submission)`), không phải rubric của cả phiên.
- Một bài bị chặn thì **cả lượt `startGrading` không bắt đầu** (không tạo dòng `grading_result`, không xếp job): giảng viên không được tưởng đã chấm xong.
- Chỉ chặn khi `pipeline === 'investigator'` và rubric `qs`. Không đổi hành vi của: bài viết hoặc code ngôn ngữ khác (`one_shot`) với rubric `qs`; bài code C++/Python với rubric `qa`; môn chấm tay.
- Không migration, không đổi `pipelineFor`, không đổi `POST /rubrics`.
- Mã tiếng Việt cho chuỗi hiển thị; không đưa ký hiệu `§` vào thông báo cho người dùng (test hiện có `start-grading-test-bundle-guard.e2e-spec.ts:248` kiểm điều này cho một thông báo cùng loại).
- Lệnh chạy từ Git Bash hoặc PowerShell ở thư mục gốc repo, dùng `pnpm --filter api` và `pnpm --filter web`. Kiểm tên filter trong `apps/api/package.json` (`name: "api"`) và `apps/web/package.json` trước khi dùng.

## Review Focus

Năm đầu vào dễ hỏng nhất mà spec ngầm hiểu nhưng không tả. Mỗi dòng đã có test ở task ghi bên cạnh.

1. **Phiên nhiều câu trộn loại**: câu 1 rubric chung, câu 2 rubric theo câu hỏi, cả hai code C++. Phải chặn đúng câu 2 và nêu tên câu 2 trong thông báo, không chặn nhầm câu 1. (Task 2)
2. **Phiên có bài code C++ + rubric theo câu hỏi nhưng toàn bộ bài đã chấm rồi** (`todo` rỗng): không được chặn vô cớ, vì không còn gì để chấm. (Task 2)
3. **Dòng `ai_grading` cũ treo sẵn** (tạo trước khi chốt chặn có mặt) rồi giảng viên bấm "Xếp lại hàng treo": không được xếp lại để chấm sai thang; phải từ chối. (Task 3)
4. **Chấm lại hàng loạt các bài hệ thống lỗi** có lẫn một bài rubric theo câu hỏi: bài đó nằm trong `skipped` kèm lý do, các bài khác vẫn được xếp lại. (Task 4)
5. **Phiên một câu cũ, bài không có câu ghép** (`routeOf(submission)` là `null`, rơi về rubric chính và câu mặc định): thông báo vẫn có nhãn câu hợp lệ, không bao giờ in chữ `undefined` hay `null`. (Task 2, khẳng định thêm ở test đầu)

## File Structure

| Tệp | Việc |
|---|---|
| `apps/api/src/grading/qs-investigator-guard.ts` (mới) | Hàm thuần: `isQsOnInvestigator`, `qsOnInvestigatorMessage`. Không import typeorm/nest. |
| `apps/api/src/grading/qs-investigator-guard.spec.ts` (mới) | Test đơn vị của module trên. |
| `apps/api/src/grading/grading-run.service.ts` | `startGrading` (quanh dòng 270-325) và `regradeStuck` (481-565) gọi guard. |
| `apps/api/src/grading/regrade.service.ts` | `REGRADE_ROW_SQL` (103-112), `RegradeRow`/`toRow` (114-138), `regradeRefusal`, `forceRegradeAiRefusal`, `requeue`, `requeueForceAi`. |
| `apps/api/src/grading/regrade.service.spec.ts` | Thêm ca cho refusal thuần mới. |
| `apps/api/test/start-grading-qs-investigator-guard.e2e-spec.ts` (mới) | e2e cho `startGrading`. |
| `apps/api/test/regrade-stuck-qs-guard.e2e-spec.ts` (mới) | e2e cho `regradeStuck` và `RegradeService`. |
| `apps/web/src/lib/preflight.ts`, `preflight.test.ts` | Dòng chặn ở màn chuẩn bị chấm. |
| `apps/web/src/app/teacher/grading/_components/PreparePanel.tsx` | Truyền loại rubric xuống `preflightOf` (đã có `rubric`, kiểm có `kind`). |

---

### Task 1: Module thuần `qs-investigator-guard`

**Files:**
- Create: `apps/api/src/grading/qs-investigator-guard.ts`
- Test: `apps/api/src/grading/qs-investigator-guard.spec.ts`

**Interfaces:**
- Consumes: kiểu `GradingPipeline` từ `./grading-model.types`.
- Produces (task 2, 3, 4 dùng):
  - `export const QS_ON_INVESTIGATOR_MESSAGE: string` (nguyên văn ở Global Constraints).
  - `export function isQsOnInvestigator(x: { pipeline: GradingPipeline; rubricKind: 'qa' | 'qs' }): boolean`.
  - `export interface BlockedCell { problemLabel: string; rubricName: string; submissions: number }`.
  - `export function qsOnInvestigatorMessage(blocked: readonly BlockedCell[]): string`.

- [ ] **Step 1: Viết test thất bại**

Tệp `qs-investigator-guard.spec.ts`, các test (tên và khẳng định):
  - `isQsOnInvestigator chặn investigator + qs`: `{ pipeline: 'investigator', rubricKind: 'qs' }` → `true`.
  - `không chặn investigator + qa`, `one_shot + qs`, `one_shot + qa` → `false` (bốn ca, bảng `it.each`).
  - `qsOnInvestigatorMessage bắt đầu bằng QS_ON_INVESTIGATOR_MESSAGE và liệt kê từng ô bị chặn`: với `[ { problemLabel: 'Câu 2', rubricName: 'Tích lớn nhất', submissions: 3 } ]` thì kết quả chứa `QS_ON_INVESTIGATOR_MESSAGE`, chứa `Câu 2`, `Tích lớn nhất` và `3 bài`, không chứa `§`.
  - `nhiều ô → mỗi ô một mục, thứ tự giữ nguyên`.
  - `danh sách rỗng → ném Error` (hàm chỉ được gọi khi có ô bị chặn; không trả chuỗi rỗng ngầm).

- [ ] **Step 2: Chạy để thấy thất bại**

Run: `pnpm --filter api exec jest src/grading/qs-investigator-guard.spec.ts`
Expected: FAIL (module chưa có).

- [ ] **Step 3: Cài `isQsOnInvestigator` và `qsOnInvestigatorMessage` trong `qs-investigator-guard.ts`**

Hàm thuần, không import `@nestjs/*` hay `typeorm` (đồng bộ với các module thuần cạnh nó). Định dạng câu: thông báo nguyên văn, một khoảng trắng, rồi `Câu bị chặn: ` + các mục `"<problemLabel> (rubric "<rubricName>", <n> bài)"` nối bằng `; `.

- [ ] **Step 4: Chạy để thấy đạt**

Run: `pnpm --filter api exec jest src/grading/qs-investigator-guard.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/grading/qs-investigator-guard.ts apps/api/src/grading/qs-investigator-guard.spec.ts
git commit -m "feat(grading): module thuần chặn rubric theo câu hỏi trên đường điều tra"
```

---

### Task 2: `startGrading` kiểm từng bài trước khi ghi dòng

**Files:**
- Modify: `apps/api/src/grading/grading-run.service.ts` (sau vòng kiểm rubric từng câu, dòng 271-284; trước khối `needsBundle`, dòng 314)
- Test: `apps/api/test/start-grading-qs-investigator-guard.e2e-spec.ts` (mới)

**Interfaces:**
- Consumes: `isQsOnInvestigator`, `qsOnInvestigatorMessage`, `BlockedCell` (Task 1); `pipelineFor` (đã import ở dòng 20); `this.rubrics.findById(id)` trả `RubricEntity` có `kind`; `routedProblems` (dòng 256-265) cần thêm cột `ordinal`, `title` vào `SELECT`.
- Produces: `startGrading` ném `BadRequestException(qsOnInvestigatorMessage(...))` trước mọi ghi; không đổi chữ ký.

- [ ] **Step 1: Viết test e2e thất bại**

Tệp mới, khuôn từ `start-grading-test-bundle-guard.e2e-spec.ts` (dùng lại `login`, `seedCollectedSubmission`, `createRubricAndClass`, `liveSessionWindow`; sao chép hàm trợ giúp, không export từ test khác). Thêm hàm `createQsRubric(token, label)` gọi `POST /rubrics` với `{ name, kind: 'qs', approaches: [{ name: 'Cách 1', steps: [{ description: 'Bước 1', maxPoints: 2 }] }] }` và khẳng định 201. Các test:
  - `QS + code cpp → 400, đúng thông báo, không tạo dòng nào`: tạo phiên một deliverable `code_project`/`cpp` ghim rubric QS, seed một bài `collected`; `start-grading` → 400; `JSON.stringify(res.body)` khớp `/Rubric theo câu hỏi chưa chấm được bằng đường điều tra/`; `SELECT COUNT(*) FROM examcollect.grading_result g JOIN examcollect.submission s ON s.id = g.submission_id WHERE s.exam_session_id = $1` bằng 0. Thông báo này phải đến **trước** thông báo thiếu gói test (phiên chưa ghim gói test, nên chứng minh thứ tự). Khẳng định thêm: thân phản hồi không chứa `undefined` hay `null` (nhãn câu hợp lệ cả khi bài không có câu ghép).
  - `QS + document → 200 queued 1` (đường đọc một lượt giữ nguyên).
  - `QS + code java → không bị chặn bởi D10`: deliverable `code_project`/`java`; `res.status` là 200 và `res.body.queued` bằng 1.
  - `QA + code cpp → không bị chặn bởi D10`: kết quả là 400 vì thiếu gói test (như `b1` hiện có) và `JSON.stringify(res.body)` **không** khớp `/Rubric theo câu hỏi/`.
  - `phiên nhiều câu trộn (câu 1 QA, câu 2 QS, cả hai cpp) → 400 và thông báo chứa "Câu 2", không chứa "Câu 1"`: dựng theo `multi-problem-p1b-grading-guard.e2e-spec.ts` (hai deliverable, hai `exam_problem` ghép `required_deliverable_id`, mỗi câu `rubric_id` riêng, `blueprint_confirmed_at` đã đặt), seed một bài mỗi deliverable.
  - `todo rỗng (mọi bài đã có dòng chấm) → không bị chặn`: seed bài, chèn sẵn `grading_result` cho nó, rubric QS + cpp; `start-grading` trả 200 với `queued: 0`.
  - `môn chấm tay (không whitelist AI) → không bị chặn`: lớp thuộc môn ngoài whitelist theo `usesAiGrading` (đọc `apps/api/src/grading/ai-grading-courses.ts` để chọn mã môn); rubric QS + cpp; 200 và `mode: 'manual'`.

- [ ] **Step 2: Chạy để thấy thất bại**

Run: `pnpm --filter api test:e2e -- start-grading-qs-investigator-guard`
Expected: FAIL ở ca 1, 5 (các ca còn lại đã đạt vì chưa có guard); kiểm stack Postgres/Redis/MinIO đã chạy (xem ghi chú e2e của dự án: bucket `examcollect-submissions` tạo tay, kill jest/nest cũ trước khi tin kết quả).

- [ ] **Step 3: Cài kiểm trong `startGrading`**

Sau khi có `todo`, `routeOf`, `rubricOf`, `deliverables` và vòng kiểm rubric từng câu, và **chỉ khi `aiMode`**: gom các bài của `todo` theo (câu, rubric) mà `pipelineFor(deliverable)` là `investigator` và `findById(rubricOf(...)).kind === 'qs'` thành `BlockedCell[]` (đếm số bài), và nếu không rỗng thì ném `BadRequestException(qsOnInvestigatorMessage(cells))`. Nhãn câu: `Câu ${ordinal}` lấy từ `routeOf(...)`; bài rơi về câu mặc định dùng nhãn `Câu mặc định`. Tái dùng kết quả `findById` đã gọi ở vòng kiểm rubric từng câu thay vì gọi lại (rubric chính đã có ở biến `rubric`). Đặt trước `needsBundle`.

- [ ] **Step 4: Chạy để thấy đạt**

Run: `pnpm --filter api test:e2e -- start-grading-qs-investigator-guard start-grading-test-bundle-guard`
Expected: PASS cả hai tệp (không phá guard gói test hiện có).

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/grading/grading-run.service.ts apps/api/test/start-grading-qs-investigator-guard.e2e-spec.ts
git commit -m "feat(grading): startGrading chặn rubric theo câu hỏi trên bài đi đường điều tra"
```

---

### Task 3: `regradeStuck` không xếp lại dòng bị chặn

**Files:**
- Modify: `apps/api/src/grading/grading-run.service.ts` (`regradeStuck`, dòng 481-565: truy vấn `stuck` cần thêm `g.pipeline` và loại rubric)
- Test: `apps/api/test/regrade-stuck-qs-guard.e2e-spec.ts` (mới)

**Interfaces:**
- Consumes: `isQsOnInvestigator`, `qsOnInvestigatorMessage`, `BlockedCell` (Task 1). Dòng `grading_result` đã có cột `pipeline` (gán lúc `startGrading`).
- Produces: `regradeStuck` ném `BadRequestException` nếu **bất kỳ** dòng treo nào bị chặn (cùng cách ứng xử "cả lượt không chạy" như `startGrading`).

- [ ] **Step 1: Viết test e2e thất bại**

Khuôn từ `grading-queue.e2e-spec.ts:260-302` (chèn trực tiếp `grading_result` ở `ai_grading`, không tua ngược dòng đã chấm). Rubric QS dựng bằng `INSERT INTO examcollect.rubric (version, teacher_id, name, kind) ... 'qs'`. Test:
  - `dòng treo pipeline investigator + rubric qs → 400 với thông báo D10, không job nào được thêm`: kiểm `queue.getJob('grade-' + submissionId)` là `undefined`.
  - `dòng treo pipeline one_shot + rubric qs → vẫn xếp lại (requeued ≥ 1)`.
  - `lẫn: một dòng bị chặn và một dòng hợp lệ → 400, cả hai không xếp lại` (không xếp lại một nửa).

- [ ] **Step 2: Chạy để thấy thất bại**

Run: `pnpm --filter api test:e2e -- regrade-stuck-qs-guard`
Expected: FAIL ca 1 và 3.

- [ ] **Step 3: Cài kiểm trong `regradeStuck`**

Mở rộng truy vấn `stuck` để chọn thêm `g.pipeline AS pipeline` và `r.kind AS rubric_kind`, `r.name AS rubric_name` qua `JOIN rubric r ON r.id = g.rubric_id_version`. Trước vòng `for (const row of stuck)`, gom ô bị chặn theo rubric (nhãn câu: không có trong truy vấn này, nên dùng `problemLabel: 'Bài treo'`; chấp nhận vì thông báo vẫn nêu tên rubric và số bài) và ném `BadRequestException`. Kiểm tra này đứng **sau** nhánh `stuck.length === 0`.

- [ ] **Step 4: Chạy để thấy đạt**

Run: `pnpm --filter api test:e2e -- regrade-stuck-qs-guard grading-queue`
Expected: PASS (ca `đối soát` hiện có vẫn xanh: rubric chèn tay ở đó là `qa`).

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/grading/grading-run.service.ts apps/api/test/regrade-stuck-qs-guard.e2e-spec.ts
git commit -m "feat(grading): regradeStuck không xếp lại dòng rubric theo câu hỏi trên đường điều tra"
```

---

### Task 4: `RegradeService` (chấm lại từng bài, ép chấm lại, hàng loạt)

**Files:**
- Modify: `apps/api/src/grading/regrade.service.ts`
- Test: `apps/api/src/grading/regrade.service.spec.ts` (ca thuần), `apps/api/test/regrade-stuck-qs-guard.e2e-spec.ts` (thêm ca e2e; cùng tệp Task 3)

**Interfaces:**
- Consumes: `isQsOnInvestigator`, `QS_ON_INVESTIGATOR_MESSAGE` (Task 1).
- Produces:
  - `REGRADE_MESSAGES.qs_on_investigator` = `QS_ON_INVESTIGATOR_MESSAGE`.
  - `RegradeRefusal` thêm biến thể `{ code: 'qs_on_investigator'; status: 400; message: string }`.
  - `RegradeRow` thêm `pipeline: GradingPipeline` và `rubricKind: 'qa' | 'qs'`; `REGRADE_ROW_SQL` chọn thêm `g.pipeline`, `r.kind AS rubric_kind` qua `JOIN examcollect.rubric r ON r.id = g.rubric_id_version`.
  - `regradeRefusal(row)` và `forceRegradeAiRefusal(row)` nhận thêm `pipeline` và `rubricKind` (tham số bắt buộc trong kiểu của tham số).

- [ ] **Step 1: Viết test thất bại**

  - Ở `regrade.service.spec.ts`: `regradeRefusal trả qs_on_investigator khi pipeline investigator + rubricKind qs`, với một dòng `flagged_for_review`, `aiTotalScore: null`, `ungradableClass: 'system'` (đáng lẽ được chấm lại); `status` là 400 và `message` bằng `REGRADE_MESSAGES.qs_on_investigator`. Cùng dòng với `rubricKind: 'qa'` hoặc `pipeline: 'one_shot'` → `null`.
  - `forceRegradeAiRefusal`: dòng `auto_approved` có `aiTotalScore` với `investigator`+`qs` → refusal `qs_on_investigator`; với `qa` → `null`.
  - Thứ tự: dòng `in_progress` + `investigator` + `qs` vẫn trả `in_progress` (trạng thái đi trước, đúng quy tắc ghi ở đầu `regradeRefusal`).
  - Ở e2e (tệp Task 3): `regradeUngradable hàng loạt: dòng qs+investigator nằm trong skipped kèm lý do, dòng qa+investigator vẫn requeued` (hai dòng `flagged_for_review`/`system` chèn tay, gọi `POST` của `regrade.controller.ts`; đọc đường dẫn route ở `apps/api/src/grading/regrade.controller.ts`).

- [ ] **Step 2: Chạy để thấy thất bại**

Run: `pnpm --filter api exec jest src/grading/regrade.service.spec.ts` và `pnpm --filter api test:e2e -- regrade-stuck-qs-guard`
Expected: FAIL.

- [ ] **Step 3: Cài**

Thêm `pipeline`/`rubricKind` vào SQL, `RegradeRow`, `toRow`; thêm kiểm vào `regradeRefusal` (sau kiểm trạng thái, trước kiểm điểm? **không**: sau toàn bộ kiểm hiện có, ngay trước `return null`, để mọi lý do khác thắng trước và thông báo D10 chỉ hiện khi bài thực sự sẽ được xếp lại) và `forceRegradeAiRefusal` (cùng vị trí). Trong `requeue` và `requeueForceAi`, thêm kiểm đầu hàm: nếu `isQsOnInvestigator(row)` thì trả `{ requeued: 0, skipped: [{ resultId: row.id, reason: REGRADE_MESSAGES.qs_on_investigator }] }` mà **không** mở transaction (đường hàng loạt đi qua `requeue`, không đi qua `regradeRefusal`).

- [ ] **Step 4: Chạy để thấy đạt**

Run: `pnpm --filter api exec jest src/grading` và `pnpm --filter api test:e2e -- regrade-stuck-qs-guard regrade-loop regrade-real-queue`
Expected: PASS; `regrade-loop` và `regrade-real-queue` hiện có không đổi kết quả.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/grading/regrade.service.ts apps/api/src/grading/regrade.service.spec.ts apps/api/test/regrade-stuck-qs-guard.e2e-spec.ts
git commit -m "feat(grading): chấm lại không xếp bài rubric theo câu hỏi vào đường điều tra"
```

---

### Task 5: Dòng chặn ở màn chuẩn bị chấm (web)

**Files:**
- Modify: `apps/web/src/lib/preflight.ts`, `apps/web/src/app/teacher/grading/_components/PreparePanel.tsx`
- Test: `apps/web/src/lib/preflight.test.ts`

**Interfaces:**
- Consumes: `isQsRubric(rubric)` từ `./qs-rubric-display` (đã import ở `preflight.ts:5`); `deliverables[].pipeline` do backend tính (đã có trong `PreflightInput`).
- Produces: `PreflightRow.key` thêm giá trị `'qs_investigator'`; một dòng `status: 'block'` khi phiên có ít nhất một `deliverable` có `pipeline === 'investigator'` mà `rubric` đã ghim là rubric theo câu hỏi; thông báo là `QS_ON_INVESTIGATOR_MESSAGE` bản web (hằng đặt trong `preflight.ts`, **cùng chữ** với backend).

**Giới hạn đã biết (ghi vào comment đầu dòng kiểm):** `PreflightInput` chỉ có rubric của câu mặc định (`session.rubricId`), không có rubric của từng câu. Kiểm ở web là **gợi ý sớm**; máy chủ (Task 2) là nơi quyết định và chặn đúng từng câu. Thêm dữ liệu từng câu vào preflight nằm ngoài phạm vi.

- [ ] **Step 1: Viết test thất bại** trong `preflight.test.ts` (dùng `PreflightInput` mẫu sẵn có ở đầu tệp):
  - `rubric theo câu hỏi + một bài code investigator → canStart false, có dòng key qs_investigator status block, reason chứa "Rubric theo câu hỏi chưa chấm được"`.
  - `rubric theo câu hỏi + chỉ bài document → không có dòng qs_investigator, canStart không bị chặn bởi nó`.
  - `rubric chung + bài code investigator → không có dòng qs_investigator`.
  - `môn chấm tay (usesAiGrading false) + rubric theo câu hỏi + investigator → không chặn`.
  - `mode review: dòng vẫn xuất hiện nhưng chữ là câu sự thật, không hướng dẫn`.

- [ ] **Step 2: Chạy để thấy thất bại**

Run: `pnpm --filter web exec vitest run src/lib/preflight.test.ts`
Expected: FAIL.

- [ ] **Step 3: Cài trong `preflightOf`**

Thêm hằng `QS_ON_INVESTIGATOR_TEXT` (nguyên văn Global Constraints) và dòng kiểm sau dòng rubric (`ceiling`). Dùng `investigators` (đã tính ở `preflight.ts:72`, đã lọc theo `aiGrading`) và `qs` (đã tính ở dòng 79). Không đổi các dòng còn lại; `canStart` và `reason` đã suy ra từ dòng `block` đầu tiên nên tự đúng. Nếu `PreparePanel.tsx` đã truyền `rubric` (dòng 62-69) thì không cần đổi; nếu `rubric.kind` chưa có ở kiểu `Rubric` thì dùng `isQsRubric` như hiện có.

- [ ] **Step 4: Chạy để thấy đạt**

Run: `pnpm --filter web exec vitest run src/lib/preflight.test.ts` rồi `pnpm --filter web exec vitest run src/app/teacher/grading` (các test màn chấm hiện có vẫn xanh), `pnpm --filter web exec eslint src/lib/preflight.ts`
Expected: PASS. Không có lỗi tsc **mới** (`pnpm --filter web exec tsc --noEmit` có nền 16 lỗi trên main; so với nền, không thêm lỗi).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/preflight.ts apps/web/src/lib/preflight.test.ts apps/web/src/app/teacher/grading/_components/PreparePanel.tsx
git commit -m "feat(web): màn chuẩn bị chấm chặn rubric theo câu hỏi trên bài đi đường điều tra"
```

---

### Task 6: Kiểm toàn bộ và ghi chú triển khai

**Files:**
- Test: không thêm tệp; chạy lại bộ liên quan.

- [ ] **Step 1: Chạy bộ test liên quan**

Run: `pnpm --filter api exec jest src/grading` · `pnpm --filter api test:e2e -- start-grading regrade grading-queue teacher-review` · `pnpm --filter web exec vitest run` · `pnpm --filter web exec eslint .` · `pnpm --filter api exec eslint src/grading`
Expected: tất cả PASS; `tsc` của web không thêm lỗi so với nền 16.

- [ ] **Step 2: Kiểm bằng tay một lượt trên stack chạy thật** (không tính là test tự động): tạo rubric theo câu hỏi, phiên C++ ghim nó, bài đã thu; màn chuẩn bị hiện dòng chặn; bấm bắt đầu qua API bị từ chối với đúng câu chữ. Ghi kết quả vào mô tả PR, không ghi vào mã.

- [ ] **Step 3: Ghi chú triển khai vào mô tả PR** (không thành task mã): job `grade-submission` đã nằm trong hàng đợi **trước** khi chốt chặn lên không bị chặn lại (chốt chặn đặt ở cửa vào, không ở worker). Trước khi triển khai, kiểm không còn dòng `ai_grading` nào có `pipeline = 'investigator'` và rubric `kind = 'qs'`: `SELECT count(*) FROM examcollect.grading_result g JOIN examcollect.rubric r ON r.id = g.rubric_id_version WHERE g.status = 'ai_grading' AND g.pipeline = 'investigator' AND r.kind = 'qs'`. Dự kiến 0 (dữ liệu DSA hiện có đều là Java, đi `one_shot`).

- [ ] **Step 4: Commit** (chỉ nếu có sửa sau kiểm; nếu không thì bỏ qua)

---

## Điểm lệch so với spec

- **Spec mục 7 nêu hai cửa (`startGrading`, `regradeStuck`); code có thêm `RegradeService`** (`regradeOne`, `regradeAiScored`, `regradeUngradable`) cùng xếp job `grade-submission`. Plan thêm Task 4 cho cả ba.
- **`regradeStuck` và `RegradeService` không có đủ ngữ cảnh câu** như `startGrading` (không join `exam_problem`). Thông báo ở hai chỗ này nêu rubric và số bài, không nêu số câu. Chấp nhận: ở đó dòng đã tồn tại từ trước và nguyên nhân là rubric.
- **Preflight ở web chỉ biết rubric của câu mặc định.** Spec yêu cầu loại rubric và ngôn ngữ **từng câu** ở client "nếu chưa có thì thêm". Plan **không** thêm: máy chủ chặn đúng từng câu và thông báo của nó hiện lên khi giảng viên bấm; mở rộng dữ liệu preflight theo câu là một thay đổi API riêng, đề xuất làm khi có phiên nhiều câu thật trộn loại rubric. Cần chủ dự án xác nhận mức này là đủ.
- **Worker không bị chặn** (job đã xếp trước khi triển khai vẫn chạy): xem Task 6 bước 3.
