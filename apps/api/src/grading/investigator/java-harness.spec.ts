import type { JavaHarness } from '../../sandbox/contract';
import { harnessGate } from '../pipeline/java-source';
import { INVESTIGATOR_SYSTEM_PROMPT, systemPromptFor } from './protocol';
import { programOf } from './tools';
import type { InvestigationContext } from './types';
import { renderHarness } from './workspace';

const HARNESS: JavaHarness = { kind: 'java_function', method: 'twoSum', listOutput: 'json' };

/** Ngữ cảnh tối thiểu cho các hàm thuần: chỉ các trường mà hàm đọc. */
const ctxOf = (over: Record<string, unknown>) =>
  ({
    submission: { files: [{ path: 'Solution.java', content: 'class Solution {}' }] },
    driver: null,
    entry: null,
    harness: null,
    ...over,
  }) as unknown as InvestigationContext;

describe('programOf — bài Java mang harness (spec C, Task 8)', () => {
  it('java có harness: program mang harness, không driver, không entry', () => {
    const p = programOf(ctxOf({ harness: HARNESS }));
    expect(p.harness).toEqual(HARNESS);
    expect(p.driver).toBeNull();
    expect(p.entry).toBeNull();
  });

  it('cpp không harness: program.harness là null, driver như trước', () => {
    const p = programOf(ctxOf({ driver: 'int main(){}', harness: null }));
    expect(p.harness).toBeNull();
    expect(p.driver).not.toBeNull();
  });
});

describe('systemPromptFor — lời nhắc Java chỉ khi có harness', () => {
  it('không harness: đúng INVESTIGATOR_SYSTEM_PROMPT (mã băm phiên bản prompt không đổi)', () => {
    expect(systemPromptFor(ctxOf({ harness: null }))).toBe(INVESTIGATOR_SYSTEM_PROMPT);
  });

  it('có harness: giữ nguyên prompt gốc và nối đoạn nói bài là phương thức, đối số là mảng JSON, không có main', () => {
    const text = systemPromptFor(ctxOf({ harness: HARNESS }));
    expect(text.startsWith(INVESTIGATOR_SYSTEM_PROMPT)).toBe(true);
    expect(text).toContain('đối số JSON');
    expect(text).toContain('Không có main');
  });
});

describe('renderHarness — tệp HARNESS.md của bài Java', () => {
  it('nêu tên phương thức, cách in kết quả, và hai dạng đặc biệt của đối số', () => {
    const text = renderHarness(HARNESS);
    expect(text).toContain('twoSum');
    expect(text).toContain('{"list":');
    expect(text).toContain('{"gen":');
  });
});

describe('harnessGate — Java không có harness bị từ chối, nêu rõ lý do', () => {
  it('java thiếu harness → thông báo nêu harness; có harness, cpp, python → không chặn', () => {
    expect(harnessGate('java', null)).toMatch(/harness/);
    expect(harnessGate('java', HARNESS)).toBeNull();
    expect(harnessGate('cpp', null)).toBeNull();
    expect(harnessGate('python', null)).toBeNull();
  });
});
