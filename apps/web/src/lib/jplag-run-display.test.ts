import {
  formatJplagRunError,
  isNoNormalizedSnippetError,
  jplagProfileErrorNote,
  jplagRunStatusLabel,
  JPLAG_UNSUPPORTED_EXTENSION_FORMAT_LABEL,
} from './jplag-run-display';

describe('jplag-run-display', () => {
  it('maps no_normalized_snippet to unsupported format label', () => {
    const err = 'no_normalized_snippet: Extension không có snippet đã chuẩn hóa.';
    expect(isNoNormalizedSnippetError(err)).toBe(true);
    expect(formatJplagRunError(err)).toBe(JPLAG_UNSUPPORTED_EXTENSION_FORMAT_LABEL);
    expect(jplagRunStatusLabel('failed', err)).toBe(JPLAG_UNSUPPORTED_EXTENSION_FORMAT_LABEL);
  });

  it('labels partial completed runs', () => {
    expect(jplagRunStatusLabel('completed', null)).toBe('Xong');
    expect(
      jplagRunStatusLabel('completed', 'language: SWC không transform được a.jsx'),
    ).toBe('Xong (một phần)');
  });

  it('extracts language profile note from dual error', () => {
    expect(
      jplagProfileErrorNote('language: SWC không transform được x.jsx (javascript): boom', 'language'),
    ).toBe('SWC không transform được x.jsx (javascript): boom');
    expect(jplagProfileErrorNote('language: boom', 'text')).toBeNull();
  });
});
