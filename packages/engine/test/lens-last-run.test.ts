// group: ENT-API, ENT-DEPO
// The last test run on the tests lens (docs/10 §8.4, docs/18 §4): the map does not know it, the
// events do. In the newest of the project's last 20 sessions that has one, the test command that
// finished last, with its runner's counts; read from either store and served by the lens route.
// Every expected run is worked out by hand from the events written here.
import { brand, FixedClock, type ProjectMap, SeqSource, SeyirEvent, type TestRun, TestsLens } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { rootGuard } from '../src/map/roots.ts';
import { lastTestRun, MapService } from '../src/map/service.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { createApp } from '../src/server/app.ts';
import { MemoryStore, SqliteStore, type Store } from '../src/store/index.ts';

// 2026-11-20T12:00:00Z
const T0 = 1_795_176_000_000;
const HOUR = 60 * 60 * 1000;
const PORT = 47319;
const TOKEN = 't'.repeat(43);
const ROOT = '/Users/demo/shop';
const P = 'p-shop';

const STORES: Array<[string, () => Store]> = [
  ['MemoryStore', () => new MemoryStore()],
  ['SqliteStore', () => SqliteStore.open(':memory:', { clock: new FixedClock(T0) })],
];

/** A map with one code file and one suite: what the lens shows besides the run. */
const MAP: ProjectMap = {
  root: ROOT,
  generatedAt: T0,
  stacks: [],
  layers: [{ id: 'api', files: 1, entryPoints: [] }],
  nodes: [
    {
      id: 'file:src/app.js',
      kind: 'file',
      layer: 'api',
      title: 'src/app.js',
      path: 'src/app.js',
      facts: { importedBy: 0 },
      evidence: [{ path: 'src/app.js', line: 1, excerpt: '' }],
      confidence: 'certain',
    },
    {
      id: 'test-suite:#vitest',
      kind: 'test-suite',
      layer: 'test',
      title: 'vitest',
      facts: { framework: 'vitest', files: 1, tests: 3 },
      evidence: [{ path: 'src/app.test.js', line: 1, excerpt: '' }],
      confidence: 'certain',
    },
  ],
  edges: [],
  runCommands: [],
  subprojects: [],
  stats: { files: 2, lines: 2, byLanguage: { javascript: 2 }, skipped: 0, links: 0 },
  coverage: { languages: [], unresolvedImports: 0, partiallyParsed: [], detectorsRun: [], detectorsSkipped: [] },
};

let seq = 0;
const event = (sessionId: string, ts: number, fields: Record<string, unknown>): SeyirEvent =>
  SeyirEvent.parse({
    id: `E${String(++seq).padStart(6, '0')}`,
    ts,
    sessionId,
    agent: 'claude-code',
    channel: 'hook',
    ...fields,
  });

/** A session of a project, with its shell commands: `[toolUseId, command, startedAt, end?]`. */
function session(
  store: Store,
  id: string,
  projectId: string,
  startedAt: number,
  commands: Array<[string, string, number, { at: number; ok: boolean; counts?: [number, number, number] }?]>,
): void {
  store.upsertSession({ id, projectId, agent: 'claude-code', cwd: ROOT, startedAt, state: 'ended' });
  for (const [toolUseId, command, at, end] of commands) {
    store.append(
      event(id, at, { kind: 'tool.started', toolUseId, tool: 'Bash', category: 'run', target: command, shell: true }),
    );
    if (!end) continue;
    const counts = end.counts;
    store.append(
      event(id, end.at, {
        kind: 'tool.finished',
        toolUseId,
        tool: 'Bash',
        ok: end.ok,
        ...(counts ? { testSummary: { passed: counts[0], failed: counts[1], total: counts[2] } } : {}),
      }),
    );
  }
}

function project(make: () => Store): Store {
  const store = make();
  store.upsertProject({ id: P, root: ROOT, name: 'shop', firstSeen: T0, lastSeen: T0 });
  store.upsertProject({ id: 'p-other', root: '/Users/demo/other', name: 'other', firstSeen: T0, lastSeen: T0 });
  store.saveMap(P, MAP);
  return store;
}

/** Three sessions in the shop and a later one elsewhere. */
function history(store: Store): void {
  // The oldest: a passing run.
  session(store, 's-old', P, T0, [['u1', 'npm test', T0 + 1000, { at: T0 + 2000, ok: true, counts: [10, 0, 10] }]]);
  // Newer: a run whose runner counted failures although the command ended well, a build after it,
  // and a test command that never finished.
  session(store, 's-new', P, T0 + HOUR, [
    ['u2', 'npm test', T0 + HOUR + 1000, { at: T0 + HOUR + 5000, ok: true, counts: [8, 2, 10] }],
    ['u3', 'npm run build', T0 + HOUR + 6000, { at: T0 + HOUR + 7000, ok: true }],
    ['u4', 'npm test', T0 + HOUR + 8000],
  ]);
  // The newest: its only test command is still running, so it says nothing yet.
  session(store, 's-newest', P, T0 + 2 * HOUR, [
    ['u5', 'git status', T0 + 2 * HOUR + 1000, { at: T0 + 2 * HOUR + 1500, ok: true }],
    ['u6', 'pytest -q', T0 + 2 * HOUR + 2000],
  ]);
  // Another project's run is not this one's.
  session(store, 's-elsewhere', 'p-other', T0 + 3 * HOUR, [
    ['u7', 'npm test', T0 + 3 * HOUR + 1000, { at: T0 + 3 * HOUR + 2000, ok: true, counts: [1, 0, 1] }],
  ]);
}

/** The run `history` leaves: s-new's first test command, failed by its counts. */
const LAST: TestRun = { sessionId: 's-new', at: T0 + HOUR + 5000, ok: false, passed: 8, failed: 2, total: 10 };

const guard = rootGuard({
  userHome: '/Users/demo',
  engineHome: `/Users/demo/${brand.homeDir}`,
  env: {},
  platform: 'linux',
});

describe.each(STORES)('[ENT-DEPO] the last test run from the events (%s)', (_name, make) => {
  it('the newest session with a finished test command gives it; unfinished runs and other commands do not', () => {
    const store = project(make);
    history(store);
    expect(lastTestRun(store, P)).toEqual(LAST);
    expect(lastTestRun(store, 'p-other')).toEqual({
      sessionId: 's-elsewhere',
      at: T0 + 3 * HOUR + 2000,
      ok: true,
      passed: 1,
      failed: 0,
      total: 1,
    });
    store.close();
  });

  it('a project whose agents ran no test command has none; only the last 20 sessions are looked at', () => {
    const store = project(make);
    session(store, 's1', P, T0, [
      ['u1', 'npm run build', T0 + 1000, { at: T0 + 2000, ok: true }],
      ['u2', 'git status', T0 + 3000, { at: T0 + 3100, ok: true }],
    ]);
    expect(lastTestRun(store, P)).toBeUndefined();
    // A run that failed without counts: the command ended badly.
    session(store, 's0', P, T0 - HOUR, [['u3', 'npm test', T0 - HOUR + 10, { at: T0 - HOUR + 20, ok: false }]]);
    expect(lastTestRun(store, P)).toEqual({ sessionId: 's0', at: T0 - HOUR + 20, ok: false });
    // The newest 20 sessions are looked at (decision 0024, written here by hand). With s1 and 18
    // newer sessions without a test command, s0 is the 20th newest: still read.
    for (let i = 0; i < 18; i++) session(store, `s-later-${i}`, P, T0 + (i + 1) * HOUR, []);
    expect(lastTestRun(store, P)).toEqual({ sessionId: 's0', at: T0 - HOUR + 20, ok: false });
    // One more newer session makes s0 the 21st: out of reach.
    session(store, 's-later-18', P, T0 + 19 * HOUR, []);
    expect(lastTestRun(store, P)).toBeUndefined();
    store.close();
  });

  it("a project's own task that runs its tests counts once the folder's tasks are known", () => {
    const store = project(make);
    session(store, 's1', P, T0, [['u1', 'make check', T0 + 1000, { at: T0 + 4000, ok: true, counts: [3, 0, 3] }]]);
    expect(lastTestRun(store, P)).toBeUndefined();
    const tasks = (cwd: string) =>
      cwd === ROOT
        ? (runner: string, name: string) => (runner === 'make' && name === 'check' ? 'pytest -q' : undefined)
        : undefined;
    expect(lastTestRun(store, P, tasks)).toEqual({
      sessionId: 's1',
      at: T0 + 4000,
      ok: true,
      passed: 3,
      failed: 0,
      total: 3,
    });
    store.close();
  });
});

describe('[ENT-API] GET /api/v1/projects/:id/map/lens/tests', () => {
  it('serves the map lens with the last test run; without a test command there is no lastRun', async () => {
    const clock = new FixedClock(T0 + 4 * HOUR);
    const store = project(STORES[1]?.[1] ?? (() => new MemoryStore()));
    store.upsertProject({ id: 'p-quiet', root: '/Users/demo/quiet', name: 'quiet', firstSeen: T0, lastSeen: T0 });
    store.saveMap('p-quiet', { ...MAP, root: '/Users/demo/quiet' });
    history(store);
    const maps = new MapService({ store, clock, roots: guard });
    const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: () => {} });
    const app = createApp({ token: TOKEN, port: () => PORT, pipeline, map: { store, maps } });
    const get = async (url: string): Promise<unknown> => {
      const res = await app.fetch(
        new Request(`http://127.0.0.1:${PORT}${url}`, {
          headers: { host: `127.0.0.1:${PORT}`, authorization: `Bearer ${TOKEN}` },
        }),
      );
      expect(res.status, url).toBe(200);
      return res.json();
    };
    const lensOf = {
      lens: 'tests',
      items: [{ id: 'test-suite:#vitest', framework: 'vitest', dir: '', files: 1, tests: 3, confidence: 'certain' }],
      tested: {},
      untested: { api: 1 },
      untestedEndpoints: [],
    };
    expect(TestsLens.parse(await get(`/api/v1/projects/${P}/map/lens/tests`))).toEqual({ ...lensOf, lastRun: LAST });
    const quiet = TestsLens.parse(await get('/api/v1/projects/p-quiet/map/lens/tests'));
    expect(quiet).toEqual(lensOf);
    expect('lastRun' in quiet).toBe(false);
    // The other lenses are the map's alone.
    expect(await get(`/api/v1/projects/${P}/map/lens/api`)).toEqual({ lens: 'api', items: [] });
    await maps.close();
    store.close();
  });
});
