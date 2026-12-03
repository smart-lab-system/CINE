import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import javax.tools.*;

/**
 * Test thuần Java cho CineHarness: biên dịch mã bài giả vào thư mục tạm rồi gọi CineHarness.run (không gọi
 * System.exit). Chạy: java -ea -cp <thư mục biên dịch harness> CineHarnessTest
 */
public final class CineHarnessTest {
    static int checks = 0;
    static int failures = 0;

    static final class Result {
        final int code;
        final String out;
        final String err;

        Result(int code, String out, String err) {
            this.code = code;
            this.out = out;
            this.err = err;
        }
    }

    static Result runOn(Map<String, String> files, String method, String stdin) throws IOException {
        Path dir = Files.createTempDirectory("cine-harness-test");
        List<String> srcs = new ArrayList<>();
        for (Map.Entry<String, String> e : files.entrySet()) {
            Path f = dir.resolve(e.getKey());
            Files.writeString(f, e.getValue(), StandardCharsets.UTF_8);
            srcs.add(f.toString());
        }
        JavaCompiler jc = ToolProvider.getSystemJavaCompiler();
        List<String> opts = new ArrayList<>(List.of("--release", "17", "-proc:none", "-encoding", "UTF-8", "-cp",
                System.getProperty("java.class.path"), "-d", dir.toString()));
        opts.addAll(srcs);
        ByteArrayOutputStream cerr = new ByteArrayOutputStream();
        int rc = jc.run(null, null, new PrintStream(cerr), opts.toArray(new String[0]));
        if (rc != 0) throw new IllegalStateException("mã test không biên dịch được: " + cerr);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ByteArrayOutputStream err = new ByteArrayOutputStream();
        int code = CineHarness.run(new String[] { dir.toString(), method },
                new ByteArrayInputStream(stdin.getBytes(StandardCharsets.UTF_8)),
                new PrintStream(out, true, StandardCharsets.UTF_8), new PrintStream(err, true, StandardCharsets.UTF_8));
        return new Result(code, out.toString(StandardCharsets.UTF_8), err.toString(StandardCharsets.UTF_8));
    }

    static Map<String, String> one(String src) {
        return Map.of("Solution.java", src);
    }

    static void check(String name, boolean ok, String detail) {
        checks++;
        if (!ok) {
            failures++;
            System.out.println("FAIL " + name + " - " + detail);
        }
    }

    static void expectOut(String name, Map<String, String> files, String method, String stdin, String wantOut) throws IOException {
        Result r = runOn(files, method, stdin);
        check(name, r.code == 0 && r.out.equals(wantOut + "\n"),
                "code=" + r.code + " out=" + r.out.trim() + " err=" + r.err.trim() + " (muốn " + wantOut + ")");
    }

    static void expectCode(String name, Map<String, String> files, String method, String stdin, int wantCode) throws IOException {
        Result r = runOn(files, method, stdin);
        check(name, r.code == wantCode, "code=" + r.code + " (muốn " + wantCode + ") err=" + r.err.trim());
    }

    public static void main(String[] args) throws Exception {
        // 1. Danh sách liên kết: đảo ngược, kiểu Node (field next).
        expectOut("reverseList {list}", one(
                "class Solution { static Node reverseList(Node head) { Node prev = null; Node cur = head;"
                        + " while (cur != null) { Node nx = cur.next; cur.next = prev; prev = cur; cur = nx; } return prev; } }"),
                "reverseList", "[{\"list\":[1,2,3]}]", "{\"list\":[3,2,1]}");

        // 2. Mảng int và kết quả mảng.
        expectOut("twoSum mảng", one(
                "class Solution { static int[] twoSum(int[] nums, int target) { for (int i = 0; i < nums.length; i++)"
                        + " for (int j = i + 1; j < nums.length; j++) if (nums[i] + nums[j] == target) return new int[]{i, j};"
                        + " return new int[]{-1, -1}; } }"),
                "twoSum", "[[2,7,11,15],9]", "[0,1]");

        // 3. Cây: hàm không tĩnh cần hàm dựng không tham số; null làm đối số Node.
        expectOut("isBST cây không tĩnh", one(
                "class Solution { boolean isBST(Node root) { return root != null && root.left != null && root.right != null"
                        + " && root.left.data < root.data && root.right.data > root.data; } }"),
                "isBST", "[{\"tree\":[2,1,3]}]", "true");
        expectOut("id nhận null cho Node", one("class Solution { static Node id(Node n) { return n; } }"),
                "id", "[null]", "null");

        // 4. Dạng sinh gen: cùng seed cho cùng mảng; n vượt trần thoát 87.
        String genSrc = "class Solution { static int[] id(int[] a) { return a; } }";
        Result g1 = runOn(one(genSrc), "id", "[{\"gen\":\"int_array\",\"n\":5,\"lo\":1,\"hi\":9,\"seed\":7}]");
        Result g2 = runOn(one(genSrc), "id", "[{\"gen\":\"int_array\",\"n\":5,\"lo\":1,\"hi\":9,\"seed\":7}]");
        check("gen cùng seed cho cùng mảng", g1.code == 0 && g1.out.equals(g2.out), "g1=" + g1.out.trim() + " g2=" + g2.out.trim());
        // Trần gen = 10^6 (ràng buộc lớn nhất của đề DSA, spec C mục 5.2 đã nâng): n = 10^6 phải chạy được.
        Result gBig = runOn(one(genSrc), "id", "[{\"gen\":\"int_array\",\"n\":1000000,\"lo\":1,\"hi\":9,\"seed\":7}]");
        check("gen n = 10^6 chạy được", gBig.code == 0, "code=" + gBig.code + " err=" + gBig.err.trim());
        expectCode("gen n vượt trần 10^6 thoát 87", one(genSrc), "id",
                "[{\"gen\":\"int_array\",\"n\":1000001,\"lo\":1,\"hi\":9,\"seed\":7}]", 87);

        // 5. double: 2.5 giữ nguyên; số nguyên JSON cho tham số double in thành 3.0.
        expectOut("double 2.5", one("class Solution { static double id(double x) { return x; } }"), "id", "[2.5]", "2.5");
        expectOut("double từ số nguyên in 3.0", one("class Solution { static double id(double x) { return x; } }"), "id", "[3]", "3.0");

        // 6. Hai ứng viên cùng tên và số đối số trong hai lớp: lỗi của bài, thoát 88.
        expectCode("hai ứng viên cùng tên thoát 88", Map.of("Solution.java",
                "class A { static int f(int x) { return x; } } class B { static int f(int y) { return y; } }"), "f", "[1]", 88);

        // 7. Không có phương thức: lỗi của bài, thoát 88.
        expectCode("thiếu phương thức thoát 88", one("class Solution { static int f(int x) { return x; } }"), "g", "[1]", 88);

        // 8. Đệ quy vô hạn: tràn ngăn xếp, thoát 86.
        expectCode("đệ quy vô hạn thoát 86", one("class Solution { static int f(int n) { return f(n + 1) + 1; } }"), "f", "[0]", 86);

        // 9. Ngoại lệ chưa bắt của bài: thoát 1, stderr có tên lớp ngoại lệ.
        Result ex = runOn(one("class Solution { static int f(int x) { return 1 / x; } }"), "f", "[0]");
        check("ArithmeticException thoát 1 có tên lớp", ex.code == 1 && ex.err.contains("ArithmeticException"),
                "code=" + ex.code + " err=" + ex.err.trim());

        // 10. Lớp của bài tự khai Node (kiểu GFG, không có left/right): dùng được, không bị lớp phụ che.
        expectOut("Node của bài thắng lớp phụ", Map.of("Solution.java",
                "class Node { int data; Node next; Node(int d) { data = d; } }"
                        + " class Solution { static int len(Node h) { int n = 0; while (h != null) { n++; h = h.next; } return n; } }"),
                "len", "[{\"list\":[1,2]}]", "2");

        // 11. Kiểu không hỗ trợ (Map): gói test hỏng, thoát 87.
        expectCode("Map không hỗ trợ thoát 87", one("class Solution { static int f(java.util.Map<String,Integer> m) { return 0; } }"),
                "f", "[{}]", 87);

        // 12. JSON hỏng: thoát 87.
        expectCode("JSON hỏng thoát 87", one("class Solution { static int f(int x) { return x; } }"), "f", "[1,", 87);

        // 13. Phương thức void: không hỗ trợ, thoát 87.
        expectCode("void không hỗ trợ thoát 87", one("class Solution { static void f(int x) { } }"), "f", "[1]", 87);

        System.out.println("CineHarnessTest: " + (checks - failures) + "/" + checks + " ca đạt");
        if (failures > 0) System.exit(1);
    }
}
