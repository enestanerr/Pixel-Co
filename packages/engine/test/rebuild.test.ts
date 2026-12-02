// group: TKR-OYNAT, GUV-YEREL
// `doctor --rebuild` (docs/05 §5, decision 0017 m.6): summaries and usage rollups written again
// from the stored events. Rows are replaced, not dropped first: a day whose events the retention
// period already removed keeps its total. The engine's lock is held for the whole rebuild (G4,
// A3 audit). The expected numbers are worked out by hand from the events below.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { claudeCodePricing } from '@seyir/adapters';
import { type Draft, envVar, FixedClock, SeqSource, SessionSummary } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findEngine } from '../src/client/client.ts';
import { forwardTarget } from '../src/client/forward.ts';
import { DB_FILE } from '../src/files.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { readLock, takeLock } from '../src/runtime/lock.ts';
import { rebuildStore } from '../src/runtime/rebuild.ts';
import { loadOrCreateToken } from '../src/server/token.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { SqliteStore } from '../src/store/sqlite-store.ts';
import type { UsageRollupRow } from '../src/store/store.ts';

const SEC = 1000;
const DAY = 24 * 60 * 60 * SEC;
// Noon UTC: the same calendar day in every time zone from UTC-11 to UTC+11.
const T0 = Date.UTC(2026, 10, 15, 12, 0, 0);

let tmp: string;
let home: string;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rebuild-'));
  home = path.join(tmp, 'home');
  fs.mkdirSync(home);
});
afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

const base = { sessionId: 's1', agent: 'claude-code' as const, channel: 'hook' as const };
const flow: Array<[Draft, number]> = [
  [{ ...base, kind: 'session.started', source: 'startup', cwd: '/Users/demo/shop', model: 'model-a' }, T0],
  [{ ...base, kind: 'prompt.submitted', length: 5, preview: 'hello' }, T0 + SEC],
  [
    {
      ...base,
      channel: 'otel',
      kind: 'usage.request',
      requestId: 'r1',
      model: 'model-a',
      inputTokens: 1000,
      outputTokens: 500,
      cacheReadTokens: 2000,
      cacheWriteTokens: 100,
    },
    T0 + 2 * SEC,
  ],
  [{ ...base, kind: 'turn.completed', backgroundTasks: 0 }, T0 + 5 * SEC],
];

/** The day of an older session whose events the retention period removed: only its total is left. */
const OLD: UsageRollupRow = {
  sessionId: 'old',
  model: 'model-a',
  day: '2026-07-01',
  inputTokens: 40,
  outputTokens: 30,
  cacheReadTokens: 20,
  cacheCreationTokens: 10,
  sourceChannel: 'otel',
};

function writeStore(): void {
  const clock = new FixedClock(T0);
  const store = SqliteStore.open(path.join(home, DB_FILE), { clock });
  try {
    const tasks: Array<() => void> = [];
    const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: (run) => tasks.push(run) });
    const tracker = new SessionTracker({ store, clock, pricing: claudeCodePricing, tzOffsetMinutes: () => 0 });
    tracker.attach(pipeline);
    for (const [draft, ts] of flow) {
      clock.set(ts);
      pipeline.submit({ draft, ts });
      while (tasks.length > 0) tasks.shift()?.();
    }
    tracker.flush();
    store.upsertUsage(OLD);
    // The derived rows go wrong (an older version's rules, a bad write); the events are right.
    store.upsertUsage({ ...(store.usage('s1')[0] as UsageRollupRow), inputTokens: 999_999 });
    const row = store.getSession('s1');
    if (!row) throw new Error('no session row');
    store.upsertSession({ ...row, summary: { ...(row.summary as object), activeMs: 1, turns: 7 } });
  } finally {
    store.close();
  }
}

function read() {
  const store = SqliteStore.open(path.join(home, DB_FILE), { clock: new FixedClock(T0 + DAY) });
  try {
    return {
      summary: SessionSummary.parse(store.getSession('s1')?.summary),
      s1: store.usage('s1'),
      old: store.usage('old'),
    };
  } finally {
    store.close();
  }
}

describe('[TKR-OYNAT] rebuild from the events', () => {
  it('writes the summary and usage again from the events and keeps the total of a purged day', () => {
    writeStore();
    expect(read().s1[0]?.inputTokens).toBe(999_999);

    const result = rebuildStore(home, { clock: new FixedClock(T0 + DAY) });
    expect(result).toEqual({ sessions: 1, events: 4 });

    const after = read();
    // Active time: start → prompt 1 s, prompt → request 1 s, request → end of turn 3 s, all while
    // working with nothing open (under the two-minute idle cap); after the turn it waits: 5 s.
    expect(after.summary.activeMs).toBe(5 * SEC);
    expect(after.summary.turns).toBe(1);
    expect(after.s1).toHaveLength(1);
    expect(after.s1[0]).toMatchObject({
      model: 'model-a',
      day: '2026-11-15',
      inputTokens: 1000,
      outputTokens: 500,
      cacheReadTokens: 2000,
      cacheCreationTokens: 100,
      sourceChannel: 'otel',
    });
    // No event of the old session is left; its day keeps the total it had.
    expect(after.old).toEqual([OLD]);
  });
});

describe('[GUV-YEREL] rebuild and the engine lock', () => {
  it('holds a maintenance lock while it writes, so no client or hook finds an engine to send the token to', () => {
    writeStore();
    loadOrCreateToken(home);
    const env = { [envVar.home]: home };
    let during: unknown;
    let engine: unknown = 'not asked';
    let forward: unknown = 'not asked';
    rebuildStore(home, {
      clock: new FixedClock(T0 + DAY),
      onLocked: () => {
        during = readLock(home);
        engine = findEngine(home);
        forward = forwardTarget(env, tmp);
      },
    });
    // Before A13 this lock carried port 1 and both found an "engine" there (security finding G3).
    expect(during).toEqual({ pid: process.pid, port: 0, startedAt: T0 + DAY, version: 'rebuild', maintenance: true });
    expect(engine).toBeUndefined();
    expect(forward).toBeUndefined();
    expect(readLock(home)).toBeUndefined();
    // The same token with an engine's lock is found: the lookup itself works here.
    const engineLock = { pid: process.ppid, port: 47_000, startedAt: T0, version: '0.0.0' };
    expect(takeLock(home, engineLock)).toEqual({ ok: true });
    expect(findEngine(home)).toMatchObject({ port: 47_000, pid: process.ppid });
    expect(forwardTarget(env, tmp)).toMatchObject({ port: 47_000 });
  });

  it('is refused while another live process holds the lock, and leaves that lock alone', () => {
    writeStore();
    const holder = { pid: process.ppid, port: 47_000, startedAt: T0, version: '0.0.0' };
    expect(takeLock(home, holder)).toEqual({ ok: true });
    expect(() => rebuildStore(home, { clock: new FixedClock(T0 + DAY) })).toThrow(
      expect.objectContaining({ code: 'already-running' }),
    );
    expect(readLock(home)).toEqual(holder);
    expect(read().s1[0]?.inputTokens).toBe(999_999);
  });
});
