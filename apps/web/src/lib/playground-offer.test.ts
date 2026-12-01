import { describe, expect, it } from 'vitest';
import { canOfferPlaygroundFromResult } from './playground-offer';

describe('canOfferPlaygroundFromResult', () => {
  it('cho phép console languages', () => {
    expect(
      canOfferPlaygroundFromResult({
        deliverableType: 'document',
        deliverableLanguage: 'java',
      }),
    ).toBe(true);
    expect(
      canOfferPlaygroundFromResult({
        deliverableType: null,
        deliverableLanguage: 'python',
      }),
    ).toBe(true);
  });

  it('cho phép code_project JS/TS/Node', () => {
    expect(
      canOfferPlaygroundFromResult({
        deliverableType: 'code_project',
        deliverableLanguage: 'javascript',
      }),
    ).toBe(true);
    expect(
      canOfferPlaygroundFromResult({
        deliverableType: 'code_project',
        deliverableLanguage: 'typescript',
      }),
    ).toBe(true);
  });

  it('ẩn one_shot JS/TS và document không console', () => {
    expect(
      canOfferPlaygroundFromResult({
        deliverableType: 'document',
        deliverableLanguage: 'javascript',
      }),
    ).toBe(false);
    expect(
      canOfferPlaygroundFromResult({
        deliverableType: null,
        deliverableLanguage: 'typescript',
      }),
    ).toBe(false);
    expect(
      canOfferPlaygroundFromResult({
        deliverableType: 'document',
        deliverableLanguage: null,
      }),
    ).toBe(false);
  });
});
