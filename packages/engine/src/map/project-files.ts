// A project's own files, found and opened safely (decisions 0044 and 0045): a bounded walk that never
// follows a link and stays out of installed packages, builds, caches and version control; and a file
// opened only by its real path inside the root, never through a link, soft or hard (a hard link is the
// same file under a second name, which may sit outside the root). The database lens and the preview's
// journey read the project through these; neither writes to it.
import { type Dirent, promises as fs, realpathSync } from 'node:fs';
import path from 'node:path';
import { inside, isExcluded } from './paths.ts';
import { isPrivateFile } from './roots.ts';

/** Folders a walk does not enter: installed packages, builds, caches and version control. */
export const SKIP_DIRS: ReadonlySet<string> = new Set([
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  'dist',
  'build',
  'out',
  'coverage',
  'target',
  'vendor',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  '.venv',
  'venv',
  '__pycache__',
]);

export interface WalkBounds {
  /** Folders below the root a walk enters, at most. */
  depth: number;
  /** Entries a walk reads, at most. */
  entries: number;
}

/**
 * Hands each plain file under `root` to `visit`, by its path from the root, in name order within each
 * folder; outside the private and excluded paths and the folders above, never through a link. `visit`
 * returns `stop` to end the walk. Answers whether the walk stopped before it was done (its bounds, or
 * `visit`).
 */
export async function walkProject(
  root: string,
  excluded: readonly string[],
  bounds: WalkBounds,
  visit: (rel: string, abs: string) => Promise<'stop' | undefined>,
): Promise<{ stopped: boolean }> {
  let entries = 0;
  let stopped = false;
  const walk = async (dir: string, rel: string, depth: number): Promise<void> => {
    if (stopped) return;
    // Read as a stream, and no further than the entries left: a folder of a million files is not
    // taken in whole (security finding D3 at R5).
    const list: Dirent[] = [];
    try {
      for await (const d of await fs.opendir(dir)) {
        list.push(d);
        if (entries + list.length > bounds.entries) break;
      }
    } catch {
      return;
    }
    list.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const d of list) {
      if (stopped) return;
      entries += 1;
      if (entries > bounds.entries) {
        stopped = true;
        return;
      }
      if (d.isSymbolicLink()) continue;
      const childRel = rel === '' ? d.name : `${rel}/${d.name}`;
      if (isExcluded(excluded, childRel) || isPrivateFile(childRel)) continue;
      const abs = path.join(dir, d.name);
      if (d.isDirectory()) {
        if (SKIP_DIRS.has(d.name.toLowerCase())) continue;
        if (depth >= bounds.depth) {
          stopped = true;
          continue;
        }
        await walk(abs, childRel, depth + 1);
      } else if (d.isFile() && (await visit(childRel, abs)) === 'stop') {
        stopped = true;
        return;
      }
    }
  };
  await walk(root, '', 0);
  return { stopped };
}

/**
 * Whether a part of `rel` (a path `cleanRel` accepted) is one a walk turns away: a private or excluded
 * path, or a folder a walk does not enter. A guard asks this of every file it serves, so a file is
 * served only where a walk would have listed it (security finding D1 at R5).
 */
export function hiddenOnTheWay(rel: string, excluded: readonly string[]): boolean {
  const parts = rel.split('/');
  for (let i = 1; i <= parts.length; i += 1) {
    const prefix = parts.slice(0, i).join('/');
    if (isExcluded(excluded, prefix) || isPrivateFile(prefix)) return true;
    if (i < parts.length && SKIP_DIRS.has((parts[i - 1] ?? '').toLowerCase())) return true;
  }
  return false;
}

/** Whether `rel` lies deeper than a walk of `depth` folders goes. */
export const deeperThan = (rel: string, depth: number): boolean => rel.split('/').length - 1 > depth;

export type FileRefusal =
  | { refused: 'outside-project'; reason: 'path' | 'link' }
  | { refused: 'file-hidden'; reason: 'large' }
  | { refused: 'not-found'; reason: 'path' };

/**
 * The real path and size of the file at `clean` (a path `cleanRel` accepted) under `root`, or why it is
 * not opened: a link on the way, a path whose real form is another, a second name of the file, a
 * file larger than `maxBytes`, or no plain file there.
 */
export async function realFileUnder(
  root: string,
  clean: string,
  maxBytes: number,
): Promise<{ real: string; bytes: number; dev: number; ino: number } | FileRefusal> {
  try {
    const realRoot = realpathSync.native(root);
    const abs = path.join(realRoot, ...clean.split('/'));
    const st = await fs.lstat(abs);
    if (st.isSymbolicLink()) return { refused: 'outside-project', reason: 'link' };
    const real = realpathSync.native(abs);
    if (!inside(realRoot, real) || real.toLowerCase() !== abs.toLowerCase())
      return { refused: 'outside-project', reason: 'link' };
    if (!st.isFile()) return { refused: 'not-found', reason: 'path' };
    if (st.nlink > 1) return { refused: 'outside-project', reason: 'link' };
    if (st.size > maxBytes) return { refused: 'file-hidden', reason: 'large' };
    return { real, bytes: st.size, dev: st.dev, ino: st.ino };
  } catch {
    return { refused: 'not-found', reason: 'path' };
  }
}

/** The first `n` bytes of a file, fewer when it is shorter; empty when it cannot be read. */
export async function headOf(abs: string, n: number): Promise<Buffer> {
  let handle: fs.FileHandle | undefined;
  try {
    handle = await fs.open(abs, 'r');
    const head = Buffer.alloc(n);
    const { bytesRead } = await handle.read(head, 0, n, 0);
    return head.subarray(0, bytesRead);
  } catch {
    return Buffer.alloc(0);
  } finally {
    await handle?.close();
  }
}

/**
 * The bytes of the file `realFileUnder` found, read through one handle that is checked again: still a
 * plain file with one name, the same file (device and number) as the one checked, and no larger than
 * `maxBytes`, however it grows while read. Nothing between the check and the read can swap the file
 * (security finding D2 at R5).
 */
export async function readChecked(
  file: { real: string; dev: number; ino: number },
  maxBytes: number,
): Promise<Buffer | FileRefusal> {
  let handle: fs.FileHandle | undefined;
  try {
    handle = await fs.open(file.real, 'r');
    const st = await handle.stat();
    if (!st.isFile() || st.dev !== file.dev || st.ino !== file.ino || st.nlink > 1)
      return { refused: 'outside-project', reason: 'link' };
    if (st.size > maxBytes) return { refused: 'file-hidden', reason: 'large' };
    const buf = Buffer.alloc(Math.min(st.size, maxBytes) + 1);
    let read = 0;
    while (read < buf.length) {
      const { bytesRead } = await handle.read(buf, read, buf.length - read, read);
      if (bytesRead === 0) break;
      read += bytesRead;
    }
    if (read > maxBytes) return { refused: 'file-hidden', reason: 'large' };
    return buf.subarray(0, read);
  } catch {
    return { refused: 'not-found', reason: 'path' };
  } finally {
    await handle?.close();
  }
}
