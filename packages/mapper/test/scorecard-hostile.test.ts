// group: BRM-KARNE
// The scorecard's readers on hostile text (decision 0025; the shared rule on hostile input): a
// README, package.json, pyproject.toml, requirements.txt, tsconfig.json, .gitignore, a test config
// and a Makefile built to make a backtracking pattern or a quadratic loop take seconds. Files over
// 1 MiB are never read, so each input is about that size. Each reader goes over a line once and
// looks at its first 4096 characters; each case must finish well inside its bound, and the answer
// it gives is checked by hand where one is defined.
import { describe, expect, it } from 'vitest';
import type { ParsedFile, ScanContext } from '../src/detectors/detector.ts';
import { HEALTH_DETECTORS } from '../src/health/index.ts';
import { readmeFacts } from '../src/health/profile.ts';
import { scorecard } from '../src/health/scorecard.ts';
import type { KrProfile } from '../src/index.ts';
import { BASE } from './scorecard-fixtures.ts';

const MIB = 1024 * 1024;
/** Each case on its own; the gate runs many test files at once, so the bound leaves room. */
const BOUND_MS = 1500;

function timed<T>(run: () => T): { value: T; ms: number } {
  const t = performance.now();
  const value = run();
  return { value, ms: performance.now() - t };
}

/** `unit` repeated to about `size` characters. */
const fill = (unit: string, size = MIB): string => unit.repeat(Math.ceil(size / unit.length));
/** Lines of `line` to about `size` characters. */
const rows = (line: string, size = MIB): string => fill(`${line}\n`, size);

const detector = HEALTH_DETECTORS[0];
if (!detector?.finalize) throw new Error('the KR detector has a finalize');

/** One file through the detector: `detect`, then `finalize` over it alone. */
function profileOf(rel: string, text: string): KrProfile {
  const ctx: ScanContext = { files: [{ rel, lang: 'other' }], stacks: [], packageManagers: {}, projectDirs: [''] };
  const file: ParsedFile = { rel, lang: 'other', text };
  expect(detector?.files(ctx)).toEqual([rel]);
  const found = detector?.detect(file, ctx) ?? [];
  const out = detector?.finalize?.(found, ctx) ?? [];
  return Object.fromEntries(
    out.flatMap((f) => (f.type === 'profile' ? [[f.key, f.value]] : [])),
  ) as unknown as KrProfile;
}

describe('[BRM-KARNE] hostile README text', () => {
  const cases: Array<[string, string]> = [
    ['one line of 1 MiB of unclosed pictures', fill('![')],
    ['1 MiB of unclosed links and tags, 4 KiB a line', rows(fill('[a](<b ', 4096))],
    ['1 MiB of spaces before one character', `${' '.repeat(MIB)}x\n`],
    ['fences that never close, with backticks after them', rows('```` `x` ```')],
    ['underlines under underlines', rows('=====')],
    ['headings of nothing but hashes', rows(fill('#', 4000))],
    ['tables, rules and quotes', rows(`| a | b |\n***\n${fill('>', 2000)} text`)],
    ['1 MiB of names written like variables', fill('DATABASE_URL_1 API_KEY_NAME ')],
    ['one 1 MiB name', `${fill('A')}\n`],
    ['a tree in a block 1 MiB long', `\`\`\`\n${rows('├── x │ └── y')}`],
  ];
  for (const [what, text] of cases) {
    it(what, { timeout: 30_000 }, () => {
      const { value, ms } = timed(() => readmeFacts('README.md', text));
      expect(ms).toBeLessThan(BOUND_MS);
      expect(value.headings.length).toBeLessThanOrEqual(100);
      expect(value.blocks.length).toBeLessThanOrEqual(50);
      expect(value.paragraphs.length).toBeLessThanOrEqual(10);
      expect(value.names.length).toBeLessThanOrEqual(1000);
      for (const h of value.headings) expect(h.text.length).toBeLessThanOrEqual(160);
    });
  }

  it('reStructuredText: directives, literal blocks and adornments by the thousand', { timeout: 30_000 }, () => {
    const text = rows('.. code-block:: python\n   :linenos:\n\n   pip install x\nRun it::\n\n    make\nTitle\n~~~~~');
    const { value, ms } = timed(() => readmeFacts('README.rst', text));
    expect(ms).toBeLessThan(BOUND_MS);
    expect(value.blocks[0]).toEqual({ line: 4, text: 'pip install x' });
    expect(value.blocks.length).toBe(50);
  });

  it('the 1 MiB name is no name; the capped list keeps the first thousand, sorted', () => {
    expect(readmeFacts('README.md', `${fill('A')}\n`).names).toEqual([]);
    const many = Array.from(
      { length: 3000 },
      (_, i) => `NAME_${String.fromCharCode(65 + (i % 26))}${Math.floor(i / 26)}`,
    );
    const names = readmeFacts('README.md', many.join('\n')).names;
    expect(names.length).toBe(1000);
    expect(names).toEqual([...many.slice(0, 1000)].sort());
  });
});

describe('[BRM-KARNE] hostile config files', () => {
  const cases: Array<[string, string, string]> = [
    ['package.json nested 500,000 deep', 'package.json', `${'['.repeat(MIB / 2)}${']'.repeat(MIB / 2)}`],
    [
      'package.json with 20,000 scripts, the last measuring coverage',
      'package.json',
      `{"scripts":{${Array.from({ length: 20_000 }, (_, i) => `"s${i}":"${fill('x', 40)}"`).join(',')},"cov":"vitest --coverage"}}`,
    ],
    ['pyproject.toml of unclosed sections', 'pyproject.toml', rows(`[${fill('a', 4000)}`)],
    [
      'pyproject.toml keys padded with spaces',
      'pyproject.toml',
      `[project]\n${rows(`requires-python${' '.repeat(4000)}x`)}`,
    ],
    ['requirements.txt of 4 KiB lines of spaces', 'requirements.txt', rows(`flask${' '.repeat(4090)}`)],
    ['requirements.txt of one 1 MiB line', 'requirements.txt', `${fill(' \t')}#\n`],
    ['tsconfig.json nested 500,000 deep', 'tsconfig.json', `${'{"a":'.repeat(MIB / 10)}1${'}'.repeat(MIB / 10)}`],
    [
      'tsconfig.json extending 100,000 configs',
      'tsconfig.json',
      `{"extends":[${Array.from({ length: 100_000 }, (_, i) => `"./c${i}"`).join(',')}]}`,
    ],
    ['.gitignore of one 256 KiB rule of stars', '.gitignore', `${fill('*a', 256 * 1024)}\n`],
    ['.gitignore of 4 KiB rules of stars', '.gitignore', rows(fill('*a', 4096), 256 * 1024)],
    ['.gitignore of character classes and escapes', '.gitignore', rows(fill('[a-\\*?', 4000), 256 * 1024)],
    ['vitest.config.ts of near misses', 'vitest.config.ts', rows(fill('coverag', 4000))],
    ['Makefile of near misses', 'Makefile', rows(fill('--co', 4000))],
  ];
  for (const [what, rel, text] of cases) {
    it(what, { timeout: 30_000 }, () => {
      const { value, ms } = timed(() => profileOf(rel, text));
      expect(ms).toBeLessThan(BOUND_MS);
      expect(value['kr.pins'].length).toBeLessThanOrEqual(10);
      expect(value['kr.coverage'].length).toBeLessThanOrEqual(10);
    });
  }

  it('what the hostile files still say, worked out by hand', { timeout: 30_000 }, () => {
    // The script that measures coverage is the 20,001st, on the one line the file has.
    const scripts = `{"scripts":{${Array.from({ length: 20_000 }, (_, i) => `"s${i}":"x"`).join(',')},"cov":"vitest --coverage"}}`;
    expect(profileOf('package.json', scripts)['kr.coverage'].map((p) => `${p.path}:${p.line}`)).toEqual([
      'package.json:1',
    ]);
    // A rule longer than 4096 characters is left out; the short ones after it still count (the file is read up to 256 KiB).
    const gi = `${fill('*a', 8192)}\nnode_modules/\n.env\n`;
    expect(profileOf('.gitignore', gi)['kr.gitignore']).toEqual({
      path: '.gitignore',
      nodeModules: true,
      venv: false,
      pycache: false,
      env: true,
    });
    // An unpinned requirement after 4 KiB of spaces is found on its line.
    const reqs = `${' '.repeat(4090)}\nflask==3.0.3\nrequests>=2\n`;
    expect(profileOf('requirements.txt', reqs)['kr.locks']).toEqual({
      judged: 1,
      unlocked: [{ path: 'requirements.txt', line: 3, excerpt: 'requests>=2' }],
      unlockedTotal: 1,
    });
  });
});

describe('[BRM-KARNE] hostile engine inputs', () => {
  it('commit subjects of 1 MiB are counted in one pass', { timeout: 30_000 }, () => {
    const map = {
      root: '/x',
      generatedAt: 1,
      nodes: [],
      edges: [],
      layers: [],
      stacks: [],
      subprojects: [],
      runCommands: [],
      coverage: { languages: [], unresolvedImports: 0, partiallyParsed: [], detectorsRun: [], detectorsSkipped: [] },
    } as unknown as Parameters<typeof scorecard>[0];
    const subjects = [fill(' \t'), fill('a b '), fill('x')];
    const { value, ms } = timed(() =>
      scorecard(map, { ...BASE, git: { commits: subjects.map((subject) => ({ at: 1, subject })) } }),
    );
    expect(ms).toBeLessThan(BOUND_MS);
    // Blank and one long word are poor subjects; "a b a b …" is not.
    const s4 = value.categories.flatMap((c) => c.criteria).find((c) => c.id === 'KR-S4');
    expect(s4?.params).toEqual({ count: 2 });
  });
});
