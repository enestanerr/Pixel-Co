// The "before" side of the diff route: a file as the last commit holds it, read from git's object
// store with `cat-file` and nothing else. `git diff` and `git status` are never run: they read the
// working tree and can start a hostile repository's filters and its fsmonitor hook. The project may
// be hostile, so git is found by absolute path on PATH (a `git.exe` inside the project never runs,
// decision 0015), started without a shell with an argument list, a time limit and an output limit,
// in an environment without the caller's GIT_ settings and without lazy fetches. No git, no
// repository at the root or no commit yet: there is no base. Neither is there one when what git
// follows from `.git` to find the objects leads off this machine, or when a file or folder git
// reads inside the repository is a link (TH-18). Checkpoints (A11) add a reference of their own and
// read two of them back; see the end of this file.
import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { type Dir, promises as fs, type Stats, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  CHECKPOINT_DIFF_FILES_MAX,
  CHECKPOINT_REF_PREFIX,
  type CheckpointDiffFile,
  type CheckpointGit,
  isSensitivePath,
  redactClip,
  withoutControls,
} from '@seyir/core';
import { MAX_FILE_BYTES } from '@seyir/mapper';
import { isRemotePath } from '../sessions/project.ts';
import { pathFolders } from '../setup/detect.ts';

/** The file at `HEAD`: its bytes, not there, over the size limit, or not readable (a failure, too slow). */
export type HeadBlob = { bytes: Uint8Array } | { absent: true } | { large: true } | { failed: true };

/** The last commit of one repository, for one request: vetted once, when it was opened. */
export interface HeadFiles {
  /** The file at `HEAD`; `rel` is clean (`cleanRel`). */
  blob(rel: string): Promise<HeadBlob>;
}

/** Where the diff route reads the last commit from; the tests give their own. */
export interface BaseReader {
  /** The repository at the root (`.git` there, not a link) with at least one commit, for one request; undefined: no base. */
  open(root: string): Promise<HeadFiles | undefined>;
}

export interface GitOptions {
  /** The git program; found on PATH by absolute folder when left out. */
  program?: string;
  /** Each call's time limit (3 s). */
  timeoutMs?: number;
  /** Told each call's arguments as it starts; the tests count the calls. */
  onCall?: (args: readonly string[]) => void;
  /** Entries listed inside the repository before git runs (`SCAN_MAX`); the tests set fewer. */
  scanMax?: number;
}

type Run = { ok: true; out: Uint8Array } | { ok: false; why: 'exit' | 'large' | 'timeout' | 'start'; code?: number };

/**
 * The options every call starts with. `--no-lazy-fetch` (git 2.44) keeps a partial clone from
 * fetching a missing object with its remote's own commands (`core.sshCommand`); `GIT_NO_LAZY_FETCH`
 * says the same, but an older git ignores the variable and stops at the option, before it opens the
 * repository: then there is no base. `--work-tree=<root>` (added per call) keeps git from resolving
 * the repository's `core.worktree`: even `cat-file` walks that path as it starts.
 */
const TOP_LEVEL = ['--no-lazy-fetch', '--no-optional-locks', '-c', 'core.fsmonitor=false'] as const;

let found: string | null | undefined;

/** `git` in an absolute PATH folder; a relative entry (`.`, empty) would be the project's own folder. */
export function findGit(): string | undefined {
  if (found !== undefined) return found ?? undefined;
  const windows = process.platform === 'win32';
  found = null;
  for (const dir of pathFolders(process.env, process.platform)) {
    const file = path.join(dir, windows ? 'git.exe' : 'git');
    try {
      if (statSync(file).isFile()) {
        found = file;
        break;
      }
    } catch {
      // not here
    }
  }
  return found ?? undefined;
}

/** What one call sets beyond the shared environment: the index it works on (a checkpoint's copy). */
interface CallEnv {
  index?: string;
}

/** The caller's environment without its GIT_ settings (a `GIT_DIR` would point elsewhere), and ours. */
function gitEnv(root: string, extra: CallEnv = {}): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {};
  for (const key of Object.keys(process.env)) if (!/^git_/i.test(key)) env[key] = process.env[key];
  Object.assign(env, {
    GIT_TERMINAL_PROMPT: '0',
    GIT_OPTIONAL_LOCKS: '0',
    // A partial clone would fetch a missing object from its remote, with the remote's own commands.
    GIT_NO_LAZY_FETCH: '1',
    GIT_NO_REPLACE_OBJECTS: '1',
    // Never look above the project for a repository, and never take the root itself as a bare one.
    GIT_CEILING_DIRECTORIES: path.dirname(root),
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'safe.bareRepository',
    GIT_CONFIG_VALUE_0: 'explicit',
  });
  if (extra.index !== undefined) env.GIT_INDEX_FILE = extra.index;
  if (process.platform === 'win32') env.NoDefaultCurrentDirectoryInExePath = '1';
  return env;
}

function run(
  program: string,
  root: string,
  args: readonly string[],
  maxBytes: number,
  timeoutMs: number,
  onCall?: (args: readonly string[]) => void,
  extra?: CallEnv,
): Promise<Run> {
  return new Promise((resolve) => {
    try {
      const all = [...TOP_LEVEL, `--work-tree=${root}`, ...args];
      onCall?.(all);
      execFile(
        program,
        all,
        {
          cwd: root,
          encoding: 'buffer',
          maxBuffer: maxBytes,
          timeout: timeoutMs,
          windowsHide: true,
          shell: false,
          env: gitEnv(root, extra),
        },
        (err, stdout) => {
          if (!err) return resolve({ ok: true, out: stdout });
          const e = err as { code?: unknown; killed?: boolean };
          if (e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return resolve({ ok: false, why: 'large' });
          if (e.killed) return resolve({ ok: false, why: 'timeout' });
          if (typeof e.code === 'number') return resolve({ ok: false, why: 'exit', code: e.code });
          resolve({ ok: false, why: 'start' });
        },
      );
    } catch {
      resolve({ ok: false, why: 'start' });
    }
  });
}

type Streamed = { ok: true } | { ok: false; why: 'exit' | 'large' | 'timeout' | 'start'; code?: number };

/** One record of `-z` output longer than this is not a path: the call stops (`large`). */
const RECORD_MAX = 64 * 1024;

/**
 * `run` for output read a NUL-ended record at a time instead of held whole: a listing of any length
 * is counted or searched in bounded memory. `onRecord` says whether to go on; when it says no, git
 * is stopped and the call is a success. Same arguments, environment and time limit as `run`.
 */
function stream(
  program: string,
  root: string,
  args: readonly string[],
  timeoutMs: number,
  onRecord: (record: string) => boolean,
  onCall?: (args: readonly string[]) => void,
  extra?: CallEnv,
): Promise<Streamed> {
  return new Promise((resolve) => {
    let child: ChildProcess;
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = (s: Streamed): void => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      resolve(s);
    };
    const stop = (s: Streamed): void => {
      done(s);
      try {
        child.kill();
      } catch {
        // already gone
      }
    };
    try {
      const all = [...TOP_LEVEL, `--work-tree=${root}`, ...args];
      onCall?.(all);
      child = spawn(program, all, {
        cwd: root,
        env: gitEnv(root, extra),
        windowsHide: true,
        shell: false,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
    } catch {
      resolve({ ok: false, why: 'start' });
      return;
    }
    timer = setTimeout(() => stop({ ok: false, why: 'timeout' }), timeoutMs);
    let pending: Buffer = Buffer.alloc(0);
    child.stdout?.on('data', (chunk: Buffer) => {
      if (settled) return;
      const buf = pending.length === 0 ? chunk : Buffer.concat([pending, chunk]);
      let start = 0;
      for (let nul = buf.indexOf(0, start); nul >= 0; nul = buf.indexOf(0, start)) {
        const record = utf8.decode(buf.subarray(start, nul));
        start = nul + 1;
        if (!onRecord(record)) {
          stop({ ok: true });
          return;
        }
      }
      pending = buf.subarray(start);
      if (pending.length > RECORD_MAX) stop({ ok: false, why: 'large' });
    });
    child.on('error', () => done({ ok: false, why: 'start' }));
    child.on('close', (code) => {
      if (settled) return;
      if (code !== 0) {
        done({ ok: false, why: 'exit', code: code ?? -1 });
        return;
      }
      // A last record git did not end with a NUL.
      if (pending.length > 0) onRecord(utf8.decode(pending));
      done({ ok: true });
    });
  });
}

// --- Where git goes from `.git` ----------------------------------------------------------------
// Before it reads an object, git follows a worktree's pointer file (`gitdir: …`), `commondir` and
// `objects/info/alternates` (and the alternates of each alternate, five deep), reads the repository's
// config files and every file their `include.path` and `includeIf.*.path` name, and opens every path
// it finds there. A path on another machine would be opened as git starts; on Windows that sends
// the person's credentials to that server (TH-18). So these files are read first, never through a
// link (every folder on the way is looked at with `lstat`, never `realpath`, which would open the
// target) and only up to a few kilobytes, and git is not started when one leads off the machine.

/** Bytes read of `.git` as a pointer file and of `commondir`; a longer one is not vetted, so not used. */
const POINTER_MAX = 4096;
/** Bytes read of one `objects/info/alternates`, and of one config file. */
const ALTERNATES_MAX = 64 * 1024;
const CONFIG_MAX = 64 * 1024;
/** Git reads the alternates of an alternate this many levels below the repository's own store. */
const ALTERNATES_DEPTH = 5;
/** Object stores looked at in all; a repository with more is not vetted, so not used. */
const STORES_MAX = 64;
/** Config files an include chain may name in all, and how deep it may go; past either, not used. */
const INCLUDES_MAX = 16;
const INCLUDE_DEPTH = 5;

/** A path git would open on another machine (`isRemotePath`, after any leading blanks). */
function offMachine(p: string): boolean {
  return isRemotePath(p.trimStart());
}

type Entry = 'file' | 'dir' | 'missing' | 'other';

/** What is at `p`, never through it: a link is `other`, and so is anything that cannot be looked at. */
async function entryAt(p: string): Promise<Entry> {
  let st: Stats;
  try {
    st = await fs.lstat(p);
  } catch (err) {
    const code = (err as { code?: unknown } | undefined)?.code;
    return code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'other';
  }
  if (st.isSymbolicLink()) return 'other';
  return st.isFile() ? 'file' : st.isDirectory() ? 'dir' : 'other';
}

/**
 * Whether a folder on the way to `p` (or `p` itself) is a link or a junction, or cannot be looked
 * at: from the root down when `p` is in the project, else from its disk's root. Each part is looked
 * at with `lstat` before the next one is named, so nothing is reached through a link; the walk stops
 * where the path stops being there.
 */
async function linkOnWay(root: string, p: string): Promise<boolean> {
  const rel = path.relative(root, p);
  const inside = rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
  let at = inside ? root : path.parse(p).root;
  const rest = inside ? rel : p.slice(at.length);
  for (const part of rest.split(path.sep)) {
    if (part === '') continue;
    at = path.join(at, part);
    const kind = await entryAt(at);
    if (kind === 'missing') return false;
    if (kind === 'other') return true;
  }
  return false;
}

const windows = process.platform === 'win32';

/**
 * Whether `p` goes up (`..`) after naming a folder: git's own realpath, and a POSIX kernel, pass
 * through that folder (a link, perhaps) before going up, which the walk above, made on the path
 * with `..` worked out, would not see.
 */
function climbsAfterName(p: string): boolean {
  let named = false;
  for (const part of p.split(windows ? /[\\/]/ : '/')) {
    if (part === '' || part === '.') continue;
    if (part !== '..') named = true;
    else if (named) return true;
  }
  return false;
}

/**
 * Where `p`, written in a file in `base`, leads as git resolves it; undefined when it is a network
 * path, goes up after a folder, or is a Windows `D:x` (from that drive's own current folder, which
 * is not known here). A Windows `\x` is on git's drive, the root's.
 */
function resolved(root: string, base: string, p: string): string | undefined {
  if (offMachine(p) || climbsAfterName(p)) return undefined;
  if (windows && /^[A-Za-z]:(?![\\/])/.test(p)) return undefined;
  const abs = path.resolve(windows && (p.startsWith('\\') || p.startsWith('/')) ? root : base, p);
  return offMachine(abs) ? undefined : abs;
}

/** Where `p`, written in a file in `base`, leads: a place on this machine reached without a link; undefined otherwise. */
async function localPath(root: string, base: string, p: string): Promise<string | undefined> {
  const abs = resolved(root, base, p);
  return abs === undefined || (await linkOnWay(root, abs)) ? undefined : abs;
}

type Small = { text: string } | { none: true } | { bad: true };

/**
 * A small file git reads on its way to the objects: not there, or its text up to `max` bytes; a
 * link, a longer file or one that cannot be read is `bad`.
 */
async function small(file: string, max: number): Promise<Small> {
  const kind = await entryAt(file);
  if (kind === 'missing') return { none: true };
  if (kind !== 'file') return { bad: true };
  try {
    const fh = await fs.open(file, 'r');
    try {
      const buf = new Uint8Array(max + 1);
      const { bytesRead } = await fh.read(buf, 0, max + 1, 0);
      if (bytesRead > max) return { bad: true };
      return { text: new TextDecoder().decode(buf.subarray(0, bytesRead)) };
    } finally {
      await fh.close();
    }
  } catch {
    return { bad: true };
  }
}

/** Without the line ends git drops from the end of a pointer file. */
function withoutEol(s: string): string {
  let end = s.length;
  while (end > 0 && (s[end - 1] === '\n' || s[end - 1] === '\r')) end--;
  return s.slice(0, end);
}

/** The one-letter escapes of a C-quoted line, as git's `unquote_c_style` reads them. */
const ESCAPES: ReadonlyMap<string, string> = new Map([
  ['a', '\x07'],
  ['b', '\b'],
  ['f', '\f'],
  ['n', '\n'],
  ['r', '\r'],
  ['t', '\t'],
  ['v', '\v'],
  ['\\', '\\'],
  ['"', '"'],
]);

const isOctal = (c: string | undefined): boolean => c !== undefined && c >= '0' && c <= '7';

/** A C-quoted alternates line (`"…"`) as git unquotes it; undefined when git would take it as written. */
function unquoted(line: string): string | undefined {
  let out = '';
  for (let i = 1; i < line.length; i++) {
    const c = line[i] as string;
    if (c === '"') return out;
    if (c !== '\\') {
      out += c;
      continue;
    }
    const next = line[i + 1];
    const simple = next === undefined ? undefined : ESCAPES.get(next);
    if (simple !== undefined) {
      out += simple;
      i += 1;
    } else if (next !== undefined && next >= '0' && next <= '3' && isOctal(line[i + 2]) && isOctal(line[i + 3])) {
      out += String.fromCharCode(Number.parseInt(line.slice(i + 1, i + 4), 8));
      i += 3;
    } else {
      return undefined;
    }
  }
  return undefined;
}

/** The paths of an alternates file, as git reads them: one a line, `#` a comment, a quoted one unquoted. */
function alternatesOf(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    if (line === '' || line.startsWith('#')) continue;
    out.push(line.startsWith('"') ? (unquoted(line) ?? line) : line);
  }
  return out;
}

/**
 * Every object store git would open from these, alternates and theirs included, that is there; undefined
 * when one is off this machine, reached through a link or not vetted.
 */
async function storesOf(root: string, own: readonly string[]): Promise<string[] | undefined> {
  const seen = new Set<string>();
  const found: string[] = [];
  let level = [...own];
  for (let depth = 0; depth <= ALTERNATES_DEPTH && level.length > 0; depth++) {
    const next: string[] = [];
    for (const store of level) {
      const key = process.platform === 'win32' ? store.toLowerCase() : store;
      if (seen.has(key)) continue;
      seen.add(key);
      if (seen.size > STORES_MAX) return undefined;
      // Never through a link: every folder down to the store, then its `info` folder, then the file.
      if (await linkOnWay(root, store)) return undefined;
      const kind = await entryAt(store);
      if (kind === 'missing') continue;
      if (kind !== 'dir') return undefined;
      found.push(store);
      const info = await entryAt(path.join(store, 'info'));
      if (info === 'missing') continue;
      if (info !== 'dir') return undefined;
      const f = await small(path.join(store, 'info', 'alternates'), ALTERNATES_MAX);
      if ('bad' in f) return undefined;
      if ('none' in f) continue;
      for (const entry of alternatesOf(f.text)) {
        // Its folders are walked when it is looked at, one level down.
        const alt = resolved(root, store, entry);
        if (alt === undefined) return undefined;
        next.push(alt);
        if (seen.size + next.length > STORES_MAX) return undefined;
      }
    }
    level = next;
  }
  return found;
}

/** What a config file sets that git opens as it starts: the files it includes and the worktree. */
interface ConfigPaths {
  includes: string[];
  worktrees: string[];
}

/**
 * `ConfigPaths` and what a checkpoint's commands would open or start besides: the attributes and
 * excludes files read with the working tree (`core.attributesFile`, `core.excludesFile`), and the
 * filter drivers the file defines (`[filter "<name>"]`), whose commands a checkpoint empties.
 */
interface ConfigFacts extends ConfigPaths {
  opened: string[];
  filters: string[];
}

const isBlank = (c: string): boolean => c === ' ' || c === '\t' || c === '\n' || c === '\r';
const isAlpha = (c: string): boolean => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
const isKeyChar = (c: string): boolean => isAlpha(c) || (c >= '0' && c <= '9') || c === '-';

/**
 * The `include.path`, `includeIf.<condition>.path` and `core.worktree` values of a config file,
 * read in one pass the way git's own parser reads it (config.c: sections, `[section "sub"]`, a key
 * on the header's line, quotes, the escapes `\t \b \n \\ \"`, a backslash at the line's end, `#`
 * and `;` comments, CRLF). Undefined when git would not read the file (it then stops, so it starts
 * nothing either) or when it holds a NUL, which git would read differently. Any key `path` of a
 * section `include…` is taken, whatever its condition: the condition is not worked out here.
 */
export function configPaths(text: string): ConfigPaths | undefined {
  const facts = readConfig(text);
  return facts === undefined ? undefined : { includes: facts.includes, worktrees: facts.worktrees };
}

/** `configPaths`, with the files and filter drivers of `ConfigFacts`; read in the same one pass. */
function readConfig(text: string): ConfigFacts | undefined {
  if (text.includes('\0')) return undefined;
  const out: ConfigFacts = { includes: [], worktrees: [], opened: [], filters: [] };
  const n = text.length;
  let i = 0;
  let atEnd = false;
  /** The next character; `\r\n` is one `\n`, and the end of the text reads as a last `\n`. */
  const next = (): string => {
    if (i >= n) {
      atEnd = true;
      return '\n';
    }
    const c = text.charAt(i++);
    if (c === '\r' && text.charAt(i) === '\n') {
      i++;
      return '\n';
    }
    return c;
  };
  /**
   * After `[`: the section's first name, lowercased (`core`, `include`, `includeif`), and its
   * subsection: the quoted one, or what follows the first dot of git's old `[section.sub]` spelling.
   */
  const header = (): { section: string; sub?: string } | undefined => {
    let name = '';
    /** git's own name for the section: `base.sub` (`[base "sub"]`, or `[base.x "sub"]` as `base.x.sub`). */
    const dotted = (full: string): { section: string; sub?: string } => {
      const dot = full.indexOf('.');
      return dot < 0 ? { section: full } : { section: full.slice(0, dot), sub: full.slice(dot + 1) };
    };
    for (;;) {
      const c = next();
      if (atEnd) return undefined;
      if (c === ']') return name === '' ? undefined : dotted(name);
      if (isBlank(c)) {
        // `[section "subsection"]`: the subsection may hold anything but a line end.
        let d = c;
        do {
          if (d === '\n') return undefined;
          d = next();
        } while (isBlank(d));
        if (d !== '"') return undefined;
        let sub = '';
        for (;;) {
          let e = next();
          if (e === '\n') return undefined;
          if (e === '"') break;
          if (e === '\\') {
            e = next();
            if (e === '\n') return undefined;
          }
          sub += e;
        }
        return next() === ']' ? dotted(`${name}.${sub}`) : undefined;
      }
      if (!isKeyChar(c) && c !== '.') return undefined;
      name += c.toLowerCase();
    }
  };
  /** After `=`: the value, up to the line's end. */
  const value = (): string | undefined => {
    let quote = false;
    let comment = false;
    let v = '';
    let trim = 0;
    for (;;) {
      let c = next();
      if (c === '\n') {
        if (quote) return undefined;
        return trim > 0 ? v.slice(0, trim) : v;
      }
      if (comment) continue;
      if (isBlank(c) && !quote) {
        if (trim === 0) trim = v.length;
        if (v.length > 0) v += c;
        continue;
      }
      if (!quote && (c === ';' || c === '#')) {
        comment = true;
        continue;
      }
      trim = 0;
      if (c === '\\') {
        c = next();
        if (c === '\n') continue;
        if (c === 't') v += '\t';
        else if (c === 'b') v += '\b';
        else if (c === 'n') v += '\n';
        else if (c === '\\' || c === '"') v += c;
        else return undefined;
        continue;
      }
      if (c === '"') {
        quote = !quote;
        continue;
      }
      v += c;
    }
  };
  let section = '';
  let comment = false;
  for (;;) {
    let c = next();
    if (c === '\n') {
      if (atEnd) return out;
      comment = false;
      continue;
    }
    if (comment || isBlank(c)) continue;
    if (c === '#' || c === ';') {
      comment = true;
      continue;
    }
    if (c === '[') {
      const s = header();
      if (s === undefined) return undefined;
      section = s.section;
      if (s.section === 'filter' && s.sub !== undefined && !out.filters.includes(s.sub)) out.filters.push(s.sub);
      continue;
    }
    if (!isAlpha(c)) return undefined;
    let key = c.toLowerCase();
    for (;;) {
      c = next();
      if (atEnd || !isKeyChar(c)) break;
      key += c.toLowerCase();
    }
    while (c === ' ' || c === '\t') c = next();
    if (c === '\n') continue; // a key alone: true, no path
    if (c !== '=') return undefined;
    const v = value();
    if (v === undefined) return undefined;
    if ((section === 'include' || section === 'includeif') && key === 'path') out.includes.push(v);
    else if (section === 'core' && key === 'worktree') out.worktrees.push(v);
    else if (section === 'core' && (key === 'attributesfile' || key === 'excludesfile')) out.opened.push(v);
  }
}

/**
 * Whether the repository's config files, and the files they include, keep git on this machine:
 * no include and no `core.worktree` names a network path, and every included file is a plain file
 * reached without a link. An include git would expand (`~/`, `%(prefix)/`) is not followed, so not
 * used; a missing one is skipped, as git skips it. Neither may the attributes or excludes file name a
 * network path. Gives the filter drivers the files define; undefined when git is not to be started.
 */
async function configStaysHere(
  root: string,
  gitDir: string,
  files: readonly string[],
): Promise<{ filters: string[] } | undefined> {
  let named = 0;
  const filters = new Set<string>();
  let level = [...files];
  for (let depth = 0; level.length > 0; depth++) {
    const next: string[] = [];
    for (const file of level) {
      const f = await small(file, CONFIG_MAX);
      if ('bad' in f) return undefined;
      if ('none' in f) continue;
      const set = readConfig(f.text);
      if (set === undefined) return undefined;
      // git resolves a relative worktree from the repository's folder; with `--work-tree` it is not
      // used at all, but a network one is refused all the same.
      for (const w of set.worktrees) if (offMachine(w) || offMachine(path.resolve(gitDir, w))) return undefined;
      for (const o of set.opened) if (offMachine(o) || offMachine(path.resolve(root, o))) return undefined;
      for (const name of set.filters) filters.add(name);
      for (const inc of set.includes) {
        if (++named > INCLUDES_MAX || depth + 1 > INCLUDE_DEPTH) return undefined;
        if (inc.startsWith('~') || inc.startsWith('%(prefix)/')) return undefined;
        const abs = await localPath(root, path.dirname(file), inc);
        if (abs === undefined) return undefined;
        next.push(abs);
      }
    }
    level = next;
  }
  return { filters: [...filters] };
}

/**
 * Where git finds a vetted repository: its own folder, the common one, and the object stores there;
 * and the filter drivers its own config files define.
 */
interface Repo {
  gitDir: string;
  common: string;
  stores: string[];
  filters: string[];
}

async function vetted(root: string): Promise<Repo | undefined> {
  if (offMachine(root)) return undefined;
  const dotGit = path.join(root, '.git');
  const kind = await entryAt(dotGit);
  let gitDir = dotGit;
  if (kind === 'file') {
    const f = await small(dotGit, POINTER_MAX);
    if (!('text' in f) || !f.text.startsWith('gitdir: ')) return undefined;
    const target = withoutEol(f.text.slice('gitdir: '.length));
    if (target === '') return undefined;
    const at = await localPath(root, root, target);
    if (at === undefined || (await entryAt(at)) !== 'dir') return undefined;
    gitDir = at;
  } else if (kind !== 'dir') {
    return undefined;
  }
  let common = gitDir;
  const c = await small(path.join(gitDir, 'commondir'), POINTER_MAX);
  if ('bad' in c) return undefined;
  if ('text' in c) {
    const at = await localPath(root, gitDir, withoutEol(c.text));
    if (at === undefined || (await entryAt(at)) !== 'dir') return undefined;
    common = at;
  }
  const configs = [
    ...new Set([gitDir, common].flatMap((d) => [path.join(d, 'config'), path.join(d, 'config.worktree')])),
  ];
  const config = await configStaysHere(root, gitDir, configs);
  if (config === undefined) return undefined;
  const stores = await storesOf(root, [...new Set([path.join(gitDir, 'objects'), path.join(common, 'objects')])]);
  return stores === undefined ? undefined : { gitDir, common, stores, filters: config.filters };
}

/**
 * Whether `<root>/.git` is a repository git may open here: a folder or a worktree's pointer file,
 * not a link, whose pointer (`gitdir:`), `commondir`, alternates, config files and their includes
 * all stay on this machine, reached without a link.
 */
export async function localRepository(root: string): Promise<boolean> {
  return (await vetted(root)) !== undefined;
}

// --- What git reads inside the repository ------------------------------------------------------
// `cat-file` of HEAD reads `HEAD`, the refs it leads to (loose files under `refs/`, `packed-refs`,
// a root ref such as `ORIG_HEAD`), `shallow`, `info/grafts`, and from every object store its loose
// objects, its packs and its `info/` (the commit-graph). git opens each through any link it finds,
// and a link there to another machine's share would be opened as git starts (TH-18). So, once a
// request, the folders git reads are listed without following anything, and a link, a junction or
// any other reparse point among their entries means no base. The listing has a budget: a repository
// with more entries is not vetted, so not used.

/** Entries listed inside a repository in all (its folders, its refs, every object store). */
export const SCAN_MAX = 65_536;
/** git follows a symbolic ref this many times (SYMREF_MAXDEPTH). */
const SYMREF_DEPTH = 5;

/** At the top of a repository's folder, what `cat-file` may open besides the root refs. */
const TOP_READ: ReadonlySet<string> = new Set([
  'HEAD',
  'packed-refs',
  'shallow',
  'info',
  'objects',
  'refs',
  'reftable',
  'config',
  'config.worktree',
  'commondir',
]);

/** A root ref's name, which git looks for at the top of the repository's folder: upper case and `_` (`ORIG_HEAD`). */
function rootRef(name: string): boolean {
  if (name === '') return false;
  for (const c of name) if (!((c >= 'A' && c <= 'Z') || c === '_')) return false;
  return true;
}

/** A name a symbolic ref may lead to here: a root ref, or one under `refs/` that neither climbs nor names a drive. */
function refTarget(name: string): boolean {
  if (rootRef(name)) return true;
  if (!name.startsWith('refs/')) return false;
  if (name.includes('..') || name.includes('\\') || name.includes(':') || name.includes('\0')) return false;
  return !name.split('/').includes('');
}

const isHex = (c: string): boolean => (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');

/** The folders listed: a repository's own, its refs, its ref tables, an object store, a store's `info/`, and folders listed one level. */
type Kind = 'top' | 'refs' | 'store' | 'objinfo' | 'flat';

/** The folder below one of `kind` that is listed too, by its name; the others are only looked at. */
function below(kind: Kind, name: string): Kind | undefined {
  if (kind === 'top') return name === 'refs' ? 'refs' : name === 'reftable' ? 'flat' : undefined;
  if (kind === 'refs') return 'refs';
  if (kind === 'store') {
    if (name === 'pack') return 'flat';
    if (name === 'info') return 'objinfo';
    return name.length === 2 && isHex(name.charAt(0)) && isHex(name.charAt(1)) ? 'flat' : undefined;
  }
  if (kind === 'objinfo') return name === 'commit-graphs' ? 'flat' : undefined;
  return undefined;
}

/** Whether git may read this entry: at the top of a repository's folder only `TOP_READ` and root refs (not `hooks/`, `logs/`). */
const readByGit = (kind: Kind, name: string): boolean => kind !== 'top' || rootRef(name) || TOP_READ.has(name);

/**
 * Lists `start` and the folders below it that git reads, never through a link: false when an entry
 * git may read is a link, a junction (any reparse point on Windows) or neither a file nor a folder,
 * or when the scan's budget runs out. Every entry listed counts. A folder that is not there holds
 * nothing. `start` itself was looked at before (`vetted`), and a folder is only gone into when its
 * entry said it is a folder, not a link.
 */
async function plainBelow(start: string, kind: Kind, scan: { left: number }): Promise<boolean> {
  const queue: Array<[string, Kind]> = [[start, kind]];
  for (let i = 0; i < queue.length; i++) {
    const [dir, k] = queue[i] as [string, Kind];
    let handle: Dir;
    try {
      handle = await fs.opendir(dir, { bufferSize: 256 });
    } catch (err) {
      const code = (err as { code?: unknown } | undefined)?.code;
      if (code === 'ENOENT' || code === 'ENOTDIR') continue;
      return false;
    }
    try {
      for await (const d of handle) {
        if (--scan.left < 0) return false;
        if (!readByGit(k, d.name)) continue;
        if (d.isSymbolicLink() || !(d.isFile() || d.isDirectory())) return false;
        const next = d.isDirectory() ? below(k, d.name) : undefined;
        if (next !== undefined) queue.push([path.join(dir, d.name), next]);
      }
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * Whether the symbolic refs from HEAD lead only to names git keeps under `refs/` or at the top of
 * the repository's folder (both listed by then), each read without a link, five deep at most.
 */
async function refsStayPlain(dirs: readonly string[]): Promise<boolean> {
  let names = ['HEAD'];
  for (let hop = 0; names.length > 0; hop++) {
    if (hop > SYMREF_DEPTH) return false;
    const next = new Set<string>();
    for (const name of names)
      for (const d of dirs) {
        const f = await small(path.join(d, ...name.split('/')), POINTER_MAX);
        if ('bad' in f) return false;
        if (!('text' in f) || !f.text.startsWith('ref:')) continue;
        const target = f.text.slice('ref:'.length).trim();
        if (!refTarget(target)) return false;
        next.add(target);
      }
    names = [...next];
  }
  return true;
}

/**
 * Whether git may be started on the repository at the root: `localRepository`, and no file or
 * folder git reads inside it for `cat-file` of HEAD is a link, with `max` entries listed at most.
 */
export async function vetRepository(root: string, max: number = SCAN_MAX): Promise<boolean> {
  return (await vetFor(root, max)) !== undefined;
}

/** `vetRepository`, giving where git finds the vetted repository. */
async function vetFor(root: string, max: number): Promise<Repo | undefined> {
  const repo = await vetted(root);
  if (repo === undefined) return undefined;
  const dirs = [...new Set([repo.gitDir, repo.common])];
  // The files named first (`info` before what is in it), then the listing, then the refs it holds.
  for (const d of dirs)
    for (const name of ['HEAD', 'packed-refs', 'shallow', 'info', path.join('info', 'grafts')])
      if ((await entryAt(path.join(d, name))) === 'other') return undefined;
  const scan = { left: max };
  for (const d of dirs) if (!(await plainBelow(d, 'top', scan))) return undefined;
  for (const s of repo.stores) if (!(await plainBelow(s, 'store', scan))) return undefined;
  return (await refsStayPlain(dirs)) ? repo : undefined;
}

/** The file `rel` at the commit `rev` (`HEAD`, or an object id), read with `cat-file` only. */
async function blobAt(
  git: string,
  root: string,
  rev: string,
  rel: string,
  timeoutMs: number,
  onCall?: (args: readonly string[]) => void,
  extra?: CallEnv,
): Promise<HeadBlob> {
  const r = await run(git, root, ['cat-file', 'blob', `${rev}:${rel}`], MAX_FILE_BYTES, timeoutMs, onCall, extra);
  if (r.ok) return { bytes: r.out };
  if (r.why === 'large') return { large: true };
  if (r.why !== 'exit') return { failed: true };
  // `blob` fails alike for a path the commit lacks and for an object the store lacks (a partial
  // clone): `-e` dies (128) only when the name does not resolve; a missing object is 1.
  const e = await run(git, root, ['cat-file', '-e', `${rev}:${rel}`], 64, timeoutMs, onCall, extra);
  return !e.ok && e.why === 'exit' && e.code === 128 ? { absent: true } : { failed: true };
}

/** The last commit, read with `git cat-file` only. */
export function gitBase(opts: GitOptions = {}): BaseReader {
  const timeoutMs = opts.timeoutMs ?? 3000;
  const scanMax = opts.scanMax ?? SCAN_MAX;
  return {
    async open(root) {
      const git = opts.program ?? findGit();
      // Listed once for the request; the next request lists it again.
      if (!git || !(await vetRepository(root, scanMax))) return undefined;
      const r = await run(git, root, ['cat-file', '-t', 'HEAD'], 64, timeoutMs, opts.onCall);
      if (!r.ok || new TextDecoder().decode(r.out).trim() !== 'commit') return undefined;
      return {
        async blob(rel) {
          // The pointers, config files and alternates (a few files) are vetted again before each
          // call; the listing inside stands for the request.
          if (!(await localRepository(root))) return { failed: true };
          return blobAt(git, root, 'HEAD', rel, timeoutMs, opts.onCall);
        },
      };
    },
  };
}

// --- What the findings and the scorecard read (decision 0025) ----------------------------------
// The files git tracks (`ls-files -z`, for G-02), the last commit's blobs (`ls-tree -r -z HEAD`,
// for KR-S3) and the last commits (`log`, for KR-S4). Each runs through the same runner as the diff
// route and after the same vetting; `ls-files` also reads the index, so the index and the files
// beside it git may open are looked at first (never through a link). `log` is kept from everything
// it could start or open beyond the objects: no signature check (`gpg.program`), no pager, no
// mailmap file, no notes, no decoration. A repository the vetting refuses counts as none.

export interface Commit {
  /** The committer time, epoch ms. */
  at: number;
  /** The subject line, filtered and clipped. */
  subject: string;
}

export interface RepoFacts {
  /** The files git tracks, root-relative with `/`; undefined when they could not be read. */
  tracked: string[] | undefined;
  /** The last commit's blobs, by path; empty without a commit, undefined when not read. */
  head: ReadonlyMap<string, string> | undefined;
  /** The last commits, newest first, at most 20; empty without a commit, undefined when not read. */
  commits: Commit[] | undefined;
}

export interface RepoReader {
  /** What git says of the repository at the root; undefined when there is none git may open there. */
  read(root: string): Promise<RepoFacts | undefined>;
}

/** Commits `log` reads (decision 0025: the last 20). */
export const COMMITS_MAX = 20;
const TRACKED_BYTES = 32 * 1024 * 1024;
const TREE_BYTES = 64 * 1024 * 1024;
const LOG_BYTES = 1024 * 1024;
const SUBJECT_MAX = 160;

/** What `ls-files` may open in a repository's own folder besides what `cat-file` reads. */
const INDEX_FILES = ['index', 'info/sparse-checkout', 'info/exclude', 'info/attributes'] as const;

/** Whether the index, the files beside it and a split index's shared parts are plain files (or not there). */
async function indexPlain(gitDir: string): Promise<boolean> {
  for (const name of INDEX_FILES) if ((await entryAt(path.join(gitDir, ...name.split('/')))) === 'other') return false;
  let handle: Dir;
  try {
    handle = await fs.opendir(gitDir, { bufferSize: 256 });
  } catch {
    return false;
  }
  try {
    for await (const d of handle)
      if (d.name.startsWith('sharedindex.') && (d.isSymbolicLink() || !d.isFile())) return false;
  } catch {
    return false;
  }
  return true;
}

const utf8 = new TextDecoder();

/** `ls-files -z`: one path a record, each once. */
export function parseTracked(out: Uint8Array): string[] {
  const seen = new Set<string>();
  for (const p of utf8.decode(out).split('\0')) if (p !== '') seen.add(p);
  return [...seen];
}

/** `ls-tree -r -z`: `<mode> <type> <id>\t<path>` a record; only blobs (a submodule is a commit). */
export function parseTree(out: Uint8Array): Map<string, string> {
  const blobs = new Map<string, string>();
  for (const rec of utf8.decode(out).split('\0')) {
    const tab = rec.indexOf('\t');
    if (tab < 0) continue;
    const head = rec.slice(0, tab).split(' ');
    const id = head[2];
    if (head[1] !== 'blob' || id === undefined) continue;
    blobs.set(rec.slice(tab + 1), id.toLowerCase());
  }
  return blobs;
}

/** `log --format=%ct%x09%s%x00`: a NUL after each record, a line end before the next. */
export function parseLog(out: Uint8Array): Commit[] {
  const list: Commit[] = [];
  for (const raw of utf8.decode(out).split('\0')) {
    const rec = raw.startsWith('\n') ? raw.slice(1) : raw;
    if (rec === '') continue;
    const tab = rec.indexOf('\t');
    const secs = Number(tab < 0 ? rec : rec.slice(0, tab));
    if (!Number.isSafeInteger(secs) || secs < 0) continue;
    const subject = tab < 0 ? '' : redactClip(withoutControls(rec.slice(tab + 1, tab + 1 + 4096)).trim(), SUBJECT_MAX);
    list.push({ at: secs * 1000, subject });
    if (list.length >= COMMITS_MAX) break;
  }
  return list;
}

/** The files git tracks, the last commit's blobs and the last commits, read with git's object and index commands only. */
export function gitRepo(opts: GitOptions = {}): RepoReader {
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const scanMax = opts.scanMax ?? SCAN_MAX;
  return {
    async read(root) {
      const git = opts.program ?? findGit();
      if (!git) return undefined;
      const repo = await vetFor(root, scanMax);
      if (repo === undefined || !(await indexPlain(repo.gitDir))) return undefined;
      const call = (args: readonly string[], max: number) => run(git, root, args, max, timeoutMs, opts.onCall);
      const ls = await call(['ls-files', '-z'], TRACKED_BYTES);
      const tracked = ls.ok ? parseTracked(ls.out) : undefined;
      const type = await call(['cat-file', '-t', 'HEAD'], 64);
      // Neither command could read it (a `.git` file naming a folder that is no repository, a git
      // that does not start): git cannot open a repository there, which counts as none.
      if (!ls.ok && !type.ok) return undefined;
      if (!type.ok || utf8.decode(type.out).trim() !== 'commit') {
        // An unborn branch: the index reads, and `cat-file` says HEAD names no object (128). Anything else is not known.
        const unborn = ls.ok && !type.ok && type.why === 'exit' && type.code === 128;
        return { tracked, head: unborn ? new Map() : undefined, commits: unborn ? [] : undefined };
      }
      const tree = await call(['ls-tree', '-r', '-z', 'HEAD'], TREE_BYTES);
      const log = await call(
        [
          '--no-pager',
          '-c',
          'log.showSignature=false',
          '-c',
          'log.mailmap=false',
          'log',
          `-${COMMITS_MAX}`,
          '--no-show-signature',
          '--no-use-mailmap',
          '--no-decorate',
          '--no-notes',
          '--no-color',
          '--format=%ct%x09%s%x00',
        ],
        LOG_BYTES,
      );
      return {
        tracked,
        head: tree.ok ? parseTree(tree.out) : undefined,
        commits: log.ok ? parseLog(log.out) : undefined,
      };
    },
  };
}

/** Changes younger than this do not count (KR-S3). */
export const STALE_AGE_MS = 24 * 60 * 60 * 1000;
/** Files hashed at most; past it the count is not worked out. */
export const STALE_FILES_MAX = 2000;
/** A file larger than this is not hashed, and the count is not worked out. */
const STALE_FILE_BYTES = 64 * 1024 * 1024;

export interface StaleInput {
  root: string;
  /** The map's files, root-relative with `/`. */
  files: readonly string[];
  /** The last commit's blobs, by path (`ls-tree`). */
  head: ReadonlyMap<string, string>;
  /** When the last commit was made, epoch ms. */
  lastCommitAt: number;
  now: number;
}

/** git's id of a blob: `blob <size>\0` and the bytes, SHA-1 (or SHA-256 for a repository that uses it). */
export function blobId(bytes: Uint8Array, algorithm: 'sha1' | 'sha256' = 'sha1'): string {
  return createHash(algorithm).update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
}

/** `bytes` with every CRLF as LF, as git stores a text file with `core.autocrlf`; undefined when it has none. */
function lfOnly(bytes: Uint8Array): Uint8Array | undefined {
  let pairs = 0;
  for (let i = 0; i + 1 < bytes.length; i++) if (bytes[i] === 13 && bytes[i + 1] === 10) pairs++;
  if (pairs === 0) return undefined;
  const out = new Uint8Array(bytes.length - pairs);
  let j = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 13 && bytes[i + 1] === 10) continue;
    out[j++] = bytes[i] as number;
  }
  return out;
}

/**
 * Changes not committed for more than a day (KR-S3, decision 0025): the map's files changed after
 * the last commit and not since the last 24 hours whose blob id is not the last commit's (once as
 * they are, once with CRLF as LF), or that the last commit lacks. A sensitive file is never opened,
 * so not counted; a link is not followed. Undefined when more than `STALE_FILES_MAX` would be hashed.
 */
export async function staleChanges(input: StaleInput): Promise<number | undefined> {
  const due: Array<{ rel: string; abs: string }> = [];
  for (const rel of input.files) {
    if (isSensitivePath(rel)) continue;
    const abs = path.join(input.root, ...rel.split('/'));
    let st: Stats;
    try {
      st = await fs.lstat(abs);
    } catch {
      continue;
    }
    if (!st.isFile() || st.mtimeMs <= input.lastCommitAt || input.now - st.mtimeMs <= STALE_AGE_MS) continue;
    if (due.length >= STALE_FILES_MAX || st.size > STALE_FILE_BYTES) return undefined;
    due.push({ rel, abs });
  }
  let changed = 0;
  for (const f of due) {
    const id = input.head.get(f.rel);
    if (id === undefined) {
      changed++;
      continue;
    }
    if (await linkOnWay(input.root, f.abs)) continue;
    let bytes: Uint8Array;
    try {
      bytes = await fs.readFile(f.abs);
    } catch {
      continue;
    }
    const algorithm = id.length === 64 ? 'sha256' : 'sha1';
    if (blobId(bytes, algorithm) === id) continue;
    const lf = lfOnly(bytes);
    if (lf !== undefined && blobId(lf, algorithm) === id) continue;
    changed++;
  }
  return changed;
}

// --- Checkpoints (A11: docs/15 §4, decision 0031) ----------------------------------------------
// A checkpoint keeps the code with a reference of its own under `CHECKPOINT_REF_PREFIX`, never a
// branch: to `HEAD` when the tracked files match it, else to the object `git stash create` makes.
// `stash create` refreshes and writes the index it works on, so it gets a copy of `.git/index` in a
// folder of ours (`GIT_INDEX_FILE`): the working tree and the index stay as they were, byte for byte.
// It reads the working tree, so what it could start there is turned off first: hooks (an empty
// `core.hooksPath` of ours), the fsmonitor, the filter drivers the repository's own config defines
// (no command, not required), gc and maintenance. A repository with a submodule is refused: git would
// run `status` inside it, with the submodule's own settings. Untracked files are counted, not kept.
// Nothing else is written: no commit, no branch, no reflog. The difference between two checkpoints
// is read from the objects only (`diff-tree`, `cat-file`), never from the working tree.

/** A checkpoint id as a reference's last part (a ULID, a test's id): nothing git would read as more. */
const REF_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const SHA1 = /^[0-9a-f]{40}$/;
/** `update-ref`'s old value: the reference must not be there yet. */
const ZERO = '0'.repeat(40);
/** All of one checkpoint's git calls together, at most; each call also has its own limit. */
const TAKE_MS = 60_000;

/** The reference of a checkpoint id; undefined for an id that is not one. Only ever under the prefix. */
export function checkpointRef(id: string): string | undefined {
  return REF_ID.test(id) ? `${CHECKPOINT_REF_PREFIX}${id}` : undefined;
}

/** A filter driver name `-c` can carry whole: no `=` (git splits there) and no control character. */
function settable(name: string): boolean {
  for (let i = 0; i < name.length; i++) if (name.charCodeAt(i) < 32 || name.charAt(i) === '=') return false;
  return name.length > 0;
}

/**
 * The settings a checkpoint's calls run with, as `-c` options, which win over every config file:
 * hooks from an empty folder of ours, no split or untracked-cache index, no look into submodules, no
 * automatic gc or maintenance, no reflog; and each filter driver of the repository's config with no
 * command and not required, so git keeps the file as it is.
 */
function quietly(hooks: string, filters: readonly string[]): string[] {
  const set = [
    `core.hooksPath=${hooks.split(path.sep).join('/')}`,
    'core.splitIndex=false',
    'splitIndex.sharedIndexExpire=never',
    'core.untrackedCache=false',
    'diff.ignoreSubmodules=all',
    'gc.auto=0',
    'maintenance.auto=false',
    'core.logAllRefUpdates=false',
    // Only a check on line-end conversion: set, git would stop on a file it would convert.
    'core.safecrlf=false',
  ];
  for (const name of filters) {
    for (const key of ['clean', 'smudge', 'process']) set.push(`filter.${name}.${key}=`);
    set.push(`filter.${name}.required=false`);
  }
  return set.flatMap((s) => ['-c', s]);
}

/** The files between two checkpoints: the first `CHECKPOINT_DIFF_FILES_MAX`, and the one asked for. */
export interface CheckpointChanges {
  files: CheckpointDiffFile[];
  truncated: boolean;
  /** With `find`: that path's entry (its new path, for a rename), wherever it came in the list. */
  found?: CheckpointDiffFile;
}

/** Two checkpoints' objects in one repository, vetted when it was opened. */
export interface CheckpointObjects {
  /** The files that differ from `from` to `to` (object ids); undefined when git could not say. */
  changes(from: string, to: string, find?: string): Promise<CheckpointChanges | undefined>;
  /** The file `rel` (clean) as the object holds it. */
  blob(object: string, rel: string): Promise<HeadBlob>;
}

export interface CheckpointGitOps {
  /** Keeps the code as it is under the checkpoint's reference; never throws. */
  take(root: string, id: string): Promise<CheckpointGit>;
  /** Deletes the references of these checkpoint ids (only under the prefix); never throws. */
  drop(root: string, ids: readonly string[]): Promise<void>;
  /** The repository for reading two checkpoints; or no repository, refused by the vetting, no git. */
  open(root: string): Promise<CheckpointObjects | 'no-git' | 'refused' | 'failed'>;
}

/** `diff-tree --name-status` letters as the contract names them; a copy is a file added. */
function changeOf(letter: string, at: string, old: string | undefined): CheckpointDiffFile | undefined {
  if (letter === 'A' || letter === 'C') return { path: at, status: 'added' };
  if (letter === 'M' || letter === 'T' || letter === 'U') return { path: at, status: 'modified' };
  if (letter === 'D') return { path: at, status: 'deleted' };
  if (letter === 'R' && old !== undefined) return { path: at, status: 'renamed', from: old };
  return undefined;
}

/** A checkpoint's git: the reference made and dropped, and two of them read back (`timeoutMs`: 20 s a call). */
export function gitCheckpoints(opts: GitOptions = {}): CheckpointGitOps {
  const timeoutMs = opts.timeoutMs ?? 20_000;
  const scanMax = opts.scanMax ?? SCAN_MAX;
  const reasonOf = (r: { why: string }): 'timeout' | 'failed' => (r.why === 'timeout' ? 'timeout' : 'failed');

  /** A folder of ours for the call's hooks and index, removed after; undefined when it cannot be made. */
  async function inTemp<T>(fn: (temp: string, hooks: string) => Promise<T>): Promise<T | undefined> {
    let temp: string;
    try {
      temp = await fs.mkdtemp(path.join(os.tmpdir(), 'checkpoint-'));
    } catch {
      return undefined;
    }
    try {
      const hooks = path.join(temp, 'hooks');
      await fs.mkdir(hooks);
      return await fn(temp, hooks);
    } catch {
      return undefined;
    } finally {
      // A git stopped at its time limit may hold the folder a moment longer (Windows): tried again.
      await fs.rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined);
    }
  }

  return {
    async take(root, id) {
      const none = (reason: NonNullable<CheckpointGit['reason']>, untracked = 0): CheckpointGit => ({
        kind: 'none',
        untracked,
        reason,
      });
      const ref = checkpointRef(id);
      const git = opts.program ?? findGit();
      if (ref === undefined || !git) return none('failed');
      if (offMachine(root)) return none('refused');
      if ((await entryAt(path.join(root, '.git'))) === 'missing') return none('no-repo');
      const repo = await vetFor(root, scanMax);
      if (repo === undefined || !(await indexPlain(repo.gitDir)) || !repo.filters.every(settable))
        return none('refused');
      const end = Date.now() + TAKE_MS;
      const made = await inTemp(async (temp, hooks): Promise<CheckpointGit> => {
        const index = path.join(temp, 'index');
        const source = path.join(repo.gitDir, 'index');
        if ((await entryAt(source)) === 'file') {
          const st = await fs.stat(source);
          await fs.copyFile(source, index);
          // git rehashes an entry changed in the index's own tick ("racy"); the copy keeps that tick,
          // never a later one, so no change is taken for unchanged.
          await fs.utimes(index, st.atime, new Date(Math.floor(st.mtimeMs)));
        }
        const settings = quietly(hooks, repo.filters);
        const extra: CallEnv = { index };
        const left = (): number => Math.min(timeoutMs, end - Date.now());
        // Read as a stream with git's own messages left unread: `stash create` warns once per file it
        // converts, which would fill a bounded buffer and fail the call.
        const listed = (args: readonly string[], onRecord: (record: string) => boolean): Promise<Streamed> => {
          const ms = left();
          if (ms <= 0) return Promise.resolve({ ok: false, why: 'timeout' });
          return stream(git, root, [...settings, ...args], ms, onRecord, opts.onCall, extra);
        };
        /** A call's short answer (an object id); a longer one stops it and is no id. */
        const said = async (args: readonly string[]): Promise<{ ok: true; text: string } | Streamed> => {
          let text = '';
          const r = await listed(args, (rec) => {
            text += rec;
            return text.length <= 256;
          });
          return r.ok ? { ok: true, text: text.trim() } : r;
        };

        const head = await said(['rev-parse', '--verify', '--quiet', 'HEAD']);
        if (!head.ok) {
          if (head.why === 'exit' && head.code === 1) return none('no-commit');
          if (head.why === 'exit' && head.code === 128) return none('no-repo');
          return none(reasonOf(head));
        }
        const at = 'text' in head ? head.text : '';
        if (!SHA1.test(at)) return none('failed');

        let submodule = false;
        const staged = await listed(['ls-files', '--stage', '-z'], (rec) => {
          submodule = rec.startsWith('160000 ');
          return !submodule;
        });
        if (submodule) return none('refused');
        if (!staged.ok) return none(reasonOf(staged));

        let untracked = 0;
        const others = await listed(['ls-files', '--others', '--exclude-standard', '-z'], (rec) => {
          if (rec !== '') untracked++;
          return true;
        });
        if (!others.ok) return none(reasonOf(others));

        const stash = await said(['stash', 'create']);
        if (!stash.ok) return none(reasonOf(stash), untracked);
        const out = 'text' in stash ? stash.text : '';
        if (out !== '' && !SHA1.test(out)) return none('failed', untracked);
        const kind = out === '' ? 'clean' : 'stash';
        const object = out === '' ? at : out;

        // The reference is the only thing written into the repository: vetted once more just before.
        if (!(await localRepository(root))) return none('refused', untracked);
        const set = await said(['update-ref', '--no-deref', ref, object, ZERO]);
        if (!set.ok) return none(reasonOf(set), untracked);
        return { kind, head: at, object, ref, untracked };
      });
      return made ?? none('failed');
    },

    async drop(root, ids) {
      const refs = ids.map(checkpointRef).filter((r): r is string => r !== undefined);
      const git = opts.program ?? findGit();
      if (refs.length === 0 || !git || offMachine(root)) return;
      const repo = await vetFor(root, scanMax);
      if (repo === undefined || !repo.filters.every(settable)) return;
      await inTemp(async (_temp, hooks) => {
        const settings = quietly(hooks, repo.filters);
        for (const ref of refs) {
          if (!(await localRepository(root))) return;
          await stream(
            git,
            root,
            [...settings, 'update-ref', '--no-deref', '-d', ref],
            timeoutMs,
            () => true,
            opts.onCall,
          );
        }
      });
    },

    async open(root) {
      const git = opts.program ?? findGit();
      if (!git) return 'failed';
      if (offMachine(root)) return 'refused';
      if ((await entryAt(path.join(root, '.git'))) === 'missing') return 'no-git';
      if ((await vetFor(root, scanMax)) === undefined) return 'refused';
      return {
        async changes(from, to, find) {
          if (!SHA1.test(from) || !SHA1.test(to) || !(await localRepository(root))) return undefined;
          const files: CheckpointDiffFile[] = [];
          let truncated = false;
          let found: CheckpointDiffFile | undefined;
          // `-z` records: the letters (`R` and `C` with a score), then the path, or the old and the new.
          let letters: string | undefined;
          let old: string | undefined;
          const r = await stream(
            git,
            root,
            ['diff-tree', '-r', '-M', '--name-status', '-z', '--no-ext-diff', '--no-textconv', from, to],
            timeoutMs,
            (rec) => {
              if (letters === undefined) {
                letters = rec;
                return true;
              }
              const letter = letters.charAt(0);
              if ((letter === 'R' || letter === 'C') && old === undefined) {
                old = rec;
                return true;
              }
              const entry = changeOf(letter, rec, old);
              letters = undefined;
              old = undefined;
              if (entry === undefined) return true;
              if (find !== undefined && entry.path === find) found = entry;
              if (files.length < CHECKPOINT_DIFF_FILES_MAX) files.push(entry);
              else truncated = true;
              return !truncated || (find !== undefined && found === undefined);
            },
            opts.onCall,
          );
          if (!r.ok) return undefined;
          return { files, truncated, ...(found === undefined ? {} : { found }) };
        },
        async blob(object, rel) {
          if (!SHA1.test(object) || !(await localRepository(root))) return { failed: true };
          return blobAt(git, root, object, rel, timeoutMs, opts.onCall);
        },
      };
    },
  };
}
