import java.io.*;
import java.lang.reflect.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.stream.*;

/**
 * Bộ chạy gọi hàm dùng chung cho bài Java (spec C, mục 5.2). Không có main của bài: bộ chạy tìm phương thức theo
 * tên và số đối số trong mọi lớp cấp cao nhất của bài, nạp đối số từ một dòng JSON trên stdin, và in kết quả JSON
 * chuẩn tắc (một dòng).
 *
 * Dùng: java -cp /work:/opt/cine CineHarness <thư mục lớp của bài> <tên phương thức> [--lines] < args.json
 *
 * Mã thoát: 0 thành công; 1 ngoại lệ chưa bắt của bài; 86 tràn ngăn xếp; 87 lỗi của bộ chạy hoặc gói test; 88 lỗi
 * hình dạng của bài (không có hoặc có nhiều ứng viên, không có hàm dựng, trường không nhận ra).
 */
public final class CineHarness {
    static final int EXIT_RECURSION = 86;
    static final int EXIT_HARNESS = 87;
    static final int EXIT_SHAPE = 88;
    static final int MAX_NODES = 1_000_000;
    static final int MAX_GEN_N = 1_000_000; // ràng buộc lớn nhất của đề DSA (10^6); spec C mục 5.2 ghi 300 000 trước khi có đề này
    static final long STACK_BYTES = 512L << 20;

    /** Lỗi của bộ chạy hoặc của gói test: lỗi hệ thống. */
    @SuppressWarnings("serial")
    static final class HarnessError extends RuntimeException {
        HarnessError(String m) {
            super(m);
        }
    }

    /** Lỗi hình dạng của bài: không tìm được hoặc không dựng được thứ bài cần. */
    @SuppressWarnings("serial")
    static final class ShapeError extends RuntimeException {
        ShapeError(String m) {
            super(m);
        }
    }

    /** Kết thúc có mã thoát xác định (ngoại lệ của bài, tràn ngăn xếp). */
    @SuppressWarnings("serial")
    static final class Exit extends RuntimeException {
        final int code;

        Exit(int code, String m) {
            super(m);
            this.code = code;
        }
    }

    public static void main(String[] args) {
        int code = run(args, System.in, System.out, System.err);
        System.out.flush();
        System.err.flush();
        System.exit(code);
    }

    /** Lõi, không gọi System.exit, để test gọi trực tiếp. */
    static int run(String[] args, InputStream in, PrintStream out, PrintStream err) {
        try {
            if (args.length < 2) throw new HarnessError("cần: <thư mục lớp> <tên phương thức> [--lines]");
            boolean lines = args.length > 2 && "--lines".equals(args[2]);
            Object parsed = Json.parse(new String(in.readAllBytes(), StandardCharsets.UTF_8));
            if (!(parsed instanceof List)) throw new HarnessError("stdin phải là mảng đối số JSON");
            String text = execute(Paths.get(args[0]), args[1], lines, (List<?>) parsed);
            out.print(text);
            out.flush();
            return 0;
        } catch (Exit e) {
            err.println("CINE_EXIT: " + e.getMessage());
            return e.code;
        } catch (HarnessError e) {
            err.println("CINE_HARNESS: " + e.getMessage());
            return EXIT_HARNESS;
        } catch (ShapeError e) {
            err.println("CINE_SHAPE: " + e.getMessage());
            return EXIT_SHAPE;
        } catch (IOException | InterruptedException e) {
            err.println("CINE_HARNESS: " + e);
            return EXIT_HARNESS;
        } catch (StackOverflowError e) {
            err.println("CINE_EXIT: tràn ngăn xếp");
            return EXIT_RECURSION;
        }
    }

    static String execute(Path dir, String method, boolean lines, List<?> argsJson) throws IOException, InterruptedException {
        Scan scan = scan(dir);
        BotLoader loader = new BotLoader(dir, scan.all, CineHarness.class.getClassLoader());
        List<Method> cands = new ArrayList<>();
        for (String cn : scan.topLevel) {
            Class<?> c;
            try {
                c = loader.loadClass(cn);
            } catch (ClassNotFoundException | LinkageError e) {
                throw new ShapeError("không nạp được lớp " + cn + ": " + e);
            }
            for (Method m : c.getDeclaredMethods()) {
                if (m.getName().equals(method) && m.getParameterCount() == argsJson.size()
                        && !m.isSynthetic() && !m.isBridge()) {
                    cands.add(m);
                }
            }
        }
        if (cands.isEmpty()) throw new ShapeError("không có phương thức " + method + " với " + argsJson.size() + " đối số");
        if (cands.size() > 1) {
            throw new ShapeError("có " + cands.size() + " phương thức " + method + " cùng số đối số — không xác định được");
        }
        Method found = cands.get(0);
        if (found.getReturnType() == void.class) throw new HarnessError("phương thức void không hỗ trợ");
        found.setAccessible(true);

        final Object instance;
        if (Modifier.isStatic(found.getModifiers())) {
            instance = null;
        } else {
            try {
                Constructor<?> k = found.getDeclaringClass().getDeclaredConstructor();
                k.setAccessible(true);
                instance = k.newInstance();
            } catch (NoSuchMethodException e) {
                throw new ShapeError("lớp " + found.getDeclaringClass().getName() + " không có hàm dựng không tham số");
            } catch (ReflectiveOperationException e) {
                throw new ShapeError("không tạo được thể hiện của " + found.getDeclaringClass().getName() + ": " + e);
            }
        }

        Class<?>[] pc = found.getParameterTypes();
        Type[] pg = found.getGenericParameterTypes();
        final Object[] callArgs = new Object[pc.length];
        for (int i = 0; i < pc.length; i++) {
            callArgs[i] = toJava(argsJson.get(i), pc[i], pg[i]);
        }

        final Object[] box = new Object[2];
        Thread worker = new Thread(null, () -> {
            try {
                box[0] = found.invoke(instance, callArgs);
            } catch (InvocationTargetException e) {
                box[1] = e.getCause();
            } catch (Throwable e) {
                box[1] = e;
            }
        }, "cine-run", STACK_BYTES);
        worker.start();
        worker.join();
        if (box[1] != null) {
            Throwable c = (Throwable) box[1];
            if (c instanceof StackOverflowError) throw new Exit(EXIT_RECURSION, "tràn ngăn xếp");
            throw new Exit(1, "ngoại lệ của bài: " + c.getClass().getName()
                    + (c.getMessage() != null ? ": " + c.getMessage() : ""));
        }
        Object result = box[0];
        if (lines && result instanceof Collection) {
            StringBuilder b = new StringBuilder();
            for (Object o : (Collection<?>) result) b.append(toJson(o)).append('\n');
            return b.toString();
        }
        return toJson(result) + "\n";
    }

    // ----- Quét lớp của bài và nạp lớp (lớp của bài thắng lớp phụ trùng tên) -----

    static final class Scan {
        final Set<String> all = new HashSet<>();
        final List<String> topLevel = new ArrayList<>();
    }

    static Scan scan(Path dir) throws IOException {
        Scan s = new Scan();
        List<Path> files;
        try (Stream<Path> st = Files.walk(dir)) {
            files = st.filter(p -> Files.isRegularFile(p) && p.toString().endsWith(".class")).collect(Collectors.toList());
        }
        for (Path p : files) {
            String rel = dir.relativize(p).toString().replace(File.separatorChar, '/');
            String name = rel.substring(0, rel.length() - ".class".length()).replace('/', '.');
            s.all.add(name);
            if (name.indexOf('$') < 0) s.topLevel.add(name);
        }
        Collections.sort(s.topLevel);
        return s;
    }

    /** Nạp lớp của bài TRƯỚC classpath: lớp `Node` của bài không bị lớp phụ che. Lớp khác đi theo cha. */
    static final class BotLoader extends ClassLoader {
        private final Path dir;
        private final Set<String> own;

        BotLoader(Path dir, Set<String> own, ClassLoader parent) {
            super(parent);
            this.dir = dir;
            this.own = own;
        }

        @Override
        protected Class<?> loadClass(String name, boolean resolve) throws ClassNotFoundException {
            synchronized (getClassLoadingLock(name)) {
                Class<?> c = findLoadedClass(name);
                if (c == null && own.contains(name)) c = findClass(name);
                if (c == null) return super.loadClass(name, resolve);
                if (resolve) resolveClass(c);
                return c;
            }
        }

        @Override
        protected Class<?> findClass(String name) throws ClassNotFoundException {
            Path f = dir.resolve(name.replace('.', '/') + ".class");
            try {
                byte[] b = Files.readAllBytes(f);
                return defineClass(name, b, 0, b.length);
            } catch (IOException e) {
                throw new ClassNotFoundException(name, e);
            }
        }
    }

    // ----- Đối số JSON -> kiểu Java -----

    static Object toJava(Object v, Class<?> cls, Type gen) {
        if (v == null) {
            if (cls.isPrimitive()) throw new HarnessError("null cho kiểu nguyên thủy " + cls.getName());
            return null;
        }
        if (cls == int.class || cls == Integer.class) return asInt(v, cls);
        if (cls == long.class || cls == Long.class) return asLong(v, cls);
        if (cls == double.class || cls == Double.class) {
            if (v instanceof Long) return ((Long) v).doubleValue();
            if (v instanceof Double) return v;
            throw mismatch(v, cls);
        }
        if (cls == boolean.class || cls == Boolean.class) {
            if (v instanceof Boolean) return v;
            throw mismatch(v, cls);
        }
        if (cls == char.class || cls == Character.class) {
            if (v instanceof String && ((String) v).length() == 1) return ((String) v).charAt(0);
            throw mismatch(v, cls);
        }
        if (cls == String.class) {
            if (v instanceof String) return v;
            throw mismatch(v, cls);
        }
        if (cls.isArray()) {
            Class<?> comp = cls.getComponentType();
            Type compGen = gen instanceof GenericArrayType ? ((GenericArrayType) gen).getGenericComponentType() : comp;
            if (v instanceof Map && ((Map<?, ?>) v).containsKey("gen")) return generate(castMap(v), comp);
            if (!(v instanceof List)) throw mismatch(v, cls);
            List<?> xs = (List<?>) v;
            Object arr = Array.newInstance(comp, xs.size());
            for (int k = 0; k < xs.size(); k++) Array.set(arr, k, toJava(xs.get(k), comp, compGen));
            return arr;
        }
        if (cls == List.class || cls == ArrayList.class || cls == Collection.class) {
            if (!(gen instanceof ParameterizedType)) throw new HarnessError("thiếu kiểu phần tử của List");
            Type elemGen = ((ParameterizedType) gen).getActualTypeArguments()[0];
            Class<?> elem = rawOf(elemGen);
            if (v instanceof Map && ((Map<?, ?>) v).containsKey("gen")) {
                int[] ints = generateInts(castMap(v));
                List<Object> out = new ArrayList<>();
                for (int x : ints) out.add(toJava((long) x, elem, elemGen));
                return out;
            }
            if (!(v instanceof List)) throw mismatch(v, cls);
            List<Object> out = new ArrayList<>();
            for (Object x : (List<?>) v) out.add(toJava(x, elem, elemGen));
            return out;
        }
        if (v instanceof Map) {
            Map<?, ?> m = (Map<?, ?>) v;
            if (m.containsKey("list")) return buildList(m.get("list"), cls);
            if (m.containsKey("tree")) return buildTree(m.get("tree"), cls);
            throw new HarnessError("đối tượng đối số không có khoá list, tree hay gen");
        }
        throw mismatch(v, cls);
    }

    static Map<?, ?> castMap(Object v) {
        return (Map<?, ?>) v;
    }

    static Class<?> rawOf(Type t) {
        if (t instanceof Class) return (Class<?>) t;
        if (t instanceof ParameterizedType) return (Class<?>) ((ParameterizedType) t).getRawType();
        throw new HarnessError("không xác định được kiểu thô của " + t);
    }

    static int[] generateInts(Map<?, ?> m) {
        Object kind = m.get("gen");
        if (!"int_array".equals(kind) && !"int_array_sorted".equals(kind)) {
            throw new HarnessError("bộ sinh không hỗ trợ: " + kind);
        }
        long n = asLong(m.get("n"), int.class);
        if (n < 0 || n > MAX_GEN_N) throw new HarnessError("n = " + n + " vượt trần " + MAX_GEN_N);
        long lo = asLong(m.get("lo"), int.class);
        long hi = asLong(m.get("hi"), int.class);
        long seed = asLong(m.get("seed"), int.class);
        if (lo > hi) throw new HarnessError("lo lớn hơn hi");
        long range = hi - lo + 1;
        if (range > Integer.MAX_VALUE) throw new HarnessError("khoảng giá trị quá rộng");
        Random rnd = new Random(seed);
        int[] out = new int[(int) n];
        for (int k = 0; k < out.length; k++) out[k] = (int) (lo + rnd.nextInt((int) range));
        if ("int_array_sorted".equals(kind)) Arrays.sort(out);
        return out;
    }

    static Object generate(Map<?, ?> m, Class<?> comp) {
        int[] ints = generateInts(m);
        if (comp == int.class) return ints;
        if (comp == Integer.class) {
            Integer[] boxed = new Integer[ints.length];
            for (int k = 0; k < ints.length; k++) boxed[k] = ints[k];
            return boxed;
        }
        throw new HarnessError("gen chỉ sinh được mảng int");
    }

    static Object buildList(Object seq, Class<?> cls) {
        if (!(seq instanceof List)) throw new HarnessError("list phải là mảng");
        List<?> xs = (List<?>) seq;
        if (xs.size() > MAX_NODES) throw new HarnessError("danh sách vượt trần " + MAX_NODES + " nút");
        Object head = null;
        for (int k = xs.size() - 1; k >= 0; k--) {
            Object node = newNode(cls, asInt(xs.get(k), cls));
            setField(node, "next", head);
            head = node;
        }
        return head;
    }

    static Object buildTree(Object seq, Class<?> cls) {
        if (!(seq instanceof List)) throw new HarnessError("tree phải là mảng");
        List<?> xs = (List<?>) seq;
        if (xs.isEmpty() || xs.get(0) == null) return null;
        int created = 0;
        Object root = newNode(cls, asInt(xs.get(0), cls));
        created++;
        Deque<Object> queue = new ArrayDeque<>();
        queue.add(root);
        int idx = 1;
        while (!queue.isEmpty() && idx < xs.size()) {
            Object node = queue.poll();
            Object lv = xs.get(idx++);
            if (lv != null) {
                if (++created > MAX_NODES) throw new HarnessError("cây vượt trần " + MAX_NODES + " nút");
                Object l = newNode(cls, asInt(lv, cls));
                setField(node, "left", l);
                queue.add(l);
            }
            if (idx < xs.size()) {
                Object rv = xs.get(idx++);
                if (rv != null) {
                    if (++created > MAX_NODES) throw new HarnessError("cây vượt trần " + MAX_NODES + " nút");
                    Object r = newNode(cls, asInt(rv, cls));
                    setField(node, "right", r);
                    queue.add(r);
                }
            }
        }
        return root;
    }

    static Object newNode(Class<?> cls, int value) {
        try {
            Constructor<?> k = cls.getDeclaredConstructor(int.class);
            k.setAccessible(true);
            Object node = k.newInstance(value);
            // Trường giá trị của lớp: `data` (GFG) hoặc `val` (LeetCode). Hàm dựng đã đặt giá trị; giữ nguyên.
            return node;
        } catch (NoSuchMethodException e) {
            throw new ShapeError("lớp " + cls.getName() + " không có hàm dựng nhận int");
        } catch (ReflectiveOperationException e) {
            throw new ShapeError("không dựng được " + cls.getName() + ": " + e);
        }
    }

    static Field findField(Class<?> cls, String name) {
        for (Class<?> c = cls; c != null; c = c.getSuperclass()) {
            try {
                Field f = c.getDeclaredField(name);
                f.setAccessible(true);
                return f;
            } catch (NoSuchFieldException ignored) {
                // thử lớp cha
            }
        }
        return null;
    }

    static void setField(Object node, String name, Object value) {
        Field f = findField(node.getClass(), name);
        if (f == null) throw new ShapeError("lớp " + node.getClass().getName() + " không có trường " + name);
        try {
            f.set(node, value);
        } catch (IllegalAccessException e) {
            throw new ShapeError("không ghi được trường " + name + " của " + node.getClass().getName());
        }
    }

    // ----- Kết quả Java -> JSON chuẩn tắc -----

    static String toJson(Object v) {
        StringBuilder b = new StringBuilder();
        write(b, v);
        return b.toString();
    }

    static void write(StringBuilder b, Object v) {
        if (v == null) {
            b.append("null");
        } else if (v instanceof String) {
            quote(b, (String) v);
        } else if (v instanceof Character) {
            quote(b, String.valueOf(v));
        } else if (v instanceof Boolean) {
            b.append(v);
        } else if (v instanceof Integer || v instanceof Long || v instanceof Short || v instanceof Byte) {
            b.append(v);
        } else if (v instanceof Double || v instanceof Float) {
            double d = ((Number) v).doubleValue();
            if (Double.isNaN(d) || Double.isInfinite(d)) quote(b, String.valueOf(d));
            else b.append(Double.toString(d));
        } else if (v.getClass().isArray()) {
            b.append('[');
            int n = Array.getLength(v);
            for (int i = 0; i < n; i++) {
                if (i > 0) b.append(',');
                write(b, Array.get(v, i));
            }
            b.append(']');
        } else if (v instanceof Collection) {
            b.append('[');
            boolean first = true;
            for (Object o : (Collection<?>) v) {
                if (!first) b.append(',');
                first = false;
                write(b, o);
            }
            b.append(']');
        } else if (isLinkedClass(v.getClass())) {
            writeLinked(b, v);
        } else {
            throw new HarnessError("kiểu kết quả không hỗ trợ: " + v.getClass().getName());
        }
    }

    static void quote(StringBuilder b, String s) {
        b.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"': b.append("\\\""); break;
                case '\\': b.append("\\\\"); break;
                case '\n': b.append("\\n"); break;
                case '\r': b.append("\\r"); break;
                case '\t': b.append("\\t"); break;
                default:
                    if (c < 0x20) b.append(String.format("\\u%04x", (int) c));
                    else b.append(c);
            }
        }
        b.append('"');
    }

    static boolean isLinkedClass(Class<?> c) {
        return findField(c, "next") != null || findField(c, "left") != null || findField(c, "right") != null;
    }

    static String valueFieldName(Class<?> c) {
        if (findField(c, "data") != null) return "data";
        if (findField(c, "val") != null) return "val";
        throw new ShapeError("lớp " + c.getName() + " không có trường giá trị data hoặc val");
    }

    static Object getField(Object node, String name) {
        Field f = findField(node.getClass(), name);
        if (f == null) return null;
        try {
            return f.get(node);
        } catch (IllegalAccessException e) {
            throw new ShapeError("không đọc được trường " + name);
        }
    }

    /**
     * Cây nếu lớp có left/right và (không có next, hoặc có nút con trong chuỗi next); danh sách ngược lại. Lớp
     * `Node` có cả next lẫn left/right nên chọn theo nội dung (spec 5.2).
     */
    static void writeLinked(StringBuilder b, Object root) {
        Class<?> c = root.getClass();
        boolean hasLeftRight = findField(c, "left") != null || findField(c, "right") != null;
        boolean hasNext = findField(c, "next") != null;
        boolean tree = hasLeftRight && (!hasNext || anyChildren(root));
        String vf = valueFieldName(c);
        if (tree) {
            b.append("{\"tree\":[");
            writeTree(b, root, vf);
            b.append("]}");
        } else {
            b.append("{\"list\":[");
            int count = 0;
            for (Object node = root; node != null; node = getField(node, "next")) {
                if (++count > MAX_NODES) throw new HarnessError("danh sách vượt trần hoặc có vòng");
                if (count > 1) b.append(',');
                write(b, getField(node, vf));
            }
            b.append("]}");
        }
    }

    static boolean anyChildren(Object root) {
        for (Object node = root; node != null; node = getField(node, "next")) {
            if (getField(node, "left") != null || getField(node, "right") != null) return true;
        }
        return false;
    }

    /** Duyệt theo tầng, nút con vắng ghi null, bỏ null ở cuối (cùng quy ước đọc vào). */
    static void writeTree(StringBuilder b, Object root, String vf) {
        List<Object> out = new ArrayList<>();
        Deque<Object> queue = new ArrayDeque<>();
        queue.add(root);
        int created = 0;
        while (!queue.isEmpty()) {
            Object node = queue.poll();
            if (node == null) {
                out.add(null);
                continue;
            }
            if (++created > MAX_NODES) throw new HarnessError("cây vượt trần hoặc có vòng");
            out.add(getField(node, vf));
            queue.add(getField(node, "left"));
            queue.add(getField(node, "right"));
        }
        int last = out.size();
        while (last > 0 && out.get(last - 1) == null) last--;
        for (int i = 0; i < last; i++) {
            if (i > 0) b.append(',');
            write(b, out.get(i));
        }
    }

    // ----- JSON đọc: mảng, đối tượng, chuỗi, số, true/false/null -----

    static final class Json {
        private final String s;
        private int i;

        private Json(String s) {
            this.s = s;
        }

        static Object parse(String text) {
            Json p = new Json(text);
            p.ws();
            Object v = p.value();
            p.ws();
            if (p.i != p.s.length()) throw p.err("dữ liệu thừa");
            return v;
        }

        private void ws() {
            while (i < s.length() && Character.isWhitespace(s.charAt(i))) i++;
        }

        private Object value() {
            if (i >= s.length()) throw err("hết dữ liệu");
            char c = s.charAt(i);
            if (c == '[') return array();
            if (c == '{') return object();
            if (c == '"') return string();
            if (c == 't') { expect("true"); return Boolean.TRUE; }
            if (c == 'f') { expect("false"); return Boolean.FALSE; }
            if (c == 'n') { expect("null"); return null; }
            return number();
        }

        private List<Object> array() {
            i++;
            List<Object> out = new ArrayList<>();
            ws();
            if (peek(']')) { i++; return out; }
            while (true) {
                ws();
                out.add(value());
                ws();
                if (peek(',')) { i++; continue; }
                if (peek(']')) { i++; return out; }
                throw err("thiếu , hoặc ]");
            }
        }

        private Map<String, Object> object() {
            i++;
            Map<String, Object> out = new LinkedHashMap<>();
            ws();
            if (peek('}')) { i++; return out; }
            while (true) {
                ws();
                if (!peek('"')) throw err("khoá phải là chuỗi");
                String k = string();
                ws();
                if (!peek(':')) throw err("thiếu :");
                i++;
                ws();
                out.put(k, value());
                ws();
                if (peek(',')) { i++; continue; }
                if (peek('}')) { i++; return out; }
                throw err("thiếu , hoặc }");
            }
        }

        private String string() {
            i++;
            StringBuilder b = new StringBuilder();
            while (i < s.length()) {
                char c = s.charAt(i++);
                if (c == '"') return b.toString();
                if (c != '\\') { b.append(c); continue; }
                if (i >= s.length()) break;
                char e = s.charAt(i++);
                switch (e) {
                    case '"': b.append('"'); break;
                    case '\\': b.append('\\'); break;
                    case '/': b.append('/'); break;
                    case 'b': b.append('\b'); break;
                    case 'f': b.append('\f'); break;
                    case 'n': b.append('\n'); break;
                    case 'r': b.append('\r'); break;
                    case 't': b.append('\t'); break;
                    case 'u':
                        if (i + 4 > s.length()) throw err("\\u thiếu chữ số");
                        b.append((char) Integer.parseInt(s.substring(i, i + 4), 16));
                        i += 4;
                        break;
                    default: throw err("escape lạ");
                }
            }
            throw err("chuỗi chưa đóng");
        }

        private Object number() {
            int st = i;
            if (peek('-')) i++;
            while (i < s.length() && "0123456789.eE+-".indexOf(s.charAt(i)) >= 0) i++;
            String t = s.substring(st, i);
            if (t.isEmpty() || t.equals("-")) throw err("giá trị không hợp lệ");
            try {
                if (t.indexOf('.') < 0 && t.indexOf('e') < 0 && t.indexOf('E') < 0) return Long.parseLong(t);
                return Double.parseDouble(t);
            } catch (NumberFormatException e) {
                throw err("số không hợp lệ: " + t);
            }
        }

        private void expect(String w) {
            if (!s.startsWith(w, i)) throw err("mong " + w);
            i += w.length();
        }

        private boolean peek(char c) {
            return i < s.length() && s.charAt(i) == c;
        }

        private HarnessError err(String m) {
            return new HarnessError("JSON hỏng tại " + i + ": " + m);
        }
    }

    // ----- Chuyển số có kiểm tra -----

    static long asLong(Object v, Class<?> cls) {
        if (v instanceof Long) return (Long) v;
        throw mismatch(v, cls);
    }

    static int asInt(Object v, Class<?> cls) {
        long x = asLong(v, cls);
        if (x < Integer.MIN_VALUE || x > Integer.MAX_VALUE) {
            throw new HarnessError("giá trị " + x + " vượt int");
        }
        return (int) x;
    }

    static HarnessError mismatch(Object v, Class<?> cls) {
        return new HarnessError("đối số " + (v == null ? "null" : v.getClass().getSimpleName())
                + " không khớp kiểu " + cls.getName());
    }
}
