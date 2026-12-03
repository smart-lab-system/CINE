// Đáp án chuẩn của câu 07 (Trung vị của hai mảng đã sắp xếp). Chữ ký trùng bài mẫu đúng: double medianOf2(int a[], int b[]).
// Giữ solution.txt (gộp rồi sắp xếp), SỬA MỘT CHỖ: (arr[mid] + arr[mid-1]) / 2.0 tràn int khi giá trị gần 10^9
// (đề cho phép đến 10^9), nên đổi sang cộng dạng double. Mọi thứ khác giữ nguyên.
class Solution {
    public double medianOf2(int a[], int b[]) {
        int[] arr = new int[a.length + b.length];
        int k = 0;
        for (int i = 0; i < a.length; i++) {
            arr[k] = a[i];
            k++;
        }
        for (int j = 0; j < b.length; j++) {
            arr[k] = b[j];
            k++;
        }
        Arrays.sort(arr);
        int mid = arr.length / 2;
        int n = arr.length;
        if (n % 2 == 0) {
            double median = ((double) arr[mid] + (double) arr[mid - 1]) / 2.0;
            return median;
        }
        double median = arr[mid];
        return median;
    }
}
