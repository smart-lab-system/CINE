// Đáp án chuẩn của câu 17 (Subarray dài nhất có tổng k). Chữ ký trùng bài mẫu đúng: static int longestSubarray(int[] arr, int k).
// Prefix sum + HashMap (lưu lần xuất hiện đầu tiên), giữ nguyên solution.txt. O(n).
import java.util.HashMap;
import java.util.Map;

class Solution {

    // Function to find longest sub-array having sum k
    static int longestSubarray(int[] arr, int k) {
        Map<Integer, Integer> mp = new HashMap<>();
        int res = 0;
        int prefSum = 0;

        for (int i = 0; i < arr.length; ++i) {
            prefSum += arr[i];

            // Check if the entire prefix sums to k
            if (prefSum == k)
                res = i + 1;

            // If prefixSum - k exists in the map then there exist such
            // subarray from (index of previous prefix + 1) to i.
            else if (mp.containsKey(prefSum - k))
                res = Math.max(res, i - mp.get(prefSum - k));

            // Store only first occurrence index of prefSum
            if (!mp.containsKey(prefSum))
                mp.put(prefSum, i);
        }

        return res;
    }
}
