// group: ENT-ONIZLEME, GUV-YOL, ENT-API
// The preview's journey (decision 0045): the engine shoots one frame of the app at a turn's end, at
// most one per gap and only the latest waiting turn, keeps none the same as the last, thins the
// journey past its limits keeping the first frame, and serves a frame only by an id its index lists.
// The screenshots a project's tests left are found in the folders such tools write to and served only
// through the guard: no link (soft or hard), no path out of the root, nothing private, nothing but a
// PNG, JPEG or WebP. Every expected value is worked out by hand from the inputs below; a frame's id is
// its time and the start of the SHA-256 of the bytes the test browser handed over. No real browser runs.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FixedClock, JOURNEY_SHOT_BYTES_MAX, Journey, type JourneyFrame, Problem, SeqSource } from '@seyir/core';
import { inThreadAnalyzer } from '@seyir/mapper';
import { afterAll, describe, expect, it } from 'vitest';
import { readChecked, realFileUnder } from '../src/map/project-files.ts';
import { MapService } from '../src/map/service.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import type { Browser, Capture, ShootOutcome, ShootPlan } from '../src/preview/browser.ts';
import { JOURNEY_DIR, JourneyBook, thinned } from '../src/preview/journey.ts';
import {
  findProjectShots,
  imageType,
  isShotPath,
  ProjectShotsCache,
  readProjectShot,
  SHOTS_FRESH_MS,
} from '../src/preview/project-shots.ts';
import { fakePng } from '../src/preview/shots-png.ts';
import type { PreviewTarget } from '../src/preview/target.ts';
import { createApp } from '../src/server/app.ts';
import { SqliteStore } from '../src/store/index.ts';
import type { Timers } from '../src/timers.ts';

// 2026-11-25T12:00:00Z
const T0 = 1_795_608_000_000;
const PORT = 47333;
const TOKEN = 'f'.repeat(43);
const P = 'p-shop';
const P2 = 'p-blog';
const ORIGIN = 'http://127.0.0.1:5173';
/** The first screen at 1280: the device frame of docs/14 §3. */
const FRAME_HEIGHT = 800;
const GAP = 60_000;
/** Unlike the gap, so the two timers are told apart. */
const DEADLINE = 45_000;

const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_HEAD = [0xff, 0xd8, 0xff, 0xe0];
/** `RIFF`, four bytes of length, `WEBP`. */
const WEBP_HEAD = [0x52, 0x49, 0x46, 0x46, 0x10, 0, 0, 0, 0x57, 0x45, 0x42, 0x50];

const made: string[] = [];
const links: string[] = [];
const open: Array<{ maps: MapService; store: SqliteStore }> = [];

afterAll(async () => {
  for (const o of open.splice(0)) {
    await o.maps.close();
    o.store.close();
  }
  for (const l of links.splice(0)) {
    try {
      fs.unlinkSync(l);
    } catch {
      fs.rmSync(l, { force: true });
    }
  }
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function folder(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
}

/** Writes `bytes` at `rel` under `root`, last written at `at` (whole seconds). */
function put(root: string, rel: string, bytes: Uint8Array | string, at = T0): string {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, bytes);
  fs.utimesSync(abs, at / 1000, at / 1000);
  return abs;
}

/** An image of `n` bytes that starts as `head` does, the rest zeros. */
function image(head: readonly number[], n: number): Uint8Array {
  const out = new Uint8Array(n);
  out.set(head);
  return out;
}

const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
/** The frame the book keeps of `png` at `ts`, written out by hand from its rule. */
function frameOf(ts: number, png: Uint8Array, sessionId?: string): JourneyFrame {
  return {
    id: `${ts}-${sha(png).slice(0, 8)}`,
    ts,
    ...(sessionId === undefined ? {} : { sessionId }),
    width: 1280,
    height: FRAME_HEIGHT,
    bytes: png.byteLength,
  };
}

/** Timers fired by hand; each one is told apart by how long it waits. */
class ManualTimers implements Timers {
  readonly pending = new Map<number, { run: () => void; ms: number }>();
  private seq = 0;

  set(run: () => void, ms: number): unknown {
    this.seq += 1;
    this.pending.set(this.seq, { run, ms });
    return this.seq;
  }

  clear(handle: unknown): void {
    this.pending.delete(handle as number);
  }

  /** How long each waiting timer waits, in the order they were set. */
  waits(): number[] {
    return [...this.pending.values()].map((t) => t.ms);
  }

  /** Runs every timer waiting `ms`. */
  fire(ms: number): void {
    for (const [id, t] of [...this.pending]) {
      if (t.ms !== ms) continue;
      this.pending.delete(id);
      t.run();
    }
  }
}

/**
 * A browser for these tests: each shoot hands over one shot of the asked size whose bytes are the next
 * of `sizes` (a different count, a different image); `hang` holds a shoot until its signal aborts.
 */
class FrameBrowser implements Browser {
  readonly plans: ShootPlan[] = [];
  readonly sizes: number[] = [];
  isFound = true;
  hang = false;
  /** The width of the shot handed over, when not the one asked for. */
  width: number | undefined;

  found(): boolean {
    return this.isFound;
  }

  /** The PNG the next shoot hands over, when its bytes are `n`. */
  png(n: number): Uint8Array {
    return fakePng(1280, FRAME_HEIGHT, n);
  }

  async shoot(plan: ShootPlan, keep: (shot: Capture) => Promise<void>): Promise<ShootOutcome> {
    this.plans.push(plan);
    if (this.hang) {
      await new Promise<void>((resolve) => plan.signal.addEventListener('abort', () => resolve(), { once: true }));
      return { ok: false, why: 'aborted' };
    }
    const size = plan.sizes[0];
    const page = plan.pages[0];
    if (!size || !page) return { ok: true, failed: 0 };
    const n = this.sizes.shift() ?? 100;
    // As the port says: a shot `keep` turns away counts as failed, the shoot goes on.
    try {
      await keep({ page, width: size.width, png: fakePng(this.width ?? size.width, size.height, n) });
      return { ok: true, failed: 0 };
    } catch {
      return { ok: true, failed: 1 };
    }
  }
}

function bookRig(opts: { framesMax?: number; bytesMax?: number; gapMs?: number; home?: string } = {}) {
  const home = opts.home ?? folder('journey-home-');
  const clock = new FixedClock(T0);
  const timers = new ManualTimers();
  const browser = new FrameBrowser();
  const targets = new Map<string, PreviewTarget>([[P, { origin: ORIGIN, src: `${ORIGIN}/`, paths: ['/'] }]]);
  const errors: unknown[] = [];
  const book = new JourneyBook({
    home,
    browser,
    targets: { target: (id) => targets.get(id) },
    clock,
    timers,
    gapMs: opts.gapMs ?? GAP,
    deadlineMs: DEADLINE,
    ...(opts.framesMax === undefined ? {} : { framesMax: opts.framesMax }),
    ...(opts.bytesMax === undefined ? {} : { bytesMax: opts.bytesMax }),
    onError: (err) => errors.push(err),
  });
  return { home, clock, timers, browser, targets, book, errors };
}

/** The files in a project's frame folder, by name. */
const filesOf = (home: string, projectId: string): string[] =>
  fs.readdirSync(path.join(home, JOURNEY_DIR, projectId)).sort();

describe('[ENT-ONIZLEME] thinning the journey', () => {
  const frames = (bytes: number[]) => bytes.map((b, i) => ({ id: String.fromCharCode(97 + i), bytes: b }));
  const ids = (list: Array<{ id: string }>) => list.map((f) => f.id).join('');

  it('drops every second frame between the first and the last until the count fits', () => {
    // 7 frames, 4 kept at most: a b c d e f g → the first, the last and the even places: a c e g.
    expect(ids(thinned(frames([10, 10, 10, 10, 10, 10, 10]), 4, 1000))).toBe('aceg');
    // 6 frames, 3 at most: a c e f (4, still over) → a e f.
    expect(ids(thinned(frames([10, 10, 10, 10, 10, 10]), 3, 1000))).toBe('aef');
  });

  it('drops the same way until the bytes fit, and never below the first and the last', () => {
    // 5 × 10 = 50 bytes over 35 → a c e = 30.
    expect(ids(thinned(frames([10, 10, 10, 10, 10]), 100, 35))).toBe('ace');
    // 3 × 100 over 10 → a c, and two are never thinned however large they are.
    expect(ids(thinned(frames([100, 100, 100]), 100, 10))).toBe('ac');
    expect(ids(thinned(frames([100, 100]), 1, 10))).toBe('ab');
  });

  it('leaves a journey within both limits as it is', () => {
    expect(ids(thinned(frames([10, 10, 10]), 3, 30))).toBe('abc');
    expect(thinned([], 3, 30)).toEqual([]);
  });
});

describe('[ENT-ONIZLEME] a frame at a turn end', () => {
  it('shoots the root at 1280 at once, at most one frame per gap, and only the latest waiting turn', async () => {
    const r = bookRig();
    r.browser.sizes.push(100, 101);
    r.book.turnEnded(P, 's1');
    await r.book.idle();
    expect(r.browser.plans).toHaveLength(1);
    const plan = r.browser.plans[0];
    expect([plan?.origin, plan?.src]).toEqual([ORIGIN, `${ORIGIN}/`]);
    expect(plan?.pages.map((p) => p.path)).toEqual(['/']);
    expect(plan?.sizes).toEqual([{ width: 1280, height: FRAME_HEIGHT }]);
    expect(r.book.frames(P)).toEqual([frameOf(T0, r.browser.png(100), 's1')]);

    // 10 s later the gap has 50 s to run: the turn waits; a turn at 20 s takes its place.
    r.clock.set(T0 + 10_000);
    r.book.turnEnded(P, 's2');
    r.clock.set(T0 + 20_000);
    r.book.turnEnded(P, 's3');
    expect(r.timers.waits()).toEqual([50_000]);
    expect(r.browser.plans).toHaveLength(1);

    r.clock.set(T0 + 60_000);
    r.timers.fire(50_000);
    await r.book.idle();
    expect(r.browser.plans).toHaveLength(2);
    expect(r.book.frames(P)).toEqual([
      frameOf(T0, r.browser.png(100), 's1'),
      frameOf(T0 + 60_000, r.browser.png(101), 's3'),
    ]);
    // The shoot's deadline timer is cleared when it ends; nothing waits.
    expect(r.timers.waits()).toEqual([]);
    expect(r.errors).toEqual([]);
  });

  it('keeps no frame the same as the last one, but keeps one the same as an older frame', async () => {
    const r = bookRig({ gapMs: 0 });
    r.browser.sizes.push(100, 100, 120, 100);
    for (const [i, s] of ['s1', 's2', 's3', 's4'].entries()) {
      r.clock.set(T0 + i * 1000);
      r.book.turnEnded(P, s);
      await r.book.idle();
    }
    expect(r.browser.plans).toHaveLength(4);
    expect(r.book.frames(P)).toEqual([
      frameOf(T0, r.browser.png(100), 's1'),
      frameOf(T0 + 2000, r.browser.png(120), 's3'),
      frameOf(T0 + 3000, r.browser.png(100), 's4'),
    ]);
  });

  it('thins past the frame limit, keeping the first, and deletes the files it no longer lists', async () => {
    const r = bookRig({ gapMs: 0, framesMax: 3 });
    const sizes = [100, 101, 102, 103, 104];
    r.browser.sizes.push(...sizes);
    for (const i of sizes.keys()) {
      r.clock.set(T0 + i * 1000);
      r.book.turnEnded(P);
      await r.book.idle();
    }
    // 1 2 3 4 → 1 3 4; then 1 3 4 5 → 1 4 5.
    const kept = [0, 3, 4].map((i) => frameOf(T0 + i * 1000, r.browser.png(sizes[i] ?? 0)));
    expect(r.book.frames(P)).toEqual(kept);
    expect(filesOf(r.home, P)).toEqual([...kept.map((f) => `${f.id}.png`), 'index.json'].sort());
  });

  it('thins past the byte limit the same way', async () => {
    const r = bookRig({ gapMs: 0, bytesMax: 250 });
    r.browser.sizes.push(100, 101, 102);
    for (const i of [0, 1, 2]) {
      r.clock.set(T0 + i * 1000);
      r.book.turnEnded(P);
      await r.book.idle();
    }
    // 100 + 101 + 102 = 303 over 250 → the first and the last: 202.
    expect(r.book.frames(P)).toEqual([frameOf(T0, r.browser.png(100)), frameOf(T0 + 2000, r.browser.png(102))]);
  });

  it('says whether it takes frames: no app running, no browser, or on; and shoots nothing without both', async () => {
    const r = bookRig();
    expect(r.book.taking(P)).toBe('on');
    expect(r.book.taking(P2)).toBe('no-app');
    r.book.turnEnded(P2);
    await r.book.idle();
    r.browser.isFound = false;
    expect(r.book.taking(P)).toBe('no-browser');
    r.book.turnEnded(P);
    await r.book.idle();
    expect(r.browser.plans).toEqual([]);
    expect(r.book.frames(P)).toEqual([]);
    expect(r.book.frames(P2)).toEqual([]);
  });

  it('starts no gap at a turn with nothing to shoot: the first turn once the app runs is shot at once', async () => {
    const r = bookRig();
    const target = r.targets.get(P);
    r.targets.delete(P);
    r.book.turnEnded(P, 's1');
    await r.book.idle();
    expect(r.timers.waits()).toEqual([]);
    // The app starts 10 s later; the turn that ends then is not held back by the one before.
    if (target) r.targets.set(P, target);
    r.clock.set(T0 + 10_000);
    r.browser.sizes.push(100);
    r.book.turnEnded(P, 's2');
    await r.book.idle();
    expect(r.book.frames(P)).toEqual([frameOf(T0 + 10_000, r.browser.png(100), 's2')]);
    // A turn waiting for its gap when the app stops is dropped when the gap is over.
    r.clock.set(T0 + 20_000);
    r.book.turnEnded(P, 's3');
    expect(r.timers.waits()).toEqual([50_000]);
    r.targets.delete(P);
    r.clock.set(T0 + 70_000);
    r.timers.fire(50_000);
    await r.book.idle();
    expect(r.browser.plans).toHaveLength(1);
  });

  it('keeps no shot of another size, and ends a hung shoot at its deadline with no frame', async () => {
    const r = bookRig({ gapMs: 0 });
    r.browser.width = 390;
    r.book.turnEnded(P);
    await r.book.idle();
    expect(r.book.frames(P)).toEqual([]);
    expect(r.errors).toEqual([]);

    r.browser.width = undefined;
    r.browser.hang = true;
    r.clock.set(T0 + 1000);
    r.book.turnEnded(P);
    expect(r.timers.waits()).toEqual([DEADLINE]);
    r.timers.fire(DEADLINE);
    await r.book.idle();
    expect(r.browser.plans).toHaveLength(2);
    expect(r.book.frames(P)).toEqual([]);
  });

  it('stops the waiting turn at close, and takes no turn after it', async () => {
    const r = bookRig();
    r.book.turnEnded(P, 's1');
    await r.book.idle();
    r.clock.set(T0 + 1000);
    r.book.turnEnded(P, 's2');
    expect(r.timers.waits()).toEqual([59_000]);
    await r.book.close();
    expect(r.timers.waits()).toEqual([]);
    r.book.turnEnded(P, 's3');
    await r.book.idle();
    expect(r.browser.plans).toHaveLength(1);
  });

  it('reads its frames back after a restart, and none from an index of another project', async () => {
    const r = bookRig();
    r.browser.sizes.push(100);
    r.book.turnEnded(P, 's1');
    await r.book.idle();
    await r.book.close();
    const again = bookRig({ home: r.home });
    expect(again.book.frames(P)).toEqual([frameOf(T0, r.browser.png(100), 's1')]);
    // An index copied into another project's folder names the first project: it is not read.
    fs.cpSync(path.join(r.home, JOURNEY_DIR, P), path.join(r.home, JOURNEY_DIR, P2), { recursive: true });
    expect(again.book.frames(P2)).toEqual([]);
    expect(again.book.file(P2, frameOf(T0, r.browser.png(100)).id)).toBeUndefined();
  });

  it('gives a frame file only by an id the index lists, in its own folder', async () => {
    const r = bookRig();
    r.browser.sizes.push(100);
    r.book.turnEnded(P);
    await r.book.idle();
    const { id } = frameOf(T0, r.browser.png(100));
    const file = r.book.file(P, id);
    expect(file && path.basename(file)).toBe(`${id}.png`);
    expect(fs.readFileSync(file ?? '')).toEqual(Buffer.from(r.browser.png(100)));
    // A file put in the folder by hand, of a well-formed id the index does not list.
    put(path.join(r.home, JOURNEY_DIR, P), '1795608000000-deadbeef.png', r.browser.png(100));
    for (const bad of ['1795608000000-deadbeef', '../index', 'index.json', `${id}.png`, `${id}/..`, '']) {
      expect([bad, r.book.file(P, bad)]).toEqual([bad, undefined]);
    }
    for (const project of ['..', `${P}/..`, 'p shop', '']) {
      expect([project, r.book.file(project, id)]).toEqual([project, undefined]);
    }
  });
});

describe("[GUV-YOL] the project's screenshots", () => {
  it('reads as a screenshot an image in a folder such tools write to, or named like one', () => {
    for (const p of [
      'screenshots/home.png',
      'e2e/__screenshots__/cart.jpeg',
      'test-results/login/failed.webp',
      'android/app/build-goldens/x/goldens/main.PNG',
      'docs/app-screenshot.png',
      'out/Screen Shot 1.jpg',
      'e2e/home-snapshot.webp',
    ])
      expect([p, isShotPath(p)]).toEqual([p, true]);
    for (const p of ['src/logo.png', 'public/hero.webp', 'screenshots/notes.txt', 'screenshots/home.gif', 'shot.png'])
      expect([p, isShotPath(p)]).toEqual([p, false]);
  });

  it('knows a PNG, a JPEG and a WebP by their first bytes, and nothing else', () => {
    expect(imageType(image(PNG_HEAD, 12))).toBe('png');
    expect(imageType(image(JPEG_HEAD, 12))).toBe('jpeg');
    expect(imageType(image(WEBP_HEAD, 12))).toBe('webp');
    // GIF89a; a RIFF that is a WAVE; a cut PNG head; nothing.
    expect(imageType(image([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 12))).toBeUndefined();
    expect(imageType(image([0x52, 0x49, 0x46, 0x46, 0x10, 0, 0, 0, 0x57, 0x41, 0x56, 0x45], 12))).toBeUndefined();
    expect(imageType(Uint8Array.from(PNG_HEAD.slice(0, 5)))).toBeUndefined();
    expect(imageType(new Uint8Array(0))).toBeUndefined();
  });

  /** A project with three screenshots and every kind of file the search and the guard turn away. */
  function project() {
    const root = folder('journey-root-');
    const outside = folder('journey-out-');
    put(root, 'test-results/login/failed.png', image(PNG_HEAD, 64), T0 + 1000);
    put(root, 'screenshots/home.png', image(PNG_HEAD, 80), T0 + 2000);
    put(root, 'e2e/__screenshots__/cart.jpg', image(JPEG_HEAD, 48), T0 + 3000);
    put(root, 'screenshots/wide.webp', image(WEBP_HEAD, 40), T0 + 4000);
    put(root, 'node_modules/kit/screenshots/x.png', image(PNG_HEAD, 64));
    put(root, 'screenshots/fake.png', 'not an image, only named like one\n');
    put(root, 'screenshots/empty.png', '');
    put(root, 'src/logo.png', image(PNG_HEAD, 64));
    put(root, 'screenshots/.env.png', image(PNG_HEAD, 64));
    put(root, 'screenshots/private/a.png', image(PNG_HEAD, 64));
    put(root, 'screenshots/sk-ant-api03-AbCdEfGhIjKlMnOpQrStUv.png', image(PNG_HEAD, 64));
    put(root, 'screenshots/a\u202Egnp.png', image(PNG_HEAD, 64));
    put(root, 'screenshots/big.png', image(PNG_HEAD, JOURNEY_SHOT_BYTES_MAX + 1));
    // Screenshots on a path the search does not walk: a private folder (a virtual environment named
    // `.env`, a folder named like a cluster's sign-in file).
    put(root, '.env/Lib/site-packages/kit/screenshots/a.png', image(PNG_HEAD, 64));
    put(root, 'kubeconfig-old/screenshots/a.png', image(PNG_HEAD, 64));
    // A second name, inside the root, of a file outside it.
    put(outside, 'screenshots/x.png', image(PNG_HEAD, 64));
    fs.linkSync(path.join(outside, 'screenshots', 'x.png'), path.join(root, 'screenshots', 'twin.png'));
    // A folder link to the outside.
    fs.symlinkSync(outside, path.join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
    links.push(path.join(root, 'linked'));
    return { root, excluded: ['screenshots/private'] };
  }

  it('finds the screenshots oldest first, and none that is not one, private, linked, empty or too large', async () => {
    const { root, excluded } = project();
    expect(await findProjectShots(root, excluded)).toEqual({
      shots: [
        { path: 'test-results/login/failed.png', ts: T0 + 1000, bytes: 64, type: 'png' },
        { path: 'screenshots/home.png', ts: T0 + 2000, bytes: 80, type: 'png' },
        { path: 'e2e/__screenshots__/cart.jpg', ts: T0 + 3000, bytes: 48, type: 'jpeg' },
        { path: 'screenshots/wide.webp', ts: T0 + 4000, bytes: 40, type: 'webp' },
      ],
    });
  });

  it('keeps the newest 200 and says the list is cut', async () => {
    const root = folder('journey-many-');
    for (let i = 0; i < 201; i += 1)
      put(root, `screenshots/s${String(i).padStart(3, '0')}.png`, image(PNG_HEAD, 16), T0 + i * 1000);
    const found = await findProjectShots(root, []);
    expect(found.truncated).toBe(true);
    expect(found.shots).toHaveLength(200);
    expect(found.shots[0]).toEqual({ path: 'screenshots/s001.png', ts: T0 + 1000, bytes: 16, type: 'png' });
    expect(found.shots.at(-1)?.path).toBe('screenshots/s200.png');
  });

  it('guards a screenshot: a clean path in the root, a plain file, a picture; and says why not', async () => {
    const { root, excluded } = project();
    const guard = (p: string) => readProjectShot(root, p, excluded);
    const home = await guard('screenshots/home.png');
    expect(home).toEqual({ type: 'png', bytes: Buffer.from(image(PNG_HEAD, 80)) });
    for (const p of [
      '../x.png',
      'screenshots/../screenshots/home.png',
      '/etc/screenshots/x.png',
      'C:/screenshots/x.png',
      'C:\\screenshots\\x.png',
      '\\\\server\\share\\screenshots\\x.png',
      'screenshots/home.png.',
    ])
      expect([p, await guard(p)]).toEqual([p, { refused: 'outside-project', reason: 'path' }]);
    for (const p of ['linked/screenshots/x.png', 'screenshots/twin.png'])
      expect([p, await guard(p)]).toEqual([p, { refused: 'outside-project', reason: 'link' }]);
    for (const p of [
      'screenshots/.env.png',
      'screenshots/private/a.png',
      'screenshots/sk-ant-api03-AbCdEfGhIjKlMnOpQrStUv.png',
      'screenshots/a\u202Egnp.png',
      // Where the search does not go: a private folder on the way, installed packages, an excluded
      // path asked in other letters.
      '.env/Lib/site-packages/kit/screenshots/a.png',
      'kubeconfig-old/screenshots/a.png',
      'node_modules/kit/screenshots/x.png',
      'SCREENSHOTS/PRIVATE/a.png',
    ])
      expect([p, await guard(p)]).toEqual([p, { refused: 'file-hidden', reason: 'sensitive' }]);
    // Nine folders deep, one more than the search goes.
    put(root, 'a/b/c/d/e/f/g/h/screenshots/x.png', image(PNG_HEAD, 64));
    expect(await guard('a/b/c/d/e/f/g/h/screenshots/x.png')).toEqual({ refused: 'not-found', reason: 'path' });
    expect(await guard('screenshots/big.png')).toEqual({ refused: 'file-hidden', reason: 'large' });
    for (const p of ['src/logo.png', 'screenshots/fake.png', 'screenshots/empty.png'])
      expect([p, await guard(p)]).toEqual([p, { refused: 'not-found', reason: 'image' }]);
    expect(await guard('screenshots/nope.png')).toEqual({ refused: 'not-found', reason: 'path' });
  });

  it('reads a file only as the one checked: another file in its place or one grown past the limit is refused', async () => {
    const root = folder('journey-read-');
    put(root, 'screenshots/a.png', image(PNG_HEAD, 80));
    put(root, 'screenshots/b.png', image(PNG_HEAD, 80));
    const a = await realFileUnder(root, 'screenshots/a.png', 1000);
    const b = await realFileUnder(root, 'screenshots/b.png', 1000);
    if ('refused' in a || 'refused' in b) throw new Error('the files were written above');
    expect(await readChecked(a, 1000)).toEqual(Buffer.from(image(PNG_HEAD, 80)));
    // b's file under a's check: what was checked is not what is there.
    expect(await readChecked({ ...a, real: b.real }, 1000)).toEqual({ refused: 'outside-project', reason: 'link' });
    // The file grew to 81 bytes after the check, past a limit of 80.
    fs.appendFileSync(a.real, 'x');
    expect(await readChecked(a, 80)).toEqual({ refused: 'file-hidden', reason: 'large' });
    fs.rmSync(a.real);
    expect(await readChecked(a, 1000)).toEqual({ refused: 'not-found', reason: 'path' });
  });

  it('walks a project at most once per 30 s, and once for two asks at the same time', async () => {
    const root = folder('journey-cache-');
    put(root, 'screenshots/a.png', image(PNG_HEAD, 16), T0);
    const clock = new FixedClock(T0);
    const cache = new ProjectShotsCache(clock);
    const first = cache.find(P, root, []);
    expect(cache.find(P, root, [])).toBe(first);
    expect((await first).shots.map((s) => s.path)).toEqual(['screenshots/a.png']);
    // A screenshot written 29.999 s later is not seen yet; at 30 s the folders are walked again.
    put(root, 'screenshots/b.png', image(PNG_HEAD, 16), T0 + 1000);
    clock.set(T0 + SHOTS_FRESH_MS - 1);
    expect((await cache.find(P, root, [])).shots.map((s) => s.path)).toEqual(['screenshots/a.png']);
    clock.set(T0 + SHOTS_FRESH_MS);
    expect((await cache.find(P, root, [])).shots.map((s) => s.path)).toEqual([
      'screenshots/a.png',
      'screenshots/b.png',
    ]);
    // Another project, or the same one at another root, has its own walk.
    const other = cache.find(P2, root, []);
    expect(other).not.toBe(cache.find(P, root, []));
    expect((await other).shots).toHaveLength(2);
  });
});

describe('[ENT-API] journey routes', () => {
  async function rig() {
    const root = folder('journey-api-');
    put(root, 'screenshots/home.png', image(PNG_HEAD, 80), T0 + 2000);
    put(root, 'e2e/__screenshots__/cart.jpg', image(JPEG_HEAD, 48), T0 + 3000);
    put(root, 'screenshots/wide.webp', image(WEBP_HEAD, 40), T0 + 4000);
    put(root, 'screenshots/fake.png', 'not an image\n');
    const clock = new FixedClock(T0);
    const store = SqliteStore.open(':memory:', { clock });
    store.upsertProject({ id: P, root, name: 'shop', firstSeen: T0, lastSeen: T0 });
    const maps = new MapService({ store, clock, analyzer: inThreadAnalyzer() });
    open.push({ maps, store });
    const b = bookRig();
    const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: () => {} });
    const app = createApp({
      token: TOKEN,
      port: () => PORT,
      pipeline,
      journey: { store, maps, journey: b.book, clock },
    });
    const get = (url: string, headers: Record<string, string> = { authorization: `Bearer ${TOKEN}` }) =>
      Promise.resolve(
        app.fetch(
          new Request(`http://127.0.0.1:${PORT}${url}`, { headers: { host: `127.0.0.1:${PORT}`, ...headers } }),
        ),
      );
    return { root, book: b, get };
  }

  const base = `/api/v1/projects/${P}`;
  const problemOf = async (res: Response) => ({ status: res.status, ...Problem.parse(await res.json()) });

  it('answers the frames and the screenshots, each oldest first, in the schema', async () => {
    const r = await rig();
    r.book.browser.sizes.push(100);
    r.book.book.turnEnded(P, 's1');
    await r.book.book.idle();
    const res = await r.get(`${base}/journey`);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(Journey.parse(await res.json())).toEqual({
      projectId: P,
      taking: 'on',
      frames: [frameOf(T0, r.book.browser.png(100), 's1')],
      shots: [
        { path: 'screenshots/home.png', ts: T0 + 2000, bytes: 80, type: 'png' },
        { path: 'e2e/__screenshots__/cart.jpg', ts: T0 + 3000, bytes: 48, type: 'jpeg' },
        { path: 'screenshots/wide.webp', ts: T0 + 4000, bytes: 40, type: 'webp' },
      ],
    });
  });

  it('serves a frame and a screenshot as the image its bytes are, never sniffed', async () => {
    const r = await rig();
    r.book.browser.sizes.push(100);
    r.book.book.turnEnded(P);
    await r.book.book.idle();
    const png = r.book.browser.png(100);
    const frame = await r.get(`${base}/journey/frames/${frameOf(T0, png).id}`);
    expect([frame.status, frame.headers.get('content-type'), frame.headers.get('x-content-type-options')]).toEqual([
      200,
      'image/png',
      'nosniff',
    ]);
    expect(new Uint8Array(await frame.arrayBuffer())).toEqual(png);
    for (const [p, type, bytes] of [
      ['screenshots/home.png', 'image/png', 80],
      ['e2e/__screenshots__/cart.jpg', 'image/jpeg', 48],
      ['screenshots/wide.webp', 'image/webp', 40],
    ] as const) {
      const res = await r.get(`${base}/journey/shot?path=${encodeURIComponent(p)}`);
      expect([p, res.status, res.headers.get('content-type'), res.headers.get('cache-control')]).toEqual([
        p,
        200,
        type,
        'no-store',
      ]);
      expect((await res.arrayBuffer()).byteLength).toBe(bytes);
    }
  });

  it('refuses a frame not listed, a path out of the root, a file that is not a picture, and an unknown project', async () => {
    const r = await rig();
    for (const f of ['1795608000000-deadbeef', '..%2Findex.json', 'index.json']) {
      const res = await problemOf(await r.get(`${base}/journey/frames/${f}`));
      expect([f, res.status, res.code]).toEqual([f, 404, 'not-found']);
    }
    const out = await problemOf(await r.get(`${base}/journey/shot?path=${encodeURIComponent('../x.png')}`));
    expect([out.status, out.code, out.detail]).toEqual([403, 'outside-project', 'path']);
    const fake = await problemOf(await r.get(`${base}/journey/shot?path=screenshots/fake.png`));
    expect([fake.status, fake.code, fake.detail]).toEqual([404, 'not-found', 'image']);
    expect((await r.get(`${base}/journey/shot`)).status).toBe(422);
    for (const url of [
      '/journey',
      '/journey/frames/1795608000000-deadbeef',
      '/journey/shot?path=screenshots/home.png',
    ]) {
      const res = await problemOf(await r.get(`/api/v1/projects/nobody${url}`));
      expect([url, res.status, res.code]).toEqual([url, 404, 'not-found']);
    }
  });

  it('needs the token, and refuses a request from the previewed app or another host', async () => {
    const r = await rig();
    for (const url of [
      `${base}/journey`,
      `${base}/journey/frames/1795608000000-deadbeef`,
      `${base}/journey/shot?path=screenshots/home.png`,
    ]) {
      expect([url, (await r.get(url, {})).status]).toEqual([url, 401]);
      expect([url, (await r.get(url, { authorization: `Bearer ${'x'.repeat(43)}` })).status]).toEqual([url, 401]);
      const auth = { authorization: `Bearer ${TOKEN}` };
      expect([url, (await r.get(url, { ...auth, origin: ORIGIN })).status]).toEqual([url, 403]);
      expect([url, (await r.get(url, { ...auth, host: 'example.com' })).status]).toEqual([url, 403]);
    }
  });
});
