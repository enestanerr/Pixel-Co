// The map of each project (docs/10, docs/18 §4): scanned when asked or when a session starts there,
// kept current by the watcher, stored so the next start reads only the files that changed, and
// served by the map routes. Analysis runs in worker threads, so the hook receiver never waits; an
// update from the watcher reads at most 50 files a second while the agent works (docs/10 §9). A
// folder the root guard refuses is never touched: no scan, no watcher, no stored map (decision 0022).
import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import {
  type Clock,
  diffMaps,
  type EventOf,
  FILE_LINES_MAX,
  type FileSlice,
  type LensId,
  type LensView,
  type MapDiff,
  type MapImpact,
  type MapSummary,
  type NodeDetail,
  type NodePage,
  type ProjectMap,
  type RootRefusal,
  redactClip,
  type ScanProgress,
  shellClass,
  type TestRun,
} from '@seyir/core';
import {
  type Analyzer,
  type FileChange,
  find,
  impactOf,
  lens,
  type NodeQuery,
  needsFullScan,
  nodeDetail,
  ProjectIndex,
  summaryOf,
  workerAnalyzer,
} from '@seyir/mapper';
import { resolveHome } from '../home.ts';
import type { TaskLookup } from '../sessions/tasks.ts';
import type { FileIndexRow, Store } from '../store/store.ts';
import { systemTimers, type Timers } from '../timers.ts';
import { type MapLocator, mapLocator } from './locate.ts';
import { cleanRel, foldsCase } from './paths.ts';
import { type FileRefusal, readGuarded, refuseByPath } from './read.ts';
import { isPrivateFile, localRealpath, type RootGuard, rootGuard } from './roots.ts';
import { ProjectWatcher } from './watch.ts';

export { cleanRel } from './paths.ts';
export type { FileRefusal } from './read.ts';

export type MapEvent =
  | { type: 'map.changed'; projectId: string; diff: MapDiff }
  | { type: 'scan.progress'; projectId: string; progress: ScanProgress }
  | { type: 'scan.failed'; projectId: string };

/** What the stream needs of the maps: their events. */
export interface MapEvents {
  subscribe(listener: (e: MapEvent) => void): () => void;
}

export interface MapServiceOptions {
  store: Store;
  clock: Clock;
  /** Where files are analyzed; worker threads by default. */
  analyzer?: Analyzer;
  /** Watch each scanned project for changes (the engine does; most tests do not). */
  watch?: boolean;
  timers?: Timers;
  /** Watcher batching (300 ms). */
  batchMs?: number;
  /** Files an update reads per second while an agent works (50). */
  filesPerSecond?: number;
  /** A backlog larger than this is a full scan instead (a branch switch, a generator). */
  bulkChanges?: number;
  /** Projects watched at the same time; the one scanned longest ago stops first. */
  maxWatched?: number;
  /** Scan budget, passed to the index (tests make it small). */
  maxFiles?: number;
  timeBudgetMs?: number;
  /** Which folders may be scanned and what is private under them; this process's home by default. */
  roots?: RootGuard;
  /** A folder's own task names (`make check`), so the tests lens knows them as test commands. */
  tasks?: (cwd: string) => TaskLookup | undefined;
  /** Paths expected to answer anyone (`config.json` `openEndpoints`), beyond the mapper's own list. */
  openEndpoints?: readonly string[];
  /** The security lens from the findings the engine keeps (decision 0025); the map-only lens without it. */
  securityLens?: (projectId: string, map: ProjectMap) => LensView | undefined;
  /** What a project's watcher saw change, batch by batch (a connected tool session tells it; docs/16 §5). */
  onWatched?: (projectId: string, changes: readonly FileChange[]) => void;
}

/** Sessions the tests lens looks through for the last test run, newest first. */
export const TEST_RUN_SESSIONS = 20;

/**
 * The last test command an agent ran in the project and how it ended (docs/10 §8.4), from the
 * events: in the newest of the project's last 20 sessions that has one, the test command (class
 * `cmd.test`) that finished last. It failed when the command did not end well or its runner counted
 * failures (as the session summary says it).
 */
export function lastTestRun(
  store: Store,
  projectId: string,
  tasks?: (cwd: string) => TaskLookup | undefined,
): TestRun | undefined {
  for (const s of store.sessions({ projectId, limit: TEST_RUN_SESSIONS })) {
    const task = s.cwd ? tasks?.(s.cwd) : undefined;
    const runs = new Set<string>();
    for (const e of store.events({ sessionId: s.id, kinds: ['tool.started'] }))
      if (e.kind === 'tool.started' && shellClass(e, task ? { task } : {})?.key === 'cmd.test') runs.add(e.toolUseId);
    if (runs.size === 0) continue;
    let end: EventOf<'tool.finished'> | undefined;
    for (const e of store.events({ sessionId: s.id, kinds: ['tool.finished'] }))
      if (e.kind === 'tool.finished' && runs.has(e.toolUseId)) end = e;
    if (!end) continue;
    const counts = end.testSummary;
    return {
      sessionId: s.id,
      at: end.ts,
      ok: end.ok && (counts?.failed ?? 0) === 0,
      ...(counts ? { passed: counts.passed, failed: counts.failed, total: counts.total } : {}),
    };
  }
  return undefined;
}

/** What `scan` did: started (or queued) a full scan, or refused the project's folder. */
export type ScanStart = 'started' | 'refused';

/**
 * What heat, trails and the diff route need of a project the root guard allows: its folder, how its
 * paths compare, the private paths under it and, once there is a map, where a path lands on it.
 */
export interface MapTarget {
  root: string;
  fold: boolean;
  excluded: readonly string[];
  locator: MapLocator | undefined;
  /** The map was cut short (`coverage.truncated`): a path it lacks may only not have been reached. */
  truncated?: boolean;
}

interface Entry {
  projectId: string;
  root: string;
  /** Why the folder is never scanned; such an entry holds no map and starts nothing. */
  refusal: RootRefusal | undefined;
  /** Root-relative private paths, never walked, watched or served. */
  excluded: string[];
  index: ProjectIndex | undefined;
  /** The last map, from this run or from the store. */
  map: ProjectMap | undefined;
  /** The running full scan, until its map is out and the watcher is ready. */
  scanning: Promise<void> | undefined;
  again: boolean;
  /**
   * How far the full scan is; set while it reads, cleared before its map or its failure is sent,
   * so a summary read in answer to that message no longer says "scanning" while the watcher starts.
   */
  progress: ScanProgress | undefined;
  failed: boolean;
  watcher: ProjectWatcher | undefined;
  queue: FileChange[];
  pumping: Promise<void> | undefined;
  /** What `file_index` holds for each path, as a signature, to write only what changed. */
  persisted: Map<string, string> | undefined;
  scannedAt: number;
  /** When the map was last written to the store (updates write it at most every few seconds), and its version. */
  savedAt: number;
  savedVersion: number;
  saveTimer: unknown;
}

/** Least time between two writes of one project's map while updates come in. */
const SAVE_EVERY_MS = 5000;

const signature = (r: FileIndexRow): string => `${r.hash}|${r.size}|${r.mtimeMs}|${r.layer}|${r.facts.v}`;

export class MapService implements MapEvents {
  private readonly opts: MapServiceOptions;
  private readonly timers: Timers;
  private readonly roots: RootGuard;
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Set<(e: MapEvent) => void>();
  private analyzer: Analyzer | undefined;
  private closed = false;
  private closing: Promise<void> | undefined;

  constructor(opts: MapServiceOptions) {
    this.opts = opts;
    this.timers = opts.timers ?? systemTimers;
    this.roots =
      opts.roots ??
      rootGuard({
        userHome: homedir(),
        engineHome: resolveHome(process.env),
        env: process.env,
        realpath: localRealpath,
      });
  }

  subscribe(listener: (e: MapEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The summary route; undefined for a project the store does not know. */
  summary(projectId: string): MapSummary | undefined {
    const e = this.entry(projectId);
    if (!e) return undefined;
    if (e.refusal) return { projectId, refused: e.refusal };
    const map = e.map;
    return {
      projectId,
      ...(e.progress ? { scanning: e.progress } : {}),
      ...(e.failed ? { failed: true as const } : {}),
      ...(map ? { map: summaryOf(map) } : {}),
    };
  }

  /** The current map; undefined when the project is unknown or was never scanned. */
  current(projectId: string): ProjectMap | undefined {
    return this.entry(projectId)?.map;
  }

  /** The project as heat, trails and diffs see it; undefined when it is unknown or its folder is refused. */
  target(projectId: string): MapTarget | undefined {
    const e = this.entry(projectId);
    if (!e || e.refusal) return undefined;
    const fold = foldsCase(e.root);
    return {
      root: e.root,
      fold,
      excluded: e.excluded,
      locator: e.map ? mapLocator(e.root, e.map, fold) : undefined,
      ...(e.map?.coverage.truncated ? { truncated: true } : {}),
    };
  }

  nodes(projectId: string, query: NodeQuery): NodePage | undefined {
    const map = this.current(projectId);
    return map ? find(map, query) : undefined;
  }

  node(projectId: string, nodeId: string): NodeDetail | undefined {
    const map = this.current(projectId);
    return map ? nodeDetail(map, nodeId) : undefined;
  }

  /** A lens of the current map; the tests lens also gets the last test run, which only the events know. */
  lens(projectId: string, id: LensId): LensView | undefined {
    const map = this.current(projectId);
    if (!map) return undefined;
    if (id === 'security') {
      const kept = this.opts.securityLens?.(projectId, map);
      if (kept) return kept;
    }
    const view = lens(map, id);
    if (view.lens !== 'tests' || 'unavailable' in view) return view;
    const lastRun = lastTestRun(this.opts.store, projectId, this.opts.tasks);
    return lastRun ? { ...view, lastRun } : view;
  }

  impact(projectId: string, rel: string): MapImpact | undefined {
    const map = this.current(projectId);
    return map ? impactOf(map, rel) : undefined;
  }

  /** Starts a full scan (or one more after the running one); undefined for an unknown project. */
  scan(projectId: string): ScanStart | undefined {
    const e = this.entry(projectId);
    if (!e || this.closed) return undefined;
    if (e.refusal) return 'refused';
    this.start(e);
    return 'started';
  }

  /** A session started in the project: scan it unless this run has already. */
  ensure(projectId: string): void {
    const e = this.entry(projectId);
    if (!e || this.closed || e.refusal || e.index || e.scanning) return;
    this.start(e);
  }

  /** Resolves when the project has no scan running and no change waiting (tests, the CLI). */
  async idle(projectId: string): Promise<void> {
    const e = this.entries.get(projectId);
    while (e && (e.scanning || e.pumping)) {
      await e.scanning;
      await e.pumping;
    }
  }

  /** Applies watcher events now; the engine's watcher calls this through the rate limit. */
  changes(projectId: string, changes: readonly FileChange[]): void {
    const e = this.entry(projectId);
    if (!e || this.closed || e.refusal) return;
    e.queue.push(...changes);
    this.pump(e);
  }

  /**
   * Lines `from`…`to` of a file of the map, filtered for secrets (docs/18 §4). Only a file the
   * inventory holds is served, read through its real path, which must still be inside the root.
   */
  async file(projectId: string, raw: string, from = 1, to?: number): Promise<FileSlice | FileRefusal | undefined> {
    const e = this.entry(projectId);
    if (!e) return undefined;
    if (e.refusal) return { refused: 'not-found' };
    const rel = cleanRel(raw);
    if (rel === undefined) return { refused: 'outside-project', reason: 'path' };
    const node = e.map?.nodes.find((n) => n.kind === 'file' && n.path === rel);
    if (!node) return { refused: 'not-found' };
    const hidden = refuseByPath(rel, node, e.excluded);
    if (hidden) return hidden;
    const read = await readGuarded(e.root, rel);
    if ('absent' in read || 'present' in read) return { refused: 'not-found' };
    if ('refused' in read) return read;
    const lines = read.text.split(/\r?\n/);
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
    const total = lines.length;
    const start = Math.max(1, from);
    const end = Math.min(total, to ?? start + FILE_LINES_MAX - 1, start + FILE_LINES_MAX - 1);
    return {
      path: rel,
      from: start,
      to: Math.max(start - 1, end),
      totalLines: total,
      lines: lines.slice(start - 1, end).map((l) => redactClip(l, 2000)),
    };
  }

  /** Stops watching and scanning; a scan cut short is not stored, an update's map not yet written is. */
  close(): Promise<void> {
    this.closing ??= this.shutdown();
    return this.closing;
  }

  private async shutdown(): Promise<void> {
    this.closed = true;
    const waits: Array<Promise<unknown>> = [];
    for (const e of this.entries.values()) {
      if (e.watcher) waits.push(e.watcher.close());
      e.watcher = undefined;
      e.queue = [];
    }
    // Threads stop first, so a running scan ends at once (its map is dropped, see fullScan).
    await this.analyzer?.close();
    this.analyzer = undefined;
    for (const e of this.entries.values()) {
      if (e.scanning) waits.push(e.scanning.catch(() => {}));
      if (e.pumping) waits.push(e.pumping.catch(() => {}));
    }
    await Promise.all(waits);
    for (const e of this.entries.values()) {
      this.timers.clear(e.saveTimer);
      e.saveTimer = undefined;
      if (e.map && e.map.generatedAt !== e.savedVersion) {
        this.opts.store.saveMap(e.projectId, e.map);
        e.savedVersion = e.map.generatedAt;
      }
    }
  }

  private entry(projectId: string): Entry | undefined {
    let e = this.entries.get(projectId);
    if (e) return e;
    const row = this.opts.store.getProject(projectId);
    if (!row) return undefined;
    const refusal = this.roots.refusal(row.root);
    // A refused folder's stored map (from a run before the guard) is neither read nor served.
    const stored = refusal ? undefined : this.opts.store.latestMap(projectId);
    e = {
      projectId,
      root: row.root,
      refusal,
      excluded: refusal ? [] : this.roots.privateUnder(row.root),
      index: undefined,
      map: stored,
      scanning: undefined,
      again: false,
      progress: undefined,
      failed: false,
      watcher: undefined,
      queue: [],
      pumping: undefined,
      persisted: undefined,
      scannedAt: 0,
      savedAt: 0,
      savedVersion: stored?.generatedAt ?? 0,
      saveTimer: undefined,
    };
    this.entries.set(projectId, e);
    return e;
  }

  private emit(event: MapEvent): void {
    for (const l of this.listeners) {
      try {
        l(event);
      } catch {
        // a listener's fault is its own
      }
    }
  }

  private analyzerOf(): Analyzer {
    this.analyzer ??= this.opts.analyzer ?? workerAnalyzer();
    return this.analyzer;
  }

  private start(e: Entry): void {
    if (e.refusal) return;
    if (e.scanning) {
      e.again = true;
      return;
    }
    e.progress = { scanned: 0, total: 0 };
    e.scanning = this.fullScan(e).finally(() => {
      e.scanning = undefined;
      e.progress = undefined;
      if (e.again && !this.closed) {
        e.again = false;
        this.start(e);
      }
    });
  }

  private async fullScan(e: Entry): Promise<void> {
    const before = e.map;
    try {
      const st = await fs.stat(e.root);
      if (!st.isDirectory()) throw new Error('not a folder');
    } catch {
      this.fail(e);
      return;
    }
    if (!e.index) {
      e.index = new ProjectIndex(e.root, {
        analyzer: this.analyzerOf(),
        now: () => this.opts.clock.now(),
        known: this.opts.store.fileIndex(e.projectId),
        sensitive: isPrivateFile,
        onProgress: (scanned, total) => {
          e.progress = { scanned, total };
          this.emit({ type: 'scan.progress', projectId: e.projectId, progress: { scanned, total } });
        },
        ...(this.opts.maxFiles !== undefined ? { maxFiles: this.opts.maxFiles } : {}),
        ...(this.opts.timeBudgetMs !== undefined ? { timeBudgetMs: this.opts.timeBudgetMs } : {}),
        ...(e.excluded.length > 0 ? { excluded: e.excluded } : {}),
        ...(this.opts.openEndpoints?.length ? { openEndpoints: this.opts.openEndpoints } : {}),
      });
    }
    try {
      const map = await e.index.scan();
      if (this.closed) return;
      e.failed = false;
      this.persist(e, map, true);
      e.scannedAt = this.opts.clock.now();
      e.progress = undefined;
      this.emit({ type: 'map.changed', projectId: e.projectId, diff: diffMaps(before, map) });
      if (this.opts.watch && !this.closed) await this.watch(e);
    } catch {
      this.fail(e);
    }
  }

  private fail(e: Entry): void {
    if (this.closed) return;
    e.failed = true;
    e.progress = undefined;
    this.emit({ type: 'scan.failed', projectId: e.projectId });
  }

  private persist(e: Entry, map: ProjectMap, now = false): void {
    e.map = map;
    this.saveMap(e, now);
    const rows = e.index?.files() ?? [];
    const next = new Map(rows.map((r) => [r.path, signature(r)]));
    if (!e.persisted) {
      this.opts.store.writeFileIndex(e.projectId, rows, [], true);
    } else {
      const was = e.persisted;
      const changed = rows.filter((r) => was.get(r.path) !== next.get(r.path));
      const removed = [...was.keys()].filter((p) => !next.has(p));
      if (changed.length > 0 || removed.length > 0) this.opts.store.writeFileIndex(e.projectId, changed, removed);
    }
    e.persisted = next;
  }

  /** Writes the map now, or once the last write is old enough; the newest map is the one written. */
  private saveMap(e: Entry, now: boolean): void {
    const write = () => {
      e.saveTimer = undefined;
      if (!e.map) return;
      this.opts.store.saveMap(e.projectId, e.map);
      e.savedAt = this.opts.clock.now();
      e.savedVersion = e.map.generatedAt;
    };
    const since = this.opts.clock.now() - e.savedAt;
    if (now || since >= SAVE_EVERY_MS) {
      this.timers.clear(e.saveTimer);
      write();
    } else if (e.saveTimer === undefined) {
      e.saveTimer = this.timers.set(write, SAVE_EVERY_MS - since);
    }
  }

  private async watch(e: Entry): Promise<void> {
    if (e.watcher || !e.index) return;
    const index = e.index;
    const watcher = new ProjectWatcher({
      root: e.root,
      ignores: (rel, dir) => index.ignores(rel, dir),
      onBatch: (changes) => {
        this.changes(e.projectId, changes);
        this.opts.onWatched?.(e.projectId, changes);
      },
      timers: this.timers,
      ...(this.opts.batchMs !== undefined ? { batchMs: this.opts.batchMs } : {}),
    });
    e.watcher = watcher;
    const watched = [...this.entries.values()].filter((x) => x.watcher).sort((a, b) => a.scannedAt - b.scannedAt);
    const max = this.opts.maxWatched ?? 8;
    for (const old of watched.slice(0, Math.max(0, watched.length - max))) {
      void old.watcher?.close();
      old.watcher = undefined;
    }
    await watcher.start();
  }

  private pump(e: Entry): void {
    if (e.pumping) return;
    e.pumping = this.drain(e).finally(() => {
      e.pumping = undefined;
      if (e.queue.length > 0 && !this.closed) this.pump(e);
    });
  }

  private async drain(e: Entry): Promise<void> {
    const perSecond = Math.max(1, this.opts.filesPerSecond ?? 50);
    while (e.queue.length > 0 && !this.closed) {
      if (e.scanning) await e.scanning;
      if (!e.index) {
        // Never scanned in this run: a full scan reads the project as it is now.
        e.queue = [];
        this.start(e);
        await e.scanning;
        return;
      }
      if (e.queue.length > (this.opts.bulkChanges ?? 2000) || e.queue.some(needsFullScan)) {
        e.queue = [];
        this.start(e);
        await e.scanning;
        continue;
      }
      const batch = e.queue.splice(0, perSecond);
      const began = this.opts.clock.now();
      try {
        const before = e.map;
        const diff = await e.index.update(batch);
        if (this.closed) return;
        const map = e.index.map;
        if (map && map !== before) this.persist(e, map);
        if (diff.added.length + diff.changed.length + diff.removed.length > 0)
          this.emit({ type: 'map.changed', projectId: e.projectId, diff });
      } catch {
        // The index cannot follow (the root went away, a thread stopped): the project is read again.
        if (this.closed) return;
        e.queue = [];
        this.start(e);
        await e.scanning;
        return;
      }
      if (e.queue.length > 0) await this.sleep(Math.max(0, 1000 - (this.opts.clock.now() - began)));
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => this.timers.set(resolve, ms));
  }
}
