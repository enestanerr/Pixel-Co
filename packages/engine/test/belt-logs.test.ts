// group: ENT-API, GUV-YEREL
// Every change a holder of the token can make is written to the log (decision 0026; A11 gate finding 5):
// "allow this command in this session" (`POST /api/v1/guard/allow`) writes the rule and the session,
// "continue this once" (`POST /api/v1/budget/continue`) the session, the threshold that stopped it (or
// the one nearest its limit) and the new factor of its limits. Never the target, the command, a limit,
// an amount or the token. Each expected line is written by hand from the request sent.
import { type Alert, type BudgetThreshold, type Draft, FixedClock, SeqSource } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { BudgetService } from '../src/budget/service.ts';
import { engineGuard, guardWarnings } from '../src/guard/service.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import type { LogEntry } from '../src/runtime/log.ts';
import { createApp } from '../src/server/app.ts';
import { resolveProject } from '../src/sessions/project.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { MemoryStore } from '../src/store/index.ts';

const T0 = Date.UTC(2026, 10, 22, 10, 0, 0);
const S = 1000;
const PORT = 47323;
const TOKEN = 'l'.repeat(43);

async function post(fetch: (r: Request) => Promise<Response> | Response, url: string, body: unknown): Promise<number> {
  const res = await fetch(
    new Request(`http://127.0.0.1:${PORT}${url}`, {
      method: 'POST',
      headers: {
        host: `127.0.0.1:${PORT}`,
        authorization: `Bearer ${TOKEN}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    }),
  );
  await res.arrayBuffer();
  return res.status;
}

describe('[ENT-API] an allowance writes one log line: the rule and the session', () => {
  function rig() {
    const clock = new FixedClock(T0);
    const store = new MemoryStore();
    const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: () => {} });
    const logs: LogEntry[] = [];
    const guard = engineGuard({
      store,
      tracker: { summary: () => undefined },
      clock,
      submit: () => {},
      hook: () => 'on',
      userHome: '/Users/demo',
      log: (e) => logs.push(e),
    });
    const app = createApp({ token: TOKEN, port: () => PORT, pipeline, belt: { guard, lang: () => 'en' } });
    return { guard, app, logs };
  }

  // Each allowance follows a match the session had (security finding G5 at the A13 gate): `noteMatch`
  // stands for the U-08 warning the alert center raises, or the guard hook's own ask.
  it('through the route: the line names E-01 and the session, not the command', async () => {
    const r = rig();
    const target = 'rm -rf node_modules';
    r.guard.noteMatch('sess-1', 'E-01', target);
    expect(await post(r.app.fetch, '/api/v1/guard/allow', { sessionId: 'sess-1', rule: 'E-01', target })).toBe(200);
    expect(r.logs).toEqual([{ level: 'info', msg: 'guard-allowed', setting: 'guard.E-01', session: 'sess-1' }]);
    expect(JSON.stringify(r.logs)).not.toContain('node_modules');
    expect(JSON.stringify(r.logs)).not.toContain(TOKEN);
  });

  it('a path target of E-06 is not written either; each allowance is its own line', () => {
    const r = rig();
    r.guard.noteMatch('s1', 'E-06', '/Users/demo/shop/.env');
    r.guard.noteMatch('s2', 'E-08', 'git push origin main');
    r.guard.allow({ sessionId: 's1', rule: 'E-06', target: '/Users/demo/shop/.env' });
    r.guard.allow({ sessionId: 's2', rule: 'E-08', target: 'git push origin main' });
    expect(r.logs).toEqual([
      { level: 'info', msg: 'guard-allowed', setting: 'guard.E-06', session: 's1' },
      { level: 'info', msg: 'guard-allowed', setting: 'guard.E-08', session: 's2' },
    ]);
    expect(JSON.stringify(r.logs)).not.toMatch(/\.env|origin/);
  });

  it('a target the session never matched is not allowed, and writes nothing', async () => {
    const r = rig();
    r.guard.noteMatch('sess-1', 'E-01', 'rm -rf build');
    const ahead = { sessionId: 'sess-1', rule: 'E-01', target: 'rm -rf node_modules' };
    expect(await post(r.app.fetch, '/api/v1/guard/allow', ahead)).toBe(409);
    // The same target in another session, or under another rule, is not that match either.
    expect(
      await post(r.app.fetch, '/api/v1/guard/allow', { ...ahead, sessionId: 'sess-2', target: 'rm -rf build' }),
    ).toBe(409);
    expect(await post(r.app.fetch, '/api/v1/guard/allow', { ...ahead, rule: 'E-02', target: 'rm -rf build' })).toBe(
      409,
    );
    expect(r.logs).toEqual([]);
    expect(r.guard.state().allowed).toEqual([]);
  });

  it('a raised U-08 warning is a match the session had; a cut target, another rule or a closing is not', () => {
    const r = rig();
    const listen = guardWarnings(r.guard);
    const u08 = (extra: Partial<Alert>) =>
      ({ id: 'x', sessionId: 'sess-1', rule: 'U-08', guardRule: 'E-01', detail: 'rm -rf build', ...extra }) as Alert;
    listen({ type: 'raised', alert: u08({}), notify: 'none' });
    listen({ type: 'raised', alert: u08({ detail: 'rm -rf cut…', guardClipped: true }), notify: 'none' });
    listen({ type: 'raised', alert: u08({ rule: 'U-07', detail: 'rm -rf other' }), notify: 'none' });
    listen({ type: 'cleared', alert: u08({ detail: 'rm -rf gone' }) });
    expect(r.guard.allow({ sessionId: 'sess-1', rule: 'E-01', target: 'rm -rf build' })).toMatchObject({
      rule: 'E-01',
    });
    for (const target of ['rm -rf cut…', 'rm -rf other', 'rm -rf gone']) {
      expect(r.guard.allow({ sessionId: 'sess-1', rule: 'E-01', target })).toBeUndefined();
    }
  });

  it('a request the route turns down writes nothing', async () => {
    const r = rig();
    expect(await post(r.app.fetch, '/api/v1/guard/allow', { sessionId: 'sess-1', rule: 'E-10', target: 'x' })).toBe(
      422,
    );
    expect(r.logs).toEqual([]);
  });
});

describe('[ENT-API] "continue this once" writes one log line: the session, the threshold, the factor', () => {
  function rig(thresholds: BudgetThreshold[]) {
    const clock = new FixedClock(T0);
    const store = new MemoryStore();
    const queued: Array<() => void> = [];
    const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: (run) => queued.push(run) });
    const tracker = new SessionTracker({
      store,
      clock,
      pricing: () => undefined,
      tzOffsetMinutes: () => 0,
      resolve: (cwd) => resolveProject(cwd, { exists: () => false, platform: 'linux' }),
      timers: { set: () => 0, clear: () => {} },
    });
    const logs: LogEntry[] = [];
    const budget = new BudgetService({
      store,
      clock,
      settings: () => ({ thresholds }),
      tzOffsetMinutes: () => 0,
      lang: () => 'en',
      log: (e) => logs.push(e),
    });
    budget.load();
    budget.follow(tracker, pipeline);
    tracker.attach(pipeline);
    const app = createApp({ token: TOKEN, port: () => PORT, pipeline, budget: { budget } });
    let n = 0;
    const send = (sessionId: string, draft: Record<string, unknown>, at: number) => {
      clock.set(at);
      pipeline.submit({ draft: { sessionId, agent: 'claude-code', channel: 'hook', ...draft } as Draft, ts: at });
      while (queued.length > 0) queued.shift()?.();
      tracker.flush();
    };
    const tokens = (sessionId: string, input: number, at: number) =>
      send(
        sessionId,
        {
          kind: 'usage.request',
          channel: 'otel',
          requestId: `r${++n}`,
          model: 'claude-test',
          inputTokens: input,
          outputTokens: 0,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          costUsd: 0.01,
        },
        at,
      );
    send('s1', { kind: 'session.started', source: 'startup', cwd: '/Users/demo/shop' }, T0);
    return { budget, app, logs, tokens };
  }

  const stop = (id: string, limit: number): BudgetThreshold => ({ id, kind: 'sessionTokens', limit, action: 'stop' });

  it('the threshold that stopped the session, then 1.2 and 1.4 times its limits', async () => {
    const r = rig([stop('oturum', 1000)]);
    r.tokens('s1', 1000, T0 + S);
    expect(await post(r.app.fetch, '/api/v1/budget/continue', { sessionId: 's1' })).toBe(200);
    // Stopped again at the raised limit, then raised once more.
    r.tokens('s1', 200, T0 + 2 * S);
    r.budget.continueOnce('s1');
    expect(r.logs).toEqual([
      { level: 'info', msg: 'budget-continued', session: 's1', setting: 'budget.oturum', value: 1.2 },
      { level: 'info', msg: 'budget-continued', session: 's1', setting: 'budget.oturum', value: 1.4 },
    ]);
    // Neither the limit nor what was used.
    expect(JSON.stringify(r.logs)).not.toMatch(/1000|1200/);
  });

  it('the one that stops comes before a warning further past its limit', () => {
    const r = rig([{ id: 'uyari', kind: 'sessionTokens', limit: 500, action: 'warn' }, stop('dur', 1000)]);
    // 1000 tokens: the warning is at 200 %, the stop at 100 % and stopping.
    r.tokens('s1', 1000, T0 + S);
    r.budget.continueOnce('s1');
    expect(r.logs).toEqual([
      { level: 'info', msg: 'budget-continued', session: 's1', setting: 'budget.dur', value: 1.2 },
    ]);
  });

  // Since the A13 gate (security finding G5) a raise is taken only while a stop holds the session.
  it('none stopping: nothing is raised and nothing is written', async () => {
    const r = rig([stop('genis', 4000), stop('dar', 1000)]);
    // 500 tokens: 12.5 % of 4000, 50 % of 1000.
    r.tokens('s1', 500, T0 + S);
    expect(r.budget.continueOnce('s1')).toEqual({ ok: false, why: 'not-stopped' });
    expect(await post(r.app.fetch, '/api/v1/budget/continue', { sessionId: 's1' })).toBe(409);
    expect(r.logs).toEqual([]);
  });

  it('no threshold known or an unknown session: nothing is raised and nothing is written', () => {
    const r = rig([]);
    expect(r.budget.continueOnce('s1')).toEqual({ ok: false, why: 'not-stopped' });
    expect(r.budget.continueOnce('nobody')).toEqual({ ok: false, why: 'session' });
    expect(r.logs).toEqual([]);
  });
});
