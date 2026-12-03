# Giữ thư mục làm bài đến khi kiểm file nén đạt — Plan triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sau khi nộp xong, agent chỉ xoá thư mục làm bài khi server xác nhận mọi deliverable nén đã đạt kiểm tra; "Thu lại" không còn bị bỏ qua khi đang chờ kết luận.

**Architecture:** Thêm sự kiện hỏi `submission:archive-status` (chỉ đọc) ở server. Agent hỏi định kỳ 5 giây, tối đa 15 phút, rồi quyết định xoá hay giữ bằng một hàm thuần. Cờ `finalizing` chỉ giữ trong giai đoạn upload; bộ đếm thế hệ chặn kết luận cũ xoá thư mục của lượt mới.

**Tech Stack:** Agent: TypeScript, vitest, socket.io-client/socket.io (test server thật). API: NestJS 11, TypeORM, class-validator, jest + ts-jest.

**Spec:** [2026-12-01-workspace-cleanup-after-archive-verdict-design.md](../specs/2026-12-01-workspace-cleanup-after-archive-verdict-design.md)

**Thực thi:** inline (Native) trong một phiên, không commit. Commit chỉ khi người dùng yêu cầu.

## Global Constraints

- Thời gian chờ kết luận: `ARCHIVE_VERDICT_TIMEOUT_MS = 15 * 60_000` (900 000 ms), đã duyệt.
- Chu kỳ hỏi: `ARCHIVE_VERDICT_POLL_MS = 5_000`.
- Trạng thái kiểm: `pending | passed | failed | unreadable | not_applicable`, và `null` nghĩa là chưa có dòng submission.
- Terminal (có kết luận): `passed`, `failed`, `unreadable`, `not_applicable`. Chỉ các trạng thái này mới được coi là đã xong.
- `requiredDeliverableIds`: 1 đến 50 phần tử, UUID. (Spec §4 ghi 20; đổi thành 50 vì không có lý do giới hạn 20, và cần cập nhật spec.)
- Hành động xoá: chỉ khi mọi deliverable nén có `uploaded === true` và trạng thái ∈ {`passed`, `not_applicable`}, không timeout, không cancel.
- Không migration DB. Không đổi enum `archive_check_status`.
- Mọi ack lỗi dùng `SubmissionAckError` có sẵn; không thêm mã lỗi mới.
- Không sửa `worktree workspace-cleanup-on-collect` của phiên khác.

## Review Focus

1. Kết luận của lượt nộp trước không được xoá thư mục của lượt mới (bộ đếm thế hệ). Test: `chặn kết luận cũ xoá thư mục của lượt mới` (Task 5).
2. "Thu lại" gửi trong lúc đang chờ kết luận không bị bỏ qua. Test: `Thu lại trong lúc chờ kết luận không bị bỏ qua` (Task 5).
3. Deliverable nén chưa có dòng trên server (`null`) → giữ thư mục, không xoá. Test: `null không được coi là đạt` (Task 1).
4. Deliverable nén upload thất bại trong lượt này nhưng server còn kết luận `passed` cũ → giữ. Test: `upload lỗi thì không xoá dù server còn passed` (Task 1).
5. Mất kết nối hoặc ack lỗi giữa lúc hỏi → không dừng hẳn, hỏi lại; hết giờ thì giữ. Test: `ack lỗi không làm dừng vòng hỏi` và `hết giờ thì timeout` (Task 4).
6. `quit()` giữa lúc chờ → dừng hỏi ngay. Test: `cancel thì dừng hỏi` (Task 4).
7. Sinh viên khác hoặc phiên khác không đọc được kết luận. Test: `từ chối deliverable không thuộc phiên` và `chỉ trả dòng của đúng sinh viên` (Task 2).
8. Sau `endTime + grace` vẫn đọc được kết luận. Test: `vẫn trả kết quả sau grace` (Task 2).

---

### Task 1: Quyết định xoá thư mục (thuần, không I/O)

**Files:**
- Create: `apps/agent/src/archive-verdict.ts` (types và hằng số)
- Create: `apps/agent/src/workspace-cleanup.ts` (`decideWorkspaceRemoval`)
- Test: `apps/agent/src/workspace-cleanup.test.ts`

**Interfaces:**
- Produces (`archive-verdict.ts`):
  - `type ArchiveVerdictStatus = 'pending' | 'passed' | 'failed' | 'unreadable' | 'not_applicable'`
  - `interface ArchiveVerdictRow { requiredDeliverableId: string; archiveCheckStatus: ArchiveVerdictStatus | null; archiveMissingEntries: string[] | null }`
  - `const ARCHIVE_VERDICT_TIMEOUT_MS = 15 * 60_000`, `const ARCHIVE_VERDICT_POLL_MS = 5_000`
  - `type WaitOutcome = 'complete' | 'timeout' | 'cancelled'` (đặt ở đây để `submission-uploader.ts` và `workspace-cleanup.ts` cùng import, không tạo vòng)
  - `function isTerminalVerdict(status: ArchiveVerdictStatus | null | undefined): boolean`
- Produces (`workspace-cleanup.ts`):
  - `interface ArchiveDeliverableOutcome { requiredDeliverableId: string; requiredFilename: string; uploaded: boolean; status: ArchiveVerdictStatus | null; missingEntries: string[] | null }`
  - `function decideWorkspaceRemoval(outcomes: ArchiveDeliverableOutcome[], waitOutcome: WaitOutcome): { remove: boolean; reason: string }`

- [ ] **Step 1: Viết test trước** trong `workspace-cleanup.test.ts`, mỗi ca là một `it`:
  - `không có file nén → remove true` (outcomes rỗng, `complete`).
  - `tất cả passed hoặc not_applicable → remove true`.
  - `failed → remove false, reason chứa tên file và các file thiếu`.
  - `unreadable → remove false`.
  - `null không được coi là đạt` (ca 3 trong Review Focus).
  - `pending → remove false`.
  - `upload lỗi thì không xoá dù server còn passed` (ca 4 trong Review Focus; `uploaded: false`, `status: 'passed'`).
  - `waitOutcome timeout → remove false dù mọi deliverable passed`.
  - `waitOutcome cancelled → remove false`.
- [ ] **Step 2: Chạy test, xác nhận đỏ.** Lệnh: `cd apps/agent && npx vitest run src/workspace-cleanup.test.ts`. Kỳ vọng: FAIL vì module chưa tồn tại.
- [ ] **Step 3: Viết `archive-verdict.ts` và `workspace-cleanup.ts`** theo interface trên. Logic: duyệt từng outcome; nếu `waitOutcome !== 'complete'` thì trả `remove: false` ngay với lý do tương ứng. Nếu `!uploaded` → chặn "chưa nộp được". Nếu status ∈ {passed, not_applicable} → ok. Các status còn lại → chặn, với lý do: `failed` liệt kê `missingEntries`, `unreadable` nói không mở được file nén, `pending`/`null` nói chưa có kết luận. Ghép các lý do bằng `; `.
- [ ] **Step 4: Chạy test, xác nhận xanh.** Kỳ vọng: 9 test pass.

---

### Task 2: Server — service đọc kết luận

**Files:**
- Create: `apps/api/src/submission/dto/archive-status.dto.ts`
- Modify: `apps/api/src/submission/submission.types.ts` (thêm `ArchiveStatusRow`, `ArchiveStatusAck`)
- Modify: `apps/api/src/submission/submission.service.ts` (thêm `getArchiveStatuses`)
- Modify: `apps/api/src/submission/submission.service.spec.ts` (thêm describe mới)
- Modify: `docs/superpowers/specs/2026-12-01-workspace-cleanup-after-archive-verdict-design.md` §4 (1 đến 50 phần tử)

**Interfaces:**
- Consumes: `ExamSessionService.findDeliverable(sessionId, deliverableId)` (đã có, dùng trong `resolveTarget`).
- Produces:
  - DTO: `class ArchiveStatusDto { examSessionId: string (IsUUID); studentId: string (IsString, Length 1..20); requiredDeliverableIds: string[] (IsArray, ArrayMinSize 1, ArrayMaxSize 50, each IsUUID) }`
  - `interface ArchiveStatusRow { requiredDeliverableId: string; archiveCheckStatus: SubmissionEntity['archiveCheckStatus'] | null; archiveMissingEntries: string[] | null }`
  - `type ArchiveStatusAck = { ok: true; results: ArchiveStatusRow[] } | SubmissionAckError`
  - `SubmissionService.getArchiveStatuses(identity: AgentSocketIdentity, requiredDeliverableIds: string[]): Promise<ArchiveStatusAck>`

- [ ] **Step 1: Viết test trước** trong `submission.service.spec.ts`, describe `getArchiveStatuses`:
  - `trả kết luận của đúng sinh viên trong identity` (dòng của MSSV khác không lọt vào kết quả).
  - `deliverable không có dòng → archiveCheckStatus null, archiveMissingEntries null` (ca 3 gián tiếp).
  - `deliverable không thuộc phiên → DELIVERABLE_NOT_FOUND` (ca 7). Mock `findDeliverable` trả null cho một id.
  - `vẫn trả kết quả sau grace period` (ca 8): session có `endTime` cách hiện tại hơn `SUBMISSION_GRACE_PERIOD_MS`; kỳ vọng `ok: true`.
  - Gọi phải không chạm `storage` và không gọi `resolveTarget`.
- [ ] **Step 2: Chạy, xác nhận đỏ.** Lệnh: `cd apps/api && npx jest src/submission/submission.service.spec.ts`. Kỳ vọng: FAIL vì chưa có method.
- [ ] **Step 3: Viết DTO, type và method.** Method: kiểm mọi id bằng `findDeliverable` song song; id nào không có thì trả `error('DELIVERABLE_NOT_FOUND', ...)`. Sau đó `this.submissions.find({ where: { examSessionId, studentMssv: identity.studentId, requiredDeliverableId: In(ids) }, select: [...] })`, rồi map theo thứ tự id đầu vào, id không có dòng thì trả `null`. Không gọi `isAcceptingUploads`. Dùng `In` từ `typeorm`.
- [ ] **Step 4: Chạy lại test, xác nhận xanh.** Kỳ vọng: toàn bộ `submission.service.spec.ts` pass (cũ và mới).
- [ ] **Step 5: Cập nhật spec §4** từ "1 đến 20 phần tử" thành "1 đến 50 phần tử".

---

### Task 3: Server — gateway handler

**Files:**
- Modify: `apps/api/src/submission/submission.gateway.ts` (thêm `@SubscribeMessage('submission:archive-status')`)
- Modify: `apps/api/src/submission/submission.gateway.spec.ts` (thêm describe mới)

**Interfaces:**
- Consumes: `ArchiveStatusDto`, `ArchiveStatusAck`, `SubmissionService.getArchiveStatuses` (Task 2); `authorize()` đã có.
- Produces: handler `handleArchiveStatus(client: Socket, body: unknown): Promise<ArchiveStatusAck>`.

- [ ] **Step 1: Viết test trước** trong `submission.gateway.spec.ts`:
  - `payload không khớp identity socket → NOT_JOINED, service không được gọi` (ca 7 phía gateway).
  - `payload hợp lệ → trả đúng kết quả từ service` (mock `getArchiveStatuses` trả một ack cố định, kỳ vọng gateway trả về nguyên ack đó).
  - `service ném lỗi → STORAGE_UNAVAILABLE, không để exception thoát ra` (cùng mẫu với các handler khác trong file).
- [ ] **Step 2: Chạy, xác nhận đỏ.** `npx jest src/submission/submission.gateway.spec.ts`. Kỳ vọng: FAIL vì handler chưa có.
- [ ] **Step 3: Viết handler** theo đúng mẫu `handleConfirm`: `authorize(client, body, ArchiveStatusDto)`, trả lỗi nếu không hợp lệ, gọi service trong try/catch, lỗi thì log và trả `fail('STORAGE_UNAVAILABLE', 'Could not read archive status. Please retry.')`.
- [ ] **Step 4: Chạy lại, xác nhận xanh.** Kỳ vọng: toàn bộ `submission.gateway.spec.ts` pass.

---

### Task 4: Agent — vòng hỏi kết luận

**Files:**
- Modify: `apps/agent/src/submission-uploader.ts` (thêm `waitForArchiveVerdicts`)
- Create: `apps/agent/src/submission-uploader.verdict.test.ts`

**Interfaces:**
- Consumes: `ArchiveVerdictRow`, `ARCHIVE_VERDICT_TIMEOUT_MS`, `ARCHIVE_VERDICT_POLL_MS`, `isTerminalVerdict` (Task 1); `emitWithAck` (đã có trong file).
- Produces:
  - `interface WaitForArchiveVerdictsOptions { socket: Socket; examSessionId: string; studentId: string; requiredDeliverableIds: string[]; timeoutMs?: number; pollMs?: number; isCancelled?: () => boolean; now?: () => number; sleep?: (ms: number) => Promise<void>; log?: (message: string) => void }`
  - `interface ArchiveVerdictWaitResult { outcome: WaitOutcome; verdicts: Map<string, ArchiveVerdictRow> }`
  - `function waitForArchiveVerdicts(options: WaitForArchiveVerdictsOptions): Promise<ArchiveVerdictWaitResult>`
  - Mặc định: `timeoutMs = ARCHIVE_VERDICT_TIMEOUT_MS`, `pollMs = ARCHIVE_VERDICT_POLL_MS`, `now = Date.now`, `sleep = setTimeout`.

- [ ] **Step 1: Viết test trước** trong `submission-uploader.verdict.test.ts`, dùng socket giả (`emit(event, payload, cb)`) và `timeoutMs`/`pollMs` nhỏ (ví dụ 50 ms / 5 ms):
  - `ids rỗng → complete ngay, không emit`.
  - `pending rồi passed → complete, đã hỏi ít nhất 2 lần`.
  - `failed → complete ngay, không hỏi thêm` (failed là kết luận).
  - `ack lỗi không làm dừng vòng hỏi` (ca 5): lần đầu trả `{ok:false}`, lần sau trả passed → complete.
  - `hết giờ thì timeout` (ca 5): mãi pending → outcome `timeout`.
  - `cancel thì dừng hỏi` (ca 6): `isCancelled` trả true sau lần hỏi đầu → outcome `cancelled`, số lần emit không tăng thêm.
  - `null (chưa có dòng) không được coi là kết luận` → vòng tiếp tục đến khi timeout.
- [ ] **Step 2: Chạy, xác nhận đỏ.** `npx vitest run src/submission-uploader.verdict.test.ts`.
- [ ] **Step 3: Viết hàm.** Vòng lặp: kiểm `isCancelled` đầu mỗi vòng; lọc id chưa terminal; nếu không còn thì trả `complete`; nếu `now() >= deadline` thì trả `timeout`; hỏi bằng `emitWithAck<ArchiveStatusAck>(socket, 'submission:archive-status', {...})`, lỗi hoặc `ok:false` thì ghi log và bỏ qua lần này; cập nhật `verdicts` theo `requiredDeliverableId`; ngủ `min(pollMs, còn lại)`.
- [ ] **Step 4: Chạy lại, xác nhận xanh.** Kỳ vọng: toàn bộ test trong file pass.

---

### Task 5: Agent — sửa `collectAll` và nối vòng chờ

**Files:**
- Modify: `apps/agent/src/session-controller.ts`
  - `SessionControllerOptions` (dòng 193): thêm `archiveVerdictTimeoutMs?: number` và `archiveVerdictPollMs?: number` (chỉ để test; mặc định là hằng số).
  - Thêm field `private collectGeneration = 0;`.
  - `collectAll` (khoảng dòng 863–951): tách làm hai giai đoạn.
  - Thêm `private async settleWorkspace(generation: number, summary: UploadSummary): Promise<void>`.
  - `removeWorkspaceAfterCollection` (khoảng dòng 993): giữ nguyên thân hàm, sửa doc comment cho đúng nơi gọi mới.
- Modify: `apps/agent/src/session-controller.test.ts`
  - Fake server: thêm handler `submission:archive-status` đọc biến `archiveStatusReply` (mặc định: mọi id trong payload đều `passed`). Biến này được reset trong `afterEach`.

**Interfaces:**
- Consumes: `waitForArchiveVerdicts` (Task 4), `decideWorkspaceRemoval` (Task 1), `archiveKindOf` (workspace-files.ts, đã có).
- Produces: hành vi mới của `collectAll`; không đổi API công khai nào.

- [ ] **Step 1: Thêm fake server và cờ reset** (trước khi đổi code, để test cũ vẫn xanh). Kỳ vọng: `npx vitest run src/session-controller.test.ts` vẫn 26/26 pass.
- [ ] **Step 2: Sửa `collectAll`** theo cấu trúc:
  1. Guard giữ nguyên. Sau guard: `this.finalizing = true; const generation = ++this.collectGeneration;` rồi dừng snapshot, patch, notify như cũ.
  2. Try: pack, upload (code cũ). Sau upload: patch `summary`, notify "Đã nộp bài". Catch: patch tắt `finalizing` của submission, log lỗi, `return`. Finally: `this.finalizing = false` (chỉ giai đoạn upload giữ cờ).
  3. Nếu có `missing > 0 || failed > 0`: notify "Còn file chưa nộp được" như cũ, `return` (giữ thư mục).
  4. Ngược lại: `await this.settleWorkspace(generation, summary)`.
- [ ] **Step 3: Viết `settleWorkspace`:**
  - `archives = requiredDeliverables.filter(d => archiveKindOf(d.requiredFilename) !== null)`.
  - `wait = await waitForArchiveVerdicts({ socket, examSessionId, studentId, requiredDeliverableIds: archives.map(d => d.id), timeoutMs, pollMs, isCancelled: () => this.shuttingDown || generation !== this.collectGeneration, log })`.
  - Nếu `generation !== this.collectGeneration || this.shuttingDown`: log "Có lượt nộp mới hơn hoặc đã thoát - giữ nguyên thư mục làm bài." và `return`.
  - `decision = decideWorkspaceRemoval(archives.map(...), wait.outcome)` với `uploaded` lấy từ `summary.results`.
  - `remove` → `removeWorkspaceAfterCollection()`. Ngược lại → log lý do, notify "Bài nộp chưa đạt kiểm tra" với nội dung `decision.reason` và câu "giảng viên có thể yêu cầu nộp lại".
- [ ] **Step 4: Chạy toàn bộ `session-controller.test.ts`.** Kỳ vọng: 26/26 vẫn pass. Các test cũ không khẳng định thư mục bị xoá, nên không bị ảnh hưởng; test có khẳng định thư mục còn (`existsSync(...) toBe(true)`) vẫn đúng.

---

### Task 6: Agent — test hành vi mới end-to-end

**Files:**
- Modify: `apps/agent/src/session-controller.test.ts` (describe mới `SessionController - archive verdict`)

**Interfaces:**
- Consumes: fake server (Task 5), tuỳ chọn `archiveVerdictTimeoutMs` / `archiveVerdictPollMs`.

- [ ] **Step 1: Viết test trước.** Mẫu join: `nextJoinReply` với một deliverable `Bai.zip` (`deliverableType: 'code_project'`). Join tạo thư mục `Bai/`; test ghi `Bai/Main.java` để pack có file. Các ca:
  - `passed → thư mục bị xoá` (ca happy path).
  - `failed → thư mục còn, log có tên file thiếu và "Giữ thư mục làm bài"` (đây là ca bug gốc).
  - `timeout (archiveVerdictTimeoutMs nhỏ, verdict mãi pending) → thư mục còn`.
  - `Thu lại trong lúc chờ kết luận không bị bỏ qua` (ca 2): verdict pending lúc đầu; sau khi `summary` có, gửi `exam:recollect`; kỳ vọng log không có "bỏ qua lệnh thu lại", `uploadedBodies.length` tăng lên 2, và lượt thứ hai xong thì verdict passed → thư mục bị xoá.
  - `chặn kết luận cũ xoá thư mục của lượt mới` (ca 1): lượt đầu chờ; "Thu lại" bắt đầu lượt hai; verdict cũ đến sau đó; kỳ vọng thư mục không bị xoá bởi lượt đầu (kiểm qua log: không có "Đã thu bài xong" trước khi lượt hai hoàn tất).
- [ ] **Step 2: Chạy, xác nhận đỏ** với các ca mới (nếu ca nào vẫn xanh trước khi hiểu rõ, ghi nhận và kiểm lại test có thật sự khẳng định hành vi mới không).
- [ ] **Step 3: Chỉnh test cho đúng hành vi** nếu có lỗi do chính test (timing, thứ tự log). Không sửa code production để làm test xanh trừ khi phát hiện lỗi thật.
- [ ] **Step 4: Chạy lại, xác nhận xanh.** Kỳ vọng: `session-controller.test.ts` pass toàn bộ, bao gồm các ca mới.

---

### Task 7: Kiểm chứng toàn bộ

- [ ] **Step 1: Agent test đầy đủ.** `cd apps/agent && npx vitest run`. Kỳ vọng: pass hết, số test tăng so với mốc 48 (session-controller 26 + workspace-files 22).
- [ ] **Step 2: Agent typecheck.** `cd apps/agent && npx tsc --noEmit -p tsconfig.json`. Kỳ vọng: không lỗi.
- [ ] **Step 3: API test cho submission.** `cd apps/api && npx jest src/submission`. Kỳ vọng: pass hết; so với mốc 36 test ban đầu thì tăng.
- [ ] **Step 4: API typecheck.** `cd apps/api && npx tsc --noEmit -p tsconfig.json`. Kỳ vọng: không lỗi.
- [ ] **Step 5: Ghi nhận không kiểm được:** diễn tập thật trên máy lab (Electron, WinRAR, MinIO thật) chưa chạy trong phiên này; ghi rõ trong báo cáo.
- [ ] **Step 6: Review độc lập** bằng agent `code-reviewer` trên diff chưa commit (CLAUDE.md yêu cầu VERDICT trước khi báo done).
