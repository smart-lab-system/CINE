# Ma trận 150 bài DSA Java trên sandbox thật (2026-12-02, Task 13)

**Trạng thái:** lượt đầu của ma trận. Không có lượt trước để so. Kết quả khớp `adjudication.json` 150/150, nhưng 16 tệp có tên không khớp kết cục thật: 14 nhãn sai đã xác nhận và 2 tệp `TLE` chưa kiểm được với cỡ ca hiện có (mục 3). Các tiêu chí chữ của spec §6.1 về `correct_*`, `compilation_error` và `TLE` chỉ đạt khi bỏ qua 16 tệp đó, và các phân xử này được ghi trong `adjudication.json` từ Task 11.

## 1. Môi trường và lệnh

- Máy: Windows 11, Docker Desktop 26.1.4, runtime `runc` (Docker Desktop được khởi động lại trong phiên này vì đã tự tắt). Image `cine-sandbox-java:1`, `cine-sandbox-cpp:1`.
- Giới hạn Java: `JAVA_LIMITS` của `sandbox/contract.ts` (6 000 ms mỗi ca, 512 MB, 64 pids), chốt ở Task 12 (`6add2b3b`). Ngân sách job eval 600 000 ms.
- Lệnh: `cd apps/api && MSYS_NO_PATHCONV=1 TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register src/eval/java-dsa/cli.ts matrix <đường dẫn>/dsa_vi_03`.
- Kết quả thô (JSON đầy đủ 150 dòng) nằm trong thư mục tạm, không commit. Có thể lặp lại bằng lệnh trên.
- Thời gian chạy: 1 051 s (khoảng 17,5 phút) cho 25 câu. Mỗi câu từ 26,5 s đến 85,6 s.

## 2. Kết quả tổng

| Kết cục thực tế | Số bài |
|---|---|
| `pass` | 79 |
| `fail` | 27 |
| `compile_error` | 21 |
| `timeout` | 19 |
| `runtime_crash` | 4 |
| `aborted` / `unavailable` | 0 / 0 |

- **Khớp `adjudication.json`: 150/150.** Số lệch theo loại: không có (`mismatchKinds` rỗng). Không có ca nào trong `adjudication.json` thiếu bài, và không có bài nào thiếu phân xử.
- Không job nào bị cắt ngân sách hay trả `unavailable`.

## 3. Đối chiếu tiêu chí spec §6.1

| Tiêu chí | Kết quả |
|---|---|
| Mọi kết cục khớp `adjudication.json` | **Đạt**, 150/150 |
| Không job nào treo hay vượt ngân sách | **Đạt**, 0 `aborted`, 0 `unavailable` |
| Đệ quy vô hạn ra `recursion_limit` hoặc `runtime_crash`, worker không sập | **Đạt**: `10_nth_fibonacci_number/TLE.java` ra `runtime_crash` (container hết bộ nhớ, đúng mục 5 của bản ghi giới hạn Java) |
| Bài có phân xử là quá giờ ra `timeout` | **Đạt**: 19/19 (`mismatchKinds` không có cặp `timeout->…` hay `…->timeout`, nên tập bài ra `timeout` trùng đúng tập bài được phân xử là quá giờ) |
| Mọi `correct_*` đạt mọi ca | **Không đạt theo chữ**: 71/75 `correct_*` đạt; 4 tệp `correct_*` là bài thật sự sai (nhãn sai) |
| 25/25 `compilation_error` ra `compile_error` | **Không đạt theo chữ**: 21/25 ra `compile_error`; 4 tệp là nhãn sai |
| Tệp tên `TLE` ra `timeout` | **Không đạt theo chữ**: 17/25 tệp `TLE` ra `timeout`; 8 tệp không ra: 6 nhãn sai đã xác nhận, 2 chưa kiểm được (dòng dưới) |

**Tên tệp không khớp kết cục (16 tệp).** Mỗi tệp đã có lý do ghi trong `adjudication.json` từ Task 11. 14 tệp là nhãn sai đã xác nhận, lỗi của bộ dữ liệu chứ không phải của bộ chạy. 2 tệp `TLE` (16, 23) được phân xử là chưa kiểm được, nên không gọi là nhãn sai:

- `correct_*` nhưng sai (4): `06_first_and_last_occurrences/correct_3.java`, `13_maximum_weight_node/correct_3.java`, `15_find_unique_element/correct_1.java`, `20_anagram/correct_2.java`.
- `compilation_error` nhưng biên dịch được (4): `04_trapping_rain_water` và `07_median_of_2_sorted_arrays_of_different_sizes` (tên phương thức sai, ra `runtime_crash`); `21_circle_of_strings` (chữ ký sai, `runtime_crash`); `17_longest_subarray_with_sum_k` (đúng, ra `pass`).
- `TLE` nhưng không quá giờ, nhãn sai đã xác nhận (6): `08_missing_in_array`, `11_subset_sum_problem`, `14_minimum_cost_path`, `18_palindrome_linked_list`, `19_reverse_a_linked_list` (đúng, ra `pass`); `10_nth_fibonacci_number/TLE.java` (đệ quy vô hạn, ra `runtime_crash`).
- `TLE` nhưng không quá giờ, chưa kiểm được với cỡ ca hiện có (2): `16_frequencies_in_a_limited_array/TLE.java` (O(n²) nhưng đúng mọi ca, ra `pass`); `23_remove_consonants_from_a_string/TLE.java` (ra `pass`). Phân xử ghi là "NHÃN TLE CHƯA KIỂM ĐƯỢC": chưa đủ cỡ ca để kết luận là sai.

Không đổi `adjudication.json` và không đổi tên tệp để khớp kết quả. Sửa nhãn là thay đổi bộ dữ liệu, cần người dùng quyết.

## 4. Bài ra `timeout` (19)

`01_largest_product/TLE.java`, `02_last_index_of_one/TLE.java`, `03_maximum_subarray_sum/TLE.java`, `04_trapping_rain_water/TLE.java`, `05_first_1_in_a_sorted_binary_array/TLE.java`, `06_first_and_last_occurrences/TLE.java`, `07_median_of_2_sorted_arrays_of_different_sizes/TLE.java`, `09_non_repeating_numbers/TLE.java`, `12_cycle_in_a_directed_graph/TLE.java`, `13_maximum_weight_node/TLE.java`, `15_find_unique_element/TLE.java`, `15_find_unique_element/wrong.java`, `17_longest_subarray_with_sum_k/TLE.java`, `17_longest_subarray_with_sum_k/wrong.java`, `20_anagram/TLE.java`, `21_circle_of_strings/TLE.java`, `22_longest_common_substring/TLE.java`, `24_check_for_bst/TLE.java`, `25_minimum_distance_between_two_given_nodes_of_a_binary_tree/TLE.java`.

Hai tệp `wrong.java` ra `timeout` (câu 15 và 17) khớp phân xử đã ghi. Một số bài `timeout` có thể đổi kết cục nếu máy tải nặng, vì ngưỡng 6 000 ms của ca còn cách thời gian thật của vài ca biên một khoảng nhỏ (ví dụ câu 17 ở n = 10⁵, đã đo 6,29 s ở Task 11). Đây là lượt đo một lần; chưa đo lặp lại để kiểm độ ổn định.

## 5. So với lượt trước

Lượt đầu, không có ma trận nào trước đó để so. Phân xử trong `adjudication.json` được lập ở Task 11 bằng chính worker này, trước khi đổi giới hạn Java ở Task 12 (pids 128 → 64, ngưỡng và bộ nhớ giữ nguyên). Việc kết cục không đổi sau thay đổi pids là bằng chứng phụ rằng 64 pids đủ cho bài thật.

## 6. Việc còn lại

1. Đã làm 2026-12-03 (mục 7): đổi tên 16 tệp theo kết cục đã phân xử. Trước đó tiêu chí chữ của §6.1 không thể đạt.
2. Đo lại trên worker EC2 trước khi bật Java trong sản xuất (số đo ở đây là máy dev).
3. Chạy lại ma trận một lần nữa để kiểm độ ổn định của các bài quá giờ biên.

## 7. Đổi tên 16 tệp (2026-12-03)

Người dùng chọn đổi tên tệp, không thêm trường nhãn. Mỗi tệp đổi theo kết cục đã phân xử trong `adjudication.json`; khoá trong `adjudication.json` đổi theo, và lý do ghi thêm tên cũ. Đổi bằng `git mv`, nội dung tệp không đổi. Đường dẫn dưới đây là `dsa_vi_03/<câu>/sub/<tên>`. Mục 3 giữ tên cũ vì nó ghi lại lượt chạy.

| Câu | Tên cũ | Tên mới | Kết cục đã phân xử |
|---|---|---|---|
| 04 | `compilation_error.java` | `runtime_crash.java` | `runtime_crash` |
| 06 | `correct_3.java` | `wrong_1.java` | `fail` |
| 07 | `compilation_error.java` | `runtime_crash.java` | `runtime_crash` |
| 08 | `TLE.java` | `correct_4.java` | `pass` |
| 10 | `TLE.java` | `runtime_crash.java` | `runtime_crash` |
| 11 | `TLE.java` | `correct_4.java` | `pass` |
| 13 | `correct_3.java` | `wrong_1.java` | `fail` |
| 14 | `TLE.java` | `correct_4.java` | `pass` |
| 15 | `correct_1.java` | `wrong_1.java` | `fail` |
| 16 | `TLE.java` | `correct_4.java` | `pass` |
| 17 | `compilation_error.java` | `correct_4.java` | `pass` |
| 18 | `TLE.java` | `correct_4.java` | `pass` |
| 19 | `TLE.java` | `correct_4.java` | `pass` |
| 20 | `correct_2.java` | `wrong_1.java` | `fail` |
| 21 | `compilation_error.java` | `runtime_crash.java` | `runtime_crash` |
| 23 | `TLE.java` | `correct_4.java` | `pass` |

Hai tệp `TLE` (16, 23) là "chưa kiểm được" trong phân xử. Đổi thành `correct_4.java` vì kết cục đo được là `pass`; lý do cũ (O(n²), chưa đủ cỡ ca để quá giờ) vẫn nằm trong `adjudication.json`.

**Kiểm sau đổi tên (không chạy lại ma trận):**
- Phân bố kết cục đã phân xử sau đổi tên: `pass` 79, `fail` 27, `compile_error` 21, `timeout` 19, `runtime_crash` 4. Đây đúng là phân bố kết cục thực tế của lượt chạy ở mục 2, vì lượt chạy đã khớp từng bài với phân xử (150/150).
- Mọi tệp `correct_*` có kết cục đã phân xử `pass`; mọi tệp `compilation_error` có `compile_error`; mọi tệp `TLE` có `timeout`. Tiêu chí chữ của §6.1 đạt theo tên tệp.
- Chưa làm: hai tệp `wrong.java` (15, 17) có kết cục `timeout` theo ưu tiên timeout > fail. Không nằm trong 16 tệp và không đổi tên. Nếu muốn tên khớp, đổi thành `TLE.java`.
- Chưa chạy lại ma trận trên worker sau khi đổi tên. Chạy lại chỉ cần để kiểm độ ổn định (mục 6, việc 3).
