// group: BRM-OTURUM, ENT-DEPO, GUV-YEREL
// Session tracker over a real pipeline and the in-memory store (docs/04 §6.1–6.2, docs/05 §5,
// docs/07). Timers and the clock are driven by hand; expected values are worked out below.
import { type Draft, FixedClock, ImportRequest, type ModelPrice, SeqSource } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { findProjectRoot, isRemotePath, normalizeRoot, projectId, resolveProject } from '../src/sessions/project.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { MemoryStore } from '../src/store/index.ts';
import type { Timers } from '../src/timers.ts';

// 2026-11-20T12:00:00Z
const T0 = 1_795_176_000_000;
const MIN = 60_000;
const DAY = 86_400_000;

const PRICE: ModelPrice = {
  label: 'A',
  prices: { input: 1, cacheWrite5m: 2, cacheWrite1h: 3, cacheRead: 0.5, output: 4 },
};
const pricing = (model: string) => (model === 'model-a' ? PRICE : undefined);

// '/Users/demo/shop' is a git repository; '/Users/demo/notes' is not.
const exists = (p: string) => p === '/Users/demo/shop/.git';
const resolve = (cwd: string) => resolveProject(cwd, { exists, platform: 'linux' });

function manualTimers() {
  const pending: Array<() => void> = [];
  const timers: Timers = {
    set: (run) => {
      pending.push(run);
      return pending.length;
    },
    clear: () => {
      pending.length = 0;
    },
  };
  const fire = () => {
    for (const run of pending.splice(0)) run();
  };
  return { timers, pending, fire };
}

function setup(store = new MemoryStore(), clock = new FixedClock(T0), prefix = 'E') {
  const tasks: Array<() => void> = [];
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource(prefix), schedule: (run) => tasks.push(run) });
  const t = manualTimers();
  const tracker = new SessionTracker({ store, clock, pricing, resolve, timers: t.timers, tzOffsetMinutes: () => 0 });
  tracker.attach(pipeline);
  const heard: string[] = [];
  tracker.subscribe((s) => heard.push(`${s.id}:${s.state}`));
  const send = (draft: Draft, ts: number) => {
    pipeline.submit({ draft, ts });
    while (tasks.length > 0) tasks.shift()?.();
  };
  return { store, clock, pipeline, tracker, send, heard, ...t };
}

const base = (sessionId = 's1') => ({ sessionId, agent: 'claude-code' as const, channel: 'hook' as const });
const started = (cwd: string, sessionId = 's1', source: 'startup' | 'resume' = 'startup'): Draft => ({
  ...base(sessionId),
  kind: 'session.started',
  source,
  cwd,
  model: 'model-a',
});
const prompt = (sessionId = 's1'): Draft => ({
  ...base(sessionId),
  kind: 'prompt.submitted',
  length: 5,
  preview: 'hello',
});
const request = (id: string): Draft => ({
  ...base(),
  channel: 'otel',
  kind: 'usage.request',
  requestId: id,
  model: 'model-a',
  inputTokens: 1000,
  outputTokens: 500,
  cacheReadTokens: 2000,
  cacheWriteTokens: 100,
});

describe('[BRM-OTURUM] project resolution', () => {
  it('a session belongs to the git root above its folder, or to the folder itself', () => {
    expect(findProjectRoot('/Users/demo/shop/api/src', exists)).toBe('/Users/demo/shop');
    expect(findProjectRoot('/Users/demo/notes', exists)).toBe('/Users/demo/notes');
    expect(findProjectRoot('C:\\Users\\demo\\shop\\api', (p) => p === 'C:\\Users\\demo\\shop\\.git')).toBe(
      'C:\\Users\\demo\\shop',
    );
    expect(resolve('/Users/demo/shop/api')).toEqual({
      id: projectId('/Users/demo/shop', 'linux'),
      root: '/Users/demo/shop',
      name: 'shop',
    });
  });

  it('[GUV-YEREL] a network folder from a payload is never looked up: it is its own root', () => {
    const asked: string[] = [];
    const spy = (p: string) => {
      asked.push(p);
      return true;
    };
    expect(findProjectRoot('\\\\attacker.example\\share\\proj', spy)).toBe('\\\\attacker.example\\share\\proj');
    // Corrected (A6): this was '/attacker.example/share/proj', the folder resolved by POSIX rules,
    // which fold the leading `//` into one `/`. That root no longer reads as a network path, so every
    // later guard that refuses one (the map's root guard, the plan and task readers) would take it
    // for a local folder. The root is now kept as given, as the `\\` form above always was.
    expect(findProjectRoot('//attacker.example/share/proj', spy)).toBe('//attacker.example/share/proj');
    expect(findProjectRoot('\\\\?\\UNC\\attacker.example\\share', spy)).toBe('\\\\?\\UNC\\attacker.example\\share');
    // The NT forms, in either slash and any case: kept as given, nothing asked.
    for (const nt of [
      '\\??\\UNC\\attacker.example\\share\\proj',
      '/??/UNC/attacker.example/share/proj',
      '\\??/unc/attacker.example/share',
      '//?/UNC/attacker.example/share',
      '//?/unc/attacker.example/share',
    ])
      expect(findProjectRoot(nt, spy)).toBe(nt);
    expect(resolveProject('\\\\attacker.example\\share\\proj', { exists: spy, platform: 'win32' }).name).toBe('proj');
    expect(resolveProject('/??/UNC/attacker.example/share/proj', { exists: spy, platform: 'linux' }).root).toBe(
      '/??/UNC/attacker.example/share/proj',
    );
    expect(asked).toEqual([]);
    // Importing from a network folder is refused before anything is read.
    expect(ImportRequest.safeParse({ dir: '\\\\attacker.example\\share' }).success).toBe(false);
    expect(ImportRequest.safeParse({ dir: '//attacker.example/share' }).success).toBe(false);
    expect(ImportRequest.safeParse({ dir: '/??/UNC/attacker.example/share' }).success).toBe(false);
    expect(ImportRequest.safeParse({ dir: '/\\attacker.example\\share' }).success).toBe(false);
    expect(ImportRequest.safeParse({ dir: 'C:\\Users\\demo\\.claude\\projects' }).success).toBe(true);
    expect(ImportRequest.safeParse({ dir: '/Users/demo/.claude/projects' }).success).toBe(true);
  });

  it.each<[string, boolean]>([
    // Network and device paths: two slashes of either kind, or the NT `??` prefix, in any case.
    ['\\\\server\\share', true],
    ['//server/share', true],
    ['\\/server/share', true],
    ['/\\server\\share', true],
    ['\\\\?\\UNC\\server\\share', true],
    ['//?/UNC/server/share', true],
    ['\\\\?\\unc\\server\\share', true],
    ['\\??\\UNC\\server\\share', true],
    ['/??/UNC/server/share', true],
    ['\\??/unc/server/share', true],
    ['/??\\Unc\\server', true],
    ['\\??\\C:\\Users', true],
    ['\\\\.\\pipe\\x', true],
    ['\\\\?\\C:\\Users', true],
    // Local paths, and strings that only look alike.
    ['C:\\Users\\demo', false],
    ['c:/users/demo', false],
    ['/Users/demo', false],
    ['\\Users\\demo', false],
    ['/x', false],
    ['\\?\\x', false],
    ['/?/x', false],
    ['/???/x', false],
    ['??/x', false],
    ['', false],
  ])('[GUV-YEREL] isRemotePath(%j) is %s', (p, remote) => {
    expect(isRemotePath(p)).toBe(remote);
  });

  it('one folder is one project however its path is spelled', () => {
    expect(normalizeRoot('C:\\Users\\Demo\\Shop\\', 'win32')).toBe('c:/users/demo/shop');
    expect(normalizeRoot('C:\\', 'win32')).toBe('c:/');
    expect(normalizeRoot('/Users/Demo/Shop/', 'darwin')).toBe('/users/demo/shop');
    expect(normalizeRoot('/home/Demo/Shop/', 'linux')).toBe('/home/Demo/Shop');
    expect(projectId('C:\\Users\\Demo\\Shop', 'win32')).toBe(projectId('c:/users/demo/shop/', 'win32'));
    expect(projectId('/home/Demo/shop', 'linux')).not.toBe(projectId('/home/demo/shop', 'linux'));
    expect(projectId('/home/demo/shop', 'linux')).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe('[BRM-OTURUM] session tracker', () => {
  it('a burst of events is reduced once, after the debounce, into session and project rows', () => {
    const { store, send, pending, fire, heard } = setup();
    send(started('/Users/demo/shop/api'), T0);
    send(prompt(), T0 + 1000);
    expect(pending).toHaveLength(1);
    expect(store.getSession('s1')).toBeUndefined();
    fire();
    const id = projectId('/Users/demo/shop', 'linux');
    expect(store.getSession('s1')).toMatchObject({
      id: 's1',
      projectId: id,
      agent: 'claude-code',
      cwd: '/Users/demo/shop/api',
      model: 'model-a',
      startedAt: T0,
      state: 'working',
      summary: { id: 's1', projectId: id, state: 'working', turns: 1 },
    });
    expect(store.getProject(id)).toEqual({
      id,
      root: '/Users/demo/shop',
      name: 'shop',
      firstSeen: T0,
      lastSeen: T0 + 1000,
    });
    expect(heard).toEqual(['s1:working']);
  });

  it('only a real change is written and heard', () => {
    const { tracker, send, fire, heard } = setup();
    send(started('/Users/demo/notes'), T0);
    fire();
    tracker.flush();
    tracker.sweep();
    expect(heard).toEqual(['s1:working']);
  });

  it('usage is rolled up per model and day in the user time zone, with the price-table cost', () => {
    const store = new MemoryStore();
    const { send, fire } = setup(store);
    send(started('/Users/demo/notes'), T0);
    send(request('r1'), T0 + 1000);
    fire();
    // (1000·1 + 100·2 + 2000·0.5 + 500·4) / 1e6 = 0.0042 USD
    expect(store.usage('s1')).toEqual([
      {
        sessionId: 's1',
        model: 'model-a',
        day: '2026-11-20',
        inputTokens: 1000,
        outputTokens: 500,
        cacheReadTokens: 2000,
        cacheCreationTokens: 100,
        costUsd: 0.0042,
        sourceChannel: 'otel',
        costProvenance: 'estimated',
      },
    ]);
    // 13 hours west of UTC, 12:00Z is 23:00 the day before.
    const west = new MemoryStore();
    const clock = new FixedClock(T0);
    const tasks: Array<() => void> = [];
    const pipeline = new Pipeline({ store: west, clock, ids: new SeqSource('W'), schedule: (r) => tasks.push(r) });
    const t = manualTimers();
    const tracker = new SessionTracker({
      store: west,
      clock,
      pricing,
      resolve,
      timers: t.timers,
      tzOffsetMinutes: () => -780,
    });
    tracker.attach(pipeline);
    pipeline.submit({ draft: request('r2'), ts: T0 });
    while (tasks.length > 0) tasks.shift()?.();
    t.fire();
    expect(west.usage('s1').map((r) => r.day)).toEqual(['2026-11-19']);
  });

  it('a quiet session turns silent after 5 minutes and ended after 30, then leaves memory', () => {
    const { store, clock, tracker, send, fire, heard } = setup();
    send(started('/Users/demo/notes'), T0);
    send(prompt(), T0 + 1000);
    fire();
    clock.set(T0 + 6 * MIN);
    tracker.sweep();
    expect(store.getSession('s1')?.state).toBe('silent');
    clock.set(T0 + 31 * MIN);
    tracker.sweep();
    expect(store.getSession('s1')).toMatchObject({ state: 'ended', endedAt: T0 + 1000 });
    expect(tracker.openSessions()).toEqual([]);
    expect(heard).toEqual(['s1:working', 's1:silent', 's1:ended']);
  });

  it('a resumed session is read back from the store and opens again', () => {
    const { store, clock, tracker, send, fire } = setup();
    send(started('/Users/demo/notes'), T0);
    fire();
    clock.set(T0 + 40 * MIN);
    tracker.sweep();
    expect(store.getSession('s1')?.state).toBe('ended');
    send(started('/Users/demo/notes', 's1', 'resume'), T0 + 41 * MIN);
    fire();
    expect(store.getSession('s1')).toMatchObject({ state: 'working', startedAt: T0 });
    expect(tracker.openSessions()).toEqual(['s1']);
  });

  it('after a restart, sessions a previous run left open are closed by resume()', () => {
    const store = new MemoryStore();
    const first = setup(store);
    first.send(started('/Users/demo/notes'), T0);
    first.fire();
    expect(store.getSession('s1')?.state).toBe('working');
    const later = new FixedClock(T0 + 2 * 60 * MIN);
    const tracker = new SessionTracker({ store, clock: later, pricing, resolve, timers: manualTimers().timers });
    tracker.resume();
    expect(store.getSession('s1')).toMatchObject({ state: 'ended', endedAt: T0 });
    expect(tracker.openSessions()).toEqual([]);
  });

  it('rate limits from the status line become limit samples, once per stored snapshot', () => {
    const { store, send } = setup();
    const snapshot: Draft = {
      ...base(),
      channel: 'statusline',
      kind: 'usage.snapshot',
      rateLimits: [{ kind: 'five_hour', usedPct: 23.5, resetsAt: T0 + 3 * 60 * MIN }],
    };
    send(snapshot, T0);
    expect(store.limitSamples('five_hour')).toEqual([
      {
        ts: T0,
        kind: 'five_hour',
        usedPct: 23.5,
        resetsAt: T0 + 3 * 60 * MIN,
        agent: 'claude-code',
        channel: 'statusline',
      },
    ]);
    // Snapshots have no dedupe key: every status line call is a stored snapshot of its own, and
    // each one gives exactly one sample per window, two windows giving two.
    send({ ...snapshot, rateLimits: [...snapshot.rateLimits, { kind: 'seven_day', usedPct: 4 }] }, T0 + MIN);
    expect(store.limitSamples('five_hour').map((s) => s.ts)).toEqual([T0, T0 + MIN]);
    expect(store.limitSamples('seven_day').map((s) => s.usedPct)).toEqual([4]);
  });
});

describe('[ENT-DEPO] retention', () => {
  it('the sweep drops events older than 90 days at most once an hour and keeps the rollups', () => {
    const store = new MemoryStore();
    const old = setup(store, new FixedClock(T0 - 100 * DAY));
    old.send(started('/Users/demo/notes', 'old'), T0 - 100 * DAY);
    old.send({ ...request('r0'), sessionId: 'old' }, T0 - 100 * DAY + 1000);
    old.fire();
    expect(store.usage('old')).toHaveLength(1);
    const { tracker, clock, send } = setup(store, new FixedClock(T0), 'N');
    send(started('/Users/demo/notes', 'new'), T0);
    let purges = 0;
    const purge = store.purgeEvents.bind(store);
    store.purgeEvents = (before: number) => {
      purges++;
      return purge(before);
    };
    tracker.sweep();
    expect(store.countEvents({ sessionId: 'old' })).toBe(0);
    expect(store.countEvents({ sessionId: 'new' })).toBe(1);
    expect(store.usage('old')).toHaveLength(1);
    clock.set(T0 + 30 * MIN);
    tracker.sweep();
    clock.set(T0 + 61 * MIN);
    tracker.sweep();
    expect(purges).toBe(2);
  });
});
