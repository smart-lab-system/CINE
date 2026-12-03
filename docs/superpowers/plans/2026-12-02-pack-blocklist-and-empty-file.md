# Blocklist thư mục và file rỗng khi đóng gói: Plan triển khai

> **Trạng thái:** đã duyệt 2026-12-02, đã làm Task 1–6 trên nhánh `feat/pack-blocklist-empty-file`, review PASS, chưa commit. Spec: [2026-12-02-pack-blocklist-and-empty-file-design.md](../specs/2026-12-02-pack-blocklist-and-empty-file-design.md).
**Mục tiêu:** file bắt buộc của sinh viên không còn bị blocklist thư mục làm mất, và file rỗng không còn được tính là đã nộp.

**Kiến trúc:** một module thuần `pack-rules.ts` chứa phân loại thư mục và danh sách đuôi. `snapshot.ts` (pack và backup) và `pack-submission-archive.ts` dùng chung module này. Uploader và session-controller chỉ đổi phần xử lý kết quả.

---

## Global Constraints

- Không migration, không đổi contract socket, không thêm mã lỗi `SubmissionErrorCode`.
- Không sửa `apps/api` và `apps/web`. Server giữ nguyên.
- Trần kích thước (`PACK_MAX_FILE_BYTES`, `PACK_MAX_TOTAL_BYTES`, `MAX_FILE_BYTES`, `MAX_TOTAL_BYTES`) giữ nguyên.
- So khớp tên thư mục không phân biệt hoa thường.
- Log và ghi chú không chứa nội dung file. Chỉ chứa tên và số lượng.
- Không commit trong khi làm. Commit khi người dùng duyệt, theo quy trình nhóm 1.
- Chạy test bằng `cd apps/agent && npx vitest run <file>`. Lệnh cuối cùng là `npx vitest run` toàn bộ và `npx tsc --noEmit -p tsconfig.json`.

## Review Focus

Mỗi mục là một ca kiểm, và phải có test chứng minh.

1. Thư mục nhóm A (`obj`, `node_modules`, `.git`…) bị loại ở mọi cấp, kể cả lồng nhau. Test: Task 1 và Task 2.
2. Thư mục nhóm B không bao giờ đưa file nhị phân vào gói hay snapshot. Test: Task 2.
3. Pack và snapshot dùng cùng `classifyDirectory`. Test: Task 2 (một test so sánh hai đầu ra trên cùng một cây thư mục).
4. File 0 byte không bao giờ tới `submission:request-upload-url`. Test: Task 4.
5. Không còn gói nén chỉ chứa file rỗng được upload như đã nộp. Test: Task 3.
6. Đường "file không tồn tại" giữ outcome `missing` như cũ. Test: Task 4.
7. Log và ghi chú không chứa nội dung file. Test: Task 5.

---

### Task 1: Phân loại thư mục và danh sách đuôi (thuần, không I/O)

**Files:**
- Tạo: `apps/agent/src/pack-rules.ts`
- Tạo: `apps/agent/src/pack-rules.test.ts`

**Interfaces:**
- Produces (`pack-rules.ts`):
  - `SNAPSHOT_EXTENSIONS: ReadonlySet<string>`: chuyển nguyên từ `snapshot.ts`, giữ nội dung y hệt.
  - `TOOL_DIRECTORIES: ReadonlySet<string>`: `node_modules`, `.git`, `__pycache__`, `.venv`, `venv`, `.gradle`, `.idea`, `.vscode`, `.settings`, `.svn`, `.turbo`, `.cache`, `.next`, `obj`.
  - `BUILD_OUTPUT_DIRECTORIES: ReadonlySet<string>`: `build`, `dist`, `target`, `out`, `bin`, `classes`, `coverage`.
  - `type DirectoryRule = 'tool' | 'build-output' | 'walk'`
  - `classifyDirectory(name: string): DirectoryRule`: so khớp `name.toLowerCase()`.
  - `isNonCodeInBuildOutput(filename: string): boolean`: `true` khi đuôi (`path.extname(lowercase)`) không thuộc `SNAPSHOT_EXTENSIONS`.

**Chú ý:** `pack-rules.ts` không import gì từ module khác, để không tạo vòng với `snapshot.ts`.

- [ ] **Step 1: Viết test trước** trong `pack-rules.test.ts`. Mỗi ca là một `it`:
  - `classifyDirectory` trả `'tool'` cho từng tên trong `TOOL_DIRECTORIES`, kể cả `obj`.
  - trả `'build-output'` cho `build`, `dist`, `target`, `out`, `bin`, `classes`, `coverage`.
  - trả `'walk'` cho `src`, `com`, `app`, `main`.
  - không phân biệt hoa thường: `Bin`, `OUT`, `Node_Modules` lần lượt là `build-output`, `build-output`, `tool`.
  - `isNonCodeInBuildOutput`: `Main.class`, `a.dll`, `Main.jar`, `x.pyc` là `true`. `Main.java`, `notes.txt`, `page.html`, `pic.png` là `false`.

- [ ] **Step 2: Chạy, xác nhận đỏ.** `npx vitest run src/pack-rules.test.ts`. Kỳ vọng: FAIL vì module chưa tồn tại.

- [ ] **Step 3: Viết `pack-rules.ts`** theo interface trên.

- [ ] **Step 4: Chạy lại, xác nhận xanh.** Kỳ vọng: toàn bộ test trong file pass.

---

### Task 2: `collectPackFiles` và `collectSnapshotFiles` dùng phân loại; loại file rỗng; trả ghi chú

**Files:**
- Sửa: `apps/agent/src/snapshot.ts`
- Sửa: `apps/agent/src/snapshot.test.ts`
- Sửa: `apps/agent/src/pack-submission-archive.test.ts` (ca `IGNORED_DIRECTORIES` và import)

**Interfaces:**
- Consumes: `classifyDirectory`, `isNonCodeInBuildOutput`, `SNAPSHOT_EXTENSIONS` (Task 1).
- Produces:
  - `CollectPackResult` thành `{ ok: true; files: SnapshotFile[]; notes: string[] } | { ok: false; reason: string }`.
  - `notes`: tối đa một dòng cho mỗi loại, chỉ khi số lượng lớn hơn 0. Ví dụ: `Bỏ qua 2 thư mục công cụ (node_modules, .git…).`, `Bỏ qua 3 file nhị phân trong thư mục đầu ra build.`, `Bỏ qua 2 file rỗng: a.java, b.java.` Tối đa 20 tên file.
  - Xoá `IGNORED_DIRECTORIES` và option `extraIgnoredDirectories`. Không ai dùng hai thứ này ngoài `snapshot.ts` (đã kiểm bằng grep).

**Hành vi `collectPackFiles` khi walk:**
- Thư mục `tool`: bỏ, đếm.
- Thư mục `build-output`: duyệt vào, đánh dấu `inBuildOutput = true` cho toàn bộ cây con.
- Thư mục `walk`: duyệt vào.
- File, trong thứ tự: bỏ symlink; bỏ file nếu `excludeRootNames` khớp ở gốc; nếu `inBuildOutput` và `isNonCodeInBuildOutput` thì đếm và bỏ; nếu `size === 0` thì ghi tên và bỏ; sau đó mới áp trần kích thước.

**Hành vi `collectSnapshotFiles`:** đổi chỗ kiểm `IGNORED_DIRECTORIES` thành `classifyDirectory` (`tool` bỏ, còn lại duyệt). Không đổi lọc đuôi và không đổi trần. File 0 byte vẫn được snapshot như cũ, vì `shouldRestoreOver` đã xử lý.

- [ ] **Step 1: Viết test trước.**
  - `snapshot.test.ts`, ca "leaves out the folders that are rebuilt": đổi kỳ vọng. `node_modules/*` và `.git/*` bị loại. `dist/bundle.js` và `build/out.js` **được** giữ, vì đuôi `.js` nằm trong `SNAPSHOT_EXTENSIONS`. Ghi rõ trong comment rằng đây là kỳ vọng mới có chủ ý (spec §3).
  - `snapshot.test.ts`, ca mới: `src/build/Util.java` được giữ trong snapshot.
  - `pack-submission-archive.test.ts`, `describe('collectPackFiles')`:
    - `src/build/Util.java` **vào** gói.
    - `bin/Main.class` **không** vào gói.
    - `a/node_modules/x/index.js` **không** vào gói.
    - file 0 byte **không** vào gói, và `notes` có dòng nhắc đến số file rỗng.
    - `notes` không chứa nội dung file.
  - Thay ca `IGNORED_DIRECTORIES gồm Java/Spring extras` bằng ca kiểm `classifyDirectory`. Ca này đã có trong Task 1, nên chỉ xoá ca cũ.
  - Ca so sánh, trong `pack-submission-archive.test.ts`: cùng một cây thư mục, tập file mà pack lấy phải là tập con của tập snapshot lấy được, trừ file rỗng.

- [ ] **Step 2: Chạy, xác nhận đỏ.** `npx vitest run src/snapshot.test.ts src/pack-submission-archive.test.ts`. Kỳ vọng: các ca mới và ca đổi kỳ vọng FAIL.

- [ ] **Step 3: Sửa `snapshot.ts`.**
  - Bỏ `IGNORED_DIRECTORIES`, bỏ `extraIgnoredDirectories`.
  - Chuyển `SNAPSHOT_EXTENSIONS` sang `pack-rules.ts`, và re-export từ `snapshot.ts` để import cũ vẫn chạy.
  - Viết lại `collectPackFiles` theo hành vi đã nêu, và trả `notes`.
  - Sửa `collectSnapshotFiles` theo hành vi đã nêu.

- [ ] **Step 4: Chạy lại, xác nhận xanh.** `npx vitest run src/snapshot.test.ts src/pack-submission-archive.test.ts src/pack-rules.test.ts`.

---

### Task 3: `packSubmissionArchives` nhận ghi chú và thất bại khi không còn file có nội dung

**Files:**
- Sửa: `apps/agent/src/pack-submission-archive.ts`
- Sửa: `apps/agent/src/pack-submission-archive.test.ts`

**Interfaces:**
- Consumes: `CollectPackResult.notes` (Task 2).
- Produces: `PackArchivesResult` thêm trường `notes: string[]`. Mỗi dòng có dạng `${filename}: ${line}`.
- Đổi lý do thất bại khi không còn file: `Thư mục "${stem}" không có file nào có nội dung (mọi file đều rỗng hoặc đã bị bỏ qua).`. Regex cũ `/không có file/i` vẫn khớp.

- [ ] **Step 1: Viết test trước.**
  - Stem chỉ có file 0 byte → `failed`, lý do khớp `/không có file nào có nội dung/`, và không tạo file `.zip`.
  - Stem có một file có nội dung và một file rỗng → `packed`, zip chỉ có file có nội dung, `notes` có dòng về file rỗng.
  - Ca cũ "stem trống (chỉ ignore)" vẫn pass.

- [ ] **Step 2: Chạy, xác nhận đỏ.** `npx vitest run src/pack-submission-archive.test.ts`.

- [ ] **Step 3: Sửa `pack-submission-archive.ts`.** Gom `collected.notes` vào `notes` của kết quả với tiền tố tên file. Đổi thông điệp thất bại.

- [ ] **Step 4: Chạy lại, xác nhận xanh.**

---

### Task 4: Uploader không coi file 0 byte là đã nộp

**Files:**
- Sửa: `apps/agent/src/submission-uploader.ts`
- Tạo: `apps/agent/src/submission-uploader.empty.test.ts`

**Interfaces:**
- Consumes: không có.
- Produces: `uploadOne` trả `{ outcome: 'missing', reason: 'file rỗng (0 byte), chưa có nội dung' }` khi `content.byteLength === 0`. Không gọi server.

**Vị trí sửa:** ngay sau nhánh `if (content === null)` và trước khi tính `checksum`.

- [ ] **Step 1: Viết test trước** trong `submission-uploader.empty.test.ts`. Dùng socket giả ghi lại mọi `emit`.
  - `readContent` trả `Buffer.alloc(0)` → outcome `missing`, lý do khớp `/rỗng/`, và **không có** sự kiện nào được emit.
  - `readContent` trả `null` → outcome `missing`, lý do `file không tồn tại` (đường cũ không đổi).
  - Ca có một file rỗng và một file có nội dung: file có nội dung đi qua đường upload. Ca này cần một server PUT giả. Dùng `http.createServer` đơn giản, theo mẫu `session-controller.test.ts`.

- [ ] **Step 2: Chạy, xác nhận đỏ.** `npx vitest run src/submission-uploader.empty.test.ts`. Kỳ vọng: ca file rỗng FAIL vì hiện tại nó được emit.

- [ ] **Step 3: Sửa `uploadOne`.** Thêm nhánh 0 byte. Log: `  [THIẾU] ${label}: file rỗng (0 byte), chưa có nội dung, không nộp.`

- [ ] **Step 4: Chạy lại, xác nhận xanh.** Chạy thêm `npx vitest run src/submission-uploader.verdict.test.ts` để chắc không hỏng.

---

### Task 5: Session-controller ghi ghi chú của pack; kiểm đầu cuối với socket thật

**Files:**
- Sửa: `apps/agent/src/session-controller.ts`: trong `collectAll`, ngay sau `packSubmissionArchives`, ghi từng dòng của `packResult.notes` vào log.
- Sửa: `apps/agent/src/session-controller.test.ts`: thêm describe `SessionController - file rỗng và blocklist (nhóm 2 và 4)`.

**Test (mỗi ca dùng `joinWith...` riêng trong describe, theo mẫu describe nhóm 1):**

- [ ] **Step 1: Viết test trước.**
  - **File lẻ rỗng:** join với `Cau1.docx` (join tạo file rỗng sẵn). Không ghi gì. Finalize. Kỳ vọng: `summary.missing === 1`, `uploadedBodies` rỗng, thư mục còn, log có "Còn file chưa nộp được" và tên `Cau1.docx`.
  - **Gói có mã trong thư mục tên trùng:** join `Bai.zip`. Ghi `Bai/src/build/Util.java`, `Bai/bin/Main.class`, `Bai/Main.java`. Finalize. Chờ `uploadedBodies` có một phần tử. Dùng JSZip đọc body. Kỳ vọng: có `src/build/Util.java` và `Main.java`; không có `bin/Main.class`.
  - **Tên khai báo rỗng:** join `Bai.zip` với `entries: ['Main.java']`. Join tạo `Bai/Main.java` rỗng. Ghi `Bai/Util.java`. Đặt `archiveVerdictFor` trả `failed` với `archiveMissingEntries: ['Main.java']`. Finalize. Kỳ vọng: zip không có `Main.java`, thư mục còn, log có "Giữ thư mục làm bài" và `Main.java`.
  - **Log không chứa nội dung:** ca 2, kiểm rằng không dòng log nào chứa chuỗi nội dung file (`class Main {}`).

- [ ] **Step 2: Chạy, xác nhận đỏ.** `npx vitest run src/session-controller.test.ts -t "file rỗng"`. Kỳ vọng: ca log chưa có, và ca file lẻ rỗng FAIL vì hiện tại nó được upload.

- [ ] **Step 3: Sửa `collectAll`.** Ghi `packResult.notes` vào log, mỗi dòng một lần gọi `this.log`.

- [ ] **Step 4: Chạy toàn bộ `session-controller.test.ts`.** Kỳ vọng: 31 ca cũ và ca mới đều pass. Lưu ý: các ca cũ không dùng file rỗng, nên không bị ảnh hưởng.

---

### Task 6: Kiểm chứng và review

- [ ] **Step 1: Agent test đầy đủ.** `cd apps/agent && npx vitest run`. Kỳ vọng: pass hết. So với mốc 149 của nhóm 1, số test phải tăng.
- [ ] **Step 2: Agent typecheck.** `npx tsc --noEmit -p tsconfig.json`. Kỳ vọng: không lỗi.
- [ ] **Step 3: Phạm vi thay đổi.** `git diff --stat` chỉ được có `apps/agent/src/*` và `docs/superpowers/*`. Không có thay đổi trong `apps/api` hay `apps/web`.
- [ ] **Step 4: Ghi nhận không kiểm được:** diễn tập trên máy lab chưa chạy. Vẫn gộp với nhóm 1 sau khi xong nhóm 3.
- [ ] **Step 5: Review độc lập** bằng agent `code-reviewer` trên diff chưa commit. Yêu cầu VERDICT trước khi báo done, theo CLAUDE.md.

---

## Tự kiểm trước khi duyệt plan

- Mọi quyết định trong spec §2 có task tương ứng: §2.1 → Task 1, 2. §2.2 → Task 3, 4. §2.3 → Task 2, 5. §2.4 không có việc làm, đúng với mục tiêu.
- Các test cũ phải đổi có chủ ý: snapshot "rebuilt folders" (Task 2) và `IGNORED_DIRECTORIES` (Task 2). Mọi test cũ khác không đổi kỳ vọng.
- Không có task nào đụng contract, server, migration.
- Thứ tự phụ thuộc: 1 → 2 → 3 → 5; 4 độc lập sau khi có 2 (không bắt buộc). Có thể làm song song 4 với 3.
