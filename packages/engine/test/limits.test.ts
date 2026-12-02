// group: BRM-TAHMIN, ENT-API
// Limit forecasts and a session's pace (docs/09 §1.5, §5–6; docs/18 §3). The forecaster runs on
// hand-made readings and the test clock. Expected times are worked out by hand beside each check.
import { type Draft, FixedClock, LimitsReport, SeqSource, SessionPace } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { LimitForecaster, thinReadings } from '../src/limits/forecaster.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { createApp } from '../src/server/app.ts';
import { resolveProject } from '../src/sessions/project.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { MemoryStore } from '../src/store/index.ts';

const T0 = 1_795_176_000_000;
const S = 1000;
const MIN = 60 * S;
const H = 60 * MIN;
const PORT = 47322;
const TOKEN = 'l'.repeat(43);

function forecaster(at = T0) {
  const clock = new FixedClock(at);
  const store = new MemoryStore();
  const limits = new LimitForecaster({ store, clock });
  const read = (ts: number, usedPct: number, resetsAt?: number, kind = 'five_hour') =>
    store.addLimitSample({
      ts,
      kind,
      usedPct,
      agent: 'claude-code',
      channel: 'statusline',
      ...(resetsAt === undefined ? {} : { resetsAt }),
    });
  const forecast = (kind = 'five_hour') => limits.windows().find((w) => w.kind === kind)?.forecast;
  return { clock, store, limits, read, forecast };
}

// 10, 12, 14, 16 % at 0, 5, 10, 15 min; the window resets at 5 h. Every pair rises 2 points in
// 5 minutes: 24 points an hour, so the quartiles agree. 84 points left at 15 min take 210 min:
// full at 225 min, 75 min before the reset.
function steadyRise() {
  const f = forecaster(T0 + 15 * MIN);
  for (const [i, pct] of [10, 12, 14, 16].entries()) f.read(T0 + i * 5 * MIN, pct, T0 + 5 * H);
  return f;
}
const STEADY = {
  ok: true,
  pctPerHour: expect.closeTo(24, 9),
  hitsAt: T0 + 225 * MIN,
  earliest: T0 + 225 * MIN,
  latest: T0 + 225 * MIN,
  verdict: 'before-reset',
  shortfallMs: 75 * MIN,
  samples: 4,
  lookbackMs: 45 * MIN,
  at: T0 + 15 * MIN,
};

describe('[BRM-TAHMIN] limit forecast of a window (docs/09 §5)', () => {
  it('a steady rise: full 75 minutes before the reset, on four readings of the last 45 minutes', () => {
    expect(steadyRise().forecast()).toEqual(STEADY);
  });

  it('a window with no reset time, read over the last day: the rise is 0.5 points an hour', () => {
    // A reading every 30 s for a day: 2,881 readings from 10 % to 22 %. They are thinned for the
    // fit; the basis still counts them all. 78 points left at 0.5 an hour: 156 h after the last.
    const f = forecaster(T0 + 24 * H);
    for (let i = 0; i <= 2880; i++) f.read(T0 + i * 30 * S, 10 + i / 240, undefined, 'seven_day');
    const out = f.forecast('seven_day');
    expect(out).toMatchObject({ ok: true, verdict: 'unknown-reset', samples: 2881, lookbackMs: 24 * H });
    if (!out?.ok) throw new Error('no forecast');
    expect(out.pctPerHour).toBeCloseTo(0.5, 9);
    expect(Math.abs(out.hitsAt - (T0 + 180 * H))).toBeLessThanOrEqual(1);
    expect(out).not.toHaveProperty('shortfallMs');
  });

  it('readings from before a reset are left out; a passed reset time says nothing is known yet', () => {
    const f = steadyRise();
    // A new window: 2 % with a new reset time. Only that reading counts: too few.
    f.clock.set(T0 + 16 * MIN);
    f.read(T0 + 16 * MIN, 2, T0 + 10 * H);
    expect(f.forecast()).toEqual({ ok: false, reason: 'too-few-samples' });
    // No reading since, and the reset time has passed.
    f.clock.set(T0 + 10 * H + MIN);
    expect(f.forecast()).toEqual({ ok: false, reason: 'no-data' });
  });

  it('a reading too old for the last 45 minutes: more work is needed, not a first reading', () => {
    const f = forecaster(T0 + H);
    f.read(T0, 30, T0 + 3 * H);
    expect(f.forecast()).toEqual({ ok: false, reason: 'too-few-samples' });
  });

  it('flat readings: not rising', () => {
    const f = forecaster(T0 + 15 * MIN);
    for (let i = 0; i < 4; i++) f.read(T0 + i * 5 * MIN, 40, T0 + 5 * H);
    expect(f.forecast()).toEqual({ ok: false, reason: 'not-rising' });
  });
});

describe('[BRM-TAHMIN] the shown forecast does not flicker (docs/09 §1.5)', () => {
  it('a new reading within 30 seconds keeps the forecast as it is', () => {
    const f = steadyRise();
    expect(f.forecast()).toEqual(STEADY);
    f.clock.set(T0 + 15 * MIN + 10 * S);
    f.read(T0 + 15 * MIN + 10 * S, 16.1, T0 + 5 * H);
    expect(f.forecast()).toEqual(STEADY);
  });

  it('worked out again after 30 seconds, a change of less than a tenth keeps the shown one', () => {
    // At 15:40 with 16.1 % at 15:10 too: the pairwise median stays 0.4 a minute. Full at
    // 15:10 + 83.9 / 0.4 = 224:55, 209.25 min away against the shown 209.33: far less than a tenth.
    const f = steadyRise();
    f.forecast();
    f.read(T0 + 15 * MIN + 10 * S, 16.1, T0 + 5 * H);
    f.clock.set(T0 + 15 * MIN + 40 * S);
    expect(f.forecast()).toEqual(STEADY);
  });

  it('a pace that moved by more than a tenth replaces it', () => {
    // 22 % at 16 min and 28 % at 17 min. The 15 pairwise slopes a minute, in order: six of 0.4,
    // then 0.75, 10/11, 18/17, 4/3, 4/3, 2, 6, 6, 6. Median (position 7) 10/11; quartiles
    // (positions 3.5 and 10.5) 0.4 and (4/3 + 2) / 2 = 5/3. 72 points left at 17 min:
    // 72 · 11/10 = 79.2 min, full at 96.2 min (79.2 min away against the shown 208). Earliest
    // 17 + 72 · 3/5 = 60.2 min; latest 17 + 72 / 0.4 = 197 min; 203.8 min before the reset.
    const f = steadyRise();
    f.forecast();
    f.read(T0 + 16 * MIN, 22, T0 + 5 * H);
    f.read(T0 + 17 * MIN, 28, T0 + 5 * H);
    f.clock.set(T0 + 17 * MIN);
    expect(f.forecast()).toEqual({
      ok: true,
      pctPerHour: expect.closeTo((10 / 11) * 60, 9),
      hitsAt: T0 + 96 * MIN + 12 * S,
      earliest: T0 + 60 * MIN + 12 * S,
      latest: T0 + 197 * MIN,
      verdict: 'before-reset',
      shortfallMs: 203 * MIN + 48 * S,
      samples: 6,
      lookbackMs: 45 * MIN,
      at: T0 + 17 * MIN,
    });
  });
});

describe('[BRM-TAHMIN] thinning keeps the last reading of each slot', () => {
  const rows = Array.from({ length: 10 }, (_, ts) => ({ ts }));
  it('ten readings into five slots of two', () => {
    expect(thinReadings(rows, 0, 10, 5).map((r) => r.ts)).toEqual([1, 3, 5, 7, 9]);
  });
  it('no more than the most: kept as they are', () => {
    expect(thinReadings(rows, 0, 10, 10).map((r) => r.ts)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
});

// ---------------------------------------------------------------- the routes

function rig() {
  const clock = new FixedClock(T0);
  const store = new MemoryStore();
  const queued: Array<() => void> = [];
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource('L'), schedule: (run) => queued.push(run) });
  const tracker = new SessionTracker({
    store,
    clock,
    pricing: () => undefined,
    resolve: (cwd) => resolveProject(cwd, { exists: (p) => p === '/Users/demo/shop/.git', platform: 'linux' }),
    timers: { set: () => 0, clear: () => {} },
  });
  tracker.attach(pipeline);
  const limits = new LimitForecaster({ store, clock });
  const app = createApp({ token: TOKEN, port: () => PORT, pipeline, api: { store, tracker, limits } });
  const send = (ts: number, draft: Record<string, unknown>, channel = 'hook') => {
    clock.set(ts);
    pipeline.submit({ draft: { sessionId: 's1', agent: 'claude-code', channel, ...draft } as Draft, ts });
    while (queued.length > 0) queued.shift()?.();
    tracker.flush();
  };
  const get = async (path: string) => {
    const res = await app.fetch(
      new Request(`http://127.0.0.1:${PORT}${path}`, {
        headers: { host: `127.0.0.1:${PORT}`, authorization: `Bearer ${TOKEN}` },
      }),
    );
    return { status: res.status, body: (await res.json()) as unknown };
  };
  return { clock, send, get };
}

const request = (input: number, output: number, cacheWrite: number, costUsd: number) => ({
  kind: 'usage.request',
  model: 'model-a',
  inputTokens: input,
  outputTokens: output,
  cacheReadTokens: 5000,
  cacheWriteTokens: cacheWrite,
  costUsd,
});

describe('[ENT-API] GET /limits carries the forecast', () => {
  it('four status line readings: the steady rise', async () => {
    const r = rig();
    r.send(T0 - S, { kind: 'session.started', source: 'startup', cwd: '/Users/demo/shop' });
    for (const [i, pct] of [10, 12, 14, 16].entries()) {
      r.send(
        T0 + i * 5 * MIN,
        { kind: 'usage.snapshot', rateLimits: [{ kind: 'five_hour', usedPct: pct, resetsAt: T0 + 5 * H }] },
        'statusline',
      );
    }
    const res = await r.get('/api/v1/limits');
    expect(res.status).toBe(200);
    expect(LimitsReport.parse(res.body)).toEqual({
      windows: [
        {
          kind: 'five_hour',
          usedPct: 16,
          resetsAt: T0 + 5 * H,
          measuredAt: T0 + 15 * MIN,
          agent: 'claude-code',
          source: 'statusline',
          forecast: STEADY,
        },
      ],
    });
  });
});

describe('[ENT-API] GET /sessions/:id/pace (docs/09 §6)', () => {
  it('the pace over the last ten minutes; no context fill known, so no turns left', async () => {
    // As in the core test: 900 tokens over five active minutes, $0.09: 180 a minute, $1.08 an hour.
    const r = rig();
    r.send(T0, { kind: 'session.started', source: 'startup', cwd: '/Users/demo/shop' });
    r.send(T0 + S, { kind: 'prompt.submitted', length: 4, preview: 'test' });
    r.send(T0 + 60 * S, request(100, 200, 300, 0.06), 'otel');
    r.send(T0 + 61 * S, {
      kind: 'tool.started',
      toolUseId: 'b1',
      tool: 'Bash',
      category: 'test',
      paths: [],
      shell: true,
    });
    r.send(T0 + 181 * S, { kind: 'tool.finished', toolUseId: 'b1', tool: 'Bash', ok: true, interrupted: false });
    r.send(T0 + 240 * S, request(200, 100, 0, 0.03), 'otel');
    r.send(T0 + 300 * S, { kind: 'turn.completed', backgroundTasks: 0 });
    r.clock.set(T0 + 10 * MIN);
    const res = await r.get('/api/v1/sessions/s1/pace');
    expect(res.status).toBe(200);
    expect(SessionPace.parse(res.body)).toEqual({
      sessionId: 's1',
      burn: {
        ok: true,
        tokensPerMin: 180,
        usdPerHour: expect.closeTo(1.08, 9),
        activeMs: 300 * S,
        requests: 2,
        windowMs: 10 * MIN,
      },
      context: { ok: false, reason: 'no-data' },
      at: T0 + 10 * MIN,
    });
  });

  it('an unknown session is 404', async () => {
    expect((await rig().get('/api/v1/sessions/nope/pace')).status).toBe(404);
  });

  it('asked again within 30 s it is the same; worked out again it moves only by a tenth (docs/09 §1.5)', async () => {
    const r = rig();
    r.send(T0, { kind: 'session.started', source: 'startup', cwd: '/Users/demo/shop' });
    r.send(T0 + S, { kind: 'prompt.submitted', length: 4, preview: 'test' });
    r.send(T0 + 60 * S, request(100, 200, 300, 0.06), 'otel');
    r.send(T0 + 61 * S, {
      kind: 'tool.started',
      toolUseId: 'b1',
      tool: 'Bash',
      category: 'test',
      paths: [],
      shell: true,
    });
    r.send(T0 + 181 * S, { kind: 'tool.finished', toolUseId: 'b1', tool: 'Bash', ok: true, interrupted: false });
    r.send(T0 + 240 * S, request(200, 100, 0, 0.03), 'otel');
    r.send(T0 + 300 * S, { kind: 'turn.completed', backgroundTasks: 0 });
    const pace = async (at: number) => {
      r.clock.set(at);
      return SessionPace.parse((await r.get('/api/v1/sessions/s1/pace')).body);
    };
    // At 5 min 30 s both requests and the five active minutes are in the window: 180 a minute.
    const first = await pace(T0 + 330 * S);
    expect(first.burn).toMatchObject({ ok: true, tokensPerMin: 180, activeMs: 300 * S, requests: 2 });
    expect(first.at).toBe(T0 + 330 * S);
    // 20 s later it is given as it is.
    expect(await pace(T0 + 350 * S)).toEqual(first);
    // At 10 min 10 s the window starts at 10 s: 900 tokens over 290 active seconds, 186.2 a
    // minute, 3.4% more: the shown pace stays, worked out at the new time.
    expect(await pace(T0 + 610 * S)).toEqual({ ...first, at: T0 + 610 * S });
    // At 12 min the window starts at 2 min: 300 tokens over 3 active minutes, 100 a minute.
    expect((await pace(T0 + 720 * S)).burn).toMatchObject({
      ok: true,
      tokensPerMin: 100,
      activeMs: 180 * S,
      requests: 1,
    });
  });
});
