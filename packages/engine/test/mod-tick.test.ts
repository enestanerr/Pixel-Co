// group: ENT-API, GUV-YEREL
// `POST /api/v1/mod/tick` (decision 0029 item 18): the measurement goes in as a `usage.snapshot` of
// the `mod` channel, and the band's summary and the pane's rows come back, worded by the engine
// from what it already works out (the Now card, the plan, the limits, alerts and the task queue).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  type Alert,
  brand,
  type Draft,
  FixedClock,
  formatCount,
  formatDuration,
  MOD_PANE_LINES,
  MOD_TICK_BODY_MAX,
  MOD_TICK_WAIT_MS,
  ModTickReply,
  Problem,
  SeqSource,
  t,
} from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LimitForecaster } from '../src/limits/forecaster.ts';
import { bandReply, lastLines } from '../src/mod/band.ts';
import { ModBook } from '../src/mod/book.ts';
import { projectFinder } from '../src/mod/project.ts';
import { isoToEpoch, modUsageDraft } from '../src/mod/usage.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { PlanService } from '../src/plans/service.ts';
import { createApp } from '../src/server/app.ts';
import { MOD_TICK_PATH } from '../src/server/mod.ts';
import { FeedService } from '../src/sessions/feed.ts';
import { resolveProject } from '../src/sessions/project.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { SqliteStore } from '../src/store/index.ts';
import { CheckpointBook } from '../src/tasks/checkpoints.ts';
import { QuestionBook } from '../src/tasks/questions.ts';
import { TaskQueue } from '../src/tasks/queue.ts';

// 2026-11-20T12:00:00Z
const T0 = 1_795_176_000_000;
const MIN = 60_000;
const PORT = 47318;
const TOKEN = 'm'.repeat(64);
const SESSION = 'sess-mod-1';

let tmp: string;
let proj: string;
let projectId: string;
let clock: FixedClock;
let store: SqliteStore;
let pipeline: Pipeline;
let tracker: SessionTracker;
let feed: FeedService;
let plans: PlanService;
let queue: TaskQueue;
let book: ModBook;
let alerts: Alert[];
let fetchApp: (r: Request) => Response | Promise<Response>;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mod-tick-'));
  proj = path.join(tmp, 'shop');
  fs.mkdirSync(path.join(proj, '.git'), { recursive: true });
  projectId = resolveProject(proj).id;
  clock = new FixedClock(T0);
  store = SqliteStore.open(':memory:', { clock });
  pipeline = new Pipeline({ store, clock, ids: new SeqSource('E') });
  tracker = new SessionTracker({ store, clock, pricing: () => undefined });
  tracker.attach(pipeline);
  feed = new FeedService({ tracker, clock });
  plans = new PlanService({
    store,
    tracker,
    clock,
    submit: (draft) => pipeline.submit({ draft }),
    find: () => undefined,
  });
  plans.attach(pipeline);
  queue = new TaskQueue({ store, clock, ids: new SeqSource('T') });
  const limits = new LimitForecaster({ store, clock });
  book = new ModBook(clock);
  alerts = [];
  fetchApp = createApp({
    token: TOKEN,
    port: () => PORT,
    pipeline,
    mod: {
      pipeline,
      book,
      flush: () => tracker.flush(),
      lang: () => 'en',
      sources: {
        clock,
        version: '0.9.0',
        summary: (id) => tracker.summary(id),
        now: (id, lang, voice) => feed.now(id, lang, voice),
        lines: (id, lang, voice) => lastLines(feed.turns(id, lang, voice), MOD_PANE_LINES * 2),
        projectOf: projectFinder(store),
        plan: (id) => plans.report(id),
        limits: () => limits.windows(),
        alerts: (id) => alerts.filter((a) => id === undefined || a.account || a.projectId === id),
        tasks: (id) => queue.waiting(id),
      },
    },
  }).fetch;
});

afterEach(async () => {
  await pipeline.idle();
  plans.dispose();
  tracker.dispose();
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** Hook events of a session, stored and summed up at once. */
async function hook(sessionId: string, drafts: Array<Record<string, unknown>>): Promise<void> {
  for (const d of drafts) {
    pipeline.submit({ draft: { sessionId, agent: 'claude-code', channel: 'hook', ...d } as Draft, ts: clock.now() });
  }
  await pipeline.idle();
  tracker.flush();
}

async function working(sessionId = SESSION): Promise<void> {
  await hook(sessionId, [
    { kind: 'session.started', source: 'startup', cwd: proj },
    { kind: 'prompt.submitted', length: 12, preview: 'fix the cart' },
    {
      kind: 'tool.started',
      toolUseId: 'tu-1',
      tool: 'Read',
      category: 'read',
      target: 'src/cart.ts',
      paths: ['src/cart.ts'],
    },
  ]);
}

/** A clipboard write (OSC 52), a line clear and a cursor move, a bidi override and a zero-width space. */
const HOSTILE = 'Fix\u001b]52;c;QUJD\u0007 the\u001b[2K\u001b[1A total\u202e!\u200b';
/** A character a terminal or a text direction obeys, or one that shows nothing; the line feed aside. */
const DRAWN_BAD = /(?!\n)[\p{Cc}\p{Cf}\u2028\u2029]/u;

/** Every string in an answer. */
function texts(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(texts);
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(texts);
  return [];
}

const USAGE = {
  context: { tokens: 84_000, window: 200_000, percent: 42 },
  rateLimits: [
    { kind: 'five_hour', percentUsed: 37.4, resetsAt: '2026-11-20T14:30:00Z' },
    { kind: 'seven_day', percentUsed: 12, resetsAt: 'next tuesday' },
  ],
  cost: { usd: 1.25 },
};

async function tick(body: unknown, headers: Record<string, string> = {}, q = '') {
  const all: Record<string, string> = {
    host: `127.0.0.1:${PORT}`,
    authorization: `Bearer ${TOKEN}`,
    'content-type': 'application/json',
    ...headers,
  };
  for (const [k, v] of Object.entries(all)) if (v === '') delete all[k];
  const res = await fetchApp(
    new Request(`http://127.0.0.1:${PORT}${MOD_TICK_PATH}${q}`, {
      method: 'POST',
      headers: all,
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
  return { status: res.status, headers: res.headers, body: (await res.json()) as unknown };
}

describe('[ENT-API] mod tick: the measurement', () => {
  it('is written as a usage.snapshot of the mod channel, the shares and the reset times read', async () => {
    await working();
    const res = await tick({ sessionId: SESSION, cwd: proj, usage: USAGE, version: '0.9.0' });
    expect(res.status).toBe(200);
    const snapshots = store.events({ sessionId: SESSION }).filter((e) => e.kind === 'usage.snapshot');
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]).toMatchObject({
      channel: 'mod',
      agent: 'claude-code',
      contextTokens: 84_000,
      contextWindow: 200_000,
      contextPct: 42,
      costUsd: 1.25,
      rateLimits: [
        { kind: 'five_hour', usedPct: 37.4, resetsAt: Date.parse('2026-11-20T14:30:00Z') },
        // a reset time that is not an ISO time is left out; the share stays
        { kind: 'seven_day', usedPct: 12 },
      ],
    });
    expect(tracker.summary(SESSION)?.connection.mod).toBe(true);
    expect(store.latestLimitSamples().map((r) => [r.kind, r.usedPct, r.channel])).toEqual(
      expect.arrayContaining([
        ['five_hour', 37.4, 'mod'],
        ['seven_day', 12, 'mod'],
      ]),
    );
  });

  it('a tick without a measurement writes nothing; the tick is still noted with its version', async () => {
    await working();
    const before = store.events({ sessionId: SESSION }).length;
    expect((await tick({ sessionId: SESSION, cwd: proj, version: '0.9.1' })).status).toBe(200);
    expect(store.events({ sessionId: SESSION })).toHaveLength(before);
    expect(book.latest()).toEqual({ at: T0, version: '0.9.1' });
    expect(book.of(SESSION)).toEqual({ at: T0, version: '0.9.1' });
  });

  it('reads only ISO times; the draft has the status line shape', () => {
    expect(isoToEpoch('2026-11-20T14:30:00.000+03:00')).toBe(Date.parse('2026-11-20T11:30:00Z'));
    expect(isoToEpoch('1795176000')).toBeUndefined();
    expect(isoToEpoch('2026-13-45T99:99:99Z')).toBeUndefined();
    expect(isoToEpoch(undefined)).toBeUndefined();
    expect(modUsageDraft('s', { context: { window: 1000 }, rateLimits: [] })).toEqual({
      sessionId: 's',
      agent: 'claude-code',
      channel: 'mod',
      kind: 'usage.snapshot',
      rateLimits: [],
      contextWindow: 1000,
    });
  });
});

describe('[ENT-API] mod tick: the band', () => {
  it('a known session gets the Now sentence, its state, the limit and the counts, in the engine language', async () => {
    await working();
    queue.add(projectId, { text: 'Check the checkout page' }, 'en');
    alerts = [
      {
        id: 'a1',
        rule: 'U-01',
        level: 'urgent',
        projectId,
        sessionId: SESSION,
        since: T0,
        raisedAt: T0,
        count: 1,
      },
    ];
    const res = await tick({ sessionId: SESSION, cwd: proj, usage: USAGE });
    const reply = ModTickReply.parse(res.body);
    const now = feed.now(SESSION, 'en', 'simple');
    expect(reply.pane).toBeUndefined();
    expect(reply.band).toMatchObject({
      version: '0.9.0',
      lang: 'en',
      known: true,
      state: 'working',
      sentence: now?.text,
      tone: now?.tone,
      phase: now?.phaseText,
      alerts: 1,
      urgent: true,
      tasks: 1,
      projectId,
    });
    // one reading is no pace yet: the share alone, of the fullest window
    expect(reply.band.limit).toEqual({ percent: 37.4, text: t('en', 'band.limit', { percent: 37 }) });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('?lang= wins over the engine language; the states map to the band four', async () => {
    await working();
    const tr = ModTickReply.parse((await tick({ sessionId: SESSION, cwd: proj }, {}, '?lang=tr')).body);
    expect(tr.band.lang).toBe('tr');
    expect(tr.band.sentence).toBe(feed.now(SESSION, 'tr', 'simple')?.text);
    await hook(SESSION, [{ kind: 'permission.requested', tool: 'Bash', target: 'npm test' }]);
    expect(ModTickReply.parse((await tick({ sessionId: SESSION, cwd: proj })).body).band.state).toBe('waiting');
    await hook(SESSION, [{ kind: 'session.ended', reason: 'exit' }]);
    expect(ModTickReply.parse((await tick({ sessionId: SESSION, cwd: proj })).body).band.state).toBe('done');
  });

  it('an unknown session says so, and still names the project of its folder when the engine knows it', async () => {
    await working();
    const known = ModTickReply.parse((await tick({ sessionId: 'never-seen', cwd: path.join(proj, 'src') })).body);
    expect(known.band).toMatchObject({
      known: false,
      state: 'waiting',
      tone: 'info',
      sentence: t('en', 'band.unknown', { app: brand.name }),
      projectId,
      alerts: 0,
      urgent: false,
    });
    const stranger = ModTickReply.parse(
      (await tick({ sessionId: 'never-seen', cwd: path.join(tmp, 'elsewhere') })).body,
    );
    expect(stranger.band.projectId).toBeUndefined();
    expect(stranger.band.tasks).toBe(0);
  });

  it('the plan progress and the time left, and a window running out, are worded for the band', async () => {
    await working();
    await hook(SESSION, [
      {
        kind: 'plan.reported',
        channel: 'mcp',
        source: 'mcp',
        steps: [
          { id: 's1', title: 'Read the cart code', status: 'done', weight: 1 },
          { id: 's2', title: 'Fix the total', status: 'active', weight: 1 },
          { id: 's3', title: 'Run the tests', status: 'pending', weight: 1 },
        ],
      },
    ]);
    // three readings ten minutes apart: a point a minute, so 100% in 40 minutes, before the reset
    const reading = (usedPct: number) => ({
      context: { window: 200_000 },
      rateLimits: [{ kind: 'five_hour', percentUsed: usedPct, resetsAt: new Date(T0 + 4 * 60 * MIN).toISOString() }],
    });
    clock.set(T0 - 20 * MIN);
    await tick({ sessionId: SESSION, cwd: proj, usage: reading(40) });
    clock.set(T0 - 10 * MIN);
    await tick({ sessionId: SESSION, cwd: proj, usage: reading(50) });
    clock.set(T0);
    const reply = ModTickReply.parse((await tick({ sessionId: SESSION, cwd: proj, usage: reading(60) })).body);
    expect(reply.band.progress).toMatchObject({ done: 1, total: 3 });
    const report = plans.report(projectId);
    if (report.forecast.ok) {
      expect(reply.band.progress?.remaining).toBe(
        t('en', 'band.remaining', { time: formatDuration(report.forecast.remainingActiveMs.mid, 'en') }),
      );
    }
    expect(reply.band.limit?.percent).toBe(60);
    expect(reply.band.limit?.text).toBe(
      t('en', 'band.limitRunsOut', { percent: 60, time: formatDuration(40 * MIN, 'en') }),
    );
  });

  it('answers well inside the mod wait, even while the pipeline is held up', async () => {
    await working();
    const held = createApp({
      token: TOKEN,
      port: () => PORT,
      pipeline,
      mod: {
        pipeline: { submit: () => {}, idle: () => new Promise<void>(() => {}) },
        book,
        settleMs: 50,
        sources: {
          clock,
          version: '0.9.0',
          summary: (id) => tracker.summary(id),
          now: (id, lang, voice) => feed.now(id, lang, voice),
          lines: () => [],
          projectOf: () => undefined,
        },
      },
    }).fetch;
    const started = performance.now();
    const res = await held(
      new Request(`http://127.0.0.1:${PORT}${MOD_TICK_PATH}`, {
        method: 'POST',
        headers: { host: `127.0.0.1:${PORT}`, authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: SESSION, cwd: proj, usage: USAGE, pane: true }),
      }),
    );
    expect(res.status).toBe(200);
    expect(performance.now() - started).toBeLessThan(MOD_TICK_WAIT_MS / 4);

    const timed = performance.now();
    expect((await tick({ sessionId: SESSION, cwd: proj, usage: USAGE, pane: true })).status).toBe(200);
    expect(performance.now() - timed).toBeLessThan(MOD_TICK_WAIT_MS / 4);
  });
});

describe('[ENT-API] mod tick: the pane', () => {
  it('has the latest lines, the subagents, the plan, the fuel, the alerts and the tasks, ready to draw', async () => {
    await working();
    const many = Array.from({ length: 12 }, (_, i) => ({
      kind: 'tool.started',
      toolUseId: `tu-many-${i}`,
      tool: 'Edit',
      category: 'edit',
      target: `src/file-${i}.ts`,
      paths: [`src/file-${i}.ts`],
    }));
    await hook(SESSION, [
      ...many,
      { kind: 'subagent.started', subagentId: 'sub-1', subagentType: 'Explore' },
      {
        kind: 'tool.started',
        agentId: 'sub-1',
        toolUseId: 'tu-sub',
        tool: 'Grep',
        category: 'search',
        target: 'checkout',
        paths: [],
      },
      {
        kind: 'plan.reported',
        channel: 'mcp',
        source: 'mcp',
        steps: [
          { id: 's1', title: 'Read the cart code', status: 'done', weight: 1 },
          { id: 's2', title: 'Fix the total', status: 'active', weight: 1 },
        ],
      },
    ]);
    queue.add(projectId, { text: 'Check the checkout page\nand the receipt' }, 'en');
    alerts = [
      { id: 'a1', rule: 'U-03', level: 'attention', projectId, sessionId: SESSION, since: T0, raisedAt: T0, count: 2 },
      {
        id: 'a2',
        rule: 'U-04',
        level: 'info',
        projectId: '',
        sessionId: 'other',
        account: true,
        since: T0,
        raisedAt: T0,
        count: 1,
        limit: { kind: 'five_hour', usedPct: 85 },
      },
    ];
    const reply = ModTickReply.parse((await tick({ sessionId: SESSION, cwd: proj, usage: USAGE, pane: true })).body);
    const pane = reply.pane;
    expect(pane).toBeDefined();
    if (!pane) return;

    const lines = pane.now.filter((l) => l.depth === 0);
    expect(lines.length).toBeLessThanOrEqual(MOD_PANE_LINES);
    const all = (feed.turns(SESSION, 'en', 'simple') ?? []).flatMap((turn) => turn.lines);
    expect(lines.map((l) => l.text)).toEqual(all.slice(-lines.length).map((l) => l.text));
    const sub = pane.now.filter((l) => l.depth > 0);
    expect(sub).toHaveLength(1);
    const agent = feed.now(SESSION, 'en', 'simple')?.subagents[0];
    expect(sub[0]).toEqual({
      text: t('en', 'mod.pane.subagent', { actor: agent?.actor ?? '', text: agent?.text ?? '' }),
      tone: 'work',
      depth: 1,
    });

    expect(pane.plan).toEqual([
      { text: 'Read the cart code', status: 'done' },
      { text: 'Fix the total', status: 'active' },
    ]);

    expect(pane.fuel.map((f) => f.label)).toEqual([
      t('en', 'band.fuel.context'),
      t('en', 'band.fuel.cost'),
      t('en', 'ui.fuel.window.fiveHour'),
      t('en', 'ui.fuel.window.week'),
    ]);
    expect(pane.fuel[0]).toEqual({
      label: t('en', 'band.fuel.context'),
      percent: 42,
      text: t('en', 'mod.fuel.context', {
        percent: 42,
        used: formatCount(84_000, 'en'),
        window: formatCount(200_000, 'en'),
      }),
    });
    expect(pane.fuel[1]?.text).toBe('$1.25');
    expect(pane.fuel[2]?.text).toBe(
      t('en', 'mod.fuel.limitReset', {
        percent: 37,
        time: formatDuration(Date.parse(USAGE.rateLimits[0]?.resetsAt ?? '') - T0, 'en'),
      }),
    );
    expect(pane.fuel[3]?.text).toBe(t('en', 'mod.fuel.limit', { percent: 12 }));

    expect(pane.alerts).toEqual([
      { text: t('en', 'ui.alert.times', { text: t('en', 'ui.alert.failed'), n: 2 }), tone: 'wait' },
      { text: t('en', 'ui.alert.limitNear', { window: t('en', 'ui.fuel.window.fiveHour') }), tone: 'info' },
    ]);

    expect(pane.tasks).toHaveLength(1);
    expect(pane.tasks[0]?.text).toBe('Check the checkout page and the receipt');
    expect(pane.tasks[0]?.prompt).toBe(
      `${t('en', 'band.taskFrom', { app: brand.name })}\n\nCheck the checkout page\nand the receipt`,
    );
  });

  it('TH-07: a step title or a file name with escapes and a bidi override reaches the pane as plain text', async () => {
    await working();
    await hook(SESSION, [
      {
        kind: 'tool.started',
        toolUseId: 'tu-odd',
        tool: 'Read',
        category: 'read',
        target: 'src/\u001b[2Kodd\u202e.ts',
        paths: ['src/\u001b[2Kodd\u202e.ts'],
      },
      {
        kind: 'plan.reported',
        channel: 'mcp',
        source: 'mcp',
        steps: [{ id: 's1', title: HOSTILE, status: 'active', weight: 1 }],
      },
    ]);
    const res = await tick({ sessionId: SESSION, cwd: proj, usage: USAGE, pane: true });
    const reply = ModTickReply.parse(res.body);
    expect(reply.pane?.plan).toEqual([{ text: 'Fix]52;c;QUJD the[2K[1A total!', status: 'active' }]);
    expect(texts(res.body).filter((s) => DRAWN_BAD.test(s))).toEqual([]);
  });

  it('TH-07: every text of the answer is made drawable before it is cut, the prompt keeping its lines', () => {
    const task = (id: string, text: string, agentText?: string) => ({
      task: { id, projectId: 'p1', text, origin: 'manual' as const, state: 'queued' as const, createdAt: T0 },
      ...(agentText !== undefined ? { agentText } : {}),
    });
    const sources = {
      clock,
      version: '0.9.0',
      summary: () => undefined,
      now: () => undefined,
      lines: () => [],
      projectOf: () => 'p1',
      limits: () => [
        {
          kind: 'odd\u001b[31m\u202e',
          usedPct: 30,
          measuredAt: T0,
          agent: 'claude-code' as const,
          forecast: { ok: false as const, reason: 'no-data' as const },
        },
      ],
      tasks: () => [
        task('t1', `Check${HOSTILE}`, 'Line one\u001b]52;c;QUJD\u0007\r\nline\u2066 two'),
        // control and invisible characters alone are no text at all
        task('t2', '\u001b\u0007\u007f\u200b'),
      ],
    };
    const reply = bandReply(sources, { sessionId: 'never-seen', cwd: proj, pane: true }, 'en', 'simple');
    expect(reply.pane?.fuel.map((f) => f.label)).toEqual(['odd[31m limit']);
    expect(reply.pane?.tasks.map((x) => x.text)).toEqual(['CheckFix]52;c;QUJD the[2K[1A total!']);
    expect(ModTickReply.safeParse(reply).success).toBe(true);
    expect(reply.pane?.tasks[0]?.prompt).toBe(
      `${t('en', 'band.taskFrom', { app: brand.name })}\n\nLine one]52;c;QUJD\nline two`,
    );
    expect(texts(reply).filter((s) => DRAWN_BAD.test(s))).toEqual([]);
  });

  it('a gateway spend limit has its own name in both languages', () => {
    const spend = {
      kind: 'spend_limit',
      usedPct: 50,
      measuredAt: T0,
      agent: 'claude-code' as const,
      forecast: { ok: false as const, reason: 'no-data' as const },
    };
    const sources = {
      clock,
      version: '0.9.0',
      summary: () => undefined,
      now: () => undefined,
      lines: () => [],
      projectOf: () => undefined,
      limits: () => [spend],
    };
    const body = { sessionId: 'never-seen', cwd: proj, pane: true };
    expect(bandReply(sources, body, 'en', 'simple').pane?.fuel[0]?.label).toBe('Spend limit');
    expect(bandReply(sources, body, 'tr', 'simple').pane?.fuel[0]?.label).toBe('Harcama sınırı');
  });

  it('an unknown session has no lines, but the project rows when its folder is known', async () => {
    await working();
    queue.add(projectId, { text: 'Tidy the styles' }, 'en');
    const reply = ModTickReply.parse((await tick({ sessionId: 'never-seen', cwd: proj, pane: true })).body);
    expect(reply.pane?.now).toEqual([]);
    expect(reply.pane?.tasks.map((x) => x.text)).toEqual(['Tidy the styles']);
  });
});

describe('[GUV-YEREL] mod tick: the guards', () => {
  const body = { sessionId: SESSION, cwd: '/work/shop' };

  it('without the token, with a wrong one, from a foreign Host or Origin: refused, nothing written', async () => {
    expect((await tick(body, { authorization: '' })).status).toBe(401);
    expect((await tick(body, { authorization: 'Bearer wrong' })).status).toBe(401);
    expect((await tick(body, { host: 'evil.example' })).status).toBe(403);
    expect((await tick(body, { host: `127.0.0.1:${PORT + 1}` })).status).toBe(403);
    expect((await tick(body, { origin: 'http://evil.example' })).status).toBe(403);
    expect((await tick(body, { origin: 'null' })).status).toBe(403);
    expect(book.latest()).toBeUndefined();
    expect(store.events({ sessionId: SESSION })).toEqual([]);
  });

  it('a body past the limit is 413; a body of another shape or type is 422', async () => {
    const big = { ...body, cwd: `/${'a'.repeat(MOD_TICK_BODY_MAX)}` };
    expect((await tick(big)).status).toBe(413);
    const bad = async (b: unknown, headers: Record<string, string> = {}) => {
      const r = await tick(b, headers);
      return { status: r.status, ...Problem.parse(r.body) };
    };
    expect(await bad({ cwd: '/x' })).toMatchObject({ status: 422, detail: 'sessionId' });
    expect(await bad({ ...body, usage: { rateLimits: [] } })).toMatchObject({ status: 422 });
    expect(await bad('{ not json')).toMatchObject({ status: 422 });
    expect(await bad(JSON.stringify(body), { 'content-type': 'text/plain' })).toMatchObject({
      status: 422,
      detail: 'content-type',
    });
    expect((await tick(body, {}, '?lang=xx')).status).toBe(422);
    expect(book.latest()).toBeUndefined();
  });

  it('sends no CORS header, even to the engine own origin', async () => {
    const res = await tick(body, { origin: `http://127.0.0.1:${PORT}` });
    expect(res.status).toBe(200);
    for (const name of ['access-control-allow-origin', 'access-control-allow-credentials']) {
      expect(res.headers.get(name)).toBeNull();
    }
  });
});

describe('[ENT-API] a task the mod sent into the session', () => {
  it('is closed with via mod, and the queue the band counts has one less', async () => {
    await working();
    const added = queue.add(projectId, { text: 'Check the checkout page' }, 'en');
    if (!added.ok) throw new Error('not queued');
    const app = createApp({
      token: TOKEN,
      port: () => PORT,
      pipeline,
      tasks: {
        store,
        tasks: queue,
        questions: new QuestionBook({ clock, ids: new SeqSource('Q') }),
        checkpoints: new CheckpointBook({ store, clock, ids: new SeqSource('K') }),
      },
    }).fetch;
    const sent = await app(
      new Request(`http://127.0.0.1:${PORT}/api/v1/tasks/${added.task.id}/sent`, {
        method: 'POST',
        headers: { host: `127.0.0.1:${PORT}`, authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ via: 'mod' }),
      }),
    );
    expect(sent.status).toBe(200);
    expect(store.queuedTask(added.task.id)?.task).toMatchObject({ state: 'sent', sent: { at: T0, via: 'mod' } });
    const reply = ModTickReply.parse((await tick({ sessionId: SESSION, cwd: proj, pane: true })).body);
    expect(reply.band.tasks).toBe(0);
    expect(reply.pane?.tasks).toEqual([]);
  });
});

describe('[GUV-YEREL] the mod own requests ($.http.fetch: Host 127.0.0.1:<port>, no Origin, the bearer)', () => {
  function withTasks() {
    return createApp({
      token: TOKEN,
      port: () => PORT,
      pipeline,
      tasks: {
        store,
        tasks: queue,
        questions: new QuestionBook({ clock, ids: new SeqSource('Q') }),
        checkpoints: new CheckpointBook({ store, clock, ids: new SeqSource('K') }),
      },
    }).fetch;
  }
  /** The request as the mod sends it: no Origin header at all. */
  const asMod = (p: string, body: unknown, extra: Record<string, string> = {}) =>
    new Request(`http://127.0.0.1:${PORT}${p}`, {
      method: 'POST',
      headers: {
        host: `127.0.0.1:${PORT}`,
        authorization: `Bearer ${TOKEN}`,
        'content-type': 'application/json',
        ...extra,
      },
      body: JSON.stringify(body),
    });

  it('are taken: tick, sent and cancel', async () => {
    await working();
    const first = queue.add(projectId, { text: 'First task' }, 'en');
    const second = queue.add(projectId, { text: 'Second task' }, 'en');
    if (!first.ok || !second.ok) throw new Error('not queued');
    const tickRes = await fetchApp(asMod(MOD_TICK_PATH, { sessionId: SESSION, cwd: proj }));
    expect(tickRes.status).toBe(200);
    expect(tickRes.headers.get('access-control-allow-origin')).toBeNull();
    const app = withTasks();
    expect((await app(asMod(`/api/v1/tasks/${first.task.id}/sent`, { via: 'mod' }))).status).toBe(200);
    expect((await app(asMod(`/api/v1/tasks/${second.task.id}/cancel`, {}))).status).toBe(200);
    expect(store.queuedTask(first.task.id)?.task.state).toBe('sent');
    expect(store.queuedTask(second.task.id)?.task.state).toBe('cancelled');
  });

  it('the same requests from a foreign Origin, or to a foreign Host, are refused and change nothing', async () => {
    await working();
    const task = queue.add(projectId, { text: 'Keep me' }, 'en');
    if (!task.ok) throw new Error('not queued');
    const app = withTasks();
    const foreign: Array<Record<string, string>> = [
      { origin: 'http://evil.example' },
      { origin: 'null' },
      { host: 'evil.example' },
    ];
    for (const extra of foreign) {
      expect((await fetchApp(asMod(MOD_TICK_PATH, { sessionId: SESSION, cwd: proj }, extra))).status).toBe(403);
      expect((await app(asMod(`/api/v1/tasks/${task.task.id}/sent`, { via: 'mod' }, extra))).status).toBe(403);
      expect((await app(asMod(`/api/v1/tasks/${task.task.id}/cancel`, {}, extra))).status).toBe(403);
    }
    expect((await app(asMod(`/api/v1/tasks/${task.task.id}/sent`, { via: 'mod' }, { authorization: '' }))).status).toBe(
      401,
    );
    expect(store.queuedTask(task.task.id)?.task.state).toBe('queued');
    expect(book.latest()).toBeUndefined();
  });

  it('the pane lists the waiting tasks oldest first: the first one autoDeliver sends', async () => {
    await working();
    for (const [i, text] of ['Oldest task', 'Middle task', 'Newest task'].entries()) {
      clock.set(T0 + i * MIN);
      queue.add(projectId, { text }, 'en');
    }
    const reply = ModTickReply.parse((await tick({ sessionId: SESSION, cwd: proj, pane: true })).body);
    expect(reply.pane?.tasks.map((x) => x.text)).toEqual(['Oldest task', 'Middle task', 'Newest task']);
  });
});
