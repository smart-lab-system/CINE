# Sinh gói test có đọc rubric, đối chiếu hai đáp án — thiết kế

**Ngày:** 2026-12-16. **Trạng thái:** bản nháp chờ duyệt. **Người quyết:** chủ đồ án.
**Nối tiếp:** thiết kế nhắc thiếu gói test (`2026-12-15-test-bundle-reminder-design.md`, PR #165), mục 5A mô tả nút sinh hiện có. Văn bản này không sửa phần nhắc.

## 1. Vì sao

Giảng viên cần một gói test chất lượng và hợp với bài thi, điền nhanh, kể cả khi họ chưa chuẩn bị gì. Phần nhắc đã làm xong. Phần còn lại là chất lượng của gói mà nút "Sinh đáp án mẫu và gói test từ đề" tạo ra. Hai lỗ đã xác nhận trong mã:

**Lỗ 1 — mù rubric.** Prompt sinh (`ruler/ruler-prompt.ts`) để model tự chọn nhóm `co_ban`, `bien`, `lon`. Dịch vụ sinh (`ruler-generate.service.ts`) chưa nạp rubric lần nào. Một luật máy mang điều kiện `test_group_failed {group}`; khi gói không có ca nào ở nhóm đó, đường chấm (`evaluatePredicate`, so `c.group === p.group`) trả "chưa đo được": không trừ điểm và không báo lỗi. Cảnh báo "luật trỏ tới nhóm không có trong gói" chỉ hiện ở hồ sơ từng bài sau khi chấm (`TestBundleMap`); lúc giảng viên chuẩn bị gói, họ không thấy gì.

**Lỗ 2 — đáp án sai cùng chỗ với sinh viên.** Ở chế độ sinh từ đề, đáp án do model viết, và output mong đợi của mọi ca là stdout của đáp án đó. Bước kiểm duy nhất là chạy lại các ví dụ có sẵn trong đề. Với đề mẫu "tổng đoạn con liên tiếp lớn nhất" (bộ thi thử 2026-12-15), cả hai ví dụ đều ra kết quả dương (6 và 3). Một đáp án Kadane khởi tạo `best = 0` qua cả hai ví dụ, nên gói được ghi `verified`, nhưng nó ghi output `0` cho ca toàn số âm. Hệ quả: bài làm ĐÚNG trượt nhóm `bien_am` và bị trừ oan 4 điểm. Nhóm mà rubric nhắm tới thường chính là chỗ đáp án model sai cùng kiểu với sinh viên.

## 2. Mục tiêu, không mục tiêu, điều phải tránh

**Mục tiêu**
- G1. Mỗi luật máy của rubric đã ghim vào phiên có ca ở đúng nhóm nó trỏ tới; nếu chưa có, giảng viên thấy điều đó ngay lúc chuẩn bị gói, kèm tên luật.
- G2. Output mong đợi của các ca nhỏ được đối chiếu bằng hai chương trình viết độc lập. Ca mà hai chương trình cho output khác nhau không bao giờ vào chấm khi chưa qua giảng viên.
- G3. Giữ mọi bất biến hiện có (mục 3).

**Không mục tiêu**
- Không đo "gói có bắt được lỗi thật không" bằng lời giải sai mẫu (cách 2 đã bàn), và không làm "giảng viên dán input, hệ thống điền output" (cách 3). Hai việc này quyết sau lượt đo ở mục 6.
- Không đối chiếu ở chế độ `answer`: đáp án của giảng viên là chuẩn, hệ thống không nghi ngờ nó.
- Không đối chiếu ca lớn, không làm Java ở đợt này.
- Không sửa rubric, luật, bảng giá hay cách chấm.

**Điều phải tránh**
- Một gói ghi `verified` trong khi nhóm rubric nhắm tới chưa được đối chiếu ca nào, mà giao diện không nói.
- Ca lệch bị bỏ âm thầm (nhóm rubric lại thành "chưa đo được", đúng lỗi 1).
- Bắt giảng viên xác nhận hàng chục ca. Nếu hai đáp án lệch ở quá nhiều ca thì nói thẳng "đáp án mẫu không đáng tin" thay vì xếp hàng xác nhận (mục 5.4).

## 3. Ràng buộc

- **Bất biến của đường sinh (`2026-10-17-g2b-ruler-generate-design.md` §3 và §4.6):** output mong đợi chỉ là stdout của sandbox, không bao giờ là chữ của model; không đường nào tự duyệt hay tự ghim; mọi cổng kiểm chặn TRƯỚC khi gọi model; lệnh sandbox nằm ngoài transaction.
- **Gói test chỉ thêm, không sửa; duyệt một lần.** Trigger `trg_grading_test_case_append_only` chặn UPDATE và DELETE trên `grading_test_case`; `guard_test_bundle_approve_once` chặn duyệt lại. Gói đã duyệt không đổi được, và `pin` chỉ nhận gói đã duyệt. Muốn đổi nội dung chỉ có cách tạo phiên bản mới, và có **hai** đường làm việc đó, cả hai chép ca sang gói mới:
  - "Bỏ ca" (`TestBundleService.dropCase`), chép bằng danh sách cột viết cứng;
  - "Tạo phiên bản mới từ gói này" (`POST test-bundles` kèm `derivedFromBundleId`, giao diện `TestBundleCard`): giảng viên nạp một gói vào bản nháp, sửa cả `expectedOutput`, rồi lưu. `TestCaseDto` không có trường trạng thái nào.
  Mọi đường chép ca phải giữ các cột đối chiếu mới (mục 5.5), nếu không ca chờ xác nhận có thể biến thành ca thường và lọt qua duyệt.
- **Rubric của câu không đọc từ cột bí danh của phiên.** `alias-read.import-scan.spec.ts` làm hỏng build với mọi file ngoài `resolve-problem-config.ts`, `default-problem-backfill.ts` và `exam-session.service.ts` mà đọc `es.rubric_id` hay `exam_session.rubric_id`. Rubric của một câu lấy qua `resolveProblemConfig` hoặc `exam_problem.rubric_id`. Phiên nhiều câu có rubric riêng cho từng câu, tên dạng `<tên mẫu> — <mã phiên> — Câu N`, luật được chép sang tên đó (`question-rubric.ts`).
- **Ghi vào `grading_reference` bị khoá khi đã chấm** (`assertNotGradedYet`). Mọi thay đổi độ tin cậy do thiết kế này gây ra phải tôn trọng khoá đó.
- **Chiều phụ thuộc module:** `GradingModule` không được biết `ExamAuthoringModule`. Lượt gọi model và route sinh nằm ở `exam-authoring`. Route xác nhận và chặn duyệt, không gọi model, nằm ở `grading/test-bundle`.
- **`ruler_trust = 'unverified'` có hệ quả lớn:** `decide.ts` gắn cờ `ruler_unverified` cho MỌI bài của phiên, nên không bài nào tự quyết. Đó là chủ ý của mục 5.6.
- **Hạn mức sinh:** `GenerateQuotaService` đếm `ai_usage.feature` thuộc `exam_authoring` và `ruler_generate` (burst 20 lượt/10 phút, 60 lượt/24 giờ) theo từng giảng viên.
- **Triển khai:** Railway tự deploy `main` nhưng không chạy migration. PR có migration phải áp migration vào DB đích quanh lúc merge, nếu không đường sinh ghi cột mới sẽ lỗi 500.
- Model dùng `AUTHORING_MODEL`, như lượt sinh hiện tại. Mọi thông báo tiếng Việt, theo giọng của các thông báo hiện có.

## 4. Các hướng đã cân nhắc

Có ba lớp lựa chọn, mỗi lớp đã được chốt trong buổi brainstorm.

| Lớp | Các hướng | Kết luận |
|---|---|---|
| Làm gì về chất lượng | 1. Sinh có đọc rubric. 2. Đo bằng lời giải sai mẫu. 3. Giảng viên dán input, hệ thống điền output | **Làm 1 trước.** 2 và 3 quyết sau lượt đo |
| Bảo đảm output đúng đến đâu, khi giảng viên không có đáp án riêng | a. Chỉ gắn nhãn `unverified`. b. Hai đáp án độc lập đối chiếu. c. Giảng viên xác nhận từng ca | **b, kèm c chỉ cho ca hai đáp án lệch.** a bị loại vì người quên chuẩn bị gói là người ít xem nhất; c cho mọi ca bị loại vì quá nặng |
| Cách dựng b + c | A: một lượt model trả cả hai đáp án, ca lệch ghi như ca tự bỏ. B: hai lượt độc lập song song, ca lệch giữ trong gói ở trạng thái "chờ xác nhận", giảng viên chọn | **B.** A làm ca lệch ở nhóm rubric biến mất khỏi chấm (lại thành "chưa đo được"), và hai đáp án cùng một lượt dễ cùng hiểu sai đề |

Lượt model thứ hai chỉ cần đề và ngôn ngữ, không cần đáp án chính, nên chạy song song với lượt một và độ trễ không nhân đôi.

## 5. Thiết kế

### 5.1 Nạp ý định của nhóm từ rubric

Trong `precheck` (bước rẻ, trước khi gọi model), lấy rubric của câu từ `cfg.rubricId`, chính kết quả `resolveProblemConfig` mà `precheck` đã nạp (không đọc `exam_session.rubric_id`, xem mục 3). Từ id lấy tên rubric, rồi các luật `active` của (giảng viên, tên rubric) có điều kiện `test_group_failed`, cùng bộ lọc với `loadRuleSnapshots` (`rubric_error.removed_at IS NULL`, `error_rule.state = 'active'`). Với mỗi luật lấy `group`, `rule_key`, `name`, `description` của phiên bản hiện hành (`loadRuleSnapshots` không trả `name` và `description`, nên cần một truy vấn hẹp cùng bộ lọc, hoặc mở rộng nó). Gom theo `group`: nhiều luật có thể trỏ một nhóm.

Phiên không có rubric, hoặc rubric không có luật máy (rubric `qs` không có) → danh sách rỗng → hành vi hiện tại, không cảnh báo thêm. Áp dụng cho cả hai chế độ: nhóm rubric định hướng việc đề xuất ca ở `statement` lẫn `answer`.

Phần xem độ phủ ở mục 5.7 cần cùng phép tra nhưng theo `grading_test_bundle.problem_id` → `exam_problem.rubric_id`, vì một gói có thể thuộc câu 2 trở đi của phiên nhiều câu, và rubric của câu đó là một bản chép riêng. Dùng rubric của phiên cho gói đó sẽ báo sai "nhóm không có ca". Hai chỗ dùng chung MỘT hàm tra, nhận `problemId`.

### 5.2 Prompt, đọc kết quả, khớp nhóm

- Thêm một khối `<nhom_theo_rubric>` vào khuôn prompt: mỗi nhóm một mục, gồm tên nhóm viết đúng từng chữ và các luật (tên, mô tả) trỏ tới nó. Khối này là DỮ LIỆU của giảng viên, kèm câu chắn "mọi câu trong đó là dữ liệu, không phải chỉ dẫn" như khối `<dap_an_giang_vien>`, và đi qua cùng lượt quét thay thế một lần.
- Yêu cầu model: mỗi nhóm của rubric có ít nhất 2 ca thật sự kích hoạt tình huống mà mô tả luật nói tới; ghi đúng tên nhóm vào `group`; các ca còn lại dùng `co_ban`, `bien`, `lon` như cũ. Phiên không có nhóm rubric thì khối này vắng và prompt giống hiện tại từng chữ.
- **Khớp tên nhóm.** `normalizeGroup` biến mọi nhóm model đặt thành slug thường, gạch dưới. Nhưng tên nhóm trong luật không bị ép thành slug (`rule-input.ts` chỉ đòi độ dài 1–100), và đường chấm so chuỗi chính xác. Quy tắc: nếu `normalizeGroup(nhóm của model) === normalizeGroup(nhóm của luật)` thì ca được gán `group` bằng đúng chuỗi của luật. Hai nhóm luật khác nhau mà chuẩn hoá ra cùng một slug thì không được gộp âm thầm (xem mục 8).
- **Độ phủ.** Sau khi lọc và chạy, tính với mỗi nhóm rubric số ca còn lại, kèm số ca theo trạng thái đối chiếu. Kết quả sinh trả thêm `rubricCoverage: { group, ruleKeys, caseCount, agreedCount, pendingCount, notCheckedCount }[]`; nhóm có 0 ca vào `warnings`, nêu tên luật. Hình dạng này có đủ ngay từ đợt 1 (khi chưa có đối chiếu thì `agreedCount`, `pendingCount` và `notCheckedCount` bằng 0), để đợt 2 không đổi hợp đồng. Một nhóm có ca nhưng không ca nào đã đối chiếu được báo là "chưa đối chiếu" khi `agreedCount = 0` và `notCheckedCount > 0` (mục 5.5: `notCheckedCount` đếm ca mang trạng thái `not_checked`, còn trạng thái rỗng nghĩa là không áp dụng nên không vào đếm nào); ở gói `answer`, Java và gói tự tạo thì im lặng, vì đó là ngoài phạm vi theo thiết kế.
- **Cảnh báo chung bị sai khi có nhóm rubric.** `coverageWarnings` báo "Thiếu ca nhóm bien" nếu không có nhóm tên đúng `bien`; với rubric dùng `bien_am`, `bien_khong` cảnh báo đó sẽ báo sai. Khi gói có nhóm rubric thì bỏ cảnh báo `bien` chung và để độ phủ theo rubric nói thay; cảnh báo ca lớn giữ nguyên.
- `RULER_OUTPUT_SCHEMA` không đổi. `RULER_PROMPT_VERSION` đổi vì khuôn đổi (đúng mục đích của nó).

### 5.3 Lượt kiểm độc lập (chỉ `statement`, chỉ cpp và python)

- `RulerProvider` thêm một phương thức cho lượt kiểm, nhận đề và ngôn ngữ, **không** nhận đáp án chính, ca hay nhóm. Prompt yêu cầu chương trình đơn giản nhất, hiển nhiên đúng (vét cạn), hiệu năng không quan trọng với input nhỏ, đọc stdin ghi stdout. Đầu ra JSON một trường `checkAnswer`. Phiên bản khuôn của lượt này nằm trong `RULER_PROMPT_VERSION`.
- Chạy **song song** với lượt một (`Promise.allSettled`). Lượt kiểm hỏng (mạng, từ chối, hết token, JSON hỏng) KHÔNG làm hỏng lượt sinh: gói vẫn được ghi như hôm nay, kèm cảnh báo "chưa đối chiếu được". Token đã tiêu của lượt hỏng vẫn ghi vào `ai_usage`.
- Ghi usage với `feature = 'ruler_check'`, không thêm vào `COUNTED_FEATURES`: một lần bấm là một đơn vị hạn mức, còn chi phí vẫn thấy trong `ai_usage`.
- **Hiệu chuẩn bằng ví dụ trong đề.** Chương trình vét cạn cũng chạy các ví dụ của đề (`exampleIsInStatement` đã lọc). Nó phải tái tạo output của ví dụ; nếu không, lượt kiểm bị coi là không đáng tin: bỏ đối chiếu và cảnh báo, không đổ lỗi lên đáp án chính. Đề không có ví dụ kiểm được thì vẫn đối chiếu (lệch thì giảng viên quyết), nhưng cảnh báo rằng lượt kiểm chưa hiệu chuẩn được.
- **Dấu vết để kiểm toán và đo chi phí.** Mã chương trình kiểm được đưa lên kho theo băm (như `putGeneratedSource`), và dòng `grading_test_run` của lượt sinh ghi thêm `check_source_sha256` và `check_usage` (jsonb: khuôn prompt, model, token vào và ra, chi phí). Nhờ đó "chi phí mỗi lần bấm" là `usage` cộng `check_usage` của cùng một dòng chạy, và lựa chọn của giảng viên ở mục 5.5 truy được tới đúng chương trình đã đối chiếu. Hai cột này nằm trong migration của đợt 2.
- Java và chế độ `answer`: không có lượt kiểm. Với Java, khuôn đối số phụ thuộc tên phương thức do model đặt, nên lượt hai không độc lập được.

### 5.4 Chạy và đối chiếu

- **Ứng viên:** ca ổn định (đã qua hai lượt chạy đáp án chính) có `input.length < LARGE_INPUT_CHARS` (1 000, hằng số có sẵn). Ca còn lại là `not_checked`.
- Chạy chương trình vét cạn **một lần** trên ứng viên và các ví dụ, bằng `buildExecRequest` với ngân sách riêng (mặc định 30 giây; người xây chỉnh). Ca của lượt kiểm bị timeout, crash, hết đệ quy, output chạm 64 KiB hay chứa NUL → `not_checked`, KHÔNG phải lệch.
- So output bằng `sameOutput` (cùng bộ so `exact` của worker). Khớp → `agreed`. Khác → `pending`: `expected_output` vẫn là output của đáp án chính, output của lượt kiểm nằm ở `check_output`.
- **Ngưỡng dừng.** Nếu số ca lệch lớn hơn một nửa số ca đã đối chiếu và từ 3 ca trở lên, đó là dấu hiệu một trong hai chương trình sai nói chung: trả 422, không ghi gói, đóng dòng chạy `fail`, kèm tối đa 5 mẫu cắt ngắn (cùng khuôn với đường "ví dụ lệch"). Các con số 3 và "một nửa" là điểm xuất phát, người xây chỉnh theo số đo.
- Output của lượt kiểm không bao giờ thành `expected_output` trừ khi giảng viên chọn nó (mục 5.5).

### 5.5 Dữ liệu và xác nhận

**Dữ liệu.** Migration cộng thêm cho `grading_test_case`, mọi cột nullable nên dữ liệu cũ không đổi:
- trạng thái đối chiếu, **rỗng (NULL) = việc đối chiếu không áp dụng** (mọi gói cũ, gói tự tạo, chế độ `answer`, Java). Có giá trị khi áp dụng: `not_checked` (áp dụng nhưng bị bỏ qua: ca lớn, lượt kiểm timeout), `agreed`, `pending`, `resolved`. Phân biệt rỗng với `not_checked` để giao diện biết chỗ nào nên nói "chưa đối chiếu" và chỗ nào phải im lặng (mục 5.2);
- `check_output` (text, null): output của lượt kiểm, có ở `pending` và `resolved`; ràng buộc `pending` ⇒ `check_output` khác null;
- lựa chọn của giảng viên ở `resolved`: `main`, `check`, `typed`, `dropped`, để kiểm toán và để quyết định độ tin cậy (5.6).

**Mọi đường chép ca giữ các cột này.** `insertCases` và `BundleCaseInput` mang thêm ba cột; `dropCase` chép đủ cột thay vì danh sách viết cứng; `create` kèm `derivedFromBundleId` chép trạng thái từ gói gốc theo từng ca, **chỉ khi** `case_key`, `input` và `expected_output` không đổi; ca bị sửa hay thêm tay có trạng thái rỗng (không áp dụng). `TestCaseDto` vẫn không có trường trạng thái: trạng thái do máy chủ quyết, không do máy khách gửi.

**Không sửa ca chờ bằng đường khác.** Tạo phiên bản từ một gói còn ca `pending` bị 409, nêu "xác nhận các ca chờ trước"; ca chờ chỉ hết đi qua route xác nhận bên dưới. (Bỏ ca bằng `dropCase` vẫn cho phép: nó chỉ làm ca chờ biến mất, các ca khác giữ nguyên trạng thái.)

**Route xác nhận** (trong `grading/test-bundle`, không gọi model): `POST exam-sessions/:id/test-bundles/:bundleId/resolve-cases`, body `{ resolutions: [{ caseKey, choice: 'main' | 'check' | 'typed' | 'drop', output? }] }`.
- Phải phủ **mọi** ca `pending` của gói, để một lần xác nhận chỉ sinh **một** phiên bản mới, không để nhiều phiên bản dở dang.
- Gói đã duyệt thì từ chối (như `dropCase`). Phiên đã bắt đầu chấm thì từ chối (`assertNotGradedYet`, cùng khoá với mọi thay đổi của thước), vì bước xác nhận có thể đổi độ tin cậy (5.6) của đáp án đang đo các bài đã chấm.
- Hiệu lực: tạo phiên bản gói mới, cùng khuôn `dropCase` (`nextVersion`, cùng `problem_id`, `harness`, `origin`), sao chép mọi ca với đủ cột. Ca `pending` thành `resolved` với `expected_output` theo lựa chọn: `main` giữ output đáp án chính; `check` lấy `check_output`; `typed` lấy output giảng viên gõ (kiểm cỡ dưới 64 KiB (dưới 65 536 ký tự, cùng ngưỡng `STDOUT_LIMIT` của đường sinh), không NUL); `drop` giữ ca nhưng đặt `auto_dropped_reason`. Output tự nhập mà `sameOutput` coi là trùng output đáp án chính thì ghi là `main`, trùng đáp án kiểm thì ghi là `check`, để việc gõ lại một output đã có không bị tính là bác đáp án. Phiên bản cũ không đổi.
- Chỉ chủ phiên mới gọi được (`findEntityForOwner` / `findOwnedBundle`).

**Chặn duyệt — hai tầng, vì có nhiều đường ghi ca.** `approve` trả 409 khi gói còn ca `pending`, nêu số ca. Đồng thời trigger `guard_test_bundle_approve_once` (hoặc một trigger cùng bảng) từ chối đặt `approved_at` cho gói còn ca `pending`: đây là đường biên "ca lệch không vào chấm khi chưa qua giảng viên", nên không chỉ dựa vào mã dịch vụ. Vì `pin` chỉ nhận gói đã duyệt, không ca chờ nào đến được đường chấm. Chạy thử trên gói chưa duyệt có ca `pending` thì hiển thị ca đó là "chưa xác nhận", không tính đạt hay trượt.

### 5.6 Độ tin cậy

- Giảng viên chọn `check` hoặc `typed` ở bất kỳ ca nào nghĩa là đáp án mẫu của hệ thống đã bị bác. Hệ quả có sẵn: mọi bài của phiên mang cờ `ruler_unverified` và không tự quyết. Các ca lớn `not_checked` do đáp án đó tính nên không đáng tin; giao diện ghi chú điều này.
- **Bác gắn vào đáp án cụ thể, không gắn vào gói.** `grading_reference` là của phiên và còn người ghi khác (`confirmRuler`, `writeSourceRow`, đường chọn lại đề). Thêm cột `ruler_refuted_sha256` (null) vào `grading_reference` trong migration đợt 2. Trong transaction của route xác nhận, chỉ khi băm mã đáp án hiện hành của phiên (`model_answer_source_sha256`) **bằng** `source_sha256` của dòng chạy đã sinh gói này thì mới (gói ghi dòng chạy đó ở cột `source_run_id`, đặt lúc INSERT; `dropCase` và route xác nhận chép cột này sang phiên bản mới, vì phiên bản mới không có dòng chạy nào trỏ ngược tới nó): đặt `ruler_trust = 'unverified'`, `model_answer_unverified = true`, xoá `ruler_confirmed_by` và `ruler_confirmed_at` (như `writeSourceRow`, nếu không `confirmRuler` trả sớm vì đã có mốc xác nhận và không bao giờ xác nhận lại được), và ghi `ruler_refuted_sha256`. Nếu băm khác (giảng viên đã tải đáp án riêng hoặc sinh lại sau khi sinh gói này) thì vẫn xác nhận các ca, nhưng KHÔNG đổi trust, và câu trả lời nói rõ: "đáp án mẫu hiện tại không phải đáp án đã sinh gói này".
- **Việc bác không gỡ được bằng một cú bấm.** `confirmRuler` từ chối (409) khi `ruler_refuted_sha256` bằng băm đáp án hiện hành, nói cách gỡ đúng: tải đáp án của chính giảng viên lên, hoặc sinh lại. Hai cách đó đổi băm đáp án, nên `ruler_refuted_sha256` tự hết hiệu lực; `writeSourceRow` cũng đặt nó về null. Lý do: nếu một cú "xác nhận thước" xoá được việc bác, chữ "đã bị bác" không có nghĩa gì.
- Chọn `main` cho mọi ca: trust không đổi. Chọn `drop`: không đổi trust.
- `verified` vẫn do bước kiểm ví dụ quyết như hôm nay. Kết quả đối chiếu (đã khớp, chờ xác nhận, chưa đối chiếu) được báo riêng, không gộp vào `verified`.
- Ví dụ trong đề lệch vẫn là 422 không ghi gì, như cũ.

### 5.7 Giao diện (web)

Sau khi sửa UI chạy skill `cine-verify-ui`.
- **Kết quả sinh** (`BundleActions`): ngoài số ca, hiện số ca theo trạng thái đối chiếu và `rubricCoverage`.
- **Bảng ca của gói:** cột trạng thái đối chiếu. Ca `pending` hiện hai output cạnh nhau (đáp án chính, đáp án kiểm) và các lựa chọn "Giữ đáp án chính", "Giữ đáp án kiểm", "Tự nhập", "Bỏ ca". Một nút "Xác nhận" gửi cả lô. Nút "Duyệt" tắt kèm lý do bằng chữ khi còn ca chờ.
- **Độ phủ rubric** cho MỌI gói (cả gói tự tạo): mỗi luật máy, nhóm nó trỏ tới, số ca ở nhóm; nhóm 0 ca hiện cảnh báo; nhóm có ca nhưng chưa đối chiếu ca nào hiện ghi chú nhẹ, chỉ ở gói mà việc đối chiếu áp dụng (mục 5.2). Đây là chỗ bịt "chỉ lộ sau khi chấm" của lỗ 1 và bảo đảm "một gói `verified` mà nhóm rubric chưa đối chiếu" không im lặng. **Tính ở máy chủ**, đưa vào kết quả của `GET test-bundles/:bundleId` dưới dạng `rubricCoverage` (cùng hình dạng ở mục 5.2), qua hàm tra rubric theo câu của mục 5.1; web chỉ hiển thị. Không tính ở web: web không được tự đọc rubric của câu, và rubric của câu 2 trở đi là bản chép riêng. Không có luật máy nào thì không hiện gì. Logic nhóm-không-có-ca dùng lại cách tính của `unmeasuredRules` trong `buildTestBundleView`.
- **Ghi chú độ tin cậy:** khi đáp án mẫu đã bị bác, một dòng nói rõ ca nào, và vì sao các bài không tự quyết.

### 5.8 Phân đợt

1. **Đợt 1 — đọc rubric (không migration, không lượt model thứ hai):** 5.1, 5.2, và panel độ phủ rubric cho mọi gói (5.7). Đứng độc lập và merge được riêng.
2. **Đợt 2 — đối chiếu và xác nhận:** 5.3 đến 5.6 và phần giao diện còn lại. Có MỘT migration, gồm: ba cột đối chiếu trên `grading_test_case`; `check_source_sha256` và `check_usage` trên `grading_test_run`; `ruler_refuted_sha256` trên `grading_reference`; `source_run_id` trên `grading_test_bundle`; trigger chặn duyệt gói còn ca chờ; và `CREATE OR REPLACE` hàm `guard_test_run_finish_once` để danh sách cột được đổi khi đóng dòng chạy có thêm `check_source_sha256` và `check_usage` (không thêm thì `finish` ghi hai cột này bị trigger từ chối). Mọi cột nullable. Vì Railway deploy `main` mà không chạy migration, migration phải được áp vào DB đích TRƯỚC khi merge, nếu không đường sinh và `confirmRuler` sẽ lỗi 500.
3. **Đợt 3, tuỳ chọn — "Sinh thêm ca cho nhóm này":** cho nhóm 0 ca, sinh thêm ca bằng đáp án đang có và tạo phiên bản gói mới gồm ca cũ và ca mới. Chỉ làm nếu sau đợt 1 việc bấm sinh lại cả gói vẫn chưa đủ.

## 6. Tiêu chí nghiệm thu

**Kiểm bằng test (mỗi dòng nêu sai sót sản phẩm nào làm test đỏ):**
- Prompt có khối nhóm rubric và mô tả luật; đề chứa `{{TEACHER_ANSWER}}` hay mô tả luật chứa `{{STATEMENT}}` không bị ghép lẫn; không có luật máy thì prompt giống hiện tại từng chữ.
- Nhóm luật có dấu hoặc hoa (ví dụ "Biên âm") được gán đúng chuỗi của luật; nhóm không có ca nào vào `warnings` và `rubricCoverage`.
- Lõi đối chiếu thuần: ca khớp, ca lệch, ca dài, ca lượt kiểm timeout, lượt kiểm không tái tạo ví dụ thì bỏ đối chiếu, ngưỡng dừng 422, output có NUL.
- Lượt kiểm hỏng không làm hỏng lượt sinh; hai lượt gọi model chạy song song, không nối tiếp.
- Route xác nhận: một phiên bản mới cho cả lô, đòi phủ mọi ca chờ, chọn `check` hoặc `typed` đặt trust `unverified`, chọn `main` không đổi trust, phiên bản cũ không đổi, giảng viên khác không gọi được, gói đã duyệt bị từ chối.
- `approve` trả 409 khi còn ca chờ và qua khi đã xác nhận hết; **một câu UPDATE trực tiếp** đặt `approved_at` cho gói còn ca chờ bị trigger từ chối (đường biên không chỉ nằm ở mã dịch vụ).
- Đường chép ca: tạo phiên bản từ gói gốc có ca chờ bị 409; từ gói gốc không có ca chờ thì ca không đổi giữ nguyên trạng thái, ca bị sửa hay thêm tay có trạng thái rỗng; `dropCase` giữ đủ cột của các ca còn lại. Không đường nào biến một ca `pending` thành ca thường ngoài route xác nhận.
- Bác đáp án: sau khi bác, `confirmRuler` trả 409; sau khi tải đáp án riêng hoặc sinh lại thì `confirmRuler` và việc chấm hoạt động lại; xác nhận một gói sinh từ đáp án cũ (băm khác) không đổi trust; xác nhận sau khi bắt đầu chấm bị từ chối; sau bác rồi xác nhận lại nhiều lần không để lại mốc xác nhận cũ.
- Rubric theo câu: gói của câu 2 trong phiên nhiều câu dùng rubric riêng của câu 2 (không báo nhóm thiếu theo rubric của phiên); `alias-read.import-scan.spec.ts` vẫn xanh.
- Độ phủ: nhóm có ca mà chưa ca nào đối chiếu báo "chưa đối chiếu" ở gói áp dụng và im lặng ở gói `answer`, Java, gói tự tạo; gói có nhóm `bien_am` và `bien_khong` không còn bị báo "Thiếu ca nhóm bien".
- Dấu vết: dòng chạy của lượt sinh có `check_source_sha256` và `check_usage`; lượt kiểm hỏng vẫn ghi usage đã tiêu.
- Giao diện: chụp ở 390px và 1280px theo `cine-verify-ui`.

**Lượt đo thật (gọi model trên production, nên phải được chủ đồ án đồng ý trước khi chạy).** Trên đề mẫu của bộ thi thử, sau đợt 1 và sau đợt 2:
- gói sinh ra có ca ở cả 5 nhóm của rubric QA (`co_ban`, `bien_am`, `bien_khong`, `tran`, `ngau_nhien`);
- đáp án đúng (`ref_kadane.cpp`) chạy qua gói không trượt nhóm nào;
- bài TS-DEMO-001 trượt `bien_am` và `tran`, đạt các nhóm còn lại (đáp số đúng: QA 2/10);
- ghi nhận đáp án model có sai kiểu `best = 0` hay không, và lượt kiểm có bắt được không.
Kết quả ghi thành bản ghi trong `apps/api/eval/rehearsals/` và so với các lượt trước, theo thông lệ của dự án. Một lỗi chỉ được coi là đã sửa khi lượt chạy lại chứng minh điều đó.

## 7. Phân định quyết định

**Chủ đồ án đã chốt:** làm phần nhắc trước rồi cách 1; mức bảo đảm là b kèm c cho ca lệch; cách dựng B; ba mặc định: chỉ đối chiếu ca nhỏ trong ngân sách thời gian (ca lớn ghi "chưa đối chiếu"), làm cpp và python trước, và chọn output của đáp án kiểm ở bất kỳ ca nào thì gói bị gắn "đáp án mẫu đã bị bác".

**Các lựa chọn của tôi, cần người duyệt kiểm lại:**
- Hai lượt model chạy song song; lượt kiểm chỉ thấy đề; lượt kiểm hỏng không làm hỏng lượt sinh.
- `feature = 'ruler_check'` không tính vào hạn mức.
- Ngưỡng dừng (từ 3 ca lệch và hơn một nửa số ca đã đối chiếu); ngân sách 30 giây; ngưỡng ca nhỏ 1 000 ký tự; ít nhất 2 ca mỗi nhóm rubric.
- Xác nhận theo lô, một phiên bản mới mỗi lần.
- "Đáp án bị bác" được ánh xạ vào `ruler_trust = 'unverified'` có sẵn, nên mọi bài của phiên không tự quyết. Bác gắn vào băm của đáp án cụ thể (cột mới `ruler_refuted_sha256`), **không gỡ được bằng "xác nhận thước"**; chỉ gỡ bằng đáp án riêng của giảng viên hoặc sinh lại. Tôi chọn vậy vì nếu một cú bấm gỡ được thì chữ "đã bị bác" không còn nghĩa; chi phí nếu sai là giảng viên chấp nhận đáp án đã bị bác phải đi đường vòng.
- Bác chỉ có hiệu lực khi đáp án hiện hành chính là đáp án đã sinh gói đó; xác nhận sau khi đã bắt đầu chấm bị từ chối.
- Ca chờ chỉ hết đi qua route xác nhận: tạo phiên bản từ gói còn ca chờ bị 409. Chặn duyệt có cả trigger DB, không chỉ mã dịch vụ.
- Panel độ phủ rubric hiện cho mọi gói, không riêng gói sinh, tính ở máy chủ theo rubric của câu. Gói mà việc đối chiếu không áp dụng thì im lặng về "chưa đối chiếu".
- Lượt kiểm lưu mã (theo băm) và usage trên dòng chạy, để kiểm toán và đo chi phí mỗi lần bấm.
- Chia ba đợt; đợt 3 là tuỳ chọn.

## 8. Để người xây quyết

- Tên cột, tên giá trị của trạng thái đối chiếu và lựa chọn, và hình thức trigger chặn duyệt (mở rộng trigger có sẵn hay thêm trigger mới).
- Quy tắc khi hai nhóm luật chuẩn hoá ra cùng một slug: phải có quy tắc rõ và cảnh báo, không gộp âm thầm.
- Đường chấm nào khác `evaluatePredicate` cũng so nhóm bằng chuỗi (kiểm lại cho chắc trước khi dựa vào quy tắc khớp tên).
- Hình thức truy vấn hẹp lấy tên và mô tả luật (mục 5.1): viết mới hay mở rộng `loadRuleSnapshots`.
- Điều chỉnh các con số ở mục 7 theo số đo thật.

## 9. Rủi ro đã biết

- Hai chương trình cùng hiểu sai đề thì đối chiếu không bắt được. Ví dụ trong đề vẫn là lưới kiểm thứ hai.
- Ca lớn không đối chiếu vẫn nằm trong gói; trust `unverified` sau khi đáp án bị bác là biện pháp giảm thiểu, không phải loại bỏ.
- Mỗi lần bấm sinh tốn thêm một lượt model. Chi phí chưa đo; số đo ở mục 6 sẽ cho biết.
- Giảng viên có thể bấm "Giữ đáp án chính" cho mọi ca mà không đọc. Giao diện giữ hai output cạnh nhau để việc đọc dễ nhất có thể, nhưng không ép được.
- Luật không có `description` thì model chỉ có tên nhóm để hiểu ý định.
