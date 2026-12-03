import { hasPackage, JAVA_IMPORT_PREFIX, javaFileName, prefixJava } from './java-source';

describe('java-source — quy tắc nguồn Java (spec C, 5.4)', () => {
  it('tên tệp là lớp public, không có lớp public thì Solution.java', () => {
    expect(javaFileName('import java.util.*;\npublic class Main { }')).toBe('Main.java');
    expect(javaFileName('public final class Foo { }')).toBe('Foo.java');
    expect(javaFileName('class Solution { static int f() { return 1; } }')).toBe('Solution.java');
  });

  it('nhận ra dòng package và bỏ qua mã không có package', () => {
    expect(hasPackage('package com.example;\nclass A { }')).toBe(true);
    expect(hasPackage('class A { }')).toBe(false);
  });

  it('tiền tố import nằm ở dòng 1 và không xuống dòng trước mã gốc', () => {
    const out = prefixJava('class A { }');
    expect(out).toBe(JAVA_IMPORT_PREFIX + 'class A { }');
    expect(out.startsWith('import java.util.*; import java.util.function.*; class A')).toBe(true);
    expect(out.indexOf('\n')).toBe(-1);
  });
});
