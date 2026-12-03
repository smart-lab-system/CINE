// Đáp án chuẩn của câu 12 (Chu trình trong đồ thị có hướng). Chữ ký trùng bài mẫu đúng: boolean isCyclic(ArrayList<ArrayList<Integer>> adj).
// Kahn O(V+E) (BFS theo bậc vào), giữ nguyên solution.txt: có chu trình khi số đỉnh xử lý khác V.
class Solution {
    public boolean isCyclic(ArrayList<ArrayList<Integer>> adj) {
        int V = adj.size();
        int[] inDegree = new int[V];
        for (int vertex = 0; vertex < V; vertex++) {
            for (int neighbor : adj.get(vertex)) {
                inDegree[neighbor]++;
            }
        }
        Queue<Integer> queue = new LinkedList<>();
        for (int vertex = 0; vertex < V; vertex++) {
            if (inDegree[vertex] == 0) {
                queue.offer(vertex);
            }
        }
        int processedCount = 0;
        while (!queue.isEmpty()) {
            int currentNode = queue.poll();
            processedCount++;
            for (int neighbor : adj.get(currentNode)) {
                inDegree[neighbor]--;
                if (inDegree[neighbor] == 0) {
                    queue.offer(neighbor);
                }
            }
        }
        return processedCount != V;
    }
}
