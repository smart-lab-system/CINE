/**
 * Công cụ ma trận DSA Java (spec C, Task 11/13). Chạy qua worker thật (cần Docker và image cine-sandbox-java:1).
 *
 *   reference <thư_mục_câu>  chạy reference.java hai lần trên cases.json; nếu xác định và mọi ca ra 'ran' thì ghi
 *                            expected.json (đầu ra của đáp án). Không đoán: có ca lỗi thì thoát khác 0 và in lý do.
 *   samples   <thư_mục_câu>  chạy mọi sub/*.java với expected.json; in kết cục theo bài (sampleOutcome) dạng JSON.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { argsStdin, loadQuestion } from './dataset';
import { sampleOutcome } from './matrix';
import { RunCaseSpec, runJava, workerDeps } from './runner';

interface ExpectedFile {
  method: string;
  outputs: Record<string, string>;
}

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

async function samples(dir: string): Promise<number> {
  const q = loadQuestion(dir);
  const expectedPath = join(dir, 'expected.json');
  if (!existsSync(expectedPath)) throw new Error(`thiếu expected.json — chạy lệnh reference trước: ${dir}`);
  const expected = JSON.parse(readFileSync(expectedPath, 'utf8')) as ExpectedFile;
  const deps = workerDeps();
  const rows: { file: string; actual: string }[] = [];
  for (const s of q.samples) {
    const cases: RunCaseSpec[] = q.cases.map((c) => ({
      name: c.name,
      group: c.group,
      stdin: argsStdin(c.args),
      expected: expected.outputs[c.name] ?? null,
    }));
    const r = await runJava(deps, s.source, q.method, cases);
    const actual = sampleOutcome({
      compileOk: r.compile?.ok ?? false,
      unavailable: r.unavailable !== null,
      caseStatuses: r.cases.map((c) => c.status),
    });
    rows.push({ file: s.file, actual });
  }
  process.stdout.write(JSON.stringify({ question: q.id, rows }, null, 2) + '\n');
  return 0;
}

async function main(): Promise<number> {
  const [cmd, dir] = process.argv.slice(2);
  if (!dir || !['reference', 'samples'].includes(cmd)) {
    process.stderr.write('dùng: reference|samples <thư_mục_câu>\n');
    return 2;
  }
  return cmd === 'reference' ? reference(dir) : samples(dir);
}

main()
  .then((code) => process.exit(code))
  .catch((e) => {
    process.stderr.write(`lỗi: ${e instanceof Error ? e.stack : String(e)}\n`);
    process.exit(1);
  });
