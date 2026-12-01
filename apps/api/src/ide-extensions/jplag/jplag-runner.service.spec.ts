import { BadRequestException } from '@nestjs/common';
import {
  detectJplagLanguagesFromPaths,
  jplagLanguageFromPath,
} from './jplag.constants';
import {
  JplagRunnerService,
  compareSourcesNeedSwcTransform,
  jplagErrorMessage,
  mapContributeLanguage,
  partitionCompareFilesByLanguage,
  pickPrimaryLanguageRun,
  prepareSourceForJplag,
  sanitizeRelativePath,
  stageCompareRelativePath,
  weightedLanguageSimilarity,
} from './jplag-runner.service';

describe('jplag-runner staging helpers', () => {
  it('maps contribute languages', () => {
    expect(mapContributeLanguage('jsx')).toBe('javascript');
    expect(mapContributeLanguage('tsx')).toBe('typescript');
    expect(mapContributeLanguage('py')).toBe('python3');
    expect(mapContributeLanguage('unknown')).toBeNull();
  });

  it('sanitizes relative paths and rejects zip-slip', () => {
    expect(sanitizeRelativePath('src\\a.jsx')).toBe('src/a.jsx');
    expect(sanitizeRelativePath('../secret')).toBeNull();
    expect(sanitizeRelativePath('C:\\abs')).toBeNull();
    expect(sanitizeRelativePath('/abs')).toBe('abs'); // leading slash stripped → relative
  });

  it('auto-detects languages from paths (allowlist order)', () => {
    expect(jplagLanguageFromPath('a.py')).toBeNull();
    expect(detectJplagLanguagesFromPaths(['src/a.js'])).toEqual(['javascript']);
    expect(detectJplagLanguagesFromPaths(['A.java', 'b.js', 'c.cpp', 'x.py'])).toEqual([
      'java',
      'cpp',
      'javascript',
    ]);
    expect(detectJplagLanguagesFromPaths(['only.py'])).toEqual([]);
  });

  it('partitions compare files by language', () => {
    const map = partitionCompareFilesByLanguage([
      { path: 'Main.java', content: 'a' },
      { path: 'app.js', content: 'b' },
      { path: 'skip.py', content: 'c' },
    ]);
    expect([...map.keys()].sort()).toEqual(['java', 'javascript']);
    expect(map.get('java')?.map((f) => f.path)).toEqual(['Main.java']);
  });

  it('detects JSX/TSX only in compare paths', () => {
    expect(compareSourcesNeedSwcTransform(['src/a.js', 'lib/b.ts'])).toBe(false);
    expect(compareSourcesNeedSwcTransform(['src/a.jsx'])).toBe(true);
    expect(compareSourcesNeedSwcTransform(['src\\App.tsx'])).toBe(true);
  });

  it('computes weighted language similarity by compareFileCount', () => {
    expect(weightedLanguageSimilarity([])).toBeNull();
    expect(
      weightedLanguageSimilarity([
        { similarity: 0.4, compareFileCount: 2 },
        { similarity: 0.8, compareFileCount: 6 },
      ]),
    ).toBeCloseTo(0.7);
  });

  it('picks primary language by weight then similarity', () => {
    const primary = pickPrimaryLanguageRun([
      {
        profile: 'language',
        cliLanguage: 'java',
        similarity: 0.9,
        firstSubmission: null,
        secondSubmission: null,
        extensionFileCount: 1,
        compareFileCount: 2,
        reportBuffer: Buffer.from(''),
        comparison: null,
      },
      {
        profile: 'language',
        cliLanguage: 'javascript',
        similarity: 0.5,
        firstSubmission: null,
        secondSubmission: null,
        extensionFileCount: 1,
        compareFileCount: 6,
        reportBuffer: Buffer.from(''),
        comparison: null,
      },
    ]);
    expect(primary?.cliLanguage).toBe('javascript');
  });

  it('stages jsx→js only when SWC transform is active', () => {
    expect(stageCompareRelativePath('x.jsx', 'javascript', 'swc', true)).toBe('x.js');
    expect(stageCompareRelativePath('x.jsx', 'javascript', 'swc', false)).toBe('x.jsx');
    expect(stageCompareRelativePath('x.jsx', 'javascript', 'text')).toBe('x.jsx');
  });

  it('SWC-prepares JSX only when applySwcTransform is true', () => {
    const jsx = `const A = () => <div className="x">{'hi'}</div>;`;
    const swcOut = prepareSourceForJplag(jsx, 'javascript', 'swc', 'a.jsx', true);
    expect(swcOut).toContain('React.createElement');
    expect(swcOut).not.toMatch(/<div/);

    const skipped = prepareSourceForJplag(jsx, 'javascript', 'swc', 'a.jsx', false);
    expect(skipped).toContain('<div');

    const textOut = prepareSourceForJplag(jsx, 'javascript', 'text', 'a.jsx');
    expect(textOut).toContain('<div');
  });

  it('extracts Nest BadRequestException message via jplagErrorMessage', () => {
    expect(jplagErrorMessage(new BadRequestException('SWC không transform được a.jsx'))).toBe(
      'SWC không transform được a.jsx',
    );
  });
});

describe('runDualComparison profile isolation', () => {
  const items = [
    {
      id: 's1',
      prefix: 's1',
      title: 's1',
      language: null,
      path: 'extension/snippets/a.code-snippets',
      content: 'const x = 1;\n',
      truncated: false,
    },
  ];
  const compareFiles = [{ path: 'main.js', content: 'const x = 1;\n' }];

  it('keeps text run when swc profile fails', async () => {
    const svc = new JplagRunnerService();
    jest.spyOn(svc, 'assertRuntime').mockResolvedValue({
      javaBin: 'java',
      jarPath: '/tmp/jplag.jar',
    });
    // Private method - spy via any for isolation unit test.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    jest.spyOn(svc as any, 'runSingleProfile').mockImplementation(async (...args: unknown[]) => {
      const opts = args[0] as { profile: string };
      if (opts.profile === 'swc') {
        throw new BadRequestException('SWC không transform được main.js (javascript): boom');
      }
      return {
        profile: 'text',
        cliLanguage: 'text',
        similarity: 0.5,
        firstSubmission: 'extension',
        secondSubmission: 'compare',
        extensionFileCount: 1,
        compareFileCount: 1,
        reportBuffer: Buffer.from('ok'),
        comparison: { files: [], matches: [] },
      };
    });

    const dual = await svc.runDualComparison({
      extensionItems: items,
      compareFiles,
    });

    expect(dual.runs).toHaveLength(1);
    expect(dual.runs[0]?.profile).toBe('text');
    expect(dual.profileErrors).toEqual([
      {
        profile: 'language',
        message: 'javascript: SWC không transform được main.js (javascript): boom',
      },
    ]);
  });

  it('throws when every profile fails', async () => {
    const svc = new JplagRunnerService();
    jest.spyOn(svc, 'assertRuntime').mockResolvedValue({
      javaBin: 'java',
      jarPath: '/tmp/jplag.jar',
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    jest
      .spyOn(svc as any, 'runSingleProfile')
      .mockRejectedValue(new BadRequestException('SWC boom'));

    await expect(
      svc.runDualComparison({
        extensionItems: items,
        compareFiles,
      }),
    ).rejects.toThrow(/SWC boom/);
  });

  it('weights language similarity and picks primary by file count', async () => {
    const svc = new JplagRunnerService();
    jest.spyOn(svc, 'assertRuntime').mockResolvedValue({
      javaBin: 'java',
      jarPath: '/tmp/jplag.jar',
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    jest.spyOn(svc as any, 'runSingleProfile').mockImplementation(async (...args: unknown[]) => {
      const opts = args[0] as {
        profile: string;
        language: string;
        compareFiles: { path: string }[];
      };
      if (opts.profile === 'text') {
        return {
          profile: 'text',
          cliLanguage: 'text',
          similarity: 0.1,
          firstSubmission: 'extension',
          secondSubmission: 'compare',
          extensionFileCount: 1,
          compareFileCount: opts.compareFiles.length,
          reportBuffer: Buffer.from('text'),
          comparison: { files: [], matches: [] },
        };
      }
      // java: 1 file @ 0.4; javascript: 3 files @ 0.8 → weighted 0.7, primary js
      const similarity = opts.language === 'java' ? 0.4 : 0.8;
      return {
        profile: 'language',
        cliLanguage: opts.language,
        similarity,
        firstSubmission: 'extension',
        secondSubmission: 'compare',
        extensionFileCount: 1,
        compareFileCount: opts.compareFiles.length,
        reportBuffer: Buffer.from(opts.language),
        comparison: { files: [], matches: [] },
      };
    });

    const dual = await svc.runDualComparison({
      extensionItems: items,
      compareFiles: [
        { path: 'Main.java', content: 'class Main {}\n' },
        { path: 'a.js', content: 'const a = 1;\n' },
        { path: 'b.js', content: 'const b = 1;\n' },
        { path: 'c.js', content: 'const c = 1;\n' },
      ],
    });

    expect(dual.language).toBe('javascript');
    expect(dual.weightedSimilarity).toBeCloseTo(0.7);
    expect(dual.languageRuns).toHaveLength(2);
    const lang = dual.runs.find((r) => r.profile === 'language');
    expect(lang?.similarity).toBeCloseTo(0.7);
    expect(lang?.cliLanguage).toBe('javascript');
  });

  it('keeps language run when one detected language fails', async () => {
    const svc = new JplagRunnerService();
    jest.spyOn(svc, 'assertRuntime').mockResolvedValue({
      javaBin: 'java',
      jarPath: '/tmp/jplag.jar',
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    jest.spyOn(svc as any, 'runSingleProfile').mockImplementation(async (...args: unknown[]) => {
      const opts = args[0] as { profile: string; language: string };
      if (opts.profile === 'text') {
        return {
          profile: 'text',
          cliLanguage: 'text',
          similarity: 0.2,
          firstSubmission: 'extension',
          secondSubmission: 'compare',
          extensionFileCount: 1,
          compareFileCount: 2,
          reportBuffer: Buffer.from('text'),
          comparison: { files: [], matches: [] },
        };
      }
      if (opts.language === 'java') {
        throw new BadRequestException('java parse failed');
      }
      return {
        profile: 'language',
        cliLanguage: 'javascript',
        similarity: 0.55,
        firstSubmission: 'extension',
        secondSubmission: 'compare',
        extensionFileCount: 1,
        compareFileCount: 1,
        reportBuffer: Buffer.from('js'),
        comparison: { files: [], matches: [] },
      };
    });

    const dual = await svc.runDualComparison({
      extensionItems: items,
      compareFiles: [
        { path: 'Main.java', content: 'class Main {}\n' },
        { path: 'app.js', content: 'const x = 1;\n' },
      ],
    });

    expect(dual.language).toBe('javascript');
    expect(dual.runs.find((r) => r.profile === 'language')?.similarity).toBe(0.55);
    expect(dual.profileErrors.some((e) => e.profile === 'language')).toBe(true);
  });
});
