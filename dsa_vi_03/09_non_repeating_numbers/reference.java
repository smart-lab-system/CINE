// Đáp án chuẩn của câu 09 (Hai số không lặp). Chữ ký trùng bài mẫu đúng: List<Integer> singleNumber(int[] arr). O(n), giữ nguyên solution.txt.
class Solution {
    public List<Integer> singleNumber(int[] arr) {
        int diff = 0;
        for (int num : arr) {
            diff ^= num;
        }
        diff &= -diff;
        int num1 = 0, num2 = 0;
        for (int num : arr) {
            if ((num & diff) == 0) {
                num1 ^= num;
            } else {
                num2 ^= num;
            }
        }
        List<Integer> result = new ArrayList<>();
        if (num1 < num2) {
            result.add(num1);
            result.add(num2);
        } else {
            result.add(num2);
            result.add(num1);
        }
        return result;
    }
}
