// group: GUV-YEREL
// What git follows from `.git` before it reads an object (decision 0015, TH-18): the repository's
// config files and every file they include, `core.worktree`, and each folder on the way to a
// repository, a common folder, an object store or an included file. A network path in any of them,
// or a link on the way, means no base, and git is not started. The repositories are made by hand
// in the system temp folder (no git needed), except the one that shows `--work-tree`, which a real
// git makes. Expected values are worked out by hand from git's own reading (config.c, setup.c).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { configPaths, findGit, gitBase, localRepository, SCAN_MAX, vetRepository } from '../src/map/git.ts';

/** The temp folder by its real path: on macOS `/var` is a link, and every folder on the way is vetted. */
const TMP = fs.realpathSync.native(os.tmpdir());
const share = '//server.invalid/share';

const made: string[] = [];
const links: string[] = [];
afterAll(() => {
  // Links go first, on their own: removing a tree must never reach into a link's target.
  for (const l of links.splice(0)) {
    try {
      fs.unlinkSync(l);
    } catch {
      fs.rmSync(l, { force: true });
    }
  }
  for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function folder(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(TMP, 'gitvet-'));
  made.push(root);
  for (const [rel, body] of Object.entries(files)) {
    const abs = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, body);
  }
  return root;
}

/** A folder link that needs no rights on Windows (a junction), a plain link elsewhere. */
function linkDir(target: string, link: string): void {
  fs.mkdirSync(path.dirname(link), { recursive: true });
  fs.symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
  links.push(link);
}

/** A file link where the system allows one; on Windows without that right, a junction in its place. */
function linkFile(target: string, link: string): void {
  fs.mkdirSync(path.dirname(link), { recursive: true });
  fs.rmSync(link, { force: true });
  try {
    fs.symlinkSync(target, link, 'file');
  } catch {
    fs.symlinkSync(path.dirname(target), link, 'junction');
  }
  links.push(link);
}

/** Forward slashes, as a config file or a pointer file holds a path without escapes. */
const slashed = (p: string): string => p.replaceAll('\\', '/');

/** No base, and git is not started (a real git when there is one, else any program). */
async function refused(root: string): Promise<void> {
  expect(await vetRepository(root)).toBe(false);
  const calls: string[][] = [];
  const reader = gitBase({ program: findGit() ?? process.execPath, onCall: (args) => calls.push([...args]) });
  expect(await reader.open(root)).toBeUndefined();
  expect(calls).toEqual([]);
}

const none = { includes: [], worktrees: [] };

describe('[GUV-YEREL] a config file is read the way git reads it, for the paths git opens as it starts', () => {
  it.each<[string, string, { includes: string[]; worktrees: string[] } | undefined]>([
    ['an include', '[include]\n\tpath = a.cfg\n', { includes: ['a.cfg'], worktrees: [] }],
    [
      'a conditional include, quoted, a comment after it',
      '[includeIf "gitdir:~/work/"]\n  path = "b c.cfg" ; note\n',
      { includes: ['b c.cfg'], worktrees: [] },
    ],
    [
      'sections and keys in any case, CRLF line ends',
      '[Include]\r\n\tPATH = x\r\n[CORE]\r\n\tWorkTree = ../\r\n',
      { includes: ['x'], worktrees: ['../'] },
    ],
    ['a key on the header line, no line end at the end', '[core] worktree = w', { includes: [], worktrees: ['w'] }],
    ['a key right after the bracket, no blanks', '[core]worktree=w\n', { includes: [], worktrees: ['w'] }],
    [
      'blanks around the value dropped, inner ones kept',
      '[core]\n\tworktree =   a b  \t\n',
      { includes: [], worktrees: ['a b'] },
    ],
    // `"a;b"` quoted keeps its `;`; then a blank, `\t` a tab, `\"` a quote, `c`, `\\` a backslash; the
    // blank before `#` is dropped with the comment.
    [
      'quotes, escapes and a comment',
      '[core]\n\tworktree = "a;b" \\t\\"c\\\\ # d\n',
      { includes: [], worktrees: ['a;b \t"c\\'] },
    ],
    // A backslash at the end of a line goes on with the next: `/` and `/server/x` are one value.
    [
      'a value split over two lines',
      '[include]\n\tpath = /\\\n/server/x\n',
      { includes: ['//server/x'], worktrees: [] },
    ],
    [
      'comments, other sections, and keys that only look alike',
      `# [include] path = ${share}/x\n; [core] worktree = ${share}/y\n[remote "origin"]\n\turl = ${share}/z\n\tpath = ${share}/p\n[core]\n\tsshCommand = ssh ${share}\n\tbare\n\tworktreex = ${share}/w\n`,
      none,
    ],
    // git's escapes in a subsection: `\"` and `\\`.
    ['an escaped subsection', '[includeIf "gitdir:a\\"b\\\\"]\n\tpath = z\n', { includes: ['z'], worktrees: [] }],
    // `[include.x]` is git's old spelling of `[include "x"]`, whose `path` git does not follow; it is
    // taken all the same, as is any `path` of a section named `include…`.
    ['the old dotted section', '[include.x]\n\tpath = y\n', { includes: ['y'], worktrees: [] }],
    // Files git would refuse to read (it then stops before it opens anything), and a NUL.
    ['an unclosed section', '[core\n\tworktree = w\n', undefined],
    ['a section left open at the end', '[core]\n[', undefined],
    ['a blank before the section name', '[ core]\n', undefined],
    ['a subsection over two lines', '[include "a\nb"]\n', undefined],
    ['an unclosed quote', '[core]\n\tworktree = "w\n', undefined],
    ['an unknown escape', '[include]\n\tpath = \\q\n', undefined],
    ['a key that starts with a digit', '[core]\n\t1x = y\n', undefined],
    ['a key without =', '[core]\n\tworktree w\n', undefined],
    ['a NUL', `[include]\n\tpath = a\0${share}\n`, undefined],
  ])('%s', (_name, text, paths) => {
    expect(configPaths(text)).toEqual(paths);
  });
});

describe('[GUV-YEREL] git is not started when a config file sends it off the machine (TH-18)', () => {
  const AWAY: Array<[string, () => string]> = [
    ['an include of a share', () => folder({ '.git/config': `[include]\n\tpath = ${share}/x.cfg\n` })],
    [
      'a conditional include, quoted, with escaped backslashes',
      () =>
        folder({
          '.git/config': `[includeIf "gitdir:C:/work/"]\n\tpath = ${String.raw`"\\\\server.invalid\\share\\x.cfg"`}\n`,
        }),
    ],
    [
      'an include of a share, CRLF, upper case, a comment after it',
      () => folder({ '.git/config': `[INCLUDE]\r\n\tPath = ${share}/x.cfg ; team\r\n` }),
    ],
    [
      'an include split over two lines',
      () => folder({ '.git/config': '[include]\n\tpath = /\\\n/server.invalid/share/x.cfg\n' }),
    ],
    [
      'core.worktree as an NT path, on the header line',
      () => folder({ '.git/config': '[core] worktree = /??/UNC/server.invalid/share\n' }),
    ],
    [
      'core.worktree as an escaped NT path',
      () => folder({ '.git/config': `[core]\n\tworktree = ${String.raw`\\??\\UNC\\server.invalid\\s`}\n` }),
    ],
    ['core.worktree in config.worktree', () => folder({ '.git/config.worktree': `[core]\n\tworktree = ${share}\n` })],
    [
      "core.worktree in a common folder's config",
      () => {
        const common = folder({ config: '[core]worktree=//server.invalid/s\n' });
        const worktree = folder({ HEAD: 'ref: refs/heads/main\n', commondir: `${common}\n` });
        return folder({ '.git': `gitdir: ${worktree}\n` });
      },
    ],
    [
      'a share three includes down',
      () =>
        folder({
          '.git/config': '[include]\n\tpath = a.cfg\n',
          '.git/a.cfg': '[include]\n\tpath = sub/b.cfg\n',
          // From the folder of the file that names it: `.git/sub/../c.cfg` is `.git/c.cfg`.
          '.git/sub/b.cfg': '[includeIf "onbranch:main"]\n\tpath = ../c.cfg\n',
          '.git/c.cfg': `[include]\n\tpath = ${share}/x.cfg\n`,
        }),
    ],
    [
      "a relative include read from the including file's folder, not the repository's",
      () =>
        folder({
          '.git/config': '[include]\n\tpath = inc/a.cfg\n',
          '.git/inc/a.cfg': '[include]\n\tpath = b.cfg\n',
          '.git/inc/b.cfg': `[core]\n\tworktree = ${share}\n`,
          '.git/b.cfg': '',
        }),
    ],
  ];

  it.each(AWAY)('%s: no base, and git is not started', async (_name, make) => {
    await refused(make());
  });
});

describe('[GUV-YEREL] a config chain that cannot be vetted is not used', () => {
  /** `.git/config` names c1.cfg, each c<k> names the next, the last names nothing. */
  const chain = (levels: number): Record<string, string> => {
    const files: Record<string, string> = { '.git/config': '[include]\n\tpath = c1.cfg\n' };
    for (let k = 1; k <= levels; k++)
      files[`.git/c${k}.cfg`] = k < levels ? `[include]\n\tpath = c${k + 1}.cfg\n` : '[user]\n\tname = x\n';
    return files;
  };
  /** One config naming `n` include files that are not there (git skips those). */
  const naming = (n: number): string =>
    `[include]\n${Array.from({ length: n }, (_, k) => `\tpath = missing-${k}.cfg\n`).join('')}`;

  it('five levels of includes are read, a sixth is not; sixteen include paths are read, a seventeenth is not', async () => {
    expect(await localRepository(folder(chain(5)))).toBe(true);
    await refused(folder(chain(6)));
    expect(await localRepository(folder({ '.git/config': naming(16) }))).toBe(true);
    await refused(folder({ '.git/config': naming(17) }));
  });

  it('a config git would refuse, one over 64 KiB, or a config that is a folder', async () => {
    await refused(folder({ '.git/config': '[core\n\tworktree = w\n' }));
    // 65 536 bytes are read; one more is too long to vet.
    expect(await localRepository(folder({ '.git/config': `#${'x'.repeat(65_535)}` }))).toBe(true);
    await refused(folder({ '.git/config': `#${'x'.repeat(65_536)}` }));
    await refused(folder({ '.git/config/x': '' }));
  });

  it('an include that is a folder, from the home folder or the install folder, or that goes up after a folder', async () => {
    await refused(folder({ '.git/config': '[include]\n\tpath = sub\n', '.git/sub/x.cfg': '' }));
    // git would expand these from the home folder and from its own install folder: not followed.
    await refused(folder({ '.git/config': '[include]\n\tpath = ~/team.cfg\n' }));
    await refused(folder({ '.git/config': '[include]\n\tpath = %(prefix)/etc/team.cfg\n' }));
    // `sub/../x.cfg`: git's realpath and a POSIX kernel go through `sub` (a link, perhaps) first.
    await refused(folder({ '.git/config': '[include]\n\tpath = sub/../x.cfg\n', '.git/sub/y': '', '.git/x.cfg': '' }));
  });

  it('an include reached through a link, in the project or outside it', async () => {
    const target = folder({ 'x.cfg': '[user]\n\tname = x\n' });
    const inside = folder({ '.git/config': '[include]\n\tpath = inc/x.cfg\n' });
    linkDir(target, path.join(inside, '.git', 'inc'));
    await refused(inside);
    const outer = folder({});
    linkDir(target, path.join(outer, 'link'));
    await refused(folder({ '.git/config': `[include]\n\tpath = ${slashed(path.join(outer, 'link', 'x.cfg'))}\n` }));
    // The same file without the link is read.
    const plain = folder({ '.git/config': `[include]\n\tpath = ${slashed(path.join(target, 'x.cfg'))}\n` });
    expect(await localRepository(plain)).toBe(true);
  });

  it('a config of this machine is used: local includes, a worktree, remotes, commented paths, a missing include', async () => {
    const team = folder({ 'team.cfg': `[core]\n\tworktree = ..\n# [include] path = ${share}\n` });
    const root = folder({
      '.git/config': [
        '[core]',
        '\trepositoryformatversion = 0',
        '\tbare = false',
        '\tworktree = ../',
        '[include]',
        '\tpath = local.cfg',
        `\tpath = ${slashed(path.join(team, 'team.cfg'))}`,
        '[includeIf "gitdir:~/work/"]',
        '\tpath = missing.cfg',
        '[remote "origin"]',
        `\turl = ${share}/shop.git`,
        '',
      ].join('\n'),
      '.git/local.cfg': `; path = ${share}/x.cfg\n[include]\n\tpath = ../shared.cfg\n`,
      'shared.cfg': '[user]\n\tname = x\n',
    });
    expect(await localRepository(root)).toBe(true);
  });

  it('hostile config files are read in bounded time', async () => {
    const started = performance.now();
    const shapes: Array<[string, boolean]> = [
      // A section name never closed; a subsection of escaped quotes never closed; an unclosed quote.
      [`[${'a'.repeat(65_000)}`, false],
      [`[core "${'\\"'.repeat(32_000)}`, false],
      [`[core]\n\tworktree = "${'a'.repeat(65_000)}`, false],
      // 32 000 continued lines, 65 000 blanks, 65 000 comment signs: one local worktree, or nothing.
      [`[core]\n\tworktree = ${'\\\n'.repeat(32_000)}x\n`, true],
      [`[core]\n\tworktree = ${' '.repeat(65_000)}x\n`, true],
      ['#'.repeat(65_000), true],
      // 4 000 include paths: past sixteen.
      [`[include]\n${'\tpath = m.cfg\n'.repeat(4_000)}`, false],
    ];
    for (const [text, ok] of shapes) expect(await localRepository(folder({ '.git/config': text }))).toBe(ok);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('[GUV-YEREL] every folder on the way to what git opens is looked at, none through a link', () => {
  /** A real folder holding a worktree's folder, a common folder and an object store, and a link to it. */
  const linked = (): { real: string; via: string } => {
    const real = folder({
      'wt/HEAD': 'ref: refs/heads/main\n',
      'common/HEAD': 'x',
      'store/objects/info/alternates': '',
    });
    const outer = folder({});
    linkDir(real, path.join(outer, 'link'));
    return { real, via: path.join(outer, 'link') };
  };

  it('a worktree folder outside the project, through a link on the way or as the link itself', async () => {
    const { real, via } = linked();
    await refused(folder({ '.git': `gitdir: ${path.join(via, 'wt')}\n` }));
    await refused(folder({ '.git': `gitdir: ${via}\n` }));
    expect(await localRepository(folder({ '.git': `gitdir: ${path.join(real, 'wt')}\n` }))).toBe(true);
  });

  it('a common folder and an object store outside the project, through a link on the way', async () => {
    const { real, via } = linked();
    const worktree = (common: string) => folder({ HEAD: 'x', commondir: `${common}\n` });
    await refused(folder({ '.git': `gitdir: ${worktree(path.join(via, 'common'))}\n` }));
    expect(await localRepository(folder({ '.git': `gitdir: ${worktree(path.join(real, 'common'))}\n` }))).toBe(true);
    const borrowing = (store: string) => folder({ '.git/objects/info/alternates': `${store}\n` });
    await refused(borrowing(path.join(via, 'store', 'objects')));
    expect(await localRepository(borrowing(path.join(real, 'store', 'objects')))).toBe(true);
  });

  it('a link on the way inside the project, and a pointer that goes up after a folder', async () => {
    const { real } = linked();
    const inside = folder({ '.git': 'gitdir: inner/link/wt\n' });
    linkDir(real, path.join(inside, 'inner', 'link'));
    await refused(inside);
    // `inner/x/../wt` is `inner/wt` written out, but git's realpath goes through `inner/x` first.
    const climbing = folder({ '.git': 'gitdir: inner/x/../wt\n', 'inner/wt/HEAD': 'x', 'inner/x/y': '' });
    await refused(climbing);
    expect(await localRepository(folder({ '.git': 'gitdir: inner/wt\n', 'inner/wt/HEAD': 'x' }))).toBe(true);
  });
});

/** git as the tests run it to make a repository: no settings of this machine (no hooks, no signing). */
function gitIn(git: string, root: string): (...args: string[]) => string {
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
  return (...args) =>
    execFileSync(git, ['-c', `core.hooksPath=${quiet}`, '-c', 'commit.gpgsign=false', ...args], {
      cwd: root,
      env,
      stdio: 'pipe',
      windowsHide: true,
      timeout: 30_000,
    }).toString();
}

describe('[GUV-YEREL] git walks core.worktree even for cat-file; --work-tree=<root> keeps it from it', () => {
  it('a worktree under a folder that is not there: git alone stops, the reader still reads the commit', async () => {
    const git = findGit();
    if (git === undefined)
      throw new Error('this test needs git on PATH; without it the test fails rather than passing unrun');
    const root = folder({ 'a.js': '1;\n' });
    const run = gitIn(git, root);
    run('init', '-q');
    run('add', '-A');
    run('commit', '-q', '--no-verify', '-m', 'base');
    run('config', 'core.worktree', slashed(path.join(root, 'missing', 'deeper')));
    // The trap works: git resolves the worktree as it starts, and stops on it.
    expect(() => run('cat-file', '-t', 'HEAD')).toThrow();
    const calls: string[][] = [];
    const reader = gitBase({ onCall: (args) => calls.push([...args]) });
    const head = await reader.open(root);
    expect(head).toBeDefined();
    const blob = (await head?.blob('a.js')) ?? { failed: true };
    expect('bytes' in blob ? new TextDecoder().decode(blob.bytes) : blob).toBe('1;\n');
    expect(calls.length).toBe(2);
    for (const args of calls)
      expect(args.slice(0, 5)).toEqual([
        '--no-lazy-fetch',
        '--no-optional-locks',
        '-c',
        'core.fsmonitor=false',
        `--work-tree=${root}`,
      ]);
  });
});

/** A repository made by hand as git lays one out: HEAD, refs loose and packed, a pack, a loose object, a commit-graph chain. */
const REPO: Record<string, string> = {
  '.git/HEAD': 'ref: refs/heads/main\n',
  '.git/refs/heads/main': `${'a'.repeat(40)}\n`,
  '.git/refs/tags/v1': `${'b'.repeat(40)}\n`,
  '.git/packed-refs': '# pack-refs with: peeled fully-peeled sorted\n',
  '.git/objects/pack/pack-1.idx': 'x',
  '.git/objects/pack/pack-1.pack': 'x',
  '.git/objects/ab/cdef0123456789abcdef0123456789abcdef01': 'x',
  '.git/objects/info/packs': 'P pack-1.pack\n',
  '.git/objects/info/commit-graphs/commit-graph-chain': 'x\n',
  '.git/shallow': '',
  '.git/info/grafts': '',
};

describe('[GUV-YEREL] nothing git reads inside the repository is a link (TH-18)', () => {
  /** Somewhere else on this machine: a file and a folder a link can point at. */
  const away = (): { file: string; dir: string } => {
    const at = folder({ 'f/HEAD': 'ref: refs/heads/main\n', 'd/x': '' });
    return { file: path.join(at, 'f', 'HEAD'), dir: path.join(at, 'd') };
  };
  /** `REPO` with the entry at `rel` (below `.git/`) made a link: a file link, or a folder link with `dir`. */
  const withLink = (rel: string, dir = false): string => {
    const root = folder(REPO);
    const to = away();
    const link = path.join(root, '.git', ...rel.split('/'));
    // What was there goes first (a folder of `REPO`, say); no link exists yet to reach through.
    fs.rmSync(link, { recursive: true, force: true });
    if (dir) linkDir(to.dir, link);
    else linkFile(to.file, link);
    return root;
  };

  it('the repository as git lays it out is used; links where cat-file never reads (hooks/, logs/) do not matter', async () => {
    expect(await vetRepository(folder(REPO))).toBe(true);
    const root = folder(REPO);
    linkDir(away().dir, path.join(root, '.git', 'hooks'));
    linkDir(away().dir, path.join(root, '.git', 'logs'));
    expect(await vetRepository(root)).toBe(true);
    // A detached HEAD names no ref.
    expect(await vetRepository(folder({ ...REPO, '.git/HEAD': `${'c'.repeat(40)}\n` }))).toBe(true);
  });

  it.each<[string, string, boolean]>([
    ['HEAD', 'HEAD', false],
    ['a loose ref', 'refs/heads/main', false],
    ['a folder of refs', 'refs/tags', true],
    ['packed-refs', 'packed-refs', false],
    ['a root ref (ORIG_HEAD)', 'ORIG_HEAD', false],
    ['shallow', 'shallow', false],
    ['info/grafts', 'info/grafts', false],
    ['an entry of objects/pack', 'objects/pack/pack-2.pack', false],
    ['the pack folder', 'objects/pack', true],
    ['a loose object folder', 'objects/cd', true],
    ['a loose object file', 'objects/ab/0123456789abcdef0123456789abcdef012345', false],
    ['the commit-graph', 'objects/info/commit-graph', false],
    ['a file of the commit-graph chain', 'objects/info/commit-graphs/graph-1.graph', false],
  ])('%s as a link: no base, and git is not started', async (_name, rel, dir) => {
    await refused(withLink(rel, dir));
  });

  it("a link in an alternate store, or in a worktree's common folder", async () => {
    const alt = folder({ 'objects/ab/x': '' });
    linkDir(away().dir, path.join(alt, 'objects', 'cd'));
    await refused(folder({ ...REPO, '.git/objects/info/alternates': `${path.join(alt, 'objects')}\n` }));
    const common = folder({ HEAD: 'ref: refs/heads/main\n', 'refs/heads/x': '' });
    linkFile(away().file, path.join(common, 'refs', 'heads', 'main'));
    const worktree = folder({ HEAD: 'ref: refs/heads/main\n', commondir: `${common}\n` });
    await refused(folder({ '.git': `gitdir: ${worktree}\n` }));
  });

  it('symbolic refs lead only under refs/ or to a root ref, five deep at most', async () => {
    // A ref git would look for in `hooks/`, which is not listed.
    await refused(folder({ ...REPO, '.git/refs/heads/main': 'ref: hooks/x\n' }));
    await refused(folder({ ...REPO, '.git/refs/heads/main': 'ref: refs/../hooks/x\n' }));
    // HEAD -> a -> b -> c -> d -> e, five symbolic refs; one more is too deep.
    const chain = (n: number): Record<string, string> => {
      const files: Record<string, string> = { ...REPO, '.git/HEAD': 'ref: refs/heads/r1\n' };
      for (let k = 1; k <= n; k++)
        files[`.git/refs/heads/r${k}`] = k < n ? `ref: refs/heads/r${k + 1}\n` : `${'a'.repeat(40)}\n`;
      return files;
    };
    expect(await vetRepository(folder(chain(5)))).toBe(true);
    await refused(folder(chain(6)));
    // A root ref is looked for at the top, which is listed.
    expect(
      await vetRepository(folder({ ...REPO, '.git/refs/heads/main': 'ref: ORIG_HEAD\n', '.git/ORIG_HEAD': '' })),
    ).toBe(true);
  });

  it(`at most ${SCAN_MAX} entries are listed; past that the repository is not used`, async () => {
    expect(SCAN_MAX).toBe(65_536);
    // REPO lists 19 entries: 6 at the top (HEAD, refs, packed-refs, objects, shallow, info), 4 under
    // refs/ (heads, tags, main, v1), 9 in the store (pack, ab, info; two packs; one object; packs,
    // commit-graphs; the chain).
    const root = folder(REPO);
    expect(await vetRepository(root, 19)).toBe(true);
    expect(await vetRepository(root, 18)).toBe(false);
    const calls: string[][] = [];
    const reader = gitBase({ program: findGit() ?? process.execPath, scanMax: 18, onCall: (a) => calls.push([...a]) });
    expect(await reader.open(root)).toBeUndefined();
    expect(calls).toEqual([]);
  });

  // The timing of a real repository with 4,000 loose objects is in perf-git-vet.test.ts.

  it("listed once a request: a link made after it was opened is the next request's to find", async () => {
    const git = findGit();
    if (git === undefined)
      throw new Error('this test needs git on PATH; without it the test fails rather than passing unrun');
    const root = folder({ 'a.js': '1;\n' });
    const run = gitIn(git, root);
    run('init', '-q');
    run('add', '-A');
    run('commit', '-q', '--no-verify', '-m', 'base');
    const reader = gitBase();
    const head = await reader.open(root);
    expect(head).toBeDefined();
    linkDir(away().dir, path.join(root, '.git', 'objects', 'zz'));
    // This request's verdict stands (the pointers and config are still vetted before each call)...
    const blob = (await head?.blob('a.js')) ?? { failed: true };
    expect('bytes' in blob ? new TextDecoder().decode(blob.bytes) : blob).toBe('1;\n');
    // ...and the next request lists the repository again.
    expect(await reader.open(root)).toBeUndefined();
  });

  it('hostile listings stay bounded: a deep refs tree and a wide loose folder', async () => {
    const deep: Record<string, string> = { ...REPO };
    // 30 folders deep (a longer path than Windows' 260 characters would not be made at all).
    deep[`.git/refs/${Array.from({ length: 30 }, (_, k) => `d${k}`).join('/')}/x`] = '';
    const wide: Record<string, string> = { ...REPO };
    for (let k = 0; k < 3000; k++) wide[`.git/objects/ef/${k.toString(16).padStart(38, '0')}`] = '';
    const roots = [folder(deep), folder(wide)];
    const started = performance.now();
    expect(await vetRepository(roots[0] as string)).toBe(true);
    expect(await vetRepository(roots[1] as string)).toBe(true);
    // The same wide folder past a small budget: stopped, not listed to the end.
    expect(await vetRepository(roots[1] as string, 100)).toBe(false);
    expect(performance.now() - started).toBeLessThan(2000);
    // The bound is the 2 s above, on the reading alone. Writing the 3,000 files first can take longer
    // than vitest's default 5 s on a slow disk (a CI runner with a virus scanner), so the test gets more.
  }, 60_000);
});
