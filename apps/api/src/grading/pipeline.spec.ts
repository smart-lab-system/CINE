import { pipelineFor } from './pipeline';

describe('pipelineFor (§14.1, T-PIPE-1)', () => {
  it('bài code khai cpp hay python → investigator', () => {
    expect(pipelineFor({ deliverableType: 'code_project', language: 'cpp' })).toBe('investigator');
    expect(pipelineFor({ deliverableType: 'code_project', language: 'python' })).toBe('investigator');
  });

  it('bài code CHƯA khai ngôn ngữ → one_shot; hệ thống không đoán từ đuôi file', () => {
    expect(pipelineFor({ deliverableType: 'code_project', language: null })).toBe('one_shot');
  });

  it('bài code khai java/node/js/ts → one_shot — sandbox chỉ chạy cpp, python (§3.5)', () => {
    expect(pipelineFor({ deliverableType: 'code_project', language: 'java' })).toBe('one_shot');
    expect(pipelineFor({ deliverableType: 'code_project', language: 'node' })).toBe('one_shot');
    expect(pipelineFor({ deliverableType: 'code_project', language: 'javascript' })).toBe(
      'one_shot',
    );
    expect(pipelineFor({ deliverableType: 'code_project', language: 'typescript' })).toBe(
      'one_shot',
    );
  });

  it('java có gói test ghim bộ chạy gọi hàm (harness) → investigator (spec C, D4)', () => {
    const harness = { kind: 'java_function' as const, method: 'twoSum', listOutput: 'json' as const };
    expect(pipelineFor({ deliverableType: 'code_project', language: 'java', bundleHarness: harness })).toBe('investigator');
  });

  it('java KHÔNG có harness (gói cũ, Spring Boot, nhiều lớp) → one_shot, không đổi (spec C, Review Focus 1)', () => {
    expect(pipelineFor({ deliverableType: 'code_project', language: 'java', bundleHarness: null })).toBe('one_shot');
    expect(pipelineFor({ deliverableType: 'code_project', language: 'java' })).toBe('one_shot');
  });

  it('java có harness nhưng là bài tự luận → vẫn one_shot (harness chỉ có nghĩa với bài code)', () => {
    const harness = { kind: 'java_function' as const, method: 'twoSum', listOutput: 'json' as const };
    expect(pipelineFor({ deliverableType: 'document', language: 'java', bundleHarness: harness })).toBe('one_shot');
  });

  it('cpp và python không đổi khi có hoặc không có harness', () => {
    const harness = { kind: 'java_function' as const, method: 'twoSum', listOutput: 'json' as const };
    expect(pipelineFor({ deliverableType: 'code_project', language: 'cpp', bundleHarness: harness })).toBe('investigator');
    expect(pipelineFor({ deliverableType: 'code_project', language: 'python', bundleHarness: null })).toBe('investigator');
  });

  it('bài tự luận, ảnh → one_shot', () => {
    expect(pipelineFor({ deliverableType: 'document', language: null })).toBe('one_shot');
    expect(pipelineFor({ deliverableType: 'image', language: null })).toBe('one_shot');
  });
});
