// group: ENT-AKIS
// The alerts of A4 (docs/09 §8): the usage limit (U-04) for the account, the plan against the
// limit (U-05) for the project, a filling context (U-06) and the signs of being stuck (U-07) for
// the session. Windows, forecasts and signs are built by hand; expected alerts are read off the table.
import { describe, expect, it } from 'vitest';
import type { LimitWindow } from '../api/schemas.ts';
import type { ProjectForecast } from '../forecast/forecast.ts';
import type { StuckSignal } from '../forecast/stuck.ts';
import type { SessionState, SessionSummary } from '../session/schema.ts';
import { AccountAlerts, type AlertChange, ProjectAlerts, SessionAlerts } from './book.ts';

const T = Date.UTC(2026, 10, 20, 10, 0, 0);
const S = 1000;
const MIN = 60 * S;
const HOUR = 60 * MIN;
/** The five-hour window of the readings below resets three hours after T. */
const RESET = T + 3 * HOUR;
/** The account's alert of an agent's window, in its nth episode. */
const accountId = (n: number, kind = 'five_hour', agent = 'claude-code') => `account:U-04:${agent}:${kind}:${n}`;

const off = { hook: false, otel: false, statusline: false, mod: false, mcp: false };

function summary(state: SessionState, extra: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id: 's1',
    agent: 'claude-code',
    projectId: 'p1',
    cwd: '/Users/demo/shop',
    state,
    startedAt: T,
    lastEventAt: T,
    activeMs: 0,
    turns: 1,
    phase: 'idle',
    subagents: [],
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      requests: 0,
      byModel: {},
      provenance: 'unknown',
      costProvenance: 'unknown',
    },
    connection: { ...off, hook: true },
    ...extra,
  } as SessionSummary;
}

/** A reading of the five-hour window; no forecast unless one is given. */
function reading(usedPct: number, extra: Partial<LimitWindow> = {}): LimitWindow {
  return {
    kind: 'five_hour',
    usedPct,
    resetsAt: RESET,
    measuredAt: T,
    agent: 'claude-code',
    forecast: { ok: false, reason: 'not-rising' },
    ...extra,
  };
}

/** A forecast that the window is used up at `hitsAt`. */
const hits = (
  hitsAt: number,
  at: number,
  verdict: 'before-reset' | 'after-reset' = 'before-reset',
): LimitWindow['forecast'] => ({
  ok: true,
  pctPerHour: 20,
  hitsAt,
  earliest: hitsAt,
  verdict,
  samples: 4,
  lookbackMs: 45 * MIN,
  at,
});

/** A project forecast whose remaining active time is `mid` at the middle. */
const remaining = (mid: number): ProjectForecast => ({
  ok: true,
  progress: 0.5,
  doneSteps: 3,
  totalSteps: 6,
  measuredSteps: 3,
  remainingActiveMs: { low: mid / 2, mid, high: mid * 2 },
  confidence: 'low',
});

const fill = (pct: number) => ({ context: { pct, provenance: 'measured' as const } });
const raised = (changes: AlertChange[]) => changes.filter((c) => c.type === 'raised').map((c) => c.alert.rule);
const brief = (changes: AlertChange[]) => changes.map((c) => [c.type, c.alert.id, c.alert.level]);

describe('[ENT-AKIS] U-04: the usage limit belongs to the account', () => {
  it('opens at 80%, turns urgent at 95% once, and closes when the window resets', () => {
    const book = new AccountAlerts();
    expect(book.update([reading(79)], T)).toEqual([]);
    const near = book.update([reading(80)], T + MIN);
    expect(near).toEqual([
      {
        type: 'raised',
        notify: 'loud',
        alert: {
          id: accountId(1),
          rule: 'U-04',
          level: 'attention',
          projectId: '',
          sessionId: '',
          account: true,
          since: T + MIN,
          raisedAt: T + MIN,
          count: 1,
          limit: { kind: 'five_hour', usedPct: 80, resetsAt: RESET },
        },
      },
    ]);
    expect(book.update([reading(90)], T + 2 * MIN)).toEqual([]);
    // The next threshold is said again, loud, as the same alert.
    expect(book.update([reading(95)], T + 3 * MIN)).toEqual([
      {
        type: 'raised',
        notify: 'loud',
        alert: {
          ...near[0]?.alert,
          level: 'urgent',
          raisedAt: T + 3 * MIN,
          limit: { kind: 'five_hour', usedPct: 95, resetsAt: RESET },
        },
      },
    ]);
    expect(book.update([reading(99)], T + 4 * MIN)).toEqual([]);
    expect(book.list()).toHaveLength(1);
    // The same reading, but its window has reset.
    expect(brief(book.update([reading(99)], RESET))).toEqual([['cleared', accountId(1), 'urgent']]);
    expect(book.list()).toEqual([]);
    expect(book.update([reading(5, { resetsAt: RESET + 5 * HOUR })], RESET + MIN)).toEqual([]);
  });

  it('opens under 80% when the window runs out before its reset in less than half an hour', () => {
    const book = new AccountAlerts();
    const now = T + HOUR;
    // Exactly half an hour away is not less than half an hour.
    expect(book.update([reading(60, { forecast: hits(now + 30 * MIN, now) })], now)).toEqual([]);
    const soon = book.update([reading(60, { forecast: hits(now + 29 * MIN, now) })], now);
    expect(brief(soon)).toEqual([['raised', accountId(1), 'attention']]);
    expect(soon[0]?.alert.limit).toEqual({ kind: 'five_hour', usedPct: 60, hitsAt: now + 29 * MIN, resetsAt: RESET });
    // The pace drops: the hit moves out to 49 minutes away and the window is under 80%. The alert
    // stays: one alert per window, closed when the window resets (docs/09 §8).
    expect(book.update([reading(61, { forecast: hits(now + 50 * MIN, now + MIN) })], now + MIN)).toEqual([]);
    expect(book.list().map((a) => a.id)).toEqual([accountId(1)]);
    // A window that resets before it would run out is no reason, however near the hit.
    const resetsFirst = reading(61, { resetsAt: now + 10 * MIN, forecast: hits(now + 20 * MIN, now, 'after-reset') });
    expect(new AccountAlerts().update([resetsFirst], now + 2 * MIN)).toEqual([]);
  });

  it('said once in a window: the pace dropping and rising again opens nothing new, dismissed or not', () => {
    // A4 audit, T1: the pace falls back and picks up again before the reset.
    const now = T + HOUR;
    const slower = reading(61, { forecast: hits(now + 50 * MIN, now + MIN) });
    const faster = reading(62, { forecast: hits(now + 28 * MIN, now + 2 * MIN) });
    const open = new AccountAlerts();
    expect(brief(open.update([reading(60, { forecast: hits(now + 29 * MIN, now) })], now))).toEqual([
      ['raised', accountId(1), 'attention'],
    ]);
    expect(open.update([slower], now + MIN)).toEqual([]);
    expect(open.update([faster], now + 2 * MIN)).toEqual([]);
    expect(open.list().map((a) => a.id)).toEqual([accountId(1)]);
    const closed = new AccountAlerts();
    closed.update([reading(60, { forecast: hits(now + 29 * MIN, now) })], now);
    expect(closed.dismiss(accountId(1))?.type).toBe('cleared');
    expect(closed.update([slower], now + MIN)).toEqual([]);
    expect(closed.update([faster], now + 2 * MIN)).toEqual([]);
    expect(closed.list()).toEqual([]);
    // A fall of more than a point is a reset, as the forecast reads it: the next window may speak.
    expect(closed.update([reading(3, { forecast: hits(now + 20 * MIN, now + 3 * MIN) })], now + 3 * MIN)).toEqual([
      expect.objectContaining({ type: 'raised', notify: 'loud', alert: expect.objectContaining({ id: accountId(2) }) }),
    ]);
  });

  it('a dismissed alert stays quiet until it turns urgent; a dismissed urgent one until the reset', () => {
    const book = new AccountAlerts();
    expect(brief(book.update([reading(85)], T))).toEqual([['raised', accountId(1), 'attention']]);
    expect(book.dismiss(accountId(1))?.type).toBe('cleared');
    expect(book.dismiss(accountId(1))).toBeUndefined();
    expect(book.update([reading(90)], T + MIN)).toEqual([]);
    expect(brief(book.update([reading(96)], T + 2 * MIN))).toEqual([['raised', accountId(2), 'urgent']]);
    book.dismiss(accountId(2));
    expect(book.update([reading(99)], T + 3 * MIN)).toEqual([]);
    // The window resets: the dismissal is forgotten and the next window may speak.
    expect(book.update([reading(99)], RESET)).toEqual([]);
    expect(brief(book.update([reading(85, { resetsAt: RESET + 5 * HOUR })], RESET + MIN))).toEqual([
      ['raised', accountId(3), 'attention'],
    ]);
  });

  it('each window of each agent has its own alert', () => {
    const book = new AccountAlerts();
    const out = book.update(
      [reading(85), reading(82, { kind: 'seven_day', resetsAt: T + 100 * HOUR }), reading(90, { agent: 'codex' })],
      T,
    );
    expect(out.map((c) => c.alert.id)).toEqual([
      accountId(1),
      accountId(1, 'seven_day'),
      accountId(1, 'five_hour', 'codex'),
    ]);
    expect(book.list()).toHaveLength(3);
  });
});

describe('[ENT-AKIS] U-05: the plan against the limit belongs to the project', () => {
  const now = T + HOUR;
  // Used up two hours after T, an hour before the reset.
  const tight = reading(70, { forecast: hits(now + HOUR, now) });

  it('the remaining work outlasts a window that runs out before its reset; said once per window', () => {
    const book = new ProjectAlerts('p1');
    expect(book.update(remaining(2 * HOUR), [tight], 's1', now)).toEqual([
      {
        type: 'raised',
        notify: 'loud',
        alert: {
          id: 'project:p1:U-05:1',
          rule: 'U-05',
          level: 'attention',
          projectId: 'p1',
          sessionId: 's1',
          since: now,
          raisedAt: now,
          count: 1,
          limit: { kind: 'five_hour', usedPct: 70, hitsAt: now + HOUR, resetsAt: RESET },
        },
      },
    ]);
    // Another session of the project brings the same clash: still one alert.
    expect(book.update(remaining(2 * HOUR), [tight], 's2', now + MIN)).toEqual([]);
    // The work now ends exactly as the window runs out: no clash, the alert closes.
    expect(brief(book.update(remaining(HOUR - MIN), [tight], 's1', now + MIN))).toEqual([
      ['cleared', 'project:p1:U-05:1', 'attention'],
    ]);
    // The clash comes back in the same window: it was said there already.
    expect(book.update(remaining(2 * HOUR), [tight], 's1', now + 2 * MIN)).toEqual([]);
    // The next window runs out early as well: a new reason.
    const next = reading(70, { resetsAt: RESET + 5 * HOUR, forecast: hits(RESET + HOUR, RESET) });
    expect(brief(book.update(remaining(2 * HOUR), [next], 's1', RESET + 10 * MIN))).toEqual([
      ['raised', 'project:p1:U-05:2', 'attention'],
    ]);
  });

  it('needs a project forecast and a current window that runs out before its reset', () => {
    const book = new ProjectAlerts('p1');
    expect(book.update(undefined, [tight], 's1', now)).toEqual([]);
    expect(book.update({ ok: false, reason: 'too-few-samples' }, [tight], 's1', now)).toEqual([]);
    const afterReset = reading(70, { forecast: hits(RESET + HOUR, now, 'after-reset') });
    expect(book.update(remaining(5 * HOUR), [afterReset], 's1', now)).toEqual([]);
    const gone = reading(70, { resetsAt: now, forecast: hits(now + HOUR, now) });
    expect(book.update(remaining(5 * HOUR), [gone], 's1', now)).toEqual([]);
    expect(book.list()).toEqual([]);
  });

  it('names the window that runs out first; a dismissed alert stays quiet until the clash ends', () => {
    const book = new ProjectAlerts('p1');
    const five = reading(70, { forecast: hits(now + 90 * MIN, now) });
    const week = reading(40, { kind: 'seven_day', resetsAt: T + 100 * HOUR, forecast: hits(now + 30 * MIN, now) });
    const out = book.update(remaining(3 * HOUR), [five, week], 's1', now);
    expect(out[0]?.alert.limit?.kind).toBe('seven_day');
    expect(book.dismiss('project:p1:U-05:9')).toBeUndefined();
    expect(book.dismiss('project:p1:U-05:1')?.type).toBe('cleared');
    expect(book.list()).toEqual([]);
    expect(book.update(remaining(3 * HOUR), [five, week], 's1', now + MIN)).toEqual([]);
    // Ten minutes of work left: it ends before either window runs out.
    expect(book.update(remaining(10 * MIN), [five, week], 's1', now + 2 * MIN)).toEqual([]);
    // The clash returns in the same weekly window: said there already.
    expect(book.update(remaining(3 * HOUR), [five, week], 's1', now + 3 * MIN)).toEqual([]);
  });
});

describe('[ENT-AKIS] U-06 and U-07 belong to the session', () => {
  it('U-06: a context at 85% or more is information; a summary that makes room closes it', () => {
    // Thresholds hold on reaching them, as the shown share reads (decision 0020): 84 is quiet.
    const book = new SessionAlerts('s1');
    expect(book.update(summary('working', fill(84)), T + MIN)).toEqual([]);
    expect(book.update(summary('working', fill(85)), T + 2 * MIN)).toEqual([
      {
        type: 'raised',
        notify: 'loud',
        alert: {
          id: 's1:U-06:1',
          rule: 'U-06',
          level: 'info',
          projectId: 'p1',
          sessionId: 's1',
          since: T + 2 * MIN,
          raisedAt: T + 2 * MIN,
          count: 1,
          contextPct: 85,
        },
      },
    ]);
    expect(book.update(summary('working', fill(92)), T + 3 * MIN)).toEqual([]);
    expect(brief(book.update(summary('working', fill(30)), T + 4 * MIN))).toEqual([['cleared', 's1:U-06:1', 'info']]);
    expect(brief(book.update(summary('working', fill(88)), T + 5 * MIN))).toEqual([['raised', 's1:U-06:2', 'info']]);
  });

  it('U-07: one alert per sign, said once per session, closed when the sign no longer holds', () => {
    const book = new SessionAlerts('s1');
    const failing: Extract<StuckSignal, { kind: 'repeated-failure' }> = {
      kind: 'repeated-failure',
      target: 'npm test',
      count: 3,
      since: T + MIN,
    };
    const editing: Extract<StuckSignal, { kind: 'edit-loop' }> = {
      kind: 'edit-loop',
      target: '/Users/demo/shop/src/cart.ts',
      count: 6,
      since: T + 2 * MIN,
    };
    const base = {
      rule: 'U-07',
      level: 'attention',
      projectId: 'p1',
      sessionId: 's1',
      raisedAt: T + 3 * MIN,
      count: 1,
    };
    expect(book.update(summary('working'), T + 3 * MIN, { stuck: [failing, editing] })).toEqual([
      {
        type: 'raised',
        notify: 'loud',
        alert: {
          ...base,
          id: 's1:U-07:1',
          since: T + MIN,
          stuck: { kind: 'repeated-failure', times: 3 },
          detail: 'npm test',
        },
      },
      {
        type: 'raised',
        notify: 'loud',
        alert: {
          ...base,
          id: 's1:U-07:2',
          since: T + 2 * MIN,
          stuck: { kind: 'edit-loop', times: 6 },
          detail: 'cart.ts',
        },
      },
    ]);
    // The command fails a fourth time: the same reason, nothing new.
    expect(book.update(summary('working'), T + 4 * MIN, { stuck: [{ ...failing, count: 4 }, editing] })).toEqual([]);
    // The command passes: its alert closes; the file is still changed again and again.
    expect(brief(book.update(summary('working'), T + 5 * MIN, { stuck: [editing] }))).toEqual([
      ['cleared', 's1:U-07:1', 'attention'],
    ]);
    expect(book.update(summary('working'), T + 6 * MIN, { stuck: [failing, editing] })).toEqual([]);
    expect(book.dismiss('s1:U-07:2')?.type).toBe('cleared');
    expect(book.update(summary('working'), T + 7 * MIN, { stuck: [editing] })).toEqual([]);
    const loop: StuckSignal = { kind: 'test-loop', target: 'npm run test:unit', cycles: 4, since: T + 2 * MIN };
    const looped = book.update(summary('working'), T + 8 * MIN, { stuck: [editing, loop] });
    expect(brief(looped)).toEqual([['raised', 's1:U-07:3', 'attention']]);
    expect(looped[0]?.alert).toMatchObject({ stuck: { kind: 'test-loop', times: 4 }, detail: 'npm run test:unit' });
  });

  it('U-07 leaves silence to U-10 and tells the agents apart', () => {
    const book = new SessionAlerts('s1');
    expect(raised(book.update(summary('silent'), T + 10 * MIN, { stuck: [{ kind: 'silent', since: T }] }))).toEqual([
      'U-10',
    ]);
    const main: Extract<StuckSignal, { kind: 'repeated-failure' }> = {
      kind: 'repeated-failure',
      target: 'npm test',
      count: 3,
      since: T,
    };
    const both = book.update(summary('working'), T + 11 * MIN, { stuck: [main, { ...main, agentId: 'sub-1' }] });
    expect(raised(both)).toEqual(['U-07', 'U-07']);
    expect(both.filter((c) => c.type === 'cleared').map((c) => c.alert.rule)).toEqual(['U-10']);
  });
});
