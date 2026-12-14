# Trang Rubric hợp nhất và Bảng lỗi chỉ cho rubric chung (spec A: giao diện)

**Ngày:** 2026-12-01
**Trạng thái:** draft, chờ duyệt
**Mock-up:** `docs/superpowers/mockups/2026-12-01-qs-rubrics-page.html` (mở bằng trình duyệt: 7 màn, sáng/tối, công tắc "Ghi chú cho spec" hiện nhãn Có sẵn / Mới / Cần API)
**Liên quan:**
- Spec B `2026-12-01-qs-investigation-design.md`: rubric theo câu hỏi chấm bài code bằng đường điều tra. Spec này không làm việc đó.
- `2026-11-18-qa-qs-rubric-design.md`, `2026-11-18-qs-rubric-ui-design.md`, `2026-10-07-rules-by-rubric-design.md`.

Quy ước: **Anh chốt** là quyết định đã được chủ dự án xác nhận trong hội thoại thiết kế; **Em đề xuất** là lựa chọn của người soạn spec, chưa ai duyệt, cần soát lại khi đọc.

---

## 1. Vấn đề

Mọi điều dưới đây đã kiểm bằng code, ngày 2026-12-01.

1. Menu "Rubric" có ba mục. Mục "Rubric chung" trỏ tới `/teacher/rubrics/qa`, trang này chỉ `redirect('/teacher/dashboard')` (`apps/web/src/lib/nav-config.ts:104`, `apps/web/src/app/teacher/rubrics/qa/page.tsx`). Giảng viên bấm vào thì văng về Dashboard.
2. Rubric được tạo và sửa ở hai nơi. Bảng lỗi (`/teacher/rules`) tạo được cả rubric chung và rubric theo câu hỏi (hộp thoại `RubricDialog` không giới hạn loại) và là nơi duy nhất sửa rubric theo câu hỏi (nút "Sửa cách giải & bước" ở `RubricMeta`). Trang "Rubric theo câu hỏi" (`/teacher/rubrics`) cũng tạo được nhưng chi tiết `/teacher/rubrics/[id]` chỉ xem, không có nút sửa.
3. Bảng lỗi chỉ có nghĩa với rubric chung. Với rubric theo câu hỏi, nó luôn "ready" và không có lỗi (`apps/web/src/lib/rubric-board.ts:45`); trang tự ghi "Tạm thời không gắn lỗi vào bước". Ở backend, bảng lỗi chỉ được nạp trong đường điều tra bài code (`apps/api/src/grading/pipeline/investigation-context.service.ts:93`).
4. Mọi nút "Tạo rubric" trong hệ thống dẫn về Bảng lỗi (`RubricRow.tsx:59`, `BulkDialog.tsx:36`, `exam-sessions/new/_components/RubricPicker.tsx:70`), không nút nào dẫn tới trang "Rubric theo câu hỏi".
5. Bộ chọn rubric của Bảng lỗi trộn hai loại và không lọc theo loại hay môn. Import DSA tạo một rubric theo câu hỏi cho mỗi câu (25 rubric cho `dsa_vi_03`), nên bộ chọn phình lên.

## 2. Mục tiêu, không phải mục tiêu, điều phải tránh

**Mục tiêu**
- Một trang "Rubric" là nơi duy nhất để xem, tìm, tạo, sửa rubric, cho cả hai loại.
- Bảng lỗi chỉ còn một việc: chọn rubric chung rồi soạn lỗi và điểm trừ.
- Giảng viên phân biệt được hai loại ngay trên danh sách (cột Loại, bộ lọc loại).
- Không còn liên kết chết; mọi chỗ bảo "tạo rubric" dẫn đúng nơi.

**Không phải mục tiêu**
- Không đổi mô hình dữ liệu rubric, không đổi cách chấm điểm của hai loại.
- Không cho rubric theo câu hỏi chấm bài code bằng đường điều tra (đó là spec B).
- Không thêm xoá hay lưu trữ rubric cho giảng viên (lưu trữ là việc admin; API giảng viên không có `DELETE`).
- Không đổi nội dung Bảng lỗi (lỗi, giá, waiver, lỗi AI đề xuất, thư viện lỗi).
- Không làm "Nhập từ văn bản (rubric.txt)"; để giai đoạn sau, có ghi trong mock-up.

**Điều phải tránh**
- Rubric theo câu hỏi có hai đường tạo.
- Bảng lỗi liệt kê rubric mà nó không dùng được.
- Làm mất khả năng sửa rubric ở bất kỳ loại nào khi cắt nút khỏi Bảng lỗi.

## 3. Quyết định

| # | Quyết định | Ai chốt |
|---|---|---|
| D1 | Trang "Rubric" (`/teacher/rubrics`) hợp nhất rubric chung và rubric theo câu hỏi: một danh sách, cột Loại, bộ lọc loại | Anh chốt |
| D2 | Bảng lỗi bỏ chức năng tạo rubric và sửa tiêu chí; chỉ còn chọn rubric để soạn bảng lỗi | Anh chốt |
| D3 | Bảng lỗi chỉ liệt kê rubric chung (hệ quả của việc chọn cách 2 ở spec B: rubric theo câu hỏi không dùng bảng lỗi) | Anh chốt |
| D4 | Tách tạo và soạn: hộp thoại nhỏ chọn loại, cách bắt đầu, tên, môn; rồi sang trang soạn | Anh chốt |
| D5 | Nút "Sửa" nằm ngay trên trang chi tiết, cho cả hai loại | Anh chốt |
| D6 | Danh sách nhóm theo môn là mặc định, có công tắc sang danh sách phẳng | Anh chốt |
| D7 | Tên người dùng thấy: **Chung** và **Theo câu hỏi** (theo `docs/ui-refactor/glossary.md`); QA/QS chỉ ở code và tài liệu | Em đề xuất |
| D8 | Menu hai mục phẳng "Rubric" và "Bảng lỗi"; bỏ nhóm xổ xuống và mục "Rubric chung" | Em đề xuất |
| D9 | Chip tình trạng: Tất cả / Đang dùng / Chưa dùng / Đang dùng ở phiên chấm. "Dùng" của rubric chung chỉ tính phiên thi (rubric chung không gắn vào câu kho đề) | Em đề xuất |
| D10 | Chốt chặn tạm thời: chặn bắt đầu chấm khi phiên có bài code C++/Python mà rubric ghim là rubric theo câu hỏi, cho đến khi spec B bật (xem mục 7) | Em đề xuất |
| D11 | Route: giữ `/teacher/rubrics` và `/teacher/rubrics/[id]`; thêm `/teacher/rubrics/[id]/sua` (sửa) và `/teacher/rubrics/moi` (bản nháp chưa lưu); bỏ `/teacher/rubrics/qa` (chuyển hướng sang `/teacher/rubrics?loai=chung`); giữ `/teacher/rules` | Em đề xuất |

## 4. Thiết kế từng màn (theo mock-up)

### 4.1 Danh sách Rubric (`/teacher/rubrics`)
- Tiêu đề "Rubric", mô tả một câu nói rõ hai loại. Nút chính "Tạo rubric".
- Hàng chip tình trạng (D9) và hàng bộ lọc: ô tìm theo tên rubric hoặc tên câu; bộ lọc loại (Mọi loại / Chung / Theo câu hỏi, tham số URL `loai`); môn; năm học và học kỳ (giữ cách lọc theo lớp đang dạy của trang hiện tại); sắp xếp (mới cập nhật, tên, dùng nhiều nhất); công tắc nhóm theo môn / danh sách.
- Cột: Rubric (tên, dòng phụ), Loại, Cấu trúc, Điểm tối đa, Dùng ở, Cập nhật, thao tác. Cột Cấu trúc đổi theo loại: chung hiện số tiêu chí và số lỗi; theo câu hỏi hiện số cách giải và số bước.
- Dòng phụ: rubric theo câu hỏi hiện "Câu: tên câu" khi gắn được câu kho đề; rubric chung hiện "Dùng chung nhiều câu".
- Mũi tên đầu dòng mở xem nhanh ngay trong danh sách: tiêu chí và điểm tối đa (chung), hoặc cách giải với thanh điểm, cách cao nhất đánh dấu (theo câu hỏi).
- Thao tác: nút Sửa; menu "…" theo loại. Chung: Mở chi tiết, Sửa tiêu chí & điểm tối đa, Mở Bảng lỗi, Nhân bản. Theo câu hỏi: Mở chi tiết, Sửa cách giải & bước, Nhân bản, Gắn vào đề thi, và cả hai có Lịch sử phiên bản.
- Rubric "Chưa dùng" hiện huy hiệu vàng có chữ (không chỉ màu).

### 4.2 Chi tiết rubric (`/teacher/rubrics/[id]`)
- **Theo câu hỏi:** thông tin, cấu trúc cách giải dạng thẻ mở/đóng (mặc định mở cách đầu), lời giải thích cách quy điểm về điểm tối đa, cột phải gồm Thông tin, Đang dùng ở (đề trong kho đề, phiên thi kèm trạng thái chấm), Phiên bản. Nút: Sửa cách giải & bước, Nhân bản, Gắn vào đề.
- **Chung** (trang mới; hiện chỉ có một dòng "Rubric này không phải rubric theo câu hỏi"): bảng tiêu chí với điểm tối đa và tình trạng lỗi của từng tiêu chí; cột phải có thẻ "Bảng lỗi" tóm tắt (tổng số lỗi, số lỗi có điểm trừ, số tiêu chí thiếu lỗi) kèm nút "Mở Bảng lỗi"; thông tin; đang dùng ở. Nút: Sửa tiêu chí & điểm tối đa, Nhân bản, Mở Bảng lỗi.
- Câu giải thích trên trang chung nói rõ Bảng lỗi chỉ dùng khi chấm bài code bằng đường điều tra.
- "Gắn vào đề thi…" (menu danh sách và nút ở chi tiết rubric theo câu hỏi) là **liên kết sang Kho đề của môn** của rubric; việc gắn vẫn làm ở biểu mẫu câu hỏi (`ExamBankForm`, đã có chọn rubric). Không thêm bộ chọn hay API mới ở trang Rubric. Mục "Đang dùng ở" liệt kê câu kho đề kèm liên kết nên giảng viên thấy câu đã gắn.

### 4.3 Tạo rubric (hộp thoại)
- Một hộp thoại duy nhất, đặt ở trang Rubric. Ba lựa chọn loại giữ đúng ý của `RubricCreateKind` (`qa`, `qs-multi`, `qs-single`) trong `RubricDialog`: **Chung**, **Theo câu hỏi nhiều cách giải**, **Theo câu hỏi một cách giải**.
- "Bắt đầu từ": rubric đã có (sao chép; nguồn lọc theo loại đã chọn), tạo trống, nhập từ văn bản (chỉ hiện nếu có API, mục 5).
- Điền tên và môn (môn bắt buộc, như hiện nay). Tên không được trùng tên rubric nào của chính giảng viên: server coi cùng (giảng viên, tên) là phiên bản kế tiếp, nên một rubric "mới" trùng tên sẽ lặng lẽ thành bản N+1 của rubric cũ. Hộp thoại kiểm trên danh sách `useRubrics()` và báo lỗi ở ô tên.
- **Hộp thoại không lưu gì.** `POST /rubrics` từ chối rubric rỗng (QA cần ít nhất một tiêu chí, QS cần ít nhất một cách giải; `rubric.service.ts:129-143`) và giảng viên không xoá được rubric, nên tạo rubric rỗng để rồi soạn sẽ để lại rác vĩnh viễn và có thể bị ghim vào phiên. Nút "Tạo và soạn" chỉ chuyển sang trang soạn ở chế độ **bản nháp chưa lưu** (4.4, route `/teacher/rubrics/moi`) kèm tham số loại, tên, môn, và rubric nguồn nếu chọn "sao chép". Rubric chỉ tồn tại khi giảng viên bấm "Lưu phiên bản v1".
- **Kho đề (`ExamBankForm`) giữ nguyên hộp thoại soạn đầy đủ hiện có** (`RubricDialog` kèm biểu mẫu cách giải ngay trong hộp thoại; sau khi lưu trả id về cho câu, không chuyển trang). Đây là ngoại lệ có chủ đích: ở đó cần có id ngay để gắn vào câu, mà hộp thoại mới không tạo gì. Chỉ trang Rubric dùng luồng "hộp thoại nhỏ rồi trang soạn".

### 4.4 Trang soạn (`/teacher/rubrics/[id]/sua` và `/teacher/rubrics/moi`)
- Thay cửa sổ hộp thoại chiếm 75% màn hình (`QsRubricForm`, `RubricForm`). Có thanh lưu dính đáy: "N thay đổi chưa lưu", "Bỏ thay đổi", "Lưu phiên bản vN+1". Lưu = tạo phiên bản mới qua `POST /rubrics` đúng như hiện nay.
- Hai chế độ dùng chung một thành phần: **sửa** (`[id]/sua`, tải rubric có sẵn, lưu thành vN+1) và **nháp mới** (`/teacher/rubrics/moi?loai=&ten=&mon=&tu=`, chưa có id; nếu có `tu` thì điền sẵn nội dung từ rubric nguồn; nút lưu ghi "Lưu phiên bản v1" và là thời điểm duy nhất rubric được tạo). "Bỏ thay đổi" ở chế độ nháp quay về danh sách, không còn gì lưu lại. Tham số URL thiếu hoặc sai (loại lạ, môn không tồn tại) thì chuyển về danh sách với thông báo.
- Sau khi lưu bản mới của rubric đã được dùng, hiện dòng nói rõ: "Phiên thi và câu kho đề đang dùng bản cũ không tự đổi sang bản mới." (phiên và câu kho đề ghim theo id phiên bản). Đổi ghim sang bản mới nằm ngoài phạm vi (mục 9).
- **Theo câu hỏi:** thẻ cách giải, kéo đổi thứ tự cách giải và bước, nhân bản cách giải, ô điểm từng bước; cột phải tóm tắt điểm các cách giải (thanh), điểm tối đa của rubric, và danh sách kiểm tra trước khi lưu (mỗi cách giải có tên và ít nhất một bước, mọi bước có điểm lớn hơn 0, tên không trùng); mục chưa đạt bấm để nhảy tới ô.
- **Chung:** bố cục trang giống nhau, thân trang là biểu mẫu tiêu chí và điểm tối đa của `RubricForm` hiện có (khoá tiêu chí cố định, cảnh báo khi xoá tiêu chí còn lỗi). Mock-up không vẽ lại phần này.
- Rời trang khi còn thay đổi chưa lưu thì hỏi xác nhận.

### 4.5 Bảng lỗi (`/teacher/rules`)
- Bỏ: nút "Rubric mới" (ở `RubricTabs` và `RubricPicker`), nút "Sửa tiêu chí & điểm tối đa" và mọi lối mở `RubricDialog` trong trang.
- Bộ chọn chỉ liệt kê rubric chung. Cuối dải chọn có liên kết "Cần rubric mới? Tạo ở trang Rubric". Dòng thông tin có liên kết "Mở rubric để sửa tiêu chí".
- Mô tả trang nói rõ: dùng khi chấm bài code bằng đường điều tra (hệ thống chạy mã, tìm lỗi theo bảng này rồi trừ điểm).
- Giữ nguyên: lỗi theo tiêu chí, lỗi AI đề xuất, thư viện lỗi, điểm trừ, đánh dấu "Máy kiểm chắc chắn" / "AI đọc mã", banner "Còn N việc", waiver, đường dẫn `?rubric=<tên>`.
- Trạng thái rỗng: chưa có rubric chung thì dẫn sang trang Rubric (thay cho `Onboarding` tạo rubric tại chỗ).
- Truy cập `/teacher/rules?rubric=<tên>` với tên của một rubric theo câu hỏi: không mở rubric đó; hiện thông báo "Rubric theo câu hỏi không dùng Bảng lỗi" kèm liên kết sang chi tiết rubric.

### 4.6 Mobile (dưới 820px)
- Danh sách đổi thành thẻ (`RubricCards` đã có): huy hiệu loại ở góc, dải ba số liệu đổi theo loại, hàng nút cao 44px. Chip lọc cuộn ngang; bộ lọc loại là thanh ba nút; ô tìm và hai ô chọn xếp dọc.
- Chi tiết có thanh nút dính đáy với "Sửa". Không tràn ngang ở 390px.

### 4.7 Trạng thái
Đang tải (khung xương giữ chiều cao dòng), chưa có rubric, không khớp bộ lọc, Bảng lỗi chưa có rubric chung, Bảng lỗi khi chỉ có rubric theo câu hỏi. Xem màn 7 của mock-up.

## 5. Dữ liệu và API

| Cần | Hiện có | Việc cần |
|---|---|---|
| Loại, tiêu chí, cách giải, số lỗi, phiên dùng kèm trạng thái chấm | `useRubricOverview` (`RubricOverview`: kind, criteria, approaches, errorCount, sessions), đã dùng ở Bảng lỗi | Dùng lại cho trang Rubric. **Kiểm** overview trả đủ cả rubric theo câu hỏi và mọi rubric của giảng viên. **Sửa**: truy vấn phiên dùng chỉ nối câu số 1 (`rubric-overview.service.ts:114`, `ep.ordinal = 1`), nên rubric chỉ dùng ở câu 2 trở đi của phiên nhiều câu bị tính "Chưa dùng" sai; đổi thành nối mọi câu của phiên và đếm phiên không trùng. Số liệu "Dùng ở" gộp theo tên rubric (mọi phiên bản), mỗi dòng ghi phiên bản đang ghim |
| Môn, phiên bản, ngày tạo/cập nhật, đang hiện hành | `useRubrics()` | Có sẵn |
| Số đề kho đề gắn mỗi rubric | Chỉ `useExamsLinkingRubric(courseId, rubricId)` cho từng rubric | **Cần endpoint gộp** trả số đề cho cả danh sách (tránh N lần gọi) |
| Tên câu hỏi gắn rubric (dòng phụ) | Không có | **Cần** API trả từ `course_exam_question.rubric_id` (một câu có thể gắn nhiều đề: định rõ lấy câu nào) |
| Lịch sử phiên bản | Cột `version`, `isActive` | **Kiểm** danh sách API có trả bản cũ không; nếu không thì "Xem phiên bản cũ" để giai đoạn sau |
| Nhập từ văn bản | Backend có `parse-dsa-rubric` cho import DSA, chưa mở API | Tuỳ chọn, giai đoạn sau |

## 6. Các thay đổi lan sang chỗ khác

| Tệp (dưới `apps/web/src` trừ khi ghi khác) | Thay đổi |
|---|---|
| `lib/nav-config.ts`, `lib/nav-config.test.ts`, `components/layout/sidebar-nav.tsx` | Menu phẳng hai mục (D8) |
| `app/teacher/rubrics/qa/page.tsx` và test | Xoá; chuyển hướng `/teacher/rubrics/qa` sang `/teacher/rubrics?loai=chung` |
| `app/teacher/rubrics/page.tsx`, `_components/RubricCards.tsx`, `filter-qs-rubrics.ts` (và test) | Mở rộng cho hai loại; thêm lọc loại và chip D9 |
| `app/teacher/rubrics/[id]/page.tsx` (và test) | Chi tiết hai loại; bỏ câu "Xem cấu trúc chung ở Bảng lỗi"; thêm nút Sửa |
| `app/teacher/rubrics/[id]/sua/` | Trang mới |
| `app/teacher/rules/_components/RubricDialog.tsx`, `QsRubricForm.tsx` | Dùng cho hộp thoại tạo mới và trang soạn; có thể chuyển sang thư mục `rubrics` (builder quyết) |
| `app/teacher/rules/page.tsx` | Bỏ `RubricDialog`, bỏ tạo/sửa; lọc rubric chung; xử lý `?rubric=` của rubric theo câu hỏi |
| `app/teacher/rules/_components/RubricSwitcher.tsx`, `RubricTabs.tsx`, `RubricPicker.tsx`, `RubricMeta.tsx`, `Onboarding.tsx` | Bỏ nút tạo/sửa, thay bằng liên kết sang trang Rubric |
| `hooks/useRulesLink.ts`, `lib/rules-links.ts` (+ nơi gọi: `lib/preflight.ts`, `grading/_components/RubricRow.tsx`, `LeverageLine.tsx`, `ReapplyPricesPanel.tsx`, `FinalizePanel.tsx`, `grading/page.tsx`, `grading/finalize/page.tsx`, `InvestigatorDossier.tsx`, `ErrorList.tsx`, `CaseFlagsBanner.tsx`, `TestBundleMap.tsx`) | Liên kết tới rubric chung vẫn là Bảng lỗi; liên kết tới rubric theo câu hỏi phải là chi tiết rubric. `lib/preflight.ts` link "Mở cấu trúc QS" hiện dùng `rulesHref(tên)` phải đổi |
| `grading/_components/RubricRow.tsx:59`, `grading/_components/session-list/BulkDialog.tsx:36`, `exam-sessions/new/_components/RubricPicker.tsx:70` | Câu "Tạo rubric ở Bảng lỗi" đổi thành trang Rubric |
| `exam-bank/_components/ExamBankForm.tsx` | Giữ nguyên hành vi, vẫn dùng hộp thoại soạn đầy đủ (4.3, ngoại lệ có chủ đích); kiểm nó vẫn chạy khi `RubricDialog` được tách một bản cho trang Rubric |
| `docs/ui-refactor/glossary.md` | Cập nhật thuật ngữ (mục "Rubric chung" nay là một loại trong trang Rubric) |

## 7. Chốt chặn tạm thời cho rubric theo câu hỏi trên bài code (D10)

Theo code hôm nay, `pipelineFor` (`apps/api/src/grading/pipeline.ts`) chọn đường chấm theo loại bài nộp và ngôn ngữ, không nhìn loại rubric. Bài `code_project` khai C++/Python đi đường điều tra, mà đường đó không có chỗ nào xử lý rubric theo câu hỏi: nạp mọi tiêu chí của mọi cách giải (`scoring/score-inputs.ts:182`), lấy tổng chúng làm điểm tối đa (`decision/decide.ts:54`), gắn cờ `criterion_without_rules` cho mọi bước (`decide.ts:128-135`) và tính trọn điểm vì không có lỗi để trừ. Ví dụ "Tích lớn nhất": điểm tối đa hiện ra là 28 (tổng điểm mọi bước của 5 cách giải: 7 + 5 + 6 + 5 + 5) thay vì 7.

Hành vi chốt chặn:
- Phạm vi kiểm là **từng bài nộp cần chấm**, không phải cả phiên: rubric ghim theo từng câu (`exam_problem.rubric_id`), `startGrading` lấy rubric của mỗi bài qua `rubricOf(submission)` (`grading-run.service.ts:271,366,427`), nên phiên nhiều câu có thể trộn loại rubric và đường chấm. Với mỗi bài, nếu `pipelineFor` cho đường điều tra và rubric đã giải ra của chính bài đó là theo câu hỏi thì bài đó bị chặn.
- Hành vi khi bị chặn: từ chối bắt đầu chấm, nêu tên các câu và bài bị chặn, với thông báo "Rubric theo câu hỏi chưa chấm được bằng đường điều tra bài code. Dùng rubric chung cho câu này, hoặc đợi tính năng này." (Không chấm một phần: một bài bị chặn thì cả lượt không bắt đầu, để giảng viên không tưởng đã chấm xong.)
- Mọi cửa vào chấm đều phải qua cùng một hàm kiểm: `startGrading` và `regradeStuck` (`grading.controller.ts:153,361`), cộng bất kỳ đường chạy lại hay chấm hàng loạt nào builder tìm ra khi duyệt các nơi gọi `pipelineFor`; mỗi cửa có test riêng.
- Màn chuẩn bị chấm (`lib/preflight.ts`) hiện dòng chặn tương ứng trước khi giảng viên bấm. Dòng này cần loại rubric và ngôn ngữ của từng câu; nếu dữ liệu đó chưa có ở client thì thêm vào dữ liệu preflight (việc của kế hoạch, không đoán).
- Phiên chỉ có bài viết hoặc code ngôn ngữ khác (đường đọc một lượt) không bị chặn; rubric theo câu hỏi vẫn chấm như cũ.
- Chốt chặn được gỡ khi spec B bật.

Đây là thay đổi backend nhỏ nằm trong spec giao diện, vì nó che một lỗi tính điểm thật. Cần anh duyệt riêng (D10).

## 8. Tiêu chí nghiệm thu

1. `/teacher/rubrics` hiện cả hai loại; cột Loại đúng; lọc loại, môn, tìm, chip tình trạng, nhóm/phẳng hoạt động; tham số `loai` giữ khi tải lại.
2. Trang chi tiết có nút Sửa cho cả hai loại; lưu ở trang soạn tạo phiên bản mới và không đổi hành vi của `POST /rubrics`; rời trang khi chưa lưu có hỏi.
3. Chi tiết rubric chung hiện tiêu chí và tóm tắt Bảng lỗi với số liệu khớp `useRubricOverview`.
4. Hộp thoại tạo có đủ ba loại; "Tạo và soạn" chuyển đúng trang soạn; kho đề tạo rubric theo câu hỏi vẫn gắn được id vào câu.
5. Bảng lỗi: không còn nút tạo/sửa rubric; không liệt kê rubric theo câu hỏi; trạng thái rỗng và liên kết dẫn sang Rubric; `?rubric=` của rubric theo câu hỏi hiện thông báo thay vì mở.
6. Menu hai mục; không còn liên kết nào tới `/teacher/rubrics/qa` (chuyển hướng cũ vẫn hoạt động cho dấu trang).
7. Mọi liên kết ở mục 6 đã đổi; test của chúng cập nhật và xanh.
8. Chốt chặn D10: ca "bài code C++/Python + rubric theo câu hỏi" bị từ chối ở server (cả `startGrading` lẫn `regradeStuck`) và hiện dòng chặn ở màn chuẩn bị chấm; phiên nhiều câu trộn loại (câu 1 rubric chung, câu 2 rubric theo câu hỏi, cả hai code C++) chặn đúng câu 2; ca "bài viết hoặc code ngôn ngữ khác + rubric theo câu hỏi" và "bài code + rubric chung" không đổi.
9. Giao diện: sáng và tối; 390px và 1280px không tràn ngang; trạng thái luôn có chữ chứ không chỉ màu; không dùng màu thô; `motion-reduce` cho mọi hiệu ứng.
10. Kiểm chứng theo `cine-verify-ui` (cổng tĩnh, vitest, ảnh chụp đã xem) và review độc lập trước khi báo xong.

## 9. Ngoài phạm vi

- Đổi ghim phiên thi hoặc câu kho đề sang bản rubric mới (hôm nay sửa rubric không đổi ghim của ai), bộ chọn "gắn vào đề thi" ngay ở trang Rubric, spec B (rubric theo câu hỏi trong đường điều tra), nhập từ rubric.txt, xoá/lưu trữ rubric cho giảng viên, sửa nội dung Bảng lỗi, hub rubric của admin (`admin/master-data/courses/[id]/rubrics/[rubricId]`).

## 10. Phương án đã cân nhắc

| Phương án | Nội dung | Kết cục |
|---|---|---|
| A (đề xuất ban đầu) | Trang "Rubric theo câu hỏi" giữ tên, chỉ QS; Bảng lỗi vẫn tạo QA | Bỏ: hai trang vẫn chồng nhau ở phần QA, và "Rubric chung" vẫn không có chỗ |
| B | Gộp mọi thứ vào Bảng lỗi, bỏ trang QS | Bỏ: mất danh mục QS theo môn, bộ chọn phình, trang tên "Bảng lỗi" chứa phần không có lỗi |
| C | Vá nhẹ: thêm nút Sửa, bỏ mục "Rubric chung" | Bỏ: trùng lặp còn nguyên |
| **D (chọn)** | Trang Rubric hợp nhất hai loại; Bảng lỗi chỉ chọn rubric chung để soạn lỗi | Do chủ dự án đề xuất; khớp mô hình dữ liệu: rubric là cấu trúc, bảng lỗi là lớp phụ chỉ của rubric chung |

## 11. Để lại cho builder và rủi ro

**Đề xuất chia PR**
1. Menu phẳng, trang Rubric hợp nhất (danh sách, chi tiết hai loại), endpoint gộp số đề, chuyển hướng `/teacher/rubrics/qa`.
2. Hộp thoại tạo mới và trang soạn.
3. Cắt Bảng lỗi (bỏ tạo/sửa, lọc rubric chung) và đổi các liên kết ở mục 6.
4. Chốt chặn D10 (nên vào sớm nhất có thể, độc lập với ba PR trên).

**Builder tự quyết**
- Vị trí tệp `RubricDialog` / `QsRubricForm` / `RubricForm`; tên tham số URL ngoài `loai`; cách chia thành phần trang soạn; chi tiết khung xương đang tải.

**Cần kiểm trước khi lên kế hoạch** (không phải đoán)
- `useRubricOverview` có trả rubric theo câu hỏi cho mọi rubric của giảng viên không, và `sessions` có kèm trạng thái chấm không.
- `GET /rubrics` có trả phiên bản cũ không (cho "Lịch sử").
- Một rubric theo câu hỏi gắn nhiều câu kho đề: dòng phụ "Câu: …" lấy câu nào.

**Rủi ro**
- Giảng viên mới vào Bảng lỗi khi chưa có rubric chung có thể bí: trạng thái rỗng phải dẫn rõ sang trang Rubric.
- Dấu trang cũ `/teacher/rubrics/qa` và `/teacher/rules?rubric=<tên QS>` phải không gãy (mục 4.5 và D11).
- Spec B có thể đổi chi tiết "Dùng ở" và trang kết quả chấm của rubric theo câu hỏi; trang Rubric không phụ thuộc vào đó.
