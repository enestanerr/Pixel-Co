// group: GUV-YOL
// Links and the private folders in the walk (decision 0022, security review of A5): a rule file is
// read only through plain folders, so a `.git`, an `info` folder or a `.gitignore` that is a link or
// a junction is never read; a watcher event under a link reads nothing; the paths the engine names
// private are never walked nor read, at any case. Every folder is made in the system temp folder.
import fs from 'node:fs';
import path from 'node:path';
import { brand } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { ProjectIndex } from '../src/index/project-index.ts';
import { IgnoreRules, walkProject } from '../src/scan/walk.ts';
import { cleanup, countingAnalyzer, linkDir, project, write } from './helpers.ts';

afterAll(cleanup);

const noLimit = { maxFiles: 50_000, deadline: Number.POSITIVE_INFINITY, now: () => 0 };
const walked = async (root: string, excluded?: string[]) =>
  (await walkProject(root, { ...noLimit, excluded })).files.map((f) => f.rel);

/**
 * A link named `link` to the file `target`. A link to a file needs rights on Windows, so there it is a
 * junction to the file's folder: a rule file reached through it is just as unread.
 */
function linkFile(target: string, link: string): void {
  if (process.platform === 'win32') linkDir(path.dirname(target), link);
  else fs.symlinkSync(target, link, 'file');
}

describe('[GUV-YOL] a rule file is read only through plain folders', () => {
  it('a .git that is a link or a junction: the exclude file it leads to is not read', async () => {
    const outside = project({ 'info/exclude': 'a.txt\n' });
    const root = project({ 'a.txt': '', 'b.txt': '' });
    linkDir(outside, path.join(root, '.git'));
    const walk = await walkProject(root, noLimit);
    expect(walk.files.map((f) => f.rel)).toEqual(['a.txt', 'b.txt']);
    expect(walk.links).toBe(1);
    expect(new IgnoreRules(root).ignores('a.txt')).toBe(false);
    // The same rule in a plain .git applies: the link is what keeps it out.
    const plain = project({ '.git/info/exclude': 'a.txt\n', 'a.txt': '', 'b.txt': '' });
    expect(await walked(plain)).toEqual(['b.txt']);
    expect(new IgnoreRules(plain).ignores('a.txt')).toBe(true);
  });

  it('an info folder that is a link inside a plain .git: its exclude file is not read', async () => {
    const outside = project({ exclude: 'a.txt\n' });
    const root = project({ '.git/HEAD': 'ref: refs/heads/main\n', 'a.txt': '', 'b.txt': '' });
    linkDir(outside, path.join(root, '.git', 'info'));
    const walk = await walkProject(root, noLimit);
    expect(walk.files.map((f) => f.rel)).toEqual(['a.txt', 'b.txt']);
    // .git itself is never walked, so the link inside it is not counted.
    expect(walk.links).toBe(0);
    expect(new IgnoreRules(root).ignores('a.txt')).toBe(false);
  });

  it('a .gitignore that is a link is counted and not read', async () => {
    const outside = project({ '.gitignore': 'a.log\n' });
    const root = project({ 'a.log': '', 'b.txt': '' });
    linkFile(path.join(outside, '.gitignore'), path.join(root, '.gitignore'));
    const walk = await walkProject(root, noLimit);
    expect(walk.files.map((f) => f.rel)).toEqual(['a.log', 'b.txt']);
    expect(walk.links).toBe(1);
    expect(new IgnoreRules(root).ignores('a.log')).toBe(false);
  });

  it('the rules of a folder reached through a link do not apply: the root rule still decides', () => {
    const outside = project({ '.gitignore': '!keep.log\n', 'keep.log': '' });
    const root = project({ '.gitignore': '*.log\n', 'a.py': '' });
    linkDir(outside, path.join(root, 'sub'));
    const rules = new IgnoreRules(root);
    // Read through the link, `!keep.log` would let the file in.
    expect(rules.ignores('sub/keep.log')).toBe(true);
    expect(rules.ignores('a.py')).toBe(false);
  });
});

describe('[GUV-YOL] a watcher event under a link reads nothing', () => {
  it('a change or a new file under a junction is not read and does not enter the map', async () => {
    const outside = project({ 'secret.py': 'TOKEN = "outside"\n', 'package.json': '{"name":"outside"}' });
    const root = project({ 'a.py': 'x = 1\n' });
    linkDir(outside, path.join(root, 'sub'));
    const counting = countingAnalyzer();
    const index = new ProjectIndex(root, { analyzer: counting });
    const map = await index.scan();
    expect(map.stats.links).toBe(1);
    counting.asked.length = 0;
    const diff = await index.update([
      { kind: 'add', rel: 'sub/secret.py' },
      { kind: 'change', rel: 'sub/secret.py' },
    ]);
    expect(counting.asked).toEqual([]);
    expect(diff.added).toEqual([]);
    expect(diff.changed).toEqual([]);
    expect(index.files().map((f) => f.path)).toEqual(['a.py']);
    // A manifest under the link asks for a full scan, and the walk does not enter the link either.
    await index.update([{ kind: 'add', rel: 'sub/package.json' }]);
    expect(counting.asked.filter((rel) => rel.startsWith('sub/'))).toEqual([]);
    expect(index.files().map((f) => f.path)).toEqual(['a.py']);
  });
});

describe('[GUV-YOL] the private paths under the root are never walked nor read', () => {
  const excluded = ['.claude', '.claude.json', brand.homeDir];
  const files = {
    '.CLAUDE/settings.json': '{"model": "x"}\n',
    '.claude.json': '{}\n',
    [`${brand.homeDir}/state.json`]: '{}\n',
    '.claude-notes.md': 'a name that only starts like a private one\n',
    'src/.claude/notes.md': 'not the folder named: only paths from the root are left out\n',
    'src/app.py': 'x = 1\n',
  };

  it('the walk leaves them out at any case, and only them', async () => {
    const root = project(files);
    expect(await walked(root, excluded)).toEqual(['.claude-notes.md', 'src/.claude/notes.md', 'src/app.py']);
    const rules = new IgnoreRules(root, excluded);
    expect(rules.ignores('.claude/settings.json')).toBe(true);
    expect(rules.ignores('.Claude', true)).toBe(true);
    expect(rules.ignores('.claude.json')).toBe(true);
    expect(rules.ignores(`${brand.homeDir}/state.json`)).toBe(true);
    expect(rules.ignores('.claude-notes.md')).toBe(false);
    expect(rules.ignores('src/.claude/notes.md')).toBe(false);
  });

  it('the index reads none of them, at a scan or at a watcher event', async () => {
    const root = project(files);
    const counting = countingAnalyzer();
    const index = new ProjectIndex(root, { analyzer: counting, excluded });
    const map = await index.scan();
    const paths = map.nodes.flatMap((n) => (n.path ? [n.path] : []));
    expect(paths).toContain('src/app.py');
    const home = brand.homeDir.replaceAll('.', '\\.');
    const isPrivate = (rel: string) => new RegExp(`^(\\.claude|\\.claude\\.json|${home})(/|$)`, 'i').test(rel);
    expect(paths.filter(isPrivate)).toEqual([]);
    expect(counting.asked.filter(isPrivate)).toEqual([]);
    expect(index.files().map((f) => f.path)).toEqual(['.claude-notes.md', 'src/.claude/notes.md', 'src/app.py']);
    counting.asked.length = 0;
    write(root, '.CLAUDE/settings.json', '{"model": "y"}\n');
    write(root, `${brand.homeDir}/new.json`, '{}\n');
    const diff = await index.update([
      { kind: 'change', rel: '.CLAUDE/settings.json' },
      { kind: 'add', rel: `${brand.homeDir}/new.json` },
      { kind: 'change', rel: '.claude.json' },
    ]);
    expect(counting.asked).toEqual([]);
    expect(diff.added).toEqual([]);
    expect(index.files().map((f) => f.path)).toEqual(['.claude-notes.md', 'src/.claude/notes.md', 'src/app.py']);
  });
});
