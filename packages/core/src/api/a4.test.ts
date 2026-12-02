// group: ENT-API
// The shapes A4 added to the API and the stream (docs/18 §3, §5; docs/09 §3–9). Each is shown a
// body that holds, then bodies that each break one rule, and must refuse every one (A4 audit, T10).
import { describe, expect, it } from 'vitest';
import { Alert } from './alerts.ts';
import {
  AccuracyReport,
  BurnReport,
  ContextForecastReport,
  ForecastAccuracy,
  LimitForecastReport,
  SessionPace,
} from './forecast.ts';
import { PlanBrief, ProjectPlanReport } from './plan.ts';
import { LimitWindow } from './schemas.ts';
import { StreamServerMessage } from './stream.ts';

const T = 1_795_176_000_000;
const MIN = 60_000;
const HOUR = 60 * MIN;
const AGENT = 'claude-code';

interface Schema {
  safeParse(value: unknown): { success: boolean };
}
const holds = (schema: Schema, body: unknown) =>
  expect(schema.safeParse(body).success, JSON.stringify(body)).toBe(true);
/** Every body is refused, each for its own reason. */
function refuses(schema: Schema, bodies: unknown[]): void {
  for (const body of bodies) expect(schema.safeParse(body).success, JSON.stringify(body)).toBe(false);
}

const limit = {
  ok: true,
  pctPerHour: 24,
  hitsAt: T + 185 * MIN,
  earliest: T + 150 * MIN,
  latest: T + 230 * MIN,
  verdict: 'before-reset',
  shortfallMs: 55 * MIN,
  samples: 9,
  lookbackMs: 45 * MIN,
  at: T,
};
const fiveHour = {
  kind: 'five_hour',
  usedPct: 26,
  resetsAt: T + 4 * HOUR,
  measuredAt: T,
  agent: AGENT,
  source: 'statusline',
  forecast: limit,
};
const forecast = {
  ok: true,
  progress: 0.5,
  doneSteps: 1,
  totalSteps: 2,
  measuredSteps: 1,
  remainingActiveMs: { low: MIN, mid: 5 * MIN, high: 10 * MIN },
  confidence: 'low',
};
const step = {
  id: 'a',
  title: 'Dig the beds',
  status: 'done',
  weight: 1,
  activeMs: 5 * MIN,
  tokens: 1200,
  startedAt: T,
  doneAt: T + 5 * MIN,
};
const planBody = { source: 'plan-file', others: ['tasks'], steps: [step], tracked: true, updatedAt: T };
const report = { projectId: 'p1', plan: planBody, progress: 0.5, forecast, at: T };
const limitAlert = {
  id: `account:U-04:${AGENT}:five_hour:1`,
  rule: 'U-04',
  level: 'attention',
  projectId: '',
  sessionId: '',
  account: true,
  since: T,
  raisedAt: T,
  count: 1,
  limit: { kind: 'five_hour', usedPct: 80, hitsAt: T + 20 * MIN, resetsAt: T + 3 * HOUR },
};
const session = {
  id: 's1:U-06:1',
  rule: 'U-06',
  level: 'info',
  projectId: 'p1',
  sessionId: 's1',
  since: T,
  raisedAt: T,
  count: 1,
};

describe('[ENT-API] the forecasts of the limits and of a session', () => {
  it('a limit forecast: a rising pace with its basis, or the reason there is none', () => {
    holds(LimitForecastReport, limit);
    holds(LimitForecastReport, { ok: false, reason: 'not-rising' });
    refuses(LimitForecastReport, [
      { ...limit, pctPerHour: 0 },
      { ...limit, verdict: 'soon' },
      { ...limit, hitsAt: T + 0.5 },
      { ...limit, samples: -1 },
      { ...limit, at: undefined },
      { ok: false, reason: 'guess' },
      { ok: true, reason: 'not-rising' },
    ]);
  });

  it('a window carries its forecast: without one it is not a window', () => {
    holds(LimitWindow, fiveHour);
    refuses(LimitWindow, [
      { ...fiveHour, forecast: undefined },
      { ...fiveHour, forecast: { ok: true } },
      { ...fiveHour, usedPct: -1 },
      { ...fiveHour, agent: 'robot' },
    ]);
  });

  it('the pace and the context of a session', () => {
    const burn = { ok: true, tokensPerMin: 180, usdPerHour: 1.08, activeMs: 10 * MIN, requests: 9, windowMs: 10 * MIN };
    const context = {
      ok: true,
      perTurnPct: 2.5,
      turnsLeft: { low: 3, mid: 5, high: 8 },
      approximate: false,
      samples: 8,
    };
    holds(BurnReport, burn);
    holds(ContextForecastReport, context);
    holds(SessionPace, { sessionId: 's1', burn, context, at: T });
    refuses(BurnReport, [
      { ...burn, tokensPerMin: -1 },
      { ...burn, usdPerHour: -0.5 },
      { ...burn, requests: 1.5 },
      { ...burn, windowMs: undefined },
    ]);
    refuses(ContextForecastReport, [
      { ...context, perTurnPct: 0 },
      { ...context, turnsLeft: { low: 3, high: 8 } },
      { ...context, turnsLeft: { low: 3, mid: 2.5 } },
      { ...context, approximate: 'yes' },
    ]);
    refuses(SessionPace, [
      { sessionId: '', burn, context, at: T },
      { sessionId: 's1', burn, context, at: -1 },
      { sessionId: 's1', context, at: T },
    ]);
  });

  it('how well the forecasts held: shares between 0 and 1, counts never below 0', () => {
    const settled = { ok: true, settled: 6, medianError: 0.2, inRange: 0.5, tooNarrow: false };
    holds(AccuracyReport, settled);
    holds(AccuracyReport, { ok: false, settled: 3 });
    holds(ForecastAccuracy, { projectId: 'p1', steps: settled, limits: { ok: false, settled: 0 }, at: T });
    refuses(AccuracyReport, [
      { ...settled, inRange: 1.2 },
      { ...settled, medianError: -0.1 },
      { ...settled, tooNarrow: undefined },
      { ok: false, settled: -1 },
    ]);
    refuses(ForecastAccuracy, [
      { projectId: '', steps: settled, limits: settled, at: T },
      { projectId: 'p1', limits: settled, at: T },
    ]);
  });
});

describe('[ENT-API] the plan of a project', () => {
  it('a plan with its steps, progress and forecast; or no plan and the reason', () => {
    holds(ProjectPlanReport, report);
    holds(ProjectPlanReport, { projectId: 'p1', forecast: { ok: false, reason: 'no-plan' }, at: T });
    refuses(ProjectPlanReport, [
      { ...report, progress: 1.5 },
      { ...report, plan: { ...planBody, source: 'notes' } },
      { ...report, plan: { ...planBody, others: ['guess'] } },
      { ...report, plan: { ...planBody, steps: [{ ...step, activeMs: -1 }] } },
      { ...report, plan: { ...planBody, steps: [{ ...step, status: 'later' }] } },
      { ...report, plan: { ...planBody, tracked: undefined } },
      { ...report, forecast: { ...forecast, confidence: 'high' } },
      { ...report, forecast: { ...forecast, remainingActiveMs: { low: -1, mid: 5 * MIN, high: 10 * MIN } } },
      { ...report, forecast: { ok: false, reason: 'later' } },
      { ...report, projectId: '' },
    ]);
  });

  it('the plan in short, for the project detail', () => {
    const brief = { source: 'tasks', steps: 3, done: 1, progress: 1 / 3, active: 'Sow the seeds' };
    holds(PlanBrief, brief);
    refuses(PlanBrief, [
      { ...brief, done: -1 },
      { ...brief, steps: 1.5 },
      { ...brief, progress: 2 },
      { ...brief, source: 'notes' },
    ]);
  });
});

describe('[ENT-API] the alert fields of A4 and the stream messages', () => {
  it("the account's alert, a full context and a sign of being stuck", () => {
    holds(Alert, limitAlert);
    holds(Alert, { ...session, contextPct: 85 });
    holds(Alert, {
      ...session,
      id: 's1:U-07:1',
      rule: 'U-07',
      level: 'attention',
      stuck: { kind: 'test-loop', times: 4 },
    });
    refuses(Alert, [
      { ...limitAlert, account: false },
      { ...limitAlert, limit: { ...limitAlert.limit, kind: '' } },
      { ...limitAlert, limit: { ...limitAlert.limit, usedPct: -1 } },
      { ...limitAlert, limit: { ...limitAlert.limit, hitsAt: 1.5 } },
      { ...limitAlert, count: 0 },
      { ...session, contextPct: -5 },
      { ...session, stuck: { kind: 'loop', times: 4 } },
      { ...session, stuck: { kind: 'test-loop', times: 0 } },
    ]);
  });

  it('plan.updated carries a whole plan report; alert.cleared says whose alert closed', () => {
    const cleared = { type: 'alert.cleared', id: limitAlert.id, projectId: '', sessionId: '', account: true };
    holds(StreamServerMessage, { type: 'plan.updated', plan: report });
    holds(StreamServerMessage, cleared);
    holds(StreamServerMessage, { type: 'limits.updated', windows: [fiveHour] });
    refuses(StreamServerMessage, [
      { type: 'plan.updated' },
      { type: 'plan.updated', plan: { ...report, projectId: undefined } },
      { ...cleared, account: false },
      { ...cleared, sessionId: undefined },
      { type: 'limits.updated', windows: [{ ...fiveHour, forecast: { ok: true } }] },
    ]);
  });
});
