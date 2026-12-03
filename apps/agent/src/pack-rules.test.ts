import { describe, expect, it } from 'vitest';
import {
  BUILD_OUTPUT_DIRECTORIES,
  classifyDirectory,
  isNonCodeInBuildOutput,
  TOOL_DIRECTORIES,
} from './pack-rules';

describe('classifyDirectory', () => {
  it.each([...TOOL_DIRECTORIES])('xếp %s là thư mục công cụ', (name) => {
    expect(classifyDirectory(name)).toBe('tool');
  });

  it('xếp obj là công cụ (.NET sinh mã trung gian giống nhau giữa các bài)', () => {
    expect(classifyDirectory('obj')).toBe('tool');
  });

  it.each([...BUILD_OUTPUT_DIRECTORIES])('xếp %s là đầu ra build', (name) => {
    expect(classifyDirectory(name)).toBe('build-output');
  });

  it.each(['src', 'com', 'app', 'main'])('duyệt bình thường %s', (name) => {
    expect(classifyDirectory(name)).toBe('walk');
  });

  it('không phân biệt hoa thường', () => {
    expect(classifyDirectory('Bin')).toBe('build-output');
    expect(classifyDirectory('OUT')).toBe('build-output');
    expect(classifyDirectory('Node_Modules')).toBe('tool');
  });
});

describe('isNonCodeInBuildOutput', () => {
  it.each(['Main.class', 'a.dll', 'Main.jar', 'x.pyc', 'app.exe', 'NOTES.CLASS'])(
    'coi %s là không phải bài làm',
    (name) => {
      expect(isNonCodeInBuildOutput(name)).toBe(true);
    },
  );

  it.each(['Main.java', 'notes.txt', 'page.html', 'pic.png', 'Cau1.DOCX'])(
    'giữ %s là bài làm',
    (name) => {
      expect(isNonCodeInBuildOutput(name)).toBe(false);
    },
  );

  it('coi file không có đuôi là không phải bài làm', () => {
    expect(isNonCodeInBuildOutput('Makefile')).toBe(true);
  });
});
