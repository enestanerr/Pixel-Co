// The project walk (docs/10 §2): every file the project's `.gitignore` keeps, minus the folders that
// are always build output or packages. A link or a junction is never followed: it may lead out of
// the project, onto a network share or into a loop. The walk only reads folders and `.gitignore`; a
// rule file is read only when it and every folder on its way are plain ones, never through a link.
// The folders the engine names private (the agent's and its own data) are never walked.
import { closeSync, type Dirent, promises as fs, lstatSync, openSync, readSync } from 'node:fs';
import path from 'node:path';
import ignore, { type Ignore } from 'ignore';

/** Folders never walked, at any depth (docs/10 §2.2). */
export const ALWAYS_SKIPPED = new Set([
  '.git',
  'node_modules',
  '.venv',
  'venv',
  '__pycache__',
  'dist',
  'build',
  '.next',
  '.turbo',
  'coverage',
  'target',
  'vendor',
]);

/** A `.gitignore` longer than this is read only up to here. */
const MAX_IGNORE_BYTES = 256 * 1024;
/**
 * A rule longer than this is dropped before `ignore` sees it: one 256 KiB rule took the package about
 * 6 s and then threw (A7, scorecard agent); a 4 096-character rule of stars takes it ~25 ms.
 */
export const MAX_IGNORE_RULE = 4096;

/** The rule file's text with every over-long line dropped; one pass, no regular expression. */
export function boundedRules(text: string): string {
  const out: string[] = [];
  let start = 0;
  while (start <= text.length) {
    let end = text.indexOf('\n', start);
    if (end === -1) end = text.length;
    if (end - start <= MAX_IGNORE_RULE) out.push(text.slice(start, end));
    start = end + 1;
  }
  return out.join('\n');
}

/** The rules of one `.gitignore`, for paths under `base` (project-relative, `''` at the root). */
interface Rules {
  base: string;
  ig: Ignore;
}

export interface WalkEntry {
  /** Project-relative, forward slashes. */
  rel: string;
  size: number;
  mtimeMs: number;
}

export interface WalkLimits {
  maxFiles: number;
  /** When the walk must stop, on `now`'s clock. */
  deadline: number;
  now: () => number;
  /** Root-relative paths never walked, at any case: the private folders and files under the root. */
  excluded?: readonly string[];
}

/** Whether `rel` or a folder above it is one of `excluded` (lower-cased). */
export function isExcluded(excluded: ReadonlySet<string>, rel: string): boolean {
  if (excluded.size === 0) return false;
  const lower = rel.toLowerCase();
  for (let at = lower.indexOf('/'); at >= 0; at = lower.indexOf('/', at + 1))
    if (excluded.has(lower.slice(0, at))) return true;
  return excluded.has(lower);
}

const lowerSet = (paths: readonly string[] | undefined): Set<string> =>
  new Set((paths ?? []).map((p) => p.toLowerCase()));

export interface WalkResult {
  files: WalkEntry[];
  links: number;
  truncated?: { reason: 'file-limit' | 'time-limit'; skippedDirs: string[] };
}

/** Whether the deepest rule file with an opinion ignores `rel`; a deeper file overrides (git). */
function ignored(chain: readonly Rules[], rel: string, dir: boolean): boolean {
  for (let i = chain.length - 1; i >= 0; i--) {
    const rules = chain[i];
    if (!rules) continue;
    const sub = rules.base === '' ? rel : rel.slice(rules.base.length + 1);
    if (sub === '') continue;
    try {
      const r = rules.ig.test(dir ? `${sub}/` : sub);
      if (r.ignored) return true;
      if (r.unignored) return false;
    } catch {
      // a name the matcher refuses is not ignored
    }
  }
  return false;
}

/**
 * Whether every folder on the way to `rel` under `root` is a plain one, no link and no junction: a
 * watcher event under a link names a file the walk never reaches, and it is not read either.
 */
export async function underPlainFolders(root: string, rel: string): Promise<boolean> {
  const parts = rel.split('/');
  let abs = root;
  for (let i = 0; i < parts.length - 1; i++) {
    abs = path.join(abs, parts[i] ?? '');
    try {
      const st = await fs.lstat(abs);
      if (st.isSymbolicLink() || !st.isDirectory()) return false;
    } catch {
      return false;
    }
  }
  return true;
}

/** Whether `rel` is a plain file under `root` reached through plain folders: no link on the way. */
async function plainFile(root: string, rel: string): Promise<boolean> {
  const parts = rel.split('/');
  let abs = root;
  for (let i = 0; i < parts.length; i++) {
    abs = path.join(abs, parts[i] ?? '');
    try {
      const st = await fs.lstat(abs);
      if (st.isSymbolicLink() || !(i < parts.length - 1 ? st.isDirectory() : st.isFile())) return false;
    } catch {
      return false;
    }
  }
  return true;
}

function plainFileSync(root: string, rel: string): boolean {
  const parts = rel.split('/');
  let abs = root;
  for (let i = 0; i < parts.length; i++) {
    abs = path.join(abs, parts[i] ?? '');
    const st = lstatSync(abs, { throwIfNoEntry: false });
    if (!st || st.isSymbolicLink() || !(i < parts.length - 1 ? st.isDirectory() : st.isFile())) return false;
  }
  return true;
}

/** The rules of the rule file at `rel` under `root`, for paths under `base`. */
async function readRules(root: string, rel: string, base: string): Promise<Rules | undefined> {
  if (!(await plainFile(root, rel))) return undefined;
  try {
    const handle = await fs.open(path.join(root, ...rel.split('/')), 'r');
    try {
      const buf = new Uint8Array(MAX_IGNORE_BYTES);
      const { bytesRead } = await handle.read(buf, 0, MAX_IGNORE_BYTES, 0);
      return { base, ig: ignore().add(boundedRules(new TextDecoder().decode(buf.subarray(0, bytesRead)))) };
    } finally {
      await handle.close();
    }
  } catch {
    return undefined;
  }
}

function readRulesSync(root: string, rel: string, base: string): Rules | undefined {
  if (!plainFileSync(root, rel)) return undefined;
  let fd: number | undefined;
  try {
    fd = openSync(path.join(root, ...rel.split('/')), 'r');
    const buf = new Uint8Array(MAX_IGNORE_BYTES);
    const n = readSync(fd, buf, 0, MAX_IGNORE_BYTES, 0);
    return { base, ig: ignore().add(boundedRules(new TextDecoder().decode(buf.subarray(0, n)))) };
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

const join = (base: string, name: string): string => (base === '' ? name : `${base}/${name}`);

/**
 * What the walk would decide for one path, for the watcher and the incremental index: an always
 * skipped folder on the way, or a rule of `.git/info/exclude` or of a `.gitignore` above it. Rule
 * files are read once and kept; `forget` drops them when one changes.
 */
export class IgnoreRules {
  private readonly byDir = new Map<string, Rules | undefined>();
  private exclude: Rules | undefined | null = null;

  private readonly root: string;
  private readonly excluded: ReadonlySet<string>;

  constructor(root: string, excluded?: readonly string[]) {
    this.root = root;
    this.excluded = lowerSet(excluded);
  }

  ignores(rel: string, dir = false): boolean {
    const parts = rel.split('/');
    if (parts.some((p, i) => (i < parts.length - 1 || dir) && ALWAYS_SKIPPED.has(p))) return true;
    if (!dir && parts[parts.length - 1] === '.git') return true;
    if (isExcluded(this.excluded, rel)) return true;
    if (this.exclude === null) this.exclude = readRulesSync(this.root, '.git/info/exclude', '');
    const chain: Rules[] = this.exclude ? [this.exclude] : [];
    let base = '';
    for (let i = 0; i < parts.length; i++) {
      const rules = this.rulesOf(base);
      if (rules) chain.push(rules);
      const sub = parts.slice(0, i + 1).join('/');
      if (ignored(chain, sub, i < parts.length - 1 || dir)) return true;
      base = sub;
    }
    return false;
  }

  forget(): void {
    this.byDir.clear();
    this.exclude = null;
  }

  private rulesOf(dir: string): Rules | undefined {
    if (!this.byDir.has(dir)) this.byDir.set(dir, readRulesSync(this.root, join(dir, '.gitignore'), dir));
    return this.byDir.get(dir);
  }
}

/**
 * Walks `root` breadth first. Stops at `maxFiles` files or at the deadline; the folders not reached
 * are named so the map can say what it left out (docs/10 §2.5).
 */
export async function walkProject(root: string, limits: WalkLimits): Promise<WalkResult> {
  const files: WalkEntry[] = [];
  let links = 0;
  const excluded = lowerSet(limits.excluded);
  const base: Rules[] = [];
  const exclude = await readRules(root, '.git/info/exclude', '');
  if (exclude) base.push(exclude);
  const queue: Array<{ rel: string; chain: Rules[] }> = [{ rel: '', chain: base }];
  let truncated: WalkResult['truncated'];

  while (queue.length > 0) {
    const at = queue.shift();
    if (!at) break;
    if (limits.now() > limits.deadline) {
      truncated = { reason: 'time-limit', skippedDirs: [at.rel, ...queue.map((q) => q.rel)] };
      break;
    }
    const abs = at.rel === '' ? root : path.join(root, ...at.rel.split('/'));
    let entries: Dirent[];
    try {
      entries = await fs.readdir(abs, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    let chain = at.chain;
    if (entries.some((e) => e.name === '.gitignore' && e.isFile())) {
      const rules = await readRules(root, join(at.rel, '.gitignore'), at.rel);
      if (rules) chain = [...chain, rules];
    }
    const found: string[] = [];
    for (const e of entries) {
      const rel = join(at.rel, e.name);
      if (isExcluded(excluded, rel)) continue;
      if (e.isSymbolicLink()) {
        links++;
        continue;
      }
      if (e.isDirectory()) {
        if (ALWAYS_SKIPPED.has(e.name) || ignored(chain, rel, true)) continue;
        queue.push({ rel, chain });
      } else if (e.isFile()) {
        if (e.name === '.git' || ignored(chain, rel, false)) continue;
        found.push(rel);
      }
    }
    const room = limits.maxFiles - files.length;
    const taken = found.length > room ? found.slice(0, room) : found;
    const stats = await Promise.all(
      taken.map(async (rel) => {
        try {
          const st = await fs.lstat(path.join(root, ...rel.split('/')));
          return st.isFile() ? { rel, size: st.size, mtimeMs: st.mtimeMs } : undefined;
        } catch {
          return undefined;
        }
      }),
    );
    for (const s of stats) if (s) files.push(s);
    if (found.length > room) {
      truncated = { reason: 'file-limit', skippedDirs: [at.rel, ...queue.map((q) => q.rel)] };
      break;
    }
  }
  files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return truncated ? { files, links, truncated } : { files, links };
}
