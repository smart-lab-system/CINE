// Đáp án chuẩn của câu 08 (Phần tử bị thiếu). Chữ ký trùng bài mẫu đúng: int missingNumber(int arr[]). XOR O(n), giữ nguyên solution.txt.
class Solution {
    int missingNumber(int arr[]) {
        int xor1 = 0, xor2 = 0;
        int n = arr.length + 1;
        for (int i = 0; i < n - 1; i++) {
            xor2 ^= arr[i];
        }
        for (int i = 1; i <= n; i++) {
            xor1 ^= i;
        }
        return xor1 ^ xor2;
    }
}
