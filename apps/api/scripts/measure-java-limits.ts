// Đo giới hạn Java trên Docker thật (Task 12, plan 2026-12-01-java-investigator). Cần Docker chạy và image cine-sandbox-java:1,
// cine-sandbox-cpp:1. Kết quả thô ghi vào thư mục tạm của hệ điều hành (không commit); bản ghi ở docs/rehearsals/.
// Chạy: cd apps/api && TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register scripts/measure-java-limits.ts
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
const SRC = resolve(__dirname, '..', 'src');
const OUT = join(tmpdir(), 'cine-java-limits');
const req = (p: string) => require(join(SRC, p));
const { handleExec } = req('sandbox-worker/handle-exec');
const { buildExecRequest } = req('grading/test-bundle/run-source');
const { workerDeps, runJava } = req('eval/java-dsa/runner');
const { SANDBOX_CONTRACT_VERSION } = req('sandbox/contract');
const { spawnCli } = req('sandbox-worker/docker-cli');
const { runArgs } = req('sandbox-worker/docker-args');
const { compile, containerName, JVM_FLAGS } = req('sandbox-worker/programs');
const { randomUUID } = require('node:crypto');
const { mkdirSync, mkdtempSync, writeFileSync } = require('node:fs');

const CPP_LIMITS = { wallMsPerCase: 6_000, memoryMb: 512, pids: 128, outputBytes: 4 * 1024 * 1024 };
const deps = workerDeps();
const docker = spawnCli();
const env = { ...deps.runner, onLeak: (n: string) => console.error('LEAK ' + n) };

const TRIVIAL_JAVA = 'class Solution { static int one(int x) { return x; } }';
const TRIVIAL_CPP = '#include <iostream>\nint main() { long long x = 0; std::cin >> x; std::cout << x << "\\n"; return 0; }';
const SOLUTION_SRC = `class Solution {
    static int inf(int x) { return inf(x + 1) + 1; }
    static long work(int[] a) {
        ArrayList<Integer> l = new ArrayList<>();
        for (int x : a) l.add(x);
        Collections.sort(l);
        long s = 0;
        for (Integer x : l) s += x;
        return s;
    }
    static Node rev(Node h) {
        if (h == null || h.next == null) return h;
        Node n = rev(h.next);
        h.next.next = h;
        h.next = null;
        return n;
    }
}
`;
// Probe: không qua harness. mode=depth: đệ quy đến khi tràn trong luồng có ngăn xếp S MB. mode=fill: cấp phát 1 MB tới khi OOM.
const PROBE_SRC = `public final class Probe {
    static int depth;
    static void down(int d) { depth = d; down(d + 1); }
    public static void main(String[] args) throws Exception {
        final long stackMb = Long.parseLong(args[0]);
        final String mode = args[1];
        final long[] out = new long[2];
        Thread t = new Thread(null, () -> {
            if (mode.equals("depth")) {
                try { down(0); } catch (StackOverflowError e) { out[0] = depth; out[1] = 1; }
            } else {
                java.util.ArrayList<byte[]> keep = new java.util.ArrayList<>();
                try { while (true) keep.add(new byte[1 << 20]); }
                catch (OutOfMemoryError e) { out[0] = keep.size(); out[1] = 0; keep.clear(); }
            }
        }, "probe", stackMb << 20);
        t.start();
        t.join();
        System.out.println("CINE_PROBE mode=" + mode + " value=" + out[0] + " soe=" + out[1]);
    }
}
`;

function stats(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p: number) => s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)];
  return { n: s.length, min: s[0], median: q(0.5), p95: q(0.95), max: s[s.length - 1], mean: Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) };
}

// Mẫu tựa ngẫu nhiên có hạt cố định (LCG) để lặp lại được.
function seededInts(n: number, seed: number): number[] {
  const out: number[] = [];
  let x = seed;
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    out.push(x % 1_000_000_000);
  }
  return out;
}

/** Tiến trình trong container: lấy VmHWM và Threads lớn nhất khi lấy mẫu; chờ tiến trình (không dùng kill -0: zombie vẫn "sống"). */
function wrap(javaCmd: string): string {
  return [
    'cat > /tmp/in.json',
    `${javaCmd} < /tmp/in.json &`,
    'P=$!',
    'H=0; T=0',
    "while [ -r /proc/$P/status ] && ! grep -q '^State:[[:space:]]*Z' /proc/$P/status 2>/dev/null; do",
    '  h=$(grep VmHWM /proc/$P/status 2>/dev/null | tr -dc 0-9)',
    '  t=$(grep Threads: /proc/$P/status 2>/dev/null | tr -dc 0-9)',
    '  [ -n "$h" ] && [ "$h" -gt "$H" ] && H=$h',
    '  [ -n "$t" ] && [ "$t" -gt "$T" ] && T=$t',
    '  sleep 0.02',
    'done',
    'wait $P; RC=$?',
    'MP=$(cat /sys/fs/cgroup/memory.peak 2>/dev/null || echo NA)',
    'echo "CINE_PROBE_RC=$RC VMHWM_KB=$H THREADS=$T CGROUP_MEM_PEAK=$MP"',
  ].join('\n');
}

async function probe(classDir: string, javaCmd: string, stdin: string, memoryMb: number, pids: number) {
  const name = containerName();
  const args = runArgs({
    name,
    image: 'cine-sandbox-java:1',
    hardening: { runtime: 'runc', cpuset: null, cpus: 1, memoryMb, pids, fsizeBytes: 64 * 1024 * 1024 },
    mounts: [{ source: classDir, target: '/work', readonly: true }],
    env: {},
    interactive: true,
    detach: false,
    command: ['sh', '-c', wrap(javaCmd)],
  });
  const t0 = Date.now();
  let r: any;
  let oom = 'NA';
  try {
    r = await docker.run(args, { stdin: Buffer.from(stdin), maxStdoutBytes: 16 * 1024 * 1024, wallMs: 180_000 });
    const ins = await docker.run(['inspect', '--format', '{{.State.OOMKilled}}|{{.State.ExitCode}}', name], { maxStdoutBytes: 512, wallMs: 30_000 });
    oom = ins.stdout.toString('utf8').trim();
  } finally {
    await docker.run(['rm', '-f', name], { maxStdoutBytes: 1024, wallMs: 30_000 }).catch(() => undefined);
  }
  const ms = Date.now() - t0;
  const out: string = r.stdout.toString('utf8');
  const m = out.match(/CINE_PROBE_RC=(\d+) VMHWM_KB=(\d*) THREADS=(\d*) CGROUP_MEM_PEAK=(\S+)/);
  const body = out.replace(/CINE_PROBE_RC=.*\n?$/, '').trim();
  return {
    rc: m ? Number(m[1]) : null,
    vmHwmKb: m ? Number(m[2]) : null,
    threads: m ? Number(m[3]) : null,
    cgroupMemPeak: m ? m[4] : null,
    oomKilled: oom.split('|')[0] === 'true',
    containerExit: oom.split('|')[1] ?? null,
    stdoutHead: body.slice(0, 200),
    stderrHead: String(r.stderr).slice(0, 300),
    wallMs: ms,
  };
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const results: Record<string, any> = { startedAt: new Date().toISOString(), jvmFlags: JVM_FLAGS };

  // A. Khởi động nguội theo đường sản xuất: runJava (JAVA_LIMITS) và worker C++ (cùng memory/pids), xen kẽ 20 lượt.
  const javaMs: number[] = [];
  const cppMs: number[] = [];
  const coldStatus: string[] = [];
  const cppStatus: string[] = [];
  const cppReq = buildExecRequest('cpp', TRIVIAL_CPP, [{ name: 'c1', group: null, input: '7\n', expected: null }]);
  for (let i = 0; i < 20; i++) {
    const c = await handleExec({ contract: SANDBOX_CONTRACT_VERSION, kind: 'exec', jobId: randomUUID(), ...cppReq, limits: CPP_LIMITS }, deps, null);
    cppMs.push(c.cases[0].ms);
    cppStatus.push(c.cases[0].status);
    const j = await runJava(deps, TRIVIAL_JAVA, 'one', [{ name: 'c1', group: null, stdin: '[7]', expected: null }]);
    javaMs.push(j.cases[0].ms);
    coldStatus.push(j.cases[0].status);
  }
  results.coldStartCpp = { ms: stats(cppMs), statuses: [...new Set(cppStatus)] };
  results.coldStartJava = { ms: stats(javaMs), statuses: [...new Set(coldStatus)] };
  console.error('A done', JSON.stringify({ cpp: results.coldStartCpp.ms, java: results.coldStartJava.ms }));

  // B. Ca nặng hợp lệ n = 300 000 qua đường sản xuất, 10 lượt: thời gian mỗi ca và kiểm đúng kết quả.
  const arr = seededInts(300_000, 42);
  const expectedSum = arr.reduce((a, b) => a + b, 0);
  const heavyMs: number[] = [];
  const heavyOk: boolean[] = [];
  const heavyStatus: string[] = [];
  for (let i = 0; i < 10; i++) {
    const r = await runJava(deps, SOLUTION_SRC, 'work', [{ name: 'n300k', group: 'lon', stdin: JSON.stringify([arr]), expected: null } as any]);
    heavyMs.push(r.cases[0].ms);
    heavyStatus.push(r.cases[0].status);
    heavyOk.push(String(r.cases[0].stdout ?? '').trim() === String(expectedSum));
  }
  results.heavyJava_n300k = { ms: stats(heavyMs), statuses: [...new Set(heavyStatus)], sumCorrect: heavyOk.every(Boolean), expectedSum };
  console.error('B done', JSON.stringify(results.heavyJava_n300k.ms));

  // D (sớm, để có số đường sản xuất cho đệ quy vô hạn và 100 000 nút).
  const inf = await runJava(deps, SOLUTION_SRC, 'inf', [{ name: 'inf', group: null, stdin: '[5]', expected: null } as any]);
  results.prodInfiniteRecursion = { status: inf.cases[0].status, ms: inf.cases[0].ms, limitsHit: inf.cases[0].limitsHit };
  const values = Array.from({ length: 100_000 }, (_, i) => i + 1);
  const rev = await runJava(deps, SOLUTION_SRC, 'rev', [{ name: 'rev100k', group: 'lon', stdin: JSON.stringify([{ list: values }]), expected: null } as any]);
  results.prodRev100k = { status: rev.cases[0].status, ms: rev.cases[0].ms, head: String(rev.cases[0].stdout ?? '').slice(0, 30) };
  console.error('D done', JSON.stringify({ inf: results.prodInfiniteRecursion, rev: results.prodRev100k }));

  // C. Thăm dò trực tiếp (cùng cờ, cùng hardening): biên dịch lớp một lần rồi chạy nhiều lần.
  const root = mkdtempSync(join(OUT, 'probe-'));
  const src = join(root, 'src');
  mkdirSync(src, { recursive: true });
  // Cùng tiền tố import như đường sản xuất (buildExecRequest → prefixJava), nếu không ArrayList/Collections không biên dịch.
  writeFileSync(join(src, 'Solution.java'), req('grading/pipeline/java-source').prefixJava(SOLUTION_SRC));
  writeFileSync(join(src, 'Probe.java'), PROBE_SRC);
  const bin = join(root, 'bin');
  const c = await compile(env, { language: 'java', srcDir: src, outDir: bin, sanitize: false, cpuset: null });
  if (!c.ok) throw new Error('compile probe: ' + c.log);
  const harness = (flags: string[], method: string) => `java ${flags.join(' ')} -cp /work:/opt/cine CineHarness /work ${method}`;
  const probeCmd = (flags: string[], mb: string, mode: string) => `java ${flags.join(' ')} -cp /work Probe ${mb} ${mode}`;

  // C1. Peak RSS và số luồng khi chạy n = 300 000 (512 MB, pids 64 = mặc định contract), 3 lượt.
  const flagsDefault = [...JVM_FLAGS];
  const heavyProbe: any[] = [];
  for (let i = 0; i < 3; i++) heavyProbe.push(await probe(bin, harness(flagsDefault, 'work'), JSON.stringify([arr]), 512, 64));
  results.probeHeavy300k = heavyProbe;
  console.error('C1 done');

  // C2. Đệ quy 100 000 nút trong ngăn xếp 512 MB của harness, container 512 MB. 3 lượt.
  const revProbe: any[] = [];
  for (let i = 0; i < 3; i++) revProbe.push(await probe(bin, harness(flagsDefault, 'rev'), JSON.stringify([{ list: values }]), 512, 64));
  results.probeRev100k = revProbe;
  console.error('C2 done');

  // C3. Đệ quy vô hạn trong harness (ngăn xếp 512 MB, container 512 MB). 2 lượt: 86 hay OOM?
  const infProbe: any[] = [];
  for (let i = 0; i < 2; i++) infProbe.push(await probe(bin, harness(flagsDefault, 'inf'), '[5]', 512, 64));
  results.probeInfinite512 = infProbe;
  console.error('C3 done');

  // C4. Độ sâu đạt được theo cỡ ngăn xếp (luồng riêng, container 512 MB, pids 64). Ngăn xếp lớn có OOM trước SOE không?
  const depthByStack: Record<string, any> = {};
  for (const mb of [16, 32, 64, 128, 256, 512]) {
    depthByStack[String(mb)] = await probe(bin, probeCmd(flagsDefault, String(mb), 'depth'), '', 512, 64);
  }
  results.probeDepthByStackMb = depthByStack;
  console.error('C4 done');

  // C5. MaxRAMPercentage 50/60/75: cấp phát tới OOM của JVM (container 512 MB), và ca n = 300 000 có đủ heap không.
  const pctResults: Record<string, any> = {};
  for (const pct of [50, 60, 75]) {
    const flags = flagsDefault.map((f) => (f.startsWith('-XX:MaxRAMPercentage=') ? `-XX:MaxRAMPercentage=${pct}` : f));
    pctResults[String(pct)] = {
      fill: await probe(bin, probeCmd(flags, '0', 'fill'), '', 512, 64),
      heavy300k: await probe(bin, harness(flags, 'work'), JSON.stringify([arr]), 512, 64),
    };
  }
  results.probeMaxRamPercentage = pctResults;
  console.error('C5 done');

  results.finishedAt = new Date().toISOString();
  const file = join(OUT, `results-${Date.now()}.json`);
  writeFileSync(file, JSON.stringify(results, null, 2));
  console.log('RESULTS ' + file);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(String(e && (e as Error).stack ? (e as Error).stack : e));
    process.exit(1);
  });
