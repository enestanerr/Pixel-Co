// group: ENT-DIZIN
// How often a changing map is written to the store (docs/10 §9: "Harita depoya en çok 5 saniyede bir yazılır; tam
// tarama hemen, kapanışta son sürüm yazılır"; T13 of the A5 audit). A real folder in the system temp folder, a clock
// the test moves and a timer port whose waits fall due on that clock and run when the test says, so five seconds pass
// without waiting for them. Every write is recorded with the clock's time; when each must come is worked out from the
// five seconds of the docs, not read from the code.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { brand, FixedClock, type ProjectMap } from '@seyir/core';
import { inThreadAnalyzer } from '@seyir/mapper';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { rootGuard } from '../src/map/roots.ts';
import { MapService } from '../src/map/service.ts';
import { SqliteStore } from '../src/store/index.ts';
import type { Timers } from '../src/timers.ts';

// 2026-11-20T12:00:00Z
const T0 = 1_795_176_000_000;
/** docs/10 §9: at most one write of a project's map every 5 seconds. */
const SAVE_EVERY_MS = 5000;
const P = 'p-shop';

const SHOP: Record<string, string> = {
  'package.json': '{ "name": "shop", "dependencies": { "express": "^4.21.0" } }\n',
  'src/server.js': "const express = require('express');\nconst routes = require('./routes');\n",
  'src/routes.js': 'module.exports = {};\n',
};

const made: string[] = [];

afterAll(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function folder(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mapsave-'));
  made.push(root);
  for (const [rel, body] of Object.entries(files)) put(root, rel, body);
  return root;
}

function put(root: string, rel: string, body: string): void {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, body);
}

/** The timer port on the test's clock: a wait falls due once the clock reaches it and runs when `runDue` is called. */
function clockTimers(clock: FixedClock) {
  const waits = new Map<number, { at: number; run: () => void }>();
  const asked: number[] = [];
  let last = 0;
  const timers: Timers = {
    set: (run, ms) => {
      last += 1;
      waits.set(last, { at: clock.now() + ms, run });
      asked.push(ms);
      return last;
    },
    clear: (handle) => {
      if (typeof handle === 'number') waits.delete(handle);
    },
  };
  const runDue = (): void => {
    for (const [id, w] of [...waits]) {
      if (w.at > clock.now()) continue;
      waits.delete(id);
      w.run();
    }
  };
  return { timers, asked, runDue, waiting: () => waits.size };
}

/** A shop in a temp folder, its store with every map write timed, and a map service on the test's clock and timers. */
function rig() {
  const root = folder(SHOP);
  const clock = new FixedClock(T0);
  const t = clockTimers(clock);
  const store = SqliteStore.open(':memory:', { clock });
  store.upsertProject({ id: P, root, name: 'shop', firstSeen: T0, lastSeen: T0 });
  const written: Array<{ at: number; files: string[] }> = [];
  const save = store.saveMap.bind(store);
  vi.spyOn(store, 'saveMap').mockImplementation((projectId, map) => {
    written.push({ at: clock.now(), files: filesOf(map) });
    save(projectId, map);
  });
  const maps = new MapService({
    store,
    clock,
    analyzer: inThreadAnalyzer(),
    timers: t.timers,
    // Made-up homes: the temp folder is a project whatever this machine's own folders are.
    roots: rootGuard({ userHome: '/Users/demo', engineHome: `/Users/demo/${brand.homeDir}`, env: {} }),
  });
  /** One file added, seen by the service as the watcher would hand it on; resolves once the map has it. */
  const add = async (rel: string): Promise<void> => {
    put(root, rel, `module.exports = '${rel}';\n`);
    maps.changes(P, [{ kind: 'add', rel }]);
    await maps.idle(P);
  };
  return { clock, t, store, maps, written, add };
}

function filesOf(map: ProjectMap | undefined): string[] {
  return (map?.nodes ?? [])
    .filter((n) => n.kind === 'file')
    .map((n) => n.path ?? '')
    .sort();
}

describe('[ENT-DIZIN] the map is written to the store at most once every 5 seconds', () => {
  it('changes within 5 s are one write, of the newest map; one 5 s after a write is written at once', async () => {
    const { clock, t, store, maps, written, add } = rig();
    maps.scan(P);
    await maps.idle(P);
    // The full scan is written at once.
    expect(written.map((w) => w.at)).toEqual([T0]);
    const scanned = maps.current(P);

    // Three changes 1, 2 and 3 s after that write: none is written yet. One wait is asked for, at the first change,
    // for the rest of the five seconds (5000 - 1000 ms); the two after it ask for none.
    clock.set(T0 + 1000);
    await add('src/f1.js');
    clock.set(T0 + 2000);
    await add('src/f2.js');
    clock.set(T0 + 3000);
    await add('src/f3.js');
    expect(written).toHaveLength(1);
    expect(t.asked).toEqual([SAVE_EVERY_MS - 1000]);
    expect(store.latestMap(P)).toEqual(scanned);
    expect(filesOf(maps.current(P))).toContain('src/f3.js');

    // A millisecond before the five seconds the wait is not due; at five seconds it writes the newest map, the one
    // with all three files.
    clock.set(T0 + SAVE_EVERY_MS - 1);
    t.runDue();
    expect(written).toHaveLength(1);
    clock.set(T0 + SAVE_EVERY_MS);
    t.runDue();
    expect(written).toEqual([
      { at: T0, files: ['package.json', 'src/routes.js', 'src/server.js'] },
      {
        at: T0 + SAVE_EVERY_MS,
        files: ['package.json', 'src/f1.js', 'src/f2.js', 'src/f3.js', 'src/routes.js', 'src/server.js'],
      },
    ]);
    expect(store.latestMap(P)).toEqual(maps.current(P));

    // Five seconds after that write a change is written at once, with no wait.
    clock.set(T0 + 2 * SAVE_EVERY_MS);
    await add('src/f4.js');
    expect(written.map((w) => w.at)).toEqual([T0, T0 + SAVE_EVERY_MS, T0 + 2 * SAVE_EVERY_MS]);
    expect(t.waiting()).toBe(0);
    expect(store.latestMap(P)).toEqual(maps.current(P));

    // 4.999 s after it a change waits again, for the last millisecond; closing writes the newest map without that wait.
    clock.set(T0 + 3 * SAVE_EVERY_MS - 1);
    await add('src/f5.js');
    expect(written).toHaveLength(3);
    expect(t.asked).toEqual([SAVE_EVERY_MS - 1000, 1]);
    await maps.close();
    expect(written.map((w) => w.at)).toEqual([
      T0,
      T0 + SAVE_EVERY_MS,
      T0 + 2 * SAVE_EVERY_MS,
      T0 + 3 * SAVE_EVERY_MS - 1,
    ]);
    expect(written.at(-1)?.files).toContain('src/f5.js');
    expect(t.waiting()).toBe(0);
    expect(filesOf(store.latestMap(P))).toContain('src/f5.js');
    store.close();
  });

  it('a full scan is written at once, 1 s after the last write; the update’s pending wait is dropped', async () => {
    const { clock, t, store, maps, written, add } = rig();
    maps.scan(P);
    await maps.idle(P);

    clock.set(T0 + 500);
    await add('src/f1.js');
    expect(written).toHaveLength(1);
    expect(t.waiting()).toBe(1);

    clock.set(T0 + 1000);
    maps.scan(P);
    await maps.idle(P);
    expect(written.map((w) => w.at)).toEqual([T0, T0 + 1000]);
    expect(written.at(-1)?.files).toContain('src/f1.js');
    expect(t.waiting()).toBe(0);

    // The wait would have fallen due 5 s after the first write; nothing is written then.
    clock.set(T0 + SAVE_EVERY_MS);
    t.runDue();
    expect(written).toHaveLength(2);
    await maps.close();
    // Nothing changed after the scan's write, so closing has nothing newer to write.
    expect(written).toHaveLength(2);
    store.close();
  });
});
