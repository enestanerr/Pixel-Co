// Project resolution (docs/04 §6.2): a session's `cwd` resolves to the git root above it,
// or to the folder itself. The id is a short digest of the normalized root, so one folder
// always maps to one project however its path is spelled.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';

export interface ProjectRef {
  id: string;
  root: string;
  name: string;
}

/** Paths come from the agent's machine; a drive letter or a UNC prefix means Windows rules. */
export const flavor = (p: string): typeof path.posix => (/^[A-Za-z]:[\\/]|^\\\\/.test(p) ? path.win32 : path.posix);

/**
 * A network or device path: `\\server\share`, `//server/share`, `\\?\UNC\…`, `//?/UNC/…`, `\\.\…`,
 * and the NT forms `\??\UNC\…` and `/??/…`, with either slash anywhere and in any case (only the
 * slashes and `??` are compared). The folder comes from a payload; asking the file system about it
 * would open a connection to that server (İ-01, TH-18). A string check only.
 */
export function isRemotePath(p: string): boolean {
  return /^[\\/](?:[\\/]|\?\?[\\/])/.test(p);
}

/** The nearest folder at or above `cwd` that holds `.git` (a folder, or a file in a worktree).
 * A network path is its own root, as given: nothing is looked up there, and it is not resolved
 * either, since resolving folds `//server` into `/server`, which no longer reads as a network path. */
export function findProjectRoot(cwd: string, exists: (p: string) => boolean = existsSync): string {
  if (isRemotePath(cwd)) return cwd;
  const p = flavor(cwd);
  const start = p.resolve(cwd);
  let dir = start;
  for (;;) {
    if (exists(p.join(dir, '.git'))) return dir;
    const parent = p.dirname(dir);
    if (parent === dir) return start;
    dir = parent;
  }
}

/**
 * Forward slashes and no trailing slash. Windows paths and macOS paths are case-folded:
 * both file systems ignore case by default, and the agent may report either spelling.
 */
export function normalizeRoot(root: string, platform: string = process.platform): string {
  const windows = flavor(root) === path.win32;
  let out = root.replaceAll('\\', '/');
  while (out.length > 1 && out.endsWith('/') && !/^[A-Za-z]:\/$/.test(out)) out = out.slice(0, -1);
  return windows || platform === 'darwin' ? out.toLowerCase() : out;
}

export function projectId(root: string, platform: string = process.platform): string {
  return createHash('sha256').update(normalizeRoot(root, platform), 'utf8').digest('hex').slice(0, 16);
}

export interface ResolveOptions {
  exists?: (p: string) => boolean;
  platform?: string;
}

export function resolveProject(cwd: string, opts: ResolveOptions = {}): ProjectRef {
  const root = findProjectRoot(cwd, opts.exists);
  return { id: projectId(root, opts.platform), root, name: flavor(root).basename(root) || root };
}
