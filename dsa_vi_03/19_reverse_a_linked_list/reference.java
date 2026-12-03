// Đáp án chuẩn của câu 19 (Đảo ngược danh sách liên kết). Chữ ký trùng bài mẫu đúng: Node reverseList(Node head).
// Thân hàm giữ nguyên solution.txt (đảo lặp ba con trỏ); lớp Node lấy từ lớp phụ của bộ chạy. O(n).
class Solution {
    Node reverseList(Node head) {
        Node curr = head, prev = null, next;

        // Traverse all the nodes of Linked List
        while (curr != null) {
            // Store next
            next = curr.next;
            // Reverse current node's next pointer
            curr.next = prev;
            // Move pointers one position ahead
            prev = curr;
            curr = next;
        }

        // Return the head of reversed linked list
        return prev;
    }
}
