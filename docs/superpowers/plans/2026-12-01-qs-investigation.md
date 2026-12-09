# Rubric theo câu hỏi chấm bài code bằng đường điều tra có bằng chứng (spec B) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bài code C++/Python có rubric theo câu hỏi (`rubric.kind = 'qs'`) được chấm bằng đường điều tra: agent xác minh từng bước của checklist bằng lời gọi công cụ thật, điểm do code tính (`scoreQsInvestigation` trên `scoreQs`), kết quả luôn về giảng viên, sau cờ `QS_INVESTIGATION_ENABLED` (mặc định tắt).

**Architecture:** Thêm một biến thể QS song song với biến thể trừ-điểm-theo-lỗi, dùng chung vòng lặp agent, công cụ, ngân sách, kiểm phát lại: hàm thuần chọn cách giải và tính điểm (`qs/`), `decideQs` (`decision/`), giao thức + sàn bằng chứng theo bước và lăng kính theo bước (`investigator/qs/`), dữ liệu lưu dưới `StoredInvestigation.qs` và `score_computation.breakdown.qs` (không migration), `selected_approach_key` ghi cùng `UPDATE` với `ai_total_score`. Rubric nào là QS do MỘT hàm đọc loại của `grading_result.rubric_id_version` quyết (`scoring/rubric-kind.ts`), không dùng `pipeline`.

**Tech Stack:** NestJS 10 + TypeORM + Postgres + BullMQ (jest; e2e cần Postgres, Redis, MinIO), zod, Next.js 15 + vitest + Playwright (kiểm UI qua skill `cine-verify-ui`).

**Spec:** `docs/superpowers/specs/2026-12-01-qs-investigation-design.md` (nguồn sự thật, đã duyệt 2026-12-01). Đọc kèm: `docs/superpowers/specs/2026-11-18-qa-qs-rubric-design.md` (mô hình điểm QS), `docs/superpowers/specs/2026-12-01-rubric-unified-page-design.md` mục 7 (chốt chặn D10 mà task 1 nới), `docs/superpowers/plans/2026-12-01-rubric-guard-qs-investigator.md` (kế hoạch chốt chặn, phải vào main trước), `docs/update-grading-system-guide.md` (bản đồ hiện hành, §2.1 `decide()`). Repo không có tệp `CLAUDE.md` nào (đã tìm); quy ước lấy từ các kế hoạch và test hiện có.

## Global Constraints

Mọi task đều ngầm chịu các điều dưới. Giá trị chép nguyên từ spec hoặc đo từ code.

- Mô hình "model phán đoán, code đếm": mọi con số điểm do `scoreQs` / `scoreQsInvestigation` tính, không dùng số nào của model. Mã bằng chứng `tc-N` do harness cấp (`investigator/investigate.ts:204`), không do model.
- Điểm AI ghi một lần; guard bất biến (`apps/api/src/database/migrations/support/ai-immutable-guard.ts`, migration `1790700000000`) đóng băng `criterion_results` và `selected_approach_key` ngay khi `ai_total_score` có: ghi `selected_approach_key` CÙNG `UPDATE` với `ai_total_score` (`ScoreService.writeInitial`). Trigger vòng đời cấm đổi `pipeline`: không thêm giá trị `pipeline` mới (D4).
- Không migration mới, không đổi schema `rubric_approach` / `rubric_criterion.approach_id`. `grading_result.criterion_results` giữ `[]`. `errors` và `perCriterion` của `breakdown` vẫn là mảng, rỗng cho rubric QS. Ràng buộc `ck_score_computation_below_floor` giữ nguyên: dòng dưới sàn có `score = NULL` và `breakdown.ungradable` khác null, dòng có điểm thì `breakdown.ungradable` null hoặc vắng.
- Hàm thuần của `decision/` và `investigator/` không import typeorm hay nest (`decision/decision.import-scan.spec.ts` cấm cả `@nestjs`, `.entity`, `investigator/investigate`; `eval/no-db.import-scan.spec.ts` quét đệ quy `investigator/` và `eval/`). Không tạo vòng import: chạy `pnpm check:cycles` ở gốc repo sau các task 2 đến 8.
- D5: bản đầu KHÔNG tự chốt: kết quả luôn `flagged_for_review` hoặc `ungradable`, không bao giờ `auto` (cờ chính sách `qs_auto_disabled`).
- D6: tối đa **hai** cách giải ứng viên do agent chọn; code chọn cách có điểm đạt cao nhất. D7: đạt một phần là nửa điểm bước (`Math.round(maxHundredths / 2)`, `qs/score-qs.ts`). D8: cờ `QS_INVESTIGATION_ENABLED` mặc định tắt.
- Ngân sách agent giữ nguyên: 25 lời gọi, 12 vòng, 300 giây, 150.000 token (`investigator/budget.ts`); pha phản biện tối đa `CHALLENGE_PHASE_BUDGET_MS` = 330 giây (`lens-loop.ts:45`); trần job 690 giây (`gradeJobTimeoutMs`). Không nới ngầm: nếu số đo thật đòi nới, đổi có chủ đích và ghi vào bản ghi (task 15).
- Sàn gói test, kiểm phát lại, lăng kính, cờ chặn tự chốt, hồ sơ bất biến của đường điều tra rubric chung KHÔNG đổi: toàn bộ test đường điều tra hiện có phải xanh nguyên văn sau mỗi task.
- Kế hoạch này không phụ thuộc ngôn ngữ (chạy với bất cứ ngôn ngữ nào trong `INVESTIGATOR_LANGUAGES`); không lên kế hoạch cho Java (spec C riêng). Test dùng giả lập `cpp` hiện có (`investigator/testing/context.ts`, `fake-sandbox.ts`).
- Chữ hiển thị cho giảng viên theo `docs/ui-refactor/glossary.md`: "Rubric theo câu hỏi", "cách giải", "bước", "bằng chứng"; không để `QA`, `QS`, tên enum, mã nội bộ trên giao diện. Giao diện kiểm sáng/tối, 390px và 1280px, không tràn ngang.
- Lệnh chạy từ gốc repo: `pnpm --filter api exec jest <đường dẫn>`, `pnpm --filter api test:e2e -- <tên tệp>`, `pnpm --filter web exec vitest run <đường dẫn>`, `pnpm --filter web exec eslint <tệp>`, `pnpm --filter web exec tsc --noEmit` (so với nền, không thêm lỗi mới). E2E cần Postgres + Redis + MinIO đang chạy, bucket `examcollect-submissions` tạo tay, và phải tắt mọi tiến trình jest/nest còn sót trước khi tin kết quả. Task có e2e ghi rõ "cần stack e2e".

## Review Focus

Năm đầu vào thật dễ làm hỏng mà spec không tả; mỗi dòng có test ở task ghi bên cạnh.

1. **Agent dẫn lời gọi đã hỏng, bịa, hoặc bước không thuộc rubric**: `tc-N` có `status` `error`/`blocked_duplicate`, `tc-99` không tồn tại, `stepKey` của cách giải khác, `approachKey` lạ. Mong đợi: bước tính `not_met`, nằm trong danh sách bị từ chối, bật cờ `evidence_rejected`, điểm không cộng; không ném, không ungradable chỉ vì một bước hỏng. (Task 4, task 5)
2. **Hai cách giải hoà hoặc sát điểm, và rubric có các cách giải không bằng điểm** ("Tích lớn nhất": 7, 5, 6, 5, 5; M = 7): hoà thì theo thứ tự rubric (xác định, tính lại ra cùng kết quả dù đầu vào đảo thứ tự); bài đúng hoàn toàn theo Brute Force chỉ được 5/7 (M tính trên MỌI cách giải, không chỉ hai cách đã xác minh); chênh đúng bằng ngưỡng thì có cờ `approach_ambiguous`, hơn một hundredth thì không. (Task 2)
3. **Phiên nhiều câu**: kết quả của câu 2 phải dùng gói test và rubric của CHÍNH câu 2 (hôm nay `loadScoreContext` lấy gói của câu 1, nên sàn phủ ca và dòng `score_computation.test_bundle_id` sai); `cloneRubricForQuestion` không được lặng lẽ biến rubric QS thành rubric chung phẳng. (Task 7, task 10)
4. **Dòng kết quả cũ hoặc hồ sơ sai khuôn đi vào đường mới**: hồ sơ điều tra cũ (không có `qs`) đọc lại được; kết quả QS không bị các lượt tính lại của rubric chung chạm tới (`recomputeForTeacher` phạm vi `noErrors` hiện khớp mọi bài có `errors` rỗng; `reapplyFinalizedSession` tính lại bằng `computeDeductionScore` trên TẤT CẢ tiêu chí sẽ ra 28 thay vì 7); nhóm "không tìm thấy lỗi nào" của xác nhận hàng loạt không được hút bài QS. (Task 8, task 9)
5. **Agent trả kết luận rỗng hoặc chỉ nêu bước `not_met`; bài sai hoàn toàn**: điểm 0 vẫn là kết quả hợp lệ (`flagged`, có cờ), không ungradable, không `auto`; ngược lại agent không nêu cách giải hợp lệ nào (mọi `approachKey` lạ) thì ungradable lớp system, không phải điểm 0 bịa. Rubric có cách giải không bước (một số `rubric.txt` DSA import ra 0 bước) không được làm `scoreQs` ném cả lượt. (Task 2, task 3, task 5)

## Kết quả các kiểm của mục 8 trong spec

Làm bằng đọc code, không chạy điều tra. Mỗi kiểm ghi tác động lên task.

**K1. Nguồn của điểm câu (`problemPointsHundredths`).** Đường đọc một lượt KHÔNG truyền nó: `grading.service.ts:567-576` gọi `resolveAndScoreQs` không có `problemPointsHundredths`, nên `scoreQs` dùng M (`score-qs.ts:57`), điểm = điểm đạt tính theo thang rubric. Cột `exam_problem.points_hundredths` không phải nguồn đáng tin cho rubric QS: với phiên một câu nó là tổng MỌI tiêu chí của rubric (`resolve-problem-config.ts`: `ensureDefaultProblem`, `refreshDefaultProblemPoints` cộng `rubric_criterion.max_points` không phân biệt cách giải), tức 28 với "Tích lớn nhất" (7+5+6+5+5, đo từ `dsa_vi_03/01_largest_product/rubric.txt` và `eval/fixtures/dsa-qs-01-largest-product/qs-pilot.json`), và với phiên nhiều câu là điểm câu của đề cương gắn một rubric đã bị nhân bản phẳng (K2). **Quyết định:** đường điều tra QS cũng không truyền `problemPointsHundredths`, điểm trên thang M, đúng như đường đọc một lượt (task 2, task 3). Hệ quả chưa sửa, ngoài phạm vi: mẫu số `pointsHundredths` trong tổng điểm sinh viên (`student-total.query.ts`) vẫn sai cho phiên QS (đã sai với đường đọc một lượt) — hỏi chủ dự án ở "Điểm lệch".

**K2. `cloneRubricForQuestion` có chạm rubric QS trong thực tế không.** Có. Hai nơi gọi duy nhất là `ProblemService.appendProblem` (`problem.service.ts:295`) và `createProblemsFromAuthoring` (`problem.service.ts:192`), cùng nhận rubric mẫu của phiên (có thể QS: `setSessionRubricAndProblem`, `resolve-problem-config.ts`, ghim rubric lên phiên mà không kiểm loại). Hàm chèn `rubric` không có `kind` (mặc định `qa`, `1789860000000`), chép `rubric_criterion` không có `approach_id`, co giãn mọi bước của mọi cách giải thành một danh sách phẳng sao cho tổng bằng điểm câu, và sao chép `rubric_error`/giá. Không có chỗ nào khác tạo `exam_problem` từ câu kho đề kèm rubric QS riêng (grep `INSERT INTO examcollect.exam_problem`), nên phiên nhiều câu với rubric QS theo từng câu chưa có đường tạo được hỗ trợ. **Quyết định:** loại rõ ở nơi ghi (task 10: nhân bản từ rubric QS bị từ chối 400 với câu nói rõ); chấm nhiều câu mà `exam_problem.rubric_id` đã trỏ thẳng tới rubric QS (dữ liệu dựng tay, hoặc đường tạo trong tương lai) vẫn đúng từng câu nhờ task 7.

**K3. Gói test theo câu (`score-inputs.ts:186`) so với ngữ cảnh.** Lệch có thật. `InvestigationContextService.build` lấy cấu hình theo câu của CHÍNH kết quả (`investigation-context.service.ts:55-58`, `resolveProblemConfigByProblem`), còn `loadScoreContext` lấy theo câu mặc định của phiên (`score-inputs.ts:186`, `resolveProblemConfig(m, sessionId)` chỉ đọc `ordinal = 1`). Với kết quả của câu 2: `decide()`/`decideQs` so ca đã chạy của gói câu 2 với danh sách ca của gói câu 1 (sàn phủ ca báo "chưa chạy đủ" oan, hoặc qua oan nếu trùng tên ca); `score_computation.test_bundle_id` ghi gói câu 1; `loadResultDetail` dựng `testBundle` từ gói đó. Lỗi có sẵn của đường trừ điểm theo lỗi trên phiên nhiều câu. **Quyết định:** sửa tại nguồn (task 7: `loadScoreContext` đọc gói theo `problem_id` của kết quả), vì sàn phủ ca của QS phụ thuộc vào nó; đây là thay đổi hành vi có chủ đích của đường rubric chung cho kết quả ngoài câu 1 (chỉ sửa chỗ đang sai), ghi ở "Điểm lệch".

**K4. Calibration có giả định gì về kết quả đường điều tra không.** Không có mã nào ghi `calibration_run` (entity chỉ có `src/calibration/entities/calibration-run.entity.ts`). Chỗ đọc `criterion_results` có thật: `anchor.service.ts` (`buildFor` ghép `criterion_results` với `teacher_review.edited_criteria`; mảng rỗng của đường điều tra cho ra 0 anchor), `audit-blind.ts:29`, `bulk-review.service.ts:91`, `submission-text.service.ts:157`, `teacher-review.service.ts:318` (chỉ đường một lượt). Không chỗ nào dựa vào việc bài điều tra có `criterion_results` khác `[]`; spec giữ `[]` nên không đổi gì. Không cần task.

**K5. Hai cách giải có vừa 25 lời gọi và 300 giây không.** Vừa, giữ nguyên ngân sách, không giảm xuống một cách giải. Căn cứ: (a) rubric DSA có 2 đến 5 cách giải, tối đa 12 bước một cách giải (đo bằng bộ tách `Solution n` và `n.` trên 25 `rubric.txt`; 4 tệp ra 0 bước vì khuôn dòng khác, nên con số 12 là cận dưới, task 15 ghi số bước lớn nhất của rubric đã import thật); hai cách giải = tối đa 24 bản ghi bước; (b) một lời gọi `run_tests` (bắt buộc chạy hết ca, sàn phủ ca) và vài `read_file` đủ làm bằng chứng cho nhiều bước vì một mã `tc-N` được nhiều bước cùng dẫn; số lời gọi cần cỡ 4 đến 12 trên trần 25; (c) thời gian: bản ghi diễn tập `docs/rehearsals/2026-10-12-p0-baseline.md` đo cả job (điều tra + lăng kính) p50 70 giây, p95 128 giây, trần điều tra 300 giây; (d) kích thước câu trả lời cuối: 24 bước × (khoá + verdict + vài mã + ghi chú ≤ 200 ký tự) ước 2,5 đến 3,5 nghìn token, dưới `replyMaxTokens` 4096 của `investigate()` — ghi chú bị cắt về 200 ký tự trong lược đồ (task 4) để không mất cả lượt vì viết dài. **Phần chưa đo được:** thời gian và token thật của agent QS hai cách giải; task 15 ghi `forcedFinal`, `stopReason`, số lời gọi p50/p95 và token câu trả lời cuối. **Thứ thật sự vượt ngân sách là pha phản biện**: xác minh lại từng bước đã khẳng định (tối đa 24) bằng lăng kính riêng 300 giây/8 lời gọi mỗi bước không vừa trong 330 giây; task 6 chặn bằng song song giới hạn, ưu tiên theo điểm, bước không kịp thành `unverified` + `challenge_incomplete`.

**K6. Chạy thử nhanh (mô tả mục 1 của spec).** Xác nhận bằng đọc code, chưa chạy: `score-inputs.ts:182-185` nạp mọi tiêu chí không lọc cách giải; `decide.ts:54` lấy tổng làm điểm tối đa; `decide.ts:128-135` gắn `criterion_without_rules` cho mọi bước (không có luật nào trỏ vào); không có lỗi để trừ nên điểm là tổng mọi tiêu chí. **Sửa số của spec:** tổng mọi tiêu chí của "Tích lớn nhất" là **28**, không phải 26 (xem "Điểm lệch"). Task 14 có test đặc trưng: bài QS đã nằm sẵn trong hàng đợi khi cờ tắt kết thúc `ungradable` lớp system thay vì ra điểm sai thang.

## Bảng nơi giả định "đường điều tra = trừ điểm theo lỗi"

Cột Quyết định: **chứng minh** (an toàn sẵn, có test), **loại** (thêm điều kiện loại rubric QS, có test), **sửa** (đang sai với QS, sửa). Hàng có dấu `+` là nơi spec không kể tên, tìm thấy bằng `grep -rn "'investigator'"` trên `apps/api/src` và `apps/web/src`.

| Nơi | Quyết định | Task | Test chứng minh |
|---|---|---|---|
| `scoring/score.service.ts` `recomputeForTeacher` (SELECT quanh :331-366; lọc :338) | **loại**: thêm `AND NOT <rubric là QS>`. Phạm vi `ruleId` đã loại sẵn (QS không có lỗi), nhưng phạm vi `noErrors` (:351-354, `jsonb_array_length(errors) = 0`) và phạm vi trống KHÔNG loại | 9 | e2e: bài QS không có dòng `score_computation` mới sau `rule_revision` toàn giảng viên, sau `noErrors` của cầu dao, sau `criterion_waiver` |
| `scoring/score.service.ts` `planReapply`/`reapplyFinalizedSession` (:454-542; lọc :500) | **loại**: `AND NOT <rubric là QS>`; không loại thì `repriceBreakdown` gọi `computeDeductionScore` trên mọi tiêu chí và đổi điểm đã chốt của bài QS thành tổng mọi cách giải | 9 | e2e: phiên đã chốt có bài QS và bài rubric chung: `previewReapply` không liệt kê bài QS, `reapplyFinalizedSession` giữ nguyên điểm và `finalized_computation_id` của bài QS |
| `scoring/score.service.ts` `changedRules` (:65-83) | **chứng minh**: chỉ gọi trên breakdown có `errors`; bài QS không vào nhờ hàng trên | 9 | gộp vào test `reapplyFinalizedSession` |
| `rules/price.service.ts:56` (`preview`) | **chứng minh + loại**: điều kiện `errors @> ruleId` (:61-63) không bao giờ khớp bài QS (`errors` rỗng); thêm lọc rubric QS để không phụ thuộc điều đó | 9 | e2e: rubric QS trùng tên với rubric đã gán luật vẫn không được liệt kê |
| `review-group/review-group.query.ts:44` (`loadGroupedRows`) | **loại**: join `rubric` và `kind <> 'qs'`. Không loại thì bài QS (`errors` rỗng, điểm khác null) rơi vào nhóm "Hệ thống không tìm thấy lỗi nào" (`review-group.ts`, nhóm `none`) và xác nhận hàng loạt được | 9 | e2e + unit `groupRows`: bài QS `flagged_for_review` không nằm trong nhóm nào |
| `review-group/review-group-confirm.ts:45` (`confirmVerdict`) | **loại**: thêm điều kiện cho bài của rubric QS đi qua khoá nhóm thường (`other_group`, cả lô bị từ chối 409, không im lặng bỏ qua); thêm đường xác nhận MỘT bài QS có khoá `qs:<resultId>` (xem hàng `DecisionBlock`) | 9 | unit `confirmVerdict`; e2e: id bài QS trong lô của nhóm lỗi thường → 409; khoá `qs:<id>` → ghi `system_confirm`, bài sang `teacher_reviewed` |
| `review/error-exception.service.ts:54` (`setErrorException`) | **loại**: 409 với câu nói rõ "rubric theo câu hỏi không có lỗi để bỏ hay giữ" trước khi đọc lượt tính | 10 | e2e: `POST error-exceptions` trên bài QS → 409, không dòng `teacher_review` mới |
| `review/error-exception.service.ts:88-94` (`setManualScore`, trần điểm) `+` | **sửa**: trần là `sum(max_points)` của MỌI tiêu chí (28 cho "Tích lớn nhất"), phải là M (7) cho rubric QS; sai cả với kết quả đường một lượt hiện nay | 10 | e2e: QS 7,00 nhận, 7,01 bị 400, 28 bị 400; bài QS đường một lượt cùng ca |
| `teacher-review.service.ts:87` (`review`) | **sửa chữ**: bài QS đường điều tra vẫn 409 nhưng câu nói "chấm tay" thay vì "bỏ lỗi hoặc chấm tay" | 10 | e2e: nội dung thông báo |
| `teacher-review.service.ts:120` (`isReviewable`), `:263`, `:292` (`finalizeGrades`) | **chứng minh**: nhánh investigator đọc `latestComputationRow(...).score` và ghi `finalized_computation_id`, không đọc `errors` | 10 | e2e kiểu `finalize-investigator.e2e-spec.ts`: bài QS `teacher_reviewed` được chốt, `finalized_computation_id` trỏ dòng mang điểm; bài QS còn `flagged_for_review` chặn chốt (`BLOCKS_FINALIZE`) |
| `scoring/result-detail.ts:113-141` (`loadResultDetail`) | **sửa**: bỏ đọc luật/độ khớp cầu dao cho bài QS (mảng rỗng không vỡ nhưng `loadRuleSnapshots` theo tên rubric là thừa), thêm khối `qs` và `challengeNotes` lấy từ `stored.qs` | 10 | e2e + unit: `GET .../investigation` của bài QS trả `qs`, `breakdown.errors` `[]`; của bài rubric chung không có `qs` |
| `scoring/result-triage.ts:23` (`triageOf`) | **sửa**: thêm `qs: true` khi `breakdown.qs` có, để danh sách không in "Không lỗi nào" | 10 | unit |
| `scoring/current-score.ts:24` | **chứng minh**: nhánh investigator đọc điểm lượt tính, không đọc `errors` | 10 | unit: bài QS có `latestComputationScore` → nguồn `computation` |
| `eval/investigator-runner.ts:55,72` | **loại**: bộ eval chỉ chạy bảng lỗi (`manifest.schema.ts`: `language: 'cpp'`, `rules`); không thêm ca QS; đo QS đi qua công cụ diễn tập (task 13) | 5 | unit: `contextFor(...)` không bao giờ đặt `qs` (đường eval luôn là đường bảng lỗi); `no-db.import-scan` vẫn xanh |
| `problem/question-rubric.ts` (`cloneRubricForQuestion`, :52; ghi `rubric` ở :74-77, tiêu chí ở :78-83) | **loại ở nơi ghi** (K2) | 10 | e2e: `appendProblem` với rubric mẫu QS → 400; rubric chung vẫn nhân bản như cũ |
| `scoring/score-inputs.ts:186` (`loadScoreContext`) | **sửa** (K3) | 7 | e2e: kết quả câu 2 thấy gói của câu 2, `score_computation.test_bundle_id` đúng |
| `scoring/score-inputs.ts:182` | **chứng minh**: danh sách tiêu chí phẳng chỉ phục vụ nhánh rubric chung; nhánh QS dùng `qsApproaches` | 3, 8 | unit `computeQsScore` không nhận danh sách phẳng; e2e task 8: điểm QS đúng thang M (không phải tổng mọi tiêu chí) |
| `grading/grading.service.ts:870` (`listForSession`) `+` | **chứng minh**: đã trả `selectedApproachKey`; điểm hiện tại qua `currentScore` | 8 | e2e task 8: danh sách trả khoá cách giải của bài QS đường điều tra |
| `grade-export/grade-export.data.ts:41,82`, `problem/student-total.query.ts:36,79` `+` | **chứng minh**: chỉ đọc `pipeline` để gọi `currentScore` | 10 | gộp vào test `current-score` |
| `audit-sampling` / `topUpSessionAudit` (`score.service.ts:296,619`) `+` | **chứng minh**: chỉ chạm bài `auto_approved`; QS không bao giờ `auto` | 3 | unit `decideQs` không bao giờ trả `auto` |
| `grading-run.service.ts:307-325` (`needsBundle`) `+` | **chứng minh**: vẫn đòi gói test cho bài đi đường điều tra, kể cả QS | 14 | e2e: cờ bật + chưa ghim gói → 400 gói test, không phải thông báo D10 |
| `pipeline/investigator-run.service.ts:38-88` (`run`) `+` | **sửa**: rẽ nhánh QS; kiểm cờ ở phía worker (job đã xếp trước khi cờ tắt) | 8, 14 | e2e |
| `pipeline/investigator-deps.ts:16-78` `+` | **sửa**: thêm lăng kính QS vào deps (trường tuỳ chọn, các nơi dựng deps bằng tay không phải đổi) | 8 | unit `buildInvestigatorDeps` |
| `exam-session/exam-session.service.ts:1235`, `submission/submission-overview.service.ts:275` `+` | **sửa nhỏ**: phơi cờ cho giao diện (`qsInvestigationEnabled` trên mục tổng quan phiên) | 11 | unit + e2e đọc tổng quan |
| Web `[resultId]/page.tsx:63,154` | **chứng minh**: bài đường điều tra luôn vào `InvestigatorDossier` | 12 | test trang |
| Web `InvestigatorDossier.tsx:42`, `ScoreCard.tsx`, `ErrorList.tsx`, `CriteriaTable.tsx`, `TestBundleMap.tsx`, `CertaintyHero.tsx`, `ConfidenceBreakdown.tsx` | **sửa**: biến thể QS (mục 5.10) | 12 | test thành phần + `cine-verify-ui` |
| Web `DecisionBlock.tsx:41-77` `+` | **sửa**: nút "Chấp nhận điểm" hôm nay chỉ có khi bài nằm trong một nhóm duyệt nhanh; bài QS bị loại khỏi nhóm nên mất đường chấp nhận trừ chấm tay | 11 | test thành phần |
| Web `result-row-view.ts:33-39`, `session-triage.ts:149-186` (`errorCounts`, `reasonOf`, `leverageOf`) `+` | **sửa**: cột "Lỗi" in "Không lỗi nào" cho bài QS; `reasonOf` cần nhãn cờ mới | 11 | unit |
| Web `lib/grading-vocab.ts:101-135` `+` | **sửa**: nhãn `approach_ambiguous`, `approach_unverified`, `qs_auto_disabled` (mã lạ hiện ra "Điều kiện chưa có tên hiển thị") | 11 | unit |
| Web `lib/preflight.ts:27,73` | **sửa**: dòng chặn D10 chỉ khi cờ tắt | 11 | unit |
| Web `BulkAcceptEssays.tsx:40`, `DeliverableLanguages.tsx:22`, `status-pill.tsx:42`, `lib/api/exam-session.ts:76,500` | **chứng minh**: chỉ phân biệt `one_shot`/`investigator`, không đọc lỗi | — | không cần test mới |

## File Structure

| Tệp (dưới `apps/api/src/grading` trừ khi ghi khác) | Việc |
|---|---|
| `qs-investigator-guard.ts` (từ kế hoạch chốt chặn) | Task 1: `readQsInvestigationEnabled`, `isQsOnInvestigator(x, env)` |
| `qs/investigation-types.ts` (mới) | Kiểu hồ sơ QS (`QsInvestigation`, `QsApproachRecord`, `QsStepRecord`, `QsStoredChallenge`, `QsBreakdown`). Thuần |
| `qs/score-qs-investigation.ts` (mới) | `scoreQsInvestigation`, hằng ngưỡng. Thuần |
| `decision/decide-qs.ts`, `decision/confidence-qs.ts` (mới); `decision/types.ts` (sửa) | `decideQs`, `qsConfidence`, thêm ba mã cờ. Thuần, không import typeorm/nest |
| `scoring/score-qs-core.ts` (mới); `scoring/score-core.ts`, `scoring/stored-investigation.ts` (sửa) | `computeQsScore`; `ScoreBreakdown.qs?`; `StoredInvestigation.qs?` + bộ đọc |
| `scoring/rubric-kind.ts` (mới) | MỘT chỗ quyết rubric QS: `rubricKindOfResult`, `loadQsApproaches`, đoạn SQL `isQsRubricSql` |
| `investigator/types.ts`, `investigator/workspace.ts`, `investigator/prompt-version.ts`, `investigator/protocol.ts`, `investigator/summary.ts` (sửa) | `InvestigationContext.qs?`, `buoc-cham.md`, phiên bản prompt theo chế độ, xuất `callSchema`/`CALLS_JSON_SCHEMA`, `renderQsSummary` |
| `investigator/agent-loop.ts` (mới); `investigator/investigate.ts` (mỏng đi) | Vòng lặp, sàn ungradable, cờ chèn lệnh, kiểm phát lại dùng chung |
| `investigator/qs/protocol.ts`, `evidence-floor.ts`, `investigate-qs.ts`, `lens-protocol.ts`, `challenge-phase.ts`, `lenses/correctness-lens.ts`, `lenses/omission-lens.ts` (mới) | Biến thể QS của agent, sàn bằng chứng theo bước, lăng kính theo bước, pha phản biện |
| `pipeline/investigation-context.service.ts`, `pipeline/investigator-run.service.ts`, `pipeline/investigator-deps.ts` (sửa) | Nạp ngữ cảnh QS, rẽ nhánh chạy, deps lăng kính |
| `scoring/score-inputs.ts`, `scoring/score.service.ts`, `scoring/result-detail.ts`, `scoring/result-triage.ts` (sửa) | Gói test theo câu, `compute` rẽ nhánh, `selected_approach_key`, loại QS khỏi tính lại, khối `qs` |
| `review/error-exception.service.ts`, `review-group/*`, `rules/price.service.ts`, `teacher-review.service.ts`, `problem/question-rubric.ts` (sửa) | Kiểm kê mục 5.9 |
| `src/eval/rehearsal/score-run.ts`, `cli.ts`, `scenarios/qs-largest-product-v1.ts` (sửa/mới) | Công cụ đo diễn tập cho rubric QS |
| `apps/api/test/*.e2e-spec.ts`, `apps/api/test/helpers/*` | e2e mới/mở rộng (liệt kê theo task) |
| `apps/web/src/...` | Giao diện (task 11, 12) |

---

### Task 1: Cờ `QS_INVESTIGATION_ENABLED` và chốt chặn D10 đọc cờ

**Điều kiện đầu:** PR của `docs/superpowers/plans/2026-12-01-rubric-guard-qs-investigator.md` đã vào main (lúc viết kế hoạch này tệp `apps/api/src/grading/qs-investigator-guard.ts` CHƯA có trong repo; mọi tên dưới đây lấy từ Interfaces của task 1 của kế hoạch đó). Nếu tên khác khi vào main, sửa theo tên thật, không đổi hành vi.

**Files:**
- Modify: `apps/api/src/grading/qs-investigator-guard.ts`, `apps/api/src/grading/qs-investigator-guard.spec.ts`
- Modify: `apps/api/src/grading/pipeline/investigator-deps.ts` (ghi cảnh báo của cờ lúc khởi động, cùng chỗ nó đã ghi cảnh báo model)
- Create: `apps/api/test/qs-flag-guard.e2e-spec.ts` (cần stack e2e)

**Interfaces:**
- Consumes (từ kế hoạch chốt chặn, giả định): `isQsOnInvestigator(x: { pipeline: GradingPipeline; rubricKind: 'qa' | 'qs' }): boolean`; `QS_ON_INVESTIGATOR_MESSAGE`; `BlockedCell`; `qsOnInvestigatorMessage(blocked: readonly BlockedCell[]): string`. Các nơi gọi (`startGrading`, `regradeStuck`, `RegradeService`) gọi `isQsOnInvestigator` hoặc `qsOnInvestigatorMessage`.
- Produces:
  - `export const QS_INVESTIGATION_ENV = 'QS_INVESTIGATION_ENABLED'`.
  - `export function readQsInvestigationEnabled(env: NodeJS.ProcessEnv): { enabled: boolean; warning: string | null }`.
  - `export function isQsOnInvestigator(x: { pipeline: GradingPipeline; rubricKind: 'qa' | 'qs' }, env: NodeJS.ProcessEnv = process.env): boolean`: cờ bật thì luôn `false`. Tham số `env` có mặc định nên mọi nơi gọi hiện có giữ nguyên chữ ký và tự đọc cờ MỖI LẦN gọi (e2e đổi `process.env` giữa các ca được). Hàm vẫn không import nest/typeorm.

- [ ] **Step 1: Viết test thất bại**
  - `qs-investigator-guard.spec.ts`, nhóm `readQsInvestigationEnabled` (khuôn `readAutoNoError` ở `decision/threshold.ts:59`, nhưng mặc định là TẮT): không đặt → `{ enabled: false, warning: null }`; `'true'` → bật; `' true '` → bật (bỏ khoảng trắng); `'false'` → tắt, không cảnh báo; `''`, `'TRUE'`, `'1'`, `'yes'` → TẮT kèm `warning` chứa tên biến và giá trị đã đặt (im lặng là giấu một lần gõ nhầm, và giá trị dễ dãi phải là giá trị an toàn).
  - nhóm `isQsOnInvestigator với cờ`: `({investigator, qs}, {QS_INVESTIGATION_ENABLED:'true'})` → `false`; `({investigator, qs}, {})` → `true`; ba tổ hợp còn lại → `false` ở cả hai trạng thái cờ (bảng `it.each`).
  - `qs-flag-guard.e2e-spec.ts` (khuôn `start-grading-qs-investigator-guard.e2e-spec.ts` của kế hoạch chốt chặn): cờ không đặt → `startGrading` QS + cpp trả 400 với thông báo D10 (tiêu chí nghiệm thu 5: cờ tắt thì chốt chặn vẫn từ chối); đặt `process.env.QS_INVESTIGATION_ENABLED = 'true'` → thông báo D10 KHÔNG còn (phiên chưa ghim gói test nên lỗi kế tiếp là thông báo thiếu gói test, khẳng định khớp `/gói test/` và không khớp `/Rubric theo câu hỏi chưa chấm được/`); `afterEach` trả lại biến môi trường.
- [ ] **Step 2: Chạy để thấy thất bại**
  Run: `pnpm --filter api exec jest src/grading/qs-investigator-guard.spec.ts` và `pnpm --filter api test:e2e -- qs-flag-guard`
  Expected: FAIL (hàm đọc cờ chưa có; guard chưa nhìn cờ).
- [ ] **Step 3: Cài `readQsInvestigationEnabled` và tham số `env` của `isQsOnInvestigator`** trong `qs-investigator-guard.ts`; trong `buildInvestigatorDeps` gọi `readQsInvestigationEnabled(env)` một lần và ghi `warning` qua `log`. Không đọc cờ ở `qsOnInvestigatorMessage` (chỉ dựng chữ).
- [ ] **Step 4: Chạy để thấy đạt**
  Run: hai lệnh ở Step 2, rồi `pnpm --filter api test:e2e -- start-grading-qs-investigator-guard regrade-stuck-qs-guard` (của kế hoạch chốt chặn, cờ không đặt: vẫn xanh nguyên văn).
  Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/api/src/grading/qs-investigator-guard.ts apps/api/src/grading/qs-investigator-guard.spec.ts apps/api/src/grading/pipeline/investigator-deps.ts apps/api/test/qs-flag-guard.e2e-spec.ts
  git commit -m "feat(grading): chốt chặn rubric theo câu hỏi đọc cờ QS_INVESTIGATION_ENABLED"
  ```

**Cảnh báo triển khai (ghi vào mô tả PR):** từ task này cờ bật là nới chốt chặn trước khi đường QS có đủ; KHÔNG đặt `QS_INVESTIGATION_ENABLED=true` ở môi trường nào cho tới khi task 15 đạt. Task 14 thêm khoá thứ hai ở phía worker.

---

### Task 2: Kiểu hồ sơ QS và hàm thuần `scoreQsInvestigation`

**Files:**
- Create: `apps/api/src/grading/qs/investigation-types.ts`, `apps/api/src/grading/qs/score-qs-investigation.ts`, `apps/api/src/grading/qs/score-qs-investigation.spec.ts`
- Modify: `apps/api/src/grading/qs/index.ts` (xuất kiểu và hàm mới)

**Interfaces:**
- Consumes: `scoreQs`, `selectWinningApproach`, `approachMaxHundredths`, `scaleMaxHundredths`, `QsApproach`, `QsScoreOutput`, `StepVerdict` (`qs/`); `CaseLensNote` (`investigator/challenge.ts`, chỉ `import type`).
- Produces (task 3, 4, 5, 6, 8 dùng; đây là nơi duy nhất định nghĩa các kiểu này):
  ```ts
  export type QsEvidenceKind = 'executed' | 'static' | 'none';
  export type QsStepRejectReason = 'unknown_step' | 'fabricated_tool_call' | 'no_valid_tool_call';
  export type QsApproachRejectReason = 'unknown_approach' | 'duplicate_approach' | 'extra_approach';
  export interface QsStepRecord {
    stepKey: string;
    /** Sau sàn bằng chứng: bước bị từ chối là 'not_met'. */
    verdict: StepVerdict;
    /** Điều agent khẳng định, giữ để giao diện nói "agent nói đạt, bị từ chối". */
    claimedVerdict: StepVerdict;
    toolCallIds: string[];            // đã lọc còn lời gọi 'ok'
    evidenceKind: QsEvidenceKind;     // do CODE suy ra
    note: string | null;
    rejected?: QsStepRejectReason;
  }
  export interface QsApproachRecord { approachKey: string; steps: QsStepRecord[] }
  export interface QsStepChallenge { approachKey: string; stepKey: string; status: 'confirmed' | 'refuted' | 'unverified'; toolCallIds: string[]; reason?: string }
  export interface QsStoredChallenge { perStep: QsStepChallenge[]; caseNotes: CaseLensNote[] }
  export interface QsInvestigation {
    version: 1;
    approaches: QsApproachRecord[];   // tối đa hai, theo thứ tự agent nêu
    selectionReason: string | null;
    rejectedApproaches: { approachKey: string; reason: QsApproachRejectReason }[];
    rejectedSteps: { approachKey: string; stepKey: string; reason: QsStepRejectReason }[];
    challenge: QsStoredChallenge | null;
  }
  export interface QsBreakdownStep {
    stepKey: string; description: string; maxHundredths: number; earnedHundredths: number;
    verdict: StepVerdict; claimedVerdict: StepVerdict | null; mentioned: boolean;
    evidenceKind: QsEvidenceKind; toolCallIds: string[]; rejected?: QsStepRejectReason;
    challenge?: QsStepChallenge['status'];
  }
  export interface QsBreakdown {
    selectedApproachKey: string;
    selectionSource: 'code_highest_earned' | 'code_tie_sort_order';
    approachMaxHundredths: number; scaleMaxHundredths: number;
    earnedHundredths: number; problemPointsHundredths: number;   // bằng scaleMaxHundredths (K1)
    candidates: { approachKey: string; earnedHundredths: number; approachMaxHundredths: number }[];
    perStep: QsBreakdownStep[];
  }
  ```
  ```ts
  export const QS_MAX_VERIFIED_APPROACHES = 2;
  export const QS_APPROACH_UNVERIFIED_RATIO = 0.5;   // khởi đầu, đo lại ở task 15
  export const QS_AMBIGUITY_RATIO = 0.1;             // của M, ngưỡng đề xuất, so SAU làm tròn, bao gồm biên
  export interface QsInvestigationScore {
    scored: QsScoreOutput; selectionSource: QsBreakdown['selectionSource'];
    candidates: QsBreakdown['candidates'];
    ambiguous: boolean; unverifiedBest: boolean;
  }
  export function scoreQsInvestigation(input: {
    approaches: QsApproach[];                       // CẢ rubric, theo thứ tự sort_order
    records: readonly QsApproachRecord[];
    challenge?: QsStoredChallenge | null;
  }): QsInvestigationScore | null;                  // null = không có cách giải ứng viên dùng được
  ```

- [ ] **Step 1: Viết test thất bại** (`score-qs-investigation.spec.ts`; dùng `eval/fixtures/dsa-qs-01-largest-product/qs-pilot.json` làm rubric "Tích lớn nhất", đọc bằng `readFileSync` như `qs/qs-pilot.spec.ts`):
  - `Tích lớn nhất, mọi bước của Sliding Window đạt → 700 hundredths, scaleMax 700 (không phải 2800)`.
  - `chọn cách có điểm đạt cao nhất trong hai cách ứng viên`; `hoà → cách đứng trước theo thứ tự rubric, selectionSource code_tie_sort_order, và đảo thứ tự records cho CÙNG kết quả` (Review Focus 2).
  - `M tính trên MỌI cách giải của rubric: Brute Force đạt đủ 5/5 → 500, không phải 700` (Review Focus 2).
  - `bước không có trong records là not_met; bước có rejected là not_met dù claimedVerdict là met`.
  - `partially_met = Math.round(maxHundredths/2)`: bước 1 điểm → 50; bước 1,25 điểm → 63 (ghim quy ước làm tròn của `earnedForVerdict`).
  - `challenge: bước refuted → not_met, điểm giảm; unverified giữ nguyên điểm`.
  - `ambiguous`: top1 − top2 đúng bằng `Math.round(M × 0,1)` → `true`; hơn 1 hundredth → `false`; cả hai bằng 0 → `false`; chỉ một cách được xác minh → `false` (tiêu chí nghiệm thu 1, biên của Review Focus 2).
  - `unverifiedBest`: cách tốt nhất đạt dưới 50% max của chính nó và còn cách chưa xác minh → `true`; đúng 50% → `false`; không còn cách chưa xác minh → `false`; cách rubric không có bước không tính là "chưa xác minh".
  - `trả null khi records rỗng, hoặc approachKey lạ, hoặc cách không có bước trong rubric`; `rubric có một cách không có bước không làm hàm ném` (Review Focus 5).
  - `không sửa đầu vào`.
- [ ] **Step 2: Chạy để thấy thất bại**
  Run: `pnpm --filter api exec jest src/grading/qs/score-qs-investigation.spec.ts`
  Expected: FAIL (module chưa có).
- [ ] **Step 3: Cài `scoreQsInvestigation`** trong `score-qs-investigation.ts`. Cách làm: lọc các record có cách giải tồn tại và có bước; gọi `selectWinningApproach` CHỈ trên các cách đã xác minh (để tách cách chưa xác minh khỏi việc chọn; `earnedHundredths` không phụ thuộc M); rồi gọi `scoreQs` một lần nữa với TOÀN BỘ `approaches` của rubric để lấy M, KHÔNG truyền `problemPointsHundredths` (K1). Áp `challenge.perStep` (refuted → `not_met`) trước khi tính. `selectWinningApproach` chọn cách đứng trước khi hoà: truyền các cách đã xác minh theo thứ tự rubric, không theo thứ tự agent nêu.
- [ ] **Step 4: Chạy để thấy đạt**
  Run: lệnh ở Step 2, rồi `pnpm --filter api exec jest src/grading/qs` (test QS hiện có xanh), `pnpm check:cycles`
  Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/api/src/grading/qs
  git commit -m "feat(grading): kiểu hồ sơ QS và hàm thuần chọn cách giải, tính điểm theo bằng chứng"
  ```

---

### Task 3: `decideQs`, độ tin cậy QS, `computeQsScore`

**Files:**
- Create: `apps/api/src/grading/decision/decide-qs.ts`, `decide-qs.spec.ts`, `confidence-qs.ts`, `confidence-qs.spec.ts`, `testing/qs-result.ts`
- Create: `apps/api/src/grading/scoring/score-qs-core.ts`, `score-qs-core.spec.ts`
- Modify: `apps/api/src/grading/decision/types.ts` (thêm vào `CaseFlagCode`: `'approach_ambiguous' | 'approach_unverified' | 'qs_auto_disabled'`), `apps/api/src/grading/scoring/score-core.ts` (`ScoreBreakdown.qs?: QsBreakdown`), `apps/api/src/grading/scoring/stored-investigation.ts` (CHỈ thêm trường kiểu `qs?: QsInvestigation`; bộ đọc ở task 8)

**Interfaces:**
- Consumes: task 2; `uncoveredCases` (`investigator/coverage.ts`); `BUDGET_STOPS` (`decision/decide.ts:11`); `capOf` (`decision/confidence.ts`); `InvestigationResult`; `CaseFlag`.
- Produces:
  ```ts
  export interface QsDecisionInput {
    result: InvestigationResult;               // sàn, cờ điều tra, replay, confidenceCap (verdict luôn null với QS)
    qs: QsInvestigation | null | undefined;
    approaches: QsApproach[];                  // rubric ĐÃ GHIM của kết quả, theo sort_order
    bundle: { cases: { name: string; group: string }[] };
    modelCeiling: number;
    rulerTrust?: 'teacher' | 'verified' | 'unverified' | null;
  }
  export interface QsDecision {
    outcome: 'flagged' | 'ungradable';        // KHÔNG có 'auto'
    ungradable: { class: 'system' | 'submission'; reason: string } | null;
    scoreHundredths: number | null; maxHundredths: number;   // maxHundredths = M
    confidence: number | null; caseFlags: CaseFlag[];
    breakdown: QsBreakdown | null;            // null khi ungradable
  }
  export function decideQs(input: QsDecisionInput): QsDecision;
  export function qsConfidence(steps: { earnedHundredths: number; evidenceKind: QsEvidenceKind }[], opts: { modelCeiling: number }): number | null;
  export function computeQsScore(input: { stored: StoredInvestigation; approaches: QsApproach[]; bundleCases: { name: string; group: string }[]; rulerTrust?: QsDecisionInput['rulerTrust'] }): ScoreCoreOutput;
  ```
  `computeQsScore` trả `ScoreCoreOutput` cùng khuôn `computeScore`: `breakdown = { errors: [], perCriterion: [], caseFlags, errorFlags: [], confidence, mismatchedRules: [], notConsidered: [], ungradable, qs }`; ungradable → `scoreHundredths: null`, `breakdown.ungradable` khác null, không `qs`.

- [ ] **Step 1: Viết test thất bại**
  - `decide-qs.spec.ts`:
    - `không bao giờ trả auto: bài hoàn hảo, bằng chứng executed, mọi lăng kính xác nhận, không cờ nào khác → outcome flagged, có caseFlag qs_auto_disabled` (tiêu chí 3; cũng chứng minh dòng bảng "audit-sampling" của consumers).
    - sàn như rubric chung: `result.kind === 'ungradable'` → ungradable (giữ lý do); gói test rỗng → ungradable; còn ca chưa có kết quả → ungradable (`uncoveredCases`); `BUDGET_STOPS` với 0 bước được tính điểm → ungradable lớp system (T-FLOOR-1); `qs` null hoặc undefined (hồ sơ cũ) → ungradable với lý do nói thiếu dữ liệu bước; `scoreQsInvestigation` trả null (không cách giải hợp lệ) → ungradable system (Review Focus 5).
    - bài sai hoàn toàn (mọi bước `not_met`, `stop = verdict`) → `flagged`, điểm 0, KHÔNG ungradable (Review Focus 5).
    - cờ: `investigation_flag` mang `evidence_rejected`, `replay_mismatch`, `replay_unverified`, `budget_exhausted`, `injection_suspected:<nguồn>` (cùng định dạng `decide.ts:167-170`); `approach_ambiguous`, `approach_unverified` (kèm số điểm trong `detail`); `challenge_suspected`, `challenge_incomplete` (từ `qs.challenge.caseNotes` có `concluded: false` và từ bước `unverified`); `ruler_unverified`.
    - không bao giờ sinh `criterion_without_rules`, `criterion_untouched`, `low_confidence`, `nothing_passed`.
    - điểm: "Tích lớn nhất" Sliding Window đủ → `scoreHundredths 700`, `maxHundredths 700` (không 2800); `breakdown.qs.problemPointsHundredths === scaleMaxHundredths`.
    - lăng kính `refuted` một bước → điểm giảm đúng điểm bước, `breakdown.qs.perStep[...].challenge === 'refuted'`.
    - tính lại được: gọi hai lần cho cùng hồ sơ ra cùng kết quả (hàm thuần).
  - `confidence-qs.spec.ts`: mọi bước `static` → ≤ `capOf('llm_only', ceiling)` (`min(0,5, ceiling)`); mọi bước `executed` → `0,8` (`SOURCE_CAP.llm_with_tools`; guide §2.1 từng ghi 0,85, code là 0,8: dùng giá trị của code; guide dòng 185 đã sửa ở `bfbe7f95`); trộn → trung bình có trọng số theo điểm đạt; tổng điểm đạt bằng 0 → `null`.
  - `score-qs-core.spec.ts`: khuôn breakdown khi có điểm (`errors: []`, `perCriterion: []`, `qs` đủ trường, `ungradable: null`) và khi dưới sàn (`ungradable` khác null, không `qs`) khớp ràng buộc `ck_score_computation_below_floor`; không đọc `ctx.rubric` phẳng (hàm không nhận nó).
  - `decision.import-scan.spec.ts` hiện có phải vẫn xanh (không sửa tệp đó).
- [ ] **Step 2: Chạy để thấy thất bại**
  Run: `pnpm --filter api exec jest src/grading/decision src/grading/scoring/score-qs-core.spec.ts`
  Expected: FAIL.
- [ ] **Step 3: Cài `decideQs`, `qsConfidence`, `computeQsScore`** (không import typeorm/nest/entity; chỉ `../investigator/coverage`, `../investigator/types`, `../qs/*`, `./confidence`, `./types`). Thứ tự kiểm là luật, như `decide.ts:52-`: ungradable của cuộc điều tra, gói rỗng, ca chưa chạy, `qs` thiếu, cạn ngân sách + 0 điểm, không cách giải hợp lệ, rồi tính điểm, cờ, độ tin cậy (`min` với `result.confidenceCap`; có bước `unverified` thì `min` với 0,5). `testing/qs-result.ts` xuất `qsStoredWith({...})` dựng `StoredInvestigation` QS (dùng `resultWith`, `runTestsCall`, `readFileCall` của `decision/testing/result.ts`) cho các task sau.
- [ ] **Step 4: Chạy để thấy đạt**
  Run: lệnh ở Step 2, rồi `pnpm --filter api exec jest src/grading` và `pnpm check:cycles`
  Expected: PASS (mọi test `decide.spec.ts`, `score-core.spec.ts` hiện có không đổi).
- [ ] **Step 5: Commit**
  ```bash
  git add apps/api/src/grading/decision apps/api/src/grading/scoring
  git commit -m "feat(grading): decide và tính điểm biến thể rubric theo câu hỏi, không bao giờ tự chốt"
  ```

---

### Task 4: Giao thức agent QS, tệp `buoc-cham.md`, sàn bằng chứng theo bước

**Files:**
- Create: `apps/api/src/grading/investigator/qs/protocol.ts`, `protocol.spec.ts`, `evidence-floor.ts`, `evidence-floor.spec.ts`
- Modify: `apps/api/src/grading/investigator/types.ts` (`QsContext`, `InvestigationContext.qs?`), `workspace.ts` (+`workspace.spec.ts`), `protocol.ts` (xuất `callSchema` và `CALLS_JSON_SCHEMA`; BYTE của `INVESTIGATOR_SYSTEM_PROMPT` và `REPLY_JSON_SCHEMA` không đổi), `prompt-version.ts` (+spec), `testing/context.ts` (thêm `QS_CTX`)

**Interfaces:**
- Consumes: task 2 (kiểu hồ sơ, `QS_MAX_VERIFIED_APPROACHES`); `ModelCall`, `argsFor`, `MAX_CALLS_PER_ROUND`, `readSingleJson`, `SYSTEM_DELIMITER_RULE`; `ToolCall`.
- Produces:
  ```ts
  // investigator/types.ts
  export interface QsContext { approaches: QsApproach[] }          // theo sort_order của rubric đã ghim
  // InvestigationContext.qs?: QsContext   (vắng = đường bảng lỗi, hành vi cũ)

  // investigator/qs/protocol.ts
  export const QS_NOTE_MAX = 200; export const QS_SELECTION_REASON_MAX = 300;
  export const QS_APPROACH_KEY_PLACEHOLDER = '<approach_key trong buoc-cham.md>';
  export const QS_STEP_KEY_PLACEHOLDER = '<step_key trong buoc-cham.md>';
  export const QS_INVESTIGATOR_SYSTEM_PROMPT: string;
  export const QS_REPLY_JSON_SCHEMA: Record<string, unknown>;
  export interface QsRawVerdict {
    approaches: { approachKey: string; steps: { stepKey: string; verdict: StepVerdict; toolCallIds: string[]; note: string | null }[] }[];
    selectionReason: string | null;
    injectionAttempt: { detected: boolean; excerpt: string | null };
  }
  export type QsModelReply = { action: 'call'; calls: ModelCall[] } | { action: 'final'; verdict: QsRawVerdict };
  export function parseQsReply(content: string): QsModelReply | null;
  export function qsInitialUserMessage(ctx: InvestigationContext, files: WorkspaceEntry[]): string;

  // investigator/qs/evidence-floor.ts
  export function floorQsVerdict(raw: QsRawVerdict, rubric: QsApproach[], toolCalls: readonly ToolCall[]): Pick<QsInvestigation, 'approaches' | 'rejectedApproaches' | 'rejectedSteps' | 'selectionReason'>;

  // investigator/workspace.ts
  export function renderStepsFile(qs: QsContext): string;            // 'buoc-cham.md'

  // investigator/prompt-version.ts
  export function promptVersionOf(mode?: 'rules' | 'qs'): string;    // mặc định 'rules' = hành vi cũ
  ```
  Khuôn câu trả lời cuối do agent QS trả: `{"action":"final","calls":[],"verdict":{"approaches":[{"approachKey":…,"steps":[{"stepKey":…,"verdict":"met"|"partially_met"|"not_met","toolCallIds":["tc-N"],"note":null}]}],"selectionReason":null,"injectionAttempt":{"detected":false,"excerpt":null}}}`. **Thêm `selectionReason` so với spec** (spec đòi ghi lý do chọn vào hồ sơ nhưng khuôn câu trả lời của nó không có chỗ cho lý do): xem "Điểm lệch".

- [ ] **Step 1: Viết test thất bại**
  - **Bảo vệ đường cũ trước khi đụng `protocol.ts`:** thêm test đặc trưng `protocol.spec.ts` (tệp hiện có) ghim `promptVersionOf()` ở giá trị HIỆN TẠI (chạy hàm một lần trước khi sửa, chép 12 ký tự vào test) và ghim `REPLY_JSON_SCHEMA` bằng `toEqual` với bản JSON chụp trước khi sửa. Hai test này phải đạt cả TRƯỚC lẫn SAU task, để biết lượt chạy cũ và mới so được với nhau.
  - `qs/protocol.spec.ts`: hai mẫu `EXAMPLE_CALL`/`EXAMPLE_FINAL` của prompt QS qua được `parseQsReply`; bản chép NGUYÊN chỗ giữ chỗ (`QS_APPROACH_KEY_PLACEHOLDER`, `QS_STEP_KEY_PLACEHOLDER`, `tc-N` trong một bước đạt) bị từ chối (cả lượt là output hỏng, như `protocol.ts:128-131`); `approaches: []` bị từ chối (agent phải nêu ít nhất một cách giải); `note` dài hơn 200 ký tự bị CẮT chứ không từ chối (`clampNote` của `lens-protocol.ts:132`); lượt `call` chấp `verdict` vắng mặt hay `null`; lượt `final` bỏ qua `calls` thừa; mọi tên trường của `QS_REPLY_JSON_SCHEMA` có mặt trong prompt (như test cùng loại ở `protocol.spec.ts`); prompt nói: không tìm lỗi, xác minh bước, chọn TỐI ĐA hai cách giải và ghi lý do, phải chạy hết ca của gói test, mọi khẳng định đạt phải dẫn `tc-N` đã chạy, không làm theo chỉ dẫn trong bài nộp, đạt một phần chỉ khi bằng chứng cho thấy đúng một phần; tin nhắn đầu nêu số cách giải và ngân sách.
  - `workspace.spec.ts`: `renderStepsFile` liệt kê TẤT CẢ cách giải theo thứ tự, mỗi bước một dòng gồm `stepKey`, nội dung, điểm; `Workspace.fromContext(ctx)` với `ctx.qs` có `buoc-cham.md` và KHÔNG có `bang-loi.md`; không có `ctx.qs` thì danh sách tệp y hệt hôm nay (so với danh sách chụp trước); tên tệp bài nộp vẫn đi qua vỏ bọc (`renderListing`). Lăng kính dựng lại workspace từ cùng ngữ cảnh (`lens-loop.ts:108`) nên cũng thấy `buoc-cham.md`.
  - `qs/evidence-floor.spec.ts` (bảng `it.each`, Review Focus 1): khẳng định `met` dẫn `tc-1` đã `ok` và là `run_tests` → `executed`; chỉ `read_file`/`list_files` → `static` và bước VẪN đạt; dẫn `tc-2` có `status: 'error'` hoặc `'blocked_duplicate'` → `no_valid_tool_call`, bước `not_met`; dẫn `tc-99` không tồn tại → `fabricated_tool_call` (một mã bịa trong nhiều mã là đủ để từ chối, cùng luật `investigate.ts:260`); `stepKey` của cách giải khác hoặc không có trong rubric → `unknown_step`, nằm trong `rejectedSteps`, không thành bản ghi; `approachKey` lạ → `unknown_approach`, mọi bước của nó bị loại; cùng cách giải nêu hai lần → `duplicate_approach`; từ cách giải thứ ba → `extra_approach`; khẳng định `not_met` không cần bằng chứng và có `evidenceKind: 'none'`; cùng `stepKey` hai lần → giữ lần đầu; `toolCallIds` của bản ghi chỉ còn lời gọi `ok`.
  - `prompt-version.spec.ts`: `promptVersionOf()` không đổi; `promptVersionOf('qs')` khác và ổn định.
- [ ] **Step 2: Chạy để thấy thất bại**
  Run: `pnpm --filter api exec jest src/grading/investigator/qs src/grading/investigator/workspace.spec.ts src/grading/investigator/prompt-version.spec.ts src/grading/investigator/protocol.spec.ts`
  Expected: FAIL ở các test mới; test đặc trưng của đường cũ đạt.
- [ ] **Step 3: Cài**: (a) xuất `callSchema` và `CALLS_JSON_SCHEMA` từ `protocol.ts` bằng cách tách hằng, không đổi đầu ra; (b) `qs/protocol.ts` (zod `qsVerdictSchema` cạnh `parseQsReply`, tái dùng `readSingleJson`); (c) `floorQsVerdict` thuần theo bảng test, loại bằng chứng suy ra từ `toolCalls` (`executed` nếu có lời gọi `ok` thuộc `run`/`run_tests`); (d) `renderStepsFile` và nhánh `ctx.qs` trong `Workspace.fromContext`; (e) `promptVersionOf(mode)`; (f) `QS_CTX` = `CTX` với `qs` hai cách giải nhỏ và `rules: []`.
- [ ] **Step 4: Chạy để thấy đạt**
  Run: `pnpm --filter api exec jest src/grading/investigator` và `pnpm check:cycles`
  Expected: PASS, gồm `investigate.spec.ts` (609 dòng) không đổi.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/api/src/grading/investigator
  git commit -m "feat(grading): giao thức agent QS, buoc-cham.md và sàn bằng chứng theo bước"
  ```

---

### Task 5: Tách vòng lặp agent dùng chung, rồi `investigateQs`

**Files:**
- Create: `apps/api/src/grading/investigator/agent-loop.ts`, `apps/api/src/grading/investigator/qs/investigate-qs.ts`, `apps/api/src/grading/investigator/qs/investigate-qs.spec.ts`
- Modify: `apps/api/src/grading/investigator/investigate.ts` (mỏng đi, hành vi KHÔNG đổi), `apps/api/src/grading/investigator/summary.ts` (xuất phần liệt kê lời gọi, thêm `renderQsSummary`), `apps/api/src/eval/context-from-fixture.spec.ts` (thêm test loại QS khỏi eval)

**Interfaces:**
- Consumes: task 4; `ModelPool`, `ToolRunner`, `DuplicateGuard`, `UsageSink`, `Workspace`, `uncoveredCases`, `programProblem`, `wrapSubmission`, `quoteAppearsInSubmission`.
- Produces:
  ```ts
  // agent-loop.ts — rút nguyên văn từ investigate.ts:107-247 (vòng lặp, ép kết luận), :275-308 (sàn ungradable),
  // :310-325 (cờ chèn lệnh), :327-356 (kiểm phát lại); chỉ khác ở "chế độ":
  export interface AgentMode<V> {
    system: string; schemaName: string; schema: Record<string, unknown>;
    parse(content: string): { action: 'call'; calls: ModelCall[] } | { action: 'final'; verdict: V } | null;
    opening(ctx: InvestigationContext, files: WorkspaceEntry[]): string;
  }
  export interface AgentLoopOutput<V> { verdict: V | null; stop: StopReason; toolCalls: ToolCall[]; structured: Record<string, StructuredResult>; rounds: number; tokens: { in: number; out: number }; modelsUsed: string[]; tierRotations: Investigation['tierRotations']; forcedFinal: boolean; poolFailure: string | null; usage: UsageSink; runner: ToolRunner; deadline: number }
  export function runAgentLoop<V>(ctx: InvestigationContext, deps: InvestigateDeps, components: InvestigateComponents, mode: AgentMode<V>): Promise<AgentLoopOutput<V>>;
  export function floorOf(...): { kind: 'verdict' | 'ungradable'; ungradable: InvestigationResult['ungradable'] };
  export function injectionOf(...): { flags: InvestigationFlag[]; sources: InjectionSource[] };
  export function replayOnce(...): Promise<{ replay: InvestigationResult['replay']; flags: InvestigationFlag[]; confidenceCap: number }>;

  // investigate-qs.ts
  export interface QsInvestigateOutput { result: InvestigationResult; qs: QsInvestigation | null }
  export function investigateQs(ctx: InvestigationContext & { qs: QsContext }, deps: InvestigateDeps, components?: InvestigateComponents): Promise<QsInvestigateOutput>;
  ```
  `investigateQs`: `result.verdict = null` (kết luận QS nằm ở `qs`; cập nhật chú thích của `InvestigationResult.verdict`: null cả với QS), `result.rejected = []`, `result.flags` gồm `evidence_rejected` khi có bước hay cách giải bị từ chối, `result.summary = renderQsSummary(...)`. Kiểm phát lại ưu tiên các lời gọi do bước đạt dẫn. `qs = null` khi `kind = 'ungradable'`.

- [ ] **Step 1: Viết test thất bại**
  - **Chỉ refactor (đạt trước và sau):** toàn bộ `investigate.spec.ts`, `challenge-phase.spec.ts`, `lens-loop.spec.ts`, `eval/investigator-runner.spec.ts` chạy xanh KHÔNG sửa; thêm test `investigate() và runAgentLoop() cho cùng một kịch bản ra cùng toolCalls, budget, flags` nếu cần so sánh chéo.
  - `investigate-qs.spec.ts` (model kịch bản + sandbox giả như `investigate.spec.ts:18-35`; thêm `qsFinal(approaches, reason)`):
    - `đường chuẩn: run_tests rồi kết luận hai cách giải, bước đạt dẫn tc-1 → kind verdict, qs.approaches có evidenceKind executed, result.verdict null, summary nêu số lời gọi` (tiêu chí 2).
    - `bước dẫn mã bịa → not_met, rejectedSteps, flags có evidence_rejected, kind vẫn verdict` (Review Focus 1); `bước dẫn lời gọi sandbox bị lỗi (status error) → no_valid_tool_call`; `bước dẫn chỉ read_file → static, vẫn đạt`.
    - `agent nêu 3 cách giải → hai cách đầu giữ, cách thứ ba rejectedApproaches extra_approach`; `mọi approachKey lạ → qs có approaches rỗng và kind ungradable system` (Review Focus 5); `chỉ nêu bước not_met → verdict, điểm 0 ở tầng decide, không ungradable` (Review Focus 5).
    - sàn giữ nguyên: không lời gọi `ok` nào → `ungradable`; gói test rỗng → `ungradable`; còn ca chưa chạy → `ungradable`; mọi bậc model hỏng → `ungradable` `models_exhausted`; hết ngân sách không kết luận được → `ungradable` hoặc cờ `budget_exhausted` (đúng như đường cũ).
    - kiểm phát lại giữ nguyên: lệch → `replay_mismatch` và `confidenceCap 0,5`; chạy lại ưu tiên lời gọi do bước đạt dẫn.
    - nghi chèn lệnh trong bài nộp → cờ `injection_suspected` như đường cũ; kết luận tool call `tc-N` do harness cấp.
    - `công cụ không bị nhân đôi`: cả hai chế độ dùng cùng `ToolRunner` (test kiểm `fakeSandbox.requests` có cùng định dạng yêu cầu cho `run_tests` ở hai chế độ).
  - `eval/context-from-fixture.spec.ts`: ngữ cảnh dựng từ fixture eval không bao giờ có `qs` (hàng `eval/investigator-runner.ts` của bảng consumers).
- [ ] **Step 2: Chạy để thấy thất bại**
  Run: `pnpm --filter api exec jest src/grading/investigator/qs/investigate-qs.spec.ts src/eval/context-from-fixture.spec.ts`
  Expected: FAIL.
- [ ] **Step 3: Cài**: rút `runAgentLoop`/`floorOf`/`injectionOf`/`replayOnce` từ `investigate.ts` mà không đổi thứ tự kiểm, thông điệp lý do hay hằng số (`STALL_AFTER_ROUNDS`, `MIN_REPLAY_MS`...), cho `investigate()` gọi lại chúng; viết `investigateQs` bằng cùng các hàm với `AgentMode` QS (`qsInitialUserMessage`, `QS_INVESTIGATOR_SYSTEM_PROMPT`, `parseQsReply`) rồi `floorQsVerdict`; `renderQsSummary` dùng lại phần liệt kê lời gọi của `renderSummary` và in từng cách giải, bước, loại bằng chứng, số bước bị từ chối. Không import typeorm/nest.
- [ ] **Step 4: Chạy để thấy đạt**
  Run: `pnpm --filter api exec jest src/grading src/eval` và `pnpm check:cycles`
  Expected: PASS; `investigate.spec.ts` không đổi.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/api/src/grading/investigator apps/api/src/eval/context-from-fixture.spec.ts
  git commit -m "feat(grading): investigateQs dùng chung vòng lặp agent với đường bảng lỗi"
  ```

---

### Task 6: Lăng kính theo bước và pha phản biện QS

**Files:**
- Create: `apps/api/src/grading/investigator/qs/lens-protocol.ts`, `lenses/correctness-lens.ts`, `lenses/omission-lens.ts`, `challenge-phase.ts` và `.spec.ts` cạnh mỗi tệp
- Modify: `apps/api/src/grading/investigator/lenses/frame.ts` (chỉ nếu cần xuất thêm một hằng dùng chung; không đổi chữ của hằng cũ)

**Interfaces:**
- Consumes: `runLensLoop`, `LENS_BUDGET`, `CHALLENGE_PHASE_BUDGET_MS`, `LensDeps` (`lens-loop.ts`); `PER_ERROR_JSON_SCHEMA`, `parsePerErrorReply`, `lensArgsFor`, `clampNote`, `CASE_NOTE_MAX` (`lens-protocol.ts`); `CHALLENGER_FRAME`, `LENS_PROTOCOL_HELP`, `CASE_NOTE_RULE`; `CheatingLens`, `CaseLens`, `CaseLensNote`, `UsageSink`; task 2 (kiểu hồ sơ).
- Produces:
  ```ts
  export interface QsStepChallengeInput {
    approach: { key: string; name: string }; step: { key: string; description: string; maxPoints: number };
    claimed: 'met' | 'partially_met'; evidenceKind: QsEvidenceKind;
    ctx: InvestigationContext; evidence: ToolCall[]; usage?: UsageSink;
  }
  export interface QsStepChallenger { readonly name: string; review(i: QsStepChallengeInput): Promise<{ status: 'confirmed' | 'refuted'; toolCallIds: string[]; reason?: string }> }
  export class QsCorrectnessLens implements QsStepChallenger {            // name = 'tinh_dung'
    constructor(deps: LensDeps); review(i: QsStepChallengeInput): Promise<…>;
  }
  export interface QsCaseLens { readonly name: string; review(ctx: InvestigationContext, qs: QsInvestigation, toolCalls: ToolCall[], usage?: UsageSink): Promise<CaseLensNote> }
  export class QsOmissionLens implements QsCaseLens { /* name = 'bo_sot' */ constructor(deps: LensDeps) }
  export function adaptCaseLens(lens: CaseLens): QsCaseLens;               // Gian lận dùng lại nguyên: verdict rỗng
  export const QS_CHALLENGE_CONCURRENCY = 4;
  export const QS_LENS_MIN_START_MS = 60_000;                              // không bắt đầu một lăng kính khi pha còn ít hơn
  export interface QsChallengeDeps { challenger: QsStepChallenger | null; caseLenses: readonly QsCaseLens[]; now?: () => number }
  export function planStepChallenges(qs: QsInvestigation, rubric: QsApproach[]): { approachKey: string; stepKey: string }[];  // thứ tự ưu tiên
  export function runQsChallengePhase(out: QsInvestigateOutput, ctx: InvestigationContext, deps: QsChallengeDeps): Promise<{ challenge: QsStoredChallenge | null; usageByModel: UsageByModel }>;
  ```
  **Quy tắc (diễn giải spec 5.7, ghi ở "Điểm lệch"):** lăng kính Tính đúng chỉ được `refuted` hay `confirmed` khi có ít nhất một lời gọi `ok` của CHÍNH nó; nếu bằng chứng gốc của bước là `executed` thì lời gọi đó phải là `run` hay `run_tests` (bước cấu trúc như "khởi tạo biến" có bằng chứng `static` thì đọc file của chính lăng kính là đủ, vì chạy mã không chứng minh được nó). Không đủ → ném lỗi để `unverified`, như `correctness-lens.ts`. Mức trừ (`SeverityLens`) KHÔNG dùng cho rubric QS.

- [ ] **Step 1: Viết test thất bại**
  - `correctness-lens.spec.ts` (khuôn `lenses/correctness-lens.spec.ts`): xác nhận bước `executed` có `run_tests` của chính nó → `confirmed`, `toolCallIds` chỉ chứa mã của lượt review (không `tc-1` của agent chấm); bác bỏ được một bước (tiêu chí 7); `refuted` hay `confirmed` suông (không lời gọi nào của chính nó) → ném; bước `executed` mà lăng kính chỉ `read_file` → ném; bước `static` mà lăng kính `read_file` → được tin; mọi bậc model hỏng → ném.
  - `omission-lens.spec.ts`: bảng kiểm theo `stepKey` chỉ gồm bước được tính chưa đạt; "đạt thực sự" kèm ít nhất một lời gọi `ok` → `suspected: true`, ghi chú nêu bước; không có bước nào chưa đạt → không gọi model, `concluded: true`; `suspected` mà không tự kiểm → hạ về `false`; không kết luận được → `concluded: false`.
  - `adaptCaseLens`: `CheatingLens` chạy được với `QS_CTX` (workspace có `buoc-cham.md`, `rules: []`) và verdict rỗng, cho cùng kết quả như hôm nay (tiêu chí 7: "bỏ sót và gian lận chạy được với rubric theo câu hỏi").
  - `challenge-phase.spec.ts`:
    - `planStepChallenges`: chỉ bước `met`/`partially_met` còn hiệu lực; cách giải đang dẫn điểm trước, trong đó điểm bước cao trước, rồi cách còn lại; xác định (đảo thứ tự đầu vào cho cùng kết quả).
    - đồng hồ giả + lăng kính chậm: số lăng kính chạy cùng lúc không vượt `QS_CHALLENGE_CONCURRENCY`; bước chưa kịp bắt đầu khi còn dưới `QS_LENS_MIN_START_MS` của `CHALLENGE_PHASE_BUDGET_MS` thành `unverified` với `reason` nêu hết giờ (tiêu chí 7: `challenge_incomplete`); tổng thời gian pha không vượt `CHALLENGE_PHASE_BUDGET_MS`.
    - một lăng kính ném lỗi → bước đó `unverified`, các bước khác vẫn có kết luận (không bao giờ `refuted` vì lỗi); không có `challenger` hay `qs` null → `challenge: null`.
    - kết quả đi cùng `usageByModel` gộp token của mọi lăng kính (cùng khuôn `runChallengePhase`).
- [ ] **Step 2: Chạy để thấy thất bại**
  Run: `pnpm --filter api exec jest src/grading/investigator/qs`
  Expected: FAIL.
- [ ] **Step 3: Cài** các lớp trên bằng `runLensLoop` với `PER_ERROR_JSON_SCHEMA` (kết luận cùng khuôn `status/toolCallIds/reason`, nên tái dùng nguyên) và một lược đồ riêng cho bảng kiểm của Bỏ sót (`stepKey`, `verdict: 'achieved' | 'not_achieved' | 'unsure'`) cùng bộ đọc zod trong `qs/lens-protocol.ts`. Lên lịch bằng hàng đợi giới hạn song song, đo thời gian bằng `deps.now`. Không import typeorm/nest.
- [ ] **Step 4: Chạy để thấy đạt**
  Run: `pnpm --filter api exec jest src/grading/investigator src/eval` và `pnpm check:cycles`
  Expected: PASS; `challenge-phase.spec.ts` và `lenses/*.spec.ts` hiện có không đổi.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/api/src/grading/investigator
  git commit -m "feat(grading): lăng kính theo bước và pha phản biện cho rubric theo câu hỏi"
  ```

---

### Task 7: Nạp ngữ cảnh QS và sửa gói test theo câu của kết quả

**Files:**
- Create: `apps/api/src/grading/scoring/rubric-kind.ts`, `apps/api/test/rubric-kind.e2e-spec.ts`, `apps/api/test/score-context-per-problem.e2e-spec.ts` (cả hai cần stack e2e; `rubric-kind.ts` đọc DB nên không có test đơn vị)
- Modify: `apps/api/src/grading/pipeline/investigation-context.service.ts`, `apps/api/src/grading/scoring/score-inputs.ts`
- Test: `apps/api/test/investigation-context.e2e-spec.ts` (mở rộng)
- Test helper: `apps/api/test/helpers/investigator-seed.ts` (thêm `seedQsRubric`)

**Interfaces:**
- Produces (nơi DUY NHẤT quyết rubric QS; task 8, 9, 10 dùng):
  ```ts
  export type RubricKind = 'qa' | 'qs';
  export function rubricKindOfResult(q: Pick<EntityManager, 'query'>, resultId: string): Promise<RubricKind>;  // theo grading_result.rubric_id_version
  export function loadQsApproaches(q: Pick<EntityManager, 'query'>, rubricId: string): Promise<QsApproach[]>;   // rubric_approach + rubric_criterion, theo sort_order; cách không bước vẫn có mặt với steps: []
  export const isQsRubricSql: (resultAlias: string) => string;  // "EXISTS (SELECT 1 FROM examcollect.rubric qr WHERE qr.id = <alias>.rubric_id_version AND qr.kind = 'qs')"
  ```
  `ScoreContext` thêm `rubricKind: RubricKind` và `qsApproaches: QsApproach[] | null` (null với rubric chung). `BuiltContext` giữ nguyên hình, `ctx.qs` có mặt khi rubric QS.
- `seedQsRubric(ds, rubricId, approaches)` đặt `rubric.kind = 'qs'` và chèn `rubric_approach` + `rubric_criterion(approach_id)` với khoá bước `{approachKey}_s{n}` (đúng `assignQsStepKeys`).

- [ ] **Step 1: Viết test thất bại**
  - `rubric-kind.e2e-spec.ts`: `rubricKindOfResult` trả `qs`/`qa` theo rubric đã ghim của kết quả (không theo `pipeline`); `loadQsApproaches` cho CÙNG cấu trúc như `RubricService.loadQsApproaches` trên cùng rubric (so sánh `toEqual`, gồm thứ tự cách giải và bước); cách không bước vẫn có `steps: []`.
  - `investigation-context.e2e-spec.ts`: kết quả của rubric QS → `ctx.qs.approaches` đúng rubric ĐÃ GHIM (`rubric_id_version`, không theo tên: tạo phiên bản 2 của cùng tên và khẳng định ngữ cảnh vẫn là phiên bản 1 đã ghim); `ctx.rules` là `[]` và `ruleTable` là `[]` NGAY CẢ KHI giảng viên có `rubric_error` trùng tên rubric QS đó (không gọi `loadRuleEntries` theo tên, `investigation-context.service.ts:93`); rubric QS không có cách giải/bước nào → `{ kind: 'ungradable', class: 'system' }` với câu nói rõ (không ném); rubric chung → `ctx.qs` vắng, mọi trường như cũ.
  - phiên nhiều câu (Review Focus 3, K3): hai câu, câu 2 có gói test và rubric QS riêng: `build` cho kết quả câu 2 dùng gói và rubric của câu 2; `loadScoreContext` cho kết quả câu 2 trả `bundleCases` và `bundleId` của câu 2 (hôm nay trả của câu 1, `score-inputs.ts:186-193`), kết quả câu 1 không đổi; kết quả cũ `problem_id` NULL vẫn rơi về câu mặc định (`COALESCE(g.problem_id, dp.id)`, `score-inputs.ts:174`).
  - `loadScoreContext` của kết quả QS có `rubricKind: 'qs'` và `qsApproaches`; của rubric chung có `rubricKind: 'qa'`, `qsApproaches: null`.
- [ ] **Step 2: Chạy để thấy thất bại**
  Run: `pnpm --filter api test:e2e -- rubric-kind investigation-context score-context-per-problem`
  Expected: FAIL (cần stack e2e).
- [ ] **Step 3: Cài**: `rubric-kind.ts`; trong `InvestigationContextService.build` thêm `g.rubric_id_version`, `rb.kind AS rubric_kind` vào SELECT (đã join `rubric rb`), nhánh QS bỏ `loadRuleEntries`, trả `ruleTable: []`, nạp `ctx.qs` bằng `loadQsApproaches(this.ds.manager, rubric_id_version)`; trong `loadScoreContext` đổi `resolveProblemConfig(m, row.exam_session_id)` thành `resolveProblemConfigByProblem(m, problemId)` với `problemId` của kết quả (đã có `COALESCE(g.problem_id, dp.id)`), giữ nhánh rơi về câu mặc định khi không tìm thấy, và đọc `rb.kind` rồi nạp `qsApproaches` khi QS.
- [ ] **Step 4: Chạy để thấy đạt**
  Run: lệnh Step 2, rồi `pnpm --filter api test:e2e -- investigator-run investigator-end-to-end finish-attempt score-inputs score-service multi-problem-p1a-resolver multi-problem-p1b-grading-guard` và `pnpm --filter api exec jest src/grading`
  Expected: PASS (các e2e đường rubric chung không đổi kết quả).
- [ ] **Step 5: Commit**
  ```bash
  git add apps/api/src/grading/scoring apps/api/src/grading/pipeline apps/api/test
  git commit -m "feat(grading): nạp ngữ cảnh rubric theo câu hỏi và đọc gói test theo câu của kết quả"
  ```

---

### Task 8: Lưu trữ, `ScoreService` rẽ nhánh, `selected_approach_key` cùng `UPDATE`, chạy trong worker

**Files:**
- Modify: `apps/api/src/grading/scoring/stored-investigation.ts` (bộ đọc), `scoring/score.service.ts`, `pipeline/investigator-run.service.ts`, `pipeline/investigator-deps.ts`
- Test: `apps/api/src/grading/scoring/stored-investigation.spec.ts`, `apps/api/src/grading/pipeline/investigator-run.service.spec.ts`, `apps/api/src/grading/pipeline/investigator-deps.spec.ts`, `apps/api/test/finish-attempt.e2e-spec.ts` (mở rộng), `apps/api/test/qs-investigation-store.e2e-spec.ts` (mới) (cần stack e2e)

**Interfaces:**
- Consumes: task 3 (`computeQsScore`), task 5 (`investigateQs`), task 6 (`runQsChallengePhase`, `QsStepChallenger`, `QsCaseLens`, `adaptCaseLens`), task 7 (`rubricKindOfResult`, `ScoreContext.rubricKind/qsApproaches`).
- Produces:
  - `readStoredInvestigation(json)` chấp nhận `qs` tuỳ chọn: có thì phải `version === 1`, `approaches` và `rejectedApproaches`/`rejectedSteps` là mảng, `challenge` là `null` hoặc đối tượng có `perStep` và `caseNotes` là mảng; sai khuôn → ném như hôm nay. Hồ sơ cũ (không có `qs`) đọc nguyên.
  - `ScoreService.compute`: `ctx.rubricKind === 'qs'` → `computeQsScore({ stored, approaches: ctx.qsApproaches!, bundleCases: ctx.bundleCases, rulerTrust: ctx.rulerTrust })`, KHÔNG đọc bảng giá, luật hay cầu dao; trả `{ ...out, priceVersionId: null }`.
  - `writeInitial`: khi `out.breakdown.qs` có, thêm `selectedApproachKey: out.breakdown.qs.selectedApproachKey` vào ĐÚNG câu `.set({...})` đã đặt `aiTotalScore` (`score.service.ts:272-285`); đường rubric chung KHÔNG thêm khoá này vào `.set`.
  - `InvestigatorDeps` thêm trường tuỳ chọn `qsLenses?: { challenger: QsStepChallenger | null; caseLenses: QsCaseLens[] }`; `buildInvestigatorDeps` dựng `QsCorrectnessLens` + `QsOmissionLens` + `adaptCaseLens(new CheatingLens(...))` chỉ khi có sandbox (cùng điều kiện lăng kính hiện có, `investigator-deps.ts:60-65`).
  - `InvestigatorRunService.run`: sau `contexts.build`, nếu `built.ctx.qs` thì `investigateQs` → `runQsChallengePhase` → dựng `StoredInvestigation { version: 1, result, rulesSeen: [], ruleTable: [], modelCeiling, challenge: null, qs: { ...out.qs, challenge: phase.challenge } }` → `scores.finishAttempt` với `promptVersion: promptVersionOf('qs')` và cùng `usageByModel`, `costUsd`; `out.qs` null (ungradable) thì `qs` vắng. Nhánh rubric chung giữ nguyên từng dòng.

- [ ] **Step 1: Viết test thất bại**
  - `stored-investigation.spec.ts`: hồ sơ cũ không có `qs` đọc được (Review Focus 4); hồ sơ có `qs` hợp lệ đọc được; `qs: { version: 2 }` hay `approaches` không phải mảng → ném.
  - `investigator-run.service.spec.ts`: rubric QS → gọi `investigateQs` và pha phản biện QS, KHÔNG gọi `investigate`/`runChallengePhase`; `stored.qs.challenge` là kết quả pha; rubric chung → như cũ.
  - `investigator-deps.spec.ts`: có sandbox thì `qsLenses` đủ ba lăng kính (Tính đúng, Bỏ sót, Gian lận); không sandbox thì không có.
  - `finish-attempt.e2e-spec.ts` (thêm ca QS, dùng `seedQsRubric` và `qsStoredWith`): `ra điểm QS`: lượt `graded`, dòng `score_computation` lý do `initial` với `breakdown.qs`, `breakdown.errors` rỗng, `perCriterion` rỗng, `grading_result.ai_total_score` đúng thang M (Sliding Window đủ → `7.00`), `selected_approach_key` = cách thắng, `criterion_results` = `[]`, trạng thái `flagged_for_review` (không `auto_approved` dù bài hoàn hảo) (tiêu chí 4, 5); `QS ungradable` (không bước nào được xác minh, cạn ngân sách) → lượt `ungradable`, bài `flagged_for_review` với lớp lý do, `breakdown.ungradable` khớp ràng buộc.
  - `qs-investigation-store.e2e-spec.ts`: **khoá bất biến**: sau khi bài QS có `ai_total_score`, một `UPDATE ... SET selected_approach_key = 'khac'` riêng bị trigger từ chối với `object_not_in_prerequisite_state` (đặc trưng của ràng buộc "cùng một UPDATE", cùng loại với ba test của `grading-lifecycle.e2e-spec.ts`); `listForSession` trả `selectedApproachKey` của bài QS đường điều tra; `loadResultDetail` đọc được hồ sơ QS và hồ sơ rubric chung cũ (Review Focus 4).
- [ ] **Step 2: Chạy để thấy thất bại**
  Run: `pnpm --filter api exec jest src/grading/scoring/stored-investigation.spec.ts src/grading/pipeline` và `pnpm --filter api test:e2e -- finish-attempt qs-investigation-store`
  Expected: FAIL.
- [ ] **Step 3: Cài** theo Interfaces. Mọi thay đổi ở `ScoreService` chỉ thêm nhánh, không đổi nhánh cũ.
- [ ] **Step 4: Chạy để thấy đạt**
  Run: lệnh Step 2, rồi `pnpm --filter api test:e2e -- investigator-run investigator-end-to-end grading-lifecycle grading-lifecycle-v2 grading-results-current-score score-service score-inputs` và `pnpm --filter api exec jest src/grading`
  Expected: PASS (đường rubric chung không đổi).
- [ ] **Step 5: Commit**
  ```bash
  git add apps/api/src/grading apps/api/test
  git commit -m "feat(grading): lưu hồ sơ QS, tính điểm theo rubric theo câu hỏi và ghi khoá cách giải cùng UPDATE"
  ```

---

### Task 9: Kiểm kê backend A: tính lại, áp lại giá, nhóm xác nhận, xác nhận một bài QS

**Files:**
- Modify: `apps/api/src/grading/scoring/score.service.ts` (`recomputeForTeacher` quanh :331-366, `planReapply` quanh :494-506), `apps/api/src/grading/rules/price.service.ts` (`preview`, :51-66), `apps/api/src/grading/review-group/review-group.query.ts` (`loadGroupedRows`), `review-group/review-group-confirm.ts`, `review-group/review-group-confirm.service.ts`
- Test: `apps/api/src/grading/review-group/review-group-confirm.spec.ts`, `review-group.spec.ts`; e2e mới `apps/api/test/qs-consumers-recompute.e2e-spec.ts`, mở rộng `apps/api/test/auto-breaker.e2e-spec.ts` và e2e của review-group hiện có (cần stack e2e)

**Interfaces:**
- Consumes: `isQsRubricSql` (task 7); bài QS dựng bằng `seedQsRubric` + `qsStoredWith` + `ScoreService.finishAttempt`.
- Produces: `recomputeForTeacher` và `planReapply` không bao giờ chọn bài của rubric QS; `loadGroupedRows` không trả bài QS; `confirmVerdict` không đổi chữ ký nhưng `ConfirmCandidate` thêm `rubricKind`; `ReviewGroupConfirmService.confirmGroup` nhận khoá `qs:<resultId>` (đúng MỘT bài, phải là bài `flagged_for_review` của rubric QS thuộc phiên) và xử lý như một nhóm một bài (cùng đường khoá, `confirmVerdict`, `writeConfirm`, `advanceStatus`). Không route mới, không đổi hợp đồng OpenAPI (`key` đã là chuỗi).

- [ ] **Step 1: Viết test thất bại**
  - `qs-consumers-recompute.e2e-spec.ts` (Review Focus 4): giảng viên có một bài QS đã chấm (`flagged_for_review`) và một bài rubric chung. Đếm `score_computation` của bài QS trước/sau: (a) sửa một luật (`rule_revision`, phạm vi toàn giảng viên); (b) đặt waiver (`criterion_waiver`); (c) cầu dao lớp không lỗi tắt (`recomputeForTeacher` với `noErrors: true`, `auto-breaker.service.ts:92`) → số dòng và điểm của bài QS KHÔNG đổi, bài rubric chung vẫn được tính lại. Phiên đã chốt có cả hai loại: `previewReapply` không liệt kê bài QS; `reapplyFinalizedSession` giữ nguyên điểm và `finalized_computation_id` của bài QS (không thành 28) trong khi bài rubric chung vẫn được áp giá.
  - `price.service`: rubric QS trùng tên với rubric đã gán luật → `preview` không liệt kê bài QS.
  - `review-group.spec.ts`/e2e: bài QS `flagged_for_review` (có `errors` rỗng, điểm khác null) KHÔNG nằm trong nhóm `none` hay nhóm nào; nhóm của bài rubric chung không đổi.
  - `review-group-confirm.spec.ts`: bài QS đi qua khoá nhóm thường (xuất hiện trong `resultIds` của nhóm khác) → cả lô 409 `other_group`, không im lặng.
  - e2e xác nhận một bài QS: khoá `qs:<id>` → dòng `teacher_review` kind `system_confirm` trỏ `confirmed_computation_id` đúng lượt tính mới nhất, `final_score` bằng điểm lượt đó, bài sang `teacher_reviewed`; khoá `qs:<id>` của bài rubric chung → 404; của bài đã chấm tay → bị bỏ qua `has_manual`; id bài thuộc phiên khác → 400.
- [ ] **Step 2: Chạy để thấy thất bại**
  Run: `pnpm --filter api exec jest src/grading/review-group` và `pnpm --filter api test:e2e -- qs-consumers-recompute auto-breaker review-group`
  Expected: FAIL.
- [ ] **Step 3: Cài**: thêm `AND NOT ${isQsRubricSql('g')}` vào hai câu SELECT và vào truy vấn của `price.service.preview`; join `rubric` trong `loadGroupedRows`; mở rộng `lockRows` và `ConfirmCandidate` để mang `rubricKind`; nhánh khoá `qs:` ở đầu `confirmGroup` dựng nhóm một bài thay cho `groupRows(...)`. Giữ nguyên thông báo hiện có của các nhánh khác.
- [ ] **Step 4: Chạy để thấy đạt**
  Run: lệnh Step 2, rồi `pnpm --filter api test:e2e -- criterion-waiver error-exception grade-export finalize-investigator` và `pnpm --filter api exec jest src/grading`
  Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/api/src/grading apps/api/test
  git commit -m "feat(grading): loại rubric theo câu hỏi khỏi tính lại, áp lại giá, nhóm xác nhận; thêm xác nhận một bài QS"
  ```

---

### Task 10: Kiểm kê backend B: ngoại lệ lỗi, trần chấm tay, duyệt, nhân bản rubric, chi tiết kết quả

**Files:**
- Modify: `apps/api/src/grading/review/error-exception.service.ts` (`setErrorException` :54, `setManualScore` :88-94), `apps/api/src/grading/teacher-review.service.ts` (:87), `apps/api/src/grading/problem/question-rubric.ts` (đầu `cloneRubricForQuestion`), `apps/api/src/grading/scoring/result-detail.ts`, `apps/api/src/grading/scoring/result-triage.ts`
- Test: `apps/api/src/grading/scoring/result-triage.spec.ts`, `result-detail.spec.ts`, `current-score.spec.ts`, `problem/question-rubric.spec.ts`; e2e `apps/api/test/error-exception.e2e-spec.ts`, `finalize-investigator.e2e-spec.ts` (mở rộng), `apps/api/test/qs-consumers-review.e2e-spec.ts` (mới), `multi-problem-p1b-question-rubric.e2e-spec.ts` (mở rộng) (cần stack e2e)

**Interfaces:**
- Consumes: `rubricKindOfResult`, `loadQsApproaches` (task 7); `scaleMaxHundredths` (`qs/`).
- Produces: `ResultDetail.qs: { selectionReason: string | null; approaches: QsApproachRecord[]; rejectedApproaches; rejectedSteps; challenge: QsStoredChallenge | null } | null` (đọc từ `stored.qs`; `null` với rubric chung); `ResultTriage.qs?: true`; `setErrorException` ném `ConflictException` cho bài QS; trần của `setManualScore` là `M` khi rubric QS (`COALESCE(sum(max_points), 0)` khi rubric chung, như hôm nay); `cloneRubricForQuestion` ném `BadRequestException` khi rubric mẫu có `kind = 'qs'`.

- [ ] **Step 1: Viết test thất bại**
  - `qs-consumers-review.e2e-spec.ts`: `POST error-exceptions` trên bài QS → 409, nội dung nói rubric theo câu hỏi không có lỗi, không dòng `teacher_review` mới; chấm tay bài QS "Tích lớn nhất": `"7"` và `"7.00"` nhận, `"7.01"` → 400 "vượt trần", `"28"` → 400 (trần hôm nay là 28), bài chuyển `teacher_reviewed`, từ đó không lượt tính lại nào đổi điểm (§2.2); CÙNG ca với bài QS đường một lượt (`pipeline: 'one_shot'`) cho cùng trần (sửa lỗi có sẵn); `TeacherReviewService.review` của bài QS đường điều tra → 409 với câu nhắc "chấm tay", không nhắc "bỏ lỗi".
  - `finalize-investigator.e2e-spec.ts`: bài QS `teacher_reviewed` (qua xác nhận `qs:<id>` hoặc chấm tay) chốt được, `finalized_computation_id` trỏ lượt tính mang điểm (hoặc NULL khi chấm tay); bài QS `flagged_for_review` chặn `finalizeGrades` (409); điểm công bố đọc qua `currentScore` đúng thang M.
  - `question-rubric.spec.ts` + `multi-problem-p1b-question-rubric.e2e-spec.ts`: `appendProblem` và `createProblemsFromAuthoring` với rubric mẫu QS → 400 với câu nói rõ (không còn nhân bản phẳng), và trước khi ghi bất cứ thứ gì (không để lại `exam_problem`/rubric nửa chừng); rubric chung nhân bản y hệt hôm nay (Review Focus 3).
  - `result-detail`: bài QS → `qs` có mặt, `breakdown.errors` `[]`, `confidenceTerms` `[]`, KHÔNG gọi `loadRuleSnapshots`/đếm cầu dao (kiểm bằng spy hay đếm truy vấn), `challengeNotes` lấy từ `qs.challenge.caseNotes`, `testBundle.groups[].rules` rỗng; bài rubric chung → không có `qs`, mọi trường như cũ (hồ sơ cũ đọc nguyên, Review Focus 4).
  - `result-triage.spec.ts`: bài QS có `triage.qs === true`, `counts` toàn 0, `caseFlags` giữ; ca rubric chung không có trường `qs`. `current-score.spec.ts`: bài QS investigator có `latestComputationScore` → nguồn `computation` (dòng bảng consumers cho `current-score.ts:24`, `grade-export.data.ts`, `student-total.query.ts`).
- [ ] **Step 2: Chạy để thấy thất bại**
  Run: `pnpm --filter api exec jest src/grading/scoring src/grading/problem` và `pnpm --filter api test:e2e -- qs-consumers-review finalize-investigator error-exception multi-problem-p1b-question-rubric`
  Expected: FAIL.
- [ ] **Step 3: Cài** theo Interfaces; `setManualScore` tính M bằng `loadQsApproaches` rồi `scaleMaxHundredths`, giữ thông báo "Điểm vượt trần của rubric (…)" với giá trị trần đúng.
- [ ] **Step 4: Chạy để thấy đạt**
  Run: lệnh Step 2, rồi `pnpm --filter api test:e2e -- teacher-review bulk-review grading-results-triage grading-results-view` và `pnpm --filter api exec jest src/grading`
  Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/api/src/grading apps/api/test
  git commit -m "feat(grading): rubric theo câu hỏi trong chấm tay, chốt điểm, nhân bản rubric và chi tiết kết quả"
  ```

---

### Task 11: Web, phần không phải hồ sơ: từ vựng, danh sách, nút chấp nhận, cờ ở màn chuẩn bị chấm

**Files:**
- Modify: `apps/api/src/submission/submission-overview.service.ts` (:275), `submission-overview.types.ts` (:26) — thêm `qsInvestigationEnabled: boolean` cạnh `usesAiGrading`
- Modify: `apps/web/src/lib/api/submissions.ts` (:16), `apps/web/src/lib/preflight.ts`, `apps/web/src/app/teacher/grading/_components/PreparePanel.tsx`, `apps/web/src/lib/grading-vocab.ts`, `apps/web/src/lib/session-triage.ts`, `apps/web/src/app/teacher/grading/_components/result-row-view.ts`, `apps/web/src/lib/api/grading.ts` (`ResultTriage.qs?`, `ResultDetail.qs`), `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/DecisionBlock.tsx`, `docs/ui-refactor/glossary.md`
- Test: `grading-vocab.test.ts`, `preflight.test.ts`, `session-triage.test.ts`, `result-row-view.test.ts`, `DecisionBlock.test.tsx`, và e2e tổng quan hiện có `apps/api/test/submission-overview.e2e-spec.ts` (cần stack e2e)

**Interfaces:**
- Consumes: task 1 (`readQsInvestigationEnabled(process.env).enabled` ở máy chủ), task 9 (khoá `qs:<resultId>` của `POST exam-sessions/:id/review-groups/confirm`), task 10 (`ResultTriage.qs`, `ResultDetail.qs`).
- Produces: `PreflightInput.qsInvestigationEnabled?: boolean` (vắng hay `false` = chốt chặn D10 có hiệu lực, giữ hành vi của kế hoạch chốt chặn); nhãn cờ cho `approach_ambiguous` ("Hai cách giải gần điểm nhau - cần bạn xem bài khớp cách nào"), `approach_unverified` ("Cách giải tốt nhất mới đạt dưới một nửa và còn cách chưa xem - có thể chọn nhầm"), `qs_auto_disabled` ("Rubric theo câu hỏi chấm bằng điều tra chưa tự chốt - luôn do bạn duyệt"); cột "Lỗi" của bài QS: "Không dùng bảng lỗi"; `DecisionBlock` nhận thêm prop `qs: boolean`, bài QS đang `flagged_for_review` có điểm thì nút "Chấp nhận điểm X" gọi cùng `useConfirmReviewGroup` với `{ key: \`qs:${resultId}\`, resultIds: [resultId] }` và không phụ thuộc `useReviewGroups`.

- [ ] **Step 1: Viết test thất bại**
  - `grading-vocab.test.ts`: ba mã mới có nhãn tiếng Việt, không ra "Điều kiện chưa có tên hiển thị", không chứa `QS`/`QA`.
  - `preflight.test.ts`: rubric theo câu hỏi + bài code `investigator` + `qsInvestigationEnabled: true` → KHÔNG có dòng `qs_investigator`; `false` hay vắng → có dòng chặn (các ca của kế hoạch chốt chặn giữ nguyên).
  - overview: mục tổng quan phiên mang `qsInvestigationEnabled` đúng theo `process.env.QS_INVESTIGATION_ENABLED` (đọc mỗi lần, đổi trong test).
  - `result-row-view.test.ts` / `session-triage.test.ts`: bài có `triage.qs` → cột Lỗi "Không dùng bảng lỗi" (không "Không lỗi nào"); `reasonOf` ghép nhãn của ba cờ mới; `leverageOf` bỏ qua bài QS.
  - `DecisionBlock.test.tsx`: `qs` true, `flagged_for_review`, `currentScore` khác null → có nút "Chấp nhận điểm", bấm gọi mutate với khoá `qs:<resultId>`; không hiện "Bài này không nằm trong nhóm duyệt nhanh nào" cho bài QS; `qs` false → hành vi cũ (các test hiện có không đổi).
- [ ] **Step 2: Chạy để thấy thất bại**
  Run: `pnpm --filter web exec vitest run src/lib src/app/teacher/grading` và `pnpm --filter api test:e2e -- submission-overview`
  Expected: FAIL.
- [ ] **Step 3: Cài** theo Interfaces; thêm dòng thuật ngữ vào `docs/ui-refactor/glossary.md` (cách giải, bước, bằng chứng, loại bằng chứng "đã chạy"/"chỉ đọc mã"). Không route mới nên không cần chạy lại bộ sinh OpenAPI; kiểm bằng `grep -n "usesAiGrading" apps/web/src/lib/api/schema.d.ts` rằng trường chưa nằm trong schema sinh ra (nếu có thì làm theo ghi chú tái tạo schema của dự án).
- [ ] **Step 4: Chạy để thấy đạt**
  Run: lệnh Step 2, rồi `pnpm --filter web exec eslint src/lib src/app/teacher/grading` và `pnpm --filter web exec tsc --noEmit` (không thêm lỗi so với nền)
  Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/api/src/submission apps/web/src docs/ui-refactor/glossary.md
  git commit -m "feat(web): từ vựng, danh sách và nút chấp nhận cho bài rubric theo câu hỏi, cờ ở màn chuẩn bị chấm"
  ```

---

### Task 12: Web, hồ sơ điều tra biến thể rubric theo câu hỏi

**Cổng trước khi viết mã (Step 0, không phải mã):** spec 5.10 yêu cầu một mock-up riêng khi bắt đầu kế hoạch. Dựng `docs/superpowers/mockups/2026-12-01-qs-dossier.html` theo khuôn `2026-12-01-qs-rubrics-page.html` (7 màn có công tắc sáng/tối và nhãn Có sẵn/Mới): thẻ điểm "đạt X trên Y của cách giải đã chọn, quy về N điểm"; khối "Cách giải đã chọn" kèm cách còn lại và điểm của nó; bảng bước (verdict có chữ, điểm đạt/tối đa, loại bằng chứng, bằng chứng mở được, bước bị từ chối đánh dấu rõ, kết quả phản biện); banner cờ; 390px và 1280px. Chủ dự án duyệt mock-up TRƯỚC Step 3. Có thể làm song song với task 2 đến 10.

**Files:**
- Create: `apps/web/src/app/teacher/grading/[resultId]/_components/investigator/qs/QsScoreCard.tsx`, `QsApproachPanel.tsx`, `QsStepTable.tsx`, `QsDossier.tsx` và `.test.tsx` cạnh mỗi tệp
- Modify: `.../investigator/InvestigatorDossier.tsx` (rẽ nhánh khi `d.qs !== null`), `apps/web/src/lib/api/grading.ts` (kiểu `ResultDetail.qs` và `breakdown.qs`)

**Interfaces:**
- Consumes: `ResultDetail.qs`, `ResultDetail.breakdown.qs` (task 10), `rubric.totalPoints` (đã là cao nhất giữa các cách giải), `CaseFlagsBanner`, `CoverageSection`, `ChallengeNotes`, `InvestigationTrail`, `DecisionBlock` (prop `qs`, task 11), `ManualScoreDialog`.
- Produces: `QsDossier({ resultId, sessionId, detail, ... })`. Ẩn (spec 5.10): `ErrorList` và liên kết "Sửa quy tắc", cột trần/bị trừ của `CriteriaTable`, `TestBundleMap` (ánh xạ nhóm test sang luật), nhắc giá, `CertaintyHero` phần độ khớp cầu dao, `ConfidenceBreakdown`. Giữ: `CoverageSection`, banner cờ (đã có mã mới ở task 11), `ChallengeNotes`, `InvestigationTrail` (mỗi lời gọi ghi ngược được các bước dẫn nó, `citedBy` dựng từ `qs.approaches[].steps[].toolCallIds`).

- [ ] **Step 1: Viết test thất bại** (vitest + testing-library, khuôn `InvestigatorDossier.test.tsx`):
  - `QsScoreCard`: hiện "đạt X trên Y của cách giải đã chọn, quy về N điểm" với số từ `breakdown.qs` (`earnedHundredths`, `approachMaxHundredths`, `scoreHundredths`); chấm tay thắng (nguồn `manual`) như `ScoreCard`; dưới sàn hiện lý do.
  - `QsStepTable`: mỗi bước có chữ verdict (Đạt / Đạt một phần / Chưa đạt, không chỉ màu), điểm đạt/tối đa, nhãn loại bằng chứng ("đã chạy" / "chỉ đọc mã"), bằng chứng bấm mở được lời gọi tương ứng; bước bị từ chối hiện lý do bằng lời và "agent nói đạt"; bước agent không nhắc tới hiện "Chưa được xét"; bước bị phản biện bác hiện kết quả phản biện.
  - `QsApproachPanel`: cách giải đã chọn, cách ứng viên còn lại kèm điểm, lý do chọn của agent (`selectionReason`), cách chưa xác minh khi có cờ `approach_unverified`.
  - `InvestigatorDossier.test.tsx`: `d.qs` có → biến thể QS (không có `ErrorList`, không liên kết tới Bảng lỗi, không "Đặt giá"); `d.qs` null → bản cho rubric chung KHÔNG đổi (mọi test hiện có xanh nguyên văn) (tiêu chí 8).
- [ ] **Step 2: Chạy để thấy thất bại**
  Run: `pnpm --filter web exec vitest run "src/app/teacher/grading/[resultId]"`
  Expected: FAIL.
- [ ] **Step 3: Cài** theo mock-up đã duyệt; token màu và `motion-reduce` như quy ước hiện có, không dùng màu thô, chữ theo `glossary.md`.
- [ ] **Step 4: Chạy để thấy đạt**
  Run: lệnh Step 2, `pnpm --filter web exec eslint "src/app/teacher/grading"`, `pnpm --filter web exec tsc --noEmit` (không thêm lỗi so với nền). Rồi kiểm giao diện thật bằng skill `cine-verify-ui` trên stack chạy thật: bài QS đã chấm (dùng bài dựng ở task 8) ở sáng/tối, 390px và 1280px, không tràn ngang, console và mạng sạch; đã xem ảnh chụp.
  Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/web/src docs/superpowers/mockups/2026-12-01-qs-dossier.html
  git commit -m "feat(web): hồ sơ điều tra biến thể rubric theo câu hỏi trên trang kết quả"
  ```

---

### Task 13: Công cụ đo diễn tập cho rubric theo câu hỏi

Mã đo, không phải điều tra: để task 15 ghi được bản ghi theo quy ước dự án. `src/eval/rehearsal` hôm nay chỉ dựng được rubric bảng lỗi (`ensureRubricAndRules`, `cli.ts:128-165`) và chấm lượt theo `errors`/`decision` (`score-run.ts`).

**Files:**
- Modify: `apps/api/src/eval/rehearsal/score-run.ts`, `apps/api/src/eval/rehearsal/cli.ts`
- Create: `apps/api/src/eval/rehearsal/scenarios/qs-largest-product-v1.ts`, `apps/api/src/eval/rehearsal/score-run-qs.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface QsRehearsalExpectation { approachKey: string | null; scoreHundredths: number | null; /** vùng chấp nhận khi bài mơ hồ */ scoreTolerance?: number }
  export interface QsRehearsalScenario extends Omit<RehearsalScenario, 'rubric' | 'rules'> { qsRubric: { name: string; approaches: { key: string; name: string; steps: { description: string; maxPoints: number }[] }[] }; submissions: (Omit<ScenarioSubmission, 'expect'> & { expectQs: QsRehearsalExpectation })[] }
  export interface ActualQsSubmission { mssv: string; ordinal?: number; status: string; score: number | null; selectedApproachKey: string | null; evidence: { executedCredit: number; staticCredit: number; rejectedSteps: number; mentionedSteps: number }; flags: string[]; finishedAtSec: number | null; tokens: number | null; costUsd: number | null }
  export function evaluateQsRun(scenario: QsRehearsalScenario, actuals: ActualQsSubmission[]): { checks: QsSubmissionCheck[]; summary: QsRunSummary }
  // QsRunSummary: approachMatch {matched, total}, scoreDelta {mean, max}, rejectedEvidenceRate, staticOnlyCreditShare, costUsd, wallSec (p50, p95, max), forcedFinal, stopReasons
  ```
  Kịch bản `qs-largest-product-v1`: MỘT câu "Tích lớn nhất" bằng C++ (rubric lấy từ `dsa_vi_03/01_largest_product/rubric.txt`, 5 cách giải), gói test nhỏ, bốn bài do người viết kịch bản tự viết: đúng Sliding Window, đúng Brute Force, sai ở ca biên, trống/không biên dịch. Mở rộng lên ít nhất ba câu là việc của task 15. CLI thêm nhánh `--scenario` cho kịch bản QS: tạo rubric qua `POST /rubrics` với `kind: 'qs'` (không có luật/giá), đọc kết quả từ `GET /grading-results/:id/investigation` (`qs`, `breakdown.qs`).

- [ ] **Step 1: Viết test thất bại** (`score-run-qs.spec.ts`, dữ liệu giả, không mạng): `evaluateQsRun` đếm khớp cách giải, chênh điểm trung bình và lớn nhất, tỉ lệ bước bị từ chối trên số bước được nêu, phần điểm đạt chỉ dựa trên bằng chứng tĩnh (`staticOnlyCreditShare`), bài chưa xong thì `pending`; bài kỳ vọng `approachKey: null` (sai hoàn toàn) không tính vào tỉ lệ khớp; tổng hợp thời gian p50/p95/max.
- [ ] **Step 2: Chạy để thấy thất bại**
  Run: `pnpm --filter api exec jest src/eval/rehearsal`
  Expected: FAIL.
- [ ] **Step 3: Cài** `evaluateQsRun`, kịch bản và nhánh CLI; `renderIndex` nhận thêm các cột QS. Không đổi hành vi của hai kịch bản hiện có (`ngan-xep-v1`, `ngan-xep-v2`, `ngan-xep-3cau`); test hiện có xanh nguyên văn.
- [ ] **Step 4: Chạy để thấy đạt**
  Run: `pnpm --filter api exec jest src/eval` và `pnpm --filter api exec tsc --noEmit`
  Expected: PASS. Nhánh CLI chỉ chạy được ở task 15 (cần máy chủ thật); ở đây chỉ qua kiểm kiểu.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/api/src/eval
  git commit -m "feat(eval): công cụ đo diễn tập cho rubric theo câu hỏi"
  ```

---

### Task 14: Bật cờ từ đầu đến cuối, khoá ở phía worker, tài liệu

**Files:**
- Modify: `apps/api/src/grading/pipeline/investigator-run.service.ts` (kiểm cờ sau `contexts.build`), `docs/update-grading-system-guide.md` (thêm mục đường điều tra rubric theo câu hỏi, biến `QS_INVESTIGATION_ENABLED`, cờ chính sách `qs_auto_disabled`, ba mã cờ mới; ghi rev)
- Create: `apps/api/test/qs-investigation-end-to-end.e2e-spec.ts` (cần stack e2e)

**Interfaces:**
- Consumes: mọi task trước; `readQsInvestigationEnabled(process.env)` (task 1).
- Produces: nếu `built.ctx.qs` có mà cờ tắt → `scores.finishUngradable(resultId, attemptId, { class: 'system', reason: 'rubric theo câu hỏi chưa bật chấm bằng đường điều tra - chấm lại khi tính năng được bật' })` (job đã xếp trước khi cờ tắt không ra điểm sai thang; đóng lỗ hổng "worker không bị chặn" ghi ở kế hoạch chốt chặn, task 6 bước 3). Cờ chỉ cần đặt ở dịch vụ API (nơi chạy hàng đợi chấm và cổng `startGrading`), không cần ở máy sandbox.

- [ ] **Step 1: Viết test thất bại** (`qs-investigation-end-to-end.e2e-spec.ts`, khuôn `investigator-end-to-end.e2e-spec.ts`: `overrideProvider(INVESTIGATOR_DEPS)` với model kịch bản, sandbox giả và ba lăng kính kịch bản; `seedCodeSession` + `seedQsRubric`):
  - **Cờ bật, đầu đến cuối** (tiêu chí 2, 4, 5): `startGrading` rồi `gradeOneById` cho một bài C++ rubric QS có gói test đã ghim: bài `flagged_for_review`, `ai_total_score` đúng thang M, `selected_approach_key` đúng, `criterion_results` `[]`, `score_computation.breakdown.qs` đủ, `errors` rỗng, `GET /grading-results/:id/investigation` trả `qs` kèm bằng chứng từng bước; bài rubric chung cùng phiên (`rubricOf` khác) vẫn đi đường bảng lỗi nguyên vẹn.
  - **Cờ bật, bài hoàn hảo, mọi lăng kính xác nhận** → vẫn `flagged_for_review`, không `auto_approved`, không `audit_pending` (D5).
  - **Cờ bật nhưng chưa ghim gói test** → 400 thông báo thiếu gói test (`needsBundle`), không phải thông báo D10.
  - **Cờ tắt** (tiêu chí 5): `startGrading` → 400 thông báo D10; một job QS đã nằm sẵn trong hàng đợi được chạy `gradeOneById` → lượt `ungradable`, lớp `system`, lý do nhắc cờ; không có điểm sai thang nào được ghi (khẳng định `ai_total_score` null); đây cũng là test đặc trưng của K6.
  - Phiên nhiều câu, câu 1 rubric chung, câu 2 rubric QS (`exam_problem.rubric_id` dựng tay, K2): mỗi bài dùng đúng gói và rubric của câu mình (Review Focus 3).
- [ ] **Step 2: Chạy để thấy thất bại**
  Run: `pnpm --filter api test:e2e -- qs-investigation-end-to-end`
  Expected: FAIL ở ca cờ tắt (job đã xếp chưa bị khoá) và có thể ở các ca còn lại nếu một task trước thiếu.
- [ ] **Step 3: Cài** khoá phía worker; viết mục tài liệu (bản đồ: hàm nào làm gì, thứ tự kiểm của `decideQs`, bảng cờ, vì sao không tự chốt, cách bật/tắt, chưa làm: spec C Java, nhóm duyệt nhanh cho QS, sửa `pointsHundredths` của phiên QS).
- [ ] **Step 4: Chạy để thấy đạt**
  Run: `pnpm --filter api test:e2e -- qs-investigation-end-to-end investigator-run investigator-end-to-end start-grading-qs-investigator-guard` và toàn bộ `pnpm --filter api exec jest`, `pnpm --filter web exec vitest run`, `pnpm check:cycles`, `pnpm --filter api exec eslint src`, `pnpm --filter web exec eslint .`
  Expected: PASS; không thêm lỗi tsc so với nền. Sau đó **review độc lập toàn nhánh** (tiêu chí 10): đưa người review nhánh và spec, không đưa kết luận của người làm.
- [ ] **Step 5: Commit**
  ```bash
  git add apps/api/src/grading apps/api/test docs/update-grading-system-guide.md
  git commit -m "feat(grading): khoá phía worker cho rubric theo câu hỏi, e2e bật cờ đầu đến cuối, tài liệu"
  ```

---

### Task 15: Diễn tập thật và bản ghi benchmark (không phải mã; chặn việc BẬT cờ, không chặn merge)

Tiêu chí nghiệm thu 9. Cần sandbox và model thật; môi trường diễn tập chưa sẵn sàng ở các bản ghi gần nhất (`docs/rehearsals/2026-10-12-p0-baseline.md`: billing GCP của máy sandbox, mật khẩu tài khoản diễn tập). Mã vào main sau cờ tắt khi task 1 đến 14 đạt; cờ chỉ bật sau task này và sau khi chủ dự án đọc bản ghi.

**Điều kiện đầu (người vận hành cung cấp, không đoán):** máy sandbox chạy được image `cpp`/`python` (`sandbox:images`), `SANDBOX_REDIS_URL` và `GRADING_TIER*` ở dịch vụ API, tài khoản diễn tập, `QS_INVESTIGATION_ENABLED=true` CHỈ ở môi trường diễn tập; migration hiện có đã áp lên DB đó (kiểm trước, như bản ghi P0 đã ghi); bộ mẫu: **ít nhất ba câu DSA**, mỗi câu có bài đúng và bài sai đã biết, **bằng C++ hoặc Python** (bộ `dsa_vi_03` hiện toàn Java nên không dùng được ở đây; việc đưa Java vào đường điều tra là spec C), kèm gói test dựng bằng luồng dựng thước đã có (spec mục 3: câu nhập từ DSA chưa có gói test).

- [ ] **Step 1: Mở rộng kịch bản** `qs-largest-product-v1` lên ít nhất ba câu (thêm kịch bản hoặc `problems` nhiều câu như `ngan-xep-3cau`), mỗi bài có `expectQs` (cách giải kỳ vọng, điểm kỳ vọng, dung sai cho bài mơ hồ).
- [ ] **Step 2: Chạy lượt QS** bằng `pnpm --filter api rehearsal -- --scenario <id> --deploy <commit của bản deploy> --note "<vì sao chạy>"`; ghi vào `apps/api/eval/rehearsals/<lượt>/` như các lượt cũ.
- [ ] **Step 3: Chạy lượt đối chứng bằng đường đọc một lượt trên CÙNG bài.** `pipelineFor` gán `investigator` cho mọi bài `code_project` C++/Python, nên đối chứng cần một phiên thứ hai có cùng tệp bài nhưng khai ngôn ngữ để đi `one_shot` (khai `javascript` hoặc `java` cho yêu cầu nộp; bộ đọc nội dung `code-project-resolver.ts` không phụ thuộc ngôn ngữ). **Chưa kiểm** rằng cách này đọc đúng tệp `.cpp`/`.py` trong thực tế; người làm kiểm bằng một bài trước rồi mới chạy cả bộ, và ghi vào bản ghi nếu phải làm cách khác.
- [ ] **Step 4: Ghi bản ghi** `docs/rehearsals/2026-12-DD-qs-investigation.md` theo khuôn `2026-10-12-p0-baseline.md`: bản chạy (commit, worker, kịch bản), bảng so với lượt trước (lượt đầu: so với lượt đối chứng một lượt; các lượt sau: so với lượt QS ngay trước, đúng quy ước "mọi lượt diễn tập phải ghi và so với lượt trước, fix chỉ xong khi lượt chạy lại chứng minh"). Chỉ số bắt buộc: **tỉ lệ khớp cách giải; chênh lệch điểm (trung bình, lớn nhất) so với kỳ vọng và so với đường đọc một lượt; tỉ lệ bằng chứng bị từ chối; chi phí và thời gian mỗi bài** (p50/p95/max, từ `pnpm report:attempts --session <uuid>`). Thêm các số mà spec dặn đo: phần điểm đạt dựa HOÀN TOÀN trên bằng chứng `static` (5.4); tỉ lệ cờ `approach_unverified` và `approach_ambiguous` để chốt lại ngưỡng 50% và 10% (5.3, 5.5); `forcedFinal`, phân bố `stopReason`, số lời gọi p50/p95 và token câu trả lời cuối (K5); số bước bị bỏ vì hết giờ phản biện và tỉ lệ `challenge_incomplete` (K5); tỉ lệ bước kiểu "phân tích độ phức tạp" bị chấm chưa đạt dù đúng (rủi ro mục 11); số bước lớn nhất mỗi cách giải của các rubric đã dùng (kiểm lại K5). Ô nào chưa đo được ghi đúng lý do, không ước lượng.
- [ ] **Step 5: Quyết định bật cờ do chủ dự án chốt** sau khi đọc bản ghi; kế hoạch không đặt ngưỡng đạt/trượt thay họ. Nếu số đo đòi đổi ngưỡng hay ngân sách, đổi bằng một commit riêng nêu số đo làm căn cứ và chạy lại lượt chứng minh. Commit bản ghi:
  ```bash
  git add docs/rehearsals apps/api/eval/rehearsals
  git commit -m "docs(rehearsal): bản ghi diễn tập thật rubric theo câu hỏi trên đường điều tra"
  ```

---

## Tự rà soát (đã làm khi viết)

- **Phủ spec:** 5.1 luồng (task 5, 8); 5.2 ngữ cảnh (task 4, 7); 5.3 giao thức và chọn tối đa hai cách (task 4, 5, 2: `approach_unverified`); 5.4 sàn bằng chứng (task 4, 5); 5.5 điểm (task 2); 5.6 `decide` (task 3); 5.7 lăng kính (task 6); 5.8 lưu trữ (task 3 kiểu, task 8 ghi); 5.9 consumers (bảng đầu kế hoạch, task 7, 9, 10, 11); 5.10 giao diện (task 11, 12); 5.11 cờ và triển khai (task 1, 14). Tiêu chí nghiệm thu: 1 (task 2); 2 (task 4, 5, 8, 14); 3 (task 3); 4 (task 8); 5 (task 1, 5, 14); 6 (task 9, 10); 7 (task 6); 8 (task 12); 9 (task 15); 10 (bước kiểm của từng task và review độc lập ở task 14).
- **Nhất quán kiểu:** `QsApproachRecord`, `QsStepRecord`, `QsInvestigation`, `QsStoredChallenge`, `QsBreakdown` chỉ định nghĩa ở task 2 và dùng nguyên ở task 3 đến 12; `isQsOnInvestigator`, `readQsInvestigationEnabled` ở task 1 và dùng ở task 11, 14; `rubricKindOfResult`, `loadQsApproaches`, `isQsRubricSql` ở task 7 và dùng ở task 9, 10.
- **Tỉ lệ:** kế hoạch dài hơn spec nhiều lần vì spec nêu 10 mục thiết kế còn kế hoạch phải chứa bảng consumers, kết quả kiểm, 15 task có test; thân mỗi task giữ ở mức tên test, khẳng định và chữ ký, không chép thân hàm.

## Điểm lệch so với spec

> **Đối chiếu lại với code ngày 2026-12-08** (HEAD `76cc2895`): điểm 3, 4, 5, 6 và 8 đúng như ghi; điểm 12 đúng trong repo (cờ ở môi trường chạy thật không kiểm được từ repo); điểm 9 đúng về ba chỗ nhưng ghi quá tay về spec; điểm 7 đã lỗi thời (sửa ở `a354e461`); điểm 10 đã xử lý xong (guide, chú thích và hai test đồng bộ với trần 0,8); điểm 1, 11 và 13 ghi sai. Tất cả đã sửa tại chỗ. Điểm 2 còn chờ chủ dự án quyết. Số thứ tự giữ nguyên để các ghi chú khác còn trỏ đúng.

1. **"26" trong mục 1 và mục 5.5 của spec là 28 — ĐÃ ĐÓNG, ghi nhận ban đầu sai.** Spec ở `dae17e6f` không có chữ "26" nào làm điểm: mục 1 (dòng 18) đã ghi 28 (7 + 5 + 6 + 5 + 5), và spec không đổi từ đó. 28 là tổng điểm mọi bước của "Tích lớn nhất", đo bằng `eval/fixtures/dsa-qs-01-largest-product/qs-pilot.json` (7 + 5 + 6 + 5 + 5). Test kiểm tổng mọi bước bằng 28 (2800 phần trăm điểm, `score-qs-core.spec.ts:88-90`); điểm của các ca dùng thang 7 (700). Không còn là điểm lệch; giữ mục để số thứ tự không đổi.
2. **Spec mục 5.5/8 nói "điểm của câu lấy từ cùng nguồn mà đường đọc một lượt đang dùng (`problemPointsHundredths`)"; nguồn đó không tồn tại.** Đường đọc một lượt không truyền nó (`grading.service.ts:567-576`), điểm theo thang M. Kế hoạch dùng M, và cấm đọc `exam_problem.points_hundredths` (tổng mọi tiêu chí, K1). **Cần chủ dự án biết:** mẫu số điểm câu trong tổng điểm sinh viên (`student-total.query.ts`) vẫn là điểm của câu (tổng mọi tiêu chí khi câu tạo mặc định, theo đề khi đề khai điểm), không phải M, đã sai với đường đọc một lượt và không được sửa ở đây. **Trạng thái 2026-12-08: CHƯA QUYẾT.** Đối chiếu code xác nhận: `grading.service.ts:567-576` không truyền `problemPointsHundredths`; mẫu số của tổng sinh viên là `exam_problem.points_hundredths` (`student-total.query.ts:35`), điểm đưa vào theo thang M và không có chỗ nào quy đổi. Điểm của câu do đề hoặc giảng viên khai, hoặc bằng tổng mọi tiêu chí khi backfill mặc định (`default-problem-backfill.ts:85`); hai thang chỉ khớp khi điểm của câu bằng M. Theo code (chưa chạy thử): với điểm của câu bằng tổng mọi tiêu chí thì bài hoàn hảo của "Tích lớn nhất" ra 7 trên 28. Ba hướng: quy đổi điểm QS về thang của câu khi tính tổng; ghi là hạn chế đã biết và để sau; hoặc đòi điểm của câu QS bằng M lúc dựng phiên.
3. **Khuôn câu trả lời cuối của agent (spec 5.3) thiếu chỗ cho lý do chọn cách giải**, trong khi cùng mục đòi ghi lý do vào hồ sơ. Kế hoạch thêm `verdict.selectionReason` (chuỗi hoặc `null`, tối đa 300 ký tự).
4. **Spec 5.7 nói lăng kính xác minh "bằng lần chạy riêng"** cho mọi bước đã khẳng định; nhiều bước checklist là cấu trúc (spec 5.4 cho phép bằng chứng `static`). Kế hoạch yêu cầu lăng kính có ít nhất một lời gọi `ok` của chính nó, và chỉ đòi `run`/`run_tests` khi bằng chứng gốc của bước là `executed`. Cần chủ dự án xác nhận cách đọc này.
5. **Xác nhận bài QS (mở rộng ngoài bảng 5.9).** Spec loại bài QS khỏi xác nhận hàng loạt. Nút "Chấp nhận điểm" của hồ sơ hôm nay chỉ có khi bài nằm trong một nhóm (`DecisionBlock.tsx:41-77`), và nhóm "không tìm thấy lỗi nào" sẽ hút bài QS nếu không loại; loại xong thì giảng viên mất đường chấp nhận trừ chấm tay (khoá điểm). Kế hoạch thêm đường xác nhận MỘT bài QS bằng khoá `qs:<resultId>` trên route hiện có (task 9, 11). Nếu chủ dự án không duyệt, bỏ phần đó của task 9 và 11; giảng viên chấp nhận bằng "Chấm tay" với điểm điền sẵn.
6. **Sửa lỗi có sẵn được kéo vào phạm vi (K3).** `loadScoreContext` đọc gói test của câu mặc định thay vì câu của kết quả (`score-inputs.ts:186`): đổi hành vi của đường rubric chung cho kết quả ngoài câu 1 (chỉ ở chỗ đang sai). Cần vì sàn phủ ca của QS phụ thuộc vào nó.
7. **Sửa lỗi có sẵn: trần chấm tay** (`error-exception.service.ts:88-94`) dùng tổng mọi tiêu chí cho rubric QS, cả với đường đọc một lượt (task 10). **ĐÃ SỬA** ở `a354e461`: `manualScoreCeiling` (`error-exception.service.ts:141`) trả M (`scaleMaxHundredths`) cho rubric QS; số dòng 88-94 là của `dae17e6f`.
8. **Trích dẫn dòng của spec đã lệch:** `eval/investigator-runner.ts:65,71` là `:55,72`; `grading.controller.ts:153,361` là `:153,364`; `support/ai-immutable-guard.ts` nằm ở `apps/api/src/database/migrations/support/`; `pointsFor` trong `qs/score-qs.ts` không tồn tại (hàm là `earnedForVerdict`, không xuất, giữ quy ước nửa điểm làm tròn `Math.round`).
9. **Spec mục 5.9 (bảng, dòng 134) đã xếp `score.service.ts` (`recomputeForTeacher`, áp lại giá) vào cột "Loại" nhưng chỉ ghi "đổi luật hay giá không ảnh hưởng"; cơ chế khiến ba nơi sau thật sự nguy hiểm không được tả:** phạm vi `noErrors` của `recomputeForTeacher` (khớp mọi bài `errors` rỗng, nên khớp bài QS), `planReapply` (sẽ đổi điểm đã chốt của bài QS thành tổng mọi cách giải), và nhóm `none` của xác nhận hàng loạt. Kế hoạch loại tường minh cả ba (task 9).
10. **Guide `docs/update-grading-system-guide.md` §2.1 từng ghi trần `llm_with_tools` là 0,85; code là 0,8 (`decision/confidence.ts`, `SOURCE_CAP`, đổi ở `cf59dad1`, 2026-10-23).** Độ tin cậy QS dùng giá trị của code. Guide dòng 185 đã sửa thành 0,8 ở `bfbe7f95`. ĐÃ ĐỒNG BỘ sau khi chủ dự án xác nhận hạ xuống 0,8 là cố ý (2026-12-08): guide dòng 185, 463 và 711, cộng một đoạn mới ở §2.1 (dòng 192) nói trần 0,8 thấp hơn θ 0,85; chú thích `decision/threshold.ts`; `confidence.spec.ts` T-SRC-2 và `decide.spec.ts` (hai test thay cho "mức trừ 13": lỗi `llm_with_tools` đứng một mình bị gắn `low_confidence` ở θ 0,85, và ca biên số thực mức trừ 43 ở θ 0,8); web đổi số 85 thành 80 ở `lib/grading-vocab.ts` và `ReviewGroupsPanel.tsx`, và đổi câu giải thích của nguồn `llm_with_tools` trong `grading-vocab.ts` cho khỏi hiểu nhầm là đứng một mình đủ tự chốt. Hai test đỏ kia từng đỏ sẵn trên main từ `cf59dad1`.
11. **Chốt chặn:** spec 5.11 giả định PR chốt chặn của spec A đã vào main. Kế hoạch ghi `qs-investigator-guard.ts` chưa có trong repo. Không kiểm được thời điểm viết kế hoạch, nhưng tệp vào repo ở `cff4b8bb` (PR #151, 2026-12-01 22:18), trước khi kế hoạch vào repo ở `dae17e6f` (2026-12-03), và có ở `dae17e6f` với `isQsOnInvestigator`, `QS_ON_INVESTIGATOR_MESSAGE`, `BlockedCell`, `qsOnInvestigatorMessage`. Task 1 sửa tệp có sẵn đó để đọc cờ (thêm `QS_INVESTIGATION_ENV` và `readQsInvestigationEnabled`), giữ tên cũ theo Ruling R2 của sổ cái. Không còn lệch.
12. **Cờ bật là nới chốt chặn trước khi đường QS đủ** (task 1 đứng đầu theo yêu cầu): giữ cờ tắt ở mọi môi trường tới task 15, và khoá thứ hai ở phía worker (task 14).
13. **`CLAUDE.md`:** kế hoạch ghi "không có trong repo", sai một nửa. `CINE/CLAUDE.md` (772 dòng) CÓ ở checkout chính nhưng bị `.gitignore` (dòng 20) bỏ qua, nên không nằm trong git và không có trong worktree của nhánh; lúc viết chỉ tìm trong worktree. Đã lướt các mục §1.3, §5.2 và "AI Grading Strategy": không thấy mâu thuẫn với nhánh, và tệp không nhắc tới rubric theo câu hỏi. Chưa đọc hết 772 dòng. Không đổi thiết kế; chỉ dẫn toàn cục của người dùng vẫn áp dụng.
14. **Bậc sàn keyword với bài QS: ĐÃ ĐÓNG bằng hướng (a).** Trước đó chuỗi bậc của đường một-phát luôn có sàn `keyword-match@1`; nó không ném lỗi và không đặt `selectedApproachKey`, nên khi model bỏ khoá ở mọi bậc AI hoặc mọi bậc chết, `resolveAndScoreQs` lặng lẽ chọn hướng max-earned (`selectionSource = fallback_max_earned`, chỉ vào log) và API vẫn trả khoá đó như thể AI chọn. Bài một-phát luôn ở `flagged_for_review` (T-ESSAY-1) nên giảng viên vẫn duyệt, nhưng không biết cách giải là đoán. Khác dòng 400 (đường điều tra: mọi bậc model hỏng → `ungradable models_exhausted`). Cách đóng: `selectGradingProvider` đánh dấu sàn `skipForQs`; `TierChain` có `accepts` + `refusedBecause`, bỏ qua bậc từ chối (không gọi, không đụng breaker); hết bậc thì ném `noTierAvailableError` (`provider-failure.ts`: không có `status`, cờ `unrecoverable`, message "các bậc model đã gọi đều … (; N bậc đang nghỉ sau lỗi trước đó), và sàn … không chọn được cách giải của rubric QS — bài cần giảng viên chấm tay"). `grading.processor.ts` coi cờ đó là lỗi vĩnh viễn → `UnrecoverableError` (BullMQ không thử lại) → `markUngradable` lớp `system` với đúng message đó. Ném `badOutputError` thường cũng không bị BullMQ chạy lại (`status = 422` là vĩnh viễn trong `isPermanentFailure`; nhận định "12 lời gọi" trong review là sai), nhưng `describeError` cắt message có `status` thành "HTTP 422 … (nội dung lỗi bị cắt)" nên giảng viên không đọc được lý do; vì vậy dùng lỗi riêng không có `status`. Hết bậc LUÔN kết thúc ngay, kể cả khi không bậc nào được gọi vì breaker đang mở hoặc đang có một lượt thăm dò bay (không còn bậc để gọi, sàn từ chối). Đã thử cho các ca đó một lỗi không cờ để BullMQ thử lại rồi bỏ: backoff 5s + 10s ngắn hơn cooldown breaker 60s và một lượt chấm thật mất 45-60s, nên thử lại không cứu được bài mà chỉ tốn thêm hai lần tải và trích chữ. `ungradable(system)` là trạng thái phục hồi được (`regrade.service` nhận lại bài flagged + lớp `system` + không điểm), nên một sự cố nhà cung cấp làm các bài QS đang chấm thành ungradable và giảng viên chấm lại khi bậc sống lại. Đường chấm lại trên web hiện là nút hàng loạt của phiên; trang chi tiết chưa có nút chấm lại MỘT bài one-shot ungradable (`canForceRegradeAi` đòi có điểm AI, nút scope `result` chỉ nằm trong `UngradableView` của đường điều tra), chưa chạy trên trình duyệt. Muốn bài tự phục hồi sau cooldown thì phải hoãn job tới `openedAt + 60s` (BullMQ `DelayedError` kèm trần số lần hoãn) hoặc kiểm breaker trước `gradeOne`: việc ở lõi worker, quyết định sản phẩm, CHƯA làm. `NODE_ENV=test` trả keyword thẳng (không dựng chuỗi) nên e2e không đổi và cũng KHÔNG kiểm được đường này; chế độ không có bậc AI nào (demo, `tiers.length === 1`) giữ nguyên và vẫn cho QS đi qua keyword. Còn mở: bậc Claude chưa có guard khoá (zod `selectedApproachKey` optional ở `claude-grading.provider.ts:57`, không kiểm khoá thuộc rubric; chưa đo), và `selectionSource` vẫn chưa được lưu (hướng (b)) nên khoá lạ từ Claude vẫn rơi vào max-earned. Chưa kiểm bằng lượt diễn tập thật.

## Chưa kiểm chứng

- Thời gian, token và số lời gọi thật của agent QS với hai cách giải và rubric nhiều bước (K5 là suy từ code và số đo cũ của đường bảng lỗi); chỉ task 15 đo được.
- Con số "tối đa 12 bước một cách giải" đo bằng bộ tách chữ trên `rubric.txt`; 4 tệp (`03`, `10`, `18`, `20`) ra 0 bước vì khuôn dòng khác. Cần kiểm lại trên rubric đã import vào DB (task 15 ghi số bước lớn nhất mỗi cách giải vào bản ghi).
- Cách ép đường đọc một lượt cho bài C++/Python trong lượt đối chứng (task 15 bước 3).
- Ngưỡng `approach_ambiguous` (10% của M) và `approach_unverified` (50%) là giá trị khởi đầu, chưa có số đo.
- Hành vi của `schema.d.ts` sinh từ OpenAPI đối với trường mới của tổng quan phiên (task 11 có lệnh kiểm).
- Chưa chạy bất kỳ test nào; mọi lệnh ở đây chưa được thực thi.
