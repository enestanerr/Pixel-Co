// group: ENT-DIZIN
// The project watcher hands file events on in batches (docs/10 §9: "İzleyici (chokidar) değişen dosyaları 300 ms
// toplar"; T12 of the A5 audit). chokidar is replaced by a stand-in that only lets the test fire the events the
// watcher listens to, and time is vitest's fake clock, so neither the disk nor the wall clock is involved. The
// batches below are worked out from the docs and watch.ts: the 300 ms run from the first event of a batch and later
// events do not move them; a path is in a batch once, with its last event, in the order of those last events.
import path from 'node:path';
import type { FileChange } from '@seyir/mapper';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectWatcher } from '../src/map/watch.ts';

const chokidar = vi.hoisted(() => {
  type Handler = (...args: unknown[]) => void;
  const handlers = new Map<string, Handler[]>();
  const roots: string[] = [];
  return {
    roots,
    /** What chokidar would send to the listeners of `event`. */
    emit(event: string, ...args: unknown[]): void {
      for (const h of handlers.get(event) ?? []) h(...args);
    },
    /** The two calls the watcher makes on a chokidar watcher: `on` and `close`. */
    watch(root: string) {
      roots.push(root);
      handlers.clear();
      const w = {
        on(event: string, handler: Handler) {
          handlers.set(event, [...(handlers.get(event) ?? []), handler]);
          return w;
        },
        close: async (): Promise<void> => {},
      };
      return w;
    },
  };
});

vi.mock('chokidar', () => ({ watch: (root: string) => chokidar.watch(root) }));

/** docs/10 §9: events are gathered for 300 ms. */
const BATCH_MS = 300;
const ROOT = path.resolve('/Users/demo/shop');

let batches: FileChange[][];
let watcher: ProjectWatcher;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  batches = [];
  // No `batchMs` and no timer port: the watcher's own default and the system timers, which the fake clock drives.
  watcher = new ProjectWatcher({ root: ROOT, ignores: () => false, onBatch: (changes) => batches.push(changes) });
  const ready = watcher.start();
  chokidar.emit('ready');
  await ready;
});

afterEach(async () => {
  await watcher.close();
  vi.useRealTimers();
});

/** A file event as chokidar sends it: the kind and the absolute path. */
const event = (kind: FileChange['kind'], rel: string): void =>
  chokidar.emit('all', kind, path.join(ROOT, ...rel.split('/')));

describe('[ENT-DIZIN] the watcher gathers file events for 300 ms', () => {
  it('a burst is one batch, handed on 300 ms after its first event; its later events do not move it', () => {
    expect(chokidar.roots.at(-1)).toBe(ROOT);
    event('add', 'src/a.js');
    vi.advanceTimersByTime(100);
    event('add', 'src/b.js');
    vi.advanceTimersByTime(150);
    event('change', 'src/a.js');
    // One wait for the whole burst.
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(BATCH_MS - 250 - 1);
    expect(batches).toEqual([]);
    vi.advanceTimersByTime(1);
    // b.js once, added; a.js once, with its last event, and after b.js because that event came last.
    expect(batches).toEqual([
      [
        { kind: 'add', rel: 'src/b.js' },
        { kind: 'change', rel: 'src/a.js' },
      ],
    ]);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(10 * BATCH_MS);
    expect(batches).toHaveLength(1);
  });

  it('events after a batch went out start a new batch, with only them in it', () => {
    event('add', 'src/a.js');
    vi.advanceTimersByTime(BATCH_MS);
    expect(batches).toEqual([[{ kind: 'add', rel: 'src/a.js' }]]);

    vi.advanceTimersByTime(50);
    event('unlink', 'src/a.js');
    event('add', 'src/c.js');
    vi.advanceTimersByTime(BATCH_MS - 1);
    expect(batches).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(batches).toEqual([
      [{ kind: 'add', rel: 'src/a.js' }],
      [
        { kind: 'unlink', rel: 'src/a.js' },
        { kind: 'add', rel: 'src/c.js' },
      ],
    ]);
  });

  it('a path is in a batch once, with its last event: add then unlink is an unlink, unlink then add an add', () => {
    event('add', 'src/x.js');
    event('unlink', 'src/y.js');
    event('change', 'src/z.js');
    event('unlink', 'src/x.js');
    event('add', 'src/y.js');
    event('change', 'src/z.js');
    event('addDir', 'lib');
    vi.advanceTimersByTime(BATCH_MS);
    // Each path stands where its last event put it: x.js (4th), y.js (5th), z.js (6th), lib (7th).
    expect(batches).toEqual([
      [
        { kind: 'unlink', rel: 'src/x.js' },
        { kind: 'add', rel: 'src/y.js' },
        { kind: 'change', rel: 'src/z.js' },
        { kind: 'addDir', rel: 'lib' },
      ],
    ]);
  });
});
