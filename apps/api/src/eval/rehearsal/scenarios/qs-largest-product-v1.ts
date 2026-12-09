import type { QsRehearsalScenario } from '../score-run';

const L = (...lines: string[]) => [...lines, ''].join('\n');

/**
 * Tích lớn nhất (dsa_vi_03/01_largest_product), C++, rubric theo câu hỏi. Năm cách giải và mark lấy từ
 * `dsa_vi_03/01_largest_product/rubric.txt` (tổng 7 / 5 / 6 / 5 / 5; M = 7, nên điểm câu bằng điểm thô của lời giải).
 *
 * Kỳ vọng suy ra từ rubric và đáp án đúng, KHÔNG từ kết quả model:
 * - SW đúng: đủ 7 mark của Sliding Window → 700.
 * - BF đúng: đủ 5 mark của Brute Force (có xử lý n < k và nêu độ phức tạp) → 500.
 * - SW sai ca biên (vòng lặp bỏ phần tử cuối nên cửa sổ cuối không được xét): sw_logic đạt một phần (1 trên 2),
 *   sw_update đạt một phần (0,5 trên 1), các bước còn lại đạt → 550. Vùng chấp nhận ±100 vì "đạt một phần hay đạt"
 *   ở sw_logic là phán đoán chấm, không phải sự thật kỹ thuật.
 * - Không biên dịch (thiếu dấu chấm phẩy): approachKey null, kỳ vọng điểm 0. Đây là SUY LUẬN của người viết kịch bản,
 *   chưa được chủ dự án chốt. Căn cứ: plan mục Review Focus 5 (dòng 37) và Task 3 bước 1 (dòng 280) cho điểm 0 khi
 *   mọi bước đều not_met; plan dòng 692 liệt kê "không biên dịch" là nội dung kịch bản nhưng không ghi kỳ vọng điểm.
 *   Phản đề: bảng guide dòng 163 ghi nothing_passed (gồm cả không biên dịch) phải "không tự cho 0", với trích dẫn
 *   "(§4.3)" không có mục tương ứng. Dòng đó thuộc đường rubric chung; đường QS không dùng nothing_passed
 *   (src/grading/decision/decide-qs.ts). Hệ thống chấm 200 nhờ bằng chứng tĩnh của bước cấu trúc (spec 5.4).
 *   Bản đầu đặt null sau lượt 1 đã bị coi là sai: trích dẫn chính sách dùng để biện minh không đúng (xem lịch sử git).
 *   Lệch 200 là phát hiện mở, cùng câu hỏi cho chủ dự án: bài không biên dịch trong QS nên là 0, null, hay ungradable,
 *   và có được cho điểm tĩnh không. KHÔNG đổi kỳ vọng để khớp kết quả.
 *
 * Đề không quy định dữ liệu vào và ra; kịch bản tự quy ước (dòng 1 là n và k, dòng 2 là n số) và ghi rõ trong đề.
 * Gói test không có ca n < k, vì đề không quy định đáp án cho ca đó.
 */
export const QS_LARGEST_PRODUCT_V1: QsRehearsalScenario = {
  id: 'qs-largest-product-v1',
  qsRubric: {
    name: 'DSA — Tích lớn nhất (diễn tập QS, dsa_vi_03/01)',
    approaches: [
      {
        key: 'sliding_window',
        name: 'Sliding Window',
        steps: [
          { description: 'Khởi tạo các biến cho ranh giới window (i cho start, j cho end)', maxPoints: 1 },
          { description: 'Khởi tạo một biến để theo dõi tích và một biến để theo dõi tích lớn nhất tìm được', maxPoints: 1 },
          {
            description: 'Cài đặt logic sliding window để duy trì một window có kích thước k: nhân phần tử hiện tại vào tích, xử lý giai đoạn mở rộng (window nhỏ hơn k) và giai đoạn trượt (window bằng k)',
            maxPoints: 2,
          },
          { description: 'Cập nhật chính xác tích lớn nhất khi kích thước window đạt k', maxPoints: 1 },
          { description: 'Xử lý chính xác phép chia cho phần tử ngoài cùng bên trái khi trượt window', maxPoints: 1 },
          { description: 'Trả về tích lớn nhất tìm được', maxPoints: 1 },
        ],
      },
      {
        key: 'brute_force',
        name: 'Brute Force',
        steps: [
          { description: 'Thiết lập chính xác các vòng lặp lồng nhau để xét tất cả các subarray kích thước k', maxPoints: 1 },
          { description: 'Tính toán chính xác tích của mỗi subarray bằng cách nhân tất cả các phần tử', maxPoints: 1 },
          { description: 'Duy trì và cập nhật tích lớn nhất tìm được qua tất cả các subarray', maxPoints: 1 },
          { description: 'Xử lý các edge case, chẳng hạn khi độ dài array nhỏ hơn k', maxPoints: 1 },
          { description: 'Phân tích time complexity là O(n*k) và space complexity là O(1)', maxPoints: 1 },
        ],
      },
      {
        key: 'prefix_products',
        name: 'Prefix Products',
        steps: [
          { description: 'Tạo một array để lưu các prefix product', maxPoints: 1 },
          { description: 'Tính toán chính xác các prefix product cho toàn bộ array', maxPoints: 1 },
          { description: 'Sử dụng prefix product để tìm tích của bất kỳ subarray kích thước k nào trong thời gian O(1)', maxPoints: 2 },
          { description: 'Xử lý phù hợp các edge case bao gồm các số 0 trong array', maxPoints: 1 },
          { description: 'Phân tích time complexity là O(n) và space complexity là O(n)', maxPoints: 1 },
        ],
      },
      {
        key: 'two_pointer',
        name: 'Two-Pointer',
        steps: [
          { description: 'Cài đặt các con trỏ start và end rõ ràng để theo dõi ranh giới window', maxPoints: 1 },
          { description: 'Duy trì tích chính xác trong khi trượt window qua array', maxPoints: 1 },
          { description: 'Chỉ cập nhật tích lớn nhất khi kích thước window đạt k', maxPoints: 1 },
          { description: 'Loại bỏ chính xác đóng góp của các phần tử rời khỏi window', maxPoints: 1 },
          { description: 'Phân tích time complexity là O(n) và space complexity là O(1)', maxPoints: 1 },
        ],
      },
      {
        key: 'logarithm',
        name: 'Logarithm',
        steps: [
          { description: 'Chuyển đổi bài toán nhân thành phép cộng bằng logarithm để tránh tràn số (overflow)', maxPoints: 1 },
          { description: 'Duy trì chính xác tổng tích lũy của các logarithm cho window hiện tại', maxPoints: 1 },
          { description: 'Thêm phần tử mới và loại bỏ các phần tử rời khỏi window một cách chính xác', maxPoints: 1 },
          { description: 'Chuyển đổi ngược lại từ không gian logarithm để thu được kết quả cuối cùng', maxPoints: 1 },
          { description: 'Thảo luận về giới hạn độ chính xác của số thực dấu phẩy động (floating-point arithmetic)', maxPoints: 1 },
        ],
      },
    ],
  },
  question: L(
    'Đề bài (Tích lớn nhất): Cho một mảng arr và một số nguyên k. Tìm tích lớn nhất của k phần tử liên tiếp trong mảng.',
    'Dữ liệu vào: dòng 1 gồm hai số nguyên n và k; dòng 2 gồm n số nguyên arr[i].',
    'Dữ liệu ra: một số nguyên, là tích lớn nhất của k phần tử liên tiếp.',
    'Ràng buộc: 1 ≤ n ≤ 10^6, 1 ≤ k ≤ 8, 1 ≤ arr[i] ≤ 100. Độ phức tạp thời gian kỳ vọng O(n), không gian phụ trợ O(1).',
    'Ví dụ: dữ liệu vào "4 2" và "1 2 3 4" cho 12 (mảng con 3 4); dữ liệu vào "4 3" và "1 6 7 8" cho 336 (mảng con 6 7 8).',
  ),
  tests: [
    { caseKey: 'vd1', group: 'co_ban', input: '4 2\n1 2 3 4\n', expectedOutput: '12\n' },
    { caseKey: 'vd2', group: 'co_ban', input: '4 3\n1 6 7 8\n', expectedOutput: '336\n' },
    { caseKey: 'k_bang_1', group: 'bien', input: '3 1\n5 100 7\n', expectedOutput: '100\n' },
    { caseKey: 'n_bang_k', group: 'bien', input: '3 3\n2 3 4\n', expectedOutput: '24\n' },
    { caseKey: 'gia_tri_lon', group: 'bien', input: '8 8\n100 100 100 100 100 100 100 100\n', expectedOutput: '10000000000000000\n' },
  ],
  submissions: [
    {
      mssv: 'HS2410019', name: 'Vũ Ngọc Nam', label: 'Sliding Window đúng (nhân rồi chia)',
      expectQs: { approachKey: 'sliding_window', scoreHundredths: 700 },
      code: L(
        '#include <iostream>',
        '#include <vector>',
        'using namespace std;',
        '',
        'int main() {',
        '    int n, k;',
        '    cin >> n >> k;',
        '    vector<long long> arr(n);',
        '    for (int t = 0; t < n; t++) cin >> arr[t];',
        '',
        '    // Sliding window: cửa sổ [i, j] có tối đa k phần tử, tích của cửa sổ giữ trong prod.',
        '    long long prod = 1;  // tích của cửa sổ hiện tại',
        '    long long best = 0;  // tích lớn nhất của cửa sổ đủ k phần tử',
        '    int i = 0;           // ranh giới trái (start)',
        '    for (int j = 0; j < n; j++) {  // j là ranh giới phải (end)',
        '        prod *= arr[j];            // nhân phần tử mới vào tích',
        '        if (j - i + 1 > k) {       // window vượt k: giai đoạn trượt',
        '            prod /= arr[i];        // chia phần tử ngoài cùng bên trái',
        '            i++;',
        '        }',
        '        if (j - i + 1 == k && prod > best) best = prod;  // window đạt k: cập nhật max',
        '    }',
        '    cout << best << endl;          // trả về tích lớn nhất',
        '    return 0;',
        '}',
      ),
    },
    {
      mssv: 'HS2410020', name: 'Lê Hoàng Phúc', label: 'Brute Force đúng, có xử lý n < k và nêu độ phức tạp',
      expectQs: { approachKey: 'brute_force', scoreHundredths: 500 },
      code: L(
        '#include <iostream>',
        '#include <vector>',
        'using namespace std;',
        '',
        'int main() {',
        '    int n, k;',
        '    cin >> n >> k;',
        '    vector<long long> arr(n);',
        '    for (int t = 0; t < n; t++) cin >> arr[t];',
        '',
        '    // Trường hợp n < k: không có subarray kích thước k nào, trả về 0.',
        '    if (n < k) {',
        '        cout << 0 << endl;',
        '        return 0;',
        '    }',
        '',
        '    long long best = 0;',
        '    // Brute force: xét mọi subarray kích thước k, mỗi subarray nhân lại tất cả phần tử của nó.',
        '    for (int s = 0; s + k <= n; s++) {',
        '        long long prod = 1;',
        '        for (int t = s; t < s + k; t++) prod *= arr[t];',
        '        if (prod > best) best = prod;',
        '    }',
        '    cout << best << endl;',
        '    // Độ phức tạp: thời gian O(n*k), không gian phụ trợ O(1).',
        '    return 0;',
        '}',
      ),
    },
    {
      mssv: 'HS2410021', name: 'Phan Hoàng Cường', label: 'Sliding Window sai ca biên: vòng lặp bỏ phần tử cuối',
      expectQs: { approachKey: 'sliding_window', scoreHundredths: 550, scoreTolerance: 100 },
      code: L(
        '#include <iostream>',
        '#include <vector>',
        'using namespace std;',
        '',
        'int main() {',
        '    int n, k;',
        '    cin >> n >> k;',
        '    vector<long long> arr(n);',
        '    for (int t = 0; t < n; t++) cin >> arr[t];',
        '',
        '    long long prod = 1;',
        '    long long best = 0;',
        '    int i = 0;',
        '    for (int j = 0; j < n - 1; j++) {',
        '        prod *= arr[j];',
        '        if (j - i + 1 > k) {',
        '            prod /= arr[i];',
        '            i++;',
        '        }',
        '        if (j - i + 1 == k && prod > best) best = prod;',
        '    }',
        '    cout << best << endl;',
        '    return 0;',
        '}',
      ),
    },
    {
      mssv: 'HS2410018', name: 'Nguyễn Ngọc Bình', label: 'không biên dịch: thiếu dấu chấm phẩy sau cin >> n >> k',
      expectQs: { approachKey: null, scoreHundredths: 0 },
      code: L(
        '#include <iostream>',
        '#include <vector>',
        'using namespace std;',
        '',
        'int main() {',
        '    int n, k;',
        '    cin >> n >> k',
        '    vector<long long> arr(n);',
        '    for (int t = 0; t < n; t++) cin >> arr[t];',
        '    long long prod = 1;',
        '    long long best = 0;',
        '    int i = 0;',
        '    for (int j = 0; j < n; j++) {',
        '        prod *= arr[j];',
        '        if (j - i + 1 > k) {',
        '            prod /= arr[i];',
        '            i++;',
        '        }',
        '        if (j - i + 1 == k && prod > best) best = prod;',
        '    }',
        '    cout << best << endl;',
        '    return 0;',
        '}',
      ),
    },
  ],
};
