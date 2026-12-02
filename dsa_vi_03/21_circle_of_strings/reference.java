// Đáp án chuẩn của câu 21 (Vòng tròn các chuỗi). Chữ ký trùng bài mẫu đúng: public int isCircle(String arr[]), trả 1 hoặc 0.
// Mỗi chuỗi là một cạnh từ chữ cái đầu tới chữ cái cuối. Có vòng tròn khi: bậc vào = bậc ra ở mọi chữ cái, và mọi chữ cái
// có cạnh cùng thuộc một thành phần liên thông mạnh (DFS xuôi và ngược từ một đỉnh). O(n + 26²).
class Solution {
    public int isCircle(String arr[]) {
        int[] in = new int[26];
        int[] out = new int[26];
        boolean[] used = new boolean[26];
        List<List<Integer>> adj = new ArrayList<>();
        List<List<Integer>> radj = new ArrayList<>();
        for (int i = 0; i < 26; i++) {
            adj.add(new ArrayList<>());
            radj.add(new ArrayList<>());
        }
        for (String s : arr) {
            int a = s.charAt(0) - 'a';
            int b = s.charAt(s.length() - 1) - 'a';
            out[a]++;
            in[b]++;
            adj.get(a).add(b);
            radj.get(b).add(a);
            used[a] = true;
            used[b] = true;
        }
        int start = -1;
        for (int i = 0; i < 26; i++) {
            if (in[i] != out[i]) return 0;
            if (used[i] && start < 0) start = i;
        }
        if (start < 0) return 0;
        boolean[] fwd = reach(adj, start);
        boolean[] bwd = reach(radj, start);
        for (int i = 0; i < 26; i++) {
            if (used[i] && (!fwd[i] || !bwd[i])) return 0;
        }
        return 1;
    }

    private static boolean[] reach(List<List<Integer>> g, int start) {
        boolean[] seen = new boolean[26];
        Deque<Integer> stack = new ArrayDeque<>();
        seen[start] = true;
        stack.push(start);
        while (!stack.isEmpty()) {
            int u = stack.pop();
            for (int v : g.get(u)) {
                if (!seen[v]) {
                    seen[v] = true;
                    stack.push(v);
                }
            }
        }
        return seen;
    }
}
