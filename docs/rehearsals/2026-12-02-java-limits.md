# Giới hạn Java chốt theo đo trên Docker (2026-12-02, Task 12)

**Trạng thái:** lượt đo đầu tiên của bản ghi này. Không có lượt trước để so: bản ghi C++ 300 ms mà spec §8 nhắc (`2026-09-24-sandbox-isolation-spike.md`) không có trong `docs/rehearsals/`, nên C++ được đo lại trên cùng máy làm mốc. Số đo trên máy dev, chưa đo trên worker EC2.

## Môi trường và lệnh

- Máy: Windows 11, Docker Desktop 26.1.4, runtime `runc`. Image `cine-sandbox-java:1` (JDK 17, debian bookworm), `cine-sandbox-cpp:1`.
- Hardening: đúng cờ worker dùng (`runArgs`/`hardenedFlags`): `--network none`, `--read-only`, `--cap-drop ALL`, `--memory` = `--memory-swap`, `--pids-limit`, `--cpus 1`, uid 64000, `/tmp` tmpfs.
- Máy dev không có `--cpuset`; worker thật có cpuset theo khe. Số có thể lệch nhẹ.
- Lệnh: `cd apps/api && TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register scripts/measure-java-limits.ts`. Kết quả thô (`results-<ts>.json`) nằm trong thư mục tạm của hệ điều hành, không commit.
- Lần chạy đầu của script bị dừng ở pha thăm dò vì thiếu tiền tố `import java.util.*` khi biên dịch trực tiếp. Không dùng số nào từ lần đó; lần chạy lại toàn bộ cho các số dưới đây.
- Probe chạy trực tiếp (không qua worker) để lấy VmHWM và số luồng: container đo cũng có `/tmp` tmpfs để nhận stdin. Đường `measure` của worker không bật tmpfs, khác biệt này không ảnh hưởng số RSS của JVM.
- Bộ nhớ trong bản ghi này ghi là MB nhưng luôn là MiB (VmHWM của KB chia 1024), ở mọi bảng và mọi đoạn văn.
- `memory.peak` của cgroup không có trên máy này (ghi `NA`), nên RSS lấy từ `VmHWM` của tiến trình, lấy mẫu mỗi 20 ms. Đỉnh thật có thể cao hơn một chút giữa hai lần lấy mẫu.

## 1. Khởi động nguội mỗi ca, 20 lượt (đường sản xuất, `docker run` wall)

| Ngôn ngữ | min | median | p95 | max | mean |
|---|---|---|---|---|---|
| C++ (mốc, `cout` một số) | 276 | 292 | 322 | 324 | 296 |
| Java (`one`, ca một số, `CineHarness`) | 346 | 390 | 456 | 464 | 394 |

- Đơn vị: ms. Biên dịch không tính. Mốc C++ đo lại 292 ms ở median, khớp mốc 300 ms của spec: không đổi mốc.
- JVM thêm khoảng 100 ms so với C++ ở median.
- Trần ca 6 000 ms gấp khoảng 13 lần p95 khởi động nguội.

## 2. Ca nặng hợp lệ n = 300 000 (đường sản xuất, 10 lượt)

Method `work`: đưa 300 000 số vào `ArrayList`, sắp xếp, cộng. Kết quả đúng ở cả 10 lượt.

| min | median | p95 | max |
|---|---|---|---|
| 756 | 806 | 849 | 849 |

## 3. Đỉnh RSS và số luồng (probe trong container, 3 lượt mỗi ca)

| Ca | VmHWM (MB) | Luồng đỉnh | Kết cục |
|---|---|---|---|
| `work`, n = 300 000 | 65,7 – 66,2 | 15 | rc 0, không OOM |
| `rev`, đệ quy 100 000 nút | 54,0 – 54,4 | 14 | rc 0, không OOM |

Số luồng 14–15 dùng cho `JAVA_PIDS`. Tổng pids của container còn gồm tiến trình `sh` và lệnh lấy mẫu chạy thoáng qua; ước tính đỉnh pids của container khoảng 18 (không đo trực tiếp).

## 4. Đệ quy 100 000 nút trong ngăn xếp 512 MB, container 512 MB

- Đường sản xuất (`runJava`): `ran`, 735 ms, danh sách đảo đúng từ 100000.
- Probe 3/3: rc 0, không OOM.

Ngăn xếp 512 MB không gây OOM cho ca 10^5 nút. RSS chỉ khoảng 54 MB, vì JVM chỉ chạm tới phần ngăn xếp thật sự dùng.

## 5. Đệ quy vô hạn trong ngăn xếp 512 MB, container 512 MB

- Đường sản xuất: `runtime_crash` (`limitsHit: memory`), 708 ms. Không ra `recursion_limit`.
- Probe 2/2: rc 137, `OOMKilled = true`, VmHWM 455–525 MB. Container bị giết trước khi JVM kịp ném `StackOverflowError`.

Đây đúng là rủi ro spec §179 dự đoán. Spec chấp nhận kết cục này miễn là worker không sập. J6 chấp nhận cả `recursion_limit` lẫn `runtime_crash`.

## 6. Cỡ ngăn xếp và độ sâu đạt được (probe không qua harness, container 512 MB)

| Ngăn xếp | Kết cục | Độ sâu khung tối đa | VmHWM (MB) |
|---|---|---|---|
| 16 MB | `StackOverflowError` | 414 625 | 88 |
| 32 MB | `StackOverflowError` | 2 058 388 | 254 |
| 64 MB | `StackOverflowError` | 4 110 442 | 475 |
| 128 MB | OOM-kill (137) trước SOE | — | 511 |
| 256 MB | OOM-kill (137) trước SOE | — | 525 |
| 512 MB | OOM-kill (137) trước SOE | — | 524 |

- Ngăn xếp từ 128 MB trở lên thì đệ quy vô hạn chết vì bộ nhớ của container, không phải vì tràn ngăn xếp.
- RSS tăng nhanh hơn kích thước ngăn xếp (ngăn xếp 64 MB đã thành 475 MB RSS). Chưa giải thích được nguyên nhân; có thể liên quan đến bộ nhớ của JIT. Không chắc chắn về nguyên nhân này.
- 64 MB có SOE nhưng biên RSS còn 37 MB, quá sát 512 MB để chọn.

## 7. MaxRAMPercentage (container 512 MB; cấp phát khối 1 MB tới khi JVM ném OOM)

| % | Heap cấp phát được (MB) | VmHWM (MB) | OOM-kill container | Ca n = 300 000 |
|---|---|---|---|---|
| 50 | 246 | 283 | không | rc 0, đúng |
| 60 | 296 | 333 | không | rc 0, đúng |
| 75 | 369 | 408 | không | rc 0, đúng |

Chọn **60** (không đổi). Ca hợp lệ không cần heap lớn: n = 300 000 chỉ tốn khoảng 66 MB RSS ở mọi mức. Với 60, RSS đỉnh khi cấp phát tới OOM là 333 MB, còn dư khoảng 180 MB trong 512 MB. Với 75, chỉ còn dư khoảng 104 MB.

## 8. Số ca mỗi job

Budget mặc định của job là 120 000 ms. Ca nặng nhất đo được có p95 849 ms.

- 200 ca (trần hợp đồng) × 456 ms (ca nhỏ) ≈ 91 s: vừa ngân sách, nhưng chỉ khi mọi ca đều nhỏ.
- 200 ca × 849 ms (ca nặng) ≈ 170 s: vượt ngân sách. Trần 200 không an toàn cho ca Java nặng.
- 40 ca × 849 ms ≈ 34 s, dư khoảng 3,5 lần so với ngân sách 3 000 ms mỗi ca.

Chọn **40**, đúng ví dụ của spec §8. Đây là đề xuất chờ người duyệt gói. Nếu người duyệt muốn gần 70 (biên 2 lần trên ca nặng), đổi `JAVA_MAX_CASES_PER_JOB` và sửa test.

## Quyết định (hằng đã chốt)

| Hằng | Trước | Sau | Lý do |
|---|---|---|---|
| `JAVA_WALL_MS_PER_CASE` | 6 000 (eval), 2 000 (mặc định sản phẩm, vì Java không khai) | **6 000** | Khởi động nguội p95 456 ms; ca nặng p95 849 ms. Số đo không đòi đổi, nên giữ giá trị eval đã dùng. |
| `JAVA_MEMORY_MB` | 512 | **512** | RSS đỉnh ca hợp lệ 66 MB; heap 60% dư khoảng 180 MB. |
| `JAVA_PIDS` | 128 (eval), 64 (sản phẩm) | **64** | Luồng đỉnh 15, gấp 4 lần. Giá trị mặc định của hợp đồng. |
| `JAVA_MAX_CASES_PER_JOB` | chưa có (dùng 200 chung) | **40** | Xem mục 8. |
| `JVM_FLAGS` | `MaxRAMPercentage=60` | **không đổi** | Xem mục 7. |
| Ngăn xếp `CineHarness` | 512 MB | **không đổi** | 10^5 nút chạy được với biên lớn; đệ quy vô hạn là kết cục đã chấp nhận (mục 5). |

Lỗ hổng sản phẩm đã sửa trong cùng đợt: `buildExecRequest` cho Java không khai giới hạn nào, nên job sản phẩm rơi về mặc định hợp đồng (2 000 ms, 64 pids). Giờ job Java qua `buildExecRequest` khai `JAVA_LIMITS`, và eval dùng cùng hằng đó (pids eval giảm từ 128 xuống 64). Đường điều tra (`tools.ts`) cũng có cùng lỗi và được sửa ở commit sau 6add2b3b, kèm trần 40 ca.

## Chưa quyết và rủi ro

1. **Ngăn xếp 512 MB và kết cục đệ quy vô hạn: ĐÃ CHẤP NHẬN (người dùng, 2026-12-03).** Ra `runtime_crash` thay vì `recursion_limit`. Nếu sau này muốn `recursion_limit` (ngăn xếp 32 MB, RSS 254 MB ở probe), phải đo lại độ sâu hợp lệ với khung của bài thật trước khi đổi.
2. **Trần 40 ca của Java: ĐÃ DUYỆT (người dùng, 2026-12-03).** Đã gắn vào điều tra (`grading/investigator/tools.ts`, sửa ở commit sau 6add2b3b): gói Java có nhóm lớn hơn 40 ca bị báo `system` ngay, không chạy. Trong `dsa_vi_03`, nhóm lớn nhất 8 ca và câu lớn nhất 11 ca, nên trần 40 không chặn gói DSA nào. `grading/test-bundle/test-run.service.ts` chỉ nhận cpp và python, nên không có đường Java ở đó.
3. **Số đo trên máy dev, không phải worker EC2.** Worker thật có cpuset và chạy khác máy. Phải đo lại trên EC2 trước khi bật Java trong sản xuất.
4. **Probe dùng `Solution` tĩnh, không phải 150 bài thật.** Ma trận 150 bài (Task 13) sẽ kiểm lại các giới hạn này trên bài thật.

## Kiểm

- `programs.spec.ts` và `run-source.spec.ts`: 26/26 pass (gồm test khoá `JVM_FLAGS` và `JAVA_LIMITS`, và test java mang giới hạn).
- `tsc --noEmit` của api: sạch.
- `java.sandbox-spec` (J1–J9, Docker thật, image cine-sandbox-java:1, `JAVA_LIMITS` mới với 64 pids): 9/9 pass. J6 (đệ quy vô hạn) ra `runtime_crash` như mục 5; J7 (đệ quy 100 000 nút) ra `ran`.
