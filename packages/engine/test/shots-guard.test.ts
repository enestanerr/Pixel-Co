// group: GUV-ONIZLEME
// The guards of the shots side (docs/14 §4, docs/20 §4, decision 0030 items 11, 12 and 17): the shot
// routes need the token and refuse a request from the previewed app's origin; a shot is served only by
// a name of `SHOT_NAME` that its own checkpoint lists, so `..`, encoded traversal, other names, a file
// planted in the folder and another project's checkpoint are refused. The headless browser goes to the
// preview origin only: the route filter lets nothing else through (another port of 127.0.0.1,
// `localhost`, other schemes and hosts), and the system browser is wired to it, never loaded when no
// browser is installed. A stand-in for Playwright records what the browser was asked; no browser runs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type Checkpoint, CheckpointShots, FixedClock, SeqSource, SHOT_NAME } from '@seyir/core';
import type { BrowserType } from 'playwright-core';
import { afterAll, describe, expect, it } from 'vitest';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import {
  allowRequest,
  BROWSER_ARGS,
  type Capture,
  FakeBrowser,
  installedChannels,
  isPagePath,
  pageUrl,
  previewOrigin,
  type ShootPlan,
  SystemBrowser,
} from '../src/preview/browser.ts';
import { SHOT_SIZES, ShotsBook } from '../src/preview/shots.ts';
import { fakePng, pngSize } from '../src/preview/shots-png.ts';
import type { PreviewTarget } from '../src/preview/target.ts';
import { timeline } from '../src/preview/timeline.ts';
import { createApp } from '../src/server/app.ts';
import { projectId } from '../src/sessions/project.ts';
import { MemoryStore } from '../src/store/memory-store.ts';
import { CheckpointBook } from '../src/tasks/index.ts';

const T0 = 1_795_176_000_000;
const PORT = 47332;
const TOKEN = 'd'.repeat(43);
const P = projectId('/work/shop', 'linux');
const P2 = projectId('/work/blog', 'linux');
const ORIGIN = 'http://127.0.0.1:5173';

const homes: string[] = [];
afterAll(() => {
  for (const dir of homes.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function rig() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-guard-'));
  homes.push(home);
  const clock = new FixedClock(T0);
  const store = new MemoryStore();
  store.upsertProject({ id: P, root: '/work/shop', name: 'shop', firstSeen: T0, lastSeen: T0 });
  store.upsertProject({ id: P2, root: '/work/blog', name: 'blog', firstSeen: T0, lastSeen: T0 });
  const targets = new Map<string, PreviewTarget>();
  const browser = new FakeBrowser({ bytes: 90 });
  const shots = new ShotsBook({ home, store, browser, targets: { target: (id) => targets.get(id) } });
  const checkpoints = new CheckpointBook({ store, clock, ids: new SeqSource('C') });
  checkpoints.subscribe((row) => shots.taken(row));
  const plans = {
    report: (id: string) => ({ projectId: id, forecast: { ok: false as const, reason: 'no-plan' as const }, at: T0 }),
  };
  const app = createApp({
    token: TOKEN,
    port: () => PORT,
    pipeline: new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: () => {} }),
    shots: { store, checkpoints, shots, timeline: (id) => timeline({ store, plans, shots }, id) },
  });
  /** A request as a browser on the engine's own page would send it; `headers` replace or (undefined) drop. */
  const send = (method: string, url: string, headers: Record<string, string | undefined> = {}, body?: string) => {
    const h: Record<string, string> = { host: `127.0.0.1:${PORT}`, authorization: `Bearer ${TOKEN}` };
    if (body !== undefined) h['content-type'] = 'application/json';
    for (const [k, v] of Object.entries(headers)) {
      if (v === undefined) delete h[k];
      else h[k] = v;
    }
    return Promise.resolve(
      app.fetch(
        new Request(`http://127.0.0.1:${PORT}/api/v1${url}`, {
          method,
          headers: h,
          ...(body === undefined ? {} : { body }),
        }),
      ),
    );
  };
  return { home, store, browser, targets, shots, checkpoints, send };
}

describe('[GUV-ONIZLEME] the shot routes', () => {
  it('need the token, and refuse a request from the previewed app or another site', async () => {
    const r = rig();
    r.targets.set(P, { origin: ORIGIN, src: `${ORIGIN}/`, paths: ['/'] });
    const cp = r.checkpoints.add(P, 'shot', 'agent');
    await r.shots.idle();
    const routes: Array<[string, string, string | undefined]> = [
      ['POST', `/projects/${P}/checkpoints`, '{}'],
      ['GET', `/projects/${P}/checkpoints/${cp.id}/shots`, undefined],
      ['GET', `/projects/${P}/checkpoints/${cp.id}/shots/root-390.png`, undefined],
      ['GET', `/projects/${P}/preview/timeline`, undefined],
    ];
    for (const [method, url, body] of routes) {
      expect((await r.send(method, url, { authorization: undefined }, body)).status).toBe(401);
      expect((await r.send(method, url, { authorization: `Bearer ${'x'.repeat(43)}` }, body)).status).toBe(401);
      // The frame's origin is not the engine's: its requests are refused before the token is looked at.
      expect((await r.send(method, url, { origin: ORIGIN }, body)).status).toBe(403);
      expect((await r.send(method, url, { origin: 'https://example.com' }, body)).status).toBe(403);
      expect((await r.send(method, url, { host: 'example.com' }, body)).status).toBe(403);
    }
    // With the token, the same image is served, as an image that is never sniffed.
    const ok = await r.send('GET', `/projects/${P}/checkpoints/${cp.id}/shots/root-390.png`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('image/png');
    expect(ok.headers.get('x-content-type-options')).toBe('nosniff');
    expect(ok.headers.get('access-control-allow-origin')).toBeNull();
    expect((await ok.arrayBuffer()).byteLength).toBe(90);
    // No checkpoint was taken by the refused requests.
    expect(r.store.checkpoints(P)).toHaveLength(1);
  });

  it('serve a shot only by a listed name of its own checkpoint: traversal, other names and planted files are refused', async () => {
    const r = rig();
    r.targets.set(P, { origin: ORIGIN, src: `${ORIGIN}/`, paths: ['/'] });
    const cp = r.checkpoints.add(P, 'shot', 'agent');
    const other: Checkpoint = r.checkpoints.add(P2, 'other project', 'agent');
    await r.shots.idle();
    const dir = path.join(r.home, 'shots', P, cp.id);
    // A file someone put in the folder with a name of the pattern, but not one the checkpoint lists.
    fs.writeFileSync(path.join(dir, 'about-390.png'), fakePng(390, 844, 90));
    fs.writeFileSync(path.join(r.home, 'shots', P, 'secret.txt'), 'not a shot');
    const base = `/projects/${P}/checkpoints/${cp.id}/shots`;
    const refused = [
      `${base}/..`,
      `${base}/../../${other.id}/shots/root-390.png`,
      `${base}/..%2F..%2Fsecret.txt`,
      `${base}/%2e%2e%2f%2e%2e%2fsecret.txt`,
      `${base}/..%5C..%5Csecret.txt`,
      `${base}/state.json`,
      `${base}/ROOT-390.png`,
      `${base}/root-391.png`,
      `${base}/root-390.png.txt`,
      `${base}/root-390.png%00`,
      `${base}/.root-390.png`,
      `${base}/about-390.png`,
      `${base}/root%2D390.png%2F..%2Fstate.json`,
      `/projects/${P}/checkpoints/..%2F${cp.id}/shots/root-390.png`,
      `/projects/${P}/checkpoints/${other.id}/shots/root-390.png`,
      `/projects/${P2}/checkpoints/${cp.id}/shots/root-390.png`,
      `/projects/${P2}/checkpoints/${cp.id}/shots`,
      `/projects/unknown/checkpoints/${cp.id}/shots/root-390.png`,
    ];
    for (const url of refused) {
      const res = await r.send('GET', url);
      expect([url, res.status]).toEqual([url, 404]);
      expect(res.headers.get('content-type')).not.toBe('image/png');
    }
    // The checkpoint's own list holds only what was shot.
    const listed = CheckpointShots.parse(await (await r.send('GET', `${base}`)).json());
    expect(listed.items.map((i) => i.name)).toEqual(['root-390.png', 'root-820.png', 'root-1280.png']);
    for (const name of listed.items.map((i) => i.name)) expect(name).toMatch(SHOT_NAME);
    expect(r.shots.file(P, cp.id, 'about-390.png')).toBeUndefined();
    expect(r.shots.file(P, '..', 'root-390.png')).toBeUndefined();
    expect(r.shots.file('..', cp.id, 'root-390.png')).toBeUndefined();
  });

  it('do not shoot a target that is not on 127.0.0.1, or whose first address leaves its origin', async () => {
    const r = rig();
    const bad: PreviewTarget[] = [
      { origin: 'http://localhost:5173', src: 'http://localhost:5173/', paths: ['/'] },
      { origin: 'http://192.168.1.10:5173', src: 'http://192.168.1.10:5173/', paths: ['/'] },
      { origin: 'https://127.0.0.1:5173', src: 'https://127.0.0.1:5173/', paths: ['/'] },
      { origin: ORIGIN, src: 'http://example.com/', paths: ['/'] },
      { origin: ORIGIN, src: 'http://127.0.0.1:3000/', paths: ['/'] },
      { origin: ORIGIN, src: 'data:text/html,hello', paths: ['/'] },
    ];
    for (const t of bad) {
      r.targets.set(P, t);
      const cp = r.checkpoints.add(P, 'bad target', 'agent');
      expect(r.shots.state(P, cp.id)).toEqual({ state: 'none', items: [], note: { key: 'shots.none.noServer' } });
    }
    expect(r.browser.plans).toHaveLength(0);
    // Paths that would leave the origin are never asked for.
    r.targets.set(P, { origin: ORIGIN, src: `${ORIGIN}/`, paths: ['//example.com/x', 'http://example.com/', '/ok'] });
    r.checkpoints.add(P, 'good target', 'agent');
    await r.shots.idle();
    expect(r.browser.plans[0]?.pages.map((p) => p.path)).toEqual(['/', '/ok']);
  });
});

describe('[GUV-ONIZLEME] the route filter: only the preview origin', () => {
  it('lets the origin through, its socket and its own blobs, and nothing else', () => {
    const allowed = [
      `${ORIGIN}/`,
      `${ORIGIN}/src/main.ts?t=1`,
      `${ORIGIN}/@vite/client`,
      `http://user:pw@127.0.0.1:5173/x`,
      'ws://127.0.0.1:5173/?token=abc',
      'blob:http://127.0.0.1:5173/0b6f7c9e-1d2a-4f3b-9c8d-123456789abc',
    ];
    for (const url of allowed) expect([url, allowRequest(url, ORIGIN)]).toEqual([url, true]);
    const refused = [
      'http://127.0.0.1:5174/',
      'http://127.0.0.1:3000/api/users',
      'http://127.0.0.1/',
      'http://localhost:5173/',
      'http://LOCALHOST:5173/',
      'https://127.0.0.1:5173/',
      'http://[::1]:5173/',
      'http://127.0.0.2:5173/',
      'http://0.0.0.0:5173/',
      'http://127.0.0.1.nip.io:5173/',
      'http://example.com/',
      'https://fonts.googleapis.com/css2?family=Inter',
      'https://www.google-analytics.com/collect',
      'ws://localhost:5173/',
      'ws://127.0.0.1:5174/',
      'ws://ws-user:x@127.0.0.1:5173/',
      'wss://127.0.0.1:5173/',
      'wss://example.com/socket',
      'ws://example.com/socket',
      'data:text/html,<script>fetch("http://example.com")</script>',
      'data:image/png;base64,iVBORw0KGgo=',
      'blob:https://example.com/0b6f7c9e',
      'blob:null/0b6f7c9e',
      'file:///C:/Windows/win.ini',
      'javascript:alert(1)',
      'ftp://127.0.0.1:5173/',
      'chrome://settings',
      'about:blank',
      'not a url',
      '',
    ];
    for (const url of refused) expect([url, allowRequest(url, ORIGIN)]).toEqual([url, false]);
  });

  it('takes only http://127.0.0.1:<port> as an origin, and keeps pages on it', () => {
    expect(previewOrigin(ORIGIN)).toBe(ORIGIN);
    expect(previewOrigin('http://127.0.0.1:80')).toBe('http://127.0.0.1');
    for (const o of [
      'http://localhost:5173',
      'https://127.0.0.1:5173',
      'http://127.0.0.1:5173/',
      'http://127.0.0.1',
      'http://127.0.0.1:0',
      'http://127.0.0.1:65536',
      'http://127.0.0.1:5173@example.com',
      'ws://127.0.0.1:5173',
    ])
      expect([o, previewOrigin(o)]).toEqual([o, undefined]);
    // A target of another origin lets nothing through.
    expect(allowRequest('http://localhost:5173/', 'http://localhost:5173')).toBe(false);
    expect(pageUrl(ORIGIN, '/about')).toBe(`${ORIGIN}/about`);
    expect(pageUrl(ORIGIN, '/a/../../b?x=1')).toBe(`${ORIGIN}/b?x=1`);
    for (const p of [
      '//example.com/x',
      'http://example.com/',
      '/\\example.com',
      'about',
      '/a#b',
      '/a\u0000b',
      '/a\u007fb',
    ])
      expect([p, pageUrl(ORIGIN, p), isPagePath(p)]).toEqual([p, undefined, false]);
  });

  it('takes http://[::1]:<port> too, for a server on the IPv6 loopback only, and keeps it exact', () => {
    const v6 = 'http://[::1]:5173';
    expect(previewOrigin(v6)).toBe(v6);
    for (const o of [
      'http://[::1]',
      'http://[::1]:0',
      'https://[::1]:5173',
      'http://[0:0:0:0:0:0:0:1]:5173',
      'http://[::]:5173',
    ])
      expect([o, previewOrigin(o)]).toEqual([o, undefined]);
    for (const url of [`${v6}/`, `${v6}/src/main.ts`, 'ws://[::1]:5173/', `blob:${v6}/0b6f7c9e`])
      expect([url, allowRequest(url, v6)]).toEqual([url, true]);
    for (const url of [`${ORIGIN}/`, 'http://localhost:5173/', 'http://[::1]:5174/', 'ws://127.0.0.1:5173/'])
      expect([url, allowRequest(url, v6)]).toEqual([url, false]);
    expect(pageUrl(v6, '/about')).toBe(`${v6}/about`);
  });
});

// --- the system browser, with a stand-in for Playwright -------------------------------------------

interface Seen {
  launches: Array<Record<string, unknown>>;
  contexts: Array<Record<string, unknown>>;
  gotos: string[];
  viewports: Array<{ width: number; height: number }>;
  continued: string[];
  aborted: Array<[string, string | undefined]>;
  sockets: Array<[string, 'server' | 'closed']>;
  shots: Array<Record<string, unknown>>;
  popupsClosed: number;
  closed: number;
}

/** What a page asks for once it opens: its own files, then everything a real app might reach for. */
const PAGE_REQUESTS = [
  `${ORIGIN}/src/main.ts`,
  'https://fonts.googleapis.com/css2?family=Inter',
  'http://127.0.0.1:3000/api/secret',
  'http://localhost:5173/src/main.ts',
  'data:image/png;base64,iVBORw0KGgo=',
];
const PAGE_SOCKETS = ['ws://127.0.0.1:5173/', 'ws://localhost:5173/', 'wss://example.com/live', 'ws://127.0.0.1:5174/'];

function standIn(failChannels: string[] = []) {
  const seen: Seen = {
    launches: [],
    contexts: [],
    gotos: [],
    viewports: [],
    continued: [],
    aborted: [],
    sockets: [],
    shots: [],
    popupsClosed: 0,
    closed: 0,
  };
  type Handler = (route: unknown, request: unknown) => unknown;
  type WsHandler = (ws: unknown) => unknown;
  let onRoute: Handler | undefined;
  let onSocket: WsHandler | undefined;
  let onPage: ((p: unknown) => void) | undefined;
  let size = { width: 0, height: 0 };
  const page = {
    setDefaultTimeout: () => {},
    goto: async (url: string) => {
      seen.gotos.push(url);
      for (const u of [url, ...PAGE_REQUESTS]) {
        await onRoute?.(
          {
            request: () => ({ url: () => u }),
            continue: async () => {
              seen.continued.push(u);
            },
            abort: async (code?: string) => {
              seen.aborted.push([u, code]);
            },
          },
          {},
        );
      }
      for (const u of PAGE_SOCKETS)
        await onSocket?.({
          url: () => u,
          connectToServer: () => {
            seen.sockets.push([u, 'server']);
            return {};
          },
          close: async () => {
            seen.sockets.push([u, 'closed']);
          },
        });
      // The page opens a window of its own.
      onPage?.({
        close: async () => {
          seen.popupsClosed += 1;
        },
      });
      return null;
    },
    waitForLoadState: async () => {},
    setViewportSize: async (s: { width: number; height: number }) => {
      size = s;
      seen.viewports.push(s);
    },
    screenshot: async (o: Record<string, unknown>) => {
      seen.shots.push(o);
      return Buffer.from(fakePng(size.width, size.height, 80));
    },
  };
  const context = {
    route: async (_match: unknown, handler: Handler) => {
      onRoute = handler;
    },
    routeWebSocket: async (_match: unknown, handler: WsHandler) => {
      onSocket = handler;
    },
    newPage: async () => page,
    on: (_event: string, fn: (p: unknown) => void) => {
      onPage = fn;
    },
  };
  const browser = {
    newContext: async (o: Record<string, unknown> & { viewport: { width: number; height: number } }) => {
      seen.contexts.push(o);
      size = o.viewport;
      return context;
    },
    close: async () => {
      seen.closed += 1;
    },
  };
  const chromium = {
    launch: async (o: Record<string, unknown>) => {
      seen.launches.push(o);
      if (failChannels.includes(String(o.channel))) throw new Error('Chromium distribution is not found');
      return browser;
    },
  };
  let loads = 0;
  const load = async () => {
    loads += 1;
    return { chromium: chromium as unknown as BrowserType };
  };
  return { seen, load, loads: () => loads };
}

function plan(signal: AbortSignal, src = `${ORIGIN}/?k=1`): ShootPlan {
  return {
    origin: ORIGIN,
    src,
    pages: [
      { path: '/', slug: 'root' },
      { path: '/about', slug: 'about' },
    ],
    sizes: SHOT_SIZES,
    signal,
  };
}

describe('[GUV-ONIZLEME] the system browser', () => {
  it('finds Edge, then Chrome, where Playwright looks, by the file system only', () => {
    const env = {
      LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local',
      ProgramFiles: 'C:\\Program Files',
      'ProgramFiles(x86)': 'C:\\Program Files (x86)',
      HOMEDRIVE: 'C:',
    };
    const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
    const chrome = 'C:\\Users\\u\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe';
    expect(installedChannels(env, 'win32', (f) => f === edge)).toEqual(['msedge']);
    expect(installedChannels(env, 'win32', (f) => f === chrome)).toEqual(['chrome']);
    expect(installedChannels(env, 'win32', (f) => f === edge || f === chrome)).toEqual(['msedge', 'chrome']);
    expect(installedChannels(env, 'win32', () => false)).toEqual([]);
    expect(installedChannels({}, 'linux', (f) => f === '/opt/google/chrome/chrome')).toEqual(['chrome']);
    expect(
      installedChannels({}, 'darwin', (f) => f === '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'),
    ).toEqual(['msedge']);
    expect(installedChannels({}, 'freebsd', () => true)).toEqual([]);
  });

  it('without a browser installed: none found, Playwright never loaded, nothing downloaded', async () => {
    const pw = standIn();
    const browser = new SystemBrowser({ env: {}, platform: 'linux', exists: () => false, load: pw.load });
    expect(browser.found()).toBe(false);
    const kept: Capture[] = [];
    expect(await browser.shoot(plan(new AbortController().signal), async (c) => void kept.push(c))).toEqual({
      ok: false,
      why: 'no-browser',
    });
    expect(pw.loads()).toBe(0);
    expect(kept).toHaveLength(0);
  });

  it('headless, Edge first; every request and socket outside the origin is cut; the window it opens is closed', async () => {
    const pw = standIn(['msedge']);
    const browser = new SystemBrowser({ env: {}, platform: 'linux', exists: () => true, load: pw.load });
    const kept: Capture[] = [];
    const outcome = await browser.shoot(plan(new AbortController().signal), async (c) => void kept.push(c));
    expect(outcome).toEqual({ ok: true, failed: 0 });
    expect(pw.loads()).toBe(1);
    // Edge is not there in this stand-in: Chrome next, both headless with the network cut by flags.
    expect(pw.seen.launches.map((l) => l.channel)).toEqual(['msedge', 'chrome']);
    for (const l of pw.seen.launches) {
      expect(l).toMatchObject({ headless: true, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false });
      expect(l.args).toEqual([...BROWSER_ARGS]);
    }
    expect(BROWSER_ARGS).toContain(
      '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE ::1 , EXCLUDE [::1]',
    );
    expect(pw.seen.contexts).toEqual([
      { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block', acceptDownloads: false },
    ]);
    // The first address first (it carries the file server's key), then each page at each width.
    expect(pw.seen.gotos).toEqual([`${ORIGIN}/?k=1`, ...[1, 2, 3].flatMap(() => [`${ORIGIN}/`, `${ORIGIN}/about`])]);
    expect(pw.seen.viewports).toEqual([
      { width: 390, height: 844 },
      { width: 820, height: 1180 },
      { width: 1280, height: 800 },
    ]);
    const external = PAGE_REQUESTS.filter((u) => !u.startsWith(`${ORIGIN}/`));
    expect(new Set(pw.seen.continued)).toEqual(
      new Set([`${ORIGIN}/?k=1`, `${ORIGIN}/`, `${ORIGIN}/about`, `${ORIGIN}/src/main.ts`]),
    );
    expect(new Set(pw.seen.aborted.map(([u]) => u))).toEqual(new Set(external));
    expect(new Set(pw.seen.aborted.map(([, code]) => code))).toEqual(new Set(['blockedbyclient']));
    expect(new Set(pw.seen.sockets.filter(([, how]) => how === 'server').map(([u]) => u))).toEqual(
      new Set(['ws://127.0.0.1:5173/']),
    );
    expect(new Set(pw.seen.sockets.filter(([, how]) => how === 'closed').map(([u]) => u))).toEqual(
      new Set(['ws://localhost:5173/', 'wss://example.com/live', 'ws://127.0.0.1:5174/']),
    );
    expect(pw.seen.popupsClosed).toBe(7);
    // The first screen of each width, at one pixel per CSS pixel, with a time limit.
    expect(pw.seen.shots).toHaveLength(6);
    for (const o of pw.seen.shots)
      expect(o).toMatchObject({ type: 'png', animations: 'disabled', caret: 'hide', scale: 'css', timeout: 10_000 });
    expect(kept.map((c) => [c.page.slug, c.width, pngSize(c.png)?.height])).toEqual([
      ['root', 390, 844],
      ['about', 390, 844],
      ['root', 820, 1180],
      ['about', 820, 1180],
      ['root', 1280, 800],
      ['about', 1280, 800],
    ]);
    expect(pw.seen.closed).toBeGreaterThanOrEqual(1);
  });

  it('shoots a target on [::1]: its pages on that origin, everything else cut', async () => {
    const pw = standIn();
    const browser = new SystemBrowser({ env: {}, platform: 'linux', exists: () => true, load: pw.load });
    const v6 = 'http://[::1]:5173';
    const outcome = await browser.shoot(
      { ...plan(new AbortController().signal, `${v6}/?k=1`), origin: v6 },
      async () => {},
    );
    expect(outcome).toEqual({ ok: true, failed: 0 });
    expect(pw.seen.gotos).toEqual([`${v6}/?k=1`, ...[1, 2, 3].flatMap(() => [`${v6}/`, `${v6}/about`])]);
    expect(new Set(pw.seen.continued)).toEqual(new Set([`${v6}/?k=1`, `${v6}/`, `${v6}/about`]));
    // The page's own requests went to 127.0.0.1, another origin than the target's: all cut.
    expect(new Set(pw.seen.aborted.map(([u]) => u))).toEqual(new Set(PAGE_REQUESTS));
    expect(pw.seen.sockets.filter(([, how]) => how === 'server')).toEqual([]);
    expect(pw.seen.shots).toHaveLength(6);
  });

  it('a first address off the origin is not opened; the signal ends the shoot and closes the browser', async () => {
    const pw = standIn();
    const browser = new SystemBrowser({ env: {}, platform: 'linux', exists: () => true, load: pw.load });
    for (const src of ['http://example.com/', 'http://127.0.0.1:3000/', 'data:text/html,x']) {
      expect(await browser.shoot(plan(new AbortController().signal, src), async () => {})).toEqual({
        ok: false,
        why: 'launch',
      });
    }
    expect(pw.loads()).toBe(0);
    const ctrl = new AbortController();
    const outcome = await browser.shoot(plan(ctrl.signal), async () => ctrl.abort());
    expect(outcome).toEqual({ ok: false, why: 'aborted' });
    expect(pw.seen.shots).toHaveLength(1);
    expect(pw.seen.closed).toBeGreaterThanOrEqual(1);
  });
});
