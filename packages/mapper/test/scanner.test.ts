// group: BRM-TARAYICI
// The walk and the inventory (docs/10 §2): the project's ignore rules and the folders always left
// out, links never followed, binary, large and sensitive files counted but not read, the budget
// of files and time, lock files read up to their own limit, and files that did not change not read again.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isSensitivePath, type MapNode } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import type { ScanContext } from '../src/detectors/detector.ts';
import { analyzeFile } from '../src/grammar/analyze.ts';
import type { Analyzer } from '../src/grammar/pool.ts';
import { MAX_LOCK_BYTES, ProjectIndex } from '../src/index/project-index.ts';
import { readPackageLock } from '../src/scan/manifests.ts';
import { IgnoreRules, walkProject } from '../src/scan/walk.ts';
import { cleanup, countingAnalyzer, linkDir, project, write } from './helpers.ts';

afterAll(cleanup);

const noLimit = { maxFiles: 50_000, deadline: Number.POSITIVE_INFINITY, now: () => 0 };
const walked = async (root: string) => (await walkProject(root, noLimit)).files.map((f) => f.rel);
const fileNode = (nodes: MapNode[], rel: string) => nodes.find((n) => n.id === `file:${rel}`);

describe('[BRM-TARAYICI] the walk keeps what git keeps', () => {
  it('leaves out the always-skipped folders at any depth', async () => {
    const root = project({
      'src/app.py': 'x = 1\n',
      'node_modules/pkg/index.js': '',
      'web/node_modules/pkg/index.js': '',
      '.venv/lib/site.py': '',
      'venv/lib/site.py': '',
      'src/__pycache__/app.cpython-312.pyc': '',
      'dist/out.js': '',
      'web/build/out.js': '',
      '.next/cache.json': '',
      '.turbo/log.txt': '',
      'coverage/lcov.info': '',
      'target/debug/app': '',
      'vendor/lib.php': '',
      '.git/HEAD': 'ref: refs/heads/main\n',
      'docs/build.md': 'a file named like a skipped folder stays\n',
    });
    expect(await walked(root)).toEqual(['docs/build.md', 'src/app.py']);
  });

  it('follows .gitignore files at every level, deeper rules first, with negation and folder rules', async () => {
    const root = project({
      '.gitignore': '*.log\nlogs/\n/secret-notes.md\ntmp*\n',
      'app.log': '',
      'keep.txt': '',
      'secret-notes.md': '',
      'nested/secret-notes.md': 'only the root one is anchored\n',
      'logs/a.txt': '',
      tmpfile: '',
      'pkg/.gitignore': '!important.log\n*.cache\n',
      'pkg/important.log': '',
      'pkg/other.log': '',
      'pkg/data.cache': '',
      'pkg/sub/deep.cache': '',
      'pkg/sub/ok.py': '',
    });
    expect(await walked(root)).toEqual([
      '.gitignore',
      'keep.txt',
      'nested/secret-notes.md',
      'pkg/.gitignore',
      'pkg/important.log',
      'pkg/sub/ok.py',
    ]);
  });

  it('reads .git/info/exclude as a rule file of the root', async () => {
    const root = project({ '.git/info/exclude': 'local-only.txt\n', 'local-only.txt': '', 'a.txt': '' });
    expect(await walked(root)).toEqual(['a.txt']);
  });

  it('answers for one path what the walk decides (the watcher asks this)', () => {
    const root = project({ '.gitignore': '*.log\n', 'pkg/.gitignore': '!keep.log\n' });
    const rules = new IgnoreRules(root);
    expect(rules.ignores('a.log')).toBe(true);
    expect(rules.ignores('pkg/keep.log')).toBe(false);
    expect(rules.ignores('pkg/other.log')).toBe(true);
    expect(rules.ignores('src/node_modules/x/index.js')).toBe(true);
    expect(rules.ignores('node_modules', true)).toBe(true);
    expect(rules.ignores('src/app.ts')).toBe(false);
    write(root, '.gitignore', '*.log\nsrc/\n');
    expect(rules.ignores('src/app.ts')).toBe(false);
    rules.forget();
    expect(rules.ignores('src/app.ts')).toBe(true);
  });

  it('counts a link or a junction and never follows it', async () => {
    const outside = project({ 'outside.py': 'print("outside")\n' });
    const root = project({ 'a.py': 'x = 1\n' });
    linkDir(outside, path.join(root, 'linked'));
    const walk = await walkProject(root, noLimit);
    expect(walk.files.map((f) => f.rel)).toEqual(['a.py']);
    expect(walk.links).toBe(1);
    const map = await new ProjectIndex(root).scan();
    expect(map.stats.links).toBe(1);
    expect(map.nodes.some((n) => n.path?.includes('outside'))).toBe(false);
  });
});

describe('[BRM-TARAYICI] the budget: 50,000 files and 60 seconds, and what was left out is named', () => {
  it('stops at the file limit and names the folders it did not reach', async () => {
    const root = project({ 'a.txt': '', 'b.txt': '', 'c/d.txt': '', 'c/e.txt': '', 'f/g.txt': '' });
    const walk = await walkProject(root, { ...noLimit, maxFiles: 3 });
    expect(walk.files.map((f) => f.rel)).toEqual(['a.txt', 'b.txt', 'c/d.txt']);
    expect(walk.truncated).toEqual({ reason: 'file-limit', skippedDirs: ['c', 'f'] });
    const map = await new ProjectIndex(root, { maxFiles: 3 }).scan();
    expect(map.stats.files).toBe(3);
    expect(map.coverage.truncated).toEqual({ reason: 'file-limit', skippedDirs: ['c', 'f'] });
  });

  it('stops at the deadline on its clock and names the folders left', async () => {
    const root = project({ 'a.txt': '', 'b/c.txt': '', 'd/e.txt': '' });
    let t = 0;
    // Each look at the clock is 10 ms later; the root is walked, then time is up.
    const walk = await walkProject(root, { maxFiles: 100, deadline: 15, now: () => (t += 10) });
    expect(walk.files.map((f) => f.rel)).toEqual(['a.txt']);
    expect(walk.truncated).toEqual({ reason: 'time-limit', skippedDirs: ['b', 'd'] });
  });

  it('a scan whose time runs out while reading still gives a map and names the folders not read, the root as ""', async () => {
    const root = project({
      'a.py': 'import b\n',
      'b.py': 'x = 1\n',
      'lib/c.py': 'y = 2\n',
      'lib/d.py': 'z = 3\n',
      'tools/e.py': 'w = 4\n',
      'z.py': 'v = 5\n',
    });
    // The clock moves only when a file is read, 400 ms each, however often it is looked at.
    const run = async (timeBudgetMs: number) => {
      let t = 0;
      const counting = countingAnalyzer();
      const analyzer: Analyzer = {
        context: (ctx) => counting.context(ctx),
        analyze: (ctx, input) => {
          t += 400;
          return counting.analyze(ctx, input);
        },
        close: () => counting.close(),
      };
      const map = await new ProjectIndex(root, { analyzer, timeBudgetMs, concurrency: 1, now: () => t }).scan();
      return { map, asked: counting.asked };
    };

    const intime = await run(10_000);
    expect(intime.asked).toEqual(['a.py', 'b.py', 'lib/c.py', 'lib/d.py', 'tools/e.py', 'z.py']);
    expect(intime.map.coverage.truncated).toBeUndefined();

    // Files are read in path order with a budget of 1000 ms: the clock shows 0, 400 and 800 before
    // the first three and 1200 before lib/d.py, so lib/d.py, tools/e.py and z.py are left. Their
    // folders are named, the root as ''.
    const late = await run(1000);
    expect(late.asked).toEqual(['a.py', 'b.py', 'lib/c.py']);
    expect(late.map.coverage.truncated).toEqual({ reason: 'time-limit', skippedDirs: ['', 'lib', 'tools'] });
    expect(late.map.stats.files).toBe(6);
    expect(fileNode(late.map.nodes, 'a.py')?.facts.lines).toBe(1);
    expect(fileNode(late.map.nodes, 'lib/d.py')?.facts.lines).toBeUndefined();
    expect(fileNode(late.map.nodes, 'z.py')?.facts.lines).toBeUndefined();
    expect(late.map.edges.some((e) => e.from === 'file:a.py' && e.to === 'file:b.py')).toBe(true);
  });
});

describe('[BRM-TARAYICI] lock files are read up to 16 MiB, source files up to 1 MiB (decision 0021 item 4)', () => {
  const MiB = 1024 * 1024;
  /** A package-lock.json of exactly `bytes` bytes pinning express at 4.21.2; a filler entry makes up the size. */
  const lockOf = (bytes: number): string => {
    const head =
      '{"name":"app","lockfileVersion":3,"packages":{"":{"name":"app","dependencies":{"express":"^4.21.0"}},' +
      '"node_modules/express":{"version":"4.21.2"},"node_modules/filler":{"version":"1.0.0","integrity":"sha512-';
    const tail = '"}}}\n';
    return `${head}${'A'.repeat(bytes - head.length - tail.length)}${tail}`;
  };

  it('the limit is the one the decision names', () => {
    expect(MAX_LOCK_BYTES).toBe(16 * MiB);
  });

  it.each([
    ['2 MiB', 2 * MiB, '4.21.2', true],
    ['16 MiB', 16 * MiB, '4.21.2', true],
    ['16 MiB and one byte', 16 * MiB + 1, '^4.21.0', false],
    ['17 MiB', 17 * MiB, '^4.21.0', false],
  ] as const)('a lock of %s: express %s, exact %s', { timeout: 30_000 }, async (_size, bytes, version, exact) => {
    const lock = lockOf(bytes);
    // The lock is well formed and pins express: when it is not used, its size is why.
    expect(Buffer.byteLength(lock)).toBe(bytes);
    expect(readPackageLock(lock, '').get('express')).toBe('4.21.2');
    const root = project({
      'package.json': '{ "name": "app", "dependencies": { "express": "^4.21.0" } }\n',
      'package-lock.json': lock,
    });
    const map = await new ProjectIndex(root).scan();
    expect(map.nodes.find((n) => n.id === 'library:npm:express')?.facts).toMatchObject({ version, exact });
    // Over 1 MiB it is not read as a source file, on either side of the lock limit.
    expect(fileNode(map.nodes, 'package-lock.json')?.facts.skipped).toBe('large');
  });
});

describe('[BRM-TARAYICI] the inventory: what is counted and what is read', () => {
  it('counts binary, large and sensitive files without reading them', async () => {
    const big = `${'x = 1\n'.repeat(200_000)}`;
    const root = project({
      'logo.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 1]),
      'data.txt': new Uint8Array([0x61, 0x62, 0, 0x63]),
      'big.py': big,
      'keys/id_rsa': '-----BEGIN OPENSSH PRIVATE KEY-----\nAAAA\n',
      'config/secrets.json': '{"token": "x"}\n',
      'ok.py': 'print(1)\n',
    });
    const map = await new ProjectIndex(root).scan();
    expect(big.length).toBeGreaterThan(1024 * 1024);
    expect(fileNode(map.nodes, 'logo.png')?.facts.skipped).toBe('binary');
    expect(fileNode(map.nodes, 'data.txt')?.facts.skipped).toBe('binary');
    expect(fileNode(map.nodes, 'big.py')?.facts.skipped).toBe('large');
    expect(fileNode(map.nodes, 'big.py')?.facts.lines).toBeUndefined();
    expect(fileNode(map.nodes, 'keys/id_rsa')?.facts).toMatchObject({ sensitive: true, skipped: 'sensitive' });
    expect(fileNode(map.nodes, 'config/secrets.json')?.facts).toMatchObject({ sensitive: true, skipped: 'sensitive' });
    expect(fileNode(map.nodes, 'ok.py')?.facts).toMatchObject({ lang: 'python', lines: 1 });
    expect(map.stats).toMatchObject({ files: 6, skipped: 5, lines: 1 });
  });

  it('reads only the names of a .env file', async () => {
    const root = project({ '.env': 'API_TOKEN=abc123\nexport DB_URL="postgres://u:p@h/db"\n# NOTE=x\n' });
    const index = new ProjectIndex(root);
    const map = await index.scan();
    expect(fileNode(map.nodes, '.env')?.facts).toMatchObject({ lang: 'env', sensitive: true });
    expect(fileNode(map.nodes, '.env')?.facts.lines).toBeUndefined();
    expect(map.nodes.filter((n) => n.kind === 'env-var').map((n) => n.title)).toEqual(['API_TOKEN', 'DB_URL']);
    const all = JSON.stringify([map, index.files()]);
    expect(all).not.toContain('abc123');
    expect(all).not.toContain('postgres://');
  });

  it('marks a file with a syntax error as partly read and keeps what it could read', async () => {
    const root = project({ 'a.py': 'import b\ndef broken(:\n', 'b.py': 'x = 1\n' });
    const map = await new ProjectIndex(root).scan();
    expect(fileNode(map.nodes, 'a.py')?.facts.partial).toBe(true);
    expect(map.coverage.partiallyParsed).toEqual(['a.py']);
    expect(map.edges.some((e) => e.from === 'file:a.py' && e.to === 'file:b.py')).toBe(true);
  });
});

describe('[BRM-TARAYICI] a file that did not change is not read again', () => {
  it('skips files of the same size and time, and re-reads only the changed one', async () => {
    const root = project({ 'a.py': 'import b\n', 'b.py': 'x = 1\n', 'c.py': 'y = 2\n' });
    const first = countingAnalyzer();
    const one = new ProjectIndex(root, { analyzer: first });
    const map1 = await one.scan();
    expect(first.asked.sort()).toEqual(['a.py', 'b.py', 'c.py']);

    write(root, 'c.py', 'y = 3\n# changed\n');
    const second = countingAnalyzer();
    const two = new ProjectIndex(root, { analyzer: second, known: one.files() });
    const map2 = await two.scan();
    expect(second.asked).toEqual(['c.py']);
    expect(map2.edges).toEqual(map1.edges);
    expect(map2.nodes.find((n) => n.id === 'file:c.py')?.facts.lines).toBe(2);
  });

  it('a file touched but not changed is read, found equal by its digest, and keeps its facts', async () => {
    const root = project({ 'a.py': 'import b\n', 'b.py': 'x = 1\n' });
    const one = new ProjectIndex(root);
    await one.scan();
    const later = new Date(Date.now() + 5000);
    fs.utimesSync(path.join(root, 'a.py'), later, later);
    const counting = countingAnalyzer();
    const two = new ProjectIndex(root, { analyzer: counting, known: one.files() });
    const map = await two.scan();
    expect(counting.asked).toEqual(['a.py']);
    expect(two.files().find((f) => f.path === 'a.py')?.hash).toBe(one.files().find((f) => f.path === 'a.py')?.hash);
    expect(map.edges.some((e) => e.from === 'file:a.py' && e.to === 'file:b.py')).toBe(true);
  });

  it('a file whose size changed is read again although its time is the same', async () => {
    // A rewrite that keeps the old time (a copy that keeps times, a coarse clock) but not the size.
    const root = project({
      'pyproject.toml': '[project]\nname = "shop"\n',
      'a.py': 'import b\n',
      'b.py': 'x = 1\n',
      'c.py': 'y = 2\n',
    });
    const abs = path.join(root, 'a.py');
    const then = 1_700_000_000; // seconds
    fs.utimesSync(abs, then, then);
    const counting = countingAnalyzer();
    const index = new ProjectIndex(root, { analyzer: counting });
    await index.scan();
    const rows = index.files();
    expect(rows.find((f) => f.path === 'a.py')).toMatchObject({ size: 9, mtimeMs: then * 1000 });

    write(root, 'a.py', 'import b\nimport c\n');
    fs.utimesSync(abs, then, then);
    expect(fs.statSync(abs).mtimeMs).toBe(then * 1000);
    expect(fs.statSync(abs).size).toBe(18);

    // A manifest event makes the update a full scan, where files of the same size and time are skipped.
    counting.asked.length = 0;
    await index.update([
      { kind: 'change', rel: 'a.py' },
      { kind: 'change', rel: 'pyproject.toml' },
    ]);
    expect(counting.asked).toEqual(['a.py']);
    expect(index.map?.edges.some((e) => e.from === 'file:a.py' && e.to === 'file:c.py')).toBe(true);
    expect(index.files().find((f) => f.path === 'a.py')).toMatchObject({ size: 18, mtimeMs: then * 1000 });

    // The same from the rows of an earlier run, as after a restart.
    const fresh = countingAnalyzer();
    const map = await new ProjectIndex(root, { analyzer: fresh, known: rows }).scan();
    expect(fresh.asked).toEqual(['a.py']);
    expect(map.edges.some((e) => e.from === 'file:a.py' && e.to === 'file:c.py')).toBe(true);
  });

  it('keeps file_index rows for every inventory file, unread ones without a digest', async () => {
    const root = project({ 'a.py': 'x = 1\n', 'logo.png': new Uint8Array([1, 2, 3]) });
    const index = new ProjectIndex(root);
    await index.scan();
    const rows = index.files();
    expect(rows.map((r) => [r.path, r.lang, r.hash === '' ? 'unread' : 'read'])).toEqual([
      ['a.py', 'python', 'read'],
      ['logo.png', 'other', 'unread'],
    ]);
    expect(rows[0]?.layer).toBe('service');
  });
});

describe('[BRM-TARAYICI] a sensitive file is never opened', () => {
  const CODE = "import probeMarker7f3a from '../src/helper.js';\nexport const key = process.env.PROBE_MARKER_KEY;\n";
  const MANIFEST = '{ "name": "probe-marker-pkg", "dependencies": { "probe-marker-dep": "^1.0.0" } }\n';
  const KEY = '-----BEGIN PRIVATE KEY-----\nprobe-marker-key-body\n-----END PRIVATE KEY-----\n';
  const SENSITIVE = ['.aws/package.json', '.ssh/deploy.js', 'certs/server.key'];

  it('a script, a manifest and a key in sensitive places give no import, no variable, no library and no stack', async () => {
    const root = project({
      'src/helper.js': 'export default 1;\n',
      '.ssh/deploy.js': CODE,
      '.aws/package.json': MANIFEST,
      'certs/server.key': KEY,
    });
    expect(SENSITIVE.map(isSensitivePath)).toEqual([true, true, true]);
    const counting = countingAnalyzer();
    const index = new ProjectIndex(root, { analyzer: counting });
    const map = await index.scan();
    expect(counting.asked).toEqual(['src/helper.js']);
    expect(map.edges).toEqual([]);
    expect(map.nodes.filter((n) => n.kind === 'env-var' || n.kind === 'library')).toEqual([]);
    expect(map.stacks).toEqual([]);
    for (const rel of SENSITIVE) {
      expect(fileNode(map.nodes, rel)?.facts).toMatchObject({ sensitive: true, skipped: 'sensitive' });
    }
    expect(index.files().map((r) => [r.path, r.hash === '' ? 'unread' : 'read', r.facts])).toEqual([
      ['.aws/package.json', 'unread', { v: '' }],
      ['.ssh/deploy.js', 'unread', { v: '' }],
      ['certs/server.key', 'unread', { v: '' }],
      ['src/helper.js', 'read', expect.objectContaining({ lines: 1 })],
    ]);
    const stored = JSON.stringify([map, index.files()]);
    for (const marker of [
      'probeMarker7f3a',
      'PROBE_MARKER_KEY',
      'probe-marker-pkg',
      'probe-marker-dep',
      'probe-marker-key-body',
    ])
      expect(stored).not.toContain(marker);
  });

  it('the control: the same script and manifest in plain places give the import, the variable and the library', async () => {
    const root = project({
      'src/helper.js': 'export default 1;\n',
      'scripts/deploy.js': CODE,
      'tools/package.json': MANIFEST,
    });
    expect(['scripts/deploy.js', 'tools/package.json'].map(isSensitivePath)).toEqual([false, false]);
    const map = await new ProjectIndex(root).scan();
    const edges = map.edges.map((e) => `${e.from} -> ${e.to}`);
    expect(edges).toContain('file:scripts/deploy.js -> file:src/helper.js');
    expect(edges).toContain('file:scripts/deploy.js -> env-var:PROBE_MARKER_KEY');
    expect(map.nodes.some((n) => n.id === 'library:npm:probe-marker-dep')).toBe(true);
    const stored = JSON.stringify(map);
    for (const marker of ['probeMarker7f3a', 'PROBE_MARKER_KEY', 'probe-marker-dep']) expect(stored).toContain(marker);
  });

  it('the file reader itself does not open a sensitive file: one that is not there gives the same answer', async () => {
    const root = project({ '.ssh/deploy.js': CODE });
    const ctx: ScanContext = { files: [], stacks: [], packageManagers: {}, projectDirs: [''] };
    const input = {
      rel: '.ssh/deploy.js',
      abs: path.join(root, '.ssh', 'deploy.js'),
      lang: 'javascript',
      detectors: ['D-15'],
      version: 'v-test',
    };
    const missing = path.join(root, '.ssh', 'missing.js');
    const closed = { rel: '.ssh/deploy.js', hash: 'sensitive', facts: { v: 'v-test' } };
    expect(await analyzeFile({ ...input, sensitive: true }, ctx)).toEqual(closed);
    expect(await analyzeFile({ ...input, abs: missing, sensitive: true }, ctx)).toEqual(closed);
    // Not marked sensitive, the same file gives its import and its variable, and a missing one fails to open.
    const open = await analyzeFile({ ...input, sensitive: false }, ctx);
    expect('facts' in open ? open.facts.imports?.map((i) => i.spec) : open).toEqual(['../src/helper.js']);
    expect(JSON.stringify(open)).toContain('PROBE_MARKER_KEY');
    expect(await analyzeFile({ ...input, abs: missing, sensitive: false }, ctx)).toMatchObject({
      rel: '.ssh/deploy.js',
      error: expect.stringContaining('ENOENT'),
    });
  });
});

describe('[BRM-TARAYICI] the temp folder is the only place these tests write', () => {
  it('makes its projects under the system temp folder', () => {
    const root = project({ 'a.txt': '' });
    expect(path.resolve(root).startsWith(path.resolve(os.tmpdir()))).toBe(true);
  });
});
