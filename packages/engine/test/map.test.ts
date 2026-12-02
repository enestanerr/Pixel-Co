// group: ENT-DIZIN, ENT-API, GUV-YOL, GUV-SIR, GUV-YEREL
// The map service and its routes (docs/10 §9, docs/18 §4) over real folders in the system temp
// folder: what the service stores and sends as files change, what each route answers (checked
// against the shared schemas), which paths the file route refuses, and that an environment value
// reaches no answer and no stored byte. Expected values are worked out by hand from the files written.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  EnvLens,
  FileSlice,
  FixedClock,
  LENS_IDS,
  LibrariesLens,
  MapImpact,
  MapSummary,
  NodeDetail,
  NodePage,
  Problem,
  ScanAccepted,
  SECURITY_AREA_IDS,
  SecurityLens,
  SeqSource,
} from '@seyir/core';
import { type Analyzer, inThreadAnalyzer } from '@seyir/mapper';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanRel, type MapEvent, MapService, type MapServiceOptions } from '../src/map/service.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { createApp } from '../src/server/app.ts';
import { SqliteStore } from '../src/store/index.ts';
import type { Timers } from '../src/timers.ts';

// 2026-11-20T12:00:00Z
const T0 = 1_795_176_000_000;
const PORT = 47319;
const TOKEN = 'm'.repeat(43);
const P = 'p-shop';

const SHOP: Record<string, string> = {
  'package.json': '{ "name": "shop", "dependencies": { "express": "^4.21.0" } }\n',
  'src/server.js':
    "const express = require('express');\nconst routes = require('./routes');\nconst port = process.env.PORT ?? 3000;\n",
  'src/routes.js': 'module.exports = {};\n',
};

const made: string[] = [];
const links: string[] = [];
const open: Array<{ maps: MapService; store: SqliteStore }> = [];

function folder(files: Record<string, string | Uint8Array>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mapsvc-'));
  made.push(root);
  for (const [rel, body] of Object.entries(files)) put(root, rel, body);
  return root;
}

function put(root: string, rel: string, body: string | Uint8Array): void {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, body);
}

/** A folder link that needs no rights on Windows (a junction), a plain link elsewhere. */
function linkDir(target: string, link: string): void {
  fs.symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
  links.push(link);
}

afterAll(async () => {
  for (const o of open.splice(0)) {
    await o.maps.close();
    o.store.close();
  }
  // Links go first, on their own: removing a tree must never reach into a link's target.
  for (const l of links.splice(0)) {
    try {
      fs.unlinkSync(l);
    } catch {
      fs.rmSync(l, { force: true });
    }
  }
  for (const root of made.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

/** The analyzer of these tests, counting the files it was asked to read. */
function counting(): Analyzer & { asked: string[] } {
  const inner = inThreadAnalyzer();
  const asked: string[] = [];
  return {
    asked,
    context: (ctx) => inner.context(ctx),
    analyze: (ctx, input) => {
      asked.push(input.rel);
      return inner.analyze(ctx, input);
    },
    close: () => inner.close(),
  };
}

function storeFor(root: string, file = ':memory:'): SqliteStore {
  const store = SqliteStore.open(file, { clock: new FixedClock(T0) });
  store.upsertProject({ id: P, root, name: 'shop', firstSeen: T0, lastSeen: T0 });
  return store;
}

function service(store: SqliteStore, extra: Partial<MapServiceOptions> = {}) {
  const analyzer = counting();
  const maps = new MapService({ store, clock: new FixedClock(T0), analyzer, ...extra });
  return { maps, analyzer };
}

/** The first event the test accepts; fails after `ms`. */
function next(maps: MapService, test: (e: MapEvent) => boolean, ms = 15_000): Promise<MapEvent> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off();
      reject(new Error('no such event'));
    }, ms);
    const off = maps.subscribe((e) => {
      if (!test(e)) return;
      clearTimeout(timer);
      off();
      resolve(e);
    });
  });
}

const filesOf = (maps: MapService): Array<string | undefined> =>
  (maps.current(P)?.nodes ?? []).filter((n) => n.kind === 'file').map((n) => n.path);

describe('[ENT-DIZIN] the map service', () => {
  it('keeps the map and the file index; the next run starts from them and reads only the changed file', async () => {
    const root = folder(SHOP);
    const store = storeFor(root);
    const first = service(store);
    expect(first.maps.summary(P)).toEqual({ projectId: P });
    expect(first.maps.scan(P)).toBe('started');
    expect(first.maps.summary(P)?.scanning).toBeDefined();
    await first.maps.idle(P);
    const map = first.maps.current(P);
    expect(filesOf(first.maps)).toEqual(['package.json', 'src/routes.js', 'src/server.js']);
    expect(map?.edges).toContainEqual(
      expect.objectContaining({ from: 'file:src/server.js', to: 'file:src/routes.js', kind: 'imports' }),
    );
    expect(first.analyzer.asked).toEqual(expect.arrayContaining(['src/routes.js', 'src/server.js']));
    expect(store.latestMap(P)).toEqual(map);
    expect(store.fileIndex(P).map((r) => r.path)).toEqual(['package.json', 'src/routes.js', 'src/server.js']);
    await first.maps.close();

    put(root, 'src/routes.js', "module.exports = { home: '/' };\n");
    const second = service(store);
    // The stored map is served before this run has scanned.
    expect(second.maps.summary(P)?.map?.generatedAt).toBe(map?.generatedAt);
    second.maps.scan(P);
    await second.maps.idle(P);
    expect(second.analyzer.asked).toEqual(['src/routes.js']);
    expect(store.latestMap(P)).toEqual(second.maps.current(P));
    await second.maps.close();
    store.close();
  });

  it('follows the folder through the watcher: an added and a removed file reach the map, the index and the listeners', async () => {
    const root = folder(SHOP);
    const store = storeFor(root);
    const { maps } = service(store, { watch: true, batchMs: 30 });
    const events: MapEvent[] = [];
    maps.subscribe((e) => events.push(e));
    maps.scan(P);
    await maps.idle(P);
    // The first scan reports progress, then the whole map as added.
    expect(events.some((e) => e.type === 'scan.progress')).toBe(true);
    const first = events.find((e) => e.type === 'map.changed');
    expect(first?.type === 'map.changed' ? first.diff.added : []).toContain('file:src/server.js');

    const added = next(maps, (e) => e.type === 'map.changed' && e.diff.added.includes('file:src/extra.js'));
    put(root, 'src/extra.js', "const routes = require('./routes');\n");
    await added;
    await maps.idle(P);
    expect(maps.current(P)?.edges).toContainEqual(
      expect.objectContaining({ from: 'file:src/extra.js', to: 'file:src/routes.js' }),
    );
    expect(store.fileIndex(P).map((r) => r.path)).toContain('src/extra.js');

    const removed = next(maps, (e) => e.type === 'map.changed' && e.diff.removed.includes('file:src/extra.js'));
    fs.rmSync(path.join(root, 'src', 'extra.js'));
    await removed;
    await maps.idle(P);
    expect(store.fileIndex(P).map((r) => r.path)).not.toContain('src/extra.js');
    await maps.close();
    // An update's map is written on close, even inside the write interval.
    expect(store.latestMap(P)).toEqual(maps.current(P));
    store.close();
  }, 30_000);

  it('a summary read in answer to the new map no longer says "scanning" while the watcher still starts', async () => {
    const root = folder(SHOP);
    const store = storeFor(root);
    const { maps } = service(store, { watch: true, batchMs: 30 });
    const answered: Array<{ type: string; summary: MapSummary | undefined }> = [];
    maps.subscribe((e) => {
      if (e.type !== 'scan.progress') answered.push({ type: e.type, summary: maps.summary(P) });
    });
    maps.scan(P);
    expect(maps.summary(P)?.scanning).toEqual({ scanned: 0, total: 0 });
    await maps.idle(P);
    expect(answered.map((a) => a.type)).toEqual(['map.changed']);
    expect(answered[0]?.summary?.scanning).toBeUndefined();
    expect(answered[0]?.summary?.map?.stats.files).toBe(3);
    await maps.close();
    store.close();
  }, 30_000);

  it('reads a burst at the files-per-second limit, a backlog past the bulk limit as a full scan', async () => {
    const root = folder(SHOP);
    const store = storeFor(root);
    const analyzer = counting();
    const waits: Array<{ ms: number; asked: number }> = [];
    // Every wait is recorded and run at once: the test sees the pauses without sitting through them.
    const timers: Timers = {
      set: (run, ms) => {
        waits.push({ ms, asked: analyzer.asked.length });
        setImmediate(run);
        return 0;
      },
      clear: () => {},
    };
    const maps = new MapService({
      store,
      clock: new FixedClock(T0),
      analyzer,
      timers,
      filesPerSecond: 2,
      bulkChanges: 5,
    });
    const events: MapEvent[] = [];
    maps.subscribe((e) => events.push(e));
    maps.scan(P);
    await maps.idle(P);

    for (const n of [1, 2, 3, 4, 5]) put(root, `src/f${n}.js`, `module.exports = ${n};\n`);
    const base = analyzer.asked.length;
    waits.length = 0;
    events.length = 0;
    maps.changes(
      P,
      [1, 2, 3, 4, 5].map((n) => ({ kind: 'add' as const, rel: `src/f${n}.js` })),
    );
    await maps.idle(P);
    // Five files at two a second: batches of 2, 2 and 1, a second's pause after each of the first two.
    expect(analyzer.asked.slice(base)).toEqual(['src/f1.js', 'src/f2.js', 'src/f3.js', 'src/f4.js', 'src/f5.js']);
    expect(waits.filter((w) => w.ms <= 1000)).toEqual([
      { ms: 1000, asked: base + 2 },
      { ms: 1000, asked: base + 4 },
    ]);
    expect(events.some((e) => e.type === 'scan.progress')).toBe(false);
    expect(filesOf(maps)).toContain('src/f5.js');

    // Six changes are more than five: the folder is read again as a whole.
    put(root, 'src/f6.js', 'module.exports = 6;\n');
    events.length = 0;
    maps.changes(
      P,
      [1, 2, 3, 4, 5, 6].map((n) => ({ kind: 'change' as const, rel: `src/f${n}.js` })),
    );
    await maps.idle(P);
    expect(events.some((e) => e.type === 'scan.progress')).toBe(true);
    expect(filesOf(maps)).toContain('src/f6.js');

    // A manifest change is a full scan too, whatever the count.
    events.length = 0;
    maps.changes(P, [{ kind: 'change', rel: 'package.json' }]);
    await maps.idle(P);
    expect(events.some((e) => e.type === 'scan.progress')).toBe(true);
    await maps.close();
    store.close();
  });

  it('a folder that went away fails the scan, said once to the listeners; the old map stands', async () => {
    const root = folder(SHOP);
    const store = storeFor(root);
    const { maps } = service(store);
    maps.scan(P);
    await maps.idle(P);
    const before = maps.current(P);
    const gone = `${root}-gone`;
    fs.renameSync(root, gone);
    made.push(gone);
    const events: MapEvent[] = [];
    // What a client reads in answer to the message: failed, and no longer scanning.
    const answered: Array<MapSummary | undefined> = [];
    maps.subscribe((e) => {
      events.push(e);
      answered.push(maps.summary(P));
    });
    maps.scan(P);
    await maps.idle(P);
    expect(events).toEqual([{ type: 'scan.failed', projectId: P }]);
    expect(answered[0]?.failed).toBe(true);
    expect(answered[0]?.scanning).toBeUndefined();
    expect(maps.summary(P)).toMatchObject({ projectId: P, failed: true });
    expect(maps.current(P)).toBe(before);
    fs.renameSync(gone, root);
    maps.scan(P);
    await maps.idle(P);
    expect(maps.summary(P)?.failed).toBeUndefined();
    await maps.close();
    store.close();
  });

  it('a project the store does not know has no map and starts no scan', async () => {
    const store = storeFor(folder(SHOP));
    const { maps } = service(store);
    expect(maps.summary('nope')).toBeUndefined();
    expect(maps.scan('nope')).toBeUndefined();
    expect(await maps.file('nope', 'src/server.js')).toBeUndefined();
    await maps.close();
    store.close();
  });
});

interface Rig {
  root: string;
  store: SqliteStore;
  maps: MapService;
  get: (url: string, headers?: Record<string, string | undefined>) => Promise<Response>;
  post: (url: string, headers?: Record<string, string | undefined>) => Promise<Response>;
}

async function rig(
  files: Record<string, string | Uint8Array>,
  opts: { scan?: boolean; dbFile?: string; prepare?: (root: string) => void } = {},
): Promise<Rig> {
  const root = folder(files);
  opts.prepare?.(root);
  const clock = new FixedClock(T0);
  const store = storeFor(root, opts.dbFile);
  const maps = new MapService({ store, clock, analyzer: inThreadAnalyzer() });
  open.push({ maps, store });
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: () => {} });
  const app = createApp({ token: TOKEN, port: () => PORT, pipeline, map: { store, maps } });
  const send =
    (method: string) =>
    async (url: string, headers: Record<string, string | undefined> = {}): Promise<Response> => {
      const h: Record<string, string> = { host: `127.0.0.1:${PORT}`, authorization: `Bearer ${TOKEN}` };
      for (const [k, v] of Object.entries(headers)) {
        if (v === undefined) delete h[k];
        else h[k] = v;
      }
      return app.fetch(new Request(`http://127.0.0.1:${PORT}${url}`, { method, headers: h }));
    };
  if (opts.scan !== false) {
    maps.scan(P);
    await maps.idle(P);
  }
  return { root, store, maps, get: send('GET'), post: send('POST') };
}

async function problemOf(res: Response | Promise<Response>): Promise<{ status: number } & Problem> {
  const r = await res;
  expect(r.headers.get('content-type')).toContain('application/problem+json');
  return { status: r.status, ...Problem.parse(await r.json()) };
}

const json = async (res: Response | Promise<Response>): Promise<unknown> => (await res).json();
const base = `/api/v1/projects/${P}`;

describe('[ENT-API] map routes', () => {
  let r: Rig;
  beforeAll(async () => {
    r = await rig(SHOP, { scan: false });
  });

  it('before any scan: a summary without a map, the other routes 409 map-not-ready', async () => {
    const res = await r.get(`${base}/map`);
    expect(res.status).toBe(200);
    expect(MapSummary.parse(await res.json())).toEqual({ projectId: P });
    for (const url of [
      `${base}/map/nodes`,
      `${base}/map/nodes/${encodeURIComponent('file:src/server.js')}`,
      `${base}/map/lens/libraries`,
      `${base}/map/impact?path=src/routes.js`,
      `${base}/file?path=src/server.js`,
    ]) {
      expect(await problemOf(r.get(url))).toMatchObject({ status: 409, code: 'conflict', detail: 'map-not-ready' });
    }
  });

  it('a scan is accepted with 202; the summary then carries the map', async () => {
    const res = await r.post(`${base}/scan`);
    expect(res.status).toBe(202);
    expect(ScanAccepted.parse(await res.json())).toEqual({ projectId: P, scanning: true });
    await r.maps.idle(P);
    const s = MapSummary.parse(await json(r.get(`${base}/map`)));
    // package.json, src/routes.js and src/server.js.
    expect(s.map?.stats.files).toBe(3);
    expect(s.map?.kinds.file).toBe(3);
    expect(s.scanning).toBeUndefined();
  });

  it('pages of items, by kind and by text, in id order; bad bounds are 422', async () => {
    const page = NodePage.parse(await json(r.get(`${base}/map/nodes?kind=file&limit=2`)));
    expect(page.total).toBe(3);
    expect(page.items.map((n) => n.path)).toEqual(['package.json', 'src/routes.js']);
    const rest = NodePage.parse(await json(r.get(`${base}/map/nodes?kind=file&limit=2&offset=2`)));
    expect(rest.items.map((n) => n.path)).toEqual(['src/server.js']);
    const found = NodePage.parse(await json(r.get(`${base}/map/nodes?q=ROUTES`)));
    expect(found.items.map((n) => n.id)).toEqual(['file:src/routes.js']);
    for (const [q, field] of [
      ['limit=0', 'limit'],
      ['limit=501', 'limit'],
      ['offset=-1', 'offset'],
      ['kind=folder', 'kind'],
      ['layer=nope', 'layer'],
      [`q=${'x'.repeat(201)}`, 'q'],
    ]) {
      expect(await problemOf(r.get(`${base}/map/nodes?${q}`))).toMatchObject({ status: 422, detail: field });
    }
  });

  it('one item with its edges; an id with a slash is sent encoded', async () => {
    const res = await r.get(`${base}/map/nodes/${encodeURIComponent('file:src/server.js')}`);
    expect(res.status).toBe(200);
    const d = NodeDetail.parse(await res.json());
    expect(d.node.id).toBe('file:src/server.js');
    expect(d.outgoing).toContainEqual(expect.objectContaining({ to: 'file:src/routes.js', kind: 'imports' }));
    expect(d.neighbors.map((n) => n.id)).toContain('file:src/routes.js');
    expect(await problemOf(r.get(`${base}/map/nodes/${encodeURIComponent('file:nope.js')}`))).toMatchObject({
      status: 404,
      detail: 'node',
    });
  });

  it('lenses: libraries, environment and security are drawn', async () => {
    const libs = LibrariesLens.parse(await json(r.get(`${base}/map/lens/libraries`)));
    expect(libs.items.map((l) => [l.name, l.version, l.exact, l.usedIn])).toEqual([['express', '^4.21.0', false, 1]]);
    const env = EnvLens.parse(await json(r.get(`${base}/map/lens/env`)));
    expect(env.items.map((e) => [e.name, e.usedIn, e.hasDefault])).toEqual([
      ['PORT', [{ path: 'src/server.js', line: 3 }], true],
    ]);
    expect(env.missingFromExample).toEqual(['PORT']);
    // A7: the security lens has its seven areas, in the order docs/11 §3.3 lists them.
    const security = SecurityLens.parse(await json(r.get(`${base}/map/lens/security`)));
    expect(security.areas.map((a) => a.id)).toEqual([...SECURITY_AREA_IDS]);
    expect(await problemOf(r.get(`${base}/map/lens/nope`))).toMatchObject({ status: 404, detail: 'lens' });
  });

  it('impact names the files a change reaches; a path outside or unknown is refused', async () => {
    const imp = MapImpact.parse(await json(r.get(`${base}/map/impact?path=src/routes.js`)));
    expect(imp).toMatchObject({ path: 'src/routes.js', direct: 1, indirect: 0 });
    expect(imp.steps[0]?.files).toEqual(['src/server.js']);
    expect(await problemOf(r.get(`${base}/map/impact?path=../x.js`))).toMatchObject({
      status: 403,
      code: 'outside-project',
      detail: 'path',
    });
    expect(await problemOf(r.get(`${base}/map/impact?path=nope.js`))).toMatchObject({ status: 404, detail: 'path' });
  });

  it('a file whole or by lines', async () => {
    const lines = (SHOP['src/server.js'] ?? '').split('\n').slice(0, 3);
    expect(FileSlice.parse(await json(r.get(`${base}/file?path=src/server.js`)))).toEqual({
      path: 'src/server.js',
      from: 1,
      to: 3,
      totalLines: 3,
      lines,
    });
    expect(FileSlice.parse(await json(r.get(`${base}/file?path=src/server.js&from=2&to=2`)))).toEqual({
      path: 'src/server.js',
      from: 2,
      to: 2,
      totalLines: 3,
      lines: [lines[1]],
    });
    expect(await problemOf(r.get(`${base}/file?path=src/server.js&from=0`))).toMatchObject({
      status: 422,
      detail: 'from',
    });
  });

  it('a project the store does not know is 404 on every map route', async () => {
    for (const url of [
      '/api/v1/projects/nope/map',
      '/api/v1/projects/nope/map/nodes',
      '/api/v1/projects/nope/map/nodes/x',
      '/api/v1/projects/nope/map/lens/env',
      '/api/v1/projects/nope/map/impact?path=a.js',
      '/api/v1/projects/nope/file?path=a.js',
    ]) {
      expect(await problemOf(r.get(url))).toMatchObject({ status: 404, code: 'not-found' });
    }
    expect(await problemOf(r.post('/api/v1/projects/nope/scan'))).toMatchObject({ status: 404 });
  });
});

describe('[GUV-YEREL] map routes', () => {
  let r: Rig;
  beforeAll(async () => {
    r = await rig(SHOP);
  });

  it.each([
    ['GET', `${base}/map`],
    ['GET', `${base}/map/nodes`],
    ['GET', `${base}/map/nodes/x`],
    ['GET', `${base}/map/lens/env`],
    ['GET', `${base}/map/impact?path=src/routes.js`],
    ['GET', `${base}/file?path=src/server.js`],
    ['POST', `${base}/scan`],
  ])('%s %s refuses a missing token, a foreign Host and a foreign Origin', async (method, url) => {
    const send = method === 'GET' ? r.get : r.post;
    expect(await problemOf(send(url, { authorization: undefined }))).toMatchObject({
      status: 401,
      code: 'unauthorized',
    });
    expect(await problemOf(send(url, { host: `evil.example:${PORT}` }))).toMatchObject({
      status: 403,
      code: 'forbidden-origin',
    });
    expect(await problemOf(send(url, { origin: 'http://evil.example' }))).toMatchObject({
      status: 403,
      code: 'forbidden-origin',
    });
  });
});

describe('[GUV-YOL] a requested path', () => {
  it.each([
    '',
    '..',
    '../outside.txt',
    'src/../../outside.txt',
    '/etc/passwd',
    'C:/Windows/win.ini',
    'C:\\Windows\\win.ini',
    '\\\\server\\share\\x.txt',
    '//server/share/x.txt',
    'src\\server.js',
    'src/server.js:stream',
    'src/server.js::$DATA',
    'src/server.js.',
    'src/server.js ',
    './src/server.js',
    'src//server.js',
    'src/./server.js',
    'src/',
    'a\u0000b',
  ])('%j is refused', (p) => {
    expect(cleanRel(p)).toBeUndefined();
  });

  it.each(['src/server.js', 'a b/c.ts', '.env', 'dir.with.dots/x', '%2e%2e'])('%j stands as it is', (p) => {
    expect(cleanRel(p)).toBe(p);
  });
});

describe('[GUV-YOL] the file route serves only files of the map, inside the root', () => {
  let r: Rig;
  let outside: string;
  beforeAll(async () => {
    outside = folder({ 'secret.js': 'module.exports = "outside";\n', 'util.js': 'module.exports = "outside util";\n' });
    r = await rig(
      {
        ...SHOP,
        '.env': 'GREETING=hello\n',
        'certs/server.pem': '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n',
        'logo.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]),
        'big.txt': 'a'.repeat(1024 * 1024 + 1),
        'lib/util.js': 'module.exports = 1;\n',
        'node_modules/left-pad/index.js': 'module.exports = 0;\n',
      },
      { prepare: (root) => linkDir(outside, path.join(root, 'vendor')) },
    );
  });

  const file = (p: string) => r.get(`${base}/file?path=${encodeURIComponent(p)}`);

  it.each([
    '../outside.txt',
    'src/../../outside.txt',
    '/etc/passwd',
    'C:/Windows/win.ini',
    'C:\\Windows\\win.ini',
    '\\\\server\\share\\x.txt',
    'src\\server.js',
    'src/server.js:stream',
    'src/server.js.',
    'src/server.js ',
    './src/server.js',
    'a\u0000b',
  ])('%j is outside the project', async (p) => {
    expect(await problemOf(file(p))).toMatchObject({ status: 403, code: 'outside-project', detail: 'path' });
  });

  it('an encoded traversal is decoded once and refused', async () => {
    expect(await problemOf(r.get(`${base}/file?path=%2e%2e%2f%2e%2e%2fwin.ini`))).toMatchObject({
      status: 403,
      detail: 'path',
    });
  });

  it('sensitive, binary and large files are listed, their contents are not served', async () => {
    expect(filesOf(r.maps)).toEqual(expect.arrayContaining(['.env', 'certs/server.pem', 'logo.png', 'big.txt']));
    for (const [p, reason] of [
      ['.env', 'sensitive'],
      ['certs/server.pem', 'sensitive'],
      ['logo.png', 'binary'],
      ['big.txt', 'large'],
    ] as const) {
      expect(await problemOf(file(p))).toMatchObject({ status: 403, code: 'file-hidden', detail: reason });
    }
  });

  it('files the walk leaves out or does not reach are not found, behind a folder link too', async () => {
    expect(filesOf(r.maps).some((p) => p?.startsWith('vendor/') || p?.startsWith('node_modules/'))).toBe(false);
    for (const p of ['node_modules/left-pad/index.js', 'vendor/secret.js', 'nope.js']) {
      expect(await problemOf(file(p))).toMatchObject({ status: 404, code: 'not-found', detail: 'path' });
    }
  });

  it('a folder swapped for a link after the scan is refused, not followed', async () => {
    fs.renameSync(path.join(r.root, 'lib'), path.join(r.root, 'lib-real'));
    linkDir(outside, path.join(r.root, 'lib'));
    expect(await problemOf(file('lib/util.js'))).toMatchObject({
      status: 403,
      code: 'outside-project',
      detail: 'link',
    });
  });
});

describe('[GUV-SIR] an environment value never leaves its file', () => {
  // Made-up values: one no filter would know, two shaped like real keys.
  const PLAIN = 'correct-horse-battery-staple-4471';
  const STRIPE = `sk_live_${'4eC39HqLyjWDarjtT1zdp7dc'}`;
  const GITHUB = `ghp_${'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'}`;
  const leaks = (text: string): string[] => [PLAIN, STRIPE, GITHUB].filter((s) => text.includes(s));
  let r: Rig;
  let db: string;

  beforeAll(async () => {
    db = path.join(folder({}), 'store.db');
    r = await rig(
      {
        ...SHOP,
        '.env': `GREETING=${PLAIN}\nSTRIPE_SECRET_KEY=${STRIPE}\n`,
        '.env.example': 'GREETING=\nSTRIPE_SECRET_KEY=\n',
        'src/pay.js': `const key = process.env.STRIPE_SECRET_KEY;\nconst hello = process.env.GREETING || 'hi';\n// for local tries: ${STRIPE}\nmodule.exports = { key, hello };\n`,
        'package.json': JSON.stringify({
          name: 'shop',
          dependencies: {
            express: '^4.21.0',
            'private-lib': `git+https://deploy:${GITHUB}@github.com/demo/private-lib.git`,
          },
        }),
        'README.md': `# Shop\n\n\`\`\`sh\nSTRIPE_SECRET_KEY=${STRIPE} npm start\n\`\`\`\n`,
        'docker-compose.yml': `services:\n  web:\n    image: node:22\n    environment:\n      - STRIPE_SECRET_KEY=${STRIPE}\n`,
      },
      { dbFile: db },
    );
  });

  it('the variables are mapped by name', () => {
    const names = (r.maps.current(P)?.nodes ?? []).filter((n) => n.kind === 'env-var').map((n) => n.title);
    expect(names).toEqual(expect.arrayContaining(['GREETING', 'STRIPE_SECRET_KEY']));
  });

  it('not in the map, the stored map or the file index', () => {
    expect(leaks(JSON.stringify(r.maps.current(P)))).toEqual([]);
    expect(leaks(JSON.stringify(r.store.latestMap(P)))).toEqual([]);
    expect(leaks(JSON.stringify(r.store.fileIndex(P)))).toEqual([]);
  });

  it('not in any map route answer, the file route included', async () => {
    const nodes = r.maps.current(P)?.nodes ?? [];
    const paths = nodes.filter((n) => n.kind === 'file').map((n) => encodeURIComponent(n.path ?? ''));
    const urls = [
      `${base}/map`,
      `${base}/map/nodes?limit=500`,
      ...LENS_IDS.map((l) => `${base}/map/lens/${l}`),
      ...nodes.map((n) => `${base}/map/nodes/${encodeURIComponent(n.id)}`),
      ...paths.map((p) => `${base}/file?path=${p}`),
      ...paths.map((p) => `${base}/map/impact?path=${p}`),
    ];
    for (const url of urls) expect(leaks(await (await r.get(url)).text()), url).toEqual([]);
    // A key written in the code is shown filtered; the rest of its line stays.
    const pay = FileSlice.parse(await json(r.get(`${base}/file?path=src/pay.js`)));
    expect(pay.lines[2]).toMatch(/^\/\/ for local tries: \S/);
  });

  it('not in the database file', async () => {
    await r.maps.close();
    r.store.close();
    const files = [db, `${db}-wal`].filter((f) => fs.existsSync(f));
    const bytes = files.map((f) => fs.readFileSync(f).toString('latin1')).join('');
    expect(bytes.length).toBeGreaterThan(0);
    expect(leaks(bytes)).toEqual([]);
  });
});
