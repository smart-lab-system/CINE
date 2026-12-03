// Đáp án chuẩn của câu 13 (Cell có trọng số lớn nhất). Chữ ký trùng bài mẫu đúng: int maxWeightCell(int[] exits). O(n), giữ nguyên solution.txt.
// Hòa thì lấy chỉ số lớn nhất (điều kiện >= trong vòng lặp cuối).
class Solution {
    public int maxWeightCell(int[] exits) {
        int n = exits.length;
        long weight[] = new long[n];
        for (int i = 0; i < n; i++) {
            if (exits[i] != -1) {
                weight[exits[i]] += i;
            }
        }
        long ans[] = {-1, -1};
        for (int i = 0; i < n; i++) {
            if (weight[i] >= ans[0]) ans = new long[] {weight[i], i};
        }
        return (int) ans[1];
    }
}
