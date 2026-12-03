// Đáp án chuẩn của câu 23 (Loại phụ âm khỏi chuỗi). Chữ ký trùng bài mẫu đúng: public String removeConsonants(String s).
// Theo đúng đề: giữ nguyên thứ tự nguyên âm, trả "No Vowel" nếu không có nguyên âm nào. O(|S|).
// Không dùng solution.txt: hàm của tác giả đặt tên remConsonants và không trả "No Vowel", nên không khớp đề.
class Solution {
    public String removeConsonants(String s) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if ("aeiouAEIOU".indexOf(ch) >= 0) {
                sb.append(ch);
            }
        }
        return sb.length() == 0 ? "No Vowel" : sb.toString();
    }
}
