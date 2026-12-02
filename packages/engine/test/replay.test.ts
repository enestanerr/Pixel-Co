// group: TKR-OYNAT
// The three handmade flows in fixtures/replays (docs/19 §6) played through the real intake
// routes into a fresh store, the clock set to each line's recorded time. Played twice, once with
// the tracker's own debounce and once flushed only at the end, a flow leaves the same events,
// sessions, projects, usage and limit samples (docs/05 §7). The totals below are added up by
// hand from the values written into the flow files; no agent session log is involved (İ-04).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { claudeCodePricing } from '@seyir/adapters';
import { FixedClock, parseReplay, type ReplayLine, SeqSource, SessionSummary } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { httpSender, MIN_WAIT_MS, replay } from '../src/replay/replay.ts';
import { createApp, listen } from '../src/server/app.ts';
import { resolveProject } from '../src/sessions/project.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { SqliteStore } from '../src/store/sqlite-store.ts';
import type { Timers } from '../src/timers.ts';

const DIR = fileURLToPath(new URL('../../../fixtures/replays/', import.meta.url));
const T0 = 1_795_176_000_000;
const TOKEN = 'tkr-oynat-test-token-0123456789abcdef';
const FEATURE = '7d1e2f30-0001-4a5b-8c6d-000000000001';
const FIX = '7d1e2f30-0002-4a5b-8c6d-000000000002';
const SUBAGENT = '7d1e2f30-0003-4a5b-8c6d-000000000003';

/** A tracker that never re-reduces on its own: only the explicit flush at the end counts. */
const never: Timers = { set: () => 0, clear: () => {} };

let tmp: string;
let n: number;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oynat-'));
  n = 0;
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

function read(name: string): ReplayLine[] {
  const parsed = parseReplay(fs.readFileSync(path.join(DIR, name), 'utf8'));
  expect(parsed.invalid).toEqual([]);
  return parsed.lines;
}

async function rig(timers?: Timers) {
  const clock = new FixedClock(T0);
  n += 1;
  const store = SqliteStore.open(path.join(tmp, `run-${n}.db`), { clock });
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E') });
  const tracker = new SessionTracker({
    store,
    clock,
    pricing: claudeCodePricing,
    resolve: (cwd) => resolveProject(cwd, { exists: () => false, platform: 'linux' }),
    ...(timers ? { timers } : {}),
  });
  tracker.attach(pipeline);
  let port = 0;
  const server = await listen(createApp({ token: TOKEN, port: () => port, pipeline }).fetch, 0);
  port = server.port;
  return {
    store,
    tracker,
    port,
    async play(lines: readonly ReplayLine[]) {
      const report = await replay(lines, {
        send: httpSender({ port, token: TOKEN }),
        sleep: async () => {},
        before: (line) => clock.set(line.ts),
      });
      await pipeline.idle();
      tracker.flush();
      return report;
    },
    summary(id: string): SessionSummary {
      return SessionSummary.parse(store.getSession(id)?.summary);
    },
    snapshot() {
      return {
        events: store.events({ order: 'ts-asc' }),
        sessions: store.sessions(),
        projects: store.projects(),
        usage: store.usage(),
        limits: store.limitSamples(),
      };
    },
    async close() {
      await server.close();
      tracker.dispose();
      store.close();
    },
  };
}

async function twice(name: string) {
  const lines = read(name);
  const first = await rig();
  const report = await first.play(lines);
  const second = await rig(never);
  await second.play(lines);
  expect(second.snapshot()).toEqual(first.snapshot());
  await second.close();
  return { lines, report, run: first };
}

describe('[TKR-OYNAT] handmade flows', () => {
  it('a short feature turn: four tools, three requests, one turn, ended', async () => {
    const { lines, report, run } = await twice('ozellik-ekleme.jsonl');
    expect(report).toEqual({ sent: lines.length, failed: 0, skipped: 0 });
    const s = run.summary(FEATURE);
    expect(s).toMatchObject({
      agent: 'claude-code',
      cwd: '/Users/demo/shop',
      model: 'claude-opus-5-5',
      state: 'ended',
      startedAt: T0,
      endedAt: T0 + 40_000,
      turns: 1,
      connection: { hook: true, otel: true, statusline: true, mod: false, mcp: false },
    });
    // 1500 + 900 + 700, 220 + 610 + 380, 12 000 + 18 000 + 21 000, 3000 + 1200 + 0.
    expect(s.usage).toMatchObject({
      input: 3100,
      output: 1210,
      cacheRead: 51_000,
      cacheWrite: 4200,
      requests: 3,
      channel: 'otel',
    });
    // 0.021 + 0.0335 + 0.0198
    expect(s.usage.costUsd).toBeCloseTo(0.0743, 9);
    const tools = run.store.events({ sessionId: FEATURE, kinds: ['tool.finished'], order: 'ts-asc' });
    expect(tools.map((e) => (e.kind === 'tool.finished' ? [e.tool, e.ok] : []))).toEqual([
      ['Read', true],
      ['Edit', true],
      ['Write', true],
      ['Bash', true],
    ]);
    expect(run.store.projects().map((p) => p.name)).toEqual(['shop']);
    expect(
      run.store
        .limitSamples()
        .map((l) => l.usedPct)
        .sort((a, b) => a - b),
    ).toEqual([18, 32.5]);
    await run.close();
  });

  it('a failure and its fix: the failed build keeps its exit code, the turn waits for the user', async () => {
    const { lines, report, run } = await twice('hata-duzeltme.jsonl');
    expect(report).toEqual({ sent: lines.length, failed: 0, skipped: 0 });
    const s = run.summary(FIX);
    expect(s).toMatchObject({ cwd: '/Users/demo/notes', model: 'claude-sonnet-5-5', state: 'waiting-user', turns: 1 });
    expect(s.endedAt).toBeUndefined();
    // 1100 + 800 + 600, 180 + 420 + 150, 9000 + 14 000 + 16 000, 2500 + 900 + 0.
    expect(s.usage).toMatchObject({ input: 2500, output: 750, cacheRead: 39_000, cacheWrite: 3400, requests: 3 });
    expect(Object.keys(s.usage.byModel)).toEqual(['claude-sonnet-5-5']);
    // 0.015 + 0.024 + 0.012
    expect(s.usage.costUsd).toBeCloseTo(0.051, 9);
    const tools = run.store.events({ sessionId: FIX, kinds: ['tool.finished'], order: 'ts-asc' });
    expect(
      tools.map((e) => (e.kind === 'tool.finished' ? { tool: e.tool, ok: e.ok, exitCode: e.exitCode } : {})),
    ).toEqual([
      { tool: 'Bash', ok: false, exitCode: 2 },
      { tool: 'Read', ok: true, exitCode: undefined },
      { tool: 'Edit', ok: true, exitCode: undefined },
      { tool: 'Bash', ok: true, exitCode: undefined },
    ]);
    await run.close();
  });

  it('a subagent and a permission wait: waiting while asked, the subagent counted on its own', async () => {
    const lines = read('alt-ajan-izin.jsonl');
    // Up to the notification that follows the permission request (+15.7 s), then the rest.
    const asked = lines.findIndex((l) => (l.body as { hook_event_name?: string }).hook_event_name === 'Notification');
    expect(asked).toBe(15);
    const run = await rig(never);
    expect(await run.play(lines.slice(0, asked + 1))).toEqual({ sent: 16, failed: 0, skipped: 0 });
    expect(run.summary(SUBAGENT)).toMatchObject({ state: 'waiting-permission', waitingSince: T0 + 15_600 });
    expect(await run.play(lines.slice(asked + 1))).toEqual({ sent: 5, failed: 0, skipped: 0 });

    const s = run.summary(SUBAGENT);
    expect(s).toMatchObject({ state: 'ended', endedAt: T0 + 45_000, turns: 1 });
    expect(s.waitingSince).toBeUndefined();
    expect(s.subagents).toHaveLength(1);
    expect(s.subagents[0]).toMatchObject({
      id: 'a7c3e9f1',
      type: 'Explore',
      state: 'done',
      startedAt: T0 + 6700,
      endedAt: T0 + 12_500,
      toolCalls: 2,
    });
    // 1300 + 2000 + 900 + 500, 260 + 300 + 240 + 160, 10 000 + 0 + 16 000 + 18 000, 2800 + 4000 + 600 + 0.
    expect(s.usage).toMatchObject({ input: 4700, output: 960, cacheRead: 44_000, cacheWrite: 7400, requests: 4 });
    // Input + output + cache write per source: main (1300+260+2800) + (900+240+600) + (500+160),
    // subagent 2000 + 300 + 4000.
    expect(s.usage.bySource).toEqual({ main: 6760, subagent: 6300, auxiliary: 0 });
    // 0.018 + 0.009 + 0.016 + 0.011
    expect(s.usage.costUsd).toBeCloseTo(0.054, 9);
    const inside = run.store
      .events({ sessionId: SUBAGENT, kinds: ['tool.finished'], order: 'ts-asc' })
      .map((e) => [e.kind === 'tool.finished' ? e.tool : '', e.agentId]);
    expect(inside).toEqual([
      ['Read', 'a7c3e9f1'],
      ['Grep', 'a7c3e9f1'],
      ['Task', undefined],
      ['Bash', undefined],
    ]);

    // The same flow in one go, with the tracker's own debounce, ends the same.
    const whole = await rig();
    await whole.play(lines);
    expect(whole.snapshot()).toEqual(run.snapshot());
    await whole.close();
    await run.close();
  });
});

describe('[TKR-OYNAT] replay pacing', () => {
  it('waits the gaps at the given speed, skips paths that are not intake paths, counts failures', async () => {
    const line = (ts: number, endpoint: string): ReplayLine => ({ ts, endpoint, body: {} });
    const lines = [
      line(T0, '/ingest/claude-code/hooks'),
      line(T0 + 4000, '/ingest/otlp/v1/logs'),
      line(T0 + 5000, '/ingest/nowhere'),
      line(T0 + 9000, '/ingest/claude-code/statusline'),
    ];
    const waited: number[] = [];
    const seen: number[] = [];
    const statuses = [204, 500, undefined];
    const report = await replay(lines, {
      speed: 4,
      startAt: T0 + 60_000,
      sleep: async (ms) => {
        waited.push(ms);
      },
      send: async (l) => {
        seen.push(l.ts);
        return statuses.shift();
      },
    });
    expect(report).toEqual({ sent: 1, failed: 2, skipped: 1 });
    // 4000 / 4 and (9000 - 5000) / 4; the skipped line does not wait.
    expect(waited).toEqual([1000, 1000]);
    // Moved to start a minute later, the gaps shrunk four times: 4000 / 4 and 9000 / 4.
    expect(seen).toEqual([T0 + 60_000, T0 + 61_000, T0 + 62_250]);
  });

  it('gaps shorter than a clock tick are added up and waited together, so a fast replay keeps its pace', async () => {
    const lines = Array.from(
      { length: 10 },
      (_, i): ReplayLine => ({
        ts: T0 + i * 5,
        endpoint: '/ingest/claude-code/hooks',
        body: {},
      }),
    );
    const waited: number[] = [];
    const report = await replay(lines, {
      sleep: async (ms) => {
        waited.push(ms);
      },
      send: async () => 204,
    });
    expect(report.sent).toBe(10);
    // Gaps of 5 ms: a wait once 20 ms are owed, twice in 45 ms; the last 5 ms are not worth a wait.
    expect(waited).toEqual([20, 20]);
    expect(MIN_WAIT_MS).toBe(16);
  });

  it('a wrong token or a closed port is a failure, not a crash, and nothing is stored', async () => {
    const run = await rig(never);
    const lines = read('ozellik-ekleme.jsonl').slice(0, 2);
    const wrong = await replay(lines, { send: httpSender({ port: run.port, token: 'wrong' }), sleep: async () => {} });
    expect(wrong).toEqual({ sent: 0, failed: 2, skipped: 0 });
    expect(run.store.events()).toEqual([]);
    const port = run.port;
    await run.close();
    const closed = await replay(lines, { send: httpSender({ port, token: TOKEN }, 500), sleep: async () => {} });
    expect(closed).toEqual({ sent: 0, failed: 2, skipped: 0 });
  });
});
