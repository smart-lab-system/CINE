# Design: Giữ thư mục làm bài đến khi kiểm file nén đạt

**Ngày:** 2026-12-01
**Trạng thái:** đã duyệt 2026-12-02 (thời gian chờ kết luận 15 phút; làm trong đợt này)
**Liên quan:** [2026-11-28-archive-work-folder-pack-design.md](2026-11-28-archive-work-folder-pack-design.md), [2026-09-21-archive-content-validation-design.md](2026-09-21-archive-content-validation-design.md), [2026-09-11-exam-collection-phase-design.md](2026-09-11-exam-collection-phase-design.md) §6

---

## 1. Vấn đề

Với deliverable `.zip`/`.rar`, agent nén thư mục làm bài rồi upload. Sau khi **mọi** file đã upload xong, agent xoá luôn thư mục làm bài (`session-controller.ts`, nhánh `summary.missing === 0 && summary.failed === 0` trong `collectAll`, gọi `removeWorkspaceAfterCollection`).

Nhưng việc kiểm nội dung file nén chạy **sau** đó, bất đồng bộ, trên server (job `archive-check`). Chuỗi hỏng:

1. Upload xong → agent xoá thư mục.
2. Server kiểm file nén vài giây sau → `failed` (thiếu tên file bắt buộc).
3. Giảng viên bấm "Thu lại" → SQL của `RecollectService` đưa em đó vào danh sách thiếu (`archive_check_status NOT IN ('failed','unreadable')` không tính là đủ).
4. Agent nhận lệnh, `packSubmissionArchives` báo "Không thấy thư mục làm bài" → deliverable `failed`, không upload gì.

Kết quả: bài sai nằm trên server, sinh viên không còn gì trên máy để sửa, "Thu lại" vô tác dụng. Test hiện tại chỉ dựng ca thiếu file lẻ khi thư mục còn nguyên (`session-controller.test.ts`, describe `exam:recollect`), nên không bắt được ca này.

## 2. Quyết định

1. Sau khi upload xong, agent **không xoá ngay**. Agent hỏi server kết quả kiểm file nén của từng deliverable nén.
2. Chỉ xoá thư mục khi **mọi** deliverable nén đều có kết luận `passed` hoặc `not_applicable`.
3. Mọi trường hợp khác (`failed`, `unreadable`, chưa có kết luận khi hết thời gian chờ, lỗi mạng khi hỏi): **giữ thư mục** và báo sinh viên kèm danh sách file còn thiếu.
4. Khi không chắc thì giữ. Không biết kết quả thì không xoá.

## 3. Hệ quả thực tế (đọc trước khi duyệt)

- **"Thu lại" chỉ cứu được khi nội dung trên đĩa đã đổi.** Thu lại nén lại đúng nội dung hiện có. Nếu lỗi nằm ở chỗ khác, ví dụ file bắt buộc không có trong thư mục, hoặc nằm trong thư mục bị blocklist (`bin`, `out`, `classes`, `build`...), thì bài nén lại vẫn `failed`. Các lỗi đó thuộc nhóm 2 (blocklist), không thuộc spec này.
- **Thư mục giữ lại là bản sao duy nhất trên máy** khi bài trên server hỏng. Dung lượng tối đa mỗi deliverable nén là 100 MB (`PACK_MAX_TOTAL_BYTES`), trên mỗi máy thi.
- **Dọn thư mục giữ lại sau kỳ thi** không nằm trong spec này (xem §8).

## 4. Hợp đồng mới: `submission:archive-status`

Agent → server, có acknowledgement. Đây là **đọc**, không ghi gì, nên gọi nhiều lần vẫn an toàn.

**Request:**

```ts
{ examSessionId: string; studentId: string; requiredDeliverableIds: string[] }
```

- `requiredDeliverableIds`: 1 đến 50 phần tử, mỗi phần tử là UUID.
- Xác thực như `submission:confirm`: `examSessionId` và `studentId` phải khớp với identity của socket (`readAgentIdentity`). Dùng lại `authorize()` trong `SubmissionGateway`.
- **Không** kiểm cửa sổ nhận bài (`isAcceptingUploads`). Kết quả phải hỏi được cả sau `endTime + grace`, nếu không agent còn kết nối sẽ không bao giờ có kết luận.

**Ack thành công:**

```ts
{
  ok: true,
  results: { requiredDeliverableId: string; archiveCheckStatus: ArchiveCheckStatus | null; archiveMissingEntries: string[] | null }[]
}
```

- `archiveCheckStatus = null` nghĩa là chưa có dòng submission cho deliverable này. Agent coi đây là **chưa có kết luận**, không phải "không cần kiểm".
- Một `requiredDeliverableId` không thuộc phiên → cả lô trả `DELIVERABLE_NOT_FOUND`.

**Ack lỗi:** `NOT_JOINED` (socket chưa join hoặc identity không khớp), `DELIVERABLE_NOT_FOUND`.

**Vì sao hỏi, không đẩy (push):** sự kiện đẩy xuống socket sẽ mất khi socket rớt. Agent phải hỏi lại sau khi reconnect, nên đường hỏi là đường duy nhất cần làm đúng. Đẩy thêm chỉ tạo thêm một đường để lệch nhau.

## 5. Agent

### 5.1 Chờ kết luận

Thêm `waitForArchiveVerdicts(...)` vào `submission-uploader.ts`, dùng chung cho agent thật và `mock-agent.ts`:

- Hỏi `submission:archive-status` cho các deliverable nén (lọc bằng `archiveKindOf`), mỗi **5 giây**.
- Dừng khi mọi deliverable nén đã có kết luận: `passed`, `failed`, `unreadable` hoặc `not_applicable`.
- Hết `ARCHIVE_VERDICT_TIMEOUT_MS` (**15 phút**, đã duyệt; cần đo lại với 40 máy đồng thời) thì dừng và đánh dấu `timedOut`.
- Lỗi mạng hoặc ack lỗi: thử lại theo lịch, không ném ra ngoài. Hết giờ thì coi là timeout.

### 5.2 Quyết định xoá

Hàm thuần `decideWorkspaceRemoval(verdicts, timedOut)` trả về `{ remove: boolean; reason: string }`:

- `remove = true` chỉ khi **không** timeout và mọi deliverable nén ∈ {`passed`, `not_applicable`}.
- Không có deliverable nén nào → `remove = true`, giữ đúng hành vi cũ cho bài chỉ có docx/code.
- Mọi trường hợp khác → `remove = false`, `reason` nêu rõ trạng thái nào đã chặn.

### 5.3 Sửa `collectAll`

Chỗ gọi `removeWorkspaceAfterCollection()` hiện nằm ngay sau upload. Thay bằng:

1. Upload xong, cập nhật `summary` như cũ, thông báo "Đã nộp bài".
2. Chờ kết luận, rồi gọi `decideWorkspaceRemoval`.
3. `remove = true` → xoá thư mục như cũ.
4. `remove = false` → **không xoá**, gửi thông báo cho sinh viên: có deliverable nén chưa đạt, liệt kê file còn thiếu từ `archiveMissingEntries`, và nói rõ giảng viên có thể yêu cầu nộp lại.

### 5.4 Hai chỗ phải tránh

**(a) Cờ `finalizing` chặn "Thu lại" trong lúc chờ.** Hiện `collectAll` đặt `finalizing = true` cho toàn bộ hàm, và khi đang bỏ qua lệnh thu lại vì cờ này (`session-controller.ts`, đầu `collectAll`). Chờ kết luận tối đa 15 phút sẽ khiến "Thu lại" bị bỏ qua đúng lúc giảng viên cần nó nhất. Sửa: chỉ giữ `finalizing` cho **giai đoạn upload**. Giai đoạn chờ kết luận không giữ cờ.

**(b) Kết luận cũ xoá thư mục của lượt mới.** Nếu "Thu lại" bắt đầu lúc lượt trước đang chờ, kết luận cũ `passed` có thể đến khi lượt mới đang đọc thư mục, và việc xoá sẽ làm hỏng lượt mới. Sửa: thêm bộ đếm `collectGeneration`, tăng mỗi khi `collectAll` bắt đầu. Trước khi xoá, so bộ đếm; nếu đã đổi thì **không xoá**, để lượt mới tự quyết định.

### 5.5 Không đổi

- Ack của `exam:recollect` vẫn trả **trước** khi upload (test "ack về TRƯỚC khi upload xong"). Việc chờ kết luận nằm sau upload, không chặn ack.
- `createSubmissionFiles` không đổi. Thư mục giữ lại không bị ghi đè khi chạy lại `createSubmissionFiles` (cờ `wx`).
- `mock-agent.ts` không có thư mục thật nên không cần xoá/giữ, chỉ cần dùng `waitForArchiveVerdicts` nếu muốn mô phỏng đủ luồng.

## 6. Server

- `submission.gateway.ts`: thêm handler `submission:archive-status`, dùng `authorize()` với DTO mới.
- `dto/archive-status.dto.ts`: `examSessionId`, `studentId` (như các DTO khác), `requiredDeliverableIds` (mảng UUID, 1 đến 50 phần tử).
- `submission.service.ts`: `getArchiveStatuses(identity, requiredDeliverableIds)`. Truy vấn theo `(examSessionId, studentMssv, requiredDeliverableId)` từ identity, không từ payload. Chỉ đọc. Không gọi `resolveTarget`, vì nó kiểm cửa sổ nhận bài.
- Không cần migration. Enum `archive_check_status` giữ nguyên.

## 7. Kiểm thử

**Đơn vị:**
- Bảng quyết định của `decideWorkspaceRemoval`: tất cả `passed`; `passed` + `not_applicable`; một `failed`; một `unreadable`; một `null`; timeout dù mọi thứ `passed`; không có deliverable nén.
- `waitForArchiveVerdicts` với socket giả: dừng khi đủ kết luận, dừng khi hết giờ, chịu được ack lỗi.

**Agent (`session-controller.test.ts`):** fake server phải trả lời `submission:archive-status`. Lưu ý: nếu không có, mọi test chờ đến timeout và thư mục bị giữ, nên các test cũ có thể đổi kết quả.
- `passed` → thư mục bị xoá.
- `failed` → thư mục còn, thông báo có tên file thiếu.
- Timeout → thư mục còn.
- "Thu lại" gửi đi trong lúc đang chờ kết luận → **không** bị bỏ qua.
- Kết luận cũ đến sau khi lượt mới bắt đầu → **không** xoá.
- Các test hiện có (`thiếu file lẻ`, `ack về TRƯỚC khi upload xong`) vẫn pass.

**Server (`submission.gateway.spec.ts`):**
- identity không khớp → `NOT_JOINED`.
- deliverable của phiên khác → `DELIVERABLE_NOT_FOUND`.
- chỉ trả dòng của đúng sinh viên trong identity.
- vẫn trả kết quả sau `endTime + grace`.
- deliverable chưa có dòng → `archiveCheckStatus: null`.

**Chưa kiểm được trong phiên này:** diễn tập thật trên máy lab có Electron và WinRAR. Đây là bước bắt buộc trước khi merge, theo quy ước diễn tập trên Railway của dự án.

## 8. Ngoài phạm vi và câu hỏi mở

- **Dọn thư mục giữ lại sau kỳ thi.** Đề xuất để sau, ví dụ khi agent khởi động, xoá thư mục của phiên đã `completed` mà bài đã `passed` quá N ngày. Chờ quyết định.
- **Blocklist thư mục** (nhóm 2) và **file rỗng được tính là đủ** (nhóm 4): spec riêng.
- **Thời gian chờ 15 phút và chu kỳ 5 giây** là giả định đã duyệt, cần đo lại khi 40 máy nộp cùng lúc qua hàng đợi `archive-check` (concurrency 2).
- **Thu lại không sửa được mọi lỗi.** Xem §3.

## 9. Giả định cần xác nhận

- Hỏi định kỳ (poll) thay vì đẩy (push).
- Thời gian chờ 15 phút, chu kỳ 5 giây.
- Giữ thư mục là mặc định khi không chắc.
- Không dùng `archiveCheckStatus = null` như "không cần kiểm": nó luôn giữ thư mục.
