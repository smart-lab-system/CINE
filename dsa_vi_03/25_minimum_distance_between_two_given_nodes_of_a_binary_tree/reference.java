// Đáp án chuẩn của câu 25 (Khoảng cách ngắn nhất giữa hai node của cây nhị phân). Chữ ký trùng bài mẫu đúng: int findDist(Node root, int a, int b).
// Khoảng cách = dist(LCA, a) + dist(LCA, b). Tìm LCA bằng một lần duyệt sau; O(n).
// Không dùng solution.txt: đáp án của tác giả dùng bản đồ cha và vòng lặp phức tạp hơn, không cần thiết cho đề.
class GfG {
    int findDist(Node root, int a, int b) {
        Node lca = lca(root, a, b);
        return dist(lca, a) + dist(lca, b);
    }

    // LCA của a và b (node đầu tiên có một nhánh chứa a và nhánh kia chứa b).
    private Node lca(Node node, int a, int b) {
        if (node == null) return null;
        if (node.data == a || node.data == b) return node;
        Node l = lca(node.left, a, b);
        Node r = lca(node.right, a, b);
        if (l != null && r != null) return node;
        return l != null ? l : r;
    }

    // Số cạnh từ node tới khóa key trong cây con của node; -1 nếu không có.
    private int dist(Node node, int key) {
        if (node == null) return -1;
        if (node.data == key) return 0;
        int l = dist(node.left, key);
        if (l >= 0) return l + 1;
        int r = dist(node.right, key);
        return r >= 0 ? r + 1 : -1;
    }
}
