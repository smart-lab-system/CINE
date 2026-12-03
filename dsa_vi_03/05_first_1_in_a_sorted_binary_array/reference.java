// Đáp án chuẩn của câu 05 (Số 1 đầu tiên trong mảng nhị phân đã sắp xếp). Chữ ký trùng solution.txt: long firstIndex(int arr[]).
// Tìm nhị phân O(log n), giữ nguyên solution.txt.
class Solution {
    public long firstIndex(int arr[]) {
        int low = 0;
        int high = arr.length - 1;
        while (low <= high) {
            int mid = low + ((high - low) >> 1);
            if (arr[mid] == 1) high = mid - 1;
            else low = mid + 1;
        }
        if (low == arr.length) return -1;
        return low;
    }
}
