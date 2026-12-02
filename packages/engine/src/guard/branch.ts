// The branch a project has checked out, for E-08's `git push` without a branch (decision 0031 item 5).
// Read cheaply and never waited on: `.git/HEAD` as a small file, no git process, no lock, nothing
// written. Nothing is reached through a link: every folder on the way from the root (or, for a
// worktree's `gitdir:` that leads out of the project, from its disk's root) is looked at with
// `lstat` before the next one is named, the way `map/git.ts` vets a repository, and a link or a
// junction stops the read. A network path is never touched (it may hang, and on Windows opening it
// sends the person's credentials, TH-18), nor, on Windows, another drive than the root's, which may be
// a mapped network drive. A detached HEAD, a pointer somewhere odd or anything unreadable gives no
// branch, and the rule stays quiet.
import fs from 'node:fs';
import path from 'node:path';
import type { Clock } from '@seyir/core';
import { isRemotePath } from '../sessions/project.ts';

/** `HEAD` and a worktree's `.git` file are a line each. */
const SMALL = 512;
/** A branch read stays good this long: a push right after a switch may still see the old one. */
export const BRANCH_TTL_MS = 2000;
const CACHE_MAX = 64;

/** What the read needs of the file system; the tests watch it. */
export interface BranchFs {
  /** Never follows the last part. */
  lstat(p: string): { isFile(): boolean; isDirectory(): boolean; isSymbolicLink(): boolean; size: number };
  /** Up to `max` bytes of a file, from its start. */
  head(p: string, max: number): Buffer;
}

export const nodeBranchFs: BranchFs = {
  lstat: (p) => fs.lstatSync(p),
  head: (p, max) => {
    const fd = fs.openSync(p, 'r');
    try {
      const buf = Buffer.alloc(max);
      const n = fs.readSync(fd, buf, 0, max, 0);
      return buf.subarray(0, n);
    } finally {
      fs.closeSync(fd);
    }
  },
};

type Kind = 'file' | 'dir' | 'missing' | 'other';

/** What is at `p`, never through it: a link or a junction is `other`, and so is what cannot be looked at. */
function kindAt(io: BranchFs, p: string): Kind {
  try {
    const st = io.lstat(p);
    if (st.isSymbolicLink()) return 'other';
    return st.isFile() ? 'file' : st.isDirectory() ? 'dir' : 'other';
  } catch (err) {
    const code = (err as { code?: unknown } | undefined)?.code;
    return code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'other';
  }
}

/**
 * Whether every folder on the way to `p` (`p` itself left to the caller) is a folder, not a link,
 * looked at part by part: from `root` when `p` is in it, else from the disk's root.
 */
function plainWay(io: BranchFs, root: string, p: string): boolean {
  const rel = path.relative(root, p);
  const inside = rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
  let at = inside ? root : path.parse(p).root;
  const parts = (inside ? rel : p.slice(at.length)).split(path.sep).filter((s) => s !== '');
  for (const part of parts.slice(0, -1)) {
    at = path.join(at, part);
    if (kindAt(io, at) !== 'dir') return false;
  }
  return true;
}

/** A small file's text, read only when it is a plain file on a plain way; undefined otherwise. */
function small(io: BranchFs, root: string, file: string): string | undefined {
  if (!plainWay(io, root, file) || kindAt(io, file) !== 'file') return undefined;
  const st = io.lstat(file);
  if (st.size > SMALL) return undefined;
  const buf = io.head(file, SMALL + 1);
  return buf.byteLength > SMALL ? undefined : buf.toString('utf8');
}

const sameDrive = (a: string, b: string): boolean =>
  path.parse(a).root.toLowerCase() === path.parse(b).root.toLowerCase();

/** The branch `HEAD` names under `root`, or undefined. */
export function readBranch(
  root: string,
  io: BranchFs = nodeBranchFs,
  platform: string = process.platform,
): string | undefined {
  try {
    if (isRemotePath(root) || !path.isAbsolute(root)) return undefined;
    const dotGit = path.join(root, '.git');
    let dir = dotGit;
    const kind = kindAt(io, dotGit);
    if (kind === 'file') {
      // A worktree: `gitdir: <folder>`, relative to the root when it is not absolute.
      const line = small(io, root, dotGit)?.split('\n')[0]?.trim();
      if (line === undefined || !line.startsWith('gitdir: ')) return undefined;
      const to = line.slice('gitdir: '.length).trim();
      if (to === '' || isRemotePath(to)) return undefined;
      // `D:x` is from that drive's own current folder, which is not known here.
      if (platform === 'win32' && /^[A-Za-z]:(?![\\/])/.test(to)) return undefined;
      dir = path.resolve(root, to);
      if (isRemotePath(dir) || (platform === 'win32' && !sameDrive(dir, root))) return undefined;
      // The way first: looking at the folder itself would pass through a link above it.
      if (!plainWay(io, root, dir) || kindAt(io, dir) !== 'dir') return undefined;
    } else if (kind !== 'dir') {
      return undefined;
    }
    const head = small(io, root, path.join(dir, 'HEAD'))?.trim();
    const ref = 'ref: refs/heads/';
    if (head === undefined || !head.startsWith(ref)) return undefined;
    const name = head.slice(ref.length);
    return /^[A-Za-z0-9._/-]{1,200}$/.test(name) ? name : undefined;
  } catch {
    return undefined;
  }
}

/** `readBranch` kept for a moment per root. */
export class BranchCache {
  private readonly seen = new Map<string, { at: number; branch: string | undefined }>();
  private readonly clock: Clock;
  private readonly read: (root: string) => string | undefined;

  constructor(clock: Clock, read: (root: string) => string | undefined = (root) => readBranch(root)) {
    this.clock = clock;
    this.read = read;
  }

  branch(root: string): string | undefined {
    const now = this.clock.now();
    const hit = this.seen.get(root);
    if (hit && now - hit.at >= 0 && now - hit.at < BRANCH_TTL_MS) return hit.branch;
    const branch = this.read(root);
    if (this.seen.size >= CACHE_MAX) this.seen.clear();
    this.seen.set(root, { at: now, branch });
    return branch;
  }
}
