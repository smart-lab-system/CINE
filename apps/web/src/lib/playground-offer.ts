/**
 * Khi nào hiện nút Chạy thử trên bàn chấm.
 *
 * Console (c/cpp/java/python) chạy được từ file lẻ. JS/TS/Node chỉ khi
 * `code_project` (zip có package.json / HTML) - one_shot script JS không có runner.
 */

const PLAYGROUND_CONSOLE_LANGS = new Set(['c', 'cpp', 'java', 'python']);

const PLAYGROUND_PROJECT_LANGS = new Set(['javascript', 'typescript', 'node']);

export function canOfferPlaygroundFromResult(opts: {
  deliverableType?: string | null;
  deliverableLanguage?: string | null;
}): boolean {
  const lang = opts.deliverableLanguage?.trim().toLowerCase() ?? '';
  if (PLAYGROUND_CONSOLE_LANGS.has(lang)) return true;
  if (opts.deliverableType === 'code_project') {
    if (!lang) return true;
    return PLAYGROUND_CONSOLE_LANGS.has(lang) || PLAYGROUND_PROJECT_LANGS.has(lang);
  }
  return false;
}
