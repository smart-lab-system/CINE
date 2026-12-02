/**
 * Công cụ ma trận DSA Java (spec C, Task 11/13). Chạy qua worker thật (cần Docker và image cine-sandbox-java:1).
 *
 *   reference <thư_mục_câu>  chạy reference.java hai lần trên cases.json; nếu xác định và mọi ca ra 'ran' thì ghi
 *                            expected.json (đầu ra của đáp án). Không đoán: có ca lỗi thì thoát khác 0 và in lý do.
 *   samples   <thư_mục_câu>  chạy mọi sub/*.java với expected.json; in kết cục theo bài (matrixOutcome) dạng JSON.
 *   matrix    <thư_mục_gốc> chạy MỌI câu (thư mục NN_*) qua worker, so với adjudication.json ở thư mục gốc; in báo cáo
 *                            JSON (khớp, lệch theo loại, bài đúng không pass, ca không có phân xử). Thoát 0 chỉ khi
 *                            không có lệch và mọi phân xử đều có bài tương ứng.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { argsStdin, loadQuestion, QuestionData } from './dataset';
import { matrixOutcome, MatrixRow, summarizeMatrix } from './matrix';
import { RunCaseSpec, runJava, workerDeps } from './runner';

interface ExpectedFile {
  method: string;
  outputs: Record<string, string>;
}

interface AdjudicationEntry {
  expected: string;
  reason: string;
}

type Deps = ReturnType<typeof workerDeps>;

function casesWithoutExpected(q: ReturnType<typeof loadQuestion>): RunCaseSpec[] {
  return q.cases.map((c) => ({ name: c.name, group: c.group, stdin: argsStdin(c.args), expected: null }));
}

async function reference(dir: string): Promise<number> {
  const q = loadQuestion(dir);
  const deps = workerDeps();
  const first = await runJava(deps, q.reference, q.method, casesWithoutExpected(q));
  const second = await runJava(deps, q.reference, q.method, casesWithoutExpected(q));
  const problems: string[] = [];
  if (first.unavailable !== null) problems.push(`worker không trả kết quả: ${first.unavailable}`);
  if (first.compile && !first.compile.ok) problems.push(`đáp án không biên dịch: ${first.compile.log.slice(0, 400)}`);
  const outputs: Record<string, string> = {};
  for (const c of first.cases) {
    const again = second.cases.find((x) => x.name === c.name);
    if (c.status !== 'ran') problems.push(`ca ${c.name}: ${c.status}`);
    if (!again || again.stdout !== c.stdout) problems.push(`ca ${c.name}: hai lần chạy không khớp (không xác định)`);
    // Worker cắt stdout của ca tham chiếu ở 65 536 ký tự (handle-exec.ts); đầu ra cắt không được ghi làm đáp án.
    if ((c.stdout ?? '').length >= 65_536) problems.push(`ca ${c.name}: đầu ra bị cắt ở 65 536 ký tự, không ghi được đáp án đầy đủ`);
    outputs[c.name] = c.stdout ?? '';
  }
  if (first.cases.length !== q.cases.length) problems.push(`thiếu ca: ${first.cases.length}/${q.cases.length}`);
  if (problems.length > 0) {
    process.stdout.write(JSON.stringify({ question: q.id, ok: false, problems }, null, 2) + '\n');
    return 1;
  }
  const expected: ExpectedFile = { method: q.method, outputs };
  writeFileSync(join(dir, 'expected.json'), JSON.stringify(expected, null, 2) + '\n', 'utf8');
  process.stdout.write(JSON.stringify({ question: q.id, ok: true, cases: Object.keys(outputs).length }, null, 2) + '\n');
  return 0;
}

/**
 * Chạy mọi bài mẫu của một câu qua worker và trả kết cục từng bài. Mỗi bài là MỘT job gồm mọi ca của câu, so với
 * đáp án trong expected.json; job bị cắt hay thiếu ca là `aborted` (matrixOutcome), không phải pass/fail.
 */
async function outcomesOf(q: QuestionData, expected: ExpectedFile, deps: Deps): Promise<{ file: string; actual: string }[]> {
  const out: { file: string; actual: string }[] = [];
  for (const s of q.samples) {
    const cases: RunCaseSpec[] = q.cases.map((c) => ({
      name: c.name,
      group: c.group,
      stdin: argsStdin(c.args),
      expected: expected.outputs[c.name] ?? null,
    }));
    const r = await runJava(deps, s.source, q.method, cases);
    const actual = matrixOutcome({
      // Thiếu thông tin biên dịch (r.compile là null) được coi là chưa biên dịch. unavailable được xét trước trong
      // matrixOutcome, nên worker không trả kết quả vẫn ra 'unavailable', không thành 'compile_error'.
      compileOk: r.compile?.ok ?? false,
      unavailable: r.unavailable !== null,
      aborted: r.aborted !== null,
      casesTotal: q.cases.length,
      caseStatuses: r.cases.map((c) => c.status),
    });
    out.push({ file: s.file, actual });
  }
  return out;
}

function readExpected(dir: string): ExpectedFile {
  const expectedPath = join(dir, 'expected.json');
  if (!existsSync(expectedPath)) throw new Error(`thiếu expected.json — chạy lệnh reference trước: ${dir}`);
  return JSON.parse(readFileSync(expectedPath, 'utf8')) as ExpectedFile;
}

async function samples(dir: string): Promise<number> {
  const q = loadQuestion(dir);
  const expected = readExpected(dir);
  const rows = await outcomesOf(q, expected, workerDeps());
  process.stdout.write(JSON.stringify({ question: q.id, rows }, null, 2) + '\n');
  return 0;
}

async function matrix(root: string): Promise<number> {
  const adjudication = JSON.parse(readFileSync(join(root, 'adjudication.json'), 'utf8')) as Record<string, AdjudicationEntry>;
  const deps = workerDeps();
  const questionDirs = readdirSync(root)
    .filter((d) => /^\d{2}_/.test(d) && statSync(join(root, d)).isDirectory())
    .sort();
  const rows: MatrixRow[] = [];
  const perQuestion: { question: string; samples: number; ms: number }[] = [];
  const started = Date.now();
  for (const d of questionDirs) {
    const dir = join(root, d);
    const q = loadQuestion(dir);
    const t0 = Date.now();
    const outcomes = await outcomesOf(q, readExpected(dir), deps);
    for (const o of outcomes) {
      rows.push({ file: o.file, expected: adjudication[o.file]?.expected ?? 'MISSING', actual: o.actual });
    }
    perQuestion.push({ question: d, samples: outcomes.length, ms: Date.now() - t0 });
    process.stderr.write(`${d}: ${outcomes.length} bài, ${Date.now() - t0} ms\n`);
  }
  const sampleKeys = new Set(rows.map((r) => r.file));
  const unmatchedAdjudication = Object.keys(adjudication).filter((k) => !sampleKeys.has(k));
  const summary = summarizeMatrix(rows);
  const report = {
    total: summary.total,
    matched: summary.matched,
    mismatchKinds: summary.mismatchKinds,
    correctFailures: summary.correctFailures,
    mismatches: summary.mismatches,
    unmatchedAdjudication,
    perQuestion,
    elapsedMs: Date.now() - started,
    rows,
  };
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  // correctFailures chỉ được báo trong report, KHÔNG quyết định mã thoát: phân xử trong adjudication.json là nguồn đúng
  // (có thể gắn nhãn khác tên tệp), nên điều kiện thoát là không lệch so với phân xử và không thiếu phân xử.
  return summary.mismatches.length === 0 && unmatchedAdjudication.length === 0 ? 0 : 1;
}

async function main(): Promise<number> {
  const [cmd, dir] = process.argv.slice(2);
  if (!dir || !['reference', 'samples', 'matrix'].includes(cmd)) {
    process.stderr.write('dùng: reference|samples|matrix <thư_mục>\n');
    return 2;
  }
  if (cmd === 'reference') return reference(dir);
  if (cmd === 'samples') return samples(dir);
  return matrix(dir);
}

main()
  .then((code) => process.exit(code))
  .catch((e) => {
    process.stderr.write(`lỗi: ${e instanceof Error ? e.stack : String(e)}\n`);
    process.exit(1);
  });
