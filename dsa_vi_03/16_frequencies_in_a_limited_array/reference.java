// Đáp án chuẩn của câu 16 (Tần suất trong mảng giới hạn). Chữ ký trùng bài mẫu đúng: public List<Integer> frequencyCount(int[] arr).
// Đáp án của tác giả (solution.txt) sửa mảng tại chỗ với chữ ký (arr, N, P), không khớp bộ chạy gọi hàm theo tên và số tham số.
// Đáp án này giữ đúng ý nghĩa: result[i] là số lần xuất hiện của i+1 (1-based). Dùng mảng đếm, O(n).
class Solution {
    public List<Integer> frequencyCount(int[] arr) {
        int n = arr.length;
        int[] cnt = new int[n + 1];
        for (int x : arr) {
            cnt[x]++;
        }
        List<Integer> res = new ArrayList<>(n);
        for (int i = 1; i <= n; i++) {
            res.add(cnt[i]);
        }
        return res;
    }
}
