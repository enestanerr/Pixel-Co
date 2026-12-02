// group: ENT-AKIS
// The alerts of A4 through the alert center (docs/09 §8): the usage limit once for the account and
// in every project, the plan against the limit once per project, the signs of being stuck from the
// session's own events. Limit windows and the plan's forecast are given by hand.
import {
  type AlertChange,
  type Draft,
  FixedClock,
  type LimitWindow,
  type ProjectForecast,
  SeqSource,
} from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { AlertCenter } from '../src/alerts/center.ts';
import type { LimitForecaster } from '../src/limits/forecaster.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import type { PlanService } from '../src/plans/service.ts';
import { projectId, resolveProject } from '../src/sessions/project.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { MemoryStore } from '../src/store/index.ts';

const T0 = 1_795_176_000_000;
const S = 1000;
const MIN = 60 * S;
const HOUR = 60 * MIN;
const RESET = T0 + 3 * HOUR;
const SHOP = projectId('/Users/demo/shop', 'linux');
const GARDEN = projectId('/Users/demo/garden', 'linux');

function rig() {
  const clock = new FixedClock(T0);
  const store = new MemoryStore();
  const tasks: Array<() => void> = [];
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: (run) => tasks.push(run) });
  const tracker = new SessionTracker({
    store,
    clock,
    pricing: () => undefined,
    resolve: (cwd) => resolveProject(cwd, { exists: () => false, platform: 'linux' }),
    timers: { set: () => 0, clear: () => {} },
  });
  const given = {
    windows: [] as LimitWindow[],
    forecast: { ok: false, reason: 'no-data' } as ProjectForecast,
    /** How often the plan was read. */
    reads: 0,
  };
  // Stand-ins: the center reads only the forecaster's windows and the plan's forecast.
  const limits = { windows: () => given.windows } as unknown as LimitForecaster;
  const plans = {
    report: (id: string) => {
      given.reads += 1;
      return { projectId: id, forecast: given.forecast, at: clock.now() };
    },
  } as unknown as PlanService;
  const alerts = new AlertCenter({ tracker, clock, limits, plans });
  alerts.follow();
  tracker.attach(pipeline);
  alerts.attach(pipeline);
  const changes: AlertChange[] = [];
  alerts.subscribe((c) => changes.push(c));
  const send = (sessionId: string, draft: Record<string, unknown>, at: number) => {
    clock.set(at);
    pipeline.submit({ draft: { sessionId, agent: 'claude-code', channel: 'hook', ...draft } as Draft, ts: at });
    while (tasks.length > 0) tasks.shift()?.();
    tracker.flush();
  };
  const of = (rule: string) =>
    changes.filter((c) => c.alert.rule === rule).map((c) => [c.type, c.alert.id, c.alert.level, c.alert.sessionId]);
  return { clock, alerts, given, send, of };
}

const started = (cwd: string) => ({ kind: 'session.started', source: 'startup', cwd });
const prompt = { kind: 'prompt.submitted', length: 5, preview: 'go on' };
const ended = { kind: 'session.ended', reason: 'exit' };

function reading(usedPct: number, extra: Partial<LimitWindow> = {}): LimitWindow {
  return {
    kind: 'five_hour',
    usedPct,
    resetsAt: RESET,
    measuredAt: T0,
    agent: 'claude-code',
    forecast: { ok: false, reason: 'not-rising' },
    ...extra,
  };
}

describe('[ENT-AKIS] the alerts of A4 through the alert center', () => {
  it('U-04: one alert for the account, in every project, dismissed through the center, back after the reset', () => {
    const r = rig();
    r.send('s1', started('/Users/demo/shop'), T0);
    r.send('s2', started('/Users/demo/garden'), T0 + S);
    r.given.windows = [reading(85)];
    r.alerts.tick();
    const id = 'account:U-04:claude-code:five_hour:1';
    expect(r.alerts.open(SHOP).map((a) => a.id)).toContain(id);
    expect(r.alerts.open(GARDEN).map((a) => a.id)).toContain(id);
    r.alerts.tick();
    r.given.windows = [reading(96)];
    r.alerts.tick();
    expect(r.alerts.dismiss(id)?.level).toBe('urgent');
    expect(r.alerts.open(SHOP).some((a) => a.rule === 'U-04')).toBe(false);
    r.alerts.tick();
    r.clock.set(RESET);
    r.alerts.tick();
    r.given.windows = [reading(85, { resetsAt: RESET + 5 * HOUR })];
    r.clock.set(RESET + MIN);
    r.alerts.tick();
    expect(r.of('U-04')).toEqual([
      ['raised', id, 'attention', ''],
      ['raised', id, 'urgent', ''],
      ['cleared', id, 'urgent', ''],
      ['raised', 'account:U-04:claude-code:five_hour:2', 'attention', ''],
    ]);
  });

  it('U-05: the plan is read only when a window runs out before its reset; one alert per project until its last session ends', () => {
    const r = rig();
    r.send('s1', started('/Users/demo/shop'), T0);
    r.send('s2', started('/Users/demo/shop'), T0 + S);
    r.given.forecast = {
      ok: true,
      progress: 0.5,
      doneSteps: 3,
      totalSteps: 6,
      measuredSteps: 3,
      remainingActiveMs: { low: HOUR, mid: 2 * HOUR, high: 4 * HOUR },
      confidence: 'low',
    };
    r.given.windows = [reading(50)];
    r.send('s1', prompt, T0 + 2 * S);
    expect(r.given.reads).toBe(0);
    // Used up two hours from now, an hour before the reset: sooner than two hours of work.
    r.given.windows = [
      reading(60, {
        forecast: {
          ok: true,
          pctPerHour: 20,
          hitsAt: T0 + 2 * HOUR,
          earliest: T0 + 2 * HOUR,
          verdict: 'before-reset',
          samples: 4,
          lookbackMs: 45 * MIN,
          at: T0,
        },
      }),
    ];
    r.send('s1', prompt, T0 + 3 * S);
    expect(r.given.reads).toBeGreaterThan(0);
    r.send('s2', prompt, T0 + 4 * S);
    expect(r.alerts.open(SHOP).filter((a) => a.rule === 'U-05')).toHaveLength(1);
    expect(r.alerts.open(GARDEN)).toEqual([]);
    r.send('s1', ended, T0 + 5 * S);
    expect(r.alerts.open(SHOP).filter((a) => a.rule === 'U-05')).toHaveLength(1);
    r.send('s2', ended, T0 + 6 * S);
    const id = `project:${SHOP}:U-05:1`;
    expect(r.of('U-05')).toEqual([
      ['raised', id, 'attention', 's1'],
      ['cleared', id, 'attention', 's1'],
    ]);
  });

  it("U-07: the same command failing three times is read from the session's own events", () => {
    const r = rig();
    r.send('s1', started('/Users/demo/shop'), T0);
    r.send('s1', { kind: 'prompt.submitted', length: 6, preview: 'fix it' }, T0 + S);
    let at = T0 + 2 * S;
    const run = (ok: boolean) => {
      const toolUseId = `t${at}`;
      const call = { toolUseId, tool: 'Bash', shell: true, category: 'test', target: 'npm test', paths: [] };
      r.send('s1', { kind: 'tool.started', ...call }, at);
      r.send('s1', { kind: 'tool.finished', toolUseId, tool: 'Bash', ok }, at + S);
      at += 10 * S;
    };
    run(false);
    run(false);
    expect(r.of('U-07')).toEqual([]);
    run(false);
    const stuck = r.alerts.open(SHOP).filter((a) => a.rule === 'U-07');
    expect(stuck.map((a) => ({ id: a.id, stuck: a.stuck, detail: a.detail, since: a.since }))).toEqual([
      // The sign holds from the first of the failed runs.
      { id: 's1:U-07:1', stuck: { kind: 'repeated-failure', times: 3 }, detail: 'npm test', since: T0 + 2 * S },
    ]);
    run(true);
    expect(r.of('U-07')).toEqual([
      ['raised', 's1:U-07:1', 'attention', 's1'],
      ['cleared', 's1:U-07:1', 'attention', 's1'],
    ]);
  });
});
