// Đáp án chuẩn của câu 10 (Số Fibonacci thứ n). Chữ ký trùng bài mẫu đúng: int nthFibonacci(int n). Đề ràng buộc n nhỏ (0..30),
// nên đệ quy đúng là đủ; giữ nguyên solution.txt.
class Solution {
    public int nthFibonacci(int n) {
        return fib(n);
    }

    public static int fib(int n) {
        if (n <= 1) {
            return n;
        }
        return fib(n - 1) + fib(n - 2);
    }
}
