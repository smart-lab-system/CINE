# Nhắc thiếu gói test — thiết kế ngắn

**Ngày:** 2026-12-15
**Trạng thái:** chờ duyệt. Chưa có plan, chưa có code.
**Cỡ:** thay đổi nhỏ: một trường mới ở API tổng quan phiên và hai chỗ hiển thị ở web.
**Là phần đầu của:** chuỗi "hỗ trợ giảng viên dựng gói test". Phần sau (sinh có đọc rubric, đo lỗi mẫu, nhập ca chỉ bằng input) là thiết kế riêng.

## 1. Vì sao

Giảng viên có thể quên chuẩn bị gói test. Hôm nay họ chỉ biết khi bấm chấm và nhận lỗi 400 ("hãy tạo, duyệt và ghim một gói test trước khi bắt đầu chấm", `grading-run.service.ts`). Bấm chấm là thời điểm muộn nhất để biết. Nút sinh gói đã có ở màn chuẩn bị chấm; cái thiếu là một lời nhắc đúng lúc, dẫn thẳng tới màn đó.

Giảng viên (chủ đồ án) đã chọn: **chỉ nhắc, không tự sinh**. Lý do: tự sinh tốn tiền model cả với phiên giảng viên đã có test riêng.

## 2. Mục tiêu, không mục tiêu, điều phải tránh

**Mục tiêu**
- Phiên cần gói test mà chưa có gói được ghim hiện trong Hộp ưu tiên của dashboard, cùng loại với "Thiếu Rubric", mở thẳng màn chuẩn bị chấm.
- Danh sách chấm điểm hiện lý do "Thiếu gói test" trước khi giảng viên bấm chấm.
- Lời nhắc khớp với cổng thật: với phiên đã có bài code đã thu mà chưa chấm, **nhắc khi và chỉ khi** `start-grading` sẽ trả 400 vì thiếu gói. Phiên chưa có bài nộp nào vẫn được nhắc, sớm hơn cổng, có chủ ý: nhắc càng sớm càng tốt, kể cả trước giờ thi (cổng chỉ xét bài đã thu nên chưa gây 400 lúc đó).

**Không mục tiêu**
- Không tự sinh, tự duyệt hay tự ghim gói. Không gọi model ở bất kỳ đâu trong thay đổi này.
- Không email, không thông báo đẩy (không thấy hạ tầng gửi thông báo cho giảng viên trong mã).
- Không đổi cổng 400 hiện có ở `startGrading`.
- Không đụng chất lượng gói (sinh có đọc rubric, đo lỗi mẫu): phần sau.
- Không nhắc cho: bài văn bản, Java không có bộ chạy gọi hàm, môn chấm tay. Những bài này hôm nay không đòi gói và đi đường khác.

**Điều phải tránh**
- Nhắc sai theo cả hai chiều: nhắc mà chấm được, hoặc im lặng mà bấm chấm bị 400. Cả hai làm giảng viên mất tin vào lời nhắc.
- Liên kết hay nút nhắc tự gọi model khi mở. Một lượt sinh tốn tiền và chạy tới vài chục giây.

## 3. Ràng buộc

- Dữ liệu của Hộp ưu tiên là `SessionOverviewItem` từ `GET /submissions/overview`. Web giữ một bản sao viết tay của kiểu này (`apps/web/src/lib/api/submissions.ts`), nên thêm trường không cần sinh lại client OpenAPI.
- Gói test thuộc từng **câu** (`exam_problem.test_bundle_id`), và bài được xếp vào câu theo `required_deliverable_id`; bài không có câu ghép rơi về câu mặc định. Phép "có gói chưa" phải theo đúng cách này.
- Status của phiên chỉ đáng tin một phần (ghi chú cũ: hầu hết phiên sinh ra là `active`). Dùng lại đúng tập trạng thái mà "Thiếu Rubric" đang dùng, không đặt luật mới dựa trên status.
- `pnpm check:cycles` phải còn 0 sau khi thêm bất kỳ import mới nào.

## 4. Các hướng đã cân nhắc

| Hướng | Kết luận |
|---|---|
| A. Hạng mục mới trong Hộp ưu tiên + lý do chặn trong danh sách chấm | **Chọn.** Dùng chỗ giảng viên vốn đã nhìn; phần lớn mã đã có chỗ đặt (`missing_rubric`, `Blocker`) |
| B. Email hoặc thông báo đẩy | Loại: không thấy hạ tầng gửi thông báo |
| C. Chặn mở hay kết thúc phiên khi chưa có gói | Loại: bạn chọn chỉ nhắc, không chặn |
| D. Tự dựng bản nháp khi chưa có gói | Loại: bạn chọn chỉ nhắc; tốn tiền model ngoài ý muốn |

## 5. Thiết kế

**API.** Thêm `testBundleMissingCount: number` vào `SessionOverviewItem`: số bài code của phiên chưa có gói hiệu lực. `0` nghĩa là không cần nhắc. Đếm một bài khi **tất cả** điều kiện sau đúng, và dùng lại `pipelineFor` của `grading/pipeline.ts` cho điều kiện đường điều tra thay vì chép danh sách ngôn ngữ vào SQL:
- bài thuộc đường `investigator` (hôm nay là `code_project` khai `cpp` hoặc `python`). Java không bao giờ được đếm: Java chỉ đi `investigator` khi gói đã ghim có bộ chạy, tức là đã có gói;
- gói hiệu lực của bài rỗng, với gói hiệu lực = gói của câu ghép theo `required_deliverable_id`, rơi về gói của câu mặc định (ordinal 1, như `rubricId` ở overview);
- môn dùng chấm AI (`usesAiGrading`), vì môn chấm tay không đòi gói;
- phiên chưa có kết quả chấm nào (không nhắc phiên đã chấm xong, kể cả phiên cũ).

**Dashboard.** Thêm loại `missing_test_bundle` vào `classifyDashboardSessions`, nằm giữa `missing_rubric` và `ready_to_grade` (một phiên chỉ thuộc một loại, theo chuỗi `else if` hiện có). Điều kiện: `testBundleMissingCount > 0` và trạng thái thuộc tập của "Thiếu Rubric". Phiên đã đủ rubric nhưng thiếu gói **không** còn hiện là "Sẵn sàng chấm". Nội dung dòng: tiêu đề tên phiên, phụ đề "N bài code chưa có gói test — chưa bắt đầu chấm được", huy hiệu "Thiếu gói test", nút "Chuẩn bị gói test". Cũng thêm loại này vào tab lọc, màu, chữ cho trạng thái rỗng, bộ đếm, và `attentionCount` của KPI.

**Danh sách chấm điểm.** Thêm `Blocker = 'no-bundle'`, hiện "Thiếu gói test" (cùng nhóm với "Thiếu rubric" và "Thiếu đề bài"), đặt sau hai điều kiện đó và trước "Phiên chưa kết thúc" (việc làm được ngay thì nói trước). Phiên có lý do chặn này cũng rời danh sách ứng viên của "Bắt đầu chấm" hàng loạt, nơi máy chủ sẽ trả 400.

**"Một chạm".** Nút nhắc là một liên kết tới `/teacher/grading?sessionId=<id>`, cùng liên kết với dòng "Sẵn sàng chấm". Phiên chưa có kết quả chấm tự mở màn chuẩn bị chấm có thể sửa, nơi nút "Sinh đáp án mẫu và gói test từ đề" đã có sẵn. (`view=prepare` là màn xem lại chỉ-đọc cho phiên đã chấm, nên không dùng.) Giảng viên bấm một lần để tới, một lần để sinh. Liên kết không tự sinh.

## 5A. Nút sinh gói làm gì (đã có sẵn, phần này không đổi)

Lời nhắc chỉ dẫn tới nút "Sinh đáp án mẫu và gói test từ đề". Mô tả dưới đây đọc từ `ruler-generate.service.ts`, `ruler-prompt.ts`, `ruler-core.ts`; phần này **không sửa** chúng.

1. **Kiểm không tốn tiền, chạy trước khi gọi model:** đề đã chọn và đọc được thành chữ (DOCX hoặc TXT; PDF thì 422); câu khai ngôn ngữ cpp, python hoặc java; phiên chưa chấm; không có lượt sinh nào đang chạy; còn hạn mức sinh của giảng viên; phiên chưa có đáp án mẫu của giảng viên; máy chạy bài trả lời một job thử.
2. **Một lượt gọi model.** Đầu vào là đề và ngôn ngữ. Đầu ra là một JSON gồm: đáp án mẫu; 10 đến 30 ca (tên, nhóm `co_ban`/`bien`/`lon`, input, một câu trích nguyên văn từ đề, cờ "chỉ có một output đúng"); các ví dụ vào/ra có sẵn trong đề. Model **không** viết output mong đợi.
3. **Lọc trước khi chạy:** bỏ ca có câu trích không nằm trong đề, ca có nhiều output đúng (gói chưa có bộ so sánh phù hợp), ca input quá 4 MiB.
4. **Chạy đáp án mẫu hai lần** trong sandbox trên mọi ca; output hai lần khác nhau thì bỏ ca.
5. **Kiểm ví dụ:** đáp án chạy thật phải tái tạo đúng các ví dụ của đề. Lệch thì không ghi gì và trả 422; hệ thống không kết luận đáp án sai. (Java không kiểm bước này.)
6. **Ghi gói** ở trạng thái chưa duyệt. Output mong đợi luôn là stdout của sandbox, không bao giờ là chữ của model. Ca bị bỏ vẫn nằm trong gói kèm lý do. Độ tin cậy là `verified` nếu đã kiểm được ít nhất một ví dụ, ngược lại `unverified`. Có cảnh báo khi thiếu nhóm `bien` hoặc `lon`.
7. Giảng viên xem, chạy thử, **duyệt, ghim**: ba bước tay, không bước nào tự động.

**Những chỗ yếu đã biết, để khỏi mất, thuộc phần sau chứ không thuộc phần nhắc:**
- **Mù rubric.** Tên nhóm do model chọn, không theo tên nhóm trong luật. Luật `test_group_failed` trỏ tới nhóm không có trong gói cho kết quả "chưa đo được", tức là không trừ điểm cũng không báo. Rubric QA của đề "tổng đoạn con" dùng nhóm `co_ban`, `bien_am`, `bien_khong`, `tran`, `ngau_nhien`; gói sinh ra chỉ có `co_ban`, `bien`, `lon`, nên chỉ một nhóm khớp.
- **Đáp án do model viết có thể sai, và khi đó gói ghi cái sai thành "đúng".** Bước kiểm ví dụ chỉ bắt được khi ví dụ trong đề phủ đúng chỗ sai. Đề không có ví dụ thì độ tin cậy chỉ là `unverified`.
- Chất lượng chưa đo trên dữ liệu thật (guide dòng 10).

## 6. Tiêu chí nghiệm thu

1. Phiên chấm AI có bài `cpp` chưa ghim gói → `testBundleMissingCount = 1`; dashboard có dòng "Thiếu gói test" với liên kết đúng.
2. Ghim một gói → số về 0; dòng biến mất; phiên hoàn thành có rubric hiện ở "Sẵn sàng chấm".
3. Phiên chỉ có bài văn bản, hoặc Java không có bộ chạy → 0.
4. Phiên hai câu code, một câu đã ghim → 1, phụ đề đúng số.
5. Môn chấm tay → 0. Phiên đã có kết quả chấm → 0.
6. **Khớp cổng:** trên cùng một phiên có một bài code đã thu chưa chấm, `testBundleMissingCount > 0` khi và chỉ khi `start-grading` trả 400 vì thiếu gói.
7. Thứ tự ưu tiên: sự cố, thiếu rubric, thiếu gói test, sẵn sàng chấm. Mỗi phiên đúng một dòng.
8. Không có lời gọi model nào được thêm.

## 7. Phân định quyết định

**Bạn đã quyết:** chỉ nhắc, không tự sinh; có nút sinh đi kèm; làm phần nhắc trước, rồi tới sinh có đọc rubric.

**Tôi tự chọn (bạn sửa được):**
- Vị trí nhắc: Hộp ưu tiên ở dashboard, cộng lý do chặn trong danh sách chấm. Danh sách chấm bỏ được nếu bạn muốn nhỏ hơn.
- Liên kết chỉ dẫn tới màn chuẩn bị, không tự sinh.
- Không nhắc phiên đã có kết quả chấm; không nhắc môn chấm tay.
- Đếm theo bài code, không theo phiên, để phiên nhiều câu nhắc được "còn thiếu mấy câu".
- Tính cả loại mới vào `attentionCount` của KPI.

## 8. Để người xây quyết

- Tính `testBundleMissingCount` bằng SQL trong `overviewForTeacher` hay một truy vấn phụ rồi áp `pipelineFor` bằng mã. Ưu tiên cách dùng lại `pipelineFor` để tránh lệch với cổng.
- Nếu import `pipelineFor` từ `submission` gây vòng phụ thuộc, đưa hàm thuần sang chỗ dùng chung.
- Đã kiểm lúc lập plan, không còn mở: `usesAiGrading` ở overview và `aiMode` ở `startGrading` cùng nối `exam_session → class → course` và cùng gọi `usesAiGrading(course.code)`, nên là một điều kiện.
- Trên bản sao viết tay của web, `testBundleMissingCount` là trường tuỳ chọn (như `qsInvestigationEnabled`): máy chủ cũ không gửi thì hiểu là 0. Nhờ đó các fixtures hiện có không phải sửa.
- Sau khi làm UI: chạy `cine-verify-ui`; trước khi commit: `detect_changes`.
