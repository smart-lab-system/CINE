/**
 * Lớp phụ của bộ chạy: kiểu nút quy ước GFG (data, next, left, right). Bài có thể tự khai lớp cùng tên; khi đó
 * lớp của bài thắng (bộ chạy tìm lớp theo thư mục của bài trước classpath).
 */
public class Node {
    public int data;
    public Node next;
    public Node left;
    public Node right;

    public Node(int d) {
        data = d;
        next = null;
    }
}
