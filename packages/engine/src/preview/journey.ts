// The preview's journey frames (decision 0045): at the end of each turn of a live session, while the
// project's app runs in the bench and a browser is installed, the first screen of its root at 1280 is
// shot once. A frame the same as the last one is not kept. Frames of a project are at least
// `JOURNEY_GAP_MS` apart: a turn that ends sooner waits, and only the latest waiting turn is shot.
// Past `JOURNEY_FRAMES_MAX` or `JOURNEY_BYTES_MAX` every second frame between the first and the last
// goes, so the journey always runs from its first frame to now, coarser the further back it is. Files
// go to `SEYIR_HOME/journey/<project>/<frame>.png` beside `index.json`; nothing is written into the
// project. The browser goes to the app's origin only (the Browser port's rule).
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  type Clock,
  JOURNEY_BYTES_MAX,
  JOURNEY_FRAME_ID,
  JOURNEY_FRAMES_MAX,
  JOURNEY_GAP_MS,
  JOURNEY_WIDTH,
  JourneyFrame,
  type JourneyTaking,
  SHOT_HEIGHT_MAX,
} from '@seyir/core';
import { z } from 'zod';
import { systemTimers, type Timers } from '../timers.ts';
import type { Browser } from './browser.ts';
import { ROOT_SLUG, SHOT_SIZES } from './shots.ts';
import { pngSize } from './shots-png.ts';
import type { PreviewTargets } from './target.ts';

/** The engine home's folder of journey frames. */
export const JOURNEY_DIR = 'journey';
const INDEX_FILE = 'index.json';
/** A frame's shoot ends by this time. */
export const JOURNEY_DEADLINE_MS = 60_000;
/** A project's folder name: the project's id, which the engine made. */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;

const KeptFrame = JourneyFrame.extend({ hash: z.string().regex(/^[0-9a-f]{64}$/) });
type KeptFrame = z.infer<typeof KeptFrame>;
const JourneyRecord = z.object({ v: z.literal(1), projectId: z.string().min(1), frames: z.array(KeptFrame) });
type JourneyRecord = z.infer<typeof JourneyRecord>;

export interface JourneyBookOptions {
  /** The engine home (`SEYIR_HOME`). */
  home: string;
  browser: Browser;
  /** Where each project's app runs now; left out, no app is ever running. */
  targets?: PreviewTargets;
  clock: Clock;
  timers?: Timers;
  framesMax?: number;
  bytesMax?: number;
  gapMs?: number;
  deadlineMs?: number;
  onError?: (err: unknown) => void;
}

interface Lane {
  /** The latest turn not yet shot. */
  waiting?: { sessionId?: string };
  /** When the last shoot started. */
  lastAt?: number;
  timer?: unknown;
  running?: Promise<void>;
  ctrl?: AbortController;
}

/**
 * Which frames stay when `frames` holds more than `max` or more than `bytesMax` bytes: every second
 * one between the first and the last goes, again and again, until both fit or only those two are left.
 */
export function thinned<T extends { bytes: number }>(frames: readonly T[], max: number, bytesMax: number): T[] {
  let kept = [...frames];
  const bytes = (list: readonly T[]) => list.reduce((n, f) => n + f.bytes, 0);
  while (kept.length > 2 && (kept.length > max || bytes(kept) > bytesMax)) {
    const last = kept.length - 1;
    const next = kept.filter((_, i) => i === 0 || i === last || i % 2 === 0);
    if (next.length === kept.length) break;
    kept = next;
  }
  return kept;
}

export class JourneyBook {
  private readonly opts: JourneyBookOptions;
  private readonly root: string;
  private readonly lanes = new Map<string, Lane>();
  private closed = false;

  constructor(opts: JourneyBookOptions) {
    this.opts = opts;
    this.root = path.join(opts.home, JOURNEY_DIR);
  }

  /** Whether a frame is taken at a turn's end now, and if not, why. */
  taking(projectId: string): JourneyTaking {
    if (!this.opts.targets?.target(projectId)) return 'no-app';
    return this.opts.browser.found() ? 'on' : 'no-browser';
  }

  /** A turn of a live session in the project ended: its frame is shot now, or once the gap is over. */
  turnEnded(projectId: string, sessionId?: string): void {
    if (this.closed || !SAFE_ID.test(projectId)) return;
    const lane = this.lanes.get(projectId) ?? {};
    this.lanes.set(projectId, lane);
    lane.waiting = sessionId === undefined ? {} : { sessionId };
    this.pump(projectId, lane);
  }

  /** The project's frames, oldest first. */
  frames(projectId: string): JourneyFrame[] {
    const rec = this.read(projectId);
    return (rec?.frames ?? []).map(({ hash: _hash, ...f }) => f);
  }

  /**
   * The file of one frame when it may be served: an id of `JOURNEY_FRAME_ID` that the project's index
   * lists, a plain file (no link) whose real path lies in the project's folder.
   */
  file(projectId: string, frameId: string): string | undefined {
    if (!SAFE_ID.test(projectId) || !JOURNEY_FRAME_ID.test(frameId)) return undefined;
    if (!this.read(projectId)?.frames.some((f) => f.id === frameId)) return undefined;
    const dir = path.join(this.root, projectId);
    const name = `${frameId}.png`;
    const file = path.join(dir, name);
    try {
      const st = fs.lstatSync(file);
      if (!st.isFile() || st.isSymbolicLink()) return undefined;
      const real = fs.realpathSync(file);
      return path.dirname(real) === fs.realpathSync(dir) && path.basename(real) === name ? real : undefined;
    } catch {
      return undefined;
    }
  }

  /** Settles once no shoot runs (tests, and the engine's stop). */
  async idle(): Promise<void> {
    for (;;) {
      const runs = [...this.lanes.values()].flatMap((l) => (l.running ? [l.running] : []));
      if (runs.length === 0) return;
      await Promise.allSettled(runs);
    }
  }

  /** Stops every shoot and every wait. */
  async close(): Promise<void> {
    this.closed = true;
    const timers = this.opts.timers ?? systemTimers;
    for (const lane of this.lanes.values()) {
      if (lane.timer !== undefined) timers.clear(lane.timer);
      lane.timer = undefined;
      lane.waiting = undefined;
      lane.ctrl?.abort();
    }
    await this.idle();
  }

  // --- the shoot ----------------------------------------------------------------------------------

  private pump(projectId: string, lane: Lane): void {
    if (this.closed || lane.running || lane.timer !== undefined || !lane.waiting) return;
    // With no app running or no browser there is nothing to shoot: the turn goes, and no gap starts.
    if (this.taking(projectId) !== 'on') {
      lane.waiting = undefined;
      return;
    }
    const timers = this.opts.timers ?? systemTimers;
    const now = this.opts.clock.now();
    const wait = lane.lastAt === undefined ? 0 : lane.lastAt + (this.opts.gapMs ?? JOURNEY_GAP_MS) - now;
    if (wait > 0) {
      lane.timer = timers.set(() => {
        lane.timer = undefined;
        this.pump(projectId, lane);
      }, wait);
      return;
    }
    const turn = lane.waiting;
    lane.waiting = undefined;
    lane.lastAt = now;
    const ctrl = new AbortController();
    lane.ctrl = ctrl;
    lane.running = this.shoot(projectId, turn.sessionId, ctrl)
      .catch((err: unknown) => this.opts.onError?.(err))
      .finally(() => {
        lane.running = undefined;
        lane.ctrl = undefined;
        if (!this.closed) this.pump(projectId, lane);
      });
  }

  private async shoot(projectId: string, sessionId: string | undefined, ctrl: AbortController): Promise<void> {
    const target = this.opts.targets?.target(projectId);
    if (!target || !this.opts.browser.found()) return;
    const size = SHOT_SIZES.find((s) => s.width === JOURNEY_WIDTH);
    if (!size) return;
    const timers = this.opts.timers ?? systemTimers;
    const timer = timers.set(() => ctrl.abort(), this.opts.deadlineMs ?? JOURNEY_DEADLINE_MS);
    let png: Uint8Array | undefined;
    try {
      await this.opts.browser.shoot(
        {
          origin: target.origin,
          src: target.src,
          pages: [{ path: '/', slug: ROOT_SLUG }],
          sizes: [size],
          signal: ctrl.signal,
        },
        async (shot) => {
          const s = pngSize(shot.png);
          if (!s || s.width !== JOURNEY_WIDTH || s.height > SHOT_HEIGHT_MAX) throw new Error('not the shot asked for');
          png = shot.png;
        },
      );
    } finally {
      timers.clear(timer);
    }
    if (png && !ctrl.signal.aborted) this.keep(projectId, sessionId, png);
  }

  /** Keeps a frame unless it is the same as the last; thins the journey past its limits. */
  private keep(projectId: string, sessionId: string | undefined, png: Uint8Array): void {
    const size = pngSize(png);
    if (!size) return;
    const dir = path.join(this.root, projectId);
    const rec: JourneyRecord = this.read(projectId) ?? { v: 1, projectId, frames: [] };
    const hash = createHash('sha256').update(png).digest('hex');
    if (rec.frames.at(-1)?.hash === hash) return;
    const ts = this.opts.clock.now();
    const id = `${String(ts).padStart(13, '0')}-${hash.slice(0, 8)}`;
    if (!JOURNEY_FRAME_ID.test(id) || rec.frames.some((f) => f.id === id)) return;
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, `${id}.png`);
    fs.writeFileSync(file, png, { mode: 0o600 });
    const frame: KeptFrame = {
      id,
      ts,
      ...(sessionId === undefined ? {} : { sessionId }),
      width: size.width,
      height: size.height,
      bytes: png.byteLength,
      hash,
    };
    const all = [...rec.frames, frame];
    const kept = thinned(all, this.opts.framesMax ?? JOURNEY_FRAMES_MAX, this.opts.bytesMax ?? JOURNEY_BYTES_MAX);
    try {
      this.write(dir, { v: 1, projectId, frames: kept });
    } catch (err) {
      // A frame the index does not list would never be shown, counted or deleted.
      fs.rmSync(file, { force: true });
      throw err;
    }
    const stay = new Set(kept.map((f) => f.id));
    for (const f of all) if (!stay.has(f.id)) fs.rmSync(path.join(dir, `${f.id}.png`), { force: true });
  }

  private read(projectId: string): JourneyRecord | undefined {
    if (!SAFE_ID.test(projectId)) return undefined;
    try {
      const raw: unknown = JSON.parse(fs.readFileSync(path.join(this.root, projectId, INDEX_FILE), 'utf8'));
      const parsed = JourneyRecord.safeParse(raw);
      return parsed.success && parsed.data.projectId === projectId ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  }

  /** The index through a temporary file and a rename: a reader never sees half of it. */
  private write(dir: string, rec: JourneyRecord): void {
    const tmp = path.join(dir, `${INDEX_FILE}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(rec), { mode: 0o600 });
    fs.renameSync(tmp, path.join(dir, INDEX_FILE));
  }
}
