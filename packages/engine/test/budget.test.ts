// group: BRM-KULLANIM, ENT-API
// The budget brake in the engine (docs/15 §3, decision 0031 items 10 and 17): its figures follow the
// pipeline, the tracker's summaries and rollups; the prompt hook's question is answered from them
// without a store query; U-12 shows with the other alerts; "continue this once" raises a session's
// limits; and `GET /api/v1/budget`, `POST /api/v1/budget/continue`. Every expected number is worked
// out by hand from the thresholds and the requests sent.
import {
  type AlertChange,
  BudgetStatus,
  type BudgetThreshold,
  brand,
  type Draft,
  FixedClock,
  Problem,
  SeqSource,
} from '@seyir/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { AlertCenter } from '../src/alerts/center.ts';
import { BudgetService } from '../src/budget/service.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { type App, createApp } from '../src/server/app.ts';
import { BUDGET_CONTINUE_PATH, BUDGET_PATH } from '../src/server/budget.ts';
import { projectId, resolveProject } from '../src/sessions/project.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { MemoryStore } from '../src/store/index.ts';
import type { Store } from '../src/store/store.ts';

const S = 1000;
const H = 3_600_000;
/** 2026-11-22 10:00 UTC, 13:00 in Istanbul. */
const T0 = Date.UTC(2026, 10, 22, 10, 0, 0);
/** Istanbul: 180 minutes east of UTC, for the tracker's rollups and the brake alike. */
const IST = 180;
const PORT = 47322;
const TOKEN = 'b'.repeat(43);
const SHOP = projectId('/Users/demo/shop', 'linux');

const TOK: BudgetThreshold = { id: 'oturum', kind: 'sessionTokens', limit: 1000, action: 'stop' };
const USD: BudgetThreshold = { id: 'gun', kind: 'dayCost', limit: 20, action: 'stop' };
const WIN: BudgetThreshold = { id: 'pencere', kind: 'windowPct', limit: 85, action: 'stop', window: 'five_hour' };
const PROJ: BudgetThreshold = { id: 'proje', kind: 'projectTokens', limit: 1000, action: 'warn' };

interface Rig {
  clock: FixedClock;
  store: MemoryStore;
  pipeline: Pipeline;
  tracker: SessionTracker;
  alerts: AlertCenter;
  budget: BudgetService;
  changes: AlertChange[];
  /** Store calls the brake made, by method name. */
  reads: string[];
  thresholds: BudgetThreshold[];
  app: App;
  send(sessionId: string, draft: Record<string, unknown>, at: number): void;
}

/** The store as the brake sees it, every call it makes written down. */
function counted(store: Store, reads: string[]): Store {
  return new Proxy(store, {
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver) as unknown;
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        reads.push(String(key));
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
}

function rig(thresholds: BudgetThreshold[], opts: { skip?: (id: string) => boolean; lang?: 'tr' | 'en' } = {}): Rig {
  const clock = new FixedClock(T0);
  const store = new MemoryStore();
  const queued: Array<() => void> = [];
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: (run) => queued.push(run) });
  const tracker = new SessionTracker({
    store,
    clock,
    pricing: () => undefined,
    tzOffsetMinutes: () => IST,
    resolve: (cwd) => resolveProject(cwd, { exists: () => false, platform: 'linux' }),
    timers: { set: () => 0, clear: () => {} },
  });
  const alerts = new AlertCenter({ tracker, clock });
  const reads: string[] = [];
  const r: Partial<Rig> & { thresholds: BudgetThreshold[] } = { thresholds };
  const budget = new BudgetService({
    store: counted(store, reads),
    clock,
    settings: () => ({ thresholds: r.thresholds }),
    tzOffsetMinutes: () => IST,
    lang: () => opts.lang ?? 'tr',
    ...(opts.skip ? { skip: opts.skip } : {}),
  });
  alerts.include(budget);
  const changes: AlertChange[] = [];
  alerts.subscribe((c) => changes.push(c));
  alerts.follow();
  budget.load();
  budget.follow(tracker, pipeline);
  tracker.attach(pipeline);
  alerts.attach(pipeline);
  const app = createApp({ token: TOKEN, port: () => PORT, pipeline, budget: { budget } });
  const send = (sessionId: string, draft: Record<string, unknown>, at: number) => {
    clock.set(at);
    pipeline.submit({ draft: { sessionId, agent: 'claude-code', channel: 'hook', ...draft } as Draft, ts: at });
    while (queued.length > 0) queued.shift()?.();
    tracker.flush();
  };
  return Object.assign(r, { clock, store, pipeline, tracker, alerts, budget, changes, reads, app, send }) as Rig;
}

let req = 0;
/** One model request on the telemetry channel: `tokens` input, the cost its own. */
const request = (tokens: number, costUsd: number, extra: Record<string, unknown> = {}) => ({
  kind: 'usage.request',
  channel: 'otel',
  requestId: `r${++req}`,
  model: 'claude-test',
  inputTokens: tokens,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  costUsd,
  ...extra,
});
const start = (r: Rig, id: string, at: number, cwd = '/Users/demo/shop') =>
  r.send(id, { kind: 'session.started', source: 'startup', cwd }, at);
const u12 = (r: Rig) => r.alerts.open().filter((a) => a.rule === 'U-12');

async function call(
  app: App,
  method: 'GET' | 'POST',
  url: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const res = await app.fetch(
    new Request(`http://127.0.0.1:${PORT}${url}`, {
      method,
      headers: {
        host: `127.0.0.1:${PORT}`,
        authorization: `Bearer ${TOKEN}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
  return { status: res.status, headers: res.headers, body: (await res.json()) as unknown };
}

describe('[BRM-KULLANIM] session tokens: warn at 80 %, stop at 100 %, "continue this once"', () => {
  let r: Rig;
  beforeEach(() => {
    r = rig([TOK]);
    start(r, 's1', T0);
  });

  it('counts input, output and cache writes, not cache reads, as the Workshop does', () => {
    r.send('s1', request(400, 1, { outputTokens: 100, cacheWriteTokens: 100, cacheReadTokens: 5000 }), T0 + S);
    expect(r.budget.status({ session: 's1' }).items).toEqual([
      {
        thresholdId: 'oturum',
        kind: 'sessionTokens',
        action: 'stop',
        limit: 1000,
        effectiveLimit: 1000,
        used: 600,
        pct: 60,
        sessionId: 's1',
        known: true,
      },
    ]);
    expect(u12(r)).toEqual([]);
  });

  it('U-12 at 800 tokens and again at 1000; the next prompt is stopped from 1000 on', () => {
    r.send('s1', request(600, 1), T0 + S);
    r.send('s1', request(199, 1), T0 + 2 * S);
    // 799 of 1000 is 79 %: nothing yet.
    expect(u12(r)).toEqual([]);
    expect(r.budget.check('s1', T0 + 2 * S)).toEqual({ block: false });
    r.send('s1', request(1, 1), T0 + 3 * S);
    expect(u12(r).map((a) => [a.id, a.sessionId, a.projectId, a.detail, a.level])).toEqual([
      ['s1:U-12:oturum:1', 's1', SHOP, 'oturum', 'attention'],
    ]);
    r.send('s1', request(199, 1), T0 + 4 * S);
    expect(r.budget.check('s1', T0 + 4 * S)).toEqual({ block: false });
    r.send('s1', request(1, 1), T0 + 5 * S);
    expect(r.budget.check('s1', T0 + 5 * S)).toEqual({
      block: true,
      thresholdId: 'oturum',
      reason: `${brand.name}: bütçe eşiği doldu (bu oturumun belirteci: 1.000 / 1.000). Bu istek ajana gitmedi. Sürdürmek için Atölye'nin dikkat şeridinde «Bu kez devam» de ya da sınırı yükselt; sonra isteği yeniden gönder.`,
    });
    // Two notices in all, the second raising the first alert again.
    const raised = r.changes.filter((c) => c.type === 'raised' && c.alert.rule === 'U-12');
    expect(raised.map((c) => [c.alert.id, c.alert.raisedAt])).toEqual([
      ['s1:U-12:oturum:1', T0 + 3 * S],
      ['s1:U-12:oturum:1', T0 + 5 * S],
    ]);
    expect(u12(r)).toHaveLength(1);
  });

  it('"continue this once" raises the limit by 200 each time and the prompt goes on', () => {
    r.send('s1', request(1000, 1), T0 + S);
    expect(r.budget.check('s1', T0 + S).block).toBe(true);
    const once = r.budget.continueOnce('s1');
    if (!once.ok) throw new Error('not taken');
    // 1000 of 1200 is 83 %.
    expect(once.status.items[0]).toMatchObject({ limit: 1000, effectiveLimit: 1200, used: 1000, pct: 83 });
    expect(once.status.blocking).toBe(false);
    expect(once.status.continued).toBe(1);
    expect(r.budget.check('s1', T0 + S)).toEqual({ block: false });
    r.send('s1', request(200, 1), T0 + 2 * S);
    const stopped = r.budget.check('s1', T0 + 2 * S);
    expect(stopped.block && stopped.reason).toContain('(bu oturumun belirteci: 1.200 / 1.200)');
    // Said at 80 % and 100 % already: the raised limit reached says nothing new.
    expect(r.changes.filter((c) => c.type === 'raised' && c.alert.rule === 'U-12')).toHaveLength(1);
    const twice = r.budget.continueOnce('s1');
    expect(twice.ok && twice.status.items[0]).toMatchObject({ effectiveLimit: 1400, pct: 85 });
    // No longer stopped: no raise ahead of the limit (security finding G5 at the A13 gate).
    expect(r.budget.continueOnce('s1')).toEqual({ ok: false, why: 'not-stopped' });
    expect(r.budget.status({ session: 's1' }).continued).toBe(2);
  });

  it('at most three raises in a session, each taken only while a stop holds it', () => {
    expect(r.budget.continueOnce('s1')).toEqual({ ok: false, why: 'not-stopped' });
    expect(r.budget.status({ session: 's1' }).continued).toBeUndefined();
    r.send('s1', request(1000, 1), T0 + S);
    // Each raise lifts the limit by 200; each 200 more reaches it again.
    for (const n of [1, 2, 3]) {
      const taken = r.budget.continueOnce('s1');
      expect(taken.ok && taken.status.continued).toBe(n);
      r.send('s1', request(200, 1), T0 + (n + 1) * S);
      expect(r.budget.check('s1', T0 + (n + 1) * S).block).toBe(true);
    }
    expect(r.budget.continueOnce('s1')).toEqual({ ok: false, why: 'limit' });
    expect(r.budget.status({ session: 's1' })).toMatchObject({ blocking: true, continued: 3 });
  });

  it("the raises are the session's own: another session is measured against the first limit", () => {
    start(r, 's2', T0 + S);
    r.send('s1', request(1000, 1), T0 + 2 * S);
    r.send('s2', request(1000, 1), T0 + 3 * S);
    r.budget.continueOnce('s1');
    expect(r.budget.check('s1', T0 + 3 * S).block).toBe(false);
    expect(r.budget.check('s2', T0 + 3 * S).block).toBe(true);
    expect(r.budget.continueOnce('nobody')).toEqual({ ok: false, why: 'session' });
    // The count follows what was asked: the session, every session, a project with no raise.
    expect(r.budget.status({ session: 's1' }).continued).toBe(1);
    expect(r.budget.status({ session: 's2' }).continued).toBeUndefined();
    expect(r.budget.status({}).continued).toBe(1);
    expect(r.budget.status({ project: 'elsewhere' }).continued).toBeUndefined();
  });

  it('answers the prompt hook without asking the store', () => {
    r.send('s1', request(1000, 1), T0 + S);
    r.reads.length = 0;
    expect(r.budget.check('s1', T0 + S).block).toBe(true);
    expect(r.budget.check('s-unknown', T0 + S)).toEqual({ block: false });
    expect(r.reads).toEqual([]);
  });

  it('the session ending closes its U-12', () => {
    r.send('s1', request(900, 1), T0 + S);
    expect(u12(r)).toHaveLength(1);
    r.send('s1', { kind: 'session.ended', reason: 'exit' }, T0 + 2 * S);
    expect(u12(r)).toEqual([]);
    expect(r.changes.at(-1)).toMatchObject({ type: 'cleared', alert: { rule: 'U-12' } });
  });

  it('a dismissed U-12 goes through the alert center', () => {
    r.send('s1', request(800, 1), T0 + S);
    const [alert] = u12(r);
    expect(r.alerts.dismiss(alert?.id ?? '')?.id).toBe('s1:U-12:oturum:1');
    expect(u12(r)).toEqual([]);
    expect(r.changes.at(-1)).toMatchObject({ type: 'cleared', alert: { id: 's1:U-12:oturum:1' } });
  });
});

describe("[BRM-KULLANIM] today's amount over every session, by the local day", () => {
  it('two sessions together use up the day; at local midnight the new day starts at nothing', () => {
    const r = rig([USD]);
    // 20:00 UTC is 23:00 in Istanbul on the 21st.
    const evening = Date.UTC(2026, 10, 21, 20, 0, 0);
    start(r, 's1', evening);
    start(r, 's2', evening);
    r.send('s1', request(10, 12), evening + S);
    // $12 of $20 is 60 %: nothing said.
    expect(u12(r)).toEqual([]);
    r.send('s2', request(10, 8), evening + 30 * 60 * S);
    expect(u12(r).map((a) => [a.sessionId, a.detail])).toEqual([['s2', 'gun']]);
    const late = Date.UTC(2026, 10, 21, 20, 59, 59);
    expect(r.budget.status({ session: 's1' }).items[0]).toMatchObject({ day: '2026-11-21', used: 20, pct: 100 });
    expect(r.budget.check('s1', late)).toMatchObject({ block: true, thresholdId: 'gun' });
    expect(r.budget.check('s2', late).block).toBe(true);
    // 21:00 UTC is midnight in Istanbul: the 22nd has used nothing yet.
    const midnight = Date.UTC(2026, 10, 21, 21, 0, 0);
    expect(r.budget.check('s1', midnight)).toEqual({ block: false });
    r.clock.set(midnight);
    expect(r.budget.status({}).items[0]).toMatchObject({ day: '2026-11-22', used: 0, pct: 0, known: true });
    r.send('s1', request(10, 16), midnight + S);
    // A new day is a new scope: $16 of $20 is said again.
    expect(u12(r).map((a) => [a.sessionId, a.detail])).toEqual([
      ['s1', 'gun'],
      ['s2', 'gun'],
    ]);
  });

  it('a request without a known price makes the day unknown: it neither warns nor stops until the next day', () => {
    const r = rig([USD]);
    start(r, 's1', T0);
    start(r, 's2', T0);
    r.send('s1', request(10, 12), T0 + S);
    expect(r.budget.status({ session: 's1' }).items[0]).toMatchObject({ used: 12, pct: 60, known: true });
    // A model the price table does not know: the request has no amount of its own.
    const { costUsd: _, ...unpriced } = request(10, 0);
    r.send('s2', unpriced, T0 + 2 * S);
    // $12 + $10 is $22 of $20, but a part of the day is not measured: the day's amount is not known.
    r.send('s1', request(10, 10), T0 + 3 * S);
    expect(r.budget.status({ session: 's1' }).items[0]).toMatchObject({ used: 0, pct: 0, known: false });
    expect(r.budget.check('s1', T0 + 3 * S)).toEqual({ block: false });
    expect(r.budget.check('s2', T0 + 3 * S)).toEqual({ block: false });
    expect(u12(r)).toEqual([]);
    // 21:00 UTC is midnight in Istanbul: the 23rd has no unpriced request, and $16 of $20 is said.
    const midnight = Date.UTC(2026, 10, 22, 21, 0, 0);
    r.send('s1', request(10, 16), midnight + S);
    expect(r.budget.status({ session: 's1' }).items[0]).toMatchObject({
      day: '2026-11-23',
      used: 16,
      pct: 80,
      known: true,
    });
    expect(u12(r).map((a) => [a.sessionId, a.detail])).toEqual([['s1', 'gun']]);
  });

  it('the reason names the amount in dollars, in English when the engine speaks English', () => {
    const r = rig([USD], { lang: 'en' });
    start(r, 's1', T0);
    r.send('s1', request(10, 20.5), T0 + S);
    const v = r.budget.check('s1', T0 + S);
    expect(v.block && v.reason).toBe(
      `${brand.name}: the budget threshold is reached ($20.50 of $20.00, today's estimated amount at list price). This request did not reach the agent. To go on, choose “Continue this once” in the Workshop's attention strip or raise the limit, then send the request again.`,
    );
  });
});

describe('[BRM-KULLANIM] a limit window', () => {
  const snapshot = (usedPct: number, resetsAt: number) => ({
    kind: 'usage.snapshot',
    channel: 'statusline',
    rateLimits: [{ kind: 'five_hour', usedPct, resetsAt }],
  });

  it('a window not yet seen stops and says nothing; seen at 90 % of an 85 % threshold, it stops', () => {
    const r = rig([WIN]);
    start(r, 's1', T0);
    expect(r.budget.status({ session: 's1' }).items[0]).toMatchObject({ known: false, used: 0, pct: 0 });
    expect(r.budget.check('s1', T0)).toEqual({ block: false });
    r.send('s1', snapshot(90, T0 + H), T0 + S);
    // 90 of 85 is 105 %.
    expect(r.budget.status({ session: 's1' }).items[0]).toMatchObject({ known: true, used: 90, pct: 105 });
    const v = r.budget.check('s1', T0 + S);
    expect(v.block && v.reason).toContain('(5 saatlik sınır: %90 / %85)');
    expect(u12(r).map((a) => a.detail)).toEqual(['pencere']);
  });

  it('once the window resets, the old reading says nothing; the new period is a new scope', () => {
    const r = rig([WIN]);
    start(r, 's1', T0);
    r.send('s1', snapshot(90, T0 + H), T0 + S);
    expect(r.budget.check('s1', T0 + H - 1).block).toBe(true);
    expect(r.budget.check('s1', T0 + H)).toEqual({ block: false });
    r.alerts.dismiss(u12(r)[0]?.id ?? '');
    r.send('s1', snapshot(5, T0 + 6 * H), T0 + H + S);
    expect(r.budget.status({ session: 's1' }).items[0]).toMatchObject({ known: true, used: 5, pct: 5 });
    // 70 of 85 is 82 % in the new window: said again there.
    r.send('s1', snapshot(70, T0 + 6 * H), T0 + 2 * H);
    expect(u12(r).map((a) => a.detail)).toEqual(['pencere']);
  });
});

describe("[BRM-KULLANIM] a project's tokens, and what the store kept", () => {
  it("adds up the project's sessions and reads them back after a restart", () => {
    // Named to the shop: another project's sessions are left out of it.
    const r = rig([{ ...PROJ, projectId: SHOP }]);
    start(r, 's1', T0);
    start(r, 's2', T0);
    start(r, 'elsewhere', T0, '/Users/demo/other');
    r.send('s1', request(600, 1), T0 + S);
    r.send('elsewhere', request(5000, 1), T0 + S);
    expect(u12(r)).toEqual([]);
    expect(r.budget.status({ session: 'elsewhere' }).items).toEqual([]);
    r.send('s2', request(300, 1), T0 + 2 * S);
    // 900 of 1000 is 90 %, said under the session that got it there.
    expect(u12(r).map((a) => [a.sessionId, a.projectId, a.detail])).toEqual([['s2', SHOP, 'proje']]);
    expect(r.budget.status({ project: SHOP }).items).toEqual([
      {
        thresholdId: 'proje',
        kind: 'projectTokens',
        action: 'warn',
        limit: 1000,
        effectiveLimit: 1000,
        used: 900,
        pct: 90,
        projectId: SHOP,
        known: true,
      },
    ]);
    // A warning only: nothing is stopped.
    expect(r.budget.check('s1', T0 + 2 * S)).toEqual({ block: false });

    // Another run on the same store: the rollups give the same figures before any new event. Not
    // named to a project, the threshold counts each session's own.
    const again = new BudgetService({
      store: r.store,
      clock: r.clock,
      settings: () => ({ thresholds: [PROJ] }),
      tzOffsetMinutes: () => IST,
    });
    again.load();
    expect(again.status({ project: SHOP }).items[0]).toMatchObject({ used: 900, pct: 90 });
    expect(again.status({ session: 'elsewhere' }).items[0]).toMatchObject({ used: 5000, pct: 500 });
  });
});

describe('[BRM-KULLANIM] the settings and the demo', () => {
  it('a changed threshold applies at once; its open U-12 closes and it can speak again', () => {
    const r = rig([TOK]);
    start(r, 's1', T0);
    r.send('s1', request(850, 1), T0 + S);
    expect(u12(r)).toHaveLength(1);
    r.thresholds = [{ ...TOK, limit: 800 }];
    r.budget.reload();
    // 850 of 800 is 106 %: closed as the old threshold, said again as the new one, and stopped.
    expect(r.changes.slice(-2).map((c) => [c.type, c.alert.id])).toEqual([
      ['cleared', 's1:U-12:oturum:1'],
      ['raised', 's1:U-12:oturum:2'],
    ]);
    expect(r.budget.check('s1', T0 + S).block).toBe(true);
    r.thresholds = [];
    r.budget.reload();
    expect(u12(r)).toEqual([]);
    expect(r.budget.check('s1', T0 + S)).toEqual({ block: false });
  });

  it("the demo's sessions are not counted, raised or stopped", () => {
    const r = rig([TOK, USD], { skip: (id) => id === 'demo' });
    start(r, 'demo', T0);
    r.send('demo', request(5000, 50), T0 + S);
    expect(r.budget.check('demo', T0 + S)).toEqual({ block: false });
    expect(r.budget.continueOnce('demo')).toEqual({ ok: false, why: 'session' });
    expect(u12(r)).toEqual([]);
    expect(r.budget.status({}).items[1]).toMatchObject({ kind: 'dayCost', used: 0 });
  });
});

describe('[ENT-API] GET /api/v1/budget and POST /api/v1/budget/continue', () => {
  let r: Rig;
  beforeEach(() => {
    r = rig([TOK, USD]);
    start(r, 's1', T0);
    r.send('s1', request(1000, 4), T0 + S);
  });

  it("gives a session's thresholds, not cached", async () => {
    const res = await call(r.app, 'GET', `${BUDGET_PATH}?session=s1`);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    const status = BudgetStatus.parse(res.body);
    expect(status.blocking).toBe(true);
    expect(status.items.map((i) => [i.thresholdId, i.used, i.pct, i.known])).toEqual([
      ['oturum', 1000, 100, true],
      ['gun', 4, 20, true],
    ]);
  });

  it('without a session the account: the session tokens are unknown', async () => {
    const res = await call(r.app, 'GET', BUDGET_PATH);
    const status = BudgetStatus.parse(res.body);
    expect(status.items.map((i) => [i.thresholdId, i.known])).toEqual([
      ['oturum', false],
      ['gun', true],
    ]);
    expect(status.blocking).toBe(false);
  });

  it('continue raises a stopped session once; while it is not stopped the call is refused with 409', async () => {
    const res = await call(r.app, 'POST', BUDGET_CONTINUE_PATH, { sessionId: 's1' });
    expect(res.status).toBe(200);
    const status = BudgetStatus.parse(res.body);
    expect(status.items[0]).toMatchObject({ effectiveLimit: 1200, pct: 83 });
    // $4 of $24 is 16 %.
    expect(status.items[1]).toMatchObject({ effectiveLimit: 24, pct: 16 });
    expect(status.blocking).toBe(false);
    expect(status.continued).toBe(1);
    // Not stopped any more: a second call raises nothing (security finding G5 at the A13 gate).
    const again = await call(r.app, 'POST', BUDGET_CONTINUE_PATH, { sessionId: 's1' });
    expect(again.status).toBe(409);
    expect(Problem.parse(again.body)).toMatchObject({ code: 'conflict', detail: 'not-stopped' });
    expect(r.budget.status({ session: 's1' })).toMatchObject({ continued: 1 });
    expect(r.budget.status({ session: 's1' }).items[0]).toMatchObject({ effectiveLimit: 1200 });
  });

  it('an unknown session is 404; a bad body or query is 422', async () => {
    const unknown = await call(r.app, 'POST', BUDGET_CONTINUE_PATH, { sessionId: 'nobody' });
    expect(unknown.status).toBe(404);
    expect(Problem.parse(unknown.body)).toMatchObject({ code: 'not-found', detail: 'session' });
    for (const bad of [{}, { sessionId: '' }, { sessionId: 's1', extra: 1 }]) {
      expect((await call(r.app, 'POST', BUDGET_CONTINUE_PATH, bad)).status).toBe(422);
    }
    expect((await call(r.app, 'GET', `${BUDGET_PATH}?session=`)).status).toBe(422);
    // Nothing was raised by the refused calls.
    expect(r.budget.status({ session: 's1' }).items[0]).toMatchObject({ effectiveLimit: 1000 });
  });

  it('needs the token and the local origin, like every route', async () => {
    expect((await call(r.app, 'GET', BUDGET_PATH, undefined, { authorization: 'Bearer wrong' })).status).toBe(401);
    const foreign = await call(
      r.app,
      'POST',
      BUDGET_CONTINUE_PATH,
      { sessionId: 's1' },
      { origin: 'http://evil.test' },
    );
    expect(foreign.status).toBe(403);
    expect(r.budget.status({ session: 's1' }).items[0]).toMatchObject({ effectiveLimit: 1000 });
  });
});
