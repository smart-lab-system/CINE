import type { RubricCoverageEntry } from '../../grading/rules/rubric-coverage';
import type { RubricGroupIntent } from '../../grading/rules/rubric-group-intents';
import { ExecResult, INLINE_MAX_CHARS } from '../../sandbox/contract';
import { normalizeLines } from '../../sandbox-worker/comparators';

/**
 * Lõi THUẦN của sinh thước (G2b-R Task 3): lọc đề xuất của LLM, đọc kết quả hai lượt chạy đáp án, kiểm ví dụ trong đề.
 * Không I/O, không DB, không model — để mỗi luật của spec §4.4 có một test đơn vị trực tiếp.
 *
 * Nguyên tắc xuyên suốt (spec §3 luật 1, 3): output mong đợi CHỈ đến từ lượt chạy đáp án, không bao giờ từ văn bản của
 * LLM; ca nào không chứng minh được nó nằm trong đề, hay không chạy ổn định, bị BỎ trước khi giảng viên thấy.
 */

/** Một ca LLM đề xuất: KHÔNG có output mong đợi — output lấy từ chạy đáp án. */
export interface CaseProposal {
  name: string;
  group: string;
  input: string;
  /** Câu trong đề biện minh cho ca này (khuôn dạng, ràng buộc, ví dụ). */
  quote: string;
  /** LLM tự khai output của input này có duy nhất không (false: nhiều đáp án đúng, ví dụ in thứ tự bất kỳ). */
  answerIsUnique: boolean;
}

export interface ExampleProposal {
  input: string;
  output: string;
  quote: string;
}

export interface RulerProposal {
  /** null khi sinh từ đáp án của giảng viên (LLM chỉ đề xuất input). */
  modelAnswer: string | null;
  examples: ExampleProposal[];
  cases: CaseProposal[];
  /** Java: tên phương thức đáp án mà bộ chạy gọi (`harness.method`). null với cpp và python. */
  harnessMethod: string | null;
}

export interface KeptCase {
  key: string;
  group: string;
  input: string;
  quote: string;
}

/** Ca bị bỏ. `reason` KHÔNG chứa nội dung input; `input` ở lại để lưu vào gói kèm `auto_dropped_reason`. */
export interface DroppedCase {
  name: string;
  key: string;
  group: string;
  input: string;
  reason: string;
}

export interface DroppedRef {
  name: string;
  reason: string;
}

/** `execJob.cases.max(200)`. */
export const MAX_CASES = 200;
/** Dưới số này, hoặc dưới nửa số ca đề xuất, gói bị cảnh báo thiếu độ phủ (spec §4.4 bước 10, D-F). */
export const MIN_USEFUL_CASES = 5;
/** `stdout` của một ca bị worker cắt ở 64 KiB (`execResult.cases[].stdout.max(65_536)`): chạm trần là output không toàn vẹn. */
export const STDOUT_LIMIT = 65_536;
/** Input từ độ dài này coi là "ca lớn" khi kiểm độ phủ. */
export const LARGE_INPUT_CHARS = 1_000;
/** Trích dẫn ngắn hơn số này không chứng minh gì (một ký tự khớp mọi đề). */
const MIN_QUOTE_CHARS = 10;
const MAX_KEY_CHARS = 64;
const MAX_GROUP_CHARS = 100;
const DEFAULT_GROUP = 'co_ban';

/** NFC, gộp mọi khoảng trắng thành một dấu cách, cắt hai đầu — cùng cách với `evidence-check.ts`. */
export function normalizeForQuote(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** Trích dẫn có THẬT SỰ nằm trong đề không (sau chuẩn hoá hai phía). Quá ngắn thì không tính. */
export function quoteAppearsInStatement(quote: string, statement: string): boolean {
  const q = normalizeForQuote(quote);
  return q.length >= MIN_QUOTE_CHARS && normalizeForQuote(statement).includes(q);
}

/** Bỏ dấu và đổi `đ`: NFD không tách `đ` ra khỏi `d`, nên phải đổi riêng. */
function asciiFold(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
}

/** Slug của một tên nhóm: chữ thường không dấu, gạch dưới; RỖNG khi không còn chữ hay số nào. */
export function groupSlug(raw: string): string {
  return asciiFold(raw).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, MAX_GROUP_CHARS);
}

/** Tên nhóm của ca: slug thường, gạch dưới; rỗng thì `co_ban`. Khớp `CHECK (length("group") BETWEEN 1 AND 100)`. */
export function normalizeGroup(raw: string): string {
  const slug = groupSlug(raw);
  return slug === '' ? DEFAULT_GROUP : slug;
}

export interface RubricGroupMap {
  /** Slug do `normalizeGroup` cho ra → chuỗi nhóm ĐÚNG của luật (nếu có luật nhóm đó), không thì chính slug. */
  resolve(group: string): string;
  /** Các nhóm của rubric chuẩn hoá ra CÙNG một slug: chỉ nhóm đứng trước (theo thứ tự chuỗi) nhận ca. `groups` theo thứ tự chuỗi. */
  collisions: { slug: string; groups: string[] }[];
}

/**
 * Chấm so nhóm bằng `c.group === p.group` (`decision/predicates.ts`): ca của nhóm rubric phải mang ĐÚNG chuỗi nhóm của luật
 * ("Biên âm"), không phải slug mà model và `normalizeGroup` cho ra ("bien_am"). Hàm này dựng phép ánh xạ ngược.
 * Nhóm không còn chữ nào sau chuẩn hoá ("???") và nhóm dài quá `MAX_GROUP_CHARS` (DB từ chối) KHÔNG gán được: không nhận ca
 * nào, kể cả ca `co_ban` — `rubricCoverageWarnings` nêu chúng.
 */
export function buildRubricGroupMap(intents: RubricGroupIntent[]): RubricGroupMap {
  const bySlug = new Map<string, string[]>();
  for (const { group } of intents) {
    const slug = groupSlug(group);
    if (slug === '' || group.length > MAX_GROUP_CHARS) continue;
    const list = bySlug.get(slug);
    if (list) list.push(group);
    else bySlug.set(slug, [group]);
  }
  const winner = new Map<string, string>();
  const collisions: RubricGroupMap['collisions'] = [];
  for (const [slug, groups] of bySlug) {
    const sorted = [...new Set(groups)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    winner.set(slug, sorted[0]);
    if (sorted.length > 1) collisions.push({ slug, groups: sorted });
  }
  collisions.sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  return { resolve: (group) => winner.get(group) ?? group, collisions };
}

/** Khoá ca khớp `^[A-Za-z0-9_-]{1,64}$` (CHECK của DB), duy nhất trong gói bằng hậu tố -2, -3. */
function uniqueKey(name: string, index: number, taken: Set<string>): string {
  const base = asciiFold(name).replace(/[^a-z0-9_-]+/g, '-').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '').slice(0, MAX_KEY_CHARS);
  let key = base === '' ? `ca-${index + 1}` : base;
  for (let n = 2; taken.has(key); n++) {
    const suffix = `-${n}`;
    key = `${(base === '' ? `ca-${index + 1}` : base).slice(0, MAX_KEY_CHARS - suffix.length)}${suffix}`;
  }
  taken.add(key);
  return key;
}

/**
 * Java (spec 5.6): input của ca là MẢNG JSON các đối số của phương thức. Không phải mảng thì bộ chạy không nạp được đối số,
 * nên ca bị bỏ ngay, trước khi tốn một lượt chạy. Trả lý do, hoặc null nếu hợp lệ. Lý do KHÔNG chứa nội dung input.
 */
export function javaArgsProblem(input: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch {
    return 'đối số Java không phải JSON hợp lệ (cần một mảng JSON các đối số)';
  }
  return Array.isArray(parsed) ? null : 'đối số Java phải là mảng JSON (ví dụ [5, [1, 2]])';
}

/**
 * Lọc TRƯỚC khi chạy (spec §4.4 bước 5). Một ca bị bỏ nếu: không trích được đề; đáp án không duy nhất (gói chưa có bộ so
 * sánh cho nó); input quá 4 MiB; input sai khuôn của ngôn ngữ (`inputProblem`, chỉ Java); hay vượt trần số ca. Thứ tự đề xuất
 * của LLM được giữ. `limit` là số ca tối đa còn được phép (đã trừ chỗ của các ví dụ trong đề, vì chúng chạy chung job).
 */
export function prefilterCases(
  proposed: CaseProposal[],
  statement: string,
  limit: number,
  inputProblem: (input: string) => string | null = () => null,
): { kept: KeptCase[]; dropped: DroppedCase[] } {
  const taken = new Set<string>();
  const kept: KeptCase[] = [];
  const dropped: DroppedCase[] = [];
  proposed.forEach((c, index) => {
    const key = uniqueKey(c.name, index, taken);
    const group = normalizeGroup(c.group);
    // Input của ca bị bỏ đi vào gói để giảng viên xem, nên cũng không được mang NUL (xem dòng kiểm NUL bên dưới).
    const drop = (reason: string) => dropped.push({ name: c.name, key, group, input: c.input.replace(/\u0000/g, '\\0'), reason });
    if (!quoteAppearsInStatement(c.quote, statement)) return drop('không trích được câu nào trong đề');
    // Postgres `text` từ chối \u0000: một ca như vậy làm lệnh ghi gói hỏng (500) SAU khi đã tốn tiền model.
    if (c.input.includes('\u0000')) return drop('input chứa ký tự NUL (cơ sở dữ liệu không lưu được)');
    const shape = inputProblem(c.input);
    if (shape !== null) return drop(shape);
    if (!c.answerIsUnique) return drop('đáp án không duy nhất và gói chưa có bộ so sánh phù hợp');
    if (c.input.length > INLINE_MAX_CHARS) return drop('input vượt 4 MiB');
    if (kept.length >= limit) return drop(`vượt trần ${limit} ca của một job`);
    kept.push({ key, group, input: c.input, quote: c.quote });
  });
  return { kept, dropped };
}

/**
 * Hai lượt chạy đáp án (D-C) thành output ỔN ĐỊNH của từng ca. Ca bị bỏ khi: thiếu kết quả; một lượt crash, timeout,
 * hết đệ quy; output chạm trần 64 KiB; hay hai lượt cho output khác nhau (nondeterministic). Không bao giờ ghi một output
 * rỗng thay cho "không chạy được".
 */
export function interpretRuns(first: ExecResult, second: ExecResult, wanted: string[]): { stable: Map<string, string>; dropped: DroppedRef[] } {
  const byName = (r: ExecResult) => new Map(r.cases.map((c) => [c.name, c]));
  const a = byName(first);
  const b = byName(second);
  const stable = new Map<string, string>();
  const dropped: DroppedRef[] = [];
  for (const name of wanted) {
    const x = a.get(name);
    const y = b.get(name);
    if (!x || !y) {
      dropped.push({ name, reason: 'không có kết quả từ worker' });
      continue;
    }
    const bad = [x, y].find((c) => c.status !== 'ran' && c.status !== 'pass');
    if (bad) {
      dropped.push({ name, reason: bad.status === 'output_limit' ? 'output vượt 64 KiB' : `trạng thái ${bad.status} khi chạy đáp án` });
      continue;
    }
    if (x.stdout === null || y.stdout === null) {
      dropped.push({ name, reason: 'worker không trả stdout' });
      continue;
    }
    if (x.stdout.includes('\u0000') || y.stdout.includes('\u0000')) {
      dropped.push({ name, reason: 'output chứa ký tự NUL (cơ sở dữ liệu không lưu được)' });
      continue;
    }
    if (x.stdout.length >= STDOUT_LIMIT || y.stdout.length >= STDOUT_LIMIT) {
      dropped.push({ name, reason: 'output vượt 64 KiB' });
      continue;
    }
    if (x.stdout !== y.stdout) {
      dropped.push({ name, reason: 'nondeterministic: hai lượt chạy cho output khác nhau' });
      continue;
    }
    stable.set(name, x.stdout);
  }
  return { stable, dropped };
}

/**
 * So output đúng như comparator `exact` của worker (dùng chính `normalizeLines` của nó): bỏ CRLF, dấu cách và tab cuối dòng, các
 * dòng trống cuối. KHÔNG lỏng hơn: lỏng hơn thì ví dụ "khớp" ở bước này mà bài chấm sau đó bắt lệch.
 */
export function sameOutput(a: string, b: string): boolean {
  return normalizeLines(a).join('\n') === normalizeLines(b).join('\n');
}

const MAX_LISTED = 10;
const MAX_NAME_CHARS = 60;

/** Danh sách ca bị bỏ cho thông điệp trả giảng viên: vài ca đầu, mỗi tên cắt ngắn, kèm số ca còn lại. Tên ca do model đặt (tới 200 ký tự, tới 500 ca). */
export function describeDropped(dropped: DroppedRef[]): string {
  const clip = (name: string) => (name.length > MAX_NAME_CHARS ? name.slice(0, MAX_NAME_CHARS) + '…' : name);
  const shown = dropped.slice(0, MAX_LISTED).map((d) => clip(d.name) + ': ' + d.reason);
  const rest = dropped.length - shown.length;
  return rest > 0 ? shown.join('; ') + '; … và ' + rest + ' ca khác' : shown.join('; ');
}

export interface ExampleMismatch {
  index: number;
  input: string;
  expected: string;
  actual: string;
}

/**
 * Ví dụ tối thiểu phải có tổng từ (input + output) từ này trở lên. Ví dụ một số như "1 → 1" trùng với mọi chữ số trong đề, nên
 * khớp nó không chứng minh gì: model bịa được cặp như vậy, và đáp án in đúng số đó là "khớp".
 */
export const MIN_EXAMPLE_TOKENS = 3;
const TOKEN_CHAR = /[\p{L}\p{N}_]/u;

const tokensOf = (text: string): number => (text === '' ? 0 : text.split(' ').length);

/**
 * Vị trí đầu tiên của `needle` trong `haystack` (từ `from` trở đi) mà hai đầu KHÔNG dính chữ/số: "2 3" không khớp bên trong
 * "12 3 4". Trả -1 khi không có.
 */
function indexOfWhole(haystack: string, needle: string, from: number): number {
  let at = haystack.indexOf(needle, from);
  while (at !== -1) {
    const before = at === 0 ? '' : haystack.charAt(at - 1);
    const after = haystack.charAt(at + needle.length);
    if ((before === '' || !TOKEN_CHAR.test(before)) && (after === '' || !TOKEN_CHAR.test(after))) return at;
    at = haystack.indexOf(needle, at + 1);
  }
  return -1;
}

/**
 * Ví dụ này có THẬT trong đề không? Câu trích phải nằm trong đề VÀ chính input và output của ví dụ phải nằm trong câu trích
 * dưới dạng token nguyên, input trước output, và tổng hai bên đủ `MIN_EXAMPLE_TOKENS` từ. Chỉ kiểm câu trích thì không đủ: model
 * tự bịa một cặp vào/ra, trích một câu chung chung của đề, rồi viết đáp án khớp với cặp bịa đó — thước thành `verified` mà không
 * bước nào kiểm gì ngoài chính model. Ví dụ có output rỗng không chứng minh gì.
 */
export function exampleIsInStatement(example: ExampleProposal, statement: string): boolean {
  if (!quoteAppearsInStatement(example.quote, statement)) return false;
  const quote = normalizeForQuote(example.quote);
  const input = normalizeForQuote(example.input);
  const output = normalizeForQuote(example.output);
  if (output === '') return false;
  if (tokensOf(input) + tokensOf(output) < MIN_EXAMPLE_TOKENS) return false;
  let from = 0;
  if (input !== '') {
    const at = indexOfWhole(quote, input, 0);
    if (at === -1) return false;
    from = at + input.length;
  }
  return indexOfWhole(quote, output, from) !== -1;
}

/**
 * Đáp án chạy thật phải tái tạo đúng các ví dụ vào/ra TRONG ĐỀ (spec §4.6). Ví dụ không có thật trong đề (`exampleIsInStatement`)
 * thì không được tin và không tính. Ví dụ mà đáp án không in ra gì tính là lệch, không âm thầm bỏ qua.
 * Hệ thống KHÔNG kết luận đáp án sai khi lệch: ví dụ trong đề có thể sai chính tả, nên chỉ báo để giảng viên xem.
 */
export function checkExamples(
  examples: ExampleProposal[],
  statement: string,
  stdoutOf: (index: number) => string | null,
): { checked: number; mismatches: ExampleMismatch[] } {
  let checked = 0;
  const mismatches: ExampleMismatch[] = [];
  examples.forEach((ex, index) => {
    if (!exampleIsInStatement(ex, statement)) return;
    checked += 1;
    const actual = stdoutOf(index);
    if (actual === null || !sameOutput(actual, ex.output)) {
      mismatches.push({ index, input: ex.input, expected: ex.output, actual: actual ?? '' });
    }
  });
  return { checked, mismatches };
}

/**
 * Cảnh báo độ phủ kèm danh sách ca bị bỏ; không chặn ghi gói (giảng viên thêm ca bằng route tạo gói có sẵn).
 * `hasRubricGroups`: rubric có nhóm test của riêng nó — khi đó nhóm "bien" không còn là chuẩn, nên không báo thiếu nó
 * (`rubricCoverageWarnings` báo theo nhóm của rubric).
 */
export function coverageWarnings(
  proposedCount: number,
  kept: { group: string; input: string }[],
  dropped: DroppedRef[],
  hasRubricGroups = false,
): string[] {
  const warnings: string[] = [];
  if (kept.length < MIN_USEFUL_CASES || kept.length * 2 < proposedCount) {
    const list = describeDropped(dropped);
    warnings.push(
      `Chỉ còn ${kept.length}/${proposedCount} ca sau khi lọc${list ? ` — ca bị bỏ: ${list}` : ''}. Hãy thêm ca bằng route tạo gói test.`,
    );
  }
  if (!hasRubricGroups && !kept.some((c) => c.group === 'bien')) warnings.push('Thiếu ca nhóm bien (biên).');
  if (!kept.some((c) => c.group === 'lon' || c.input.length >= LARGE_INPUT_CHARS)) {
    warnings.push(`Thiếu ca lớn (input từ ${LARGE_INPUT_CHARS} ký tự hoặc nhóm lon).`);
  }
  return warnings;
}

/**
 * Cảnh báo theo nhóm của rubric. Nhóm vắng trong gói được chấm là "chưa đo" (không trừ điểm, không gắn cờ), nên một luật
 * không có ca nào lặng lẽ không bao giờ hoạt động — đây là chỗ duy nhất giảng viên được báo điều đó lúc chuẩn bị gói.
 * `collisions`: nhóm chuẩn hoá cùng slug (xem `buildRubricGroupMap`); nhóm thua không nhận ca nên không báo thêm câu "0 ca" cho nó.
 */
export function rubricCoverageWarnings(coverage: RubricCoverageEntry[], collisions: RubricGroupMap['collisions']): string[] {
  const warnings: string[] = [];
  const losers = new Set(collisions.flatMap((c) => c.groups.slice(1)));
  for (const c of collisions) {
    const [first, ...skipped] = c.groups;
    warnings.push(
      `Các nhóm ${c.groups.map((g) => `"${g}"`).join(' và ')} của rubric cùng chuẩn hoá thành "${c.slug}": ca sinh ra được gán cho nhóm "${first}", nhóm ${skipped.map((g) => `"${g}"`).join(', ')} bị bỏ qua (đổi tên một nhóm trong luật để tách chúng).`,
    );
  }
  for (const e of coverage) {
    const keys = e.ruleKeys.join(', ');
    if (groupSlug(e.group) === '' || e.group.length > MAX_GROUP_CHARS) {
      warnings.push(
        `Nhóm "${e.group}" của luật ${keys} không tự gán được cho ca sinh ra (không có chữ hay số nào, hoặc dài quá ${MAX_GROUP_CHARS} ký tự): hãy thêm ca nhóm này bằng route tạo gói test, nếu không luật sẽ không đo được.`,
      );
    } else if (e.caseCount === 0 && !losers.has(e.group)) {
      warnings.push(
        `Luật ${keys} đo bằng nhóm "${e.group}" nhưng gói chưa có ca nào ở nhóm này: luật sẽ không đo được cho tới khi gói có ca nhóm "${e.group}".`,
      );
    }
  }
  return warnings;
}
