// group: BRM-TARAYICI, BRM-DEDEKTOR
// Hostile project files (decision 0022, security review of A5). A glob that would backtrack, YAML
// nested thousands deep or with a line of spaces, and manifests with tens of thousands of entries
// each cost about what a plain file does, and none of them throws. A 14 MiB lock shared by 40
// packages is read once. The characters a terminal obeys never reach a run command. Every time
// limit is many times what was measured, so a slow machine passes and a backtracking reader does not.
import { afterAll, describe, expect, it } from 'vitest';
import { ProjectIndex } from '../src/index/project-index.ts';
import {
  readCargo,
  readGemfile,
  readPackageJson,
  readPom,
  readPyProject,
  readRequirements,
} from '../src/scan/manifests.ts';
import { globTest, readProjectInfo } from '../src/scan/project.ts';
import { boundedRules } from '../src/scan/walk.ts';
import { parseYaml, type YamlValue } from '../src/scan/yaml.ts';
import { cleanup, project } from './helpers.ts';

afterAll(cleanup);

const text = (...lines: string[]): string => lines.join('\n');

/** `f`'s result and how long it took, in milliseconds. */
function timed<T>(f: () => T): { value: T; ms: number } {
  const t = performance.now();
  const value = f();
  return { value, ms: performance.now() - t };
}

describe('[BRM-TARAYICI] a glob costs what a plain one does', () => {
  it('stars and folder stars that would backtrack are matched part by part', () => {
    const stars = globTest(`${'*a'.repeat(30)}b`);
    const folders = globTest(`${Array(15).fill('**/a').join('/')}/b`);
    const deep = Array(60).fill('a').join('/');
    const { value, ms } = timed(() => [
      stars.test('a'.repeat(200)),
      folders.test(`${deep}/c`),
      folders.test(`${deep}/b`),
    ]);
    expect(value).toEqual([false, false, true]);
    expect(ms).toBeLessThan(1000);
  });

  it('a .gitignore rule past 4 096 characters is dropped; the rules around it still apply', async () => {
    // One 256 KiB rule of stars took the ignore package about 6 s and then threw (A7). This one is 128 KiB,
    // so the rules after it are still inside the 256 KiB the walk reads of a rule file.
    const rules = text('*.log', `${'*a'.repeat(64 * 1024)}`, 'secret/', `${'b'.repeat(4096)}`);
    expect(boundedRules(rules)).toBe(text('*.log', 'secret/', `${'b'.repeat(4096)}`));
    const root = project({
      '.gitignore': rules,
      'secret/key.txt': 'hidden-8812\n',
      'debug.log': 'x\n',
      'src/app.ts': 'export const a = 1;\n',
    });
    const t = performance.now();
    const map = await new ProjectIndex(root).scan();
    const ms = performance.now() - t;
    const paths = map.nodes.filter((n) => n.kind === 'file').map((n) => n.path);
    expect(paths).toContain('src/app.ts');
    expect(paths).not.toContain('secret/key.txt');
    expect(paths).not.toContain('debug.log');
    expect(ms).toBeLessThan(3000);
  });

  it('a folder star stands for any number of folders, none too; past 512 characters or 32 parts a glob matches nothing', () => {
    const g = globTest('packages/**/x');
    expect([g.test('packages/x'), g.test('packages/a/x'), g.test('packages/a/b/x'), g.test('x')]).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect(globTest('packages/*').test('packages/a/b')).toBe(false);
    expect(globTest('packages/**/**/x').test('packages/x')).toBe(true);
    expect(globTest('a'.repeat(513)).test('a'.repeat(513))).toBe(false);
    expect(globTest('a'.repeat(512)).test('a'.repeat(512))).toBe(true);
    const parts = (n: number) => Array(n).fill('x').join('/');
    expect(globTest(parts(33)).test(parts(33))).toBe(false);
    expect(globTest(parts(32)).test(parts(32))).toBe(true);
  });
});

describe('[BRM-TARAYICI] YAML read to 64 levels, the rest kept as text, each line once', () => {
  it('flow collections nested 20,000 deep', () => {
    const n = 20_000;
    let nested: YamlValue = `${'['.repeat(n - 64)}${']'.repeat(n - 64)}`;
    for (let i = 0; i < 64; i++) nested = [nested];
    const { value, ms } = timed(() => parseYaml(`a: ${'['.repeat(n)}${']'.repeat(n)}\nb: 1\n`));
    expect(value).toEqual({ a: nested, b: '1' });
    expect(ms).toBeLessThan(1000);
  });

  it('blocks nested 3,000 deep', () => {
    const n = 3000;
    const yaml = Array.from({ length: n }, (_, k) => `${' '.repeat(k)}a:`).join('\n');
    let nested: YamlValue = Array(n - 64)
      .fill('a:')
      .join(' ');
    for (let i = 0; i < 64; i++) nested = { a: nested };
    const { value, ms } = timed(() => parseYaml(yaml));
    expect(value).toEqual(nested);
    expect(ms).toBeLessThan(2000);
  });

  it('a line of 300,000 spaces before a character', () => {
    const { value, ms } = timed(() => parseYaml(`a: 1\n${' '.repeat(300_000)}x\n`));
    expect(value).toEqual({ a: '1' });
    expect(ms).toBeLessThan(1000);
  });

  it('an anchor or a tag before a value is dropped; an alias stays text', () => {
    const doc = parseYaml(
      text(
        'x-logging: &default-logging',
        '  driver: json-file',
        'services:',
        '  - &web web',
        '  - !!str 8080',
        'count: !!int 3',
        'logging: *default-logging',
      ),
    );
    expect(doc).toEqual({
      'x-logging': { driver: 'json-file' },
      services: ['web', '8080'],
      count: '3',
      logging: '*default-logging',
    });
  });
});

describe('[BRM-TARAYICI] manifests with tens of thousands of entries are read in one pass', () => {
  const big = <T>(n: number, make: (k: number) => T): T[] => Array.from({ length: n }, (_, k) => make(k));

  it('a package.json with 40,000 dependencies', () => {
    const json = JSON.stringify(
      { name: 'big', dependencies: Object.fromEntries(big(40_000, (k) => `dep-${k}`).map((d) => [d, '^1.0.0'])) },
      null,
      2,
    );
    const { value, ms } = timed(() => readPackageJson('package.json', json).deps);
    expect(value).toHaveLength(40_000);
    // `{`, `"name"`, `"dependencies": {`, then one line each.
    expect(value[39_999]).toMatchObject({ name: 'dep-39999', spec: '^1.0.0', line: 40_003 });
    expect(ms).toBeLessThan(3000);
  });

  it('a pyproject.toml with 40,000 dependencies', () => {
    const toml = text(
      '[project]',
      'name = "big"',
      'dependencies = [',
      ...big(40_000, (k) => `    "dep-${k}>=1",`),
      ']',
    );
    const { value, ms } = timed(() => readPyProject('pyproject.toml', toml).deps);
    expect(value).toHaveLength(40_000);
    expect(value[39_999]).toMatchObject({ name: 'dep-39999', spec: '>=1', line: 40_003 });
    expect(ms).toBeLessThan(3000);
  });

  it('a Cargo.toml with 40,000 dependencies', () => {
    const toml = text(
      '[package]',
      'name = "big"',
      'version = "0.1.0"',
      '',
      '[dependencies]',
      ...big(40_000, (k) => `dep-${k} = "1"`),
    );
    const { value, ms } = timed(() => readCargo('Cargo.toml', toml));
    expect(value).toHaveLength(40_000);
    expect(value[39_999]).toMatchObject({ name: 'dep-39999', spec: '1', line: 40_005 });
    expect(ms).toBeLessThan(3000);
  });

  it('a pom.xml with 20,000 dependencies', () => {
    const block = (k: number) => [
      '    <dependency>',
      '      <groupId>g</groupId>',
      `      <artifactId>a${k}</artifactId>`,
      `      <version>1.${k}</version>`,
      '    </dependency>',
    ];
    const xml = text('<project>', '  <dependencies>', ...big(20_000, block).flat(), '  </dependencies>', '</project>');
    const { value, ms } = timed(() => readPom('pom.xml', xml));
    expect(value).toHaveLength(20_000);
    // Each block is five lines from line 3.
    expect(value[0]).toMatchObject({ name: 'g:a0', spec: '1.0', line: 3 });
    expect(value[19_999]).toMatchObject({ name: 'g:a19999', spec: '1.19999', line: 99_998 });
    expect(ms).toBeLessThan(3000);
  });

  it('a requirements line of 200,000 spaces, and a Gemfile group line of 40,000 names', () => {
    const reqs = text(
      `uvicorn>=0.30${' '.repeat(200_000)}\\`,
      '    --hash=sha256:abc',
      `ruff${' '.repeat(200_000)}# lint`,
    );
    const r = timed(() => readRequirements('requirements.txt', reqs));
    expect(r.value.map((d) => [d.name, d.spec, d.line])).toEqual([
      ['uvicorn', '>=0.30', 1],
      ['ruff', undefined, 3],
    ]);
    expect(r.ms).toBeLessThan(1000);
    const gems = text(`group ${'test '.repeat(40_000)}`, 'gem "rails", "~> 7.1"');
    const g = timed(() => readGemfile('Gemfile', gems));
    // No `do` after the names: no group was opened.
    expect(g.value.map((d) => [d.name, d.spec, d.dev, d.line])).toEqual([['rails', '~> 7.1', false, 2]]);
    expect(g.ms).toBeLessThan(1000);
  });

  it('a 14 MiB pnpm lock shared by 40 packages is read and parsed once', async () => {
    const files = new Map<string, string>();
    const importers = ['importers:', '  .:', '    devDependencies:', '      typescript:'];
    importers.push('        specifier: ^5.9.0', '        version: 5.9.2');
    files.set(
      'package.json',
      JSON.stringify({ name: 'root', private: true, devDependencies: { typescript: '^5.9.0' } }),
    );
    files.set('pnpm-workspace.yaml', 'packages:\n  - packages/*\n');
    for (let i = 0; i < 40; i++) {
      importers.push(`  packages/p${i}:`, '    dependencies:');
      for (let d = 0; d < 30; d++)
        importers.push(`      dep-${d}:`, `        specifier: ^1.${d}.0`, `        version: 1.${d}.${i}(react@19.0.0)`);
      const deps = Object.fromEntries(big(30, (d) => [`dep-${d}`, `^1.${d}.0`]));
      files.set(`packages/p${i}/package.json`, JSON.stringify({ name: `p${i}`, dependencies: deps }));
    }
    const packages = ['packages:'];
    for (let k = 0, size = 0; size < 14 * 1024 * 1024; k++) {
      const entry = [`  pkg-${k}@1.0.${k}:`, `    resolution: {integrity: sha512-${'a'.repeat(80)}}`];
      packages.push(...entry);
      size += entry.join('\n').length + 1;
    }
    // An array, not a call: 150,000 lines are too many arguments for one.
    files.set('pnpm-lock.yaml', ["lockfileVersion: '9.0'", '', ...importers, '', ...packages, ''].join('\n'));
    let lockReads = 0;
    const t = performance.now();
    const info = await readProjectInfo(new Set(files.keys()), async (rel) => {
      if (rel === 'pnpm-lock.yaml') lockReads++;
      return files.get(rel);
    });
    const ms = performance.now() - t;
    expect(lockReads).toBe(1);
    const dep3 = info.deps.find((d) => d.manifest === 'packages/p7/package.json' && d.name === 'dep-3');
    expect(dep3?.locked).toBe('1.3.7');
    expect(info.deps.find((d) => d.manifest === 'package.json')?.locked).toBe('5.9.2');
    expect(ms).toBeLessThan(5000);
  });

  it('a package.json with 30,000 scripts, under the 1 MiB a file is read up to, gives every run command at its line', async () => {
    const scripts = Object.fromEntries(big(30_000, (k) => [`s${k}`, 'x']));
    const json = JSON.stringify({ name: 'big', scripts }, null, 2);
    expect(json.length).toBeLessThan(1024 * 1024);
    const root = project({ 'package.json': json });
    const t = performance.now();
    const map = await new ProjectIndex(root).scan();
    const ms = performance.now() - t;
    expect(map.runCommands).toHaveLength(30_000);
    expect(map.runCommands.find((r) => r.name === 's29999')?.evidence.line).toBe(30_003);
    expect(ms).toBeLessThan(10_000);
  });
});

describe('[BRM-DEDEKTOR] the characters a terminal obeys never reach a run command', () => {
  it('escape, bell, C1 and bidi characters are dropped from README lines and script names', async () => {
    const readme = text(
      '# demo', //                                       1
      '', //                                             2
      '```bash', //                                      3
      'npm install \u001b]0;pwned\u0007', //             4
      'npm run dev \u001b[2J\u009b31m\u202Etxt.exe', //  5
      '```', //                                          6
    );
    const pkg = text(
      '{', //                                            1
      '  "name": "demo",', //                            2
      '  "scripts": {', //                               3
      '    "dev\u009b2J": "vite",', //                   4
      '    "test": "vitest \u202Erun"', //               5
      '  }', //                                          6
      '}', //                                            7
    );
    const map = await new ProjectIndex(project({ 'README.md': readme, 'package.json': pkg })).scan();
    const runs = map.runCommands.map((r) =>
      [r.source, r.name, r.command, r.evidence.line, r.evidence.excerpt].join(' | '),
    );
    expect(runs.sort()).toEqual(
      [
        'README | npm | npm install ]0;pwned | 4 | npm install ]0;pwned',
        'README | npm | npm run dev [2J31mtxt.exe | 5 | npm run dev [2J31mtxt.exe',
        'package.json | dev2J | npm run dev2J | 4 | "dev2J": "vite",',
        'package.json | test | npm run test | 5 | "test": "vitest run"',
      ].sort(),
    );
  });
});
