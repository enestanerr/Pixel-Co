// One project's index (docs/10 §2, §9): the inventory, what was learned from each file, and the map
// built from them. A full scan walks the project; an update reads only the files that changed and
// builds the map again from the same facts, so both give the same map for the same files
// (ENT-DIZIN). A change to a manifest, a lock file, a TypeScript config or an ignore rule changes
// how every file is read, so it starts a full scan; files whose size and time did not change are
// not read again.
import { createHash } from 'node:crypto';
import { promises as fs, type Stats } from 'node:fs';
import path from 'node:path';
import {
  diffMaps,
  isSensitivePath,
  type LayerId,
  type MapDiff,
  type ProjectMap,
  type Stack,
  type Subproject,
} from '@seyir/core';
import { DETECTORS, type Detector, type ScanContext } from '../detectors/index.ts';
import { type FileFacts, factsVersion } from '../grammar/analyze.ts';
import { type Analyzer, inThreadAnalyzer } from '../grammar/pool.ts';
import { buildMap, type FileState, type InvFile } from '../scan/build.ts';
import { isBinaryByName, languageOf } from '../scan/languages.ts';
import { baseOf, dirOf } from '../scan/manifests.ts';
import { globTest, isLockFile, isProjectFile, type ProjectInfo, readProjectInfo } from '../scan/project.ts';
import { detectStacks } from '../scan/stacks.ts';
import { IgnoreRules, underPlainFolders, walkProject } from '../scan/walk.ts';

/** The scan budget (docs/10 §2.5). */
export const MAX_FILES = 50_000;
export const TIME_BUDGET_MS = 60_000;
/** Larger files are counted, not read (docs/10 §2.2). */
export const MAX_FILE_BYTES = 1024 * 1024;
/** Lock files are read up to this size: a large monorepo's lock is bigger than any source file. */
export const MAX_LOCK_BYTES = 16 * 1024 * 1024;
/** Folders named when the time ran out before their files were read. */
const MAX_SKIPPED_DIRS = 100;

/** What `file_index` keeps of a file (docs/05): enough to skip it next time. */
export interface IndexedFile {
  path: string;
  size: number;
  mtimeMs: number;
  /** Content digest; `''` for a file that was not read. */
  hash: string;
  lang: string;
  layer: LayerId;
  facts: FileFacts;
}

export interface IndexOptions {
  /** Where files are analyzed; in this thread by default. */
  analyzer?: Analyzer;
  maxFiles?: number;
  timeBudgetMs?: number;
  /** The clock of the budget and of `generatedAt`. */
  now?: () => number;
  /** Files read at the same time. */
  concurrency?: number;
  /** Called as files are read, and once at the end. */
  onProgress?: (scanned: number, total: number) => void;
  /** Rows of `file_index` from an earlier run: a file of the same size and time is not read again. */
  known?: Iterable<IndexedFile>;
  /** Root-relative paths never walked, watched or read: the private folders the engine names. */
  excluded?: readonly string[];
  /**
   * Whether a file's contents are never read, only counted: the core's list by default; the engine
   * adds the agent's own files, which the core does not know (İ-10).
   */
  sensitive?: (rel: string) => boolean;
  /** Paths expected to answer without a check of the caller (`config.json`, docs/11 §3.2). */
  openEndpoints?: readonly string[];
}

export type FileChange = { kind: 'add' | 'change' | 'unlink' | 'addDir' | 'unlinkDir'; rel: string };

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const absOf = (root: string, rel: string): string => path.join(root, ...rel.split('/'));
const short = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 12);

/** A change that alters how every file is read: a full scan follows. */
export function needsFullScan(c: FileChange): boolean {
  if (c.kind === 'addDir' || c.kind === 'unlinkDir') return true;
  const name = baseOf(c.rel);
  return isProjectFile(c.rel) || isLockFile(c.rel) || name === '.gitignore' || c.rel === '.git/info/exclude';
}

/** Folders with a manifest that are apps of their own (docs/10 §2.1): workspaces and `apps|packages|services/*`. */
function subprojectsOf(info: ProjectInfo, stacks: readonly Stack[]): Subproject[] {
  const globs = info.workspaceGlobs.filter((g) => !g.startsWith('!')).map(globTest);
  const dirs = [...new Set(info.manifests.map(dirOf))].filter(
    (d) => d !== '' && (/^(apps|packages|services)\/[^/]+$/.test(d) || globs.some((g) => g.test(d))),
  );
  return dirs.sort(byText).map((dir) => ({
    path: dir,
    name: info.npm.find((m) => m.dir === dir)?.name ?? info.pyNames[dir] ?? baseOf(dir),
    stacks: [...new Set(stacks.filter((s) => s.path === dir || s.path.startsWith(`${dir}/`)).map((s) => s.name))].sort(
      byText,
    ),
  }));
}

export class ProjectIndex {
  readonly root: string;
  private readonly opts: IndexOptions;
  private readonly analyzer: Analyzer;
  private readonly now: () => number;
  private readonly ignore: IgnoreRules;
  private inv = new Map<string, InvFile>();
  private state = new Map<string, FileState>();
  private known = new Map<string, IndexedFile>();
  private info: ProjectInfo | undefined;
  private stacks: Stack[] = [];
  private subprojects: Subproject[] = [];
  private ctx: ScanContext = { files: [], stacks: [], packageManagers: {}, projectDirs: [''] };
  private ctxId = 0;
  private ctxKey = '';
  private active: Detector[] = [];
  private skipped: Array<{ id: string; why: string }> = [];
  private links = 0;
  private truncated: ProjectMap['coverage']['truncated'];
  private current: ProjectMap | undefined;

  constructor(root: string, opts: IndexOptions = {}) {
    this.root = root;
    this.opts = opts;
    this.analyzer = opts.analyzer ?? inThreadAnalyzer();
    this.now = opts.now ?? Date.now;
    this.ignore = new IgnoreRules(root, opts.excluded);
    for (const k of opts.known ?? []) this.known.set(k.path, k);
  }

  get map(): ProjectMap | undefined {
    return this.current;
  }

  /** Walks the whole project and builds the map. */
  async scan(): Promise<ProjectMap> {
    const start = this.now();
    const deadline = start + (this.opts.timeBudgetMs ?? TIME_BUDGET_MS);
    this.ignore.forget();
    // What an earlier scan learned stays usable for files that did not change.
    for (const [rel, s] of this.state) {
      const f = this.inv.get(rel);
      if (f)
        this.known.set(rel, {
          path: rel,
          size: f.size,
          mtimeMs: f.mtimeMs,
          hash: s.hash,
          lang: f.lang,
          layer: 'service',
          facts: s.facts,
        });
    }
    const walk = await walkProject(this.root, {
      maxFiles: this.opts.maxFiles ?? MAX_FILES,
      deadline,
      now: this.now,
      ...(this.opts.excluded ? { excluded: this.opts.excluded } : {}),
    });
    const inv = new Map<string, InvFile>();
    for (const w of walk.files) inv.set(w.rel, this.invFile(w.rel, w.size, w.mtimeMs));
    this.inv = inv;
    this.state = new Map();
    this.links = walk.links;
    this.truncated = walk.truncated;

    // Manifests and stacks; the small files stacks read are kept for them.
    const texts = new Map<string, string>();
    const info = await readProjectInfo(new Set(inv.keys()), async (rel, lock) => {
      const f = inv.get(rel);
      if (!f || f.sensitive || f.size > (lock ? MAX_LOCK_BYTES : MAX_FILE_BYTES)) return undefined;
      try {
        const text = await fs.readFile(absOf(this.root, rel), 'utf8');
        if (!lock) texts.set(rel, text);
        return text;
      } catch {
        return undefined;
      }
    });
    const stackFiles = [...inv.values()].filter((f) => /^(docker-)?compose(\.[^/]+)?\.ya?ml$/i.test(baseOf(f.rel)));
    for (const f of stackFiles) {
      if (texts.has(f.rel) || f.sensitive || f.large) continue;
      try {
        texts.set(f.rel, await fs.readFile(absOf(this.root, f.rel), 'utf8'));
      } catch {
        // gone since the walk
      }
    }
    const { stacks, packageManagers } = detectStacks({
      files: walk.files,
      npm: info.npm,
      deps: info.deps,
      text: (rel) => texts.get(rel),
    });
    this.info = info;
    this.stacks = stacks;
    this.subprojects = subprojectsOf(info, stacks);
    const projectDirs = [...new Set(['', ...info.manifests.map(dirOf)])].sort(byText);
    const openEndpoints = [...(this.opts.openEndpoints ?? [])];
    this.setContext({ files: [], stacks, packageManagers, projectDirs, openEndpoints });

    // Every file that can be read is read, the ones learned before excepted.
    const todo = [...inv.values()].filter((f) => this.readable(f)).map((f) => f.rel);
    const left = await this.analyze(todo, deadline, true);
    if (left.length > 0 && !this.truncated) {
      this.truncated = {
        reason: 'time-limit',
        skippedDirs: [...new Set(left.map(dirOf))].sort(byText).slice(0, MAX_SKIPPED_DIRS),
      };
    }
    this.known.clear();
    return this.rebuild();
  }

  /** Applies a batch of watcher events; the diff tells what changed in the map. */
  async update(changes: readonly FileChange[]): Promise<MapDiff> {
    const before = this.current;
    if (!before || changes.some(needsFullScan)) {
      const after = await this.scan();
      return diffMaps(before, after);
    }
    const touched = new Set<string>();
    let filesChanged = false;
    for (const c of changes) {
      if (this.ignore.ignores(c.rel)) continue;
      if (c.kind === 'unlink') {
        if (this.inv.delete(c.rel)) filesChanged = true;
        this.state.delete(c.rel);
        touched.delete(c.rel);
        continue;
      }
      if (!(await underPlainFolders(this.root, c.rel))) {
        // Under a link or a junction: the walk never goes there, so a change there is not read.
        if (this.inv.delete(c.rel)) filesChanged = true;
        this.state.delete(c.rel);
        touched.delete(c.rel);
        continue;
      }
      let st: Stats;
      try {
        st = await fs.lstat(absOf(this.root, c.rel));
      } catch {
        if (this.inv.delete(c.rel)) filesChanged = true;
        this.state.delete(c.rel);
        touched.delete(c.rel);
        continue;
      }
      if (st.isSymbolicLink() || !st.isFile() || (this.truncated && !this.inv.has(c.rel))) {
        // A new link, or a file past the budget: what the walk decides, a full scan decides.
        const after = await this.scan();
        return diffMaps(before, after);
      }
      if (!this.inv.has(c.rel)) filesChanged = true;
      this.inv.set(c.rel, this.invFile(c.rel, st.size, st.mtimeMs));
      this.state.delete(c.rel);
      touched.add(c.rel);
    }
    if (filesChanged) this.setContext(this.ctx);
    const todo = [...touched].filter((rel) => {
      const f = this.inv.get(rel);
      return f !== undefined && this.readable(f);
    });
    await this.analyze(todo, Number.POSITIVE_INFINITY, false);
    return diffMaps(before, this.rebuild());
  }

  /** The rows `file_index` keeps, in path order. */
  files(): IndexedFile[] {
    const layers = new Map<string, LayerId>();
    for (const n of this.current?.nodes ?? []) if (n.kind === 'file' && n.path) layers.set(n.path, n.layer);
    return [...this.inv.values()]
      .sort((a, b) => byText(a.rel, b.rel))
      .map((f) => {
        const s = this.state.get(f.rel);
        return {
          path: f.rel,
          size: f.size,
          mtimeMs: f.mtimeMs,
          hash: s?.hash ?? '',
          lang: f.lang,
          layer: layers.get(f.rel) ?? 'service',
          facts: s?.facts ?? { v: '' },
        };
      });
  }

  /** Whether `rel` is a path the project's ignore rules keep: for the watcher. */
  ignores(rel: string, dir = false): boolean {
    return this.ignore.ignores(rel, dir);
  }

  private invFile(rel: string, size: number, mtimeMs: number): InvFile {
    return {
      rel,
      size,
      mtimeMs,
      lang: languageOf(rel),
      sensitive: (this.opts.sensitive ?? isSensitivePath)(rel),
      large: size > MAX_FILE_BYTES,
      binaryName: isBinaryByName(rel),
    };
  }

  /** A file whose contents may be read: not over the size limit, not binary by name, not a key. */
  private readable(f: InvFile): boolean {
    return !f.large && !f.binaryName && (!f.sensitive || f.lang === 'env');
  }

  private setContext(base: ScanContext): void {
    const files = [...this.inv.values()]
      .map((f) => ({ rel: f.rel, lang: f.lang }))
      .sort((a, b) => byText(a.rel, b.rel));
    this.ctx = { ...base, files };
    this.ctxId = this.analyzer.context(this.ctx);
    this.active = DETECTORS.filter((d) => {
      try {
        return d.applies(this.ctx);
      } catch {
        return false;
      }
    });
    this.skipped = DETECTORS.filter((d) => !this.active.includes(d)).map((d) => ({ id: d.id, why: 'not-applicable' }));
    // Facts depend on the detectors that read the file and on what they read from the context.
    this.ctxKey = short(JSON.stringify([this.ctx.packageManagers, this.ctx.projectDirs, this.ctx.openEndpoints ?? []]));
  }

  /** The detectors that look at `rel`. */
  private detectorsOf(f: InvFile): string[] {
    const one: ScanContext = { ...this.ctx, files: [{ rel: f.rel, lang: f.lang }] };
    return this.active
      .filter((d) => {
        try {
          return d.files(one).includes(f.rel);
        } catch {
          return false;
        }
      })
      .map((d) => d.id);
  }

  /** Reads `rels`, a few at a time, until the deadline; returns the ones left unread. Only a full scan reports progress. */
  private async analyze(rels: readonly string[], deadline: number, progress: boolean): Promise<string[]> {
    const total = rels.length;
    let next = 0;
    let done = 0;
    const left: string[] = [];
    const report = progress ? this.opts.onProgress : undefined;
    const one = async (rel: string): Promise<void> => {
      const f = this.inv.get(rel);
      if (!f) return;
      const detectors = this.detectorsOf(f);
      const version = `${factsVersion(detectors)}|${this.ctxKey}`;
      const prev = this.known.get(rel);
      if (prev && prev.size === f.size && prev.mtimeMs === f.mtimeMs && prev.facts.v === version) {
        this.state.set(rel, { hash: prev.hash, facts: prev.facts });
        return;
      }
      const out = await this.analyzer.analyze(this.ctxId, {
        rel,
        abs: absOf(this.root, rel),
        lang: f.lang,
        sensitive: f.sensitive,
        detectors,
        version,
        ...(prev && prev.hash !== '' ? { prev: { hash: prev.hash, v: prev.facts.v } } : {}),
      });
      if ('error' in out) {
        if (/ENOENT|EISDIR|ENOTDIR/.test(out.error)) this.inv.delete(rel);
        else this.state.set(rel, { hash: '', facts: { v: '' } });
      } else if ('same' in out) {
        if (prev) this.state.set(rel, { hash: out.hash, facts: prev.facts });
      } else this.state.set(rel, { hash: out.hash, facts: out.facts });
    };
    const lanes = Math.max(1, this.opts.concurrency ?? 8);
    await Promise.all(
      Array.from({ length: Math.min(lanes, total) }, async () => {
        for (;;) {
          const i = next++;
          const rel = rels[i];
          if (rel === undefined) return;
          if (this.now() > deadline) {
            left.push(rel);
            continue;
          }
          await one(rel);
          done++;
          if (report && done % 50 === 0) report(done, total);
        }
      }),
    );
    report?.(done, total);
    return left.sort(byText);
  }

  private rebuild(): ProjectMap {
    const info = this.info;
    if (!info) throw new Error('scan first');
    const prev = this.current?.generatedAt ?? 0;
    const map = buildMap({
      root: this.root,
      generatedAt: Math.max(this.now(), prev + 1),
      inv: this.inv,
      state: this.state,
      info,
      stacks: this.stacks,
      subprojects: this.subprojects,
      ctx: this.ctx,
      detectorsRun: this.active.map((d) => d.id),
      detectorsSkipped: this.skipped,
      links: this.links,
      ...(this.truncated ? { truncated: this.truncated } : {}),
    });
    this.current = map;
    return map;
  }
}

/** Scans `root` once (docs/10 §12 `scan`). */
export async function scan(root: string, opts: IndexOptions = {}): Promise<ProjectMap> {
  return new ProjectIndex(root, opts).scan();
}
