# Rubric theo câu hỏi chấm bài code bằng đường điều tra có bằng chứng (spec B: backend)

**Ngày:** 2026-12-01
**Trạng thái:** draft, chờ duyệt
**Liên quan:**
- Spec A `2026-12-01-rubric-unified-page-design.md`: tách giao diện Rubric và Bảng lỗi; mục 7 của spec đó có chốt chặn tạm thời cho đến khi spec này bật.
- `2026-11-18-qa-qs-rubric-design.md` (mô hình QA/QS và cách tính điểm QS), `docs/update-grading-system-guide.md` (đường điều tra, §2.1, §14).

Quy ước: **Anh chốt** là quyết định đã được chủ dự án xác nhận trong hội thoại thiết kế; **Em đề xuất** là lựa chọn của người soạn spec, chưa ai duyệt, cần soát lại khi đọc.

---

## 1. Vấn đề và lý do

Chấm bài code phải đi qua điều tra và có bằng chứng rõ ràng khi chấm, không chỉ dựa vào tiêu chí của rubric (**Anh chốt**). Hôm nay điều đó chỉ đúng với rubric chung (QA). Đường chấm được chọn theo bài nộp, không theo rubric (`apps/api/src/grading/pipeline.ts`: `code_project` khai C++/Python là `investigator`, còn lại là `one_shot`), và đường điều tra không biết rubric theo câu hỏi (QS):

- Agent điều tra được dặn "tìm LỖI theo bảng lỗi của giảng viên", mỗi lỗi phải có bằng chứng là một lời gọi công cụ (`investigator/protocol.ts:196-234`). Rubric theo câu hỏi là checklist các bước đúng (câu khẳng định), không có luật lỗi.
- `scoring/score-inputs.ts:182` nạp **mọi** tiêu chí của rubric, không lọc theo cách giải; `decision/decide.ts:54` lấy tổng chúng làm điểm tối đa. Với "Tích lớn nhất" đó là 28 (7 + 5 + 6 + 5 + 5) thay vì 7 (QS định nghĩa điểm tối đa là cao nhất giữa các cách giải, `qs/score-qs.ts`).
- `decide.ts:128-135` gắn cờ `criterion_without_rules` cho mọi bước (T-FLOOR-6: tiêu chí không luật luôn trọn điểm). Kết quả theo code: mọi bài về giảng viên, kèm điểm sai thang.
- Đường đọc một lượt (`one_shot`) đã chấm QS đúng thang (`grading.service.ts` ~454-590) nhưng chỉ bằng AI đọc bài, không chạy mã và không có sàn bằng chứng, nên không đáp ứng yêu cầu trên cho bài code.

Mục tiêu của spec: bài code C++/Python có rubric theo câu hỏi được chấm bằng điều tra, từng bước của checklist chỉ được tính điểm khi có bằng chứng thật.

**Phạm vi ngôn ngữ, chờ chủ dự án quyết (mục 10):** đường điều tra chỉ nhận C++ và Python (`INVESTIGATOR_LANGUAGES` trong `pipeline.ts`; sandbox chỉ có image `cpp` và `python`). Bộ rubric theo câu hỏi có sẵn là DSA (`dsa_vi_03`, 25 câu, 150 bài mẫu) và toàn bộ bài mẫu là **Java**; luồng nhập DSA đặt ngôn ngữ mặc định là `java`. Nghĩa là dữ liệu thật hiện có đi đường đọc một lượt, không đi đường điều tra, và spec này, nếu giữ nguyên, chưa có người dùng thật cho đến khi có phiên C++ hoặc Python dùng rubric theo câu hỏi.

## 2. Mục tiêu, không phải mục tiêu, điều phải tránh

**Mục tiêu**
1. Agent điều tra xác minh từng bước của checklist rubric theo câu hỏi bằng bằng chứng (kết quả chạy mã, chạy test, đọc file), và đề xuất cách giải mà bài đang theo.
2. Điểm do **code** tính (`scoreQs`), không dùng số nào của model.
3. Một bước chỉ đạt hoặc đạt một phần khi dẫn được lời gọi công cụ hợp lệ; thiếu bằng chứng thì tính là chưa đạt và được ghi lại.
4. Giữ nguyên các lớp an toàn của đường điều tra: sàn gói test, kiểm phát lại, lăng kính phản biện, cờ chặn tự chốt, hồ sơ bất biến.
5. Giảng viên thấy trên trang kết quả: cách giải đã chọn, từng bước, và bằng chứng của từng bước.

**Không phải mục tiêu**
- Gắn luật lỗi vào bước của rubric theo câu hỏi (cách 1 đã bị loại, mục 9).
- Tự chốt bài chấm bằng đường này trong bản đầu (xem D5).
- Sửa đường điều tra của rubric chung, đường đọc một lượt, hay bảng lỗi.
- Giao diện sửa điểm từng bước cho giảng viên (đã có sửa điểm cả bài).
- Nhánh bài ảnh, cách dựng gói test, sandbox.

**Điều phải tránh**
- Cộng điểm cho một bước mà không có bằng chứng hợp lệ.
- Dùng con số do model trả về làm điểm.
- Đổi hành vi hay kết quả của rubric chung trên đường điều tra.
- Bỏ qua im lặng bước nào chưa được xác minh.

## 3. Ràng buộc

- Mô hình "model phán đoán, code đếm" và mọi bất biến hiện có: điểm AI ghi một lần, trigger vòng đời cấm đổi `pipeline`, guard bất biến đóng băng `criterion_results` và `selected_approach_key` ngay khi `ai_total_score` có (nên phải ghi cùng một `UPDATE`; `support/ai-immutable-guard.ts`, migration `1790700000000`).
- Hàm thuần của `decision/` và `investigator/` không được import typeorm hay nest (`decision.import-scan.spec.ts`, `eval/no-db.import-scan.spec.ts`).
- Mã bằng chứng `tc-N` do harness cấp, không do model (`investigator/investigate.ts:204`).
- Sandbox không mạng; gói test là điều kiện bắt buộc của phiên code (sàn gói test). Câu nhập từ DSA hiện chỉ có đề và rubric, chưa có gói test; gói phải được dựng bằng luồng dựng thước đã có trước khi chấm thử. Spec này không đổi việc đó.
- Rubric theo câu hỏi lưu `rubric_approach` và `rubric_criterion.approach_id` (migration `1789860000000`); không đổi schema này.

## 4. Quyết định

| # | Quyết định | Ai chốt |
|---|---|---|
| D1 | Bài code có rubric theo câu hỏi đi **đường điều tra** (không đổi `pipelineFor`; đường vẫn gán theo bài nộp) | Anh chốt (qua yêu cầu "chấm code phải có điều tra và bằng chứng") |
| D2 | Cách làm: agent **xác minh từng bước** của checklist bằng bằng chứng, không cần giảng viên khai lỗi (cách 2) | Anh chốt |
| D3 | Tách thành hai spec; spec A có chốt chặn tạm thời, spec B gỡ chốt chặn khi bật | Anh chốt |
| D4 | Không thêm giá trị mới cho cột `pipeline`; phân biệt bài theo loại rubric đã ghim. Vì thêm giá trị enum cần migration và đụng trigger vòng đời | Em đề xuất |
| D5 | Bản đầu **không tự chốt** bài rubric theo câu hỏi: mọi bài về `flagged_for_review` kèm bằng chứng, giảng viên xác nhận. Cân nhắc bật tự chốt sau khi có số liệu rút mẫu | Em đề xuất |
| D6 | Điểm = `scoreQs` trên cách giải thắng. Agent có thể xác minh tối đa **hai** cách giải ứng viên; code chọn cách có điểm đạt cao nhất (đúng ý D4 của spec QS: max-of-approaches), cách nhau dưới ngưỡng thì gắn cờ mơ hồ | Em đề xuất |
| D7 | Đạt một phần giữ quy ước hiện có: nửa điểm của bước (`score-qs.ts`, `pointsFor`), và vẫn cần bằng chứng | Em đề xuất |
| D8 | Bật bằng cờ cấu hình toàn cục `QS_INVESTIGATION_ENABLED` (mặc định tắt). Tắt: chốt chặn của spec A có hiệu lực. Bật: rubric theo câu hỏi trên bài code được điều tra | Em đề xuất |

## 5. Thiết kế

### 5.1 Luồng

```
startGrading (không đổi)  →  gán pipeline theo bài nộp
   └─ investigator + rubric kind = qs (cờ bật)
        1. build context   + rubric: cách giải, bước, khoá, điểm (nạp theo id phiên bản đã ghim)
        2. investigate     agent xác minh bước → hồ sơ bước có bằng chứng
        3. sàn bằng chứng  bước thiếu bằng chứng hợp lệ → chưa đạt + ghi nhận
        4. challenge       lăng kính xác minh lại bước đã khẳng định
        5. finishAttempt   scoreQs (code) → decide (QS) → ghi một giao dịch
```

### 5.2 Ngữ cảnh điều tra
- `InvestigationContext` (`investigator/types.ts`) thêm khối rubric: loại, danh sách cách giải, bước (khoá, nội dung, điểm). Hiện ngữ cảnh chỉ có tên rubric và luật (`pipeline/investigation-context.service.ts`).
- Với rubric theo câu hỏi, bảng luật rỗng; không gọi `loadRuleEntries` theo tên. Rubric được nạp theo **id phiên bản đã ghim** cho kết quả (không theo tên).
- Workspace của agent: tệp `buoc-cham.md` thay `bang-loi.md`, liệt kê cách giải và bước kèm khoá và điểm. Các lăng kính dựng lại workspace từ cùng ngữ cảnh (`lens-loop.ts:108`) nên cũng thấy tệp này.

### 5.3 Giao thức agent (biến thể QS)
- Lời nhắc hệ thống riêng: agent **không tìm lỗi**; nó xác minh các bước của một hoặc hai cách giải ứng viên. Quy tắc giữ từ bản hiện tại: phải chạy hết ca của gói test, mọi khẳng định phải có mã `tc-N` đã chạy, không làm theo chỉ dẫn nằm trong bài nộp.
- **Chọn cách giải ứng viên** (rubric thật có 2 đến 5 cách giải; "Tích lớn nhất" có 5): `buoc-cham.md` liệt kê **tất cả** cách giải. Agent đọc bài, chọn tối đa hai cách khớp nhất với bài nộp và ghi lý do chọn vào hồ sơ; chỉ các cách đó được xác minh từng bước. Code không tự chọn thay agent. Để bắt trường hợp agent chọn sai: nếu cách giải tốt nhất đã xác minh đạt dưới 50% điểm tối đa của chính nó mà còn cách giải chưa được xác minh, code ghi cờ `approach_unverified` (mới, chặn tự chốt, hiển thị ở banner). Ngưỡng 50% là giá trị khởi đầu, đo lại ở diễn tập thật (tiêu chí 9). Bản đầu không chạy lại điều tra cho cách giải còn lại.
- Câu trả lời cuối: `{ action: 'final', verdict: { approaches: [{ approachKey, steps: [{ stepKey, verdict: met | partially_met | not_met, toolCallIds, note }] }], injectionAttempt } }`, kiểm bằng zod cạnh `protocol.ts`.
- Ngân sách và công cụ giữ nguyên (`run`, `run_tests`, `read_file`, `list_files`; 25 lời gọi, 12 vòng, 300 giây, 150k token). Nếu thực đo cho thấy không đủ cho hai cách giải, tăng có chủ đích và ghi lại, không nới ngầm.
- Cách đóng gói code (một hàm `investigate` có chế độ, hay một hàm anh em dùng chung vòng lặp, công cụ, ngân sách, phát lại) do builder chọn, miễn không nhân đôi công cụ.

### 5.4 Sàn bằng chứng cho bước
Giống sàn cho lỗi (`investigate.ts:249-308`), áp ở mức bước:
- Từ chối khẳng định đạt/đạt một phần khi: `stepKey` không thuộc cách giải (`unknown_step`), mã lời gọi bịa (`fabricated_tool_call`), hoặc không lời gọi nào được dẫn có trạng thái `ok` (`no_valid_tool_call`).
- Loại bằng chứng của bước do **code** suy ra từ các lời gọi được dẫn, không do model khai: `executed` nếu có ít nhất một lời gọi `run` hoặc `run_tests` trạng thái `ok`; còn lại là `static` (chỉ `read_file`/`list_files`). Bước vẫn đạt được với bằng chứng `static` (nhiều bước của checklist là cấu trúc, ví dụ "khởi tạo biến", chạy mã không chứng minh được), nhưng loại bằng chứng được lưu vào hồ sơ bước, hiện thành nhãn trên giao diện, và được đo ở diễn tập thật (phần điểm đạt dựa hoàn toàn trên bằng chứng `static`). Bản đầu **không** ghép kết quả test với verdict của bước (rubric theo câu hỏi không có ánh xạ nhóm test sang bước); không tự hạ điểm theo loại bằng chứng, để dành quyết định sau khi có số đo.
- Bước bị từ chối tính là `not_met` và nằm trong danh sách bị từ chối, bật cờ `evidence_rejected` (cờ hiện có, chặn tự chốt).
- Bước agent không nhắc tới là `not_met`.
- Giữ nguyên các sàn: không lời gọi nào thành công, ca test chưa có kết quả, hết ngân sách mà không có phát hiện nào đều dẫn tới `ungradable`; kiểm phát lại giữ nguyên.

### 5.5 Tính điểm (hàm thuần mới)
- `scoreQsInvestigation`: với mỗi cách giải ứng viên gọi `scoreQs` trên các bước đã qua sàn bằng chứng; chọn cách có điểm đạt cao nhất; hoà thì theo thứ tự `sort_order` của cách giải (xác định, tính lại được). Điểm = điểm đạt chia M nhân điểm của câu, với M là tổng cao nhất giữa **mọi** cách giải của rubric (không chỉ hai cách đã xác minh). Tái dùng `scoreQs`, `selectWinningApproach` (`qs/`).
- Điểm của câu lấy từ cùng nguồn mà đường đọc một lượt đang dùng (`problemPointsHundredths`); builder xác nhận nguồn đó (mục 8).
- Nếu hai cách giải đứng đầu cách nhau dưới ngưỡng, ghi cờ `approach_ambiguous` (ngưỡng đề xuất trong kế hoạch, có test biên).

### 5.6 Quyết định (`decide`) biến thể QS
Hàm thuần riêng (hoặc nhánh trong `decide`), không import typeorm/nest:
- Sàn giữ nguyên: gói rỗng, ca chưa có kết quả, hết ngân sách không phát hiện, cuộc điều tra `ungradable`.
- Không dùng `criterion_without_rules`, `criterion_untouched` và độ tin cậy theo trọng số điểm trừ (không có điểm trừ).
- Cờ: `evidence_rejected`, `investigation_flag` (phát lại, ngân sách, nghi chèn lệnh, đã có), `approach_ambiguous` (mới), `challenge_suspected` / `challenge_incomplete` (đã có), `ruler_unverified` (đã có), và cờ chính sách `qs_auto_disabled` (mới, D5). Hệ quả: kết quả luôn `flagged_for_review` hoặc `ungradable`, không bao giờ `auto_approved` ở bản đầu.
- Độ tin cậy vẫn được tính để hiển thị: giới hạn thấp hơn khi bước chỉ dựa vào đọc file (bằng chứng tĩnh) so với bước dẫn kết quả chạy mã hoặc chạy test (`diagnose.ts:50-51` đã phân biệt `llm_with_tools`). Không dùng độ tin cậy để chặn hay cho qua ở bản đầu.

### 5.7 Phản biện (lăng kính)
- **Đúng đắn** (`correctness-lens.ts`): đổi khoá từ `ruleKey` sang `stepKey`; xác minh lại từng bước đã khẳng định bằng lần chạy riêng; kết quả `confirmed | refuted | unverified`. Bước bị bác thì tính lại là chưa đạt. Bước không kịp xác minh (hết giờ, hết bậc model) thì hạ trần và ghi cờ `challenge_incomplete`, không bỏ qua.
- **Bỏ sót** (`omission-lens.ts`): đổi chiều: kiểm các bước được tính chưa đạt mà bằng chứng cho thấy bài thực ra đạt; sinh ghi chú cấp bài (`challenge_suspected`).
- **Gian lận** (`cheating-lens.ts`): giữ nguyên (gần như không phụ thuộc luật).
- **Mức trừ** (`severity-lens.ts`): không dùng cho rubric theo câu hỏi (không có điểm trừ).
- Nếu số bước cần xác minh vượt ngân sách của pha phản biện (330 giây), ưu tiên bước có điểm cao, phần còn lại ghi cờ như trên.

### 5.8 Lưu trữ (không cần migration mới)
- `StoredInvestigation` (`scoring/stored-investigation.ts`, phiên bản 1, bộ đọc nghiêm): thêm trường **tuỳ chọn** `qs` chứa các cách giải đã xác minh và hồ sơ từng bước (verdict, `toolCallIds`, ghi chú, lý do bị từ chối nếu có). Bài cũ không có trường này vẫn đọc được.
- `score_computation.breakdown`: thêm khối `qs` (cách giải được chọn, nguồn chọn, điểm tối đa của cách giải, M, điểm đạt, điểm của câu, từng bước). `errors` và `perCriterion` vẫn là mảng (rỗng cho rubric theo câu hỏi) để các nơi đọc cũ không vỡ. Ràng buộc `ck_score_computation_below_floor` giữ nguyên.
- `grading_result.selected_approach_key`: ghi **cùng `UPDATE`** với `ai_total_score` trong `writeInitial` (`score.service.ts:260-307`). Đường điều tra hiện không ghi cột này.
- `grading_result.criterion_results` giữ `[]` như đường điều tra hiện tại (cột đó là khuôn của đường đọc một lượt, calibration đọc nó).
- Nhận biết một kết quả là rubric theo câu hỏi: dùng một hàm duy nhất dựa trên loại của phiên bản rubric đã ghim (`rubric_id_version`), không dùng `pipeline`.

### 5.9 Những nơi đang giả định "đường điều tra = trừ điểm theo lỗi"
Theo bản đồ code, các chỗ lọc theo `pipeline === 'investigator'` và đọc `breakdown.errors` hay luật. Kế hoạch phải có một bảng cho từng chỗ: **chứng minh an toàn với rubric theo câu hỏi**, hoặc **loại rõ rubric theo câu hỏi**. Mặc định đề xuất là loại.

| Nơi | Mặc định |
|---|---|
| `scoring/score.service.ts` (`changedRules` 65-83, `recomputeForTeacher` 316-377, áp lại giá 417-542; lọc 338, 500) | Loại: đổi luật hay giá không ảnh hưởng rubric theo câu hỏi |
| `rules/price.service.ts:56` | Loại |
| `review-group/review-group.query.ts:44`, `review-group-confirm.ts:45` | Loại khỏi "xác nhận hàng loạt" (không có lỗi để gom nhóm) |
| `review/error-exception.service.ts:54` | Loại (không có lỗi) |
| `teacher-review.service.ts:87,120,263,292` | Kiểm: sửa điểm cả bài phải dùng được trên kết quả rubric theo câu hỏi |
| `scoring/result-detail.ts:113-141`, `result-triage.ts:23`, `current-score.ts:24` | Kiểm: đọc mảng rỗng không vỡ; thêm khối `qs` cho giao diện |
| `eval/investigator-runner.ts:65,71` | Giữ; thêm ca QS khi có |
| `problem/question-rubric.ts:74-83` (`cloneRubricForQuestion`) | **Kiểm kỹ**: nhân bản rubric theo từng câu của phiên nhiều câu đặt `kind` mặc định `qa` và bỏ `approach_id`, có thể làm mất cấu trúc QS |
| `scoring/score-inputs.ts:186` | **Kiểm kỹ**: lấy ca test theo câu mặc định của phiên, trong khi ngữ cảnh điều tra lấy theo câu của từng kết quả (`investigation-context.service.ts:55-57`); ảnh hưởng tới sàn phủ ca ở phiên nhiều câu |

### 5.10 Giao diện (trang kết quả của giảng viên)
Dựa trên `InvestigatorDossier` (`apps/web/src/app/teacher/grading/[resultId]/_components/investigator/`), biến thể cho rubric theo câu hỏi:
- Thẻ điểm: "đạt X trên Y của cách giải đã chọn, quy về N điểm" thay cho "tối đa trừ điểm bị trừ" (`ScoreCard.tsx`).
- Khối "Cách giải đã chọn" (kèm cách giải ứng viên còn lại và điểm của nó) và bảng các bước: verdict có chữ, điểm đạt/tối đa, bằng chứng (mở được lời gọi công cụ), bước bị từ chối bằng chứng đánh dấu rõ.
- Ẩn: `ErrorList` và liên kết "Sửa quy tắc", cột trần/bị trừ của `CriteriaTable`, `TestBundleMap` ánh xạ nhóm test sang luật, nhắc giá. Giữ: `CoverageSection`, banner cờ (thêm mã mới), nhật ký điều tra.
- Tiêu đề điểm tối đa dùng `rubric.totalPoints` (đã là cao nhất giữa các cách giải).
- Chi tiết bố cục tuân theo quy ước giao diện hiện có (token, sáng/tối, 390px) và là một mock-up riêng khi bắt đầu kế hoạch; không vẽ ở spec này.

### 5.11 Bật tắt và triển khai
- `QS_INVESTIGATION_ENABLED` tắt (mặc định): `startGrading` từ chối rubric theo câu hỏi trên bài đi đường điều tra (chốt chặn của spec A). Bật: chạy theo spec này.
- **Ai làm chốt chặn**: kế hoạch của spec A làm chốt chặn, cứng (không đọc cờ), ở `startGrading` và `lib/preflight.ts`. Kế hoạch của spec B giả định chốt chặn đã có và có một task đầu tiên đổi nó sang đọc cờ `QS_INVESTIGATION_ENABLED`. Hai kế hoạch không cùng sửa một chỗ; spec B không bắt đầu trước khi PR chốt chặn của spec A vào main.
- Thứ tự: spec A mục 7 (chốt chặn) vào trước; spec B phát triển sau cờ; bật thí điểm cho một phiên DSA có gói test; ghi benchmark; rồi cân nhắc bật mặc định.

## 6. Tiêu chí nghiệm thu

1. **Hàm thuần** `scoreQsInvestigation`: bước thiếu bằng chứng hợp lệ bị hạ; chọn cách giải thắng; M tính trên mọi cách giải; bước agent không nhắc là chưa đạt; `stepKey` lạ bị từ chối; hoà xác định theo `sort_order`; ví dụ "Tích lớn nhất" cho điểm tối đa 7 (không phải 28, tổng điểm mọi bước).
2. **Điều tra** với model kịch bản và sandbox giả (khuôn của các e2e hiện có): bước đạt có lời gọi hợp lệ được tính; mã bịa bị từ chối kèm cờ `evidence_rejected`; không lời gọi `ok` nào → `ungradable`; hết ngân sách không phát hiện → `ungradable`; gói test rỗng → `ungradable`; kiểm phát lại giữ nguyên hành vi.
3. **`decide` QS**: không bao giờ trả `auto`; đủ các cờ ở mục 5.6; sàn như rubric chung.
4. **Lưu trữ** (e2e có Postgres): `ai_total_score` đúng thang; `selected_approach_key` ghi cùng `UPDATE` (trigger bất biến không ném lỗi); `breakdown.qs` có mặt, `errors` rỗng; `criterion_results` vẫn `[]`; trạng thái `flagged_for_review`; `StoredInvestigation` bài cũ vẫn đọc được.
5. **Hồi quy**: toàn bộ test đường điều tra của rubric chung không đổi; đường đọc một lượt cho rubric theo câu hỏi không đổi; cờ tắt thì chốt chặn spec A vẫn từ chối.
6. **Các nơi ở mục 5.9**: mỗi chỗ có test chứng minh hoặc loại rõ; sửa điểm cả bài chạy được trên kết quả rubric theo câu hỏi; nhóm xác nhận hàng loạt và áp lại giá không chạm rubric theo câu hỏi; phiên nhiều câu giữ nguyên cấu trúc cách giải.
7. **Phản biện**: lăng kính đúng đắn chạy theo `stepKey`, bác được một bước; bước chưa kịp xác minh sinh `challenge_incomplete`; lăng kính bỏ sót và gian lận chạy được với rubric theo câu hỏi.
8. **Giao diện**: biến thể trang kết quả có test thành phần; bản cho rubric chung không đổi; ảnh chụp sáng/tối, 390px và 1280px đã xem; không tràn ngang.
9. **Diễn tập thật** (sandbox và model thật) trên mẫu DSA (ít nhất ba câu, mỗi câu có bài đúng và bài sai đã biết): ghi bản ghi benchmark theo quy ước dự án, so với đường đọc một lượt trên cùng bài: tỉ lệ khớp cách giải, chênh lệch điểm, tỉ lệ bằng chứng bị từ chối, chi phí và thời gian mỗi bài. Chỉ coi là xong khi lượt chạy chứng minh, không dựa vào đọc code. Tiêu chí này **chặn việc bật cờ** `QS_INVESTIGATION_ENABLED`, không chặn việc merge mã (mã vào main sau cờ tắt khi tiêu chí 1 đến 8 đạt). Lượt này cần sandbox và model thật, hiện phụ thuộc môi trường diễn tập (xem việc cần người vận hành ở spec chấm nhiều câu).
10. Kiểm chứng theo quy trình dự án (cổng tĩnh, vitest, review độc lập) trước khi báo xong.

## 7. Ngoài phạm vi
- Cách 1 (luật lỗi cho bước), tự chốt cho rubric theo câu hỏi, giao diện sửa từng bước, nhánh ảnh, thay đổi sandbox, dựng gói test tự động cho câu DSA (đã có luồng dựng thước), hub admin.

## 8. Để lại cho builder và việc cần kiểm
**Builder tự quyết**
- Đóng gói code agent QS; tên tệp/hàm; ngưỡng `approach_ambiguous` (đề xuất kèm test biên); thứ tự ưu tiên bước khi phản biện thiếu giờ; hình dạng JSON của khối `qs` miễn tương thích ngược.

**Cần kiểm trước khi lên kế hoạch** (không đoán)
- Nguồn của điểm câu (`problemPointsHundredths`) ở đường đọc một lượt và nó đến từ đâu khi phiên không nhiều câu.
- `cloneRubricForQuestion` có chạm rubric theo câu hỏi trong thực tế không (mục 5.9).
- Bundle ca test theo câu (`score-inputs.ts:186` so với ngữ cảnh) có lệch ở phiên nhiều câu không.
- Calibration (`criterion_results`) có giả định điều gì về kết quả của đường điều tra không.
- Ngân sách hai cách giải có vừa 25 lời gọi và 300 giây không; nếu không, quyết định tăng ngân sách hay giảm xuống một cách giải ứng viên.
- Chạy thử nhanh: một bài code với rubric theo câu hỏi trên đường điều tra hiện tại để xác nhận mô tả ở mục 1 (điểm tối đa sai, mọi bài bị gắn cờ). Phân tích này từ đọc code, chưa chạy.

## 9. Phương án đã cân nhắc

| Phương án | Nội dung | Kết cục |
|---|---|---|
| 1 | Giảng viên khai luật lỗi cho từng bước, dùng nguyên động cơ trừ điểm | Bỏ: checklist DSA là câu khẳng định, không có lỗi; phải viết lỗi cho hàng trăm bước; mất ngữ nghĩa cộng điểm của checklist |
| **2 (chọn)** | Agent xác minh từng bước bằng bằng chứng; code tính `scoreQs` | Do chủ dự án chọn; dùng được dữ liệu `rubric.txt` hiện có |
| 3 | Chỉ chặn rubric theo câu hỏi trên bài code, giữ đọc một lượt | Là chốt chặn tạm thời trong spec A, không phải đích: không có bằng chứng, không đáp ứng yêu cầu |
| Phụ: thêm giá trị `pipeline` mới | Một đường `investigator_qs` riêng | Bỏ (D4): cần migration enum và đụng trigger vòng đời, trong khi mọi nơi lọc `investigator` đều phải sửa bằng mọi cách |
| Phụ: agent tự khai một cách giải | Chỉ chấm một cách | Bỏ: dễ chấm sai khi bài khớp hai cách; D6 cho tối đa hai cách và code chọn |

## 10. Câu hỏi mở cho chủ dự án

**Đã chốt (2026-12-01): hướng (a).** Java vào đường điều tra qua spec C (`2026-12-01-java-investigator-design.md`, bộ chạy gọi hàm dùng chung bằng reflection), làm trước spec này. Spec này giữ ngôn ngữ trung lập; người dùng thật đầu tiên của nó là bài DSA Java khi spec C đã vào main. Các phương án đã cân nhắc, giữ lại để tra cứu:

1. **Ngôn ngữ của kỳ thi thật là gì?** Nếu DSA chấm bằng Java thì có ba hướng, mỗi hướng một phạm vi khác nhau:
   - (a) Đưa Java vào đường điều tra: thêm image sandbox `java`, thêm `java` vào `INVESTIGATOR_LANGUAGES`, và bộ chạy test Java trong luồng dựng gói test. Đây là việc hạ tầng đáng kể, nên tách thành spec riêng rồi mới đến spec này.
   - (b) Giữ spec này cho C++/Python (kỳ thi hoặc môn khác) và để DSA Java chấm đọc một lượt như hôm nay.
   - (c) Gắn bằng chứng vào đường đọc một lượt cho Java (không chạy mã): không đáp ứng "có điều tra" nên không đề xuất.
2. Đã có hay sắp có phiên C++/Python dùng rubric theo câu hỏi chưa? Nếu chưa thì chốt chặn D10 của spec A chỉ che một lỗi chưa ai gặp (vẫn nên có, vì nó rẻ).

## 11. Rủi ro
- Chi phí và thời gian mỗi bài tăng (xác minh nhiều bước, có thể hai cách giải, thêm lượt phản biện theo bước). Cần đo ở diễn tập thật trước khi bật mặc định.
- Bước mơ hồ ("phân tích độ phức tạp là O(n)") khó có bằng chứng chạy mã; có thể bị chấm chưa đạt dù đúng. Chấp nhận ở bản đầu vì mọi bài đều qua giảng viên (D5); ghi tỉ lệ để cân nhắc luật riêng cho loại bước này.
- Nhiều nơi giả định đường điều tra là trừ điểm theo lỗi (mục 5.9); bỏ sót một nơi có thể làm hỏng bài rubric theo câu hỏi một cách im lặng. Test mục 6.6 là lưới an toàn.
