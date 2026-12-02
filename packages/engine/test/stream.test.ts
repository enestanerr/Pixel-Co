// group: ENT-AKIS, GUV-YEREL
// Live stream (docs/18 §5, docs/20 §3) over a real loopback socket. The stream's clock and
// timers are driven by hand, so time limits are exact; network order stands in for "nothing
// was sent in between" (a later message cannot overtake an earlier one on one socket).
import {
  type Draft,
  FixedClock,
  type LimitWindow,
  MAP_DIFF_IDS_MAX,
  type MapDiff,
  type MapHeat,
  SeqSource,
  STREAM_CLOSE,
  StreamServerMessage,
} from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { AlertCenter } from '../src/alerts/center.ts';
import type { LimitForecaster } from '../src/limits/forecaster.ts';
import type { HeatSource } from '../src/map/heat.ts';
import type { MapEvent, MapEvents } from '../src/map/service.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { PlanService } from '../src/plans/service.ts';
import { createApp, type Listening, listen } from '../src/server/app.ts';
import { StreamHub, type StreamOptions } from '../src/server/stream.ts';
import { FeedService } from '../src/sessions/feed.ts';
import { projectId, resolveProject } from '../src/sessions/project.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { MemoryStore } from '../src/store/index.ts';
import type { Timers } from '../src/timers.ts';

const T0 = 1_795_176_000_000;
const TOKEN = 'a'.repeat(64);
const exists = (p: string) => p === '/Users/demo/shop/.git';
const SHOP = projectId('/Users/demo/shop', 'linux');
const NOTES = projectId('/Users/demo/notes', 'linux');

/** One-shot timers on the test clock; `advance` runs what comes due, in time order. */
class TestTimers implements Timers {
  private seq = 0;
  private readonly tasks = new Map<number, { run: () => void; at: number }>();
  private readonly clock: FixedClock;
  constructor(clock: FixedClock) {
    this.clock = clock;
  }
  set(run: () => void, ms: number): unknown {
    this.seq += 1;
    this.tasks.set(this.seq, { run, at: this.clock.now() + ms });
    return this.seq;
  }
  clear(handle: unknown): void {
    this.tasks.delete(handle as number);
  }
  advance(ms: number): void {
    const end = this.clock.now() + ms;
    for (;;) {
      const due = [...this.tasks.entries()]
        .filter(([, t]) => t.at <= end)
        .sort((a, b) => a[1].at - b[1].at || a[0] - b[0]);
      const first = due[0];
      if (!first) break;
      this.tasks.delete(first[0]);
      this.clock.set(Math.max(this.clock.now(), first[1].at));
      first[1].run();
    }
    this.clock.set(end);
  }
}

let clock: FixedClock;
let timers: TestTimers;
let store: MemoryStore;
let pipeline: Pipeline;
let tracker: SessionTracker;
let server: Listening;
let hub: StreamHub;
let port = 0;
const tasks: Array<() => void> = [];
const sockets: WebSocket[] = [];

async function start(options: Partial<StreamOptions> = {}): Promise<void> {
  hub = new StreamHub({ token: TOKEN, port: () => port, store, tracker, clock, timers, ...options });
  hub.attach(server.server);
}

beforeEach(async () => {
  clock = new FixedClock(T0);
  timers = new TestTimers(clock);
  store = new MemoryStore();
  pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: (run) => tasks.push(run) });
  tracker = new SessionTracker({
    store,
    clock,
    pricing: () => undefined,
    resolve: (cwd) => resolveProject(cwd, { exists, platform: 'linux' }),
    timers: { set: () => 0, clear: () => {} },
  });
  tracker.attach(pipeline);
  server = await listen(createApp({ token: TOKEN, port: () => port, pipeline, api: { store, tracker } }).fetch, 0);
  port = server.port;
});

afterEach(async () => {
  for (const ws of sockets.splice(0)) {
    ws.on('error', () => {});
    ws.terminate();
  }
  hub.close();
  await server.close();
});

/** Stores one event and re-reduces at once (the tracker's debounce is not under test here). */
function send(sessionId: string, draft: Record<string, unknown>): void {
  pipeline.submit({ draft: { sessionId, agent: 'claude-code', channel: 'hook', ...draft } as Draft, ts: clock.now() });
  while (tasks.length > 0) tasks.shift()?.();
  tracker.flush();
}

const startSession = (id: string, cwd: string) => send(id, { kind: 'session.started', source: 'startup', cwd });
const prompt = (id: string) => send(id, { kind: 'prompt.submitted', length: 2, preview: 'go' });

interface Peer {
  ws: WebSocket;
  next(): Promise<StreamServerMessage>;
  closed: Promise<{ code: number; reason: string }>;
  send(value: unknown): void;
}

function open(headers: Record<string, string> = {}, extra: { autoPong?: boolean } = {}): Promise<Peer> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/api/v1/stream`, { headers, ...extra });
  sockets.push(ws);
  const queue: StreamServerMessage[] = [];
  const waiters: Array<(m: StreamServerMessage) => void> = [];
  ws.on('message', (data) => {
    const m = StreamServerMessage.parse(JSON.parse(String(data)));
    const w = waiters.shift();
    if (w) w(m);
    else queue.push(m);
  });
  const closed = new Promise<{ code: number; reason: string }>((resolve) =>
    ws.on('close', (code, reason) => resolve({ code, reason: String(reason) })),
  );
  return new Promise((resolve, reject) => {
    ws.on('open', () =>
      resolve({
        ws,
        closed,
        send: (value) => ws.send(typeof value === 'string' ? value : JSON.stringify(value)),
        next: () =>
          new Promise((ok, fail) => {
            const m = queue.shift();
            if (m) return ok(m);
            const timer = setTimeout(() => fail(new Error('no message within 2 s')), 2000);
            waiters.push((x) => {
              clearTimeout(timer);
              ok(x);
            });
          }),
      }),
    );
    ws.on('unexpected-response', (_req, res) => reject(new Error(`status ${res.statusCode}`)));
    ws.on('error', reject);
  });
}

/** Opens, authenticates and subscribes; resolves once the server has confirmed. */
async function subscribed(projects?: string[], extra: { autoPong?: boolean } = {}): Promise<Peer> {
  const peer = await open({}, extra);
  peer.send({ type: 'auth', token: TOKEN });
  peer.send({ type: 'subscribe', ...(projects ? { projects } : {}) });
  expect(await peer.next()).toEqual({ type: 'subscribed', ...(projects ? { projects } : {}) });
  return peer;
}

async function sessionMessage(peer: Peer) {
  const m = await peer.next();
  if (m.type !== 'session.updated') throw new Error(`expected session.updated, got ${m.type}`);
  return m.session;
}

describe('[ENT-AKIS] authentication and subscription', () => {
  it('the token comes first, then the subscription; only subscribed projects are sent', async () => {
    await start();
    const peer = await subscribed([SHOP]);
    startSession('n1', '/Users/demo/notes');
    startSession('s1', '/Users/demo/shop');
    const s = await sessionMessage(peer);
    // The notes session was published first; the shop session arriving first proves it was not sent.
    expect([s.id, s.projectId, s.state]).toEqual(['s1', SHOP, 'working']);
    expect(hub.authenticatedClients()).toBe(1);
  });

  it('without a token in two seconds the connection closes with 4401', async () => {
    await start();
    const peer = await open();
    timers.advance(1999);
    expect(peer.ws.readyState).toBe(WebSocket.OPEN);
    timers.advance(1);
    expect(await peer.closed).toEqual({ code: STREAM_CLOSE.auth, reason: 'no token' });
  });

  it.each([
    ['a wrong token', { type: 'auth', token: 'b'.repeat(64) }, STREAM_CLOSE.auth],
    ['a subscription before the token', { type: 'subscribe' }, STREAM_CLOSE.auth],
    ['text that is not JSON', 'hello', STREAM_CLOSE.badMessage],
    ['an unknown message', { type: 'nope' }, STREAM_CLOSE.badMessage],
    ['an over-long message', { type: 'auth', token: 'x'.repeat(17 * 1024) }, 1009],
  ])('%s closes the connection', async (_name, message, code) => {
    await start();
    const peer = await open();
    peer.send(message);
    expect((await peer.closed).code).toBe(code);
    expect(hub.authenticatedClients()).toBe(0);
  });

  it('a binary frame closes the connection, and so does an unknown message after the token', async () => {
    await start();
    const a = await open();
    a.ws.send(Buffer.from([1, 2, 3]));
    expect((await a.closed).code).toBe(STREAM_CLOSE.badMessage);
    const b = await subscribed();
    b.send({ type: 'unsubscribe' });
    expect((await b.closed).code).toBe(STREAM_CLOSE.badMessage);
  });

  it('a new subscription replaces the last one; no list means every project', async () => {
    await start();
    const peer = await subscribed([NOTES]);
    peer.send({ type: 'subscribe' });
    expect(await peer.next()).toEqual({ type: 'subscribed' });
    startSession('s1', '/Users/demo/shop');
    expect((await sessionMessage(peer)).id).toBe('s1');
    peer.send({ type: 'subscribe', projects: [NOTES] });
    expect(await peer.next()).toEqual({ type: 'subscribed', projects: [NOTES] });
    prompt('s1');
    startSession('n1', '/Users/demo/notes');
    expect((await sessionMessage(peer)).id).toBe('n1');
  });
});

describe('[ENT-AKIS] rate limit and merging', () => {
  it('at most ten summaries a second per session; the newest waiting one is sent', async () => {
    await start();
    const peer = await subscribed();
    startSession('s1', '/Users/demo/shop');
    expect((await sessionMessage(peer)).turns).toBe(0);
    clock.advance(10);
    prompt('s1');
    clock.advance(40);
    prompt('s1');
    // Another session is not held back by s1's limit.
    startSession('s2', '/Users/demo/shop');
    expect((await sessionMessage(peer)).id).toBe('s2');
    timers.advance(49);
    startSession('s3', '/Users/demo/notes');
    expect((await sessionMessage(peer)).id).toBe('s3');
    // 100 ms after the first send: only the newest of the two waiting summaries goes out.
    timers.advance(1);
    const merged = await sessionMessage(peer);
    expect([merged.id, merged.turns]).toEqual(['s1', 2]);
    startSession('s4', '/Users/demo/notes');
    expect((await sessionMessage(peer)).id).toBe('s4');
  });

  it('an ended session is forgotten by the limiter', async () => {
    await start();
    const peer = await subscribed();
    startSession('s1', '/Users/demo/shop');
    await sessionMessage(peer);
    clock.advance(200);
    send('s1', { kind: 'session.ended', reason: 'clear' });
    expect((await sessionMessage(peer)).state).toBe('ended');
    expect(hub.rememberedSessions()).toBe(0);
  });

  it('limit windows are sent on a new measurement, at most once a second, newest values', async () => {
    await start();
    const peer = await subscribed([NOTES]);
    const snapshot = (pct: number) =>
      send('s1', { kind: 'usage.snapshot', channel: 'statusline', rateLimits: [{ kind: 'five_hour', usedPct: pct }] });
    snapshot(10);
    const first = await peer.next();
    expect(first).toEqual({
      type: 'limits.updated',
      windows: [
        {
          kind: 'five_hour',
          usedPct: 10,
          measuredAt: T0,
          agent: 'claude-code',
          source: 'statusline',
          forecast: { ok: false, reason: 'too-few-samples' },
        },
      ],
    });
    // Account-wide: a client subscribed to another project still gets it (and s1's summary is filtered out).
    clock.advance(300);
    snapshot(11);
    clock.advance(300);
    snapshot(12);
    timers.advance(400);
    // Three readings now, but the forecast shown at T0 stands for 30 seconds (docs/09 §1.5).
    expect(await peer.next()).toEqual({
      type: 'limits.updated',
      windows: [
        {
          kind: 'five_hour',
          usedPct: 12,
          measuredAt: T0 + 600,
          agent: 'claude-code',
          source: 'statusline',
          forecast: { ok: false, reason: 'too-few-samples' },
        },
      ],
    });
  });
});

describe('[ENT-AKIS] reconnecting and stopping', () => {
  it('after a reconnect nothing is replayed; the GET route has the full state', async () => {
    await start();
    const first = await subscribed();
    startSession('s1', '/Users/demo/shop');
    const sent = await sessionMessage(first);
    first.ws.close();
    await first.closed;
    const again = await subscribed();
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/sessions/s1`, {
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(await res.json()).toEqual(sent);
    clock.advance(200);
    prompt('s1');
    // The first message after the reconnect is the new change, not the old one.
    expect((await sessionMessage(again)).turns).toBe(1);
  });

  it('a client that misses a ping round is dropped; one that answers stays', async () => {
    await start();
    const quiet = await subscribed();
    const mute = await subscribed(undefined, { autoPong: false });
    const pinged = new Promise((resolve) => quiet.ws.once('ping', resolve));
    timers.advance(30_000);
    await pinged;
    // The pong went out before this subscribe; its answer proves the server has read the pong.
    quiet.send({ type: 'subscribe' });
    expect(await quiet.next()).toEqual({ type: 'subscribed' });
    timers.advance(30_000);
    expect((await mute.closed).code).toBe(1006);
    expect(quiet.ws.readyState).toBe(WebSocket.OPEN);
  });

  it('a client that cannot keep up is closed with 1013', async () => {
    await start({ maxBufferedBytes: -1 });
    const peer = await open();
    peer.send({ type: 'auth', token: TOKEN });
    peer.send({ type: 'subscribe' });
    expect((await peer.closed).code).toBe(STREAM_CLOSE.slow);
  });

  it('stopping the engine closes every client with 1001', async () => {
    await start();
    const peer = await subscribed();
    hub.close();
    expect((await peer.closed).code).toBe(STREAM_CLOSE.goingAway);
  });
});

describe('[GUV-YEREL] stream upgrade', () => {
  it.each([
    ['a foreign Host', { host: `evil.example:PORT` }, 403],
    ['a foreign Origin', { origin: 'http://evil.example' }, 403],
    ['a page on another local port', { origin: 'http://127.0.0.1:1' }, 403],
    ['the Origin "null" of a sandboxed frame', { origin: 'null' }, 403],
    ['a Host without the port', { host: '127.0.0.1' }, 403],
    ['the IPv6 loopback', { host: '[::1]:PORT' }, 403],
  ])('%s is refused before the upgrade', async (_name, headers, status) => {
    await start();
    const real = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, v.replace('PORT', String(port))]));
    await expect(open(real)).rejects.toThrow(`status ${status}`);
  });

  it('its own origin is accepted; another path is 404; beyond the client limit is 503', async () => {
    await start({ maxClients: 1 });
    const own = await open({ origin: `http://localhost:${port}` });
    expect(own.ws.readyState).toBe(WebSocket.OPEN);
    await expect(open()).rejects.toThrow('status 503');
    const other = new WebSocket(`ws://127.0.0.1:${port}/api/v1/other`);
    sockets.push(other);
    other.on('error', () => {});
    const status = await new Promise((resolve) =>
      other.on('unexpected-response', (_q, res) => resolve(res.statusCode)),
    );
    expect(status).toBe(404);
  });
});

describe('[ENT-AKIS] the feed follows the session in the language and voice of each client', () => {
  /** Subscribes to the shop with a language and a voice. */
  async function listener(lang: 'tr' | 'en', voice: 'simple' | 'expert'): Promise<Peer> {
    const peer = await open();
    peer.send({ type: 'auth', token: TOKEN });
    peer.send({ type: 'subscribe', projects: [SHOP], lang, voice });
    expect(await peer.next()).toEqual({ type: 'subscribed', projects: [SHOP] });
    return peer;
  }

  async function feedMessage(peer: Peer) {
    const m = await peer.next();
    if (m.type !== 'feed.appended') throw new Error(`expected feed.appended, got ${m.type}`);
    return m;
  }

  const texts = (m: { turns: Array<{ prompt?: string; lines: Array<{ text: string }> }> }) =>
    m.turns.map((t) => [t.prompt ?? null, t.lines.map((l) => l.text)]);

  it('sends the turns that changed with the "now" card; nothing when only the counters change', async () => {
    await start({ feed: new FeedService({ tracker, clock }) });
    const tr = await listener('tr', 'simple');
    const en = await listener('en', 'expert');

    startSession('s1', '/Users/demo/shop');
    for (const [peer, line, now] of [
      [tr, 'Oturum başladı', 'Düşünüyor'],
      [en, 'The session started', 'Thinking'],
    ] as const) {
      expect((await sessionMessage(peer)).id).toBe('s1');
      const m = await feedMessage(peer);
      expect([m.sessionId, m.projectId]).toEqual(['s1', SHOP]);
      expect(texts(m)).toEqual([[null, [line]]]);
      expect(m.now?.text).toBe(now);
    }

    clock.advance(200);
    send('s1', {
      kind: 'tool.started',
      toolUseId: 't1',
      tool: 'Bash',
      category: 'test',
      target: 'npm test',
      paths: [],
      shell: true,
    });
    await sessionMessage(tr);
    const trRun = await feedMessage(tr);
    expect(texts(trRun)).toEqual([[null, ['Oturum başladı', 'Testleri çalıştırıyor']]]);
    expect([trRun.now?.text, trRun.turns[0]?.lines[1]?.open]).toEqual(['Testleri çalıştırıyor', 1]);
    await sessionMessage(en);
    // The expert voice shows the command after the sentence.
    expect(texts(await feedMessage(en))).toEqual([[null, ['The session started', 'Running the tests · npm test']]]);

    // A model request changes the summary but not the feed or the card: no feed message.
    clock.advance(200);
    send('s1', {
      kind: 'usage.request',
      channel: 'otel',
      requestId: 'r1',
      model: 'model-a',
      inputTokens: 10,
      outputTokens: 5,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    });
    clock.advance(200);
    send('s1', { kind: 'tool.finished', toolUseId: 't1', tool: 'Bash', ok: true, interrupted: false });
    await sessionMessage(tr);
    await sessionMessage(tr);
    const trDone = await feedMessage(tr);
    expect([trDone.turns[0]?.lines[1]?.open, trDone.turns[0]?.lines[1]?.endAt, trDone.now?.text]).toEqual([
      0,
      T0 + 600,
      'Düşünüyor',
    ]);

    // A new prompt opens a turn; the finished turn is not sent again.
    clock.advance(200);
    send('s1', { kind: 'prompt.submitted', length: 21, preview: 'Add a refund endpoint' });
    await sessionMessage(tr);
    expect(texts(await feedMessage(tr))).toEqual([['Add a refund endpoint', []]]);
  });

  it('a client that comes later is sent what changes after it, not the turns it reads (T4, A3 audit)', async () => {
    await start({ feed: new FeedService({ tracker, clock }) });
    startSession('s1', '/Users/demo/shop');
    clock.advance(200);
    send('s1', { kind: 'prompt.submitted', length: 9, preview: 'First job' });
    clock.advance(200);
    send('s1', { kind: 'prompt.submitted', length: 10, preview: 'Second job' });
    // Nobody listened so far. The page subscribes and reads the feed over HTTP; the next change
    // brings the open turn alone, not the three turns the page has just read.
    const late = await listener('tr', 'simple');
    clock.advance(200);
    send('s1', {
      kind: 'tool.started',
      toolUseId: 't1',
      tool: 'Bash',
      category: 'test',
      target: 'npm test',
      paths: [],
      shell: true,
    });
    await sessionMessage(late);
    expect(texts(await feedMessage(late))).toEqual([['Second job', ['Testleri çalıştırıyor']]]);
  });

  it('without the narrator the stream carries summaries only', async () => {
    await start();
    const peer = await listener('tr', 'simple');
    startSession('s1', '/Users/demo/shop');
    await sessionMessage(peer);
    clock.advance(200);
    prompt('s1');
    expect((await peer.next()).type).toBe('session.updated');
  });
});

describe('[ENT-AKIS] alerts travel to the subscribers of their project', () => {
  /** Reads messages until one of the given type; the session updates around it may come first. */
  async function nextOf<K extends StreamServerMessage['type']>(peer: Peer, type: K) {
    for (let i = 0; i < 6; i++) {
      const m = await peer.next();
      if (m.type === type) return m as Extract<StreamServerMessage, { type: K }>;
    }
    throw new Error(`no ${type} message`);
  }

  it('a permission wait raises U-01 for the shop only; the next step clears it', async () => {
    const alerts = new AlertCenter({ tracker, clock });
    alerts.follow();
    alerts.attach(pipeline);
    await start({ alerts });
    const shop = await subscribed([SHOP]);
    const notes = await subscribed([NOTES]);
    startSession('s1', '/Users/demo/shop');
    clock.advance(200);
    prompt('s1');
    clock.advance(200);
    send('s1', { kind: 'permission.requested', tool: 'Bash', target: 'npm uninstall left-pad' });
    expect(await nextOf(shop, 'alert.raised')).toEqual({
      type: 'alert.raised',
      notify: 'loud',
      alert: {
        id: 's1:U-01:1',
        rule: 'U-01',
        level: 'urgent',
        projectId: SHOP,
        sessionId: 's1',
        since: T0 + 400,
        raisedAt: T0 + 400,
        count: 1,
      },
    });
    clock.advance(200);
    send('s1', {
      kind: 'tool.started',
      toolUseId: 't1',
      tool: 'Bash',
      category: 'other',
      target: 'npm uninstall left-pad',
      paths: [],
      shell: true,
    });
    expect(await nextOf(shop, 'alert.cleared')).toEqual({
      type: 'alert.cleared',
      id: 's1:U-01:1',
      projectId: SHOP,
      sessionId: 's1',
    });
    // The notes subscriber heard nothing about the shop: its first message is its own session.
    startSession('n1', '/Users/demo/notes');
    expect((await sessionMessage(notes)).id).toBe('n1');
  });

  it("the account's limit alert (U-04) reaches every subscriber, and so does its clearing", async () => {
    let windows: LimitWindow[] = [];
    // A stand-in forecaster: the center and the hub read only its windows.
    const limits = { windows: () => windows } as unknown as LimitForecaster;
    const alerts = new AlertCenter({ tracker, clock, limits });
    alerts.follow();
    alerts.attach(pipeline);
    await start({ alerts, limits });
    const shop = await subscribed([SHOP]);
    const notes = await subscribed([NOTES]);
    const now = clock.now();
    const resetsAt = now + 3 * 3_600_000;
    windows = [
      {
        kind: 'five_hour',
        usedPct: 85,
        resetsAt,
        measuredAt: now,
        agent: 'claude-code',
        forecast: { ok: false, reason: 'not-rising' },
      },
    ];
    alerts.tick();
    const alert = {
      id: 'account:U-04:claude-code:five_hour:1',
      rule: 'U-04',
      level: 'attention',
      projectId: '',
      sessionId: '',
      account: true,
      since: now,
      raisedAt: now,
      count: 1,
      limit: { kind: 'five_hour', usedPct: 85, resetsAt },
    };
    expect(await nextOf(shop, 'alert.raised')).toEqual({ type: 'alert.raised', notify: 'loud', alert });
    expect(await nextOf(notes, 'alert.raised')).toEqual({ type: 'alert.raised', notify: 'loud', alert });
    alerts.dismiss(alert.id);
    const cleared = { type: 'alert.cleared', id: alert.id, projectId: '', sessionId: '', account: true };
    expect(await nextOf(shop, 'alert.cleared')).toEqual(cleared);
    expect(await nextOf(notes, 'alert.cleared')).toEqual(cleared);
  });
});

describe('[ENT-AKIS] a plan travels to the subscribers of its project', () => {
  async function planMessage(peer: Peer) {
    for (let i = 0; i < 6; i++) {
      const m = await peer.next();
      if (m.type === 'plan.updated') return m.plan;
    }
    throw new Error('no plan.updated message');
  }

  it('a new to-do item sends the shop its plan; the notes subscriber hears nothing', async () => {
    const plans = new PlanService({
      store,
      tracker,
      clock,
      timers,
      resolve: (cwd) => resolveProject(cwd, { exists, platform: 'linux' }),
      submit: (draft) => pipeline.submit({ draft }),
      find: () => undefined,
    });
    plans.attach(pipeline);
    await start({ plans });
    const shop = await subscribed([SHOP]);
    const notes = await subscribed([NOTES]);
    startSession('s1', '/Users/demo/shop');
    clock.advance(200);
    send('s1', { kind: 'task.created', taskId: '1', subject: 'Add the refunds table' });
    expect(await planMessage(shop)).toEqual({
      projectId: SHOP,
      plan: {
        source: 'tasks',
        others: [],
        steps: [{ id: '1', title: 'Add the refunds table', status: 'pending', weight: 1 }],
        tracked: true,
        updatedAt: T0 + 200,
      },
      progress: 0,
      forecast: { ok: false, reason: 'too-early' },
      at: T0 + 200,
    });
    // Within a second, a second item waits; then it comes, as one message.
    clock.advance(200);
    send('s1', { kind: 'task.created', taskId: '2', subject: 'Add the endpoint' });
    send('s1', { kind: 'task.completed', taskId: '1', subject: 'Add the refunds table' });
    timers.advance(1000);
    const later = await planMessage(shop);
    expect(later.plan?.steps.map((s) => [s.id, s.status])).toEqual([
      ['1', 'done'],
      ['2', 'pending'],
    ]);
    startSession('n1', '/Users/demo/notes');
    expect((await sessionMessage(notes)).id).toBe('n1');
  });
});

/** Stands in for the map service: the hub only listens to its events. */
class MapEmitter implements MapEvents {
  private readonly listeners = new Set<(e: MapEvent) => void>();
  subscribe(listener: (e: MapEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  emit(e: MapEvent): void {
    for (const l of this.listeners) l(e);
  }
}

describe('[ENT-AKIS] map changes and scan progress travel to the subscribers of their project', () => {
  const diff = (generatedAt: number, added: string[]): MapDiff => ({ generatedAt, added, changed: [], removed: [] });

  it('a diff goes to its project only; one past the id limit goes empty, marked truncated', async () => {
    const maps = new MapEmitter();
    await start({ maps });
    const shop = await subscribed([SHOP]);
    const all = await subscribed();
    maps.emit({ type: 'map.changed', projectId: NOTES, diff: diff(T0, ['file:notes.md']) });
    maps.emit({ type: 'map.changed', projectId: SHOP, diff: diff(T0, ['file:a.js']) });
    // The notes diff went first: the shop subscriber getting the shop diff first proves it was not sent.
    expect(await shop.next()).toEqual({ type: 'map.changed', projectId: SHOP, diff: diff(T0, ['file:a.js']) });
    expect(await all.next()).toEqual({ type: 'map.changed', projectId: NOTES, diff: diff(T0, ['file:notes.md']) });
    expect(await all.next()).toEqual({ type: 'map.changed', projectId: SHOP, diff: diff(T0, ['file:a.js']) });
    const ids = Array.from({ length: MAP_DIFF_IDS_MAX + 1 }, (_, i) => `file:f${i}.js`);
    maps.emit({ type: 'map.changed', projectId: SHOP, diff: diff(T0 + 1, ids) });
    expect(await shop.next()).toEqual({
      type: 'map.changed',
      projectId: SHOP,
      diff: diff(T0 + 1, []),
      truncated: true,
    });
    // Exactly at the limit, the ids travel.
    maps.emit({ type: 'map.changed', projectId: SHOP, diff: diff(T0 + 2, ids.slice(1)) });
    expect(await shop.next()).toMatchObject({ type: 'map.changed', diff: { added: ids.slice(1) } });
  });

  it('progress goes at most four times a second, the newest waiting; the end of a scan drops what still waits', async () => {
    const maps = new MapEmitter();
    await start({ maps });
    const peer = await subscribed([SHOP]);
    const progress = (scanned: number) =>
      maps.emit({ type: 'scan.progress', projectId: SHOP, progress: { scanned, total: 100 } });
    const sent = (scanned: number) => ({ type: 'scan.progress', projectId: SHOP, progress: { scanned, total: 100 } });
    progress(10);
    progress(20);
    progress(30);
    expect(await peer.next()).toEqual(sent(10));
    timers.advance(249);
    progress(35);
    timers.advance(1);
    // 20 and 30 were replaced while they waited; 35 is the newest at 250 ms.
    expect(await peer.next()).toEqual(sent(35));
    progress(40);
    maps.emit({ type: 'scan.failed', projectId: SHOP });
    timers.advance(1000);
    expect(await peer.next()).toEqual({ type: 'scan.failed', projectId: SHOP });
    // Had 40 still been sent, it would come before this diff.
    maps.emit({ type: 'map.changed', projectId: SHOP, diff: diff(T0, []) });
    expect(await peer.next()).toEqual({ type: 'map.changed', projectId: SHOP, diff: diff(T0, []) });
    // After the end, the next scan's first progress goes at once.
    progress(1);
    expect(await peer.next()).toEqual(sent(1));
  });

  it('a finished findings check goes to the subscribers of its project only (decision 0025)', async () => {
    const listeners = new Set<(projectId: string) => void>();
    const findings = {
      subscribe(fn: (projectId: string) => void) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    };
    const checked = (projectId: string) => {
      for (const fn of listeners) fn(projectId);
    };
    await start({ findings });
    const shop = await subscribed([SHOP]);
    const all = await subscribed();
    checked(NOTES);
    checked(SHOP);
    // The notes check went first: the shop subscriber getting the shop one first proves it was not sent.
    expect(await shop.next()).toEqual({ type: 'findings.changed', projectId: SHOP });
    expect(await all.next()).toEqual({ type: 'findings.changed', projectId: NOTES });
    expect(await all.next()).toEqual({ type: 'findings.changed', projectId: SHOP });
  });
});

/** Stands in for the heat service: one value per project, the heat at the time the hub asks. */
class HeatBoard implements HeatSource {
  private readonly listeners = new Set<(projectId: string) => void>();
  private readonly values = new Map<string, number>();
  asked = 0;
  subscribe(listener: (projectId: string) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  snapshot(projectId: string): MapHeat {
    this.asked += 1;
    return heatOf(projectId, this.values.get(projectId), clock.now());
  }
  active(): string[] {
    return [...this.values.keys()];
  }
  /** A touch: the project's heat is now `value`, and the hub hears it. */
  touch(projectId: string, value: number): void {
    this.values.set(projectId, value);
    for (const l of this.listeners) l(projectId);
  }
  /** The heat fades on its own: the hub is not told. */
  fade(projectId: string, value: number | undefined): void {
    if (value === undefined) this.values.delete(projectId);
    else this.values.set(projectId, value);
  }
}

const heatOf = (projectId: string, value: number | undefined, at: number): MapHeat =>
  value === undefined
    ? { projectId, at, nodes: [], layers: [] }
    : {
        projectId,
        at,
        nodes: [{ id: 'file:src/a.js', layer: 'service', heat: value, read: value }],
        layers: [{ layer: 'service', heat: value, read: value }],
      };

describe('[ENT-AKIS] map heat goes at most twice a second per project, and on while it fades', () => {
  it('the first at once, then one per 500 ms with the newest heat; the one that finds it gone goes empty, once', async () => {
    const heat = new HeatBoard();
    await start({ heat });
    const peer = await subscribed([SHOP]);
    heat.touch(SHOP, 1);
    expect(await peer.next()).toEqual({ type: 'heat', heat: heatOf(SHOP, 1, T0) });
    // Two more touches within the interval: one message at its end, with the newest heat.
    heat.touch(SHOP, 0.9);
    heat.touch(SHOP, 0.8);
    timers.advance(499);
    expect(heat.asked).toBe(1);
    timers.advance(1);
    expect(await peer.next()).toEqual({ type: 'heat', heat: heatOf(SHOP, 0.8, T0 + 500) });
    // Without a touch the hub follows the fade, one message an interval.
    heat.fade(SHOP, 0.5);
    timers.advance(500);
    expect(await peer.next()).toEqual({ type: 'heat', heat: heatOf(SHOP, 0.5, T0 + 1000) });
    heat.fade(SHOP, undefined);
    timers.advance(500);
    expect(await peer.next()).toEqual({ type: 'heat', heat: heatOf(SHOP, undefined, T0 + 1500) });
    // Dark now: no more ticks.
    timers.advance(10_000);
    expect(heat.asked).toBe(4);
    // The next touch goes at once, a whole interval after the last message.
    heat.touch(SHOP, 1);
    expect(await peer.next()).toEqual({ type: 'heat', heat: heatOf(SHOP, 1, T0 + 11_500) });
  });

  it('a touch right after the empty message waits for its interval', async () => {
    const heat = new HeatBoard();
    await start({ heat });
    const peer = await subscribed([SHOP]);
    heat.touch(SHOP, 1);
    expect(await peer.next()).toEqual({ type: 'heat', heat: heatOf(SHOP, 1, T0) });
    heat.fade(SHOP, undefined);
    timers.advance(500);
    expect(await peer.next()).toEqual({ type: 'heat', heat: heatOf(SHOP, undefined, T0 + 500) });
    timers.advance(100);
    heat.touch(SHOP, 0.7);
    timers.advance(399);
    expect(heat.asked).toBe(2);
    timers.advance(1);
    expect(await peer.next()).toEqual({ type: 'heat', heat: heatOf(SHOP, 0.7, T0 + 1000) });
  });

  it('heat is worked out only while someone watches the project; a new watcher gets the heat still going', async () => {
    const heat = new HeatBoard();
    await start({ heat });
    const notes = await subscribed([NOTES]);
    heat.touch(SHOP, 1);
    timers.advance(2000);
    // Nobody watches the shop: its heat was not even asked for.
    expect(heat.asked).toBe(0);
    const shop = await subscribed([SHOP]);
    expect(await shop.next()).toEqual({ type: 'heat', heat: heatOf(SHOP, 1, T0 + 2000) });
    // The notes subscriber had none of the shop's: its next message is its own project's.
    heat.touch(NOTES, 0.4);
    expect(await notes.next()).toEqual({ type: 'heat', heat: heatOf(NOTES, 0.4, T0 + 2000) });
    // A subscriber to every project gets both at their next step, half a second on.
    const all = await subscribed();
    timers.advance(500);
    const got = [await all.next(), await all.next()];
    expect(got.map((m) => (m.type === 'heat' ? m.heat.projectId : m.type)).sort()).toEqual([NOTES, SHOP].sort());
  });
});
