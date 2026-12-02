// Đáp án chuẩn của câu 04 (Nước đọng). Chữ ký trùng bài mẫu đúng: maxWater(int[] arr), O(n) với hai mảng left/right.
// Thân giữ nguyên solution.txt (không cần bọc vì chữ ký đã khớp).
class Solution {
    static int maxWater(int[] arr) {
        int n = arr.length;
        int[] left = new int[n];
        int[] right = new int[n];
        int res = 0;
        left[0] = arr[0];
        for (int i = 1; i < n; i++)
            left[i] = Math.max(left[i - 1], arr[i]);
        right[n - 1] = arr[n - 1];
        for (int i = n - 2; i >= 0; i--)
            right[i] = Math.max(right[i + 1], arr[i]);
        for (int i = 1; i < n - 1; i++) {
            int minOf2 = Math.min(left[i - 1], right[i + 1]);
            if (minOf2 > arr[i]) {
                res += minOf2 - arr[i];
            }
        }
        return res;
    }
}
