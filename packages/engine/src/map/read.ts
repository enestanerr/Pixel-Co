// Reading a project's file for the routes that show contents (docs/18 §4): the file route and the
// diff route hold every file to the same guards. A private or sensitive file, or one the map marks
// binary or too large, is refused before anything is opened. A file is read through its real path,
// which must still be the same file inside the root (no link on the way); a binary or too large one
// is refused. The text comes back filtered for secrets; an example of `.env` with its names only.
import { promises as fs, realpathSync, type Stats } from 'node:fs';
import path from 'node:path';
import { type MapNode, redact } from '@seyir/core';
import { MAX_FILE_BYTES } from '@seyir/mapper';
import { inside, isExcluded } from './paths.ts';
import { isPrivateFile } from './roots.ts';

/** Why a file's contents are not served (docs/18 §4). */
export type FileRefusal =
  | { refused: 'outside-project'; reason: 'path' | 'link' }
  | { refused: 'file-hidden'; reason: 'sensitive' | 'binary' | 'large' }
  | { refused: 'not-found' };

/** An example of `.env`, as the env lens names one (docs/10 §8.2): served with its names only. */
const ENV_EXAMPLE = /\.env\.(example|sample|template|ornek|dist|defaults)$/i;

/**
 * Every value of an example of `.env` hidden; the names, the comments and the empty values kept. A
 * value is read nowhere in the map (decision 0022), and an example sometimes holds a real one.
 */
function withoutEnvValues(text: string): string {
  return text.replace(
    /^([ \t]*(?:export[ \t]+)?[A-Za-z_][A-Za-z0-9_.-]*[ \t]*=)([^\r\n]*)/gm,
    (_m, head: string, value: string) => (value.trim() === '' ? `${head}${value}` : `${head}«gizli»`),
  );
}

/** A file's text as a route may show it: secrets filtered, an example of `.env` without its values. */
export function shownText(rel: string, text: string): string {
  const filtered = redact(text).text;
  return ENV_EXAMPLE.test(rel.slice(rel.lastIndexOf('/') + 1)) ? withoutEnvValues(filtered) : filtered;
}

/**
 * The refusals that need no disk: a private or sensitive path, one under the private folders, or
 * one the map marks binary or too large. Asked again as a file is served, so a map stored before a
 * rule was added is held to it too.
 */
export function refuseByPath(
  rel: string,
  node: MapNode | undefined,
  excluded: readonly string[],
): FileRefusal | undefined {
  if (node?.facts.sensitive === true || isPrivateFile(rel) || isExcluded(excluded, rel))
    return { refused: 'file-hidden', reason: 'sensitive' };
  if (node?.facts.skipped === 'binary') return { refused: 'file-hidden', reason: 'binary' };
  if (node?.facts.skipped === 'large') return { refused: 'file-hidden', reason: 'large' };
  return undefined;
}

export type DiskFile = { text: string } | { present: true } | { absent: true } | FileRefusal;

const missing = (err: unknown): boolean => {
  const code = (err as { code?: unknown } | undefined)?.code;
  return code === 'ENOENT' || code === 'ENOTDIR';
};

/** Whether the nearest folder on the way to `abs` that is there is reached through a link. */
function throughLink(realRoot: string, abs: string): boolean {
  for (let dir = path.dirname(abs); dir.length > realRoot.length; dir = path.dirname(dir)) {
    let real: string;
    try {
      real = realpathSync.native(dir);
    } catch {
      continue;
    }
    return real.toLowerCase() !== dir.toLowerCase();
  }
  return false;
}

/**
 * The file at `rel` (clean, see `cleanRel`) under `root`: its shown text, or with `read: false` only
 * that a regular file is there; `absent` when nothing is. Never through a link: the last part may
 * not be one, the real path must be the same path inside the real root, and a missing file's
 * nearest folder must be its own real path too.
 */
export async function readGuarded(root: string, rel: string, read = true): Promise<DiskFile> {
  try {
    const realRoot = realpathSync.native(root);
    const abs = path.join(realRoot, ...rel.split('/'));
    let st: Stats;
    try {
      st = await fs.lstat(abs);
    } catch (err) {
      if (!missing(err)) return { refused: 'not-found' };
      // Gone, unless a folder on the way became a link: then the path leads out of the root.
      return throughLink(realRoot, abs) ? { refused: 'outside-project', reason: 'link' } : { absent: true };
    }
    if (st.isSymbolicLink()) return { refused: 'outside-project', reason: 'link' };
    const real = realpathSync.native(abs);
    if (!inside(realRoot, real) || real.toLowerCase() !== abs.toLowerCase())
      return { refused: 'outside-project', reason: 'link' };
    if (!st.isFile()) return { refused: 'not-found' };
    if (st.size > MAX_FILE_BYTES) return { refused: 'file-hidden', reason: 'large' };
    if (!read) return { present: true };
    const bytes = await fs.readFile(real);
    if (bytes.length > MAX_FILE_BYTES) return { refused: 'file-hidden', reason: 'large' };
    if (bytes.includes(0)) return { refused: 'file-hidden', reason: 'binary' };
    return { text: shownText(rel, new TextDecoder().decode(bytes)) };
  } catch {
    return { refused: 'not-found' };
  }
}
