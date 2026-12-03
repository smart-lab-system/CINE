// Đáp án chuẩn của câu 01 (Tích lớn nhất). Chữ ký khớp các bài mẫu đúng correct_*: findMaxProduct(int[] arr, int k).
// Thân là mã của solution.txt (cửa sổ trượt bằng phép chia tích), được BỌC để khớp chữ ký; không viết lại thuật toán.
// Đề ràng buộc mọi phần tử từ 1 đến 100 nên phép chia không gặp số 0.
class Solution {
    public static int findMaxProduct(int[] arr, int k) {
        return findMaxProductRef(arr, arr.length, k);
    }

    static int findMaxProductRef(int arr[], int n, int k) {
        int MaxProduct = 1;
        for (int i = 0; i < k; i++)
            MaxProduct *= arr[i];

        int prev_product = MaxProduct;

        for (int i = 1; i <= n - k; i++) {
            int curr_product = (prev_product / arr[i - 1]) * arr[i + k - 1];
            MaxProduct = Math.max(MaxProduct, curr_product);
            prev_product = curr_product;
        }

        return MaxProduct;
    }
}
