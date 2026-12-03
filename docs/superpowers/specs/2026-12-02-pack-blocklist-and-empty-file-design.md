# Design: Blocklist thư mục và file rỗng khi đóng gói bài nộp

**Ngày:** 2026-12-02
**Trạng thái:** đã duyệt 2026-12-02 theo đề xuất ở §6. Đã code trên nhánh `feat/pack-blocklist-empty-file`, chưa commit.
**Nhóm:** 2 (blocklist thư mục) và 4 (file rỗng được tính là đủ), theo danh sách nhóm trong [2026-12-01-workspace-cleanup-after-archive-verdict-design.md](2026-12-01-workspace-cleanup-after-archive-verdict-design.md) §8.
**Liên quan:** [2026-11-28-archive-work-folder-pack-design.md](2026-11-28-archive-work-folder-pack-design.md), [2026-09-21-archive-content-validation-design.md](2026-09-21-archive-content-validation-design.md)

---

## 1. Vấn đề

Hai lỗi cùng nằm trên luồng nộp bài, và cả hai làm bài của sinh viên nộp sai mà không ai biết. "Thu lại" không sửa được cả hai, vì nó chỉ nén lại đúng nội dung đang có.

**Nhóm 2: blocklist thư mục.** `collectPackFiles` (`apps/agent/src/snapshot.ts`) bỏ mọi thư mục có tên trong `IGNORED_DIRECTORIES` ở **mọi cấp**. Danh sách có `bin`, `out`, `build`, `classes`, `target`, `dist`, `obj`, `coverage`. Vì vậy `src/build/Util.java` hay `com/app/out/Main.java` không vào gói. Nếu file bắt buộc nằm trong thư mục như vậy, server báo `failed` vì thiếu tên. "Thu lại" nén lại và cũng bỏ đúng file đó.

**Nhóm 4: file rỗng được tính là đủ.** Lúc join, agent tạo mọi file bắt buộc **rỗng** (`workspace-files.ts`, `writeEmptyFileWx`). Nếu sinh viên không viết gì:
- File lẻ: `makeWorkspaceReader` trả `Buffer` dài 0 byte (không phải `null`), `uploadOne` vẫn upload. Server nhận, vì `fileSize` có `@Min(0)` và `objectExists` trả đúng. Kết quả là `collected`, và giảng viên thấy "đã nộp".
- File trong `.zip`/`.rar`: `collectPackFiles` đưa file 0 byte vào gói. Kiểm archive chỉ so **tên** entry, không đọc nội dung (`archive-check`, đọc central directory), nên tên có mặt là `passed`.

Snapshot (backup) đã coi file 0 byte là "chưa có nội dung" trong `shouldRestoreOver`. Đóng gói thì chưa.

## 2. Quyết định (đề xuất)

### 2.1 Phân loại thư mục, dùng chung cho đóng gói và snapshot

- **Nhóm A, công cụ hoặc sinh ra, bỏ ở mọi cấp:** `node_modules`, `.git`, `__pycache__`, `.venv`, `venv`, `.gradle`, `.idea`, `.vscode`, `.settings`, `.svn`, `.turbo`, `.cache`, `.next`, `obj` (.NET sinh ra mã trung gian giống nhau giữa các sinh viên).
- **Nhóm B, đầu ra build, duyệt vào nhưng chỉ giữ file có đuôi bài làm:** `build`, `dist`, `target`, `out`, `bin`, `classes`, `coverage`. Trong nhóm này chỉ giữ file có đuôi thuộc `SNAPSHOT_EXTENSIONS` (mã nguồn, văn bản, tài liệu, ảnh). File đã biên dịch hoặc nhị phân (`.class`, `.jar`, `.dll`, `.pdb`, `.o`, `.exe`, `.pyc`) bị bỏ.
- Mọi thư mục khác được duyệt bình thường.
- So khớp tên thư mục không phân biệt hoa thường. Windows không phân biệt, và sinh viên có thể gõ `Bin` hay `OUT`.

Lý do: file nhị phân trong thư mục build là sản phẩm của trình biên dịch, không phải bài. File mã nguồn do sinh viên viết không bị mất chỉ vì nằm trong thư mục có tên trùng.

### 2.2 File rỗng (0 byte) không được coi là bài đã nộp

- **File lẻ:** `uploadOne` không upload nội dung 0 byte. Outcome là `missing`, lý do `file rỗng (0 byte), chưa có nội dung`. Không gọi `submission:request-upload-url`. Server không có dòng, nên giảng viên thấy "chưa nộp" và "Thu lại" nhắm đúng file đó.
- **Gói nén:** `collectPackFiles` bỏ mọi file 0 byte, không phân biệt tên có được khai báo hay không. Nếu sau đó thư mục làm bài không còn file có nội dung, pack thất bại với lý do `Thư mục "X" không có file nào có nội dung (mọi file đều rỗng hoặc đã bị bỏ qua).`
- **Tên khai báo nhưng file rỗng:** file đó không vào gói. Kiểm archive báo `failed` kèm đúng tên, và sinh viên thấy lý do qua luồng nhóm 1.

### 2.3 Ghi log những gì bị bỏ

Pack trả về ghi chú cho từng deliverable, và `collectAll` ghi ra log. Ghi chú gồm: số thư mục nhóm A đã bỏ, số file nhị phân đã bỏ trong nhóm B, và số file rỗng đã bỏ kèm tối đa 20 tên. Mục đích là để sinh viên và giảng viên thấy vì sao một file không vào gói. Ghi chú không chứa nội dung file và không gửi lên server.

### 2.4 Không đổi

- Server: không đổi trong đợt này. Xem §6.3.
- Không migration, không đổi enum, không đổi contract socket.
- Bài đã nộp rỗng trước đợt này không tự sửa.

## 3. Hệ quả và đánh đổi

- **File rỗng có chủ ý** (ví dụ `__init__.py`) không vào gói nén. Python 3 vẫn import được gói đó qua namespace package. Chấp nhận, nhưng phải nêu rõ.
- **Thư mục nhóm B lồng nhau** (ví dụ Maven multi-module có `module-a/target/*.jar`): file `.jar` và `.class` bị bỏ. Chỉ mã nguồn nằm lạc trong thư mục nhóm B mới được giữ.
- **Mã sinh ra có đuôi bài** (ví dụ `build/generated/R.java`, `bin/*.json` của .NET) vẫn vào gói. Mã này có thể giống nhau giữa các bài và làm JPlag báo trùng lặp. Chấp nhận và ghi nhận.
- **Snapshot cũng đổi.** `dist/bundle.js` ở gốc giờ được backup, trước đây thì không. Dung lượng vẫn nằm trong trần `MAX_TOTAL_BYTES` 50 MB.
- **Giảng viên thấy khác:** bài rỗng từ nay là "chưa nộp" (`missing`), không còn "đã nộp 0 byte". Đây là thay đổi có chủ ý.

## 4. Thay đổi theo file

| File | Thay đổi |
|---|---|
| `apps/agent/src/pack-rules.ts` (mới) | Không import gì. Chứa `SNAPSHOT_EXTENSIONS` (chuyển từ `snapshot.ts`), `TOOL_DIRECTORIES`, `BUILD_OUTPUT_DIRECTORIES`, `classifyDirectory(name)` trả về `'tool' \| 'build-output' \| 'walk'`, và `isNonCodeInBuildOutput(filename)`. |
| `snapshot.ts` | Đổi `IGNORED_DIRECTORIES` thành `classifyDirectory`. `collectPackFiles` và `collectSnapshotFiles` dùng chung phân loại. `collectPackFiles` bỏ file 0 byte và trả thêm `notes`. Re-export `SNAPSHOT_EXTENSIONS` để không vỡ import cũ. |
| `pack-submission-archive.ts` | Chuyển `notes` vào `PackArchivesResult`. Thất bại khi không còn file có nội dung. |
| `submission-uploader.ts` | `uploadOne`: nội dung 0 byte thì trả `missing`, không gọi server. |
| `session-controller.ts` | `collectAll`: ghi `notes` của pack vào log. |
| Test | Xem §5. |

## 5. Kiểm thử

**Phân loại:** `node_modules`, `.git`, `obj` là nhóm A ở mọi cấp. `bin`, `out`, `build` là nhóm B. `src`, `com/app` là walk.

**`collectPackFiles`:**
- `src/build/Util.java` **vào** gói.
- `bin/Main.class` **không** vào gói.
- `a/node_modules/x` lồng nhau **không** vào gói.
- File 0 byte **không** vào gói.

**`packSubmissionArchives`:**
- Stem chỉ có file rỗng → `failed`, lý do có chữ "không có file nào có nội dung".
- Stem có mã nguồn trong `out/` → zip chứa file đó.

**`uploadOne` (socket giả):** nội dung 0 byte → `missing`, không có sự kiện `submission:request-upload-url`, không có PUT.

**Snapshot:** các test hiện có khẳng định `dist/bundle.js` và `build/out.js` bị loại. Đây là kỳ vọng sẽ đổi có chủ ý, và phải ghi rõ trong test. Thêm ca `src/build/Util.java` vào backup.

**Session-controller (socket thật):**
- File lẻ rỗng → thư mục được giữ lại, và thông báo "Còn file chưa nộp được" có tên file.
- Archive có mã nguồn trong `bin/` → file đó có trong zip được upload. Kiểm bằng JSZip trên body PUT.

**Test cũ cần sửa:** `IGNORED_DIRECTORIES gồm Java/Spring extras` trong `pack-submission-archive.test.ts` khẳng định `out`, `bin`, `classes` là blocklist ở mọi cấp. Ca này được thay bằng bảng phân loại mới.

**Chưa kiểm được:** diễn tập trên máy lab. Vẫn gộp với nhóm 1 sau khi xong nhóm 3, như đã quyết định.

## 6. Câu hỏi mở (đã chốt 2026-12-02)

Chốt theo đề xuất: (1) phương án A/B ở §2.1; (2) bỏ mọi file 0 byte, không phân biệt tên có khai báo hay không; (3) để sau; (4) nhánh xếp chồng lên #148; (5) chưa có nội dung, chờ bạn mô tả.

1. **Phương án blocklist.** Đề xuất là phân loại A/B ở §2.1. Hai phương án khác:
   - (i) Giữ blocklist cũ ở mọi cấp, nhưng file có tên khai báo trong `entries` luôn được đưa vào gói. Cách này sửa đúng ca gây lỗi nhưng không cứu file không khai báo.
   - (ii) Chỉ chặn thư mục ở gốc bài làm. Đơn giản hơn, nhưng .NET và Maven lồng nhau sẽ đưa nhiều nhị phân vào gói.
2. **File rỗng không khai báo trong gói nén** (ví dụ `__init__.py`). Đề xuất: bỏ mọi file 0 byte, cho đơn giản. Phương án khác: chỉ bỏ file rỗng có tên khai báo.
3. **Siết phía server** (đề xuất để sau, không đưa vào đợt này): từ chối `fileSize = 0` ở `submission:confirm`, và kiểm kích thước entry trong archive-check. Lợi ích là chặn agent cũ trên máy lab chưa cập nhật. Phí là thêm mã lỗi mới vào contract. Nên làm sau khi biết có máy nào còn chạy agent cũ.
4. **Nhánh và PR.** Đề xuất tạo nhánh `feat/pack-blocklist-empty-file` từ `feat/workspace-verdict-cleanup` và mở PR xếp chồng lên PR #148, vì phần log trong `collectAll` nằm trên luồng nhóm 1. Phương án khác là đợi #148 merge rồi làm từ `main`.
5. **Nhóm 3.** Trong các tài liệu tôi đọc được, tôi chưa thấy nội dung nhóm 3. Cần bạn cho biết để lập spec riêng.

## 7. Giả định cần xác nhận

- "Rỗng" nghĩa là đúng 0 byte. File chỉ có khoảng trắng không được coi là rỗng.
- "Đuôi bài làm" là `SNAPSHOT_EXTENSIONS`, dùng chung với backup.
- Hai nhóm thư mục đủ cho các hệ build phổ biến ở lab: Java, .NET, Node, Python.
