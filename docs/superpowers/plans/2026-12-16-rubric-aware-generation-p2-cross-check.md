# Sinh gói test có đọc rubric — Đợt 2 (đối chiếu hai đáp án và xác nhận) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Khi sinh gói từ đề (cpp, python), một lượt model thứ hai độc lập viết chương trình vét cạn để đối chiếu output của đáp án chính trên các ca nhỏ; ca hai đáp án lệch giữ trong gói ở trạng thái "chờ xác nhận", không vào chấm cho tới khi giảng viên chọn; chọn bác đáp án chính thì độ tin cậy của đáp án mẫu hạ xuống `unverified`.

**Architecture:** Một migration cộng cột (nullable) và hai trigger; một lõi đối chiếu thuần; một phương thức provider mới cho lượt kiểm chạy song song với lượt chính; dịch vụ sinh ghi trạng thái từng ca; mọi đường chép ca giữ trạng thái; một route xác nhận cả lô tạo MỘT phiên bản mới; việc bác đáp án gắn vào băm đáp án cụ thể. Web thêm cột trạng thái, panel xác nhận, và chặn nút "Duyệt".

**Tech Stack:** NestJS 11 + TypeORM (SQL thô), Postgres (trigger plpgsql), jest, Next.js + TanStack Query + vitest, openapi-typescript (`packages/shared`).

**Spec:** `docs/superpowers/specs/2026-12-16-rubric-aware-test-generation-design.md` (§5.3 đến §5.8 đợt 2, §6). **Điều kiện bắt đầu:** đợt 1 (`2026-12-16-rubric-aware-generation-p1-read-rubric.md`) đã merge vào `main`; nhánh này cắt từ `main` sau đó. Đợt 1 đã đặt sẵn `RubricCoverageEntry` (có `notCheckedCount`), `RulerGenerateResult.rubricCoverage` và `TestBundleService.get(examSessionId, bundleId, teacherId)`.

## Global Constraints

- Trả lời, thông báo và nhãn giao diện bằng tiếng Việt, giọng của các thông báo hiện có. Dùng `python3`, không dùng `python`.
- Commit bằng danh tính git sẵn có. KHÔNG thêm `Co-Authored-By` hay bất kỳ dòng nào nhắc tới Claude; mô tả PR cũng vậy.
- Bất biến đường sinh (`2026-10-17-g2b-ruler-generate-design.md` §3, §4.6): output mong đợi chỉ là stdout của sandbox; output của lượt kiểm KHÔNG bao giờ thành `expected_output` trừ khi giảng viên chọn nó; không tự duyệt, không tự ghim; mọi cổng kiểm chặn TRƯỚC khi gọi model; lệnh sandbox nằm NGOÀI transaction.
- `grading_test_bundle` và `grading_test_case` là append-only (`guard_append_only` chặn UPDATE và DELETE trên ca; `guard_test_bundle_approve_once` chỉ cho đặt `approved_by`/`approved_at` một lần). Mọi thay đổi nội dung là phiên bản mới. Trigger ném `object_not_in_prerequisite_state`, KHÔNG được `PostgresExceptionFilter` map (thành 500): service phải kiểm trước và trả 409.
- `guard_test_run_finish_once` có DANH SÁCH TRẮNG cột được đổi khi đóng dòng chạy; cột mới ghi lúc đóng phải được thêm vào đó trong cùng migration.
- Chiều phụ thuộc module: `GradingModule` không import `exam-authoring`. Lượt gọi model và route sinh ở `exam-authoring`; route xác nhận và chặn duyệt ở `grading/test-bundle`.
- Ghi vào `grading_reference` bị khoá khi đã chấm (`assertNotGradedYet`). `ruler_trust = 'unverified'` làm mọi bài của phiên mang cờ `ruler_unverified` (`decide.ts`), đó là chủ ý.
- `GenerateQuotaService.COUNTED_FEATURES` KHÔNG thêm `ruler_check`: một lần bấm là một đơn vị hạn mức. `ai_usage.feature` là `varchar` tự do (không có CHECK), không cần đổi cột.
- Không đọc `exam_session.rubric_id`/`es.rubric_id`/`s.rubric_id` ngoài ba file được phép (`alias-read.import-scan.spec.ts` phải xanh).
- Railway tự deploy `main` mà KHÔNG chạy migration: migration của đợt này phải được áp vào DB đích TRƯỚC khi merge, nếu không đường sinh và `confirmRuler` lỗi 500. Migration chạy trên DB e2e (localhost) trước; KHÔNG chạy lên Supabase/production khi chưa được chủ đồ án đồng ý rõ ràng.
- Trước khi sửa một hàm/class/method: chạy GitNexus `impact` (tham số `repo` = `C:\Users\Admin\Main\Desktop\HKI 2026-2027\KLTN\CINE`) và báo mức rủi ro; trước mỗi commit chạy `detect_changes`. Không mở Docker Desktop: hạ tầng e2e dựng bằng Kiri (Postgres `examcollect_e2e` cổng 5443, Redis 6390, MinIO 9010; bucket `examcollect-submissions` tạo tay nếu thiếu). Trước khi tin kết quả e2e, tắt mọi tiến trình jest/nest mồ côi của các lượt trước.
- Lệnh kiểm: đơn vị `cd apps/api && npx jest <đường dẫn>`; e2e `cd apps/api && SANDBOX_REDIS_URL= SANDBOX_WORKER_REDIS_URL= npx jest --config ./test/jest-e2e.json --runInBand <tên file>` (sau `pnpm migration:run:e2e`; hai biến `SANDBOX_*_REDIS_URL` để RỖNG); web `cd apps/web && npx vitest run <đường dẫn>`. Ghi kết quả ra file rồi đọc `Tests:`; không tin mã thoát sau một pipe. `pnpm migration:run`, `pnpm migration:revert`, `migration:generate`, và mọi `node -r dotenv/config …` đọc `apps/api/.env` trỏ Supabase VÀ Redis TỪ XA: KHÔNG dùng khi chưa được chủ đồ án đồng ý. Chỉ có `migration:run:e2e` (nạp `./test/load-dotenv-test.js`, trỏ `localhost:5443/examcollect_e2e`); không có script revert cho e2e nên dùng lệnh ở Task 1 Step 5. Trước mọi lệnh migration/khởi động API, in CHỈ máy chủ, cổng và tên DB (KHÔNG in cả `DATABASE_URL`, nó chứa mật khẩu): `cd apps/api && node -r ./test/load-dotenv-test.js -e "const u=new URL(process.env.DATABASE_URL);console.log(u.hostname,u.port,u.pathname)"`, và dừng nếu kết quả không phải `localhost 5443 /examcollect_e2e` hay nếu lệnh báo lỗi (vd `.env.test` thiếu `DATABASE_URL`) (nếu `.env.test` bị mất, `data-source.ts` rơi về `apps/api/.env` trỏ Supabase).
- `pnpm check:cycles` không được thêm vòng nào.

## Quyết định của kế hoạch (spec để mở cho người xây)

- Cột ca: `cross_check` text (`not_checked` | `agreed` | `pending` | `resolved`), `check_output` text, `resolved_choice` text (`main` | `check` | `typed` | `dropped`).
- Khi lượt kiểm không chạy được (lỗi model, không biên dịch, hết ngân sách) hay không qua hiệu chuẩn bằng ví dụ: mọi ca ổn định của gói mang `not_checked` (không phải NULL), để giao diện nói "chưa đối chiếu" thay vì im lặng; gói vẫn được ghi, kèm cảnh báo.
- Mã trả lỗi của route xác nhận: thiếu, thừa, trùng, hay không phải ca chờ trong `resolutions` → 400; gói đã duyệt, phiên đã chấm, hay gói không còn ca chờ → 409; gói không thuộc phiên → 404.
- Khóa kho của mã kiểm: `grading-reference/<phiên>/check-source-<băm>.<đuôi>`, khác mẫu `source-<băm>` nên không lẫn với mã đáp án.
- **Dòng dõi gói → dòng chạy đã sinh nó (sửa một chỗ hở của spec §5.6 khi lập kế hoạch).** Spec gắn việc bác vào `source_sha256` của dòng chạy có `test_bundle_id` = gói. Nhưng `dropCase` được phép trên gói còn ca chờ và tạo phiên bản mới KHÔNG có dòng chạy nào trỏ tới, nên gói đó xác nhận xong không tìm được đáp án đã sinh ra nó; để trống thì việc bác mất âm thầm, tra theo "dòng chạy mới nhất" thì gói cũ có thể bác nhầm đáp án của lần sinh sau. Cách chốt: cột `grading_test_bundle.source_run_id` đặt lúc INSERT gói sinh (lượt sinh đã có `runId` từ `store.begin`), `dropCase` và `resolveCases` chép nó sang phiên bản mới, `create` kèm `derivedFromBundleId` để NULL (gói gốc của nó đã không còn ca chờ). Cột này vào migration của đợt 2; spec được sửa cho khớp.
- Lượt kiểm hỏng hay hiệu chuẩn hỏng KHÔNG chặn việc sinh; chỉ ngưỡng dừng (§5.4) và ví dụ lệch (như cũ) mới là 422.

## Review Focus

1. Lượt chính hỏng nhưng lượt kiểm song song đã chạy xong: token của lượt kiểm vẫn phải vào `ai_usage` (`ruler_check`) và dòng chạy (Task 5).
2. Giảng viên tải đáp án riêng (hay sinh lại) RỒI mới xác nhận một gói cũ chọn `check`: không được hạ trust của đáp án mới (băm khác) (Task 7).
3. Bác rồi bấm "xác nhận thước" nhiều lần: `confirmRuler` phải 409 chứ không trả mốc xác nhận cũ; sau khi tải đáp án riêng thì hoạt động lại (Task 7).
4. Giảng viên gõ lại đúng output của đáp án chính ở chế độ `typed`, hay gõ output có NUL/từ 65 536 ký tự trở lên: ghi là `main`, hoặc 400; không bao giờ tính là bác (Task 6).
5. Một câu UPDATE trực tiếp đặt `approved_at` cho gói còn ca chờ, hay tạo phiên bản từ gói có ca chờ rồi sửa tay ca đó: không đường nào cho ca `pending` thành ca thường ngoài route xác nhận (Task 1, 2, 6).

## File Structure

- `apps/api/src/database/migrations/<mốc-thời-gian>-RulerCrossCheck.ts` (mới); `grading-test-case.entity.ts`, `grading-test-run.entity.ts`, `grading-reference.entity.ts` (thêm cột).
- `apps/api/src/exam-authoring/ruler/ruler-crosscheck.ts` (mới, thuần) + spec; `ruler-prompt.ts`, `ruler-provider.ts`, `claude-ruler.provider.ts`, `stub-ruler.provider.ts` (thêm lượt kiểm); `ruler-generate.service.ts` (nối).
- `apps/api/src/grading/test-bundle/test-bundle.service.ts`, `test-run.store.ts`, `test-bundle.controller.ts`, `grading.module.ts` (sửa); `dto/resolve-cases.dto.ts`, `cross-check-types.ts`, `resolve-cases.ts` (thuần), `test-bundle-resolve.service.ts` (mới); `apps/api/src/grading/grading-reference.service.ts`, `grading.controller.ts` (sửa), `apps/api/src/grading/grading-reference-refute.ts` (mới: `refuteRuler` và truy vấn dòng dõi).
- Web: `apps/web/src/lib/api/test-bundle.ts`, `lib/api/grading.ts`, `hooks/useTestBundleDetail.ts` (thêm `useResolveCases`), `ResolveCasesPanel.tsx` (mới), `TestBundleList.tsx`, `TestBundleCard.tsx`, `TestBundleReview.tsx`, `ApproveBundleDialog.tsx`, `BundleActions.tsx`, `RubricCoveragePanel.tsx`, `RulerOriginNote.tsx`, `ReferenceForm.tsx` (sửa), `packages/shared/src/api/schema.d.ts` (sinh lại).

---

### Task 1: Migration và entity

**Files:**
- Create: `apps/api/src/database/migrations/<mốc>-RulerCrossCheck.ts` (mốc lớn hơn mọi migration có sẵn lúc làm và CHƯA ai dùng: `ls apps/api/src/database/migrations`; hiện cao nhất là `1791900000000`, và `main` đã có một cặp trùng mốc `1791700000000`, đừng tạo thêm)
- Modify: `grading-test-case.entity.ts`, `grading-test-run.entity.ts`, `grading-reference.entity.ts`
- Test: `apps/api/test/ruler-cross-check-schema.e2e-spec.ts` (mới)

**Interfaces:**
- Produces (DB, mọi cột mới đều nullable): `grading_test_case.cross_check`, `.check_output`, `.resolved_choice` (nullable; CHECK giá trị; `pending` ⇒ `check_output` khác null; `resolved` ⇒ `resolved_choice` khác null; `resolved_choice` chỉ có khi `resolved`); `grading_test_run.check_source_sha256 varchar(64)`, `.check_usage jsonb`; `grading_reference.ruler_refuted_sha256 varchar(64)`; `grading_test_bundle.source_run_id uuid NULL REFERENCES grading_test_run(id) ON DELETE RESTRICT` (dòng chạy đã sinh gói; chỉ ghi lúc INSERT gói do hệ thống sinh, xem Quyết định bên trên); một hàm và trigger MỚI, riêng biệt, `guard_test_bundle_no_pending_approve` / `trg_grading_test_bundle_no_pending_approve` (BEFORE UPDATE trên `grading_test_bundle`, chỉ khi `OLD.approved_at IS NULL AND NEW.approved_at IS NOT NULL`, ném `object_not_in_prerequisite_state` nếu gói còn ca `cross_check = 'pending'`); và ĐỘC LẬP với hai việc trên, trên bảng `grading_test_run`: `guard_test_run_finish_once` thay bằng bản có thêm `check_source_sha256` và `check_usage` vào danh sách trắng (cả hai vế so sánh). KHÔNG đụng `guard_test_bundle_approve_once`: bản hiện hành đã được nới ở `1789610000000-ExamProblemBackfill.ts` (cho đặt `problem_id` từ NULL), `CREATE OR REPLACE` nó sẽ làm mất phần nới đó.
- Entity: `GradingTestCaseEntity.crossCheck/checkOutput/resolvedChoice`, `GradingTestBundleEntity.sourceRunId`, `GradingTestRunEntity.checkSourceSha256/checkUsage`, `GradingReferenceEntity.rulerRefutedSha256`, đều nullable.

- [ ] **Step 1: Viết e2e thất bại** (`ruler-cross-check-schema.e2e-spec.ts`, SQL thô trên DB e2e, dựng phiên/gói bằng `seedSession` và INSERT trực tiếp):
  - "INSERT ca có `cross_check` ngoài bốn giá trị bị CHECK từ chối"; "`pending` mà `check_output` null bị từ chối"; "`resolved` mà `resolved_choice` null bị từ chối"; "`resolved_choice` đặt khi `cross_check` khác `resolved` bị từ chối"; "ca không điền ba cột vẫn INSERT được và đọc ra NULL (dữ liệu cũ không đổi)";
  - "INSERT gói với `source_run_id` trỏ tới dòng chạy không tồn tại bị FK từ chối; gói không điền `source_run_id` vẫn INSERT được";
  - "UPDATE `approved_at` trực tiếp cho gói còn một ca `pending` bị trigger từ chối (mã `55000`)"; "cùng UPDATE cho gói chỉ có ca `agreed`/`resolved`/NULL qua được"; "UPDATE `approved_at` lần hai vẫn bị `guard_test_bundle_approve_once` từ chối (không hỏng hành vi cũ)";
  - "đóng dòng chạy bằng UPDATE kèm `check_source_sha256` và `check_usage` qua được; UPDATE đổi `kind` vẫn bị từ chối (danh sách trắng không bị nới thêm)".
- [ ] **Step 2:** Chạy e2e này. Expected: FAIL (cột chưa có).
- [ ] **Step 3: Viết migration** (MỘT file cho cả đợt; `migrationsTransactionMode` của repo là `'none'` nên một lần hỏng giữa chừng để lại schema nửa vời và lần chạy lại vấp "đã tồn tại": mọi câu DDL phải lặp lại được (`ADD COLUMN IF NOT EXISTS`, `DROP TRIGGER IF EXISTS` trước `CREATE TRIGGER`, `CREATE OR REPLACE FUNCTION`, FK/CHECK thêm có kiểm `IF NOT EXISTS` qua `pg_constraint`), và áp lên DB thật bằng `typeorm migration:run -t all`; hai trigger BEFORE UPDATE trên `grading_test_bundle` không phụ thuộc thứ tự chạy: `no_pending_approve` chỉ xét khi `OLD.approved_at IS NULL`, còn `approve_once` chỉ chặn khi `OLD.approved_at` khác NULL) theo mẫu của `1789680000000-GradingTestRun.ts` (lớp `RulerCrossCheck<mốc>`, schema `examcollect`, `up`/`down`). `ALTER TABLE ... ADD COLUMN` KHÔNG kích hoạt trigger dòng nên không đụng `guard_append_only`. Hàm `guard_test_run_finish_once` viết lại bằng `CREATE OR REPLACE` với đúng thân hiện hành (đọc ở `1789680000000-GradingTestRun.ts`, dòng 51–65) cộng hai cột. `down` khôi phục thân gốc của hàm, gỡ trigger và hàm mới, gỡ các cột (ca, run, reference). Thêm cột vào ba entity.
- [ ] **Step 4:** `pnpm migration:run:e2e` rồi chạy lại e2e này. Expected: PASS. Chạy thêm `test-bundle.e2e-spec.ts` và `ruler-generate.e2e-spec.ts` (cũ). Expected: PASS.
- [ ] **Step 5: Thử `down` rồi `up`** trên DB e2e. Không có script revert cho e2e và `pnpm migration:revert` sẽ đảo migration MỚI NHẤT đã áp trên Supabase, nên KHÔNG chạy nó. Chạy đúng: `cd apps/api && node -r ts-node/register -r ./test/load-dotenv-test.js -r tsconfig-paths/register ./node_modules/typeorm/cli.js migration:revert -d src/database/data-source.ts`, sau khi chạy lệnh kiểm máy chủ/cổng/tên ở Ràng buộc chung và thấy `localhost 5443 /examcollect_e2e`. Sau revert: psql vào container Kiri kiểm các cột mới biến mất, `guard_test_run_finish_once` về thân gốc (so với `1789680000000`), và migration trước đó vẫn được ghi; rồi `pnpm migration:run:e2e` lại và chạy lại e2e Step 1. Ghi kết quả.
- [ ] **Step 6: Cập nhật `apps/api/src/database/verify-schema.ts`** (cùng quy ước cột và `triggerCheck` của các mục đang có): thêm các cột mới của bốn bảng và `triggerCheck('grading_test_bundle', 'trg_grading_test_bundle_no_pending_approve')`, vì migration phải tới Supabase trước khi merge và đây là công cụ kiểm DB đích.
- [ ] **Step 7: Commit** `feat(api): cột đối chiếu hai đáp án, trigger chặn duyệt gói còn ca chờ`.

---

### Task 2: Đường chép ca, duyệt và đọc trạng thái (`grading/test-bundle`)

**Files:**
- Modify: `apps/api/src/grading/test-bundle/test-bundle.service.ts` (`BundleCaseInput`, `insertCases`, `dropCase`, `create`, `approve`, `list`, `get`)
- Test: `apps/api/test/test-bundle-cross-check.e2e-spec.ts` (mới)

**Interfaces:**
- Consumes: cột của Task 1.
- Produces:
  ```ts
  // grading/test-bundle/cross-check-types.ts (file LÁ, không import gì ngoài kiểu; để `resolve-cases.ts` và `test-bundle.service.ts` không import vòng nhau)
  import type { CoverageState } from '../rules/rubric-coverage'   // đợt 1
  export type CaseCrossCheck = CoverageState   // cùng một bộ giá trị: không định nghĩa lại
  export type ResolvedChoice = 'main' | 'check' | 'typed' | 'dropped'
  // BundleCaseInput thêm (đều tuỳ chọn, mặc định null):
  //   crossCheck?: CaseCrossCheck | null; checkOutput?: string | null; resolvedChoice?: ResolvedChoice | null
  // createGeneratedWithin(manager, input) — input thêm: sourceRunId?: string | null  (ghi vào grading_test_bundle.source_run_id)
  ```
  `get` trả mỗi ca thêm `crossCheck`, `checkOutput`, `resolvedChoice` (null khi vắng) và gói thêm `pendingCount: number`; `list` mỗi gói thêm `pendingCount`. `TestRunService.run` trả mỗi ca của `cases` thêm `crossCheck: CaseCrossCheck | null` (lấy từ ca của gói; cột `cases` đã lưu ở `grading_test_run` KHÔNG đổi). `TestCaseDto` KHÔNG thêm trường nào (trạng thái do máy chủ quyết).

- [ ] **Step 1: Chạy `impact`** cho `insertCases`, `dropCase`, `create`, `approve`, `get`, `list` (liệt kê nơi gọi, nhất là `createGeneratedWithin`, `TestRunService`), báo mức rủi ro.
- [ ] **Step 2: Viết e2e thất bại** (dựng gói bằng `TestBundleService.createGeneratedWithin`/INSERT trực tiếp với `cross_check` đặt sẵn):
  - `insertCases`: "ghi đủ ba cột; vắng thì NULL";
  - `dropCase`: "bỏ một ca của gói có ca `pending`/`agreed`/`resolved` thì các ca còn lại giữ NGUYÊN `cross_check`, `check_output`, `resolved_choice`, và phiên bản mới giữ `source_run_id` của gói gốc";
  - `createGeneratedWithin`: "`sourceRunId` được ghi vào gói; vắng thì NULL"; "bỏ chính ca `pending` được và phiên bản mới không còn ca chờ";
  - `create` kèm `derivedFromBundleId`: "gói gốc còn ca `pending` → 409 nêu số ca và nói 'xác nhận các ca chờ trước'; không tạo phiên bản nào"; "gói gốc không có ca chờ: ca giữ nguyên `caseKey`, `input`, `expectedOutput` thì GIỮ trạng thái (`agreed`/`not_checked`/`resolved` cùng `check_output`, `resolved_choice`)"; "ca sửa `expectedOutput` hay sửa `input` có trạng thái NULL"; "ca thêm tay (khoá mới) có trạng thái NULL"; "gói tạo không kèm `derivedFromBundleId` mọi ca NULL";
  - `approve`: "gói còn ca `pending` → 409 nêu số ca, `approved_at` vẫn null"; "hết ca chờ thì duyệt qua"; "gói cũ không có cột đối chiếu duyệt như trước";
  - `get`/`list`: "trả `crossCheck`, `checkOutput`, `pendingCount` đúng";
  - `get`: "`rubricCoverage.agreedCount/pendingCount/notCheckedCount` khớp trạng thái các ca của gói (agreed và resolved cùng vào `agreedCount`)";
  - chạy thử (`TestRunService.run`, qua `TestBundleService.get`): "ca `pending` trong kết quả mang `crossCheck: 'pending'`, ca khác mang trạng thái của nó; dòng `grading_test_run.cases` đã lưu không có trường mới".
- [ ] **Step 3:** Chạy e2e. Expected: FAIL.
- [ ] **Step 4: Cài đặt.** `insertCases` thêm ba cột vào INSERT; `dropCase` (SELECT ở dòng 192–193 PHẢI thêm ba cột, và ánh xạ sang `BundleCaseInput` phải mang chúng; thiếu một nơi là mất trạng thái đối chiếu khi bỏ ca) SELECT và chép đủ ba cột của ca cùng `source_run_id` của gói (`findOwnedBundle` thêm cột này); `createGeneratedWithin` ghi `source_run_id`; `create`: khi có `derivedFromBundleId`, đọc ca gói gốc (kèm trạng thái), từ chối 409 nếu có `pending`, rồi với mỗi ca đầu vào tra theo `caseKey`: chỉ khi `input` VÀ `expectedOutput` bằng đúng chuỗi của ca gốc thì chép ba cột, ngược lại NULL; `approve` đếm ca `pending` TRƯỚC `UPDATE` và trả 409 (nằm trong transaction hiện có); `get`/`list` chọn và trả cột mới; `TestRunService.run` gắn `crossCheck` của ca gói vào từng ca của kết quả trả về (theo `caseKey`); và `get` đưa `cross_check` của từng ca vào đầu vào `computeRubricCoverage` (đợt 1 gọi nó chưa kèm `crossCheck`), nếu không `agreedCount`, `pendingCount`, `notCheckedCount` luôn bằng 0 khi mở lại gói.
- [ ] **Step 5:** Chạy lại e2e này, `test-bundle.e2e-spec.ts`, `test-bundle-harness.e2e-spec.ts`, `start-grading-test-bundle-guard.e2e-spec.ts`, `ruler-generate.e2e-spec.ts`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(api): giữ trạng thái đối chiếu qua mọi đường chép ca, chặn duyệt gói còn ca chờ`.

---

### Task 3: Lõi đối chiếu thuần

**Files:**
- Create: `apps/api/src/exam-authoring/ruler/ruler-crosscheck.ts`, `ruler-crosscheck.spec.ts`

**Interfaces:**
- Consumes: `KeptCase`, `sameOutput`, `checkExamples`, `ExampleProposal`, `ExampleMismatch`, `LARGE_INPUT_CHARS` (`ruler-core.ts`); `ExecResult` (`sandbox/contract`).
- Produces:
  ```ts
  export const CROSS_CHECK_BUDGET_MS = 30_000
  export const CROSS_CHECK_MIN_PENDING_TO_ABORT = 3
  export interface CrossCheckCandidate { key: string; input: string; mainOutput: string }
  export interface CrossCheckCase { state: 'agreed' | 'pending' | 'not_checked'; checkOutput: string | null }
  export interface CrossCheckResult { perCase: Map<string, CrossCheckCase>; agreed: number; pending: number; notChecked: number }
  export function selectCandidates(kept: KeptCase[], stable: Map<string, string>): CrossCheckCandidate[]
  export function calibrateChecker(examples: ExampleProposal[], statement: string, stdoutOf: (i: number) => string | null): { calibrated: 'yes' | 'no' | 'unknown'; checked: number; mismatches: ExampleMismatch[] }
  export function classifyCrossCheck(candidates: CrossCheckCandidate[], run: ExecResult): CrossCheckResult
  export function shouldAbort(r: CrossCheckResult): boolean
  ```
  `selectCandidates`: ca có đầu ra ổn định và `input.length < LARGE_INPUT_CHARS`. `calibrateChecker`: `yes` khi có ≥ 1 ví dụ kiểm được và không lệch; `no` khi có lệch; `unknown` khi không ví dụ nào kiểm được. `classifyCrossCheck`: theo từng ứng viên, kết quả của lượt kiểm `status` khác `ran`/`pass`, hay stdout null, có NUL, hay chạm trần 64 KiB (`STDOUT_LIMIT`) → `not_checked`; còn lại `sameOutput(mainOutput, stdout)` → `agreed`, khác → `pending` kèm `checkOutput = stdout`; ứng viên thiếu trong kết quả → `not_checked`. `shouldAbort`: `pending >= CROSS_CHECK_MIN_PENDING_TO_ABORT` VÀ `pending * 2 > agreed + pending`.

- [ ] **Step 1: Viết test thất bại** (không cần sandbox, dựng `ExecResult` giả):
  - `selectCandidates`: "ca ngắn có output ổn định là ứng viên"; "ca có `input.length` đúng bằng `LARGE_INPUT_CHARS` không phải ứng viên (ranh giới)"; "ca không có trong `stable` bị loại";
  - `classifyCrossCheck`: "khớp (chỉ khác dấu cách cuối dòng và dòng trống cuối) → `agreed`"; "khác → `pending` kèm `checkOutput`"; "timeout, crash, `output_limit` → `not_checked`, KHÔNG `pending`"; "stdout chứa NUL → `not_checked`"; "stdout null → `not_checked`"; "ứng viên vắng trong kết quả → `not_checked`"; "bộ đếm cộng đúng";
  - `calibrateChecker`: "mọi ví dụ khớp → `yes`"; "một ví dụ lệch → `no` kèm `mismatches`"; "đề không có ví dụ kiểm được (ví dụ bịa không nằm trong đề) → `unknown`, `checked` 0";
  - `shouldAbort`: "2 lệch / 2 đã đối chiếu → không dừng (dưới 3)"; "3 lệch / 5 → dừng"; "3 lệch / 6 → không dừng (đúng một nửa)"; "0 ca đối chiếu → không dừng".
- [ ] **Step 2:** `npx jest src/exam-authoring/ruler/ruler-crosscheck.spec.ts`. Expected: FAIL (module chưa có).
- [ ] **Step 3: Cài đặt** theo chữ ký; dùng lại `sameOutput` và `checkExamples` (không viết bộ so thứ hai).
- [ ] **Step 4:** Chạy lại spec. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): lõi đối chiếu hai đáp án (chọn ứng viên, hiệu chuẩn, phân loại, ngưỡng dừng)`.

---

### Task 4: Lượt kiểm trong provider

**Files:**
- Modify: `apps/api/src/exam-authoring/ruler/ruler-prompt.ts`, `ruler-provider.ts`, `claude-ruler.provider.ts`, `stub-ruler.provider.ts`
- Test: `ruler-prompt.spec.ts`, `claude-ruler.provider.spec.ts` (thêm), `ruler-output-schema.spec.ts` (thêm nếu có sẵn mẫu cho lược đồ mới)

**Interfaces:**
- Consumes: khung `RulerProviderFailure`, `AuthoringUsage` (có sẵn).
- Produces:
  ```ts
  export interface RulerCheckRequest { statement: string; language: 'cpp' | 'python' }
  export interface RulerCheckOutcome { checkAnswer: string; usage: AuthoringUsage; promptVersion: string }
  // RulerProvider thêm: proposeChecker(request: RulerCheckRequest): Promise<RulerCheckOutcome>
  export function buildCheckerPrompt(input: { statement: string; language: 'cpp' | 'python' }): string
  export function parseCheckerResponse(text: string): string   // ném khi thiếu `checkAnswer` hay rỗng
  ```
  Khuôn lượt kiểm KHÔNG nhận đáp án chính, ca hay nhóm; đòi chương trình đơn giản nhất, hiển nhiên đúng (vét cạn), hiệu năng không quan trọng với input nhỏ, đọc stdin ghi stdout; đầu ra JSON một trường `checkAnswer`. Hằng số khuôn lượt kiểm và lược đồ của nó được băm vào `computeRulerPromptVersion` (`RULER_PROMPT_VERSION` đổi). `promptVersion` của lượt kiểm là `RULER_PROMPT_VERSION`. Stub ném `RulerProviderFailure` 503 như `propose`.

- [ ] **Step 1: Viết test thất bại:**
  - prompt: "khuôn lượt kiểm chứa đề và ngôn ngữ, KHÔNG chứa chữ nào của `{{TEACHER_ANSWER}}`, khối `<dap_an_giang_vien>` hay `<nhom_theo_rubric>`"; "đề chứa `{{LANGUAGE}}` giữ nguyên văn (một lượt thay thế)"; "`RULER_PROMPT_VERSION` khác giá trị trước khi thêm khuôn lượt kiểm" (so với hằng số băm ghi từ trước khi sửa) và "đổi một chữ của khuôn lượt kiểm đổi phiên bản";
  - parse: "JSON hợp lệ trả đúng mã"; "thiếu `checkAnswer`, rỗng, không phải chuỗi → ném"; "được bọc trong rào mã ```json vẫn đọc được nếu `parseRulerResponse` cũng chấp nhận (cùng cách xử lý)";
  - provider Claude: "`proposeChecker` gọi model đúng một lần với khuôn lượt kiểm, trả `usage` và `promptVersion`" (cùng khung giả SDK với test `propose`); "lỗi sau khi có response (từ chối, hết trần, JSON hỏng) ném `RulerProviderFailure` KÈM `usage`".
- [ ] **Step 2:** Chạy `npx jest src/exam-authoring/ruler`. Expected: các test mới FAIL.
- [ ] **Step 3: Cài đặt** `buildCheckerPrompt`, `parseCheckerResponse`, `proposeChecker` ở Claude provider (theo khuôn `propose`, trần token nhỏ hơn vì chỉ một chương trình), stub, và hằng số vào `computeRulerPromptVersion`. Thêm `proposeChecker` vào MỌI bản giả của `RulerProvider` trong test có sẵn (mặc định ném `RulerProviderFailure(ServiceUnavailableException, null)`); tìm bằng `grep -rln "RULER_PROVIDER\|RulerProvider" apps/api/src apps/api/test` (ít nhất `ruler-generate.e2e-spec.ts` và `claude-ruler.provider.spec.ts`).
- [ ] **Step 4:** Chạy lại `npx jest src/exam-authoring` và `tsc --noEmit` ở `apps/api`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): lượt model kiểm độc lập (khuôn prompt, parse, provider)`.

---

### Task 5: Nối đối chiếu vào dịch vụ sinh

**Files:**
- Modify: `apps/api/src/exam-authoring/ruler-generate.service.ts`, `apps/api/src/grading/test-bundle/test-run.store.ts` (`FinishRun`, `finish`)
- Test: `apps/api/test/ruler-generate.e2e-spec.ts` (thêm `describe('đối chiếu hai đáp án (đợt 2)')`), `apps/api/src/grading/test-bundle/test-run.store.spec.ts` nếu đã có (thêm)

**Interfaces:**
- Consumes: Task 1 (cột), Task 2 (`BundleCaseInput.crossCheck/checkOutput`), Task 3 (lõi), Task 4 (`proposeChecker`); `recordUsage` (hiện CỨNG `feature: 'ruler_generate'`; CẦN THÊM tham số `feature`, mặc định `'ruler_generate'`, để lượt kiểm ghi `'ruler_check'`).
- Produces:
  ```ts
  // FinishRun thêm:
  check?: { sourceSha256: string | null; usage: { promptVersion: string; modelUsed: string; tokensIn: number; tokensOut: number; costUsd: number | null } | null }
  // RulerGenerateResult thêm (chỉ khi mode='statement' và ngôn ngữ cpp/python):
  crossCheck?: { status: 'done' | 'skipped'; agreed: number; pending: number; notChecked: number }
  ```
  `TestRunStore.finish` ghi `check_source_sha256 = COALESCE($, ...)` và `check_usage`. `rubricCoverage` (đợt 1) tính từ ca với `crossCheck` thật: `agreedCount` = `agreed`+`resolved`, `pendingCount`, `notCheckedCount`.

- [ ] **Step 1: Chạy `impact`** cho `RulerGenerateService.produce`, `generate`, `TestRunStore.finish`; báo mức rủi ro.
- [ ] **Step 2: Viết e2e thất bại** (khung có sẵn: provider giả có kịch bản, `reverseSandbox`; thêm kịch bản cho `proposeChecker` và cho `sandbox.exec` của job kiểm — nhận ra job kiểm bằng mã nguồn nó chạy):
  - "hai lượt gọi model bắt đầu song song", đối xứng: `propose` giả chỉ resolve SAU khi `proposeChecker` giả đã được gọi, VÀ `proposeChecker` giả chỉ resolve SAU khi `propose` giả đã được gọi (hai cờ chia sẻ); chạy nối tiếp theo thứ tự nào thì test cũng treo và hết thời gian, nên không cần đo giờ;
  - "ca nhỏ hai đáp án khớp → `agreed`; ca lệch → `pending` với `expected_output` là output đáp án CHÍNH và `check_output` là output của lượt kiểm; ca dài (≥ 1000 ký tự) → `not_checked`; ca bị bỏ tự động → NULL";
  - "lượt kiểm hỏng (provider ném, kể cả kèm `usage`): gói vẫn được ghi, mọi ca ổn định `not_checked`, `warnings` có 'chưa đối chiếu được', `crossCheck.status = 'skipped'`; `ai_usage` có dòng `ruler_check` khi có `usage`";
  - "lượt CHÍNH hỏng nhưng lượt kiểm đã xong: `ai_usage` vẫn có dòng `ruler_check` với token đã tiêu và dòng chạy kết thúc `aborted` mang `check_usage`", ở BA nhánh hỏng của lượt chính: (a) `RulerProviderFailure` kèm `usage`, (b) `RulerProviderFailure` KHÔNG kèm `usage`, (c) lỗi không phải `RulerProviderFailure` (cái `generate` bắt ở ngoài rồi đóng `aborted`); cả ba đều phải giữ `check_usage` và dòng `ai_usage` `ruler_check`;
  - "`check_source_sha256` chỉ được ghi khi mã kiểm ĐÃ lên kho: các nhánh dừng sớm (trước lúc đưa mã lên) đóng dòng chạy với `check_usage` nhưng `check_source_sha256` null";
  - "lượt kiểm không tái tạo ví dụ của đề (hiệu chuẩn `no`): bỏ đối chiếu, mọi ca `not_checked`, cảnh báo, KHÔNG ca `pending`, KHÔNG 422";
  - "đề không có ví dụ kiểm được (`unknown`): vẫn đối chiếu, có cảnh báo 'chưa hiệu chuẩn được'";
  - "job kiểm timeout/crash/không biên dịch/`unavailable`: `not_checked` hay bỏ đối chiếu, không 500";
  - "lệch quá ngưỡng (3 lệch trên 5 ca) → 422 kèm tối đa 5 mẫu cắt ngắn, không ghi gói, dòng chạy `fail`";
  - "Java và chế độ `answer`: `proposeChecker` KHÔNG được gọi, ca NULL, không có `crossCheck` trong kết quả, không có cảnh báo đối chiếu";
  - "dòng chạy có `check_source_sha256` (băm mã kiểm) và `check_usage`; mã kiểm có trên kho ở khoá `check-source-<băm>`; output của lượt kiểm KHÔNG xuất hiện ở `expected_output` của ca nào";
  - "`ruler_check` không tính vào hạn mức": dựng `GenerateQuotaService` với `dailyLimit: 2` qua `GENERATE_QUOTA_OPTIONS`, sinh MỘT lần thành công (ghi cả `ruler_generate` lẫn `ruler_check`), rồi `assertWithin` vẫn qua (không gọi hàm riêng tư hay `COUNTED_FEATURES` không xuất);
  - "`rubricCoverage.agreedCount/pendingCount/notCheckedCount` khớp trạng thái ca";
  - "ví dụ trong đề lệch đáp án chính vẫn là 422 như cũ";
  - "gói sinh ra có `source_run_id` bằng `runId` của lượt sinh".
- [ ] **Step 3:** Chạy e2e. Expected: các test mới FAIL.
- [ ] **Step 4: Cài đặt.** Giữ `ruler-generate.service.ts` dưới 500 dòng (CLAUDE.md): đặt phần lượt kiểm vào file mới `exam-authoring/ruler/cross-check-run.ts` (chạy job kiểm, hiệu chuẩn, phân loại, dựng trạng thái ca; nhận `sandbox`, `language`, mã kiểm, đề, ví dụ, ứng viên; không đụng DB) và để `produce` chỉ điều phối. Biến `check` (usage, băm) do `generate` giữ ở phạm vi ngoài `produce` (một đối tượng đổi được truyền xuống) để cái `catch` ở `generate` ghi được `check_usage` khi `produce` ném lỗi không phải `RulerProviderFailure`; mọi chỗ đóng `aborted` dùng MỘT hàm `closeAborted(runId, usage, check)`. Đầu `produce`: `Promise.allSettled` hai lời gọi (lượt kiểm chỉ khi `mode === 'statement'` và `language` là cpp/python); xử lý kết quả lượt chính như hiện tại, NHƯNG ghi `usage` lượt kiểm vào `ai_usage` (feature `ruler_check`) và vào biến `check` cho mọi nhánh, kể cả khi lượt chính hỏng (ghi trước khi ném). `close` gộp `check` vào `FinishRun` như `usage`. Sau khi có `stable` và kiểm ví dụ chính: nếu có mã kiểm, chạy MỘT lần `buildExecRequest(language, checkCode, cases, CROSS_CHECK_BUDGET_MS)` qua một hàm `execCheck` MỚI (viết theo khuôn `execOrStop`, nhưng mọi lỗi chỉ làm bỏ đối chiếu), với `cases: RunnableCase[]` gồm ứng viên ánh xạ `{ name: c.key, group: null, input: c.input, expected: null }` (stdout được bắt về, sandbox không so) và ví dụ kiểm được ánh xạ `{ name: `${EXAMPLE_PREFIX}${i}`, group: null, input: example.input, expected: null }` (cùng quy ước tên `ex.N` của job chính); `stdoutOf(i)` đưa vào `calibrateChecker` là `run.cases.find((c) => c.name === `${EXAMPLE_PREFIX}${i}`)` có `status` `ran`/`pass` thì trả `stdout`, ngược lại `null` (không dùng `execOrStop`: nó dừng cả lượt sinh); `calibrateChecker` → `no` thì bỏ; `classifyCrossCheck`; `shouldAbort` → `stop('fail', 422 ...)`. Dựng `BundleCaseInput.crossCheck/checkOutput` cho ca ổn định (ca lớn và mọi ca khi bỏ đối chiếu = `not_checked`; ca bị bỏ = NULL); mã kiểm lên kho TRƯỚC transaction (như `putGeneratedSource`, khoá `check-source-<băm>.<đuôi>`); truyền `sourceRunId: runId` cho `createGeneratedWithin`; `crossCheck` vào kết quả; cảnh báo cho các nhánh bỏ/hiệu chuẩn chưa đủ. `TestRunStore.finish` thêm hai cột.
- [ ] **Step 5:** Chạy lại TOÀN BỘ `ruler-generate.e2e-spec.ts` (test cũ có thể cần chỉnh khi chúng khẳng định `warnings` nguyên văn: chỉnh tối thiểu, ghi lý do vào commit), `npx jest src/exam-authoring src/grading/test-bundle`, và `tsc --noEmit`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(api): sinh gói test đối chiếu hai đáp án, ca lệch ở trạng thái chờ xác nhận`.

---

### Task 6: Route xác nhận các ca chờ

**Files:**
- Create: `apps/api/src/grading/test-bundle/dto/resolve-cases.dto.ts`, `apps/api/src/grading/test-bundle/cross-check-types.ts` (kiểu lá của Task 2), `apps/api/src/grading/test-bundle/resolve-cases.ts` (+ `resolve-cases.spec.ts`), và `test-bundle-resolve.service.ts` chứa `resolveCases` (inject `DataSource` và `TestBundleService`; việc hạ trust gọi hàm tự do `refuteRuler` của Task 7, không cần inject `GradingReferenceService`) để `test-bundle.service.ts` không vượt 500 dòng; controller gọi service mới
- Modify: `test-bundle.controller.ts`, `grading.module.ts` (đăng ký service mới), và `test-bundle.service.ts` (xuất `insertCases`, `nextVersion`, `findOwnedBundle` — hiện riêng tư — mà service mới dùng lại; `get` đã công khai)
- Test: `apps/api/test/test-bundle-resolve-cases.e2e-spec.ts` (mới)

**Interfaces:**
- Consumes: Task 2 (cột, `insertCases`), `isGradingLocked(m, sessionId)` và `GRADING_LOCKED_MESSAGE` (`grading/grading-lock.ts`), `normalizeLines` (`sandbox-worker/comparators`, cùng nguồn mà `sameOutput` của `ruler-core.ts` dùng). `grading` không import được `exam-authoring`, nên `resolve-cases.ts` tự viết `sameOutput` hai dòng trên `normalizeLines` và có một test khẳng định nó cho kết quả giống `ruler-core.sameOutput` trên cùng các cặp (khác dấu cách cuối dòng, CRLF, dòng trống cuối, khác thật).
- Produces:
  ```ts
  // dto: { resolutions: { caseKey: string; choice: 'main' | 'check' | 'typed' | 'drop'; output?: string }[] }  (ArrayMinSize(1), choice IsIn, output tối đa `MAX_TYPED_OUTPUT_CHARS` = 65 535 ký tự; hằng số này đặt trong `cross-check-types.ts` — file lá không import gì, để DTO và `planResolutions` cùng đọc mà không vòng — và vì `grading` không import được `exam-authoring` (nơi có `STDOUT_LIMIT` = 65 536 ở `ruler-core.ts`), `resolve-cases.spec.ts` có một test khẳng định `MAX_TYPED_OUTPUT_CHARS + 1 === STDOUT_LIMIT`, cùng khuôn với test `sameOutput` bên dưới)
  export function planResolutions(
    pending: { caseKey: string; expectedOutput: string; checkOutput: string }[],
    resolutions: { caseKey: string; choice: 'main' | 'check' | 'typed' | 'drop'; output?: string }[],
  ): { byKey: Map<string, { expectedOutput: string; resolvedChoice: ResolvedChoice; dropped: boolean }>; refuted: boolean }
  // TestBundleResolveService.resolveCases(session: ExamSessionEntity, bundleId: string, teacherId: string, dto: ResolveCasesDto): Promise<{ id: string; version: number; refuted: boolean; trustChanged: boolean; note: string | null }>   (file `test-bundle-resolve.service.ts`; controller truyền `session` đã qua `findEntityForOwner`; service mới inject `DataSource` và `TestBundleService`, và import hàm tự do `refuteRuler` từ `../grading-reference-refute` — hàm đó chỉ nhận `EntityManager`, nên không tạo vòng với `GradingReferenceService`)
  ```
  `planResolutions` (không I/O; ném `BadRequestException` như phần còn lại của module) ném khi thiếu/thừa/trùng/không-phải-ca-chờ; `typed` có NUL hay từ 65 536 ký tự trở lên → 400; `typed` không có `output` → 400; `typed` mà `sameOutput` bằng output chính → ghi `main`, bằng output kiểm → ghi `check`, và `expectedOutput` lưu là output CHÍNH hay output KIỂM đã có (chữ thô người gõ không được lưu); `drop` đặt `auto_dropped_reason` = 'Giảng viên bỏ ca này khi xác nhận' (giao diện hiện đúng chữ này, không phải 'hệ thống đã bỏ'); `refuted` = có ít nhất một lựa chọn cuối cùng là `check` hoặc `typed`. Route `POST exam-sessions/:id/test-bundles/:bundleId/resolve-cases`, `@Roles('teacher')`, `@HttpCode(201)`, qua `findEntityForOwner`. `resolveCases` gọi việc hạ trust của Task 7 (hàm tự do `refuteRuler(m, session, bundleId)`) trong CÙNG transaction.

- [ ] **Step 1: Viết test đơn vị thất bại** cho `planResolutions` (các nhánh ở trên, mỗi nhánh một test, gồm "`typed` có ký tự NUL → 400" và "`typed` từ 65 536 ký tự trở lên (cùng ngưỡng `STDOUT_LIMIT`) → 400, còn 65 535 ký tự thì qua"; thêm "`drop` không làm `refuted`", "toàn `main` không làm `refuted`", "`typed` trùng output chính không làm `refuted`", "`typed` trùng output kiểm vẫn là `check` nên làm `refuted`").
- [ ] **Step 2:** `npx jest src/grading/test-bundle/resolve-cases.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Cài đặt `planResolutions`.** Chạy lại. Expected: PASS.
- [ ] **Step 4: Viết e2e thất bại** (`test-bundle-resolve-cases.e2e-spec.ts`; gói dựng bằng `createGeneratedWithin` với ca `pending`):
  - "xác nhận đủ ca chờ tạo ĐÚNG MỘT phiên bản mới (`version` + 1), phiên bản cũ nguyên vẹn (ca vẫn `pending`)";
  - "mỗi lựa chọn: `main` giữ output chính, `check` lấy `check_output`, `typed` lấy chữ gõ, `drop` giữ ca với `auto_dropped_reason`; ca `pending` thành `resolved` với `resolved_choice` đúng; ca khác giữ nguyên trạng thái; `problem_id`, `harness`, `origin` giữ nguyên";
  - "thiếu một ca chờ → 400 và KHÔNG tạo phiên bản"; "trùng `caseKey` → 400"; "`caseKey` không phải ca chờ → 400"; "`typed` thiếu `output`, có NUL, hay từ 65 536 ký tự trở lên → 400 và không tạo phiên bản"; "phiên bản mới giữ `source_run_id` của gói đang xác nhận";
  - "gói đã duyệt → 409"; "phiên đã bắt đầu chấm → 409 (`isGradingLocked` trong transaction)"; "phiên đã có một `grading_result` mang điểm (chèn thẳng bằng SQL) → `resolveCases` 409 với `GRADING_LOCKED_MESSAGE` và KHÔNG tạo phiên bản" (test tất định: nó chứng minh nhánh khoá chạy; việc kiểm nằm TRONG transaction là do cấu trúc mã, xem Step 6, không dựng thế tranh chấp thời gian trong test); "gói không còn ca chờ → 409"; "gói của phiên khác hay giảng viên khác → 404/403 như các route cùng nhóm";
  - "sau khi xác nhận hết, `approve` bản mới qua; `approve` bản cũ vẫn 409";
  - "xác nhận làm hết ca còn chấm được (mọi ca chờ chọn `drop` và gói không còn ca nào chấm được) → 409 như luật `dropCase`, không tạo phiên bản".
- [ ] **Step 5:** Chạy e2e. Expected: FAIL.
- [ ] **Step 6: Cài đặt `resolveCases` và route.** Kiểm trước (đã duyệt, còn ca chờ) rồi một transaction: khoá giảng viên qua `assertBundleRouteAllowed` như `dropCase`, rồi NGAY TRONG transaction `if (await isGradingLocked(m, session.id)) throw new ConflictException(GRADING_LOCKED_MESSAGE)` (CHỈ kiểm ở đây, không kiểm thêm ở ngoài: kiểm ngoài transaction để hở một khoảng giữa lúc kiểm và lúc ghi, trong khi chấm có thể bắt đầu), sau `planResolutions` nếu mọi ca chấm được còn lại đều bị `drop` (gói mới không còn ca nào chấm được) thì ném `ConflictException` như luật của `dropCase` và không INSERT gì, `nextVersion`, INSERT gói mới (cùng khuôn `dropCase`, chép cả `source_run_id`), `insertCases` với ba cột theo `planResolutions`. Phần hạ trust để Task 7 nối (ở task này, `refuted` chỉ được trả về; thêm test nối ở Task 7).
- [ ] **Step 7:** Chạy lại e2e và các e2e gói test có sẵn. Expected: PASS.
- [ ] **Step 8: Commit** `feat(api): route xác nhận các ca chờ, một phiên bản mới cho cả lô`.

---

### Task 7: Bác đáp án gắn vào băm

**Files:**
- Modify: `apps/api/src/grading/grading-reference.service.ts` (`confirmRuler`, `writeSourceRow`, `upsert` — đường PUT lưu đáp án, người ghi `ruler_trust` thứ ba —, `readiness` — thêm `refuted`); tạo `apps/api/src/grading/grading-reference-refute.ts` chứa `refuteRuler` và truy vấn dòng dõi (service đã 703 dòng nên không thêm vào đó), `apps/api/src/grading/test-bundle/test-bundle-resolve.service.ts` (`resolveCases` gọi `refuteRuler`), `apps/api/src/grading/grading.controller.ts` (chỉ nếu mã lỗi cần map)
- Test: `apps/api/test/ruler-refute.e2e-spec.ts` (mới); đọc trước `multi-problem-p1b-ruler-confirm.e2e-spec.ts` và `ruler-trust-flag.e2e-spec.ts` để không phá luật tham chiếu theo câu

**Interfaces:**
- Consumes: `planResolutions().refuted` (Task 6), `grading_test_run.source_sha256` của dòng sinh gói, `grading_reference.model_answer_source_sha256`.
- Produces: `refuteRuler(m: EntityManager, session: ExamSessionEntity, bundleId: string): Promise<{ trustChanged: boolean; note: string | null }>` (hàm tự do trong `grading-reference-refute.ts`; thêm một hàm mỏng `GradingReferenceService.refuteRuler` chỉ khi có nơi khác cần gọi): trong transaction của người gọi, chỉ khi `model_answer_origin = 'generated'` VÀ `model_answer_source_sha256` hiện hành BẰNG `source_sha256` của dòng chạy mà `grading_test_bundle.source_run_id` của gói đang xác nhận trỏ tới (`SELECT r.source_sha256 FROM grading_test_bundle b JOIN grading_test_run r ON r.id = b.source_run_id WHERE b.id = $gói`) thì đặt `ruler_trust = 'unverified'`, `model_answer_unverified = true`, xoá `ruler_confirmed_by`/`ruler_confirmed_at`, ghi `ruler_refuted_sha256` = băm đó; khác băm, hay gói không có `source_run_id` (gói không do hệ thống sinh) → không đổi gì, `note` = "đáp án mẫu hiện tại không phải đáp án đã sinh gói này". `confirmRuler`: 409 khi `ruler_refuted_sha256` bằng `model_answer_source_sha256` hiện hành (nói cách gỡ: tải đáp án của chính mình, hay sinh lại); câu UPDATE xác nhận tự mang điều kiện `(ruler_refuted_sha256 IS NULL OR ruler_refuted_sha256 IS DISTINCT FROM model_answer_source_sha256)` (viết đúng như vậy: `NULL IS DISTINCT FROM NULL` là FALSE, nên so thẳng hai cột sẽ 409 oan một đáp án chưa từng bác và chưa có băm, vd đáp án chỉ có ghi chú hay khoá lưu trữ) và 0 hàng bị đổi thì ném cùng 409 đó (kiểm riêng rồi ghi riêng để hở cho một lần bác chen vào giữa). `writeSourceRow`: đặt `ruler_refuted_sha256 = null`. `upsert`: trong khi `ruler_refuted_sha256` bằng băm đáp án hiện hành và lượt PUT không gửi đáp án mới, GIỮ `unverified` bất kể cờ `modelAnswerUnverified` trong DTO (nếu không một PUT `modelAnswerUnverified:false` đưa trust về `teacher`, gỡ việc bác bằng một cú bấm); khi lượt PUT đổi băm đáp án thì đặt `ruler_refuted_sha256 = null`. `readiness().sources.modelAnswer` thêm `refuted: boolean` (`ruler_refuted_sha256` khác null và bằng băm hiện hành).

- [ ] **Step 1: Chạy `impact`** cho `confirmRuler` và `writeSourceRow` (nơi gọi: `confirmAnswerSource`, `writeGeneratedSource`, đường lưu đáp án, đường chọn lại đề), báo mức rủi ro.
- [ ] **Step 2: Viết e2e thất bại** (dựng: phiên, gói sinh qua `createGeneratedWithin` + dòng `grading_test_run` `generate_statement` `pass` mang `source_sha256` + `grading_reference` có `model_answer_source_sha256` bằng băm đó, `ruler_trust = 'verified'` và một lần `confirmRuler` đã gọi):
  - "xác nhận lô có `check` → trust `unverified`, `model_answer_unverified` true, `ruler_confirmed_*` null, `ruler_refuted_sha256` = băm; lô toàn `main` hay `drop` → trust KHÔNG đổi";
  - "sau khi bác, `confirmRuler` → 409 (không trả mốc cũ); gọi hai lần vẫn 409";
  - "`confirmRuler` trên đáp án CHƯA từng bị bác, kể cả đáp án chỉ có ghi chú/khoá lưu trữ nên `model_answer_source_sha256` là NULL (cả hai cột NULL) → 200, không 409 oan";
  - "giảng viên tải đáp án riêng (`confirmAnswerSource`) → `ruler_refuted_sha256` null, trust theo đường đó, `confirmRuler` hoạt động lại";
  - "sinh lại bằng `generate-from-statement` (băm mới) → `ruler_refuted_sha256` null và trust theo kết quả kiểm ví dụ mới";
  - "đáp án hiện hành đã đổi sang băm khác rồi mới xác nhận một gói cũ chọn `check`: trust của đáp án MỚI không đổi, phản hồi mang `note`, các ca vẫn được xác nhận";
  - "phiên bản do `dropCase` chép từ gói sinh (còn ca chờ) vẫn tìm đúng đáp án đã sinh qua `source_run_id`: chọn `check` thì bác đúng băm";
  - "gói sinh ở lần A, rồi sinh lại lần B (băm đáp án hiện hành là của B): xác nhận gói A chọn `check` KHÔNG đổi trust của đáp án B";
  - "PUT lưu đáp án với `modelAnswerUnverified:false` và không gửi đáp án mới, sau khi bác: trust vẫn `unverified`; PUT kèm đáp án mới: `ruler_refuted_sha256` null";
  - "`readiness()` báo `sources.modelAnswer.refuted = true` sau bác và `false` sau khi tải đáp án riêng";
  - "đáp án hiện hành do giảng viên tải (origin `teacher`) có cùng băm với mã đã sinh: KHÔNG bị bác";
  - "phiên đã chấm → `resolveCases` 409, trust không đổi";
  - "bác rồi xác nhận lại nhiều lần: không để lại `ruler_confirmed_at` cũ";
  - "`ruler_trust = 'unverified'` sau bác làm `decide` gắn cờ `ruler_unverified` cho bài của phiên" (dùng cách `ruler-trust-flag.e2e-spec.ts` đã dùng).
- [ ] **Step 3:** Chạy e2e. Expected: FAIL.
- [ ] **Step 4: Cài đặt** `refuteRuler` (đọc dòng dõi qua `source_run_id`), sửa `confirmRuler` và `writeSourceRow`, và nối `resolveCases` (cùng transaction, sau khi `planResolutions` báo `refuted` và sau `isGradingLocked` ở Task 6; `refuteRuler` nhận `session` từ người gọi).
- [ ] **Step 5:** Chạy lại e2e này, `multi-problem-p1b-ruler-confirm`, `multi-problem-p1b-ruler`, `ruler-trust-flag`, `test-bundle-resolve-cases` và `ruler-generate` e2e. Expected: PASS.
- [ ] **Step 6: Commit** `feat(api): bác đáp án mẫu gắn vào băm khi giảng viên chọn đáp án kiểm hoặc tự nhập`.

---

### Task 8: Sinh lại OpenAPI và hàm gọi ở web

**Files:**
- Modify: `packages/shared/src/api/schema.d.ts` (sinh), `apps/web/src/lib/api/test-bundle.ts`, `apps/web/src/lib/api/grading.ts` (kiểu `GradingReadiness`: `sources.modelAnswer` thêm `refuted: boolean`, cạnh `unverified` ở dòng 128; chỉ là kiểu, nên `tsc` là bước kiểm, không có file test riêng), `apps/web/src/hooks/useTestBundleDetail.ts` (thêm `useResolveCases(examSessionId)` cạnh `useDropTestBundleCase`: cùng tác dụng "tạo phiên bản mới", cùng khoá `['exam-sessions', id, 'test-bundles']`; thêm `invalidateQueries` cho `readinessQueryKey(examSessionId)` của `hooks/useGrading.ts` vì trust của đáp án mẫu có thể đổi)
- Test: `apps/web/src/lib/api/test-bundle.test.ts` (đã có), và `apps/web/src/hooks/useTestBundleDetail.test.tsx` (mới, theo khuôn một test hook có sẵn trong `hooks/`)

**Interfaces:**
- Produces:
  ```ts
  export type CaseCrossCheck = 'not_checked' | 'agreed' | 'pending' | 'resolved'
  // TestBundleCase thêm: crossCheck: CaseCrossCheck | null; checkOutput: string | null; resolvedChoice: 'main'|'check'|'typed'|'dropped' | null
  // TestBundleDetail thêm: pendingCount: number;  TestBundleSummary thêm: pendingCount: number
  // GenerateResult thêm: crossCheck?: { status: 'done' | 'skipped'; agreed: number; pending: number; notChecked: number }
  // RunCaseResult thêm: crossCheck?: CaseCrossCheck | null
  // readiness (sources.modelAnswer) thêm: refuted: boolean
  export interface ResolveCaseInput { caseKey: string; choice: 'main' | 'check' | 'typed' | 'drop'; output?: string }
  export interface ResolveCasesResult { id: string; version: number; refuted: boolean; trustChanged: boolean; note: string | null }
  export async function resolveCases(examSessionId: string, bundleId: string, resolutions: ResolveCaseInput[]): Promise<ResolveCasesResult>
  ```

- [ ] **Step 1: Sinh lại client.** `cd apps/api && pnpm build`, dựng hạ tầng e2e bằng Kiri và `pnpm migration:run:e2e`, kiểm máy chủ/cổng/tên như Ràng buộc chung, kiểm cổng 4000 trống (`generate-api-client.mjs` đọc `http://localhost:4000/api-docs-json`; một API khác đang nghe ở đó sẽ cho tài liệu cũ), rồi chạy `SANDBOX_REDIS_URL= SANDBOX_WORKER_REDIS_URL= node -r ./test/load-dotenv-test.js dist/src/main.js` (nền, ghi id tiến trình; KHÔNG `-r dotenv/config`: nó nạp `apps/api/.env` trỏ Supabase và Redis thật, và API khởi động sẽ đăng ký worker trên hàng đợi thật), chờ `/api-docs-json` có `resolve-cases`, `cd packages/shared && pnpm generate:api-client`, rồi dừng ĐÚNG tiến trình đã chạy. Mở `git diff --stat packages/shared` kiểm chỉ có thay đổi liên quan đợt này.
- [ ] **Step 2: Viết test thất bại** cho `resolveCases` (gọi đúng đường dẫn và thân, ném `Error` tiếng Việt khi 409/400 theo `apiStatusFailure`) và hook (làm mới `getTestBundle`, `listTestBundles`, và các truy vấn độ tin cậy của đáp án mẫu khi thành công).
- [ ] **Step 3:** `npx vitest run src/lib/api/test-bundle.test.ts src/hooks/useTestBundleDetail.test.tsx` (file thứ hai tạo mới theo khuôn một test hook có sẵn trong `hooks/`). Expected: FAIL.
- [ ] **Step 4: Cài đặt** kiểu, hàm, hook theo khuôn các hàm có sẵn trong `test-bundle.ts` (ép kiểu `as unknown as` như các hàm khác).
- [ ] **Step 5:** Chạy lại; `cd apps/web && npx tsc --noEmit`. Expected: PASS và không lỗi kiểu mới.
- [ ] **Step 6: Commit** `feat(web): hàm gọi và kiểu dữ liệu cho đối chiếu hai đáp án`.

---

### Task 9: Web — cột trạng thái, panel xác nhận, chặn duyệt, ghi chú độ tin cậy

**Files:**
- Create: `apps/web/src/app/teacher/grading/_components/ResolveCasesPanel.tsx`, `ResolveCasesPanel.test.tsx`
- Modify: `TestBundleList.tsx`, `ApproveBundleDialog.tsx`, `BundleActions.tsx`, `RubricCoveragePanel.tsx`, `RulerOriginNote.tsx`, `ReferenceForm.tsx`, `TestBundleCard.tsx`, `TestBundleReview.tsx` và test của chúng

**Interfaces:**
- Consumes: Task 8. Không gọi API trực tiếp trong thân component; đi qua hook. `RulerOriginNote({ sessionId })` hiện chỉ đọc `useExamSessionDetail` và `useTestBundles`; nó thêm `useGradingReadiness(sessionId)` (hook có sẵn ở `hooks/useGrading.ts`) để đọc `sources.modelAnswer.refuted`, và dùng `useTestBundleDetail` của gói đang ghim để biết ca nào đã bị bác. Các `vi.mock` của nó ở `page.test.tsx` đã thay cả component nên không phải sửa.
- Produces: `ResolveCasesPanel({ examSessionId, bundleId, cases }: { examSessionId: string; bundleId: string; cases: TestBundleCase[] })` chỉ vẽ các ca `pending`; mỗi ca hai output cạnh nhau (đáp án chính, đáp án kiểm) và bốn lựa chọn "Giữ đáp án chính", "Giữ đáp án kiểm", "Tự nhập", "Bỏ ca"; một nút "Xác nhận" gửi cả lô, tắt cho tới khi MỌI ca đã chọn (và ô "Tự nhập" không rỗng).

- [ ] **Step 1: Viết test thất bại** (RTL theo khuôn `BundleActions.test.tsx`):
  - `ResolveCasesPanel`: "không vẽ gì khi không có ca chờ"; "mỗi ca chờ hiện hai output"; "nút Xác nhận tắt cho tới khi mọi ca đã chọn"; "chọn Tự nhập mà để trống thì vẫn tắt"; "bấm Xác nhận gọi hook với đủ `resolutions`"; "lỗi 409 hiện thông báo tiếng Việt, không mất lựa chọn"; "trong lúc yêu cầu đang chạy nút Xác nhận tắt (không gửi hai lần: lần hai sẽ nhận 409 vì gói đã có phiên bản mới)";
  - `TestBundleList`/`ApproveBundleDialog`: "gói có `pendingCount > 0`: nút Duyệt tắt và có LÝ DO bằng chữ ('còn N ca chờ xác nhận')"; "cột trạng thái đối chiếu: `agreed` 'Khớp', `pending` 'Chờ xác nhận', `resolved` 'Đã xác nhận', `not_checked` 'Chưa đối chiếu', null không hiện gì" (chữ, không chỉ màu); "nút 'Tạo phiên bản mới từ gói này' tắt kèm lý do khi gói còn ca chờ";
  - kết quả chạy thử: "ca có `crossCheck: 'pending'` hiện 'chưa xác nhận', KHÔNG hiện đạt hay trượt và không tính vào số đạt";
  - `BundleActions`: "kết quả sinh hiện `crossCheck` (số khớp, chờ xác nhận, chưa đối chiếu) và cảnh báo khi `skipped`";
  - nhãn lý do bỏ ca (`TestBundleCard`, `TestBundleList`, `TestBundleReview`): "ca hệ thống tự bỏ giữ chữ 'Hệ thống đã bỏ…' như cũ; ca giảng viên bỏ khi xác nhận (`resolvedChoice === 'dropped'`) hiện đúng lý do 'Giảng viên bỏ ca này khi xác nhận' và KHÔNG mang tiền tố 'Hệ thống đã bỏ'/'Đã bỏ:'" (hiện `TestBundleCard.tsx:321`, `TestBundleList.tsx:222`, `TestBundleReview.tsx:82` đều gắn chữ hệ thống bất kể ai bỏ);
  - `ReferenceForm`: "đáp án `refuted` hiện câu 'đáp án mẫu của hệ thống đã bị bác' chứ KHÔNG hiện 'chưa từng chạy thử'; đáp án `unverified` không bị bác vẫn hiện câu cũ";
  - `RubricCoveragePanel` (đợt 1 đã có ghi 'chưa đối chiếu ca nào') và `RulerOriginNote` (đọc `refuted` từ readiness; câu chung "đáp án mẫu đã bị bác" chỉ cần readiness; danh sách ca bị bác lấy từ chi tiết gói đang GHIM của phiên — nguồn duy nhất của ghi chú này, vì nó đứng ở trang chấm và hồ sơ bài, nơi không có gói nào "đang mở" — gồm các ca có `resolvedChoice` là `check` hay `typed`; thiếu gói ghim, hay gói ghim chưa có ca nào bị bác, thì chỉ hiện câu chung, không đoán; test thêm "`refuted` mà không có gói ghim → vẫn hiện câu chung", vì `RulerOriginNote` hiện `return null` sớm khi chưa có gói ghim và cần bỏ chặn đó cho riêng ca `refuted`, còn test có sẵn "không nói gì khi chưa có gói ghim" vẫn đúng khi `refuted` là false): "sau khi bác, ghi rõ ca nào đã bị bác và vì sao các bài không tự quyết; các ca lớn `not_checked` do đáp án đó tính được ghi là không đáng tin".
- [ ] **Step 2:** Chạy các file test. Expected: FAIL.
- [ ] **Step 3: Cài đặt** theo mô tả; giữ mỗi file dưới 500 dòng (tách `TestBundleCard` nếu vượt).
- [ ] **Step 4:** Chạy lại các file test, rồi cả `_components`. Expected: PASS; các test đỏ có sẵn ở `main` nguyên (không thêm file đỏ mới).
- [ ] **Step 5: Chạy skill `cine-verify-ui`:** màn chuẩn bị chấm với (a) gói có 3 ca chờ, ca dài hai output; (b) gói đã xác nhận, đã bác; (c) gói còn ca chờ để thấy nút Duyệt tắt; ở 390px và 1280px; 0 lỗi console, không tràn ngang, vùng bấm ≥ 40px ở 390px. Ghi trạng thái nào CHƯA kiểm. DB chụp ảnh là `examcollect_ui` ở `localhost:5442`, không phải DB e2e: nâng schema của nó lên migration mới của đợt này và dựng ba gói trên bằng SQL/seed riêng (ca `pending`, gói đã bác, gói còn ca chờ); in máy chủ, cổng và tên DB trước khi chạy seed (cùng cách kiểm ở Ràng buộc chung, đòi `localhost 5442 /examcollect_ui`) và dừng nếu khác.
- [ ] **Step 6: Commit** `feat(web): xác nhận ca chờ, chặn duyệt gói còn ca chờ, cột trạng thái đối chiếu`.

---

### Task 10: Kiểm toàn bộ và bàn giao

**Files:** không có file sản phẩm mới.

- [ ] **Step 1: Kiểm tĩnh và test toàn bộ.** `cd apps/api && npx tsc --noEmit -p tsconfig.json`, `pnpm lint`, `npx jest`, e2e các file liên quan (`ruler-generate`, `ruler-cross-check-schema`, `test-bundle*`, `ruler-refute`, `multi-problem-p1b-ruler*`, `ruler-trust-flag`, `start-grading-test-bundle-guard`); `cd apps/web && npx tsc --noEmit`, `pnpm lint`, `npx vitest run`. So từng lỗi với `main`; nêu rõ lỗi có sẵn, lỗi mới. Expected: không lỗi mới.
- [ ] **Step 2:** `pnpm check:cycles` ở thư mục gốc; `npx jest src/grading/problem/alias-read.import-scan.spec.ts`. Expected: không vòng mới; PASS.
- [ ] **Step 3: Diễn tập migration trên DB e2e có dữ liệu.** Chạy lại Task 1 Step 5 trên DB e2e đã có sẵn dòng của các e2e trước (gói, ca, dòng chạy, `grading_reference`): sau `up` kiểm số dòng từng bảng không đổi và các cột mới mang giá trị mặc định đúng; `down` rồi `up` lại bằng lệnh e2e riêng của Task 1 (sau lệnh kiểm máy chủ/cổng/tên ở Ràng buộc chung). Ghi lệnh và kết quả. Đây KHÔNG phải diễn tập trên bản sao của Supabase; việc đó chỉ làm khi chủ đồ án đồng ý áp migration lên DB đích.
- [ ] **Step 4:** `detect_changes` (`scope: compare`, `base_ref: main`), báo mức rủi ro và luồng bị chạm.
- [ ] **Step 5: Gọi `code-reviewer`** trên toàn bộ nhánh (đưa mã, không đưa kết luận của mình) và nhận VERDICT; sửa Critical/Important bằng TDD, ghi lại Minor.
- [ ] **Step 6: Báo cáo** cho chủ đồ án: kết quả lệnh thật, lỗi có sẵn, trạng thái UI chưa kiểm, quyết định tự chốt; nhắc rõ migration phải áp vào DB đích TRƯỚC khi merge và chỉ làm khi chủ đồ án đồng ý. Mở PR chỉ khi được yêu cầu; không merge khi chưa có "Duyệt. Merge vào".

---

### Task 11 (có điều kiện): Lượt đo thật của đối chiếu

Chỉ chạy khi chủ đồ án đồng ý rõ ràng, vì nó gọi model thật (hai lượt mỗi lần sinh) và tạo dữ liệu trên production.

- [ ] **Step 1: Hỏi trước:** gọi model trên production, tạo phiên thi thử đề "tổng đoạn con" với rubric QA `e62688f5-adfa-4ed7-b568-87729d4ad746`, và áp migration của đợt này vào DB production trước. Không có đồng ý thì dừng.
- [ ] **Step 2:** Nếu được: sinh gói từ đề vài lần (ghi cả chi phí `usage` + `check_usage` mỗi lần bấm) và ghi: (a) tỉ lệ ca `agreed`/`pending`/`not_checked`; (b) đáp án chính có sai kiểu `best = 0` không và đối chiếu có bắt được không; (c) số lần chạm ngưỡng dừng; (d) thời gian thêm do lượt kiểm. Số đo này quyết định cách 2 và cách 3 của spec §4 (đo bằng lời giải sai mẫu; giảng viên dán input), nên ghi vào `docs/superpowers/reports/` một bản ghi có so sánh với lần trước.
