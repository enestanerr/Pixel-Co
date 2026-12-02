// group: ENT-API, GUV-YEREL
// Read API (docs/18 §1, §3) over a real SQLite store fed through the pipeline and the session
// tracker. Every success body is checked against the shared schema from core, every error
// against the problem schema. Expected numbers are worked out by hand next to each case.
import {
  type Draft,
  EventPage,
  FixedClock,
  LimitsReport,
  type ModelPrice,
  Problem,
  ProjectDetail,
  ProjectList,
  SeqSource,
  SessionPage,
  SessionSummary,
  UsageReport,
} from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ForecastChecks } from '../src/accuracy/checks.ts';
import { LimitForecaster } from '../src/limits/forecaster.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { PlanService } from '../src/plans/service.ts';
import { createApp } from '../src/server/app.ts';
import { projectId, resolveProject } from '../src/sessions/project.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { SqliteStore } from '../src/store/index.ts';
import type { Timers } from '../src/timers.ts';

// 2026-11-20T12:00:00Z
const T0 = 1_795_176_000_000;
const S = 1000;
const MIN = 60 * S;
const H = 60 * MIN;
const PORT = 47318;
const TOKEN = 'k'.repeat(43);

const PRICE: ModelPrice = {
  label: 'A',
  prices: { input: 1, cacheWrite5m: 2, cacheWrite1h: 3, cacheRead: 0.5, output: 4 },
};
const exists = (p: string) => p === '/Users/demo/shop/.git';
const SHOP = projectId('/Users/demo/shop', 'linux');
const NOTES = projectId('/Users/demo/notes', 'linux');

let store: SqliteStore;
let clock: FixedClock;
let tracker: SessionTracker;
let fetchApp: (r: Request) => Response | Promise<Response>;

const noTimers: Timers = { set: () => 0, clear: () => {} };

beforeEach(() => {
  clock = new FixedClock(T0);
  store = SqliteStore.open(':memory:', { clock });
  const tasks: Array<() => void> = [];
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: (run) => tasks.push(run) });
  tracker = new SessionTracker({
    store,
    clock,
    pricing: (m) => (m === 'model-a' ? PRICE : undefined),
    resolve: (cwd) => resolveProject(cwd, { exists, platform: 'linux' }),
    timers: noTimers,
    tzOffsetMinutes: () => 0,
  });
  tracker.attach(pipeline);
  // The plan and accuracy routes are there only with their services; no plan file is ever read.
  const checks = new ForecastChecks({ store, clock });
  const plans = new PlanService({
    store,
    tracker,
    clock,
    resolve: (cwd) => resolveProject(cwd, { exists, platform: 'linux' }),
    submit: (draft) => pipeline.submit({ draft }),
    timers: noTimers,
    find: () => undefined,
    checks,
  });
  fetchApp = createApp({
    token: TOKEN,
    port: () => PORT,
    pipeline,
    api: {
      store,
      tracker,
      levels: () => ({ 'claude-code': 1 }),
      limits: new LimitForecaster({ store, clock }),
      plans,
      checks,
    },
  }).fetch;
  const send = (sessionId: string, ts: number, draft: Record<string, unknown>) => {
    clock.set(ts);
    pipeline.submit({ draft: { sessionId, agent: 'claude-code', channel: 'hook', ...draft } as Draft, ts });
    while (tasks.length > 0) tasks.shift()?.();
  };
  const usage = (sessionId: string, ts: number, channel: string, model: string, n: number[]) =>
    send(sessionId, ts, {
      kind: 'usage.request',
      channel,
      requestId: `r${ts}`,
      model,
      inputTokens: n[0],
      outputTokens: n[1],
      cacheReadTokens: n[2],
      cacheWriteTokens: n[3],
    });
  // s1: shop, ended after ten minutes; one priced request through telemetry.
  send('s1', T0, { kind: 'session.started', source: 'startup', cwd: '/Users/demo/shop', model: 'model-a' });
  send('s1', T0 + S, { kind: 'prompt.submitted', length: 5, preview: 'hello' });
  usage('s1', T0 + 2 * S, 'otel', 'model-a', [1000, 500, 2000, 100]);
  send('s1', T0 + 10 * MIN, { kind: 'session.ended', reason: 'clear' });
  // s2: shop (a sub-folder), still open; unpriced requests from the session log on two days.
  send('s2', T0 + H, { kind: 'session.started', source: 'startup', cwd: '/Users/demo/shop/api', model: 'model-b' });
  usage('s2', T0 + H + S, 'transcript', 'model-b', [10, 20, 0, 5]);
  usage('s2', T0 + 13 * H, 'transcript', 'model-b', [30, 40, 7, 0]);
  // s3: notes (no git), open; the status line reports two limit windows.
  send('s3', T0 + 13 * H + 10 * S, { kind: 'session.started', source: 'startup', cwd: '/Users/demo/notes' });
  send('s3', T0 + 13 * H + 20 * S, {
    kind: 'usage.snapshot',
    channel: 'statusline',
    rateLimits: [
      { kind: 'five_hour', usedPct: 23.5, resetsAt: T0 + 15 * H },
      { kind: 'seven_day', usedPct: 4 },
    ],
  });
  clock.set(T0 + 13 * H + 30 * S);
  tracker.flush();
});

afterEach(() => {
  tracker.dispose();
  store.close();
});

interface Reply {
  status: number;
  headers: Headers;
  body: unknown;
}

async function get(path: string, headers: Record<string, string | undefined> = {}): Promise<Reply> {
  const all: Record<string, string> = {};
  const merged = { host: `127.0.0.1:${PORT}`, authorization: `Bearer ${TOKEN}`, ...headers };
  for (const [k, v] of Object.entries(merged)) if (v !== undefined) all[k] = v;
  const res = await fetchApp(new Request(`http://127.0.0.1:${PORT}${path}`, { headers: all }));
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text === '' ? undefined : JSON.parse(text) };
}

async function problemOf(path: string, headers: Record<string, string | undefined> = {}) {
  const r = await get(path, headers);
  expect(r.headers.get('content-type')).toBe('application/problem+json; charset=utf-8');
  return { status: r.status, ...Problem.parse(r.body) };
}

describe('[ENT-API] projects', () => {
  it('lists projects by latest activity with their open sessions', async () => {
    const r = await get('/api/v1/projects');
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toMatch(/^application\/json/);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(ProjectList.parse(r.body)).toEqual({
      items: [
        {
          id: NOTES,
          name: 'notes',
          root: '/Users/demo/notes',
          firstSeen: T0 + 13 * H + 10 * S,
          lastSeen: T0 + 13 * H + 20 * S,
          openSessions: 1,
        },
        { id: SHOP, name: 'shop', root: '/Users/demo/shop', firstSeen: T0, lastSeen: T0 + 13 * H, openSessions: 1 },
      ],
    });
  });

  it('one project with its session count, agents and their connection level; an unknown id is 404', async () => {
    const r = await get(`/api/v1/projects/${SHOP}`);
    expect(ProjectDetail.parse(r.body)).toEqual({
      id: SHOP,
      name: 'shop',
      root: '/Users/demo/shop',
      firstSeen: T0,
      lastSeen: T0 + 13 * H,
      openSessions: 1,
      sessions: 2,
      agents: ['claude-code'],
      connection: [{ agent: 'claude-code', level: 1 }],
    });
    expect(await problemOf('/api/v1/projects/nope?lang=en')).toEqual({
      status: 404,
      code: 'not-found',
      title: 'Not found.',
    });
  });
});

describe('[ENT-API] sessions', () => {
  it('pages session summaries newest first with a cursor', async () => {
    const first = await get(`/api/v1/projects/${SHOP}/sessions?limit=1`);
    const p1 = SessionPage.parse(first.body);
    expect(p1.items.map((s) => [s.id, s.state, s.projectId])).toEqual([['s2', 'working', SHOP]]);
    expect(p1.next).toBe('s2');
    const p2 = SessionPage.parse((await get(`/api/v1/projects/${SHOP}/sessions?limit=1&before=s2`)).body);
    expect(p2.items.map((s) => [s.id, s.state])).toEqual([['s1', 'ended']]);
    expect(p2.next).toBeUndefined();
    // (1000·1 + 100·2 + 2000·0.5 + 500·4) / 1e6 USD; s2 has no price, so no cost.
    expect(p2.items[0]?.usage).toMatchObject({ input: 1000, costUsd: 0.0042, provenance: 'measured' });
    const all = SessionPage.parse((await get(`/api/v1/projects/${SHOP}/sessions`)).body);
    expect(all.items.map((s) => s.id)).toEqual(['s2', 's1']);
    expect(all.items[0]?.usage.costUsd).toBeUndefined();
    expect(all.items[0]?.usage.provenance).toBe('estimated');
  });

  it('rejects a page size outside 1–500 and a cursor from another project', async () => {
    for (const limit of ['0', '501', 'abc', '2.5', '']) {
      expect(await problemOf(`/api/v1/projects/${SHOP}/sessions?limit=${limit}&lang=en`)).toEqual({
        status: 422,
        code: 'invalid-request',
        title: 'The request is not valid.',
        detail: 'limit',
      });
    }
    expect((await get(`/api/v1/projects/${SHOP}/sessions?limit=500`)).status).toBe(200);
    expect(await problemOf(`/api/v1/projects/${SHOP}/sessions?before=s3`)).toMatchObject({
      status: 422,
      detail: 'before',
    });
    expect(await problemOf('/api/v1/projects/nope/sessions')).toMatchObject({ status: 404, code: 'not-found' });
  });

  it('one session summary; an unknown id is 404', async () => {
    const r = await get('/api/v1/sessions/s3');
    expect(SessionSummary.parse(r.body)).toMatchObject({
      id: 's3',
      projectId: NOTES,
      state: 'working',
      cwd: '/Users/demo/notes',
    });
    expect(await problemOf('/api/v1/sessions/nope')).toMatchObject({ status: 404, code: 'not-found' });
  });

  it('a stored summary this build cannot read is rebuilt from the events', async () => {
    const row = store.getSession('s1');
    if (!row) throw new Error('s1 missing');
    store.upsertSession({ ...row, summary: { shape: 'from an older build' } });
    const s = SessionSummary.parse((await get('/api/v1/sessions/s1')).body);
    expect(s).toMatchObject({ id: 's1', state: 'ended', endedAt: T0 + 10 * MIN, turns: 1, projectId: SHOP });
  });
});

describe('[ENT-API] raw events', () => {
  it('pages a session events newest first, with a kind filter', async () => {
    const all = EventPage.parse((await get('/api/v1/sessions/s1/events')).body);
    expect(all.items.map((e) => e.kind)).toEqual([
      'session.ended',
      'usage.request',
      'prompt.submitted',
      'session.started',
    ]);
    expect(all.next).toBeUndefined();
    const p1 = EventPage.parse((await get('/api/v1/sessions/s1/events?limit=3')).body);
    expect(p1.items).toHaveLength(3);
    expect(p1.next).toBe(p1.items[2]?.id);
    const p2 = EventPage.parse((await get(`/api/v1/sessions/s1/events?limit=3&before=${p1.next}`)).body);
    expect(p2.items.map((e) => e.kind)).toEqual(['session.started']);
    const kinds = EventPage.parse((await get('/api/v1/sessions/s1/events?kind=usage.request,session.ended')).body);
    expect(kinds.items.map((e) => e.kind)).toEqual(['session.ended', 'usage.request']);
  });

  it('rejects an unknown kind; an unknown session is 404', async () => {
    expect(await problemOf('/api/v1/sessions/s1/events?kind=usage.request,nope')).toMatchObject({
      status: 422,
      detail: 'kind',
    });
    expect(await problemOf('/api/v1/sessions/nope/events')).toMatchObject({ status: 404 });
  });
});

describe('[ENT-API] usage', () => {
  it('groups a project usage by day, model or session', async () => {
    // Day 20: s1 (1000, 500, 2000, 100, $0.0042, telemetry) + s2 (10, 20, 0, 5, no price, log).
    // Day 21: s2 (30, 40, 7, 0, no price, log). Total tokens = input + output + cache write.
    // The telemetry request came without a cost: its $0.0042 is worked out from the price table,
    // so it is an estimate even though its tokens were measured (İ-05).
    const byDay = UsageReport.parse((await get(`/api/v1/projects/${SHOP}/usage`)).body);
    expect(byDay).toEqual({
      projectId: SHOP,
      by: 'day',
      rows: [
        {
          key: '2026-11-20',
          input: 1010,
          output: 520,
          cacheRead: 2000,
          cacheWrite: 105,
          totalTokens: 1635,
          provenance: 'estimated',
          costProvenance: 'unknown',
        },
        {
          key: '2026-11-21',
          input: 30,
          output: 40,
          cacheRead: 7,
          cacheWrite: 0,
          totalTokens: 70,
          provenance: 'estimated',
          costProvenance: 'unknown',
        },
      ],
      total: {
        input: 1040,
        output: 560,
        cacheRead: 2007,
        cacheWrite: 105,
        totalTokens: 1705,
        provenance: 'estimated',
        costProvenance: 'unknown',
      },
    });
    const byModel = UsageReport.parse((await get(`/api/v1/projects/${SHOP}/usage?by=model`)).body);
    expect(byModel.rows).toEqual([
      {
        key: 'model-a',
        input: 1000,
        output: 500,
        cacheRead: 2000,
        cacheWrite: 100,
        totalTokens: 1600,
        costUsd: 0.0042,
        provenance: 'measured',
        costProvenance: 'estimated',
      },
      {
        key: 'model-b',
        input: 40,
        output: 60,
        cacheRead: 7,
        cacheWrite: 5,
        totalTokens: 105,
        provenance: 'estimated',
        costProvenance: 'unknown',
      },
    ]);
    const bySession = UsageReport.parse((await get(`/api/v1/projects/${SHOP}/usage?by=session&from=2026-11-21`)).body);
    expect(bySession).toMatchObject({ by: 'session', from: '2026-11-21' });
    expect(bySession.rows.map((r) => [r.key, r.totalTokens])).toEqual([['s2', 70]]);
  });

  it('groups by agent: each agent its own row, the total over them (docs/16 §6, A12 gate)', async () => {
    // Every session is Claude Code's: one row, the whole total (1600 + 35 + 70 = 1705 tokens).
    const one = UsageReport.parse((await get(`/api/v1/projects/${SHOP}/usage?by=agent`)).body);
    expect(one.rows.map((r) => [r.key, r.totalTokens])).toEqual([['claude-code', 1705]]);
    const row = store.getSession('s2');
    if (!row) throw new Error('s2 missing');
    store.upsertSession({ ...row, agent: 'codex' });
    try {
      // s1 is Claude Code's (1000 + 500 + 100 = 1600, measured); s2 is now Codex's (35 + 70 = 105, from its log).
      const two = UsageReport.parse((await get(`/api/v1/projects/${SHOP}/usage?by=agent`)).body);
      expect(two.rows.map((r) => [r.key, r.totalTokens, r.provenance])).toEqual([
        ['claude-code', 1600, 'measured'],
        ['codex', 105, 'estimated'],
      ]);
      expect(two.total.totalTokens).toBe(1705);
    } finally {
      store.upsertSession(row);
    }
    expect(await problemOf(`/api/v1/projects/${SHOP}/usage?by=person`)).toMatchObject({ status: 422 });
  });

  it('a project without usage has empty rows and an unknown provenance', async () => {
    const r = UsageReport.parse((await get(`/api/v1/projects/${NOTES}/usage?to=2026-11-21`)).body);
    expect(r).toEqual({
      projectId: NOTES,
      by: 'day',
      to: '2026-11-21',
      rows: [],
      total: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        provenance: 'unknown',
        costProvenance: 'unknown',
      },
    });
  });

  it('rejects a bad range or grouping', async () => {
    const bad = (q: string) => problemOf(`/api/v1/projects/${SHOP}/usage?${q}`);
    expect(await bad('from=2026-11-21&to=2026-11-20')).toMatchObject({ status: 422, detail: 'from' });
    expect(await bad('from=2026-13-01')).toMatchObject({ status: 422, detail: 'from' });
    expect(await bad('to=20261120')).toMatchObject({ status: 422, detail: 'to' });
    expect(await bad('by=week')).toMatchObject({ status: 422, detail: 'by' });
    expect(await problemOf('/api/v1/projects/nope/usage')).toMatchObject({ status: 404 });
  });
});

describe('[ENT-API] import while another runs, limits before any measurement', () => {
  it('a second import while one is running is a conflict (409 import)', async () => {
    const clock = new FixedClock(T0);
    const none = SqliteStore.open(':memory:', { clock });
    const pipeline = new Pipeline({ store: none, clock, ids: new SeqSource('X') });
    const app = createApp({
      token: TOKEN,
      port: () => PORT,
      pipeline,
      control: { stop: () => {}, importNow: async () => undefined },
    });
    const res = await app.fetch(
      new Request(`http://127.0.0.1:${PORT}/api/v1/import`, {
        method: 'POST',
        headers: {
          host: `127.0.0.1:${PORT}`,
          authorization: `Bearer ${TOKEN}`,
          'content-type': 'application/json',
        },
        body: '{}',
      }),
    );
    expect(res.status).toBe(409);
    expect(Problem.parse(await res.json())).toMatchObject({ code: 'conflict', detail: 'import' });
    none.close();
  });

  it('no measurement yet: no windows, never a made-up zero', async () => {
    const clock = new FixedClock(T0);
    const empty = SqliteStore.open(':memory:', { clock });
    const pipeline = new Pipeline({ store: empty, clock, ids: new SeqSource('Y') });
    const tracker = new SessionTracker({ store: empty, clock, pricing: () => undefined });
    const app = createApp({ token: TOKEN, port: () => PORT, pipeline, api: { store: empty, tracker } });
    const res = await app.fetch(
      new Request(`http://127.0.0.1:${PORT}/api/v1/limits`, {
        headers: { host: `127.0.0.1:${PORT}`, authorization: `Bearer ${TOKEN}` },
      }),
    );
    expect(res.status).toBe(200);
    expect(LimitsReport.parse(await res.json())).toEqual({ windows: [] });
    empty.close();
  });
});

describe('[ENT-API] limits', () => {
  it('the newest measurement of each window, with the channel that measured it', async () => {
    // One reading of each window: a forecast needs three in the stretch looked at.
    const r = LimitsReport.parse((await get('/api/v1/limits')).body);
    const few = { ok: false, reason: 'too-few-samples' };
    expect(r).toEqual({
      windows: [
        {
          kind: 'five_hour',
          usedPct: 23.5,
          resetsAt: T0 + 15 * H,
          measuredAt: T0 + 13 * H + 20 * S,
          agent: 'claude-code',
          source: 'statusline',
          forecast: few,
        },
        {
          kind: 'seven_day',
          usedPct: 4,
          measuredAt: T0 + 13 * H + 20 * S,
          agent: 'claude-code',
          source: 'statusline',
          forecast: few,
        },
      ],
    });
  });
});

describe('[ENT-API] language and voice', () => {
  it('error titles follow ?lang= first, then Accept-Language', async () => {
    expect((await problemOf('/api/v1/sessions/nope?lang=tr')).title).toBe('Kayıt bulunamadı.');
    expect((await problemOf('/api/v1/sessions/nope', { 'accept-language': 'en-US,en;q=0.9' })).title).toBe(
      'Not found.',
    );
    expect((await problemOf('/api/v1/sessions/nope?lang=tr', { 'accept-language': 'en-US' })).title).toBe(
      'Kayıt bulunamadı.',
    );
  });

  it('an unknown language or voice is 422; a known voice is accepted', async () => {
    expect(await problemOf('/api/v1/projects?lang=xx')).toMatchObject({ status: 422, detail: 'lang' });
    expect(await problemOf('/api/v1/projects?voice=loud')).toMatchObject({ status: 422, detail: 'voice' });
    expect((await get('/api/v1/projects?voice=expert&lang=en')).status).toBe(200);
    expect((await get('/api/v1/sessions/s1?voice=simple')).status).toBe(200);
  });
});

const ROUTES = [
  '/api/v1/projects',
  `/api/v1/projects/${SHOP}`,
  `/api/v1/projects/${SHOP}/sessions`,
  `/api/v1/projects/${SHOP}/usage`,
  `/api/v1/projects/${SHOP}/plan`,
  `/api/v1/projects/${SHOP}/accuracy`,
  '/api/v1/sessions/s1',
  '/api/v1/sessions/s1/events',
  '/api/v1/sessions/s1/pace',
  '/api/v1/limits',
];

describe('[GUV-YEREL] every read route', () => {
  it.each(ROUTES)('%s refuses a missing or wrong token, a foreign Host and a foreign Origin', async (route) => {
    expect(await problemOf(route, { authorization: undefined })).toMatchObject({ status: 401, code: 'unauthorized' });
    expect(await problemOf(route, { authorization: `Bearer ${'x'.repeat(43)}` })).toMatchObject({ status: 401 });
    expect(await problemOf(route, { host: `evil.example:${PORT}` })).toMatchObject({
      status: 403,
      code: 'forbidden-origin',
    });
    expect(await problemOf(route, { host: '127.0.0.1:1' })).toMatchObject({ status: 403 });
    // Near misses: a Host without the port, the same name on another port, the IPv6 loopback.
    for (const host of ['127.0.0.1', 'localhost', `localhost:${PORT + 1}`, `[::1]:${PORT}`]) {
      expect(await problemOf(route, { host })).toMatchObject({ status: 403 });
    }
    expect(await problemOf(route, { origin: 'http://evil.example' })).toMatchObject({ status: 403 });
    // A sandboxed frame or a file:// page sends the literal Origin "null": that is not "no Origin".
    expect(await problemOf(route, { origin: 'null' })).toMatchObject({ status: 403 });
    expect(await problemOf(route, { origin: `http://localhost:${PORT + 1}` })).toMatchObject({ status: 403 });
    const ok = await get(route, { origin: `http://localhost:${PORT}` });
    expect(ok.status).toBe(200);
    expect(ok.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('a refused request reveals nothing about the data', async () => {
    const r = await get(`/api/v1/projects/${SHOP}/sessions`, { authorization: undefined });
    expect(JSON.stringify(r.body)).not.toMatch(/shop|s1|s2|demo/);
  });
});
