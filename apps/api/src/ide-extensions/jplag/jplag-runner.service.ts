import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { NormalizedSourceItem } from '../normalize/snippet-normalize';
import {
  type JplagAutoDetectLanguage,
  type JplagDemoLanguage,
  type JplagDemoProfile,
  type JplagDemoRunProfile,
  detectJplagLanguagesFromPaths,
  jplagCliLanguage,
  jplagCliSuffixes,
  jplagCliSuffixesForLanguages,
  jplagDemoDefaultExt,
  jplagLanguageFromPath,
  resolveJplagJarPath,
  resolveJplagJavaBin,
  resolveJplagMinTokens,
  resolveJplagTimeoutMs,
  toRunProfile,
} from './jplag.constants';
import {
  type JplagParsedComparison,
  parseJplagReportBuffer,
} from './jplag-report-parse';
import { transformSourceForJplag } from './swc-transform-for-jplag';

export type JplagCompareFile = {
  path: string;
  content: string;
};

export type JplagRunnerRunResult = {
  profile: JplagDemoRunProfile;
  cliLanguage: string;
  similarity: number;
  firstSubmission: string | null;
  secondSubmission: string | null;
  extensionFileCount: number;
  compareFileCount: number;
  reportBuffer: Buffer;
  comparison: {
    files: JplagParsedComparison['files'];
    matches: JplagParsedComparison['matches'];
  } | null;
};

export type JplagProfileError = {
  profile: JplagDemoRunProfile;
  message: string;
};

export type JplagDualComparisonResult = {
  /** Primary language: highest compare-file weight (tie → higher similarity). */
  language: JplagDemoLanguage;
  /** Public runs: text (if any) + primary language run (weighted headline uses languageRuns). */
  runs: JplagRunnerRunResult[];
  /** Every successful per-language native/SWC run. */
  languageRuns: JplagRunnerRunResult[];
  /** Weighted average of languageRuns by compareFileCount; null if none. */
  weightedSimilarity: number | null;
  /** Profiles that failed (e.g. SWC) while others may still succeed. */
  profileErrors: JplagProfileError[];
};

export type JplagDualComparisonInput = {
  /**
   * @deprecated Ignored - languages are auto-detected from compare file paths.
   * Kept optional for call-site compatibility during migration.
   */
  language?: JplagDemoLanguage;
  extensionItems: NormalizedSourceItem[];
  compareFiles: JplagCompareFile[];
  /** Defaults to `['text', 'swc']`. */
  profiles?: JplagDemoProfile[];
};

/** Nest HttpException often puts the user message on getResponse(), not .message. */
export function jplagErrorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'getResponse' in error) {
    const res = (error as { getResponse: () => unknown }).getResponse();
    if (typeof res === 'string' && res.trim()) return res;
    if (res && typeof res === 'object' && 'message' in res) {
      const msg = (res as { message: unknown }).message;
      if (typeof msg === 'string' && msg.trim()) return msg;
      if (Array.isArray(msg) && msg.length > 0) return msg.map(String).join('; ');
    }
  }
  if (error instanceof Error && error.message.trim()) return error.message;
  return String(error);
}

@Injectable()
export class JplagRunnerService {
  private readonly logger = new Logger(JplagRunnerService.name);

  async assertRuntime(): Promise<{ javaBin: string; jarPath: string }> {
    const jarPath = resolveJplagJarPath();
    const javaBin = resolveJplagJavaBin();
    try {
      await fs.access(jarPath);
    } catch {
      throw new ServiceUnavailableException(
        `Không tìm thấy JPlag JAR tại ${jarPath}. Đặt JPLAG_JAR_PATH (xem .env.example).`,
      );
    }
    try {
      await this.execCapture(javaBin, ['-version'], 10_000);
    } catch (error) {
      throw new ServiceUnavailableException(
        `Không chạy được Java (${javaBin}): ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    return { javaBin, jarPath };
  }

  /**
   * Auto-detect languages from compare paths, run text once + language per detected
   * lang. Headline language similarity is weighted by compare file counts.
   * Isolates per-profile / per-lang failures. Caller owns Storage upload / DB persist.
   */
  async runDualComparison(
    input: JplagDualComparisonInput,
  ): Promise<JplagDualComparisonResult> {
    const { extensionItems, compareFiles } = input;
    const profiles = input.profiles ?? (['text', 'swc'] as JplagDemoProfile[]);
    const { javaBin, jarPath } = await this.assertRuntime();

    if (extensionItems.length === 0) {
      throw new BadRequestException('Không có snippet extension để so sánh.');
    }

    const allowlisted = compareFiles.filter((f) => jplagLanguageFromPath(f.path) != null);
    if (allowlisted.length === 0) {
      throw new BadRequestException(
        'Không có file compare thuộc java / c·c++ / js / ts để so sánh.',
      );
    }

    const detected = detectJplagLanguagesFromPaths(allowlisted.map((f) => f.path));
    if (detected.length === 0) {
      throw new BadRequestException(
        'Không nhận diện được ngôn ngữ JPlag từ đuôi file so sánh.',
      );
    }

    const partitions = partitionCompareFilesByLanguage(allowlisted);
    const runs: JplagRunnerRunResult[] = [];
    const languageRuns: JplagRunnerRunResult[] = [];
    const profileErrors: JplagProfileError[] = [];

    if (profiles.includes('text')) {
      const workRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'cine-jplag-text-'));
      try {
        runs.push(
          await this.runSingleProfile({
            workRoot,
            javaBin,
            jarPath,
            language: detected[0]!,
            profile: 'text',
            extensionItems,
            compareFiles: allowlisted,
            textLanguages: detected,
            matchAnyDetectedLanguage: true,
          }),
        );
      } catch (error) {
        const message = jplagErrorMessage(error).slice(0, 2000);
        profileErrors.push({ profile: 'text', message });
        this.logger.warn(`JPlag profile text failed: ${message}`);
      } finally {
        await fs.rm(workRoot, { recursive: true, force: true }).catch((err) => {
          this.logger.warn(
            `Không xóa workdir JPlag: ${err instanceof Error ? err.message : String(err)}`,
          );
        });
      }
    }

    if (profiles.includes('swc')) {
      for (const lang of detected) {
        const part = partitions.get(lang) ?? [];
        if (part.length === 0) continue;
        const workRoot = await fs.mkdtemp(path.join(os.tmpdir(), `cine-jplag-${lang}-`));
        try {
          languageRuns.push(
            await this.runSingleProfile({
              workRoot,
              javaBin,
              jarPath,
              language: lang,
              profile: 'swc',
              extensionItems,
              compareFiles: part,
            }),
          );
        } catch (error) {
          const message = `${lang}: ${jplagErrorMessage(error)}`.slice(0, 2000);
          profileErrors.push({ profile: 'language', message });
          this.logger.warn(`JPlag profile language (${lang}) failed: ${message}`);
        } finally {
          await fs.rm(workRoot, { recursive: true, force: true }).catch((err) => {
            this.logger.warn(
              `Không xóa workdir JPlag: ${err instanceof Error ? err.message : String(err)}`,
            );
          });
        }
      }

      const primary = pickPrimaryLanguageRun(languageRuns);
      if (primary) {
        const weighted = weightedLanguageSimilarity(languageRuns);
        runs.push(
          weighted == null
            ? primary
            : {
                ...primary,
                similarity: weighted,
              },
        );
      }
    }

    if (runs.length === 0) {
      const detail =
        profileErrors.map((e) => `${e.profile}: ${e.message}`).join(' | ') ||
        'Không có profile JPlag nào chạy được.';
      throw new BadRequestException(detail.slice(0, 2000));
    }

    const primaryRun = pickPrimaryLanguageRun(languageRuns);
    const language: JplagDemoLanguage =
      (primaryRun && isJplagAutoDetectCli(primaryRun.cliLanguage)
        ? primaryRun.cliLanguage
        : detected[0]!) ?? detected[0]!;

    return {
      language,
      runs,
      languageRuns,
      weightedSimilarity: weightedLanguageSimilarity(languageRuns),
      profileErrors,
    };
  }

  private async runSingleProfile(opts: {
    workRoot: string;
    javaBin: string;
    jarPath: string;
    language: JplagDemoLanguage;
    profile: JplagDemoProfile;
    extensionItems: NormalizedSourceItem[];
    compareFiles: JplagCompareFile[];
    /** When set (text multi-lang), combined `-p` suffixes. */
    textLanguages?: readonly JplagDemoLanguage[];
    /** Text: include snippets for any detected language / null language. */
    matchAnyDetectedLanguage?: boolean;
  }): Promise<JplagRunnerRunResult> {
    const {
      workRoot,
      javaBin,
      jarPath,
      language,
      profile,
      extensionItems,
      compareFiles,
      textLanguages,
      matchAnyDetectedLanguage,
    } = opts;

    const submissions = path.join(workRoot, 'submissions');
    const extensionDir = path.join(submissions, 'extension');
    const compareDir = path.join(submissions, 'compare');
    await fs.mkdir(extensionDir, { recursive: true });
    await fs.mkdir(compareDir, { recursive: true });

    // SWC only when compare tree has JSX/TSX; plain JS/TS uses native `-l` as-is.
    const applySwcTransform =
      profile === 'swc' && compareSourcesNeedSwcTransform(compareFiles.map((f) => f.path));

    const extensionFileCount = await this.writeExtensionSide(
      extensionDir,
      extensionItems,
      language,
      profile,
      applySwcTransform,
      matchAnyDetectedLanguage ? textLanguages ?? [language] : undefined,
    );
    if (extensionFileCount === 0) {
      throw new BadRequestException(
        `Không có snippet nào ghi được cho ngôn ngữ ${language} (profile ${profile}).`,
      );
    }

    const compareFileCount = await this.writeCompareFiles(
      compareDir,
      compareFiles,
      language,
      profile,
      applySwcTransform,
    );
    if (compareFileCount === 0) {
      throw new BadRequestException(
        `Không có file compare hợp lệ cho ngôn ngữ ${language} (profile ${profile}).`,
      );
    }

    const suffixes =
      profile === 'text' && textLanguages && textLanguages.length > 0
        ? jplagCliSuffixesForLanguages(textLanguages, 'text')
        : jplagCliSuffixes(language, profile);

    await this.runJplag(javaBin, jarPath, language, profile, workRoot, suffixes);

    const reportPath = path.join(workRoot, 'out.jplag');
    const reportBuffer = await fs.readFile(reportPath);
    let comparison: JplagParsedComparison;
    try {
      comparison = await parseJplagReportBuffer(reportBuffer);
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Không parse được report JPlag.',
      );
    }

    return {
      profile: toRunProfile(profile),
      cliLanguage: jplagCliLanguage(language, profile),
      similarity: comparison.similarity,
      firstSubmission: comparison.firstSubmission,
      secondSubmission: comparison.secondSubmission,
      extensionFileCount,
      compareFileCount,
      reportBuffer,
      comparison: {
        files: comparison.files,
        matches: comparison.matches,
      },
    };
  }

  private async writeExtensionSide(
    dir: string,
    items: NormalizedSourceItem[],
    language: JplagDemoLanguage,
    profile: JplagDemoProfile,
    applySwcTransform: boolean,
    matchLanguages?: readonly JplagDemoLanguage[],
  ): Promise<number> {
    const allowed = matchLanguages ? new Set(matchLanguages) : null;
    let count = 0;
    for (const item of items) {
      if (item.language) {
        const mapped = mapContributeLanguage(item.language);
        if (mapped) {
          if (allowed) {
            if (!allowed.has(mapped)) continue;
          } else if (mapped !== language) {
            continue;
          }
        }
      }
      const mappedLang = item.language ? mapContributeLanguage(item.language) : null;
      const writeLang = mappedLang ?? language;
      const writeExt = jplagDemoDefaultExt(writeLang, profile);
      const safe = item.id.replace(/[^A-Za-z0-9._-]+/g, '-') || `snippet-${count}`;
      const body = prepareSourceForJplag(
        item.content,
        writeLang,
        profile,
        `${safe}${writeExt}`,
        applySwcTransform,
      );
      await fs.writeFile(path.join(dir, `${safe}${writeExt}`), body, 'utf8');
      count += 1;
    }
    return count;
  }

  private async writeCompareFiles(
    dir: string,
    files: JplagCompareFile[],
    language: JplagDemoLanguage,
    profile: JplagDemoProfile,
    applySwcTransform: boolean,
  ): Promise<number> {
    let count = 0;
    for (const file of files) {
      const rel = sanitizeRelativePath(file.path);
      if (!rel) continue;
      const staged = stageCompareRelativePath(rel, language, profile, applySwcTransform);
      const dest = path.join(dir, ...staged.split('/'));
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(
        dest,
        prepareSourceForJplag(file.content, language, profile, staged, applySwcTransform),
        'utf8',
      );
      count += 1;
    }
    return count;
  }

  private async runJplag(
    javaBin: string,
    jarPath: string,
    language: JplagDemoLanguage,
    profile: JplagDemoProfile,
    workRoot: string,
    suffixesOverride?: string | null,
  ): Promise<void> {
    const cliLang = jplagCliLanguage(language, profile);
    const suffixes =
      suffixesOverride !== undefined ? suffixesOverride : jplagCliSuffixes(language, profile);
    const minTokens = resolveJplagMinTokens();
    const jarAbs = path.resolve(jarPath);
    const args = [
      '--enable-native-access=ALL-UNNAMED',
      '-jar',
      jarAbs,
      '--mode',
      'RUN',
      '--skip-version-check',
      '-l',
      cliLang,
      '-t',
      String(minTokens),
      '-r',
      'out',
    ];
    if (suffixes) {
      args.push('-p', suffixes);
    }
    args.push('submissions');

    const timeout = resolveJplagTimeoutMs();
    this.logger.log(`JPlag (cwd=${workRoot}): ${javaBin} ${args.join(' ')}`);
    const { code, stderr, stdout } = await this.execCapture(javaBin, args, timeout, workRoot);
    const reportPath = path.join(workRoot, 'out.jplag');
    const reportExists = await fs
      .access(reportPath)
      .then(() => true)
      .catch(() => false);

    if (reportExists && !/different root|Unexpected end of JSON/i.test(`${stderr}\n${stdout}`)) {
      return;
    }
    if (reportExists) {
      this.logger.warn(
        `JPlag wrote report with warnings (exit ${code}); continuing if JSON is intact.`,
      );
      return;
    }

    const combined = `${stderr}\n${stdout}`;
    const errorLines = combined
      .split(/\r?\n/)
      .filter((line) => /\[ERROR\]/i.test(line) || /Not enough valid/i.test(line))
      .join('\n')
      .slice(0, 1500);
    throw new BadRequestException(
      `JPlag thất bại (${profile}, exit ${code}): ${
        errorLines || combined.slice(0, 1500) || 'không tạo được report'
      }`,
    );
  }

  private execCapture(
    command: string,
    args: string[],
    timeoutMs: number,
    cwd?: string,
  ): Promise<{ code: number | null; stdout: string; stderr: string }> {
    return new Promise((resolve, reject) => {
      const child = spawn(command, args, { windowsHide: true, cwd });
      let stdout = '';
      let stderr = '';
      const timer = setTimeout(() => {
        child.kill('SIGTERM');
        reject(new Error(`Timeout sau ${timeoutMs}ms`));
      }, timeoutMs);
      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8');
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8');
      });
      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ code, stdout, stderr });
      });
    });
  }
}

export function mapContributeLanguage(raw: string): JplagDemoLanguage | null {
  const v = raw.toLowerCase();
  if (v === 'javascript' || v === 'js' || v === 'jsx') return 'javascript';
  if (v === 'typescript' || v === 'ts' || v === 'tsx') return 'typescript';
  if (v === 'cpp' || v === 'c++' || v === 'c') return 'cpp';
  if (v === 'python' || v === 'python3' || v === 'py') return 'python3';
  if (v === 'java') return 'java';
  return null;
}

export function partitionCompareFilesByLanguage(
  files: JplagCompareFile[],
): Map<JplagAutoDetectLanguage, JplagCompareFile[]> {
  const map = new Map<JplagAutoDetectLanguage, JplagCompareFile[]>();
  for (const file of files) {
    const lang = jplagLanguageFromPath(file.path);
    if (!lang) continue;
    const list = map.get(lang);
    if (list) list.push(file);
    else map.set(lang, [file]);
  }
  return map;
}

/** Weighted mean by compareFileCount; null when no positive weights. */
export function weightedLanguageSimilarity(
  runs: ReadonlyArray<{ similarity: number; compareFileCount: number }>,
): number | null {
  let weightedSum = 0;
  let weightSum = 0;
  for (const run of runs) {
    const w = run.compareFileCount;
    if (!Number.isFinite(w) || w <= 0) continue;
    if (!Number.isFinite(run.similarity)) continue;
    weightedSum += run.similarity * w;
    weightSum += w;
  }
  if (weightSum <= 0) return null;
  return weightedSum / weightSum;
}

/** Highest compareFileCount; tie → higher similarity. */
export function pickPrimaryLanguageRun(
  runs: readonly JplagRunnerRunResult[],
): JplagRunnerRunResult | null {
  if (runs.length === 0) return null;
  return runs.reduce((best, cur) => {
    if (cur.compareFileCount > best.compareFileCount) return cur;
    if (cur.compareFileCount < best.compareFileCount) return best;
    return cur.similarity >= best.similarity ? cur : best;
  });
}

function isJplagAutoDetectCli(value: string): value is JplagAutoDetectLanguage {
  return (
    value === 'java' ||
    value === 'cpp' ||
    value === 'javascript' ||
    value === 'typescript'
  );
}

/** True when compare tree includes JSX/TSX that needs SWC before native `-l`. */
export function compareSourcesNeedSwcTransform(paths: Iterable<string>): boolean {
  for (const raw of paths) {
    const p = raw.replace(/\\/g, '/');
    if (/\.(jsx|tsx)$/i.test(p)) return true;
  }
  return false;
}

/**
 * SWC when profile=swc + JS/TS + applySwcTransform; otherwise passthrough.
 * `applySwcTransform` is false when compare sources have no `.jsx`/`.tsx`.
 */
export function prepareSourceForJplag(
  content: string,
  language: JplagDemoLanguage,
  profile: JplagDemoProfile,
  filenameHint?: string,
  applySwcTransform = true,
): string {
  if (
    !applySwcTransform ||
    profile !== 'swc' ||
    (language !== 'javascript' && language !== 'typescript')
  ) {
    return content;
  }
  try {
    return transformSourceForJplag(content, language, filenameHint);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    throw new BadRequestException(
      `SWC không transform được ${filenameHint ?? 'source'} (${language}): ${msg.slice(0, 500)}`,
    );
  }
}

/** Remap .jsx→.js / .tsx→.ts only when SWC transform is active. */
export function stageCompareRelativePath(
  rel: string,
  language: JplagDemoLanguage,
  profile: JplagDemoProfile,
  applySwcTransform = true,
): string {
  if (profile !== 'swc' || !applySwcTransform) return rel;
  if (language === 'javascript') {
    return rel.replace(/\.(jsx|mjs|cjs)$/i, '.js');
  }
  if (language === 'typescript') {
    return rel.replace(/\.tsx$/i, '.ts');
  }
  return rel;
}

/** Reject Zip Slip / absolute paths; return POSIX relative path or null. */
export function sanitizeRelativePath(entryName: string): string | null {
  if (!entryName || entryName.includes('\0')) return null;
  const p = entryName.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!p || p.endsWith('/')) return null;
  if (p.startsWith('/') || /^[A-Za-z]:/.test(p)) return null;
  const parts = p.split('/');
  const safe: string[] = [];
  for (const segment of parts) {
    if (!segment || segment === '.') continue;
    if (segment === '..') return null;
    safe.push(segment);
  }
  if (safe.length === 0) return null;
  return safe.join('/');
}

/** @deprecated Use sanitizeRelativePath */
export const sanitizeUploadRelativePath = sanitizeRelativePath;
