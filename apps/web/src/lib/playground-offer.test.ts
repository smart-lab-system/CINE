import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLAYGROUND_COURSE_CODES, canOfferPlaygroundFromResult } from './playground-offer';

describe('canOfferPlaygroundFromResult', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_PLAYGROUND_STUDENT_CODE_PREVIEW', 'true');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('tắt hoàn toàn khi cờ không bật, dù mã môn đúng', () => {
    vi.stubEnv('NEXT_PUBLIC_PLAYGROUND_STUDENT_CODE_PREVIEW', '');
    for (const courseCode of PLAYGROUND_COURSE_CODES) {
      expect(canOfferPlaygroundFromResult({ courseCode, deliverableType: 'document' })).toBe(false);
    }
  });

  it('ẩn console, code_project và bài không thuộc bốn môn', () => {
    expect(
      canOfferPlaygroundFromResult({
        deliverableType: 'document',
        deliverableLanguage: 'java',
      }),
    ).toBe(false);
    expect(
      canOfferPlaygroundFromResult({
        deliverableType: null,
        deliverableLanguage: 'python',
      }),
    ).toBe(false);
    expect(
      canOfferPlaygroundFromResult({
        deliverableType: 'code_project',
        deliverableLanguage: 'javascript',
      }),
    ).toBe(false);
    expect(
      canOfferPlaygroundFromResult({
        deliverableType: 'code_project',
        deliverableLanguage: 'c',
      }),
    ).toBe(false);
    expect(
      canOfferPlaygroundFromResult({
        courseCode: '4220001611',
        deliverableType: 'code_project',
        deliverableLanguage: 'java',
      }),
    ).toBe(false);
  });

  it('bốn mã môn web luôn offer dù deliverable lệch', () => {
    expect(PLAYGROUND_COURSE_CODES.size).toBe(4);
    for (const courseCode of PLAYGROUND_COURSE_CODES) {
      expect(
        canOfferPlaygroundFromResult({
          courseCode,
          deliverableType: 'document',
          deliverableLanguage: 'javascript',
        }),
      ).toBe(true);
      expect(
        canOfferPlaygroundFromResult({
          courseCode,
          deliverableType: null,
          deliverableLanguage: null,
        }),
      ).toBe(true);
    }
  });
});
