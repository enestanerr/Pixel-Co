// group: BRM-GUVENLIK
// What the findings read from git (decision 0025): the files it tracks (`ls-files -z`), the last
// commit's blobs (`ls-tree -r -z HEAD`) and the last commits (`log`), each through the vetted runner;
// changes not committed for more than a day from blob ids worked out here (SHA-1, CRLF as LF once).
// The hostile repositories set every trap a git command could spring (`core.fsmonitor`, a clean and
// a smudge filter named in `.gitattributes`, `core.pager`, `gpg.program` with `log.showSignature`),
// each writing a marker file if it ran: plain git springs them, the reader springs none. Expected
// values are worked out by hand from the files and commits each test makes.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  blobId,
  COMMITS_MAX,
  findGit,
  gitRepo,
  parseLog,
  parseTracked,
  parseTree,
  STALE_AGE_MS,
  STALE_FILES_MAX,
  staleChanges,
} from '../src/map/git.ts';

const made: string[] = [];

afterAll(() => {
  for (const root of made.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

function folder(files: Record<string, string> = {}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gitread-'));
  made.push(root);
  for (const [rel, body] of Object.entries(files)) put(root, rel, body);
  return root;
}

function put(root: string, rel: string, body: string | Uint8Array): void {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, body);
}

const slashed = (p: string): string => p.replaceAll('\\', '/');

type GitRun = ((...args: string[]) => string) & { env: Record<string, string | undefined> };

/** git as the tests run it to make a repository: no settings of this machine (no hooks, no signing). */
function gitIn(git: string, root: string): GitRun {
  const quiet = folder({ gitconfig: '' });
  const env: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^git_/i.test(k)) env[k] = v;
  Object.assign(env, {
    GIT_CONFIG_GLOBAL: path.join(quiet, 'gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
  });
  const run = (...args: string[]) =>
    execFileSync(git, ['-c', `core.hooksPath=${quiet}`, '-c', 'commit.gpgsign=false', ...args], {
      cwd: root,
      env,
      stdio: 'pipe',
      windowsHide: true,
      timeout: 30_000,
    }).toString();
  return Object.assign(run, { env });
}

/** Commits at a fixed time (author and committer), so each test knows its `at`. */
function commitAt(run: GitRun, secs: number, subject: string): void {
  run.env.GIT_AUTHOR_DATE = `${secs} +0000`;
  run.env.GIT_COMMITTER_DATE = `${secs} +0000`;
  run('commit', '-q', '--no-verify', '--allow-empty', '-m', subject);
}

const GIT = findGit();
const enc = new TextEncoder();

describe('[BRM-GUVENLIK] the git readers parse what git prints, in one pass', () => {
  it('ls-files: one path a record, each once; ls-tree: blobs only, ids lowercased', () => {
    expect(parseTracked(enc.encode('a.js\0src/b.ts\0a.js\0'))).toEqual(['a.js', 'src/b.ts']);
    const tree = parseTree(
      enc.encode(
        [
          `100644 blob ${'A'.repeat(40)}\ta.js`,
          `160000 commit ${'b'.repeat(40)}\tvendor/lib`,
          `100755 blob ${'c'.repeat(40)}\tbin/x y.sh`,
          '',
        ].join('\u0000'),
      ),
    );
    expect([...tree]).toEqual([
      ['a.js', 'a'.repeat(40)],
      ['bin/x y.sh', 'c'.repeat(40)],
    ]);
  });

  it('log: time and subject a record, newest first, at most 20, the subject filtered and clipped', () => {
    const lines = Array.from({ length: 25 }, (_, i) => `${1_700_000_000 + 25 - i}\tcommit ${25 - i}\0`).join('\n');
    const commits = parseLog(enc.encode(lines));
    expect(commits.length).toBe(COMMITS_MAX);
    expect(commits[0]).toEqual({ at: 1_700_000_025_000, subject: 'commit 25' });
    expect(commits[19]).toEqual({ at: 1_700_000_006_000, subject: 'commit 6' });
    const odd = parseLog(enc.encode(`1700000000\t\u001b[31mred\u202e ${'x'.repeat(300)}\0\nnot-a-time\tx\0`));
    expect(odd.length).toBe(1);
    // The escape character goes; what followed it is plain text.
    expect(odd[0]?.subject.startsWith('[31mred')).toBe(true);
    expect(odd[0]?.subject.includes('\u001b')).toBe(false);
    expect(odd[0]?.subject.includes('\u202e')).toBe(false);
    expect((odd[0]?.subject.length ?? 0) <= 160).toBe(true);
  });

  it('hostile output: a 4 MiB record with no separator is read in bounded time', () => {
    const huge = enc.encode(`1700000000\t${' \t'.repeat(2 * 1024 * 1024)}x`);
    const started = performance.now();
    expect(parseLog(huge)).toEqual([{ at: 1_700_000_000_000, subject: '' }]);
    expect(parseTree(enc.encode(`100644 blob ${' '.repeat(4 * 1024 * 1024)}`)).size).toBe(0);
    expect(parseTracked(enc.encode('a'.repeat(4 * 1024 * 1024))).length).toBe(1);
    expect(performance.now() - started).toBeLessThan(2000);
  }, 20_000);
});

describe('[BRM-GUVENLIK] gitRepo reads a repository with object and index commands only', () => {
  it('a repository with two commits: what it tracks, the last commit blobs, the commits newest first', async () => {
    expect(GIT).toBeDefined();
    const git = GIT as string;
    const root = folder({ 'a.js': '1;\n', 'src/b.js': 'let b = 2;\n', '.env': 'SECRET=never-read\n' });
    const run = gitIn(git, root);
    run('init', '-q');
    run('add', '-A');
    commitAt(run, 1_790_000_000, 'Add the app');
    put(root, 'c.js', '3;\n');
    run('add', 'c.js');
    commitAt(run, 1_790_000_100, 'Add c');
    const calls: string[][] = [];
    const facts = await gitRepo({ onCall: (args) => calls.push([...args]) }).read(root);
    expect(facts?.tracked?.sort()).toEqual(['.env', 'a.js', 'c.js', 'src/b.js']);
    expect(facts?.head?.get('a.js')).toBe(blobId(enc.encode('1;\n')));
    expect(facts?.head?.get('src/b.js')).toBe(blobId(enc.encode('let b = 2;\n')));
    expect(facts?.commits).toEqual([
      { at: 1_790_000_100_000, subject: 'Add c' },
      { at: 1_790_000_000_000, subject: 'Add the app' },
    ]);
    // Only the allowed commands, each after the shared top-level options.
    const verbs = calls.map((args) => args.slice(5).find((a) => !a.startsWith('-') && !a.includes('=')));
    expect(verbs).toEqual(['ls-files', 'cat-file', 'ls-tree', 'log']);
    for (const args of calls) {
      expect(args.slice(0, 5)).toEqual([
        '--no-lazy-fetch',
        '--no-optional-locks',
        '-c',
        'core.fsmonitor=false',
        `--work-tree=${root}`,
      ]);
      expect(args).not.toContain('status');
      expect(args).not.toContain('diff');
    }
    const log = calls[3] ?? [];
    expect(log).toContain('--no-show-signature');
    expect(log).toContain('log.showSignature=false');
    expect(log).toContain('--no-pager');
  }, 60_000);

  it('a repository without a commit: tracked files, an empty tree, no commits', async () => {
    const git = GIT as string;
    const root = folder({ 'a.js': '1;\n' });
    const run = gitIn(git, root);
    run('init', '-q');
    run('add', 'a.js');
    const facts = await gitRepo().read(root);
    expect(facts).toEqual({ tracked: ['a.js'], head: new Map(), commits: [] });
  }, 30_000);

  it('no repository, or a .git that is a file pointing elsewhere or a link: none', async () => {
    expect(await gitRepo().read(folder({ 'a.js': '1;\n' }))).toBeUndefined();
    const elsewhere = folder({ 'a.js': '1;\n', '.git': `gitdir: ${slashed(folder())}\n` });
    expect(await gitRepo().read(elsewhere)).toBeUndefined();
    // A repository that reads, and a .git that is a link (a junction on Windows) to its git folder.
    const real = folder({ 'a.js': '1;\n' });
    const run = gitIn(GIT as string, real);
    run('init', '-q');
    run('add', 'a.js');
    expect(await gitRepo().read(real)).toEqual({ tracked: ['a.js'], head: new Map(), commits: [] });
    const linked = folder({ 'a.js': '1;\n' });
    const link = path.join(linked, '.git');
    fs.symlinkSync(path.join(real, '.git'), link, process.platform === 'win32' ? 'junction' : 'dir');
    try {
      expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
      expect(await gitRepo().read(linked)).toBeUndefined();
    } finally {
      // The link goes on its own first: removing the tree must never reach into its target.
      try {
        fs.unlinkSync(link);
      } catch {
        fs.rmSync(link, { force: true });
      }
    }
  }, 30_000);

  it('a repository git cannot be started in counts as none', async () => {
    const root = folder({ 'a.js': '1;\n' });
    gitIn(GIT as string, root)('init', '-q');
    expect(await gitRepo({ program: path.join(folder(), 'no-git.exe') }).read(root)).toBeUndefined();
    expect(await gitRepo().read(root)).toEqual({ tracked: [], head: new Map(), commits: [] });
  }, 30_000);
});

/** A script that writes `marker` when it runs, and passes its input through (a filter's duty). */
function trap(dir: string, name: string): { script: string; marker: string } {
  const marker = path.join(dir, `${name}.ran`);
  const script = path.join(dir, `${name}.sh`);
  fs.writeFileSync(script, `#!/bin/sh\necho ran > '${slashed(marker)}'\ncat\nexit 0\n`, { mode: 0o755 });
  return { script: slashed(script), marker };
}

describe('[BRM-GUVENLIK] a hostile repository: nothing it names runs', () => {
  it('fsmonitor, clean and smudge filters, pager and gpg.program with showSignature: git springs them, the reader none', async () => {
    const git = GIT as string;
    const root = folder({ 'a.js': '1;\n', '.gitattributes': '*.js filter=x\n' });
    const traps = folder();
    const run = gitIn(git, root);
    run('init', '-q');
    run('add', '-A');
    commitAt(run, 1_790_000_000, 'Add the app');
    // A signed-looking commit on top, for `log.showSignature` to verify with `gpg.program`.
    const body = run('cat-file', 'commit', 'HEAD');
    const cut = body.indexOf('\n\n');
    const signed = `${body.slice(0, cut)}\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n -----END PGP SIGNATURE-----${body.slice(cut)}`;
    const id = execFileSync(git, ['hash-object', '-t', 'commit', '-w', '--stdin'], {
      cwd: root,
      input: signed,
      env: run.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
      .toString()
      .trim();
    run('update-ref', 'HEAD', id);

    const fsmonitor = trap(traps, 'fsmonitor');
    const clean = trap(traps, 'clean');
    const smudge = trap(traps, 'smudge');
    const pager = trap(traps, 'pager');
    const gpg = trap(traps, 'gpg');
    run('config', 'core.fsmonitor', fsmonitor.script);
    run('config', 'filter.x.clean', clean.script);
    run('config', 'filter.x.smudge', smudge.script);
    run('config', 'filter.x.required', 'false');
    run('config', 'core.pager', pager.script);
    run('config', 'pager.log', pager.script);
    run('config', 'gpg.program', gpg.script);
    run('config', 'log.showSignature', 'true');

    // The traps work: plain git commands spring them (the pager needs a terminal, so it is only set).
    const tryRun = (...args: string[]) => {
      try {
        run(...args);
      } catch {
        // a trap may make the command fail; whether it ran is what counts
      }
    };
    tryRun('status');
    tryRun('hash-object', 'a.js');
    fs.rmSync(path.join(root, 'a.js'));
    tryRun('checkout', '--', 'a.js');
    tryRun('log', '-1');
    for (const t of [fsmonitor, clean, smudge, gpg]) expect(fs.existsSync(t.marker), t.marker).toBe(true);
    for (const t of [fsmonitor, clean, smudge, pager, gpg]) fs.rmSync(t.marker, { force: true });
    put(root, 'a.js', '1;\n');

    const facts = await gitRepo().read(root);
    expect(facts?.tracked?.sort()).toEqual(['.gitattributes', 'a.js']);
    expect(facts?.commits).toEqual([{ at: 1_790_000_000_000, subject: 'Add the app' }]);
    const head = facts?.head ?? new Map<string, string>();
    const old = Date.now() - 2 * STALE_AGE_MS;
    fs.utimesSync(path.join(root, 'a.js'), old / 1000, old / 1000);
    expect(await staleChanges({ root, files: ['a.js'], head, lastCommitAt: 1_790_000_000_000, now: Date.now() })).toBe(
      0,
    );
    for (const t of [fsmonitor, clean, smudge, pager, gpg]) expect(fs.existsSync(t.marker), t.marker).toBe(false);
  }, 120_000);
});

describe('[BRM-GUVENLIK] staleChanges: changes not committed for more than a day', () => {
  const DAY = STALE_AGE_MS;
  const NOW = 1_800_000_000_000;
  const COMMIT = NOW - 10 * DAY;
  const at = (root: string, rel: string, ms: number) => {
    fs.utimesSync(path.join(root, ...rel.split('/')), ms / 1000, ms / 1000);
  };

  it('counts files changed after the commit and more than a day ago whose blob differs; CRLF as LF is the same', async () => {
    const root = folder({
      'same.js': 'a\n',
      'crlf.js': 'a\r\nb\r\n',
      'changed.js': 'new\n',
      'young.js': 'new\n',
      'before.js': 'new\n',
      'added.js': 'x\n',
      '.env': 'S=1\n',
    });
    const head = new Map([
      ['same.js', blobId(enc.encode('a\n'))],
      ['crlf.js', blobId(enc.encode('a\nb\n'))],
      ['changed.js', blobId(enc.encode('old\n'))],
      ['young.js', blobId(enc.encode('old\n'))],
      ['before.js', blobId(enc.encode('old\n'))],
      ['.env', blobId(enc.encode('S=0\n'))],
    ]);
    for (const rel of ['same.js', 'crlf.js', 'changed.js', 'added.js', '.env']) at(root, rel, NOW - 3 * DAY);
    at(root, 'young.js', NOW - DAY / 2);
    at(root, 'before.js', COMMIT - DAY);
    const files = ['same.js', 'crlf.js', 'changed.js', 'young.js', 'before.js', 'added.js', '.env', 'gone.js'];
    // changed.js (another blob) and added.js (not in the commit); .env is never opened.
    expect(await staleChanges({ root, files, head, lastCommitAt: COMMIT, now: NOW })).toBe(2);
  });

  it('a SHA-256 repository is compared with SHA-256 ids', async () => {
    const root = folder({ 'a.js': 'a\n' });
    at(root, 'a.js', NOW - 3 * DAY);
    const head = new Map([['a.js', blobId(enc.encode('a\n'), 'sha256')]]);
    expect(head.get('a.js')?.length).toBe(64);
    expect(await staleChanges({ root, files: ['a.js'], head, lastCommitAt: COMMIT, now: NOW })).toBe(0);
  });

  it('more than 2000 files to hash: not worked out', async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i <= STALE_FILES_MAX; i++) files[`f${i}.txt`] = `${i}\n`;
    const root = folder(files);
    for (const rel of Object.keys(files)) at(root, rel, NOW - 3 * DAY);
    const all = Object.keys(files);
    expect(await staleChanges({ root, files: all, head: new Map(), lastCommitAt: COMMIT, now: NOW })).toBeUndefined();
    expect(
      await staleChanges({
        root,
        files: all.slice(0, STALE_FILES_MAX),
        head: new Map(),
        lastCommitAt: COMMIT,
        now: NOW,
      }),
    ).toBe(STALE_FILES_MAX);
  }, 60_000);

  it('blobId is git’s own id of a blob', () => {
    // `printf 'hello\n' | git hash-object --stdin`
    expect(blobId(enc.encode('hello\n'))).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
  });
});
