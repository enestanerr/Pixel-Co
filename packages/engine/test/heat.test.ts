// group: ENT-AKIS, ENT-API, ENT-DEPO, GUV-YEREL
// Live heat and the trail map (docs/10 §11, docs/18 §4): which map items a tool call warms, how
// the heat fades on a fixed clock, how a shell command lights a layer, and the trail each session
// leaves, kept in the store through a restart and dropped with the events. Every number is worked
// out by hand: a touch `t` ms old has the heat 0.01 ** (t / 90 000), rounded to two decimals, and
// a command's layer half of that.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  type Draft,
  FixedClock,
  HEAT_WINDOW_MS,
  type Layer,
  type LayerId,
  MapHeat,
  type MapNode,
  NodeDetail,
  Problem,
  type ProjectMap,
  SeqSource,
  SessionTrail,
  type SeyirEvent,
} from '@seyir/core';
import { inThreadAnalyzer } from '@seyir/mapper';
import { afterAll, describe, expect, it } from 'vitest';
import { HeatService, heatDecay } from '../src/map/heat.ts';
import { mapLocator } from '../src/map/locate.ts';
import { MapService, type MapTarget } from '../src/map/service.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { createApp } from '../src/server/app.ts';
import { projectId, resolveProject } from '../src/sessions/project.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { MemoryStore, SqliteStore, type Store } from '../src/store/index.ts';

// 2026-11-20T12:00:00Z
const T0 = 1_795_176_000_000;
const DAY = 24 * 60 * 60 * 1000;
const PORT = 47319;
const TOKEN = 'h'.repeat(43);

let seq = 0;
const tool = (category: 'read' | 'edit' | 'create' | 'search', paths: string[]) => ({
  kind: 'tool.started',
  toolUseId: `t${++seq}`,
  tool: category === 'read' ? 'Read' : 'Edit',
  category,
  target: paths[0],
  paths,
});
const shell = (command: string, category: string) => ({
  kind: 'tool.started',
  toolUseId: `t${++seq}`,
  tool: 'Bash',
  category,
  target: command,
  paths: [],
  shell: true,
});

// --- A map made by hand, on a project of the agent's machine (nothing is read from disk) ---------

const ROOT = '/Users/demo/shop';
const P = projectId(ROOT, 'linux');

const item = (id: string, kind: MapNode['kind'], layer: LayerId, p: string): MapNode => ({
  id,
  kind,
  layer,
  title: id,
  path: p,
  facts: {},
  evidence: [{ path: p, line: 1, excerpt: '' }],
  confidence: 'certain',
});

function mapOf(nodes: MapNode[]): ProjectMap {
  const layers: Layer[] = [];
  for (const n of nodes) {
    if (n.kind !== 'file') continue;
    const l = layers.find((x) => x.id === n.layer);
    if (l) l.files += 1;
    else layers.push({ id: n.layer, files: 1, entryPoints: [] });
  }
  return {
    root: ROOT,
    generatedAt: T0,
    stacks: [],
    layers,
    nodes,
    edges: [],
    runCommands: [],
    subprojects: [],
    stats: {} as ProjectMap['stats'],
    coverage: {} as ProjectMap['coverage'],
  };
}

const SHOP = [
  item('file:src/server.js', 'file', 'api', 'src/server.js'),
  item('endpoint:GET /orders', 'endpoint', 'api', 'src/server.js'),
  item('file:src/db.js', 'file', 'data', 'src/db.js'),
  item('table:orders', 'table', 'data', 'src/db.js'),
  item('file:secrets/key.txt', 'file', 'config', 'secrets/key.txt'),
];
const WITH_UI = [...SHOP, item('file:src/App.jsx', 'file', 'frontend', 'src/App.jsx')];

/** A tracker and the heat service over a map made by hand; `secrets` is a private folder. */
function live(nodes: MapNode[] = SHOP) {
  const clock = new FixedClock(T0);
  const store = new MemoryStore();
  const tasks: Array<() => void> = [];
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: (run) => tasks.push(run) });
  const tracker = new SessionTracker({
    store,
    clock,
    pricing: () => undefined,
    resolve: (cwd) => resolveProject(cwd, { exists: (p) => p === `${ROOT}/.git`, platform: 'linux' }),
    timers: { set: () => 0, clear: () => {} },
  });
  const target: MapTarget = {
    root: ROOT,
    fold: false,
    excluded: ['secrets'],
    locator: mapLocator(ROOT, mapOf(nodes), false),
  };
  const heat = new HeatService({
    store,
    clock,
    sessions: tracker,
    maps: { target: (id) => (id === P ? target : undefined) },
  });
  heat.follow();
  tracker.attach(pipeline);
  heat.attach(pipeline);
  const send = (draft: Record<string, unknown>, sessionId = 's1') => {
    pipeline.submit({
      draft: { sessionId, agent: 'claude-code', channel: 'hook', ...draft } as Draft,
      ts: clock.now(),
    });
    while (tasks.length > 0) tasks.shift()?.();
    tracker.flush();
  };
  send({ kind: 'session.started', source: 'startup', cwd: ROOT });
  return { heat, send, at: (ms: number) => clock.set(T0 + ms) };
}

const cold = (at: number) => ({ projectId: P, at, nodes: [], layers: [] });

describe('[ENT-AKIS] heat: a touch warms the file and its items, then fades', () => {
  it('the fade: 1 at the touch, 0.1 after 45 s, a hundredth at the end of the window, then nothing', () => {
    expect(heatDecay(0)).toBe(1);
    expect(heatDecay(-5)).toBe(1);
    // 0.01 ** 0.25 = 10 ** -0.5; 0.01 ** 0.5 = 0.1.
    expect(heatDecay(22_500)).toBeCloseTo(0.316227766, 8);
    expect(heatDecay(45_000)).toBeCloseTo(0.1, 12);
    // 0.01 ** (89 999 / 90 000) = 0.01 · e^(ln 100 / 90 000) = 0.01 · 1.00005117 = 0.0100005117.
    expect(heatDecay(HEAT_WINDOW_MS - 1)).toBeCloseTo(0.0100005117, 10);
    // docs/10 §11: "90 saniyede 0.01, sonra yok". This expected 0 at 90 000 ms, against the doc: at
    // the end of the window the touch still shows its hundredth, and only after it is there none.
    expect(heatDecay(90_000)).toBe(0.01);
    expect(heatDecay(90_001)).toBe(0);
  });

  it('a read warms the file node and the endpoint in it; the layer takes the hottest; after 90 s it is gone', () => {
    const r = live();
    r.send(tool('read', [`${ROOT}/src/server.js`]));
    expect(MapHeat.parse(r.heat.snapshot(P))).toEqual({
      projectId: P,
      at: T0,
      nodes: [
        { id: 'endpoint:GET /orders', layer: 'api', heat: 1, read: 1 },
        { id: 'file:src/server.js', layer: 'api', heat: 1, read: 1 },
      ],
      layers: [{ layer: 'api', heat: 1, read: 1 }],
    });
    expect(r.heat.active()).toEqual([P]);
    r.at(45_000);
    expect(r.heat.snapshot(P)).toEqual({
      projectId: P,
      at: T0 + 45_000,
      nodes: [
        { id: 'endpoint:GET /orders', layer: 'api', heat: 0.1, read: 0.1 },
        { id: 'file:src/server.js', layer: 'api', heat: 0.1, read: 0.1 },
      ],
      layers: [{ layer: 'api', heat: 0.1, read: 0.1 }],
    });
    // 0.01 ** (89 999 / 90 000) = 0.0100005…
    r.at(HEAT_WINDOW_MS - 1);
    expect(r.heat.snapshot(P).nodes.map((n) => n.heat)).toEqual([0.01, 0.01]);
    // docs/10 §11: 0.01 at 90 s, nothing after (this expected nothing at 90 s already).
    r.at(90_000);
    expect(r.heat.snapshot(P).nodes.map((n) => n.heat)).toEqual([0.01, 0.01]);
    r.at(90_001);
    expect(r.heat.snapshot(P)).toEqual(cold(T0 + 90_001));
    expect(r.heat.active()).toEqual([]);
  });

  it('reads and writes are kept apart, and a write shows over a read', () => {
    const r = live();
    r.send(tool('read', [`${ROOT}/src/server.js`]));
    r.at(45_000);
    r.send(tool('edit', [`${ROOT}/src/server.js`]));
    expect(r.heat.snapshot(P)).toEqual({
      projectId: P,
      at: T0 + 45_000,
      nodes: [
        { id: 'endpoint:GET /orders', layer: 'api', heat: 1, read: 0.1, write: 1 },
        { id: 'file:src/server.js', layer: 'api', heat: 1, read: 0.1, write: 1 },
      ],
      layers: [{ layer: 'api', heat: 1, read: 0.1, write: 1 }],
    });
    // The read is 90 s old: its last hundredth (docs/10 §11 "90 saniyede 0.01"; this expected the
    // read gone at 90 s, against the doc). The write is 45 s old.
    r.at(90_000);
    expect(r.heat.snapshot(P)).toEqual({
      projectId: P,
      at: T0 + 90_000,
      nodes: [
        { id: 'endpoint:GET /orders', layer: 'api', heat: 0.1, read: 0.01, write: 0.1 },
        { id: 'file:src/server.js', layer: 'api', heat: 0.1, read: 0.01, write: 0.1 },
      ],
      layers: [{ layer: 'api', heat: 0.1, read: 0.01, write: 0.1 }],
    });
    // A millisecond later the read is gone.
    r.at(90_001);
    expect(r.heat.snapshot(P).layers).toEqual([{ layer: 'api', heat: 0.1, write: 0.1 }]);
  });

  it('a path outside the root, a clipped one, a private one and one the map lacks warm nothing; a relative path is from the session folder', () => {
    const r = live();
    r.send(
      tool('edit', [
        '/Users/demo/other/x.js',
        `${ROOT}/../shop-copy/src/server.js`,
        '…/shop/src/server.js',
        `${ROOT}/secrets/key.txt`,
        `${ROOT}/src/new.js`,
        '//server/share/shop/src/server.js',
      ]),
    );
    expect(r.heat.snapshot(P)).toEqual(cold(T0));
    r.send(tool('create', ['src/db.js']));
    expect(r.heat.snapshot(P)).toEqual({
      projectId: P,
      at: T0,
      nodes: [
        { id: 'file:src/db.js', layer: 'data', heat: 1, write: 1 },
        { id: 'table:orders', layer: 'data', heat: 1, write: 1 },
      ],
      layers: [{ layer: 'data', heat: 1, write: 1 }],
    });
    // Another project's heat is its own, and one without a map has none.
    expect(r.heat.snapshot('p-other')).toEqual({ projectId: 'p-other', at: T0, nodes: [], layers: [] });
  });

  it('a touch older than the window warms nothing (history read late)', () => {
    const r = live();
    const late = (id: string) =>
      r.heat.accept({
        outcome: 'inserted',
        event: {
          id,
          ts: T0,
          sessionId: 's1',
          agent: 'claude-code',
          channel: 'hook',
          ...tool('read', [`${ROOT}/src/server.js`]),
        } as SeyirEvent,
      });
    // Stored with its own time: 90.001 s before now, past the window.
    r.at(90_001);
    late('E-old');
    expect(r.heat.snapshot(P)).toEqual(cold(T0 + 90_001));
    // Exactly 90 s before now it still shows its hundredth (docs/10 §11; this read 90 s as past).
    r.at(90_000);
    late('E-edge');
    expect(r.heat.snapshot(P).nodes.map((n) => [n.id, n.heat])).toEqual([
      ['endpoint:GET /orders', 0.01],
      ['file:src/server.js', 0.01],
    ]);
  });
});

describe('[ENT-AKIS] heat: a shell command lights a layer faintly', () => {
  it('tests the test layer, database work the data layer, a dev server the interface, an API server the API', () => {
    const r = live(WITH_UI);
    r.send(shell('npm test', 'test'));
    r.send(shell('npx prisma migrate dev --name init', 'database'));
    r.send(shell('npm run dev', 'serve'));
    r.send(shell('uvicorn app.main:app --reload', 'serve'));
    r.send(shell('git status', 'vcs'));
    expect(r.heat.snapshot(P)).toEqual({
      projectId: P,
      at: T0,
      nodes: [],
      layers: [
        { layer: 'frontend', heat: 0.5, run: 0.5 },
        { layer: 'api', heat: 0.5, run: 0.5 },
        { layer: 'data', heat: 0.5, run: 0.5 },
        { layer: 'test', heat: 0.5, run: 0.5 },
      ],
    });
    // Half of 0.1 after 45 s.
    r.at(45_000);
    expect(r.heat.snapshot(P).layers.map((l) => [l.layer, l.heat, l.run])).toEqual([
      ['frontend', 0.05, 0.05],
      ['api', 0.05, 0.05],
      ['data', 0.05, 0.05],
      ['test', 0.05, 0.05],
    ]);
    // At 90 s half of 0.01, 0.005, rounded to two decimals: 0.01 (docs/10 §11 "90 saniyede 0.01,
    // sonra yok"; this expected nothing at 90 s). After it, nothing.
    r.at(90_000);
    expect(r.heat.snapshot(P).layers.map((l) => [l.layer, l.heat, l.run])).toEqual([
      ['frontend', 0.01, 0.01],
      ['api', 0.01, 0.01],
      ['data', 0.01, 0.01],
      ['test', 0.01, 0.01],
    ]);
    r.at(90_001);
    expect(r.heat.snapshot(P)).toEqual(cold(T0 + 90_001));
  });

  it('without interface files a dev server lights the API; a touch of the layer shows over the glow', () => {
    const r = live(SHOP);
    r.send(shell('npm run dev', 'serve'));
    expect(r.heat.snapshot(P).layers).toEqual([{ layer: 'api', heat: 0.5, run: 0.5 }]);
    r.send(tool('read', [`${ROOT}/src/server.js`]));
    expect(r.heat.snapshot(P).layers).toEqual([{ layer: 'api', heat: 1, read: 1, run: 0.5 }]);
  });

  it('hostile commands and paths cost milliseconds', () => {
    const r = live(WITH_UI);
    // A dev server whose `manage.py` hides behind 250 characters; paths that climb out of the root
    // 300 times, and paths that go down and back up 200 times to land on no file of the map.
    const command = `python3 ${'a'.repeat(250)}manage.py runserver`;
    const paths = Array.from({ length: 64 }, (_, i) =>
      i % 2 === 0 ? `${ROOT}/${'../'.repeat(300)}etc/${i}` : `${ROOT}/${'x/../'.repeat(200)}${i}`.slice(0, 1024),
    );
    const event = (n: number, fields: Record<string, unknown>) =>
      ({ id: `H${n}`, ts: T0, sessionId: 's1', agent: 'claude-code', channel: 'hook', ...fields }) as SeyirEvent;
    const started = performance.now();
    for (let n = 0; n < 2000; n++) r.heat.accept({ outcome: 'inserted', event: event(n, shell(command, 'serve')) });
    for (let n = 0; n < 200; n++) r.heat.accept({ outcome: 'inserted', event: event(5000 + n, tool('read', paths)) });
    r.heat.snapshot(P);
    const ms = performance.now() - started;
    // Not an API server by its first word: the interface glows. No climbing path lands on a file.
    expect(r.heat.snapshot(P)).toEqual({
      projectId: P,
      at: T0,
      nodes: [],
      layers: [{ layer: 'frontend', heat: 0.5, run: 0.5 }],
    });
    // About 50 ms here; a backtracking reader would need minutes.
    expect(ms).toBeLessThan(2000);
  });
});

// --- Caps: the heat message and the trail ----------------------------------------------------------

/** `n` files of the service layer: src/f0000.js, src/f0001.js, … */
const files = (n: number): MapNode[] =>
  Array.from({ length: n }, (_, i) => {
    const p = `src/f${String(i).padStart(4, '0')}.js`;
    return item(`file:${p}`, 'file', 'service', p);
  });
const fileId = (i: number) => `file:src/f${String(i).padStart(4, '0')}.js`;
const absOf = (rel: string) => `${ROOT}/${rel}`;

/** Touches `paths` in calls of 64 paths, the most one call carries. */
function touchAll(send: (draft: Record<string, unknown>) => void, paths: string[]): void {
  for (let i = 0; i < paths.length; i += 64) send(tool('read', paths.slice(i, i + 64)));
}

describe('[ENT-AKIS] heat: a message carries at most 500 items, the hottest (decision 0024)', () => {
  it('501 warm items: the 500 hottest go, marked truncated; the coldest is left out though its id sorts first', () => {
    const r = live(files(501));
    // f0000 at T0; the other 500 at T0 + 45 s, when the heat is looked at: 1 for them, 0.1 for f0000.
    r.send(tool('read', [absOf('src/f0000.js')]));
    r.at(45_000);
    touchAll(
      r.send,
      files(501)
        .slice(1)
        .map((n) => absOf(n.path ?? '')),
    );
    const h = MapHeat.parse(r.heat.snapshot(P));
    expect(h.truncated).toBe(true);
    expect(h.nodes).toHaveLength(500);
    expect(h.nodes).toEqual(
      Array.from({ length: 500 }, (_, i) => ({ id: fileId(i + 1), layer: 'service', heat: 1, read: 1 })),
    );
    // The layer is worked out from every warm item, the one left out too.
    expect(h.layers).toEqual([{ layer: 'service', heat: 1, read: 1 }]);
    // The side panel asks for one item: it has its heat even when the message left it out.
    expect(r.heat.nodeHeat(P, fileId(0))).toEqual({ id: fileId(0), layer: 'service', heat: 0.1, read: 0.1 });
  });

  it('exactly 500 warm items all go, with no truncated mark', () => {
    const r = live(files(500));
    touchAll(
      r.send,
      files(500).map((n) => absOf(n.path ?? '')),
    );
    const h = MapHeat.parse(r.heat.snapshot(P));
    expect(h.nodes).toHaveLength(500);
    expect('truncated' in h).toBe(false);
  });
});

describe('[ENT-AKIS] a trail keeps 5 000 paths and answers with 2 000 items', () => {
  it('2 001 touched items: the 2 000 most touched come back, marked truncated; the layer counts all', () => {
    const r = live(files(2001));
    // f0000 read at T0 + 1 s, the other 2 000 at T0 + 2 s: one read each, so the later go first.
    r.at(1000);
    r.send(tool('read', [absOf('src/f0000.js')]));
    r.at(2000);
    touchAll(
      r.send,
      files(2001)
        .slice(1)
        .map((n) => absOf(n.path ?? '')),
    );
    const t = SessionTrail.parse(r.heat.trail(P, 's1'));
    expect(t.truncated).toBe(true);
    expect(t.nodes).toHaveLength(2000);
    expect(t.nodes).toEqual(
      Array.from({ length: 2000 }, (_, i) => ({
        id: fileId(i + 1),
        layer: 'service',
        reads: 1,
        writes: 0,
        lastAt: T0 + 2000,
      })),
    );
    expect(t.layers).toEqual([{ layer: 'service', reads: 2001, writes: 0, runs: 0, lastAt: T0 + 2000 }]);
    expect(t.unmapped).toBe(0);
  });

  it('5 001 touched paths: the least recently touched is dropped; touched again, it is kept and another goes', () => {
    const r = live();
    const generated = Array.from({ length: 5000 }, (_, i) => absOf(`gen/g${String(i).padStart(4, '0')}.txt`));
    // A file of the map first, then 5 000 the map lacks: the map's file is the one past the 5 000.
    r.at(1000);
    r.send(tool('read', [absOf('src/server.js')]));
    r.at(2000);
    touchAll(r.send, generated);
    expect(SessionTrail.parse(r.heat.trail(P, 's1'))).toEqual({
      projectId: P,
      sessionId: 's1',
      nodes: [],
      layers: [],
      unmapped: 5000,
    });
    // Read once more, it is the newest: kept with both its reads; gen/g0000.txt is the oldest now.
    r.at(3000);
    r.send(tool('read', [absOf('src/server.js')]));
    expect(SessionTrail.parse(r.heat.trail(P, 's1'))).toEqual({
      projectId: P,
      sessionId: 's1',
      nodes: [
        { id: 'endpoint:GET /orders', layer: 'api', reads: 2, writes: 0, lastAt: T0 + 3000 },
        { id: 'file:src/server.js', layer: 'api', reads: 2, writes: 0, lastAt: T0 + 3000 },
      ],
      layers: [{ layer: 'api', reads: 2, writes: 0, runs: 0, lastAt: T0 + 3000 }],
      unmapped: 4999,
    });
  });
});

// --- The routes and the store, over a real folder and its scanned map -----------------------------

const made: string[] = [];
afterAll(() => {
  for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function folder(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'heat-'));
  made.push(root);
  for (const [rel, body] of Object.entries(files)) {
    const abs = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, body);
  }
  return root;
}

const FILES = {
  'package.json': '{ "name": "shop", "dependencies": { "express": "^4.21.0" } }\n',
  'src/server.js': "const express = require('express');\nconst routes = require('./routes');\n",
  'src/routes.js': 'module.exports = {};\n',
  'src/util.js': 'module.exports = 1;\n',
};

const PR = 'p-shop';
const base = `/api/v1/projects/${PR}`;

interface Engine {
  root: string;
  store: SqliteStore;
  clock: FixedClock;
  get(url: string, headers?: Record<string, string | undefined>): Promise<Response>;
  send(draft: Record<string, unknown>, at: number, sessionId?: string): void;
  abs(rel: string): string;
  close(): Promise<void>;
}

/** The engine's parts on a store file; the folder is scanned when the store has no map of it yet. */
async function engine(root: string, dbFile: string, at = T0): Promise<Engine> {
  const clock = new FixedClock(at);
  const store = SqliteStore.open(dbFile, { clock });
  store.upsertProject({ id: PR, root, name: 'shop', firstSeen: T0, lastSeen: T0 });
  const maps = new MapService({ store, clock, analyzer: inThreadAnalyzer() });
  const tasks: Array<() => void> = [];
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: (run) => tasks.push(run) });
  const tracker = new SessionTracker({
    store,
    clock,
    pricing: () => undefined,
    resolve: (cwd) => (cwd === root ? { id: PR, root, name: 'shop' } : { id: 'p-other', root: cwd, name: 'other' }),
    timers: { set: () => 0, clear: () => {} },
  });
  const heat = new HeatService({ store, clock, sessions: tracker, maps });
  heat.follow();
  tracker.resume();
  tracker.attach(pipeline);
  heat.attach(pipeline);
  if (!store.latestMap(PR)) {
    maps.scan(PR);
    await maps.idle(PR);
  }
  const app = createApp({ token: TOKEN, port: () => PORT, pipeline, map: { store, maps, heat } });
  return {
    root,
    store,
    clock,
    get: async (url, headers = {}) => {
      const h: Record<string, string> = { host: `127.0.0.1:${PORT}`, authorization: `Bearer ${TOKEN}` };
      for (const [k, v] of Object.entries(headers)) {
        if (v === undefined) delete h[k];
        else h[k] = v;
      }
      return app.fetch(new Request(`http://127.0.0.1:${PORT}${url}`, { headers: h }));
    },
    send: (draft, ts, sessionId = 's1') => {
      clock.set(ts);
      pipeline.submit({ draft: { sessionId, agent: 'claude-code', channel: 'hook', ...draft } as Draft, ts });
      while (tasks.length > 0) tasks.shift()?.();
      tracker.flush();
    },
    abs: (rel) => path.join(root, ...rel.split('/')),
    close: async () => {
      tracker.dispose();
      await maps.close();
      store.close();
    },
  };
}

const json = async (res: Promise<Response>): Promise<unknown> => (await res).json();
async function problemOf(res: Promise<Response>): Promise<{ status: number } & Problem> {
  const r = await res;
  expect(r.headers.get('content-type')).toContain('application/problem+json');
  return { status: r.status, ...Problem.parse(await r.json()) };
}

/** One session in the shop: a read, two writes of one file and a test run, at known times. */
function work(e: Engine): void {
  e.send({ kind: 'session.started', source: 'startup', cwd: e.root }, T0);
  e.send(tool('read', [e.abs('src/routes.js')]), T0 + 1000);
  e.send(tool('edit', [e.abs('src/util.js')]), T0 + 2000);
  e.send(tool('edit', [e.abs('src/util.js')]), T0 + 3000);
  e.send(shell('npm test', 'test'), T0 + 3000);
}

/** Its trail: the files on today's map, the most touched first, and the layers they and the test run lit. */
const TRAIL = {
  projectId: PR,
  sessionId: 's1',
  nodes: [
    { id: 'file:src/util.js', layer: 'service', reads: 0, writes: 2, lastAt: T0 + 3000 },
    { id: 'file:src/routes.js', layer: 'service', reads: 1, writes: 0, lastAt: T0 + 1000 },
  ],
  layers: [
    { layer: 'service', reads: 1, writes: 2, runs: 0, lastAt: T0 + 3000 },
    { layer: 'test', reads: 0, writes: 0, runs: 1, lastAt: T0 + 3000 },
  ],
  unmapped: 0,
};

describe('[ENT-API] GET /api/v1/projects/:id/map/heat', () => {
  it('gives the heat now; with session=, where that session went, and once it ends, the kept trail', async () => {
    const e = await engine(folder(FILES), path.join(folder({}), 'store.db'));
    work(e);
    e.clock.set(T0 + 5000);
    // routes.js read 4 s ago: 0.01 ** (4/90) = 0.8149…; util.js written 2 s ago: 0.9027…; the
    // test run 2 s ago: half of that, 0.4514….
    expect(MapHeat.parse(await json(e.get(`${base}/map/heat`)))).toEqual({
      projectId: PR,
      at: T0 + 5000,
      nodes: [
        { id: 'file:src/util.js', layer: 'service', heat: 0.9, write: 0.9 },
        { id: 'file:src/routes.js', layer: 'service', heat: 0.81, read: 0.81 },
      ],
      layers: [
        { layer: 'service', heat: 0.9, read: 0.81, write: 0.9 },
        { layer: 'test', heat: 0.45, run: 0.45 },
      ],
    });
    // The side panel shows an item's heat while it lasts; a file nobody touched has none.
    const detail = async (id: string) =>
      NodeDetail.parse(await json(e.get(`${base}/map/nodes/${encodeURIComponent(id)}`)));
    expect((await detail('file:src/util.js')).heat).toEqual({
      id: 'file:src/util.js',
      layer: 'service',
      heat: 0.9,
      write: 0.9,
    });
    expect((await detail('file:src/server.js')).heat).toBeUndefined();
    expect(SessionTrail.parse(await json(e.get(`${base}/map/heat?session=s1`)))).toEqual(TRAIL);
    e.send({ kind: 'session.ended', reason: 'exit' }, T0 + 6000);
    expect(SessionTrail.parse(await json(e.get(`${base}/map/heat?session=s1`)))).toEqual({
      ...TRAIL,
      endedAt: T0 + 6000,
    });
    expect(e.store.trail('s1')).toMatchObject({ sessionId: 's1', projectId: PR, endedAt: T0 + 6000 });
    await e.close();
  });

  it('an unknown session or one of another project is 404 session; no map is 409; a bad query is 422', async () => {
    const e = await engine(folder(FILES), ':memory:');
    work(e);
    e.send({ kind: 'session.started', source: 'startup', cwd: '/Users/demo/other' }, T0 + 4000, 's2');
    for (const s of ['nope', 's2']) {
      expect(await problemOf(e.get(`${base}/map/heat?session=${s}`))).toMatchObject({
        status: 404,
        code: 'not-found',
        detail: 'session',
      });
    }
    expect(await problemOf(e.get('/api/v1/projects/nope/map/heat'))).toMatchObject({ status: 404, code: 'not-found' });
    e.store.upsertProject({ id: 'p-new', root: folder({ 'a.js': '1;\n' }), name: 'new', firstSeen: T0, lastSeen: T0 });
    expect(await problemOf(e.get('/api/v1/projects/p-new/map/heat'))).toMatchObject({
      status: 409,
      code: 'conflict',
      detail: 'map-not-ready',
    });
    expect(await problemOf(e.get(`${base}/map/heat?session=`))).toMatchObject({ status: 422, detail: 'session' });
    await e.close();
  });
});

describe('[GUV-YEREL] the heat route', () => {
  it('refuses a missing token, a foreign Host and a foreign Origin', async () => {
    const e = await engine(folder(FILES), ':memory:');
    for (const url of [`${base}/map/heat`, `${base}/map/heat?session=s1`]) {
      expect(await problemOf(e.get(url, { authorization: undefined }))).toMatchObject({
        status: 401,
        code: 'unauthorized',
      });
      expect(await problemOf(e.get(url, { host: `evil.example:${PORT}` }))).toMatchObject({
        status: 403,
        code: 'forbidden-origin',
      });
      expect(await problemOf(e.get(url, { origin: 'http://evil.example' }))).toMatchObject({
        status: 403,
        code: 'forbidden-origin',
      });
    }
    await e.close();
  });
});

describe('[ENT-DEPO] a session trail is kept in the store', () => {
  it('outlives a restart, with the session events gone', async () => {
    const root = folder(FILES);
    const db = path.join(folder({}), 'store.db');
    const first = await engine(root, db);
    work(first);
    first.send({ kind: 'session.ended', reason: 'exit' }, T0 + 6000);
    await first.close();
    // The next run: the events are gone (as after the retention period); the trail is not.
    const cleared = SqliteStore.open(db, { clock: new FixedClock(T0 + 10_000) });
    expect(cleared.purgeEvents(T0 + 10_000)).toBeGreaterThan(0);
    cleared.close();
    const second = await engine(root, db, T0 + 10_000);
    expect(second.store.countEvents({ sessionId: 's1' })).toBe(0);
    expect(SessionTrail.parse(await json(second.get(`${base}/map/heat?session=s1`)))).toEqual({
      ...TRAIL,
      endedAt: T0 + 6000,
    });
    await second.close();
  });

  const stores: Array<[string, () => Store]> = [
    ['memory', () => new MemoryStore()],
    ['sqlite', () => SqliteStore.open(':memory:', { clock: new FixedClock(T0) })],
  ];

  it.each(stores)('%s: a trail is kept in place of the one before; an unreadable one reads as none', (_name, make) => {
    const store = make();
    expect(store.trail('s1')).toBeUndefined();
    store.saveTrail({ sessionId: 's1', projectId: PR, endedAt: T0, trail: { v: 1, files: [], runs: [] } });
    const second = { v: 1, files: [{ path: 'src/a.js', reads: 1, writes: 0, lastAt: T0 }], runs: [] };
    store.saveTrail({ sessionId: 's1', projectId: PR, endedAt: T0 + 5, trail: second });
    expect(store.trail('s1')).toEqual({ sessionId: 's1', projectId: PR, endedAt: T0 + 5, trail: second });
    // What the store hands out is a copy.
    const read = store.trail('s1');
    if (read) read.endedAt = 0;
    expect(store.trail('s1')?.endedAt).toBe(T0 + 5);
    // A rebuild drops what events can give again; a trail they can no longer give stays.
    store.clearDerived();
    expect(store.trail('s1')?.trail).toEqual(second);
    store.close();
  });

  it.each(stores)('%s: the sweep drops trails with the events, by when their session ended', (_name, make) => {
    const store = make();
    store.saveTrail({ sessionId: 'old', projectId: PR, endedAt: T0, trail: {} });
    store.saveTrail({ sessionId: 'kept', projectId: PR, endedAt: T0 + DAY + DAY / 2, trail: {} });
    const clock = new FixedClock(T0 + 2 * DAY);
    const tracker = new SessionTracker({
      store,
      clock,
      pricing: () => undefined,
      retentionDays: 1,
      timers: { set: () => 0, clear: () => {} },
    });
    // Ended before the cutoff (now − 1 day = T0 + 1 day): dropped; ended after it: kept.
    tracker.sweep();
    expect(store.trail('old')).toBeUndefined();
    expect(store.trail('kept')?.endedAt).toBe(T0 + DAY + DAY / 2);
    expect(store.purgeTrails(T0 + 2 * DAY)).toBe(1);
    expect(store.trail('kept')).toBeUndefined();
    tracker.dispose();
    store.close();
  });
});

describe('[ENT-AKIS] heat of two agents in one project (docs/16 §6, A12 gate)', () => {
  it('one agent at work: no agent list; two: each item names the agents whose touch warms it', () => {
    const r = live();
    r.send(tool('read', [`${ROOT}/src/server.js`]));
    expect(r.heat.snapshot(P).nodes.map((n) => n.agents)).toEqual([undefined, undefined]);
    r.at(60_000);
    const codex = { agent: 'codex' };
    r.send({ kind: 'session.started', source: 'startup', cwd: ROOT, ...codex }, 's2');
    r.send({ ...tool('edit', [`${ROOT}/src/db.js`]), ...codex }, 's2');
    r.send({ ...tool('read', [`${ROOT}/src/server.js`]), ...codex }, 's2');
    // Claude Code's read is 60 s old (0.01 ** (2/3) = 0.046 → 0.05) but Codex's own read is new: 1.
    expect(MapHeat.parse(r.heat.snapshot(P)).nodes).toEqual([
      { id: 'endpoint:GET /orders', layer: 'api', heat: 1, read: 1, agents: ['claude-code', 'codex'] },
      { id: 'file:src/db.js', layer: 'data', heat: 1, write: 1, agents: ['codex'] },
      { id: 'file:src/server.js', layer: 'api', heat: 1, read: 1, agents: ['claude-code', 'codex'] },
      { id: 'table:orders', layer: 'data', heat: 1, write: 1, agents: ['codex'] },
    ]);
    // 90 001 ms: Claude Code's touch is gone; Codex's is 30 001 ms old (10 ** -0.66669 = 0.215 → 0.22),
    // and one agent at work again needs no marks.
    r.at(90_001);
    expect(r.heat.snapshot(P).nodes).toEqual([
      { id: 'endpoint:GET /orders', layer: 'api', heat: 0.22, read: 0.22 },
      { id: 'file:src/db.js', layer: 'data', heat: 0.22, write: 0.22 },
      { id: 'file:src/server.js', layer: 'api', heat: 0.22, read: 0.22 },
      { id: 'table:orders', layer: 'data', heat: 0.22, write: 0.22 },
    ]);
  });

  it('a list naming no agent, or an agent that is not one, is not a heat', () => {
    const base = { id: 'file:a.ts', layer: 'api', heat: 1, read: 1 };
    expect(MapHeat.safeParse({ projectId: P, at: 1, nodes: [{ ...base, agents: [] }], layers: [] }).success).toBe(
      false,
    );
    expect(
      MapHeat.safeParse({ projectId: P, at: 1, nodes: [{ ...base, agents: ['cursor'] }], layers: [] }).success,
    ).toBe(false);
  });
});
