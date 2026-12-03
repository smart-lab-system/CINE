// Đáp án chuẩn của câu 02 (Chỉ số '1' cuối cùng). Chữ ký khớp các bài mẫu đúng: int lastIndex(String s).
// Thân là mã của solution.txt, chỉ đổi "public class Solution" thành lớp của bài; thuật toán giữ nguyên.
class Solution {
    public int lastIndex(String s) {
        boolean flag = false;
        int n = s.length();
        for (int i = n - 1; i >= 0; i--) {
            if (s.charAt(i) == '1') {
                flag = true;
                return i;
            }
        }
        if (!flag) {
            return -1;
        }
        return -1;
    }
}
