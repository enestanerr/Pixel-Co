// group: BRM-KORUMA, GUV-YEREL
// The branch for E-08's `git push` without a branch (decision 0031 item 5, A11 gate finding 6): read from
// `.git/HEAD` as a small file and never through a link, a junction, a network path or, on Windows,
// another drive. Every folder on the way is looked at with `lstat` first. Real folders in a temporary
// directory (its real path, so nothing above it is a link); the file system is watched where the point
// is what is never touched. Each expected branch is the one written into the files below.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type BranchFs, nodeBranchFs, readBranch } from '../src/guard/branch.ts';

let tmp: string;

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'guard-branch-')));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

function write(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

/** A project with `.git/HEAD` holding `head`. */
function repo(name: string, head: string): string {
  const root = path.join(tmp, name);
  write(path.join(root, '.git', 'HEAD'), head);
  return root;
}

/** The real file system, every path it is asked for written down. */
function watched(base: BranchFs = nodeBranchFs): { io: BranchFs; seen: string[] } {
  const seen: string[] = [];
  return {
    seen,
    io: {
      lstat: (p) => {
        seen.push(p);
        return base.lstat(p);
      },
      head: (p, max) => {
        seen.push(p);
        return base.head(p, max);
      },
    },
  };
}

/** A file system that must not be asked anything. */
function untouchable(): { io: BranchFs; seen: string[] } {
  const seen: string[] = [];
  return {
    seen,
    io: {
      lstat: (p) => {
        seen.push(p);
        throw new Error('touched');
      },
      head: (p) => {
        seen.push(p);
        throw new Error('touched');
      },
    },
  };
}

/** A folder link: a junction on Windows (no rights needed), a symbolic link elsewhere. */
function linkFolder(target: string, at: string): void {
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir');
}

const isNetwork = (p: string): boolean => /^[\\/][\\/]/.test(p);

describe('[BRM-KORUMA] the branch HEAD names', () => {
  it.each([
    ['main', 'ref: refs/heads/main\n', 'main'],
    ['a branch with folders', 'ref: refs/heads/feature/login-form\n', 'feature/login-form'],
    ['no line end', 'ref: refs/heads/release-2.1', 'release-2.1'],
    ['a Windows line end', 'ref: refs/heads/dev\r\n', 'dev'],
  ])('%s', (_name, head, branch) => {
    expect(readBranch(repo('shop', head))).toBe(branch);
  });

  it.each([
    ['a detached HEAD (a commit)', `${'3f'.repeat(20)}\n`],
    ['a ref outside the branches', 'ref: refs/remotes/origin/main\n'],
    ['a tag', 'ref: refs/tags/v1\n'],
    ['a name with a space', 'ref: refs/heads/a b\n'],
    ['an empty file', ''],
  ])('%s gives no branch', (_name, head) => {
    expect(readBranch(repo('shop', head))).toBeUndefined();
  });

  it('a HEAD of 512 bytes is read; one byte more and it is not', () => {
    const line = 'ref: refs/heads/main';
    expect(readBranch(repo('fits', `${line}\n${' '.repeat(512 - line.length - 1)}`))).toBe('main');
    expect(readBranch(repo('big', `${line}\n${' '.repeat(512 - line.length)}`))).toBeUndefined();
  });

  it('a HEAD that grew past 512 bytes between the look and the read gives no branch', () => {
    const root = repo('grew', 'ref: refs/heads/main\n');
    const io: BranchFs = { lstat: nodeBranchFs.lstat, head: () => Buffer.alloc(513, 0x20) };
    expect(readBranch(root, io)).toBeUndefined();
  });

  it('no .git, or a HEAD that is a folder: no branch', () => {
    const bare = path.join(tmp, 'bare');
    fs.mkdirSync(bare);
    expect(readBranch(bare)).toBeUndefined();
    const odd = path.join(tmp, 'odd');
    fs.mkdirSync(path.join(odd, '.git', 'HEAD'), { recursive: true });
    expect(readBranch(odd)).toBeUndefined();
  });

  it('a relative root is not read', () => {
    const { io, seen } = untouchable();
    expect(readBranch(path.join('shop', 'web'), io)).toBeUndefined();
    expect(seen).toEqual([]);
  });
});

describe('[BRM-KORUMA] a worktree: the .git file points to its folder', () => {
  /** The main repository and a worktree of it, `topic` checked out there; `line` is its `.git` file. */
  function worktree(line: (main: string) => string): string {
    const main = repo('main', 'ref: refs/heads/main\n');
    write(path.join(main, '.git', 'worktrees', 'wt', 'HEAD'), 'ref: refs/heads/topic\n');
    const root = path.join(tmp, 'wt');
    write(path.join(root, '.git'), `${line(main)}\n`);
    return root;
  }
  const absolute = (main: string) => `gitdir: ${path.join(main, '.git', 'worktrees', 'wt')}`;

  it('an absolute gitdir', () => {
    expect(readBranch(worktree(absolute))).toBe('topic');
  });

  it('a relative gitdir, from the worktree root', () => {
    expect(readBranch(worktree(() => `gitdir: ${path.join('..', 'main', '.git', 'worktrees', 'wt')}`))).toBe('topic');
  });

  it.each([
    ['a line that is not gitdir', () => 'ref: refs/heads/topic'],
    ['an empty gitdir', () => 'gitdir: '],
    ['a gitdir that is not there', (main: string) => `gitdir: ${path.join(main, '.git', 'worktrees', 'gone')}`],
    ['a gitdir that is a file', (main: string) => `gitdir: ${path.join(main, '.git', 'HEAD')}`],
  ])('%s gives no branch', (_name, line) => {
    expect(readBranch(worktree(line))).toBeUndefined();
  });

  it('a .git file past 512 bytes is not read', () => {
    const root = worktree(absolute);
    fs.appendFileSync(path.join(root, '.git'), ' '.repeat(512));
    expect(readBranch(root)).toBeUndefined();
  });
});

describe('[GUV-YEREL] nothing is reached through a link', () => {
  it('a .git that is a folder link gives no branch; the same folder, not linked, gives it', () => {
    const real = repo('real', 'ref: refs/heads/main\n');
    expect(readBranch(real)).toBe('main');
    const root = path.join(tmp, 'linked');
    linkFolder(path.join(real, '.git'), path.join(root, '.git'));
    // The link is there and leads to the HEAD, so only the refusal keeps it out.
    expect(fs.readFileSync(path.join(root, '.git', 'HEAD'), 'utf8')).toBe('ref: refs/heads/main\n');
    const { io, seen } = watched();
    expect(readBranch(root, io)).toBeUndefined();
    // The link itself is looked at and nothing behind it.
    expect(seen).toEqual([path.join(root, '.git')]);
  });

  it('a worktree whose gitdir passes through a folder link gives no branch; the real way gives it', () => {
    const main = repo('main', 'ref: refs/heads/main\n');
    write(path.join(main, '.git', 'worktrees', 'wt', 'HEAD'), 'ref: refs/heads/topic\n');
    const via = path.join(tmp, 'via');
    linkFolder(main, via);
    const through = path.join(tmp, 'through');
    write(path.join(through, '.git'), `gitdir: ${path.join(via, '.git', 'worktrees', 'wt')}\n`);
    expect(fs.existsSync(path.join(via, '.git', 'worktrees', 'wt', 'HEAD'))).toBe(true);
    const { io, seen } = watched();
    expect(readBranch(through, io)).toBeUndefined();
    // The way stops at the link: nothing under it is looked at.
    expect(seen.filter((p) => p.startsWith(`${via}${path.sep}`))).toEqual([]);
    expect(seen).toContain(via);

    const direct = path.join(tmp, 'direct');
    write(path.join(direct, '.git'), `gitdir: ${path.join(main, '.git', 'worktrees', 'wt')}\n`);
    expect(readBranch(direct)).toBe('topic');
  });

  it('a link inside the main repository on the way to the worktree folder gives no branch', () => {
    const main = repo('main', 'ref: refs/heads/main\n');
    const elsewhere = path.join(tmp, 'elsewhere');
    write(path.join(elsewhere, 'wt', 'HEAD'), 'ref: refs/heads/topic\n');
    linkFolder(elsewhere, path.join(main, '.git', 'worktrees'));
    const root = path.join(tmp, 'wt');
    write(path.join(root, '.git'), `gitdir: ${path.join(main, '.git', 'worktrees', 'wt')}\n`);
    expect(readBranch(root)).toBeUndefined();
  });
});

describe('[GUV-YEREL] a network path or another drive is never touched', () => {
  it.each([
    ['a UNC root', '\\\\server\\share\\shop'],
    ['a UNC root written with slashes', '//server/share/shop'],
    ['a device path', '\\\\?\\UNC\\server\\share\\shop'],
  ])('%s: the file system is not asked anything', (_name, root) => {
    const { io, seen } = untouchable();
    expect(readBranch(root, io)).toBeUndefined();
    expect(seen).toEqual([]);
  });

  it.each([
    ['a UNC gitdir', '\\\\server\\share\\main\\.git\\worktrees\\wt'],
    ['a UNC gitdir with slashes', '//server/share/main/.git/worktrees/wt'],
  ])('%s: only the worktree’s own .git file is read', (_name, to) => {
    const root = path.join(tmp, 'wt');
    write(path.join(root, '.git'), `gitdir: ${to}\n`);
    const { io, seen } = watched();
    expect(readBranch(root, io)).toBeUndefined();
    expect(seen.filter(isNetwork)).toEqual([]);
    expect(new Set(seen)).toEqual(new Set([path.join(root, '.git')]));
  });

  it('on Windows, a gitdir on another drive or relative to a drive is not followed', () => {
    const root = path.join(tmp, 'wt');
    const other = /^[Zz]:/.test(root) ? 'Y:' : 'Z:';
    for (const to of [`${other}\\main\\.git\\worktrees\\wt`, `${other}main\\.git\\worktrees\\wt`]) {
      write(path.join(root, '.git'), `gitdir: ${to}\n`);
      const { io, seen } = watched();
      expect(readBranch(root, io, 'win32')).toBeUndefined();
      expect(seen.filter((p) => p.toUpperCase().startsWith(other))).toEqual([]);
    }
  });
});
