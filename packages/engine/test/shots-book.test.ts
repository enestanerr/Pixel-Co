// group: ENT-ONIZLEME
// Checkpoints and their screenshots on the engine side (docs/14 §4–§5, decision 0030 items 12–15): the
// person's checkpoint answers at once and its shots go `pending` → `done` with the test browser; no
// running app or no browser leaves them `none` with the reason; past the byte limit the oldest
// checkpoints' shots go first, across projects; one shoot at a time per project; a hung shoot ends at
// its deadline; the state survives a restart; the agent's `checkpoint` tool shoots the same way; the
// timeline lists every checkpoint oldest first with its step and the files written. Every expected
// value is worked out by hand from the inputs below. No real browser is started.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  type Checkpoint,
  type CheckpointPart,
  CheckpointShots,
  type Draft,
  FixedClock,
  type PlanReportStep,
  type ProjectPlanReport,
  SeqSource,
  type SeyirEvent,
  SHOT_NAME,
  SHOT_WIDTHS,
  type Shot,
  Timeline,
} from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import type { McpDeps } from '../src/mcp/context.ts';
import { CheckpointOut, checkpoint } from '../src/mcp/write-tools.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { type Browser, FakeBrowser, NoBrowser } from '../src/preview/browser.ts';
import { pageSlug, SHOOT_DEADLINE_MS, ShotsBook, shotPages } from '../src/preview/shots.ts';
import type { PreviewTarget } from '../src/preview/target.ts';
import { timeline } from '../src/preview/timeline.ts';
import { createApp } from '../src/server/app.ts';
import { projectId, resolveProject } from '../src/sessions/project.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { MemoryStore } from '../src/store/memory-store.ts';
import { SqliteStore } from '../src/store/sqlite-store.ts';
import type { Store } from '../src/store/store.ts';
import { CheckpointBook, QuestionBook, TaskQueue } from '../src/tasks/index.ts';
import type { Timers } from '../src/timers.ts';

// 2026-11-20T12:00:00Z
const T0 = 1_795_176_000_000;
const PORT = 47331;
const TOKEN = 'e'.repeat(43);
const ROOT = '/work/shop';
const ROOT2 = '/work/blog';
const P = projectId(ROOT, 'linux');
const P2 = projectId(ROOT2, 'linux');
const ORIGIN = 'http://127.0.0.1:5173';
/** Every part a new checkpoint lacks, and the same without its shots. */
const ALL: CheckpointPart[] = ['git', 'scorecard', 'map', 'shots'];
const NO_SHOTS: CheckpointPart[] = ['git', 'scorecard', 'map'];
/** The first screen of each width: the device frames of docs/14 §3. */
const HEIGHT: Record<number, number> = { 390: 844, 820: 1180, 1280: 800 };

const homes: string[] = [];
function tempHome(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-book-'));
  homes.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of homes.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const target = (paths: string[] = ['/']): PreviewTarget => ({ origin: ORIGIN, src: `${ORIGIN}/`, paths });

/** The shots of one page at every width, as worked out from the device frames and the test browser's bytes. */
function shotsOf(page: string, slug: string, bytes: number): Shot[] {
  return SHOT_WIDTHS.map((width) => ({ page, width, height: HEIGHT[width] ?? 0, name: `${slug}-${width}.png`, bytes }));
}

interface Rig {
  home: string;
  store: Store;
  clock: FixedClock;
  browser: Browser;
  targets: Map<string, PreviewTarget>;
  shots: ShotsBook;
  checkpoints: CheckpointBook;
  steps: PlanReportStep[];
  send(method: string, url: string, body?: unknown): Promise<Response>;
}

function rig(
  opts: { browser?: Browser; bytesMax?: number; store?: Store; home?: string; timers?: Timers; ids?: string } = {},
): Rig {
  const clock = new FixedClock(T0);
  const store = opts.store ?? new MemoryStore();
  store.upsertProject({ id: P, root: ROOT, name: 'shop', firstSeen: T0, lastSeen: T0 });
  store.upsertProject({ id: P2, root: ROOT2, name: 'blog', firstSeen: T0, lastSeen: T0 });
  const home = opts.home ?? tempHome();
  const targets = new Map<string, PreviewTarget>();
  const browser = opts.browser ?? new FakeBrowser({ bytes: 100 });
  const shots = new ShotsBook({
    home,
    store,
    browser,
    targets: { target: (id) => targets.get(id) },
    ...(opts.bytesMax === undefined ? {} : { bytesMax: opts.bytesMax }),
    ...(opts.timers ? { timers: opts.timers } : {}),
  });
  const checkpoints = new CheckpointBook({ store, clock, ids: new SeqSource(opts.ids ?? 'C') });
  checkpoints.subscribe((row) => shots.taken(row));
  const steps: PlanReportStep[] = [];
  const plans = {
    report: (id: string): ProjectPlanReport => ({
      projectId: id,
      ...(steps.length > 0 ? { plan: { source: 'mcp', others: [], steps, tracked: true, updatedAt: T0 } } : {}),
      forecast: { ok: false, reason: 'no-plan' },
      at: clock.now(),
    }),
  };
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: () => {} });
  const app = createApp({
    token: TOKEN,
    port: () => PORT,
    pipeline,
    shots: { store, checkpoints, shots, timeline: (id) => timeline({ store, plans, shots }, id), lang: () => 'en' },
  });
  const send = async (method: string, url: string, body?: unknown): Promise<Response> =>
    app.fetch(
      new Request(`http://127.0.0.1:${PORT}/api/v1${url}`, {
        method,
        headers: {
          host: `127.0.0.1:${PORT}`,
          authorization: `Bearer ${TOKEN}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  return { home, store, clock, browser, targets, shots, checkpoints, steps, send };
}

async function shotsOfRoute(r: Rig, projectId: string, cid: string): Promise<CheckpointShots> {
  const res = await r.send('GET', `/projects/${projectId}/checkpoints/${cid}/shots?lang=en`);
  expect(res.status).toBe(200);
  return CheckpointShots.parse(await res.json());
}

async function take(r: Rig, projectId: string, body: unknown = {}): Promise<Checkpoint> {
  const res = await r.send('POST', `/projects/${projectId}/checkpoints`, body);
  expect(res.status).toBe(201);
  return (await res.json()) as Checkpoint;
}

const pngsIn = (dir: string): string[] =>
  fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => SHOT_NAME.test(n)) : [];

describe('[ENT-ONIZLEME] the checkpoint button and its shots (decision 0030 items 12 and 13)', () => {
  it("a person's checkpoint answers at once as pending, then done with every page at every width", async () => {
    const r = rig();
    const fake = r.browser as FakeBrowser;
    r.targets.set(P, target(['/', '/about']));
    const release = fake.hold();
    const cp = await take(r, P);
    expect(cp).toMatchObject({ projectId: P, ts: T0, label: 'Checkpoint taken by hand', by: 'person', missing: ALL });
    expect(cp.sessionId).toBeUndefined();
    expect(await shotsOfRoute(r, P, cp.id)).toEqual({ checkpointId: cp.id, state: 'pending', items: [] });
    // Started at once, with the target's first address, the pages (the root first) and the three frames.
    expect(fake.plans).toHaveLength(1);
    expect(fake.plans[0]).toMatchObject({
      origin: ORIGIN,
      src: `${ORIGIN}/`,
      pages: [
        { path: '/', slug: 'root' },
        { path: '/about', slug: 'about' },
      ],
      sizes: [
        { width: 390, height: 844 },
        { width: 820, height: 1180 },
        { width: 1280, height: 800 },
      ],
    });
    release();
    await r.shots.idle();
    expect(await shotsOfRoute(r, P, cp.id)).toEqual({
      checkpointId: cp.id,
      state: 'done',
      items: [...shotsOf('/', 'root', 100), ...shotsOf('/about', 'about', 100)],
    });
    // Its shots are kept now: the checkpoint no longer lacks them.
    expect(r.store.checkpoints(P)[0]?.missing).toEqual(NO_SHOTS);
    const dir = path.join(r.home, 'shots', P, cp.id);
    expect(pngsIn(dir).sort()).toEqual([
      'about-1280.png',
      'about-390.png',
      'about-820.png',
      'root-1280.png',
      'root-390.png',
      'root-820.png',
    ]);
    expect(fs.statSync(path.join(dir, 'root-390.png')).size).toBe(100);
    const png = await r.send('GET', `/projects/${P}/checkpoints/${cp.id}/shots/root-1280.png`);
    expect(png.status).toBe(200);
    expect(png.headers.get('content-type')).toBe('image/png');
    expect(png.headers.get('x-content-type-options')).toBe('nosniff');
    const bytes = new Uint8Array(await png.arrayBuffer());
    expect(bytes.byteLength).toBe(100);
    expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  });

  it('keeps the label given, cleaned and filtered for secrets, and words its own in the engine language', async () => {
    const r = rig();
    expect(await take(r, P, { label: '  Footer works\u0007 ' })).toMatchObject({ label: 'Footer works', by: 'person' });
    const secret = `ghp_${'A'.repeat(36)}`;
    const masked = await take(r, P, { label: `token ${secret}` });
    expect(masked.label).not.toContain(secret);
    // Only spaces: the engine's own label.
    expect(await take(r, P, { label: '   ' })).toMatchObject({ label: 'Checkpoint taken by hand' });
    expect((await r.send('POST', `/projects/${P}/checkpoints`, { label: 'x', extra: 1 })).status).toBe(422);
    expect((await r.send('POST', '/projects/unknown/checkpoints', {})).status).toBe(404);
  });

  it('no running app or no browser: none, with the reason, and the browser is never asked', async () => {
    const r = rig();
    const cp = await take(r, P);
    expect(await shotsOfRoute(r, P, cp.id)).toEqual({
      checkpointId: cp.id,
      state: 'none',
      items: [],
      note: { key: 'shots.none.noServer', text: 'The app was not running; no screenshots were taken.' },
    });
    expect((r.browser as FakeBrowser).plans).toHaveLength(0);
    expect(r.store.checkpoints(P)[0]?.missing).toEqual(ALL);

    for (const browser of [new FakeBrowser({ found: false }), new NoBrowser()]) {
      const nb = rig({ browser });
      nb.targets.set(P, target());
      const none = await take(nb, P);
      expect(await shotsOfRoute(nb, P, none.id)).toEqual({
        checkpointId: none.id,
        state: 'none',
        items: [],
        note: {
          key: 'shots.none.noBrowser',
          text: 'Neither Edge nor Chrome was found on this computer; no screenshots were taken.',
        },
      });
      if (browser instanceof FakeBrowser) expect(browser.plans).toHaveLength(0);
    }
    // A checkpoint that was never shot (kept before A10) says so.
    const old: Checkpoint = { id: 'OLD1', projectId: P, ts: T0 - 1, label: 'before', by: 'agent', missing: ALL };
    r.store.addCheckpoint(old);
    expect((await shotsOfRoute(r, P, old.id)).note?.key).toBe('shots.none.notTaken');
  });

  it('a browser that will not start, and a page that fails: none with the reason, or done with the count missing', async () => {
    const failing = rig({ browser: new FakeBrowser({ launchFails: true }) });
    failing.targets.set(P, target());
    const a = await take(failing, P);
    await failing.shots.idle();
    expect((await shotsOfRoute(failing, P, a.id)).note).toEqual({
      key: 'shots.none.launch',
      text: 'The browser could not be started; no screenshots were taken.',
    });

    // The about page does not open at 820: 2 pages × 3 widths − 1 = 5 kept, 1 missing.
    const partial = rig({ browser: new FakeBrowser({ bytes: 70, fail: (p, w) => p === '/about' && w === 820 }) });
    partial.targets.set(P, target(['/', '/about']));
    const b = await take(partial, P);
    await partial.shots.idle();
    const got = await shotsOfRoute(partial, P, b.id);
    expect(got.state).toBe('done');
    expect(got.items.map((i) => i.name)).toEqual([
      'root-390.png',
      'root-820.png',
      'root-1280.png',
      'about-390.png',
      'about-1280.png',
    ]);
    expect(got.note).toEqual({
      key: 'shots.done.missing',
      params: { count: 1 },
      text: 'Screenshots not taken: 1 (the page did not open or time ran out).',
    });
  });
});

describe('[ENT-ONIZLEME] the shots folder: the byte limit, one shoot at a time, the deadline, a restart', () => {
  it('past the limit the oldest checkpoints lose their shots first, in every project, and say why', async () => {
    // 1 page × 3 widths × 1,000 bytes = 3,000 bytes a checkpoint; the limit holds three checkpoints.
    const r = rig({ browser: new FakeBrowser({ bytes: 1000 }), bytesMax: 9000 });
    r.targets.set(P, target());
    r.targets.set(P2, target());
    const made: Array<{ project: string; cp: Checkpoint }> = [];
    for (const [i, project] of [P, P2, P, P2, P].entries()) {
      r.clock.set(T0 + i * 1000);
      made.push({ project, cp: await take(r, project) });
      await r.shots.idle();
    }
    const [a, b, c, d, e] = made;
    if (!a || !b || !c || !d || !e) throw new Error('five checkpoints');
    // After c: 9,000 bytes, at the limit. After d: 12,000, so a (the oldest) goes; after e, b.
    for (const gone of [a, b]) {
      const s = await shotsOfRoute(r, gone.project, gone.cp.id);
      expect(s).toMatchObject({ state: 'none', items: [], note: { key: 'shots.none.evicted', params: { limit: 0 } } });
      expect(pngsIn(path.join(r.home, 'shots', gone.project, gone.cp.id))).toEqual([]);
      expect(r.store.checkpoints(gone.project).find((x) => x.id === gone.cp.id)?.missing).toEqual(ALL);
      const png = await r.send('GET', `/projects/${gone.project}/checkpoints/${gone.cp.id}/shots/root-390.png`);
      expect(png.status).toBe(404);
    }
    for (const kept of [c, d, e]) {
      expect((await shotsOfRoute(r, kept.project, kept.cp.id)).items).toEqual(shotsOf('/', 'root', 1000));
      expect(r.store.checkpoints(kept.project).find((x) => x.id === kept.cp.id)?.missing).toEqual(NO_SHOTS);
    }
    let total = 0;
    for (const project of [P, P2])
      for (const cid of fs.readdirSync(path.join(r.home, 'shots', project)))
        for (const name of pngsIn(path.join(r.home, 'shots', project, cid)))
          total += fs.statSync(path.join(r.home, 'shots', project, cid, name)).size;
    expect(total).toBe(9000);
  });

  it('one shoot at a time per project: a newer checkpoint waiting takes the place of an older one', async () => {
    const r = rig();
    const fake = r.browser as FakeBrowser;
    r.targets.set(P, target());
    r.targets.set(P2, target());
    const release = fake.hold();
    const a = r.checkpoints.add(P, 'a', 'agent');
    const b = r.checkpoints.add(P, 'b', 'agent');
    expect(r.shots.state(P, b.id).state).toBe('pending');
    const c = r.checkpoints.add(P, 'c', 'agent');
    expect(r.shots.state(P, b.id)).toEqual({ state: 'none', items: [], note: { key: 'shots.none.superseded' } });
    expect(r.shots.state(P, c.id).state).toBe('pending');
    // Another project does not wait for this one.
    const d = r.checkpoints.add(P2, 'd', 'agent');
    expect(fake.plans).toHaveLength(2);
    release();
    await r.shots.idle();
    expect(fake.plans).toHaveLength(3);
    for (const [project, cp] of [
      [P, a],
      [P, c],
      [P2, d],
    ] as const)
      expect(r.shots.state(project, cp.id)).toEqual({ state: 'done', items: shotsOf('/', 'root', 100) });
    expect(r.shots.state(P, b.id).state).toBe('none');
  });

  it('a hung shoot ends at its deadline and says so; the engine is not held', async () => {
    const fired: Array<() => void> = [];
    const timers: Timers = {
      set: (run) => {
        fired.push(run);
        return fired.length;
      },
      clear: () => {},
    };
    const r = rig({ timers });
    r.targets.set(P, target());
    (r.browser as FakeBrowser).hold();
    const cp = await take(r, P);
    expect(fired).toHaveLength(1);
    fired[0]?.();
    await r.shots.idle();
    expect(await shotsOfRoute(r, P, cp.id)).toEqual({
      checkpointId: cp.id,
      state: 'none',
      items: [],
      note: {
        key: 'shots.none.timeout',
        params: { seconds: SHOOT_DEADLINE_MS / 1000 },
        text: 'The pages could not be shot in 180 seconds; no screenshots were taken.',
      },
    });
  });

  it('the state survives a restart; a shoot cut by a stop, or left by a stopped engine, reads none', async () => {
    const home = tempHome();
    const file = path.join(home, 'data.db');
    const first = rig({ home, store: SqliteStore.open(file, { clock: new FixedClock(T0) }) });
    first.targets.set(P, target());
    const cp = await take(first, P);
    await first.shots.idle();
    (first.store as SqliteStore).close();

    const store = SqliteStore.open(file, { clock: new FixedClock(T0) });
    const again = new ShotsBook({ home, store, browser: new FakeBrowser() });
    expect(again.state(P, cp.id)).toEqual({ state: 'done', items: shotsOf('/', 'root', 100) });
    expect(again.file(P, cp.id, 'root-820.png')).toBeDefined();
    expect(store.checkpoints(P)[0]?.missing).toEqual(NO_SHOTS);

    // Stopped while it shoots: nothing half-made stays.
    const held = rig({ home, store, ids: 'D' });
    held.targets.set(P, target());
    const release = (held.browser as FakeBrowser).hold();
    const cut = await take(held, P);
    // Another book over the same folder (the engine stopped without a word): the shoot is not running there.
    expect(new ShotsBook({ home, store, browser: new FakeBrowser() }).state(P, cut.id)).toEqual({
      state: 'none',
      items: [],
      note: { key: 'shots.none.stopped' },
    });
    await held.shots.close();
    release();
    expect(held.shots.state(P, cut.id)).toEqual({ state: 'none', items: [], note: { key: 'shots.none.stopped' } });
    expect(pngsIn(path.join(home, 'shots', P, cut.id))).toEqual([]);
    store.close();
  });

  it('a checkpoint the store lets go takes its folder with it', () => {
    const r = rig();
    const first = r.checkpoints.add(P, 'first', 'agent');
    const second = r.checkpoints.add(P, 'second', 'agent');
    expect(fs.existsSync(path.join(r.home, 'shots', P, first.id))).toBe(true);
    // 200 are kept for each maker (decision 0028): the 201st lets the first go.
    for (let i = 3; i <= 201; i++) r.checkpoints.add(P, `cp ${i}`, 'agent');
    expect(r.store.checkpoints(P)).toHaveLength(200);
    expect(fs.existsSync(path.join(r.home, 'shots', P, first.id))).toBe(false);
    expect(fs.existsSync(path.join(r.home, 'shots', P, second.id))).toBe(true);
    expect(fs.readdirSync(path.join(r.home, 'shots', P))).toHaveLength(200);
  });
});

describe('[ENT-ONIZLEME] page names (decision 0030 item 12)', () => {
  it('the root is root; other pages become lower case words with dashes, at most 80 characters', () => {
    expect(pageSlug('/')).toBe('root');
    expect(pageSlug('/About Us')).toBe('about-us');
    expect(pageSlug('/blog/2026/hello_world')).toBe('blog-2026-hello-world');
    expect(pageSlug('/search?q=Shoes&page=2')).toBe('search-q-shoes-page-2');
    // `ü` is not one of the letters kept: "ürünler" is "-r-nler", the leading dash dropped.
    expect(pageSlug('/%C3%BCr%C3%BCnler')).toBe('r-nler');
    expect(pageSlug(`/${'a'.repeat(100)}`)).toBe('a'.repeat(80));
    expect(pageSlug(`/${'b'.repeat(79)}/c`)).toBe('b'.repeat(79));
    expect(pageSlug('/---')).toBe('page');
  });

  it('the root first, at most 5 pages besides it, no page twice, no name twice, every name of SHOT_NAME', () => {
    const pages = shotPages([
      '/about',
      '/',
      '//evil.example/x',
      'http://example.com/',
      '/a\\b',
      '/a#b',
      '/about',
      '/root',
      '/About',
      '/blog',
      '/shop',
      '/cart',
      '/late',
    ]);
    expect(pages).toEqual([
      { path: '/', slug: 'root' },
      { path: '/about', slug: 'about' },
      { path: '/root', slug: 'root-2' },
      { path: '/About', slug: 'about-2' },
      { path: '/blog', slug: 'blog' },
      { path: '/shop', slug: 'shop' },
    ]);
    const long = shotPages(['/', `/${'x'.repeat(90)}`, `/${'x'.repeat(91)}`]);
    expect(long.map((p) => p.slug)).toEqual(['root', 'x'.repeat(80), `${'x'.repeat(78)}-2`]);
    for (const p of [...pages, ...long]) for (const w of SHOT_WIDTHS) expect(`${p.slug}-${w}.png`).toMatch(SHOT_NAME);
  });
});

// --- the agent's checkpoint tool ------------------------------------------------------------------

describe("[ENT-ONIZLEME] the agent's checkpoint tool shoots the same way", () => {
  it('a checkpoint the tool keeps is pending at once and done after the shoot', async () => {
    const r = rig();
    const fake = r.browser as FakeBrowser;
    const queued: Array<() => void> = [];
    const noTimers: Timers = { set: () => 0, clear: () => {} };
    const pipeline = new Pipeline({
      store: r.store,
      clock: r.clock,
      ids: new SeqSource('E'),
      schedule: (run) => queued.push(run),
    });
    const tracker = new SessionTracker({
      store: r.store,
      clock: r.clock,
      pricing: () => undefined,
      resolve: (cwd) => resolveProject(cwd, { exists: () => false, platform: 'linux' }),
      timers: noTimers,
    });
    tracker.resume();
    tracker.attach(pipeline);
    const draft: Draft = {
      sessionId: 's1',
      agent: 'claude-code',
      channel: 'hook',
      kind: 'session.started',
      source: 'startup',
      cwd: ROOT,
    };
    pipeline.submit({ draft, ts: T0 });
    while (queued.length > 0) queued.shift()?.();
    tracker.flush();
    const ids = new SeqSource('Q');
    const deps: McpDeps = {
      store: r.store,
      clock: r.clock,
      tracker,
      maps: { current: () => undefined, summary: () => undefined, ensure: () => {} },
      findings: { ensure: async () => {}, list: () => ({ items: [], total: 0 }), scorecard: async () => undefined },
      plans: {
        report: (id) => ({ projectId: id, forecast: { ok: false, reason: 'no-plan' }, at: T0 }),
        sourceSteps: () => [],
      },
      submit: (d) => pipeline.submit({ draft: d, ts: r.clock.now() }),
      settle: async () => {},
      tasks: new TaskQueue({ store: r.store, clock: r.clock, ids }),
      questions: new QuestionBook({ clock: r.clock, ids, timers: noTimers }),
      checkpoints: r.checkpoints,
      version: '0.0.0-test',
    };
    r.targets.set(P, target());
    const release = fake.hold();
    const out = CheckpointOut.parse(checkpoint(deps, { label: 'Footer works' }).structuredContent);
    expect(out.missing).toEqual(ALL);
    expect(r.store.checkpoints(P)[0]).toMatchObject({
      id: out.id,
      by: 'agent',
      sessionId: 's1',
      label: 'Footer works',
    });
    expect(r.shots.state(P, out.id)).toEqual({ state: 'pending', items: [] });
    release();
    await r.shots.idle();
    expect(r.shots.state(P, out.id)).toEqual({ state: 'done', items: shotsOf('/', 'root', 100) });
    expect(r.store.checkpoints(P)[0]?.missing).toEqual(NO_SHOTS);
    tracker.dispose();
  });
});

// --- the timeline ---------------------------------------------------------------------------------

let seq = 0;
function write(r: Rig, ts: number, category: 'edit' | 'create' | 'read' | 'run', paths: string[]): void {
  seq += 1;
  const e: SeyirEvent = {
    id: `EV${String(seq).padStart(6, '0')}`,
    ts,
    sessionId: 's1',
    agent: 'claude-code',
    channel: 'hook',
    kind: 'tool.started',
    toolUseId: `u${seq}`,
    tool: category === 'run' ? 'Bash' : 'Edit',
    category,
    paths,
    ...(category === 'run' ? { shell: true, target: 'node build.js' } : {}),
  };
  r.store.append(e);
}

describe('[ENT-ONIZLEME] the visual timeline (decision 0030 item 15)', () => {
  it('every checkpoint oldest first, the step done by then, the files written since the one before', async () => {
    const r = rig();
    r.store.upsertSession({ id: 's1', projectId: P, agent: 'claude-code', cwd: ROOT, startedAt: T0, state: 'working' });
    write(r, T0 + 1000, 'edit', ['/work/shop/src/a.ts']);
    write(r, T0 + 2000, 'create', ['/work/shop/src/b.ts']);
    write(r, T0 + 3000, 'edit', ['/tmp/outside.ts']);
    write(r, T0 + 3500, 'run', ['/work/shop/src/z.ts']);
    write(r, T0 + 4000, 'edit', ['/work/shop/src/a.ts']);
    r.clock.set(T0 + 5000);
    const cp1 = r.checkpoints.add(P, 'shop set up', 'agent', 's1');
    write(r, T0 + 6000, 'edit', ['src/c.ts']);
    write(r, T0 + 7000, 'read', ['/work/shop/src/d.ts']);
    r.clock.set(T0 + 10_000);
    r.targets.set(P, target());
    const cp2 = await take(r, P, { label: 'cart works' });
    await r.shots.idle();
    r.targets.delete(P);
    r.clock.set(T0 + 20_000);
    const cp3 = r.checkpoints.add(P, 'nothing new', 'agent', 's1');
    write(r, T0 + 25_000, 'edit', ['/work/shop/src/late.ts']);
    r.steps.push(
      { id: 'setup', title: 'Set up the shop', status: 'done', weight: 1, doneAt: T0 + 4500 },
      { id: 'build', title: 'Build the shop', status: 'done', weight: 1, doneAt: T0 + 9000 },
      { id: 'cart', title: 'Add the cart', status: 'done', weight: 1, parentId: 'build', doneAt: T0 + 8000 },
      { id: 'pay', title: 'Take payments', status: 'active', weight: 1, parentId: 'build' },
      { id: 'ship', title: 'Ship it', status: 'done', weight: 1, doneAt: T0 + 30_000 },
    );
    const res = await r.send('GET', `/projects/${P}/preview/timeline`);
    expect(res.status).toBe(200);
    const got = Timeline.parse(await res.json());
    const stored = (id: string) => r.store.checkpoints(P).find((c) => c.id === id);
    expect(got.items).toEqual([
      {
        checkpoint: stored(cp1.id),
        step: 'Set up the shop',
        shots: 'none',
        files: ['src/a.ts', 'src/b.ts'],
        filesTotal: 2,
      },
      {
        checkpoint: { ...stored(cp2.id), missing: NO_SHOTS },
        step: 'Add the cart',
        shots: 'done',
        thumb: 'root-1280.png',
        files: ['src/c.ts'],
        filesTotal: 1,
      },
      { checkpoint: stored(cp3.id), step: 'Add the cart', shots: 'none', files: [], filesTotal: 0 },
    ]);
    expect((await r.send('GET', '/projects/unknown/preview/timeline')).status).toBe(404);
  });

  it('at most 50 files a checkpoint, the newest written first, and how many there were', async () => {
    const r = rig();
    r.store.upsertSession({ id: 's1', projectId: P, agent: 'claude-code', cwd: ROOT, startedAt: T0, state: 'working' });
    r.clock.set(T0 + 1000);
    r.checkpoints.add(P, 'before', 'agent');
    for (let i = 0; i < 60; i++) write(r, T0 + 1001 + i, 'edit', [`/work/shop/src/f${String(i).padStart(2, '0')}.ts`]);
    r.clock.set(T0 + 2000);
    r.checkpoints.add(P, 'after', 'agent');
    const got = Timeline.parse(await (await r.send('GET', `/projects/${P}/preview/timeline`)).json());
    expect(got.items.map((i) => i.checkpoint.label)).toEqual(['before', 'after']);
    const after = got.items[1];
    expect(after?.filesTotal).toBe(60);
    expect(after?.files).toHaveLength(50);
    expect(after?.files[0]).toBe('src/f59.ts');
    expect(after?.files[49]).toBe('src/f10.ts');
    expect(got.items[0]).toMatchObject({ files: [], filesTotal: 0 });
  });
});
