// Đáp án chuẩn của câu 03 (Tổng lớn nhất của subarray). Chữ ký khớp bài mẫu đúng: int maxSubarraySum(int[] arr).
// LỆCH CÓ CHỦ ĐÍCH khỏi quy tắc "bọc solution.txt": solution.txt dùng hai vòng lồng nhau, O(n²), trong khi đề đòi
// hướng O(n). Đáp án này dùng Kadane (cùng logic với correct_3) để ca lớn n = 10^5 sinh được đáp án trong giới hạn
// thời gian. Trên các ca nhỏ kết quả trùng solution.txt (solution.txt vét cạn mọi đoạn, Kadane cho cùng giá trị).
class Solution {
    int maxSubarraySum(int[] arr) {
        int sum = arr[0];
        int max = arr[0];
        for (int i = 1; i < arr.length; i++) {
            sum = Math.max(arr[i] + sum, arr[i]);
            max = Math.max(sum, max);
        }
        return max;
    }
}
