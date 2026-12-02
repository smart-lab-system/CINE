import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { argsStdin, casesFile, loadQuestion } from './dataset';

/** Dựng một thư mục câu tạm với các tệp cho trước (test-only: không nằm trong module sản xuất). */
function questionDir(files: Record<string, string>, name = 'q01_demo'): string {
  const root = mkdtempSync(join(tmpdir(), 'dsa-q-'));
  const dir = join(root, name);
  for (const [rel, content] of Object.entries(files)) {
    const p = join(dir, rel);
    mkdirSync(join(p, '..'), { recursive: true });
    writeFileSync(p, content, 'utf8');
  }
  return dir;
}

const GOOD_CASES = JSON.stringify({
  method: 'findMaxProduct',
  cases: [{ name: 'vi_du_1', group: 'co_ban', args: [[1, 2, 3, 4], 2] }],
});

describe('casesFile — khuôn cases.json (Task 11)', () => {
  it('nhận tên phương thức Java hợp lệ và ca có đối số', () => {
    expect(casesFile.safeParse(JSON.parse(GOOD_CASES)).success).toBe(true);
  });

  it('từ chối tên phương thức không phải định danh Java', () => {
    expect(casesFile.safeParse({ method: 'Solution.x', cases: [{ name: 'c', group: 'g', args: [1] }] }).success).toBe(false);
  });

  it('từ chối tên ca có khoảng trắng và ca không có đối số', () => {
    expect(casesFile.safeParse({ method: 'f', cases: [{ name: 'ca một', group: 'g', args: [1] }] }).success).toBe(false);
    expect(casesFile.safeParse({ method: 'f', cases: [{ name: 'c', group: 'g', args: [] }] }).success).toBe(false);
  });
});

describe('loadQuestion — đọc một thư mục câu', () => {
  it('đọc reference, phương thức, ca và các bài mẫu sub/*.java (đường tương đối có tên thư mục câu)', () => {
    const dir = questionDir({
      'reference.java': 'class Solution {}',
      'cases.json': GOOD_CASES,
      'sub/correct_1.java': 'class Solution { }',
      'sub/TLE.java': 'class Solution { }',
    });
    const q = loadQuestion(dir);
    expect(q.method).toBe('findMaxProduct');
    expect(q.cases.map((c) => c.name)).toEqual(['vi_du_1']);
    expect(q.samples.map((s) => s.file)).toEqual(['q01_demo/TLE.java', 'q01_demo/correct_1.java']);
  });

  it('thiếu reference.java → ném lỗi nêu tên tệp, không đoán', () => {
    const dir = questionDir({ 'cases.json': GOOD_CASES });
    expect(() => loadQuestion(dir)).toThrow(/reference\.java/);
  });

  it('cases.json sai khuôn → ném lỗi nêu cases.json', () => {
    const dir = questionDir({ 'reference.java': 'class Solution {}', 'cases.json': '{"method":"a b","cases":[]}' });
    expect(() => loadQuestion(dir)).toThrow(/cases\.json/);
  });
});

describe('argsStdin — đối số thành stdin của bộ chạy', () => {
  it('một dòng JSON đúng khuôn CineHarness, không khoảng trắng thừa', () => {
    expect(argsStdin([[2, 7, 11, 15], 9])).toBe('[[2,7,11,15],9]');
    expect(argsStdin([{ list: [1, 2] }])).toBe('[{"list":[1,2]}]');
  });
});
