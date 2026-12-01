import JSZip from 'jszip';
import { mapCourseExamLanguageToDeclared } from '../../exam-session/declared-language';
import {
  loadCompareFilesFromBytes,
  mapDeclaredToJplag,
  pickJplagLanguage,
} from './jplag-exam.service';

async function makeZip(files: Record<string, string>): Promise<Buffer> {
  const zip = new JSZip();
  for (const [path, content] of Object.entries(files)) {
    zip.file(path, content);
  }
  return Buffer.from(await zip.generateAsync({ type: 'uint8array' }));
}

describe('loadCompareFilesFromBytes', () => {
  it('giải nén .zip và lấy mọi đuôi allowlist (bỏ md)', async () => {
    const bytes = await makeZip({
      'src/main.js': 'console.log(1)\n',
      'readme.md': 'docs\n',
      'lib/util.mjs': 'export const x = 1\n',
    });
    const files = await loadCompareFilesFromBytes(bytes, 'dap-an.zip');
    expect(files.map((f) => f.path).sort()).toEqual(['lib/util.mjs', 'src/main.js']);
  });

  it('zip lẫn java + js → lấy cả hai', async () => {
    const bytes = await makeZip({
      'Main.java': 'class Main {}\n',
      'app.js': 'console.log(1)\n',
      'notes.txt': 'x\n',
    });
    const files = await loadCompareFilesFromBytes(bytes, 'mixed.zip');
    expect(files.map((f) => f.path).sort()).toEqual(['Main.java', 'app.js']);
  });

  it('file nguồn đơn không phải zip → một compare file', async () => {
    const files = await loadCompareFilesFromBytes(
      Buffer.from('int main(){return 0;}\n'),
      'main.cpp',
    );
    expect(files).toHaveLength(1);
    expect(files[0]?.path).toBe('main.cpp');
  });

  it('zip chỉ có md / py → lỗi', async () => {
    const bytes = await makeZip({ 'readme.md': 'x\n', 'main.py': 'print(1)\n' });
    await expect(loadCompareFilesFromBytes(bytes, 'dap-an.zip')).rejects.toThrow(
      /không có file mã nguồn/,
    );
  });
});

describe('mapCourseExamLanguageToDeclared', () => {
  it('maps kho đề → declared', () => {
    expect(mapCourseExamLanguageToDeclared('c')).toBe('cpp');
    expect(mapCourseExamLanguageToDeclared('cpp')).toBe('cpp');
    expect(mapCourseExamLanguageToDeclared('java')).toBe('java');
    expect(mapCourseExamLanguageToDeclared('spring-boot')).toBe('java');
    expect(mapCourseExamLanguageToDeclared('python')).toBe('python');
    expect(mapCourseExamLanguageToDeclared('javascript')).toBe('javascript');
    expect(mapCourseExamLanguageToDeclared('typescript')).toBe('typescript');
    expect(mapCourseExamLanguageToDeclared('vite-react')).toBe('javascript');
    expect(mapCourseExamLanguageToDeclared('unknown')).toBeNull();
  });
});

describe('mapDeclaredToJplag', () => {
  it('maps declared languages', () => {
    expect(mapDeclaredToJplag('python')).toBe('python3');
    expect(mapDeclaredToJplag('cpp')).toBe('cpp');
    expect(mapDeclaredToJplag('c')).toBe('cpp');
    expect(mapDeclaredToJplag('java')).toBe('java');
    expect(mapDeclaredToJplag('node')).toBe('javascript');
    expect(mapDeclaredToJplag('javascript')).toBe('javascript');
    expect(mapDeclaredToJplag('typescript')).toBe('typescript');
    expect(mapDeclaredToJplag('vite-react')).toBe('javascript');
    expect(mapDeclaredToJplag('static')).toBe('javascript');
    expect(mapDeclaredToJplag('express')).toBe('javascript');
    expect(mapDeclaredToJplag('spring-boot')).toBe('java');
    expect(mapDeclaredToJplag(null)).toBeNull();
  });
});

describe('pickJplagLanguage', () => {
  const deliv = (id: string, language: string | null, type = 'code_project') => ({
    id,
    deliverableType: type,
    language,
  });

  const problem = (
    ordinal: number,
    language: string | null,
    requiredDeliverableId: string | null = null,
  ) => ({ ordinal, language, requiredDeliverableId });

  it('ưu tiên đề khi deliverable null', () => {
    expect(
      pickJplagLanguage({
        problems: [problem(1, 'cpp')],
        deliverables: [deliv('d1', null)],
      }),
    ).toBe('cpp');
  });

  it('fallback deliverable khi đề null', () => {
    expect(
      pickJplagLanguage({
        problems: [problem(1, null)],
        deliverables: [deliv('d1', 'python')],
      }),
    ).toBe('python3');
  });

  it('ưu tiên đề khi lệch với deliverable', () => {
    expect(
      pickJplagLanguage({
        problems: [problem(1, 'java')],
        deliverables: [deliv('d1', 'python')],
      }),
    ).toBe('java');
  });

  it('cả hai null → null', () => {
    expect(
      pickJplagLanguage({
        problems: [problem(1, null)],
        deliverables: [deliv('d1', null)],
      }),
    ).toBeNull();
  });

  it('vs_student: lấy câu gắn deliverable', () => {
    expect(
      pickJplagLanguage({
        problems: [problem(1, 'cpp', 'd1'), problem(2, 'python', 'd2')],
        deliverables: [deliv('d1', null), deliv('d2', null)],
        requiredDeliverableId: 'd2',
      }),
    ).toBe('python3');
  });

  it('vs_student: không có câu gắn → ordinal 1 rồi fallback deliverable', () => {
    expect(
      pickJplagLanguage({
        problems: [problem(1, null)],
        deliverables: [deliv('d9', 'java')],
        requiredDeliverableId: 'd9',
      }),
    ).toBe('java');
  });

  it('vs_model nhiều câu cùng language → dùng language đó', () => {
    expect(
      pickJplagLanguage({
        problems: [problem(1, 'cpp'), problem(2, 'cpp')],
        deliverables: [deliv('d1', 'python')],
      }),
    ).toBe('cpp');
  });

  it('vs_model nhiều câu lệch language → fallback deliverable', () => {
    expect(
      pickJplagLanguage({
        problems: [problem(1, 'cpp'), problem(2, 'python')],
        deliverables: [deliv('d1', 'java')],
      }),
    ).toBe('java');
  });

  it('vs_model nhiều câu một câu thiếu language → fallback deliverable', () => {
    expect(
      pickJplagLanguage({
        problems: [problem(1, 'cpp'), problem(2, null)],
        deliverables: [deliv('d1', 'python')],
      }),
    ).toBe('python3');
  });
});
