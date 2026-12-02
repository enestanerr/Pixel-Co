// Paths as the map writes them, and an agent's path brought to one. The agent reports absolute
// paths, now and then relative ones from its folder, in its own spelling; the map holds root-relative
// paths with forward slashes in the file system's spelling. Only strings are compared here: nothing
// is read, and a network path is never looked at.
import path from 'node:path';
import { flavor, isRemotePath } from '../sessions/project.ts';

/** A path as the map writes it: relative, forward slashes, no `.`/`..`, no drive, no stream. */
export function cleanRel(raw: string): string | undefined {
  if (raw.length === 0 || raw.length > 1024 || raw.includes('\0')) return undefined;
  if (raw.includes('\\') || raw.includes(':')) return undefined; // drive letters, UNC, alternate streams
  if (raw.startsWith('/')) return undefined;
  const parts = raw.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..')) return undefined;
  if (parts.some((p) => /[. ]$/.test(p))) return undefined; // Windows drops these: `a.txt.` is `a.txt`
  return raw;
}

/** Whether `rel` is one of the private paths, or under one (any case). */
export function isExcluded(excluded: readonly string[], rel: string): boolean {
  const lower = rel.toLowerCase();
  return excluded.some((p) => lower === p.toLowerCase() || lower.startsWith(`${p.toLowerCase()}/`));
}

/** Whether `target` lies below `root`; both absolute and of this machine. */
export const inside = (root: string, target: string): boolean => {
  const rel = path.relative(root, target);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

/** Whether paths under `root` compare without case: Windows, and macOS by default (as `normalizeRoot`). */
export function foldsCase(root: string, platform: string = process.platform): boolean {
  return flavor(root) === path.win32 || platform === 'darwin';
}

const DRIVE = /^[A-Za-z]:[\\/]/;

/**
 * The root-relative path of a path the agent reported, or undefined when it lies outside the root,
 * was clipped (`…` in front), is a network path, or is no name the map could hold. A relative path
 * is taken from the session's folder. With `fold`, the comparison ignores case; the path below the
 * root keeps the agent's spelling either way.
 */
export function relativeTo(root: string, raw: string, cwd: string | undefined, fold: boolean): string | undefined {
  if (raw === '' || raw.length > 1024 || raw.startsWith('…') || raw.includes('\0') || isRemotePath(raw))
    return undefined;
  const p = flavor(root);
  const absolute = (s: string): boolean => (p === path.win32 ? DRIVE.test(s) : s.startsWith('/'));
  let abs = raw;
  if (!absolute(raw)) {
    if (cwd === undefined || !absolute(cwd) || isRemotePath(cwd)) return undefined;
    // On Windows `\x` (or `/x`) starts at the root of the session folder's drive, not under the folder.
    abs = p === path.win32 && /^[\\/]/.test(raw) ? `${cwd.slice(0, 2)}${raw}` : p.join(cwd, raw);
  }
  if (fold && p === path.posix) {
    // A case-blind POSIX disk (macOS): the root is compared without case, the rest is kept as given.
    const from = p.resolve(root);
    const to = p.resolve(abs);
    const head = from === '/' ? '/' : `${from}/`;
    if (to.length <= head.length || to.slice(0, head.length).toLowerCase() !== head.toLowerCase()) return undefined;
    return cleanRel(to.slice(head.length));
  }
  // `path.win32.relative` ignores case itself and keeps the spelling of the part below the root.
  const rel = p.relative(root, abs);
  if (rel === '' || rel === '..' || rel.startsWith(`..${p.sep}`) || p.isAbsolute(rel)) return undefined;
  return cleanRel(p === path.win32 ? rel.replaceAll('\\', '/') : rel);
}
