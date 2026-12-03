# Triển khai worker sandbox có Java

Tài liệu này mô tả thứ tự triển khai để bật chấm bài Java (spec `docs/superpowers/specs/2026-12-01-java-investigator-design.md`, mục 5.9). Các bước chạy trên máy worker và trên cơ sở dữ liệu là việc của người vận hành. Tài liệu không được chạy tự động.

## Thứ tự bắt buộc

Làm đúng thứ tự. Sai thứ tự có thể làm dừng cả chấm cpp và python, hoặc làm API truy vấn một cột chưa có.

### 1. Build image Java trên máy worker

```
cd apps/api
pnpm sandbox:images
```

Lệnh này build cả ba image: `cine-sandbox-cpp:1`, `cine-sandbox-python:1`, `cine-sandbox-java:1` (khai trong `apps/api/package.json`). Chỉ cần build lại Java:

```
cd apps/api
docker build -t cine-sandbox-java:1 -f sandbox-images/java/Dockerfile sandbox-images
```

Ngữ cảnh build là `sandbox-images`, không phải thư mục `java`.

### 2. Khởi động lại worker

Khởi động lại dịch vụ systemd `cine-sandbox`. Tên dịch vụ trên máy: xác nhận bằng `systemctl list-units | grep -i sandbox`.

Worker đọc Id của mọi image lúc khởi động (`readFingerprint`, gọi từ `startWorker` trong `apps/api/src/sandbox-worker/main.ts`) và chạy theo Id đó, không theo tag. Build lại image mà không khởi động lại thì worker vẫn chạy image cũ.

> **Cảnh báo:** `apps/api/src/sandbox-worker/config.ts` luôn đưa `java` vào danh sách image. Nếu `cine-sandbox-java:1` chưa có, worker mới không khởi động được, và cpp, python cũng dừng theo. Vì vậy bước 1 phải xong trước bước 2.

Worker cũ (chưa có Java) nhận job `java` sẽ bị hợp đồng zod từ chối, và bài ra `unavailable`. Bài không bị chấm sai. Đây là hành vi mong muốn khi API đã bật Java trước khi worker được cập nhật.

### 3. Áp migration `1791600000000-JavaBundleHarness`

Migration thêm cột `examcollect.grading_test_bundle.harness` (jsonb, nullable, ràng buộc CHECK: chỉ nhận object JSON). Đây là một lệnh `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`.

- `pnpm migration:run` (chạy trong `apps/api`) đọc `apps/api/.env` qua dotenv. Trước khi chạy, xác nhận `DATABASE_URL` trỏ đúng cơ sở dữ liệu cần áp. Tệp `.env` có thể trỏ tới DB từ xa.
- Sau khi chạy, kiểm cột theo mục "Kiểm sống" bên dưới.

### 4. Triển khai API

Railway tự deploy khi có merge vào `main`, và **không chạy migration**. Thực thể `GradingTestBundleEntity` ánh xạ cột `harness`, nên khi DB chưa có cột, các truy vấn đọc gói test sẽ lỗi. Vì vậy migration ở bước 3 phải được áp trước khi merge PR có migration này.

## Kiểm sống

Sau bước 2 (worker):

```
docker image inspect cine-sandbox-java:1 --format '{{.Id}}'
docker run --rm --network none --read-only cine-sandbox-java:1 java -version
docker run --rm --network none cine-sandbox-java:1 id -u
```

- Lệnh đầu in một Id image.
- `java -version` có dòng `openjdk version "17.`.
- `id -u` in `64000`.
- Log worker lúc khởi động không có dòng `thiếu image`.

Sau bước 3 (migration):

```
psql "$DATABASE_URL" -c "\d examcollect.grading_test_bundle"
```

Cột `harness` có kiểu `jsonb`, và có ràng buộc CHECK chỉ nhận object.

## Trước khi bật Java cho bài thật

- Giới hạn Java (6 000 ms mỗi ca, 512 MB, 64 pids, tối đa 40 ca mỗi job) đo trên Docker Desktop, không phải trên EC2. Phải đo lại trên worker EC2 trước khi bật. Xem `docs/rehearsals/2026-12-02-java-limits.md`.
- Bài Java chỉ chạy khi gói test đã ghim của câu có harness dạng hàm (`java_function`). Không có gói như vậy thì bài Java được chấm bằng đọc mã.

## Khắc phục nhanh

- **Worker không khởi động, báo `thiếu image cine-sandbox-java:1 — chạy pnpm --filter api sandbox:images`:** chạy bước 1, rồi khởi động lại worker (bước 2).
- **Bài Java ra `unavailable`:** worker còn bản cũ. Cập nhật và khởi động lại worker (bước 2).
- **Worker báo `SANDBOX_RUNTIME=runsc nhưng Docker chưa đăng ký runtime runsc`:** đặt `SANDBOX_RUNTIME=runc` (mặc định, khai trong `config.ts`), hoặc đăng ký runtime runsc cho Docker trước khi khởi động worker.
