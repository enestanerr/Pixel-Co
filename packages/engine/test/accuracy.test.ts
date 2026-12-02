// group: BRM-TAHMIN, ENT-API
// Forecasts kept to measure them (docs/09 §9; docs/18 §3 `GET /projects/:id/accuracy`). A step at
// hand is kept once with the range its weight gives and settles with the active time it took; a
// limit window's forecast is kept at most once per quarter of its lookback and settles when a
// reading reaches 100 %, or cut short at the reset. Expected values are worked out by hand.
import {
  type Draft,
  FixedClock,
  ForecastAccuracy,
  type LimitForecastReport,
  type PlanReportStep,
  SeqSource,
} from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { ForecastChecks, keepEvery, stepSubject, stepsAtHand } from '../src/accuracy/checks.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { PlanService } from '../src/plans/service.ts';
import { createApp } from '../src/server/app.ts';
import { projectId, resolveProject } from '../src/sessions/project.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { type ForecastCheckRow, MemoryStore } from '../src/store/index.ts';

const T0 = 1_795_176_000_000;
const S = 1000;
const MIN = 60 * S;
const H = 60 * MIN;
const DAY = 24 * H;
const PORT = 47323;
const TOKEN = 'a'.repeat(43);
const SHOP = projectId('/Users/demo/shop', 'linux');

function rig(at = T0) {
  const clock = new FixedClock(at);
  const store = new MemoryStore();
  const errors: unknown[] = [];
  const checks = new ForecastChecks({ store, clock, onError: (e) => errors.push(e) });
  return { clock, store, checks, errors };
}

const leaf = (id: string, status: PlanReportStep['status'], activeMs?: number, weight = 1): PlanReportStep => ({
  id,
  title: `Step ${id}`,
  status,
  weight,
  ...(activeMs === undefined ? {} : { activeMs }),
});

describe('[BRM-TAHMIN] a step at hand is kept once and settles with the time it took', () => {
  it('the range its weight gives at the rate of the finished steps; the next step at the new rate', () => {
    const r = rig();
    const plan = [
      leaf('a', 'done', 5 * MIN),
      leaf('b', 'done', 6 * MIN),
      leaf('c', 'active', MIN, 2),
      leaf('d', 'pending'),
    ];
    r.checks.steps('p1', 'tasks', plan);
    // 5 and 6 min a unit: 5.25, 5.5 and 5.75 min; the step at work weighs 2.
    const c = {
      id: 'step|p1|tasks|c|Step c',
      kind: 'step',
      subject: stepSubject('p1', 'tasks', { id: 'c', title: 'Step c' }),
      projectId: 'p1',
      madeAt: T0,
      low: 10.5 * MIN,
      mid: 11 * MIN,
      high: 11.5 * MIN,
      censored: false,
    };
    expect(c.subject).toBe('p1|tasks|c|Step c');
    expect(r.store.openForecastChecks('step')).toEqual([c]);
    // Worked out again 30 s on: the same step is not kept twice.
    r.clock.set(T0 + 30 * S);
    r.checks.steps('p1', 'tasks', plan);
    expect(r.store.openForecastChecks('step')).toEqual([c]);

    // It took 12 min. The rates are now 5, 6 and 6 min a unit: 5.5, 6 and 6 for the next step.
    r.clock.set(T0 + 12 * MIN);
    r.checks.steps('p1', 'tasks', [
      leaf('a', 'done', 5 * MIN),
      leaf('b', 'done', 6 * MIN),
      leaf('c', 'done', 12 * MIN, 2),
      leaf('d', 'active'),
    ]);
    expect(r.store.settledForecastChecks('step', 'p1')).toEqual([
      { ...c, actual: 12 * MIN, censored: false, settledAt: T0 + 12 * MIN },
    ]);
    expect(r.store.openForecastChecks('step')).toEqual([
      {
        ...c,
        id: 'step|p1|tasks|d|Step d',
        subject: 'p1|tasks|d|Step d',
        madeAt: T0 + 12 * MIN,
        low: 5.5 * MIN,
        mid: 6 * MIN,
        high: 6 * MIN,
      },
    ]);
    expect(r.errors).toEqual([]);
  });

  it('nothing is kept before two finished steps were measured', () => {
    const r = rig();
    r.checks.steps('p1', 'tasks', [leaf('a', 'done', 5 * MIN), leaf('b', 'done'), leaf('c', 'active')]);
    expect(r.store.openForecastChecks('step')).toEqual([]);
  });

  it('at hand: the steps at work, else the first not yet done, blocked ones too', () => {
    expect(stepsAtHand([leaf('a', 'done'), leaf('b', 'active'), leaf('c', 'active')]).map((s) => s.id)).toEqual([
      'b',
      'c',
    ]);
    expect(stepsAtHand([leaf('a', 'done'), leaf('b', 'skipped'), leaf('c', 'blocked'), leaf('d', 'pending')])).toEqual([
      leaf('c', 'blocked'),
    ]);
    expect(stepsAtHand([leaf('a', 'done'), leaf('b', 'skipped')])).toEqual([]);
  });

  it('a step done without a measured time, renamed or skipped stays open until it goes after eight days', () => {
    const r = rig();
    const plan = [leaf('a', 'done', 5 * MIN), leaf('b', 'done', 6 * MIN), leaf('c', 'active')];
    r.checks.steps('p1', 'tasks', plan);
    r.clock.set(T0 + MIN);
    r.checks.steps('p1', 'tasks', [leaf('a', 'done', 5 * MIN), leaf('b', 'done', 6 * MIN), leaf('c', 'done')]);
    r.checks.steps('p1', 'tasks', [
      leaf('a', 'done', 5 * MIN),
      leaf('b', 'done', 6 * MIN),
      { ...leaf('c', 'done', 3 * MIN), title: 'Step c, renamed' },
    ]);
    r.checks.steps('p1', 'tasks', [leaf('a', 'done', 5 * MIN), leaf('b', 'done', 6 * MIN), leaf('c', 'skipped')]);
    expect(r.store.openForecastChecks('step').map((c) => c.id)).toEqual(['step|p1|tasks|c|Step c']);
    r.clock.set(T0 + 8 * DAY + 1);
    r.checks.steps('p1', 'tasks', []);
    expect(r.store.openForecastChecks('step')).toEqual([]);
  });
});

const READING = { kind: 'five_hour', agent: 'claude-code' as const, channel: 'statusline' as const };
const reading = (ts: number, usedPct: number, resetsAt?: number) => ({
  ...READING,
  ts,
  usedPct,
  ...(resetsAt === undefined ? {} : { resetsAt }),
});
/** A shown forecast: full `hits` after `now`, between `early` and `late`. */
const shown = (now: number, hits: number, early: number, late?: number): LimitForecastReport => ({
  ok: true,
  pctPerHour: 10,
  hitsAt: now + hits,
  earliest: now + early,
  ...(late === undefined ? {} : { latest: now + late }),
  verdict: 'before-reset',
  samples: 4,
  lookbackMs: 45 * MIN,
  at: now,
});

describe('[BRM-TAHMIN] a limit window’s forecast is kept and settles when it fills or resets', () => {
  it('kept at most once a quarter of the lookback, and only with a known reset and a time ahead', () => {
    expect([keepEvery('five_hour'), keepEvery('seven_day')]).toEqual([11.25 * MIN, 6 * H]);
    const r = rig();
    const reset = T0 + 4 * H;
    r.checks.limit(reading(T0, 40, reset), shown(T0, 2 * H, 90 * MIN, 3 * H));
    const first = {
      id: `limit|claude-code|five_hour|${T0}`,
      kind: 'limit',
      subject: 'claude-code|five_hour',
      madeAt: T0,
      low: 90 * MIN,
      mid: 2 * H,
      high: 3 * H,
      resetsAt: reset,
      censored: false,
    };
    expect(r.store.openForecastChecks('limit')).toEqual([first]);
    // 11 minutes on: too soon. At 11 min 15 s: kept; its slow end did not rise, so it has no high end.
    r.clock.set(T0 + 11 * MIN);
    r.checks.limit(reading(T0 + 11 * MIN, 45, reset), shown(T0 + 11 * MIN, 2 * H, 90 * MIN, 3 * H));
    r.clock.set(T0 + 11.25 * MIN);
    r.checks.limit(reading(T0 + 11 * MIN, 45, reset), shown(T0 + 11.25 * MIN, 100 * MIN, 80 * MIN));
    const { high: _high, ...withoutHigh } = first;
    const second = {
      ...withoutHigh,
      id: `limit|claude-code|five_hour|${T0 + 11.25 * MIN}`,
      madeAt: T0 + 11.25 * MIN,
      low: 80 * MIN,
      mid: 100 * MIN,
    };
    expect(r.store.openForecastChecks('limit')).toEqual([first, second]);

    // An hour on, none of these is kept: no number, an unknown reset, a reset past, a time not ahead.
    r.clock.set(T0 + 2 * H);
    const now = T0 + 2 * H;
    r.checks.limit(reading(now, 60, reset), { ok: false, reason: 'not-rising' });
    r.checks.limit(reading(now, 60), shown(now, H, 30 * MIN, 2 * H));
    r.checks.limit(reading(now, 60, now), shown(now, H, 30 * MIN, 2 * H));
    r.checks.limit(reading(now, 100, reset), shown(now, -MIN, -MIN, -MIN));
    expect(r.store.openForecastChecks('limit')).toHaveLength(2);
    // A slow last reading can put the fast end behind now: the range starts at now.
    r.checks.limit(reading(now - 20 * MIN, 60, reset), shown(now, 30 * MIN, -5 * MIN, H));
    expect(r.store.openForecastChecks('limit').at(-1)).toMatchObject({ madeAt: now, low: 0, mid: 30 * MIN, high: H });
    expect(r.errors).toEqual([]);
  });

  it('the first reading of 100 % settles every open check of the window with the time it took', () => {
    const r = rig();
    const reset = T0 + 4 * H;
    r.checks.limit(reading(T0, 40, reset), shown(T0, 2 * H, 90 * MIN, 3 * H));
    r.clock.set(T0 + 15 * MIN);
    r.checks.limit(reading(T0 + 15 * MIN, 45, reset), shown(T0 + 15 * MIN, 100 * MIN, 80 * MIN, 2 * H));
    r.store.addLimitSample(reading(T0 + 100 * MIN, 100, reset));
    r.store.addLimitSample(reading(T0 + 101 * MIN, 100, reset));
    r.clock.set(T0 + 102 * MIN);
    r.checks.limit(reading(T0 + 101 * MIN, 100, reset), shown(T0 + 102 * MIN, -MIN, -MIN, -MIN));
    // Full at 100 min: 100 min after the first forecast, 85 min after the second.
    expect(r.store.openForecastChecks('limit')).toEqual([]);
    expect(
      r.store
        .settledForecastChecks('limit')
        .map((c) => [c.madeAt - T0, c.actual, c.censored, c.settledAt])
        .sort((a, b) => Number(a[0]) - Number(b[0])),
    ).toEqual([
      [0, 100 * MIN, false, T0 + 102 * MIN],
      [15 * MIN, 85 * MIN, false, T0 + 102 * MIN],
    ]);
  });

  it('a window that resets first is cut short at its reset; a full reading after it belongs to the next', () => {
    const r = rig();
    const reset = T0 + 4 * H;
    r.checks.limit(reading(T0, 40, reset), shown(T0, 2 * H, 90 * MIN, 3 * H));
    r.store.addLimitSample(reading(T0 + H, 50, reset));
    r.store.addLimitSample(reading(T0 + 4.5 * H, 100, T0 + 9 * H));
    // Before the reset it stays open.
    r.clock.set(T0 + 3 * H);
    r.checks.limit(reading(T0 + H, 50, reset), { ok: false, reason: 'too-few-samples' });
    expect(r.store.openForecastChecks('limit').map((c) => c.madeAt)).toEqual([T0]);
    r.clock.set(T0 + 5 * H);
    r.checks.limit(reading(T0 + 4.5 * H, 100, T0 + 9 * H), shown(T0 + 5 * H, -MIN, -MIN, -MIN));
    expect(r.store.settledForecastChecks('limit')).toMatchObject([
      { madeAt: T0, actual: 4 * H, censored: true, settledAt: T0 + 5 * H },
    ]);
  });
});

/** A settled step check of a project, in minutes. */
function settled(project: string, n: number, low: number, mid: number, high: number, actual: number): ForecastCheckRow {
  return {
    id: `step|${project}|tasks|${n}|Step ${n}`,
    kind: 'step',
    subject: `${project}|tasks|${n}|Step ${n}`,
    projectId: project,
    madeAt: T0,
    low: low * MIN,
    mid: mid * MIN,
    high: high * MIN,
    actual: actual * MIN,
    censored: false,
    settledAt: T0 + n,
  };
}

describe('[BRM-TAHMIN] how well they held, and how long checks are kept', () => {
  it('steps are the project’s, limits the account’s; windows that reset unseen settle on the report', () => {
    const r = rig(T0 + 5 * H);
    for (const row of [
      settled('p1', 1, 10, 12, 14, 12), // inside; off by 0
      settled('p1', 2, 10, 12, 14, 15), // outside; off by 3 / 15
      settled('p1', 3, 5, 6, 7, 6.5), // inside; off by 0.5 / 6.5
      settled('p1', 4, 5, 6, 7, 4), // outside; off by 2 / 4
      settled('p1', 5, 20, 24, 28, 30), // outside; off by 6 / 30
      settled('p2', 1, 10, 12, 14, 12),
    ]) {
      r.store.addForecastCheck(row);
    }
    // A window forecast at T0 to fill in 2–3 h; it reset at 4 h with no full reading.
    r.store.addForecastCheck({
      id: 'limit|claude-code|five_hour|1',
      kind: 'limit',
      subject: 'claude-code|five_hour',
      madeAt: T0,
      low: 2 * H,
      mid: 2.5 * H,
      high: 3 * H,
      resetsAt: T0 + 4 * H,
    });
    r.store.addLimitSample(reading(T0 + 3 * H, 70, T0 + 4 * H));
    const p1 = r.checks.report('p1');
    // Two of five inside: too narrow. Deviations 0, 0.077, 0.2, 0.2, 0.5: the middle is 0.2.
    expect(ForecastAccuracy.parse(p1)).toEqual({
      projectId: 'p1',
      steps: { ok: true, settled: 5, medianError: expect.closeTo(0.2, 12), inRange: 0.4, tooNarrow: true },
      limits: { ok: false, settled: 1 },
      at: T0 + 5 * H,
    });
    expect(r.store.settledForecastChecks('limit')).toMatchObject([{ actual: 4 * H, censored: true }]);
    expect(r.checks.report('p2')).toMatchObject({
      steps: { ok: false, settled: 1 },
      limits: { ok: false, settled: 1 },
    });
    expect(r.checks.report('p3')).toMatchObject({ steps: { ok: false, settled: 0 } });
  });

  it('open checks go after eight days and settled ones after ninety; retention runs at most hourly', () => {
    const r = rig();
    r.checks.report('p1');
    const { actual: _actual, settledAt: _at, ...open } = settled('p1', 1, 1, 2, 3, 2);
    r.store.addForecastCheck(open);
    r.store.addForecastCheck(settled('p1', 2, 1, 2, 3, 2));
    r.clock.set(T0 + 8 * DAY + MIN);
    r.checks.report('p1');
    expect(r.store.openForecastChecks('step')).toEqual([]);
    expect(r.store.settledForecastChecks('step')).toHaveLength(1);
    // Within the hour another old open check stays; after it, it goes.
    r.store.addForecastCheck({ ...open, id: 'old', madeAt: T0 - 1 });
    r.clock.set(T0 + 8 * DAY + 30 * MIN);
    r.checks.report('p1');
    expect(r.store.openForecastChecks('step').map((c) => c.id)).toEqual(['old']);
    r.clock.set(T0 + 8 * DAY + 62 * MIN);
    r.checks.report('p1');
    expect(r.store.openForecastChecks('step')).toEqual([]);
    r.clock.set(T0 + 90 * DAY + 2 * MIN);
    r.checks.report('p1');
    expect(r.store.settledForecastChecks('step')).toEqual([]);
  });
});

describe('[ENT-API] GET /projects/:id/accuracy', () => {
  it('a finished task settles its forecast when the page asks; the next one is kept', async () => {
    const clock = new FixedClock(T0);
    const store = new MemoryStore();
    const queued: Array<() => void> = [];
    const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: (run) => queued.push(run) });
    const resolve = (cwd: string) =>
      resolveProject(cwd, { exists: (p) => p === '/Users/demo/shop/.git', platform: 'linux' });
    const tracker = new SessionTracker({
      store,
      clock,
      pricing: () => undefined,
      resolve,
      timers: { set: () => 0, clear: () => {} },
    });
    tracker.attach(pipeline);
    const checks = new ForecastChecks({ store, clock });
    const plans = new PlanService({
      store,
      tracker,
      clock,
      resolve,
      submit: (draft) => pipeline.submit({ draft }),
      timers: { set: () => 0, clear: () => {} },
      find: () => undefined,
      checks,
    });
    plans.attach(pipeline);
    const app = createApp({ token: TOKEN, port: () => PORT, pipeline, api: { store, tracker, plans, checks } });
    const send = (draft: Record<string, unknown>, at: number) => {
      clock.set(at);
      pipeline.submit({ draft: { sessionId: 's1', agent: 'claude-code', channel: 'hook', ...draft } as Draft, ts: at });
      while (queued.length > 0) queued.shift()?.();
      tracker.flush();
    };
    const get = async (url: string) => {
      const res = await app.fetch(
        new Request(`http://127.0.0.1:${PORT}${url}`, {
          headers: { host: `127.0.0.1:${PORT}`, authorization: `Bearer ${TOKEN}` },
        }),
      );
      return { status: res.status, body: (await res.json()) as unknown };
    };

    send({ kind: 'session.started', source: 'startup', cwd: '/Users/demo/shop' }, T0);
    for (const [id, subject] of [
      ['1', 'Add the table'],
      ['2', 'Add the endpoint'],
      ['3', 'Write the tests'],
      ['4', 'Update the docs'],
    ] as const) {
      send({ kind: 'task.created', taskId: id, subject }, T0);
    }
    // While one long command runs every minute is active: the tasks take 5, 6 and 7 minutes.
    send({ kind: 'tool.started', toolUseId: 'w1', tool: 'Bash', category: 'run', paths: [], shell: true }, T0 + S);
    send({ kind: 'task.completed', taskId: '1', subject: 'Add the table' }, T0 + 5 * MIN);
    send({ kind: 'task.completed', taskId: '2', subject: 'Add the endpoint' }, T0 + 11 * MIN);
    // The workshop shows the plan: the third task is at hand, at 5.25–5.75 min.
    expect((await get(`/api/v1/projects/${SHOP}/plan`)).status).toBe(200);
    expect(store.openForecastChecks('step', SHOP)).toMatchObject([
      { subject: `${SHOP}|tasks|3|Write the tests`, low: 5.25 * MIN, mid: 5.5 * MIN, high: 5.75 * MIN },
    ]);
    send({ kind: 'task.completed', taskId: '3', subject: 'Write the tests' }, T0 + 18 * MIN);

    const res = await get(`/api/v1/projects/${SHOP}/accuracy`);
    expect(res.status).toBe(200);
    expect(ForecastAccuracy.parse(res.body)).toEqual({
      projectId: SHOP,
      steps: { ok: false, settled: 1 },
      limits: { ok: false, settled: 0 },
      at: T0 + 18 * MIN,
    });
    expect(store.settledForecastChecks('step', SHOP)).toMatchObject([{ actual: 7 * MIN, censored: false }]);
    // Rates of 5, 6 and 7 min: 5.5, 6 and 6.5 for the last task.
    expect(store.openForecastChecks('step', SHOP)).toMatchObject([
      { subject: `${SHOP}|tasks|4|Update the docs`, low: 5.5 * MIN, mid: 6 * MIN, high: 6.5 * MIN },
    ]);
    expect((await get('/api/v1/projects/nope/accuracy')).status).toBe(404);
  });
});
