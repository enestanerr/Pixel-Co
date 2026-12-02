// The shots of checkpoints (docs/14 §4–§5, decision 0030 items 12 and 13). When a checkpoint is kept
// (the person's button or the agent's `checkpoint` tool), the book says at once whether it will be
// shot: `pending` while the project's app runs and a browser is installed, else `none` with the reason.
// The shoot runs in the background, one at a time per project; a newer checkpoint waiting takes the
// place of an older one. Files go to `SEYIR_HOME/shots/<project>/<checkpoint>/<page>-<width>.png`,
// beside `state.json`, which keeps the checkpoint's shot state across runs; a checkpoint whose shots
// are all kept no longer lists `shots` among what it lacks. Past `SHOTS_BYTES_MAX` for all projects
// together the oldest checkpoints' shots go first, and those checkpoints say why. A checkpoint the
// store let go takes its folder with it. Nothing is written into the project.
import fs from 'node:fs';
import path from 'node:path';
import {
  CHECKPOINT_PARTS,
  type Checkpoint,
  type CheckpointPart,
  catalogs,
  type MessageKey,
  PREVIEW_DEVICES,
  SHOT_HEIGHT_MAX,
  SHOT_NAME,
  SHOT_PAGES_MAX,
  SHOT_WIDTHS,
  SHOTS_BYTES_MAX,
  Shot,
  ShotsState,
} from '@seyir/core';
import { z } from 'zod';
import type { Store } from '../store/store.ts';
import { systemTimers, type Timers } from '../timers.ts';
import { allowRequest, type Browser, isPagePath, previewOrigin, type ShootPage, type ShotWidth } from './browser.ts';
import { pngSize } from './shots-png.ts';
import type { PreviewTargets } from './target.ts';

/** The engine home's folder of screenshots. */
export const SHOTS_DIR = 'shots';
const STATE_FILE = 'state.json';
/** A whole shoot (every page at every width) ends by this time; what was shot by then is kept. */
export const SHOOT_DEADLINE_MS = 180_000;
/** The root's slug (decision 0030 item 12). */
export const ROOT_SLUG = 'root';
const SLUG_MAX = 80;

/** The viewport of each width (the device frames of docs/14 §3), never higher than `SHOT_HEIGHT_MAX`. */
export const SHOT_SIZES: ReadonlyArray<{ width: ShotWidth; height: number }> = SHOT_WIDTHS.map((width) => ({
  width,
  height: Math.min(SHOT_HEIGHT_MAX, PREVIEW_DEVICES.find((d) => d.width === width)?.height ?? SHOT_HEIGHT_MAX),
}));

export type ShotsKey = Extract<MessageKey, `shots.${string}`>;
/** A reason as kept: its catalog key and values, worded when it is read. */
export interface ShotsNote {
  key: ShotsKey;
  params?: Record<string, string | number>;
}

const NoteRecord = z.object({
  key: z.string().min(1).max(100),
  params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
});

const ShotsRecord = z.object({
  v: z.literal(1),
  projectId: z.string().min(1),
  checkpointId: z.string().min(1),
  /** The checkpoint's time: the oldest go first past the limit. */
  ts: z.number().int().nonnegative(),
  state: ShotsState,
  note: NoteRecord.optional(),
  items: z.array(Shot),
});

/** A checkpoint's shots as the book knows them. */
export interface CheckpointShotsState {
  state: ShotsState;
  items: Shot[];
  note?: ShotsNote;
}

const isShotsKey = (key: string): key is ShotsKey => key.startsWith('shots.') && key in catalogs.en;

function noteOf(raw: z.infer<typeof NoteRecord> | undefined): ShotsNote | undefined {
  if (!raw || !isShotsKey(raw.key)) return undefined;
  return { key: raw.key, ...(raw.params ? { params: raw.params } : {}) };
}

/** A folder name the engine made: a project's digest or a checkpoint's id. */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;

// --- pages and their names ------------------------------------------------------------------------

/** A page's part of a shot's name: lower case letters, digits and single dashes, at most 80; `/` is `root`. */
export function pageSlug(p: string): string {
  if (p === '/') return ROOT_SLUG;
  let s = p;
  try {
    s = decodeURIComponent(p);
  } catch {
    // kept as written
  }
  s = s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  if (s.startsWith('-')) s = s.slice(1);
  if (s.length > SLUG_MAX) s = s.slice(0, SLUG_MAX);
  while (s.endsWith('-')) s = s.slice(0, -1);
  return s === '' ? 'page' : s;
}

function unique(base: string, used: ReadonlySet<string>): string {
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) {
    const tail = `-${n}`;
    let head = base.slice(0, SLUG_MAX - tail.length);
    while (head.endsWith('-')) head = head.slice(0, -1);
    const name = `${head}${tail}`;
    if (!used.has(name)) return name;
  }
}

/** The pages of a target: the root first, then at most `SHOT_PAGES_MAX` others, each with its own slug. */
export function shotPages(paths: readonly string[]): ShootPage[] {
  const list: string[] = ['/'];
  for (const p of paths) {
    if (list.length > SHOT_PAGES_MAX) break;
    if (isPagePath(p) && !list.includes(p)) list.push(p);
  }
  const used = new Set<string>();
  return list.map((p) => {
    const slug = unique(pageSlug(p), used);
    used.add(slug);
    return { path: p, slug };
  });
}

// --- the book -------------------------------------------------------------------------------------

export interface ShotsBookOptions {
  /** The engine home (`SEYIR_HOME`). */
  home: string;
  store: Pick<Store, 'checkpoints' | 'setCheckpointMissing'>;
  browser: Browser;
  /** Where each project's app runs now (the server side); left out, no app is ever running. */
  targets?: PreviewTargets;
  /** All projects' shots together (`SHOTS_BYTES_MAX`). */
  bytesMax?: number;
  deadlineMs?: number;
  timers?: Timers;
  onError?: (err: unknown) => void;
}

interface Job {
  row: Checkpoint;
  ctrl: AbortController;
  reason?: 'stopped' | 'timeout';
  done?: Promise<void>;
}

interface Lane {
  running?: Job;
  waiting?: Checkpoint;
}

interface Target {
  origin: string;
  src: string;
  pages: ShootPage[];
}

/** A checkpoint folder's shots on the disk, for the limit. */
interface Entry {
  projectId: string;
  checkpointId: string;
  dir: string;
  ts: number;
  bytes: number;
}

export class ShotsBook {
  private readonly opts: ShotsBookOptions;
  private readonly root: string;
  private readonly lanes = new Map<string, Lane>();
  private closed = false;
  /**
   * The shots on the disk by folder: read from the disk the first time the limit is checked, then
   * kept as this book writes and removes (the engine is the folder's only writer).
   */
  private index: Map<string, Entry> | undefined;

  constructor(opts: ShotsBookOptions) {
    this.opts = opts;
    this.root = path.join(opts.home, SHOTS_DIR);
  }

  /** Whether a system browser is installed (docs/14 §4). */
  browserFound(): boolean {
    return this.opts.browser.found();
  }

  /**
   * A checkpoint was kept: its shot state is written at once (`pending`, or `none` and why) and the
   * shoot is started or queued. The folders of checkpoints the store let go are removed first.
   */
  taken(row: Checkpoint): void {
    try {
      this.prune(row.projectId);
      if (this.closed || this.dirOf(row.projectId, row.id) === undefined) return;
      const why = this.cannot(row.projectId);
      if (why) {
        this.record(row, 'none', [], why);
        return;
      }
      this.record(row, 'pending', []);
      const lane = this.lanes.get(row.projectId) ?? {};
      this.lanes.set(row.projectId, lane);
      if (!lane.running) {
        this.start(lane, row);
        return;
      }
      if (lane.waiting) this.record(lane.waiting, 'none', [], { key: 'shots.none.superseded' });
      lane.waiting = row;
    } catch (err) {
      this.opts.onError?.(err);
    }
  }

  /** The checkpoint's shots; `none` for one never shot, and for a shoot a stopped engine left unfinished. */
  state(projectId: string, checkpointId: string): CheckpointShotsState {
    const dir = this.dirOf(projectId, checkpointId);
    const rec = dir === undefined ? undefined : this.read(dir);
    if (!rec || rec.projectId !== projectId || rec.checkpointId !== checkpointId)
      return { state: 'none', items: [], note: { key: 'shots.none.notTaken' } };
    if (rec.state === 'pending' && !this.active(projectId, checkpointId))
      return { state: 'none', items: [], note: { key: 'shots.none.stopped' } };
    const note = noteOf(rec.note);
    return { state: rec.state, items: rec.state === 'done' ? rec.items : [], ...(note ? { note } : {}) };
  }

  /**
   * The file of one shot when it may be served: a name of `SHOT_NAME`, listed among the checkpoint's
   * done shots, a plain file (no link) whose real path lies in the checkpoint's folder.
   */
  file(projectId: string, checkpointId: string, name: string): string | undefined {
    if (!SHOT_NAME.test(name)) return undefined;
    const dir = this.dirOf(projectId, checkpointId);
    if (dir === undefined) return undefined;
    const s = this.state(projectId, checkpointId);
    if (s.state !== 'done' || !s.items.some((i) => i.name === name)) return undefined;
    const file = path.join(dir, name);
    try {
      const st = fs.lstatSync(file);
      if (!st.isFile() || st.isSymbolicLink()) return undefined;
      const realDir = fs.realpathSync(dir);
      const real = fs.realpathSync(file);
      return path.dirname(real) === realDir && path.basename(real) === name ? real : undefined;
    } catch {
      return undefined;
    }
  }

  /** Settles once no shoot runs (tests, and the engine's stop). */
  async idle(): Promise<void> {
    for (;;) {
      const runs = [...this.lanes.values()].flatMap((l) => (l.running?.done ? [l.running.done] : []));
      if (runs.length === 0) return;
      await Promise.allSettled(runs);
    }
  }

  /** Stops every shoot; those waiting and those cut short say the engine stopped. */
  async close(): Promise<void> {
    this.closed = true;
    for (const lane of this.lanes.values()) {
      if (lane.waiting) {
        this.safely(() => lane.waiting && this.record(lane.waiting, 'none', [], { key: 'shots.none.stopped' }));
        lane.waiting = undefined;
      }
      if (lane.running) {
        lane.running.reason ??= 'stopped';
        lane.running.ctrl.abort();
      }
    }
    await this.idle();
  }

  // --- the shoot ----------------------------------------------------------------------------------

  private start(lane: Lane, row: Checkpoint): void {
    const job: Job = { row, ctrl: new AbortController() };
    lane.running = job;
    job.done = this.run(job)
      .catch((err: unknown) => {
        this.opts.onError?.(err);
        this.safely(() => this.record(row, 'none', [], { key: 'shots.none.failed' }));
      })
      .finally(() => {
        lane.running = undefined;
        const next = lane.waiting;
        lane.waiting = undefined;
        if (next && !this.closed) this.start(lane, next);
        else if (next) this.safely(() => this.record(next, 'none', [], { key: 'shots.none.stopped' }));
        else this.lanes.delete(row.projectId);
      });
  }

  private async run(job: Job): Promise<void> {
    const { row } = job;
    const dir = this.dirOf(row.projectId, row.id);
    if (dir === undefined) return;
    if (!this.kept(row)) {
      this.remove(dir);
      return;
    }
    const target = this.target(row.projectId);
    if (!target) {
      this.record(row, 'none', [], { key: 'shots.none.noServer' });
      return;
    }
    if (!this.opts.browser.found()) {
      this.record(row, 'none', [], { key: 'shots.none.noBrowser' });
      return;
    }
    const deadline = this.opts.deadlineMs ?? SHOOT_DEADLINE_MS;
    const timers = this.opts.timers ?? systemTimers;
    const timer = timers.set(() => {
      job.reason ??= 'timeout';
      job.ctrl.abort();
    }, deadline);
    const items: Shot[] = [];
    let diskFailed = false;
    let outcome: Awaited<ReturnType<Browser['shoot']>>;
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      outcome = await this.opts.browser.shoot(
        { origin: target.origin, src: target.src, pages: target.pages, sizes: SHOT_SIZES, signal: job.ctrl.signal },
        async (shot) => {
          const size = pngSize(shot.png);
          if (!size || size.width !== shot.width || size.height > SHOT_HEIGHT_MAX)
            throw new Error('not the shot asked for');
          const name = `${shot.page.slug}-${shot.width}.png`;
          if (!SHOT_NAME.test(name) || job.ctrl.signal.aborted) throw new Error('not kept');
          try {
            fs.writeFileSync(path.join(dir, name), shot.png, { mode: 0o600 });
          } catch (err) {
            diskFailed = true;
            throw err;
          }
          const item: Shot = {
            page: shot.page.path,
            width: shot.width,
            height: size.height,
            name,
            bytes: shot.png.byteLength,
          };
          const at = items.findIndex((i) => i.name === name);
          if (at >= 0) items[at] = item;
          else items.push(item);
        },
      );
    } finally {
      timers.clear(timer);
    }
    if (job.reason === 'stopped' || this.closed) {
      this.removeShots(dir);
      this.record(row, 'none', [], { key: 'shots.none.stopped' });
      return;
    }
    if (!this.kept(row)) {
      this.remove(dir);
      return;
    }
    if (items.length === 0) {
      this.removeShots(dir);
      const note: ShotsNote =
        job.reason === 'timeout'
          ? { key: 'shots.none.timeout', params: { seconds: Math.round(deadline / 1000) } }
          : !outcome.ok && outcome.why === 'no-browser'
            ? { key: 'shots.none.noBrowser' }
            : !outcome.ok && outcome.why === 'launch'
              ? { key: 'shots.none.launch' }
              : diskFailed
                ? { key: 'shots.none.disk' }
                : { key: 'shots.none.failed' };
      this.record(row, 'none', [], note);
      return;
    }
    const order = new Map(target.pages.map((p, i) => [p.path, i]));
    items.sort((a, b) => (order.get(a.page) ?? 0) - (order.get(b.page) ?? 0) || a.width - b.width);
    const lost = target.pages.length * SHOT_SIZES.length - items.length;
    this.record(row, 'done', items, lost > 0 ? { key: 'shots.done.missing', params: { count: lost } } : undefined);
    this.index?.set(dir, {
      projectId: row.projectId,
      checkpointId: row.id,
      dir,
      ts: row.ts,
      bytes: items.reduce((n, i) => n + i.bytes, 0),
    });
    this.setMissing(row.projectId, row.id, (parts) => parts.filter((p) => p !== 'shots'));
    this.enforceCap();
  }

  // --- the limit ----------------------------------------------------------------------------------

  /** Past the limit, the oldest checkpoints' shots go (all projects), each then saying why. */
  private enforceCap(): void {
    const max = this.opts.bytesMax ?? SHOTS_BYTES_MAX;
    this.index ??= new Map(this.scan().map((e) => [e.dir, e]));
    const all = [...this.index.values()];
    let total = all.reduce((n, e) => n + e.bytes, 0);
    if (total <= max) return;
    all.sort((a, b) => a.ts - b.ts || (a.checkpointId < b.checkpointId ? -1 : a.checkpointId > b.checkpointId ? 1 : 0));
    for (const e of all) {
      if (total <= max) break;
      if (e.bytes === 0 || this.active(e.projectId, e.checkpointId)) continue;
      const bytes = e.bytes;
      this.removeShots(e.dir);
      total -= bytes;
      const row: Pick<Checkpoint, 'projectId' | 'id' | 'ts'> = { projectId: e.projectId, id: e.checkpointId, ts: e.ts };
      this.record(row, 'none', [], { key: 'shots.none.evicted', params: { limit: Math.round(max / (1024 * 1024)) } });
      this.setMissing(e.projectId, e.checkpointId, (parts) =>
        parts.includes('shots') ? parts : CHECKPOINT_PARTS.filter((p) => p === 'shots' || parts.includes(p)),
      );
    }
  }

  /** Every checkpoint folder of every project, with its shots' bytes and its checkpoint's time. */
  private scan(): Entry[] {
    const out: Entry[] = [];
    for (const projectId of this.folders(this.root)) {
      const projectDir = path.join(this.root, projectId);
      for (const checkpointId of this.folders(projectDir)) {
        const dir = path.join(projectDir, checkpointId);
        let bytes = 0;
        try {
          for (const name of fs.readdirSync(dir)) {
            if (!SHOT_NAME.test(name)) continue;
            const st = fs.lstatSync(path.join(dir, name));
            if (st.isFile()) bytes += st.size;
          }
        } catch {
          continue;
        }
        out.push({ projectId, checkpointId, dir, ts: this.read(dir)?.ts ?? 0, bytes });
      }
    }
    return out;
  }

  // --- files and records --------------------------------------------------------------------------

  private target(projectId: string): Target | undefined {
    const t = this.opts.targets?.target(projectId);
    if (!t) return undefined;
    const origin = previewOrigin(t.origin);
    if (origin === undefined || !t.src.startsWith('http:') || !allowRequest(t.src, origin)) return undefined;
    return { origin, src: t.src, pages: shotPages(t.paths) };
  }

  private cannot(projectId: string): ShotsNote | undefined {
    if (!this.target(projectId)) return { key: 'shots.none.noServer' };
    if (!this.opts.browser.found()) return { key: 'shots.none.noBrowser' };
    return undefined;
  }

  private active(projectId: string, checkpointId: string): boolean {
    const lane = this.lanes.get(projectId);
    return lane?.running?.row.id === checkpointId || lane?.waiting?.id === checkpointId;
  }

  private kept(row: Pick<Checkpoint, 'projectId' | 'id'>): Checkpoint | undefined {
    return this.opts.store.checkpoints(row.projectId).find((c) => c.id === row.id);
  }

  private setMissing(projectId: string, id: string, change: (parts: CheckpointPart[]) => CheckpointPart[]): void {
    const row = this.kept({ projectId, id });
    if (row) this.opts.store.setCheckpointMissing(id, change([...row.missing]));
  }

  /** The checkpoint's folder, inside the shots folder; undefined for a name the engine would not make. */
  private dirOf(projectId: string, checkpointId: string): string | undefined {
    if (!SAFE_ID.test(projectId) || !SAFE_ID.test(checkpointId)) return undefined;
    return path.join(this.root, projectId, checkpointId);
  }

  private read(dir: string): z.infer<typeof ShotsRecord> | undefined {
    try {
      const parsed = ShotsRecord.safeParse(JSON.parse(fs.readFileSync(path.join(dir, STATE_FILE), 'utf8')));
      return parsed.success ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  }

  private record(
    row: Pick<Checkpoint, 'projectId' | 'id' | 'ts'>,
    state: ShotsState,
    items: readonly Shot[],
    note?: ShotsNote,
  ): void {
    const dir = this.dirOf(row.projectId, row.id);
    if (dir === undefined) return;
    const rec: z.infer<typeof ShotsRecord> = {
      v: 1,
      projectId: row.projectId,
      checkpointId: row.id,
      ts: row.ts,
      state,
      ...(note ? { note } : {}),
      items: [...items],
    };
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, STATE_FILE);
    const temp = `${file}.tmp`;
    const text = `${JSON.stringify(rec)}\n`;
    fs.writeFileSync(temp, text, { mode: 0o600 });
    try {
      fs.renameSync(temp, file);
    } catch {
      fs.writeFileSync(file, text, { mode: 0o600 });
      fs.rmSync(temp, { force: true });
    }
  }

  /** Folder names directly in `dir` that the engine could have made (links are never followed). */
  private folders(dir: string): string[] {
    try {
      return fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.isSymbolicLink() && SAFE_ID.test(d.name))
        .map((d) => d.name);
    } catch {
      return [];
    }
  }

  /** Removes the folders of the project's checkpoints the store no longer keeps. */
  private prune(projectId: string): void {
    if (!SAFE_ID.test(projectId)) return;
    const keep = new Set(this.opts.store.checkpoints(projectId).map((c) => c.id));
    const projectDir = path.join(this.root, projectId);
    for (const id of this.folders(projectDir)) {
      if (!keep.has(id)) this.remove(path.join(projectDir, id));
    }
  }

  /** A checkpoint folder, only one two levels inside the shots folder. */
  private remove(dir: string): void {
    const rel = path.relative(this.root, dir).split(path.sep);
    if (rel.length !== 2 || rel.some((p) => !SAFE_ID.test(p))) return;
    this.index?.delete(dir);
    this.safely(() => fs.rmSync(dir, { recursive: true, force: true }));
  }

  /** The shot files of a checkpoint folder; its record stays. */
  private removeShots(dir: string): void {
    const e = this.index?.get(dir);
    if (e) e.bytes = 0;
    this.safely(() => {
      for (const name of fs.readdirSync(dir))
        if (SHOT_NAME.test(name)) fs.rmSync(path.join(dir, name), { force: true });
    });
  }

  private safely(work: () => unknown): void {
    try {
      work();
    } catch (err) {
      this.opts.onError?.(err);
    }
  }
}
