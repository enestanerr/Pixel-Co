// Writing an agent's settings file (docs/06 §7.1 step 5): a backup first, then a temporary file
// in the same folder renamed over the original, so a reader sees the old text or the new one
// and never half of each. The original's permission bits are kept; a new file is 0600.
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** The step that replaces the file; tests swap it to make the write fail half way. */
export interface WriteOps {
  rename(from: string, to: string): void;
}

export const nodeWriteOps: WriteOps = { rename: (from, to) => fs.renameSync(from, to) };

/** The file's text, or undefined when there is none. Other errors are thrown. */
export function readText(file: string): string | undefined {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw err;
  }
}

/** A file larger than setup reads: a plan keeps its text for minutes, so none is read whole past a limit. */
export class TooBig extends Error {
  readonly file: string;
  readonly max: number;
  constructor(file: string, max: number) {
    super(`${file} is larger than ${max} bytes`);
    this.name = 'TooBig';
    this.file = file;
    this.max = max;
  }
}

/** `readText` for a file of at most `max` bytes; a larger one throws `TooBig` and is not read. */
export function readTextUpTo(file: string, max: number): string | undefined {
  let size: number;
  try {
    size = fs.statSync(file).size;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw err;
  }
  if (size > max) throw new TooBig(file, max);
  const text = readText(file);
  // It grew between the two looks.
  if (text !== undefined && Buffer.byteLength(text, 'utf8') > max) throw new TooBig(file, max);
  return text;
}

/** `1 MiB`, `8 MiB`: a limit as the notes show it. */
export const mib = (bytes: number): string => `${Math.round(bytes / (1024 * 1024))} MiB`;

/** What a plan saw: a digest of the text, or `missing`. Apply refuses when it has changed. */
export function fingerprint(text: string | undefined): string {
  return text === undefined ? 'missing' : createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * `newMode` is the mode of a file that does not exist yet: the agent's settings hold the key and
 * are the user's alone (0600); a project's instruction file is ordinary project text (0644).
 */
export function writeAtomic(file: string, text: string, ops: WriteOps = nodeWriteOps, newMode = 0o600): void {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  let mode = newMode;
  try {
    mode = fs.statSync(file).mode & 0o777;
  } catch {
    // a new file
  }
  const tmp = path.join(dir, `.${path.basename(file)}.${randomBytes(6).toString('hex')}.tmp`);
  const fd = fs.openSync(tmp, 'wx', mode);
  try {
    try {
      fs.writeFileSync(fd, text, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.chmodSync(tmp, mode);
    ops.rename(tmp, file);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

/**
 * A settings file that is a link: replacing it would cut the link (a dotfiles folder would stop
 * getting the change and undo would not bring the link back), so setup stops instead (İ-03).
 */
export function linkKind(file: string): 'symlink' | 'hardlink' | undefined {
  try {
    const st = fs.lstatSync(file);
    if (st.isSymbolicLink()) return 'symlink';
    return st.nlink > 1 ? 'hardlink' : undefined;
  } catch {
    return undefined;
  }
}

/** How many backups are kept (docs/20 §5): each one holds the user's own variables. */
export const KEEP_BACKUPS = 20;

/** Removes all but the newest `keep` backup folders; their names sort by time. */
export function pruneBackups(backups: string, keep = KEEP_BACKUPS): string[] {
  let names: string[];
  try {
    names = fs
      .readdirSync(backups, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
  } catch {
    return [];
  }
  const old = names.slice(0, Math.max(0, names.length - keep));
  for (const name of old) fs.rmSync(path.join(backups, name), { recursive: true, force: true });
  return old;
}

/** A new folder `<backups>/<stamp>` (or `<stamp>-N`), readable by the user only. Returns its path. */
export function backupFolder(backups: string, stamp: string): string {
  fs.mkdirSync(backups, { recursive: true, mode: 0o700 });
  let dir = path.join(backups, stamp);
  for (let n = 1; ; n++) {
    try {
      fs.mkdirSync(dir, { mode: 0o700 });
      return dir;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      dir = path.join(backups, `${stamp}-${n}`);
    }
  }
}

/** Keeps `text` as `<folder>/<name>`, readable by the user only. Returns its path. */
export function writeBackupIn(folder: string, name: string, text: string): string {
  const file = path.join(folder, name);
  fs.writeFileSync(file, text, { mode: 0o600, flag: 'wx' });
  return file;
}

/** Keeps `text` as `<backups>/<stamp>/<name>`, readable by the user only. Returns its path. */
export function writeBackup(backups: string, stamp: string, name: string, text: string): string {
  return writeBackupIn(backupFolder(backups, stamp), name, text);
}

/** `2026-11-20T12-00-00-000Z`: sortable and safe in a folder name everywhere. */
export function backupStamp(ms: number): string {
  return new Date(ms).toISOString().replace(/[:.]/g, '-');
}
