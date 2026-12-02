// Live stream (docs/18 §5, docs/20 §3). The upgrade request passes the same Host and Origin
// check as every HTTP request; the token is the first message and must arrive within two
// seconds. A client then subscribes to projects and receives session summaries, at most ten
// a second per session (a newer summary replaces the one waiting), the feed turns that changed
// with them, in the client's language and voice, and the limit windows. Nothing is replayed
// after a reconnect: the client reads the GET routes again.
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import {
  type AgentQuestion,
  type AlertChange,
  type Clock,
  type Lang,
  MAP_DIFF_IDS_MAX,
  type QueuedTask,
  type ScanProgress,
  type SessionSummary,
  STREAM_CLOSE,
  STREAM_PATH,
  StreamClientMessage,
  type StreamServerMessage,
  type Voice,
} from '@seyir/core';
import { type RawData, type WebSocket, WebSocketServer } from 'ws';
import type { AlertCenter } from '../alerts/center.ts';
import { LimitForecaster } from '../limits/forecaster.ts';
import type { HeatSource } from '../map/heat.ts';
import type { MapEvent, MapEvents } from '../map/service.ts';
import type { PlanService } from '../plans/service.ts';
import type { FeedService } from '../sessions/feed.ts';
import type { SessionTracker } from '../sessions/tracker.ts';
import type { Store } from '../store/store.ts';
import { systemTimers, type Timers } from '../timers.ts';
import { isLocalHost, isLocalOrigin } from './http.ts';
import { tokenMatches } from './token.ts';

export interface StreamOptions {
  token: string;
  port: () => number;
  store: Store;
  tracker: SessionTracker;
  clock: Clock;
  /** Narrates the feed; left out, no `feed.appended` messages are sent. */
  feed?: FeedService;
  /** Alerts to pass on as `alert.raised` and `alert.cleared`; left out, none are sent. */
  alerts?: AlertCenter;
  /** Plans to pass on as `plan.updated`; left out, none are sent. */
  plans?: PlanService;
  /** Limit windows and their forecast, shared with the API; left out, one on this clock. */
  limits?: LimitForecaster;
  /** Least time between two plans of one project (1 s): a burst of task changes costs one. */
  planIntervalMs?: number;
  /** Maps to pass on as map.changed, scan.progress and scan.failed; left out, none are sent. */
  maps?: MapEvents;
  /** Least time between two progress messages of one project's scan (250 ms). */
  scanIntervalMs?: number;
  /** Map heat to pass on as `heat`; left out, none is sent. */
  heat?: HeatSource;
  /** Finished findings checks to pass on as `findings.changed`; left out, none are sent. */
  findings?: { subscribe(fn: (projectId: string) => void): () => void };
  /** Queued tasks added or changed, to pass on as `task.updated`; left out, none are sent. */
  tasks?: { subscribe(fn: (task: QueuedTask) => void): () => void };
  /** The agent's questions asked, answered or expired, to pass on as `question`; left out, none are sent. */
  questions?: { subscribe(fn: (question: AgentQuestion) => void): () => void };
  /**
   * Least time between two heat messages of one project (500 ms: twice a second). While heat is
   * left, one follows each interval as it fades; the one that finds it all gone is sent empty, once.
   */
  heatIntervalMs?: number;
  /** The language of a client that does not say (English). */
  lang?: Lang;
  timers?: Timers;
  /** The token must arrive within this time (2 s). */
  authTimeoutMs?: number;
  /** Least time between two summaries of one session (100 ms: ten a second). */
  sessionIntervalMs?: number;
  /** Least time between two limit messages (1 s). */
  limitsIntervalMs?: number;
  /** A client that misses a ping round is dropped (30 s). */
  heartbeatMs?: number;
  maxClients?: number;
  /** A client with more unsent bytes than this is closed as slow (4 MiB). */
  maxBufferedBytes?: number;
}

interface Client {
  ws: WebSocket;
  authed: boolean;
  /** undefined: not subscribed yet · null: every project. */
  projects: Set<string> | null | undefined;
  lang: Lang;
  voice: Voice;
  alive: boolean;
  authTimer: unknown;
}

/** Sends the first value at once, then at most one per interval; a newer value replaces a waiting one. */
class Coalescer<T> {
  private readonly last = new Map<string, number>();
  private readonly waiting = new Map<string, T>();
  private readonly pending = new Map<string, unknown>();
  private readonly clock: Clock;
  private readonly timers: Timers;
  private readonly intervalMs: number;
  private readonly deliver: (key: string, value: T) => void;

  constructor(clock: Clock, timers: Timers, intervalMs: number, deliver: (key: string, value: T) => void) {
    this.clock = clock;
    this.timers = timers;
    this.intervalMs = intervalMs;
    this.deliver = deliver;
  }

  push(key: string, value: T): void {
    if (this.pending.has(key)) {
      this.waiting.set(key, value);
      return;
    }
    const now = this.clock.now();
    const last = this.last.get(key);
    if (last === undefined || now - last >= this.intervalMs) {
      this.last.set(key, now);
      this.deliver(key, value);
      return;
    }
    this.waiting.set(key, value);
    this.pending.set(
      key,
      this.timers.set(() => this.flush(key), last + this.intervalMs - now),
    );
  }

  /** Drops what waits for the key: it would arrive after the message that replaced it. */
  cancel(key: string): void {
    const handle = this.pending.get(key);
    if (handle !== undefined) this.timers.clear(handle);
    this.pending.delete(key);
    this.waiting.delete(key);
    this.last.delete(key);
  }

  /** Forgets a key that will not come back (an ended session), unless a value still waits. */
  forget(key: string): void {
    if (!this.pending.has(key)) this.last.delete(key);
  }

  size(): number {
    return this.last.size;
  }

  dispose(): void {
    for (const handle of this.pending.values()) this.timers.clear(handle);
    this.pending.clear();
    this.waiting.clear();
  }

  private flush(key: string): void {
    this.pending.delete(key);
    const value = this.waiting.get(key);
    this.waiting.delete(key);
    if (value === undefined) return;
    this.last.set(key, this.clock.now());
    this.deliver(key, value);
  }
}

function reject(socket: Duplex, status: number, reason: string): void {
  socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

const asText = (data: RawData): string =>
  (Buffer.isBuffer(data) ? data : Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data)).toString('utf8');

/** Turns per session and audience remembered, to send only what changed. */
const REMEMBERED_TURNS = 3;

export class StreamHub {
  private readonly opts: Required<
    Omit<
      StreamOptions,
      'timers' | 'feed' | 'alerts' | 'plans' | 'limits' | 'maps' | 'heat' | 'findings' | 'tasks' | 'questions'
    >
  > & {
    timers: Timers;
    feed?: FeedService;
    alerts?: AlertCenter;
    plans?: PlanService;
    maps?: MapEvents;
    heat?: HeatSource;
    findings?: StreamOptions['findings'];
    tasks?: StreamOptions['tasks'];
    questions?: StreamOptions['questions'];
  };
  private readonly forecaster: LimitForecaster;
  /** Last feed sent per `session|lang|voice`: turn JSON by turn id, and the "now" card's JSON. */
  private readonly sentFeed = new Map<string, { turns: Map<string, string>; now: string }>();
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  private readonly clients = new Set<Client>();
  private readonly sessions: Coalescer<SessionSummary>;
  private readonly limits: Coalescer<true>;
  private readonly plans: Coalescer<true>;
  private readonly progress: Coalescer<ScanProgress>;
  private readonly heat: Coalescer<true>;
  /** Projects whose last heat message was not empty: the empty one that ends the fade is owed. */
  private readonly hot = new Set<string>();
  private readonly unsubscribe: Array<() => void> = [];
  private server: Server | undefined;
  private heartbeat: unknown;

  constructor(options: StreamOptions) {
    this.opts = {
      authTimeoutMs: 2000,
      sessionIntervalMs: 100,
      limitsIntervalMs: 1000,
      planIntervalMs: 1000,
      scanIntervalMs: 250,
      heatIntervalMs: 500,
      heartbeatMs: 30_000,
      maxClients: 32,
      maxBufferedBytes: 4 * 1024 * 1024,
      lang: 'en',
      ...options,
      timers: options.timers ?? systemTimers,
    };
    const { clock, timers } = this.opts;
    this.forecaster = options.limits ?? new LimitForecaster({ store: this.opts.store, clock });
    this.sessions = new Coalescer(clock, timers, this.opts.sessionIntervalMs, (_id, s) => this.deliverSession(s));
    this.limits = new Coalescer(clock, timers, this.opts.limitsIntervalMs, () =>
      this.broadcast({ type: 'limits.updated', windows: this.forecaster.windows() }, () => true),
    );
    this.plans = new Coalescer(clock, timers, this.opts.planIntervalMs, (projectId) => this.deliverPlan(projectId));
    this.progress = new Coalescer(clock, timers, this.opts.scanIntervalMs, (projectId, progress) =>
      this.broadcast({ type: 'scan.progress', projectId, progress }, this.watching(projectId)),
    );
    this.heat = new Coalescer(clock, timers, this.opts.heatIntervalMs, (projectId) => this.deliverHeat(projectId));
    this.unsubscribe.push(
      this.opts.tracker.subscribe((s) => this.sessions.push(s.id, s)),
      this.opts.tracker.onLimits(() => this.limits.push('limits', true)),
    );
    if (this.opts.alerts) this.unsubscribe.push(this.opts.alerts.subscribe((change) => this.deliverAlert(change)));
    if (this.opts.plans)
      this.unsubscribe.push(this.opts.plans.subscribe((projectId) => this.plans.push(projectId, true)));
    if (this.opts.maps) this.unsubscribe.push(this.opts.maps.subscribe((e) => this.deliverMap(e)));
    if (this.opts.heat) this.unsubscribe.push(this.opts.heat.subscribe((projectId) => this.heat.push(projectId, true)));
    if (this.opts.findings) {
      this.unsubscribe.push(
        this.opts.findings.subscribe((projectId) =>
          this.broadcast({ type: 'findings.changed', projectId }, this.watching(projectId)),
        ),
      );
    }
    if (this.opts.tasks) {
      this.unsubscribe.push(
        this.opts.tasks.subscribe((task) =>
          this.broadcast({ type: 'task.updated', task }, this.watching(task.projectId)),
        ),
      );
    }
    if (this.opts.questions) {
      this.unsubscribe.push(
        this.opts.questions.subscribe((question) =>
          this.broadcast({ type: 'question', question }, this.watching(question.projectId)),
        ),
      );
    }
  }

  /** Takes over WebSocket upgrades on the engine's HTTP server. */
  attach(server: Server): void {
    this.server = server;
    server.on('upgrade', this.onUpgrade);
    this.armHeartbeat();
  }

  /** Clients that passed the token check. */
  authenticatedClients(): number {
    return [...this.clients].filter((c) => c.authed).length;
  }

  /** Clients that are subscribed (tests wait for this before sending events). */
  subscribedClients(): number {
    return [...this.clients].filter((c) => c.projects !== undefined).length;
  }

  /** Sessions whose last send time is still remembered for the rate limit. */
  rememberedSessions(): number {
    return this.sessions.size();
  }

  close(): void {
    this.server?.off('upgrade', this.onUpgrade);
    this.server = undefined;
    if (this.heartbeat !== undefined) this.opts.timers.clear(this.heartbeat);
    this.heartbeat = undefined;
    for (const off of this.unsubscribe.splice(0)) off();
    this.sessions.dispose();
    this.limits.dispose();
    this.plans.dispose();
    this.progress.dispose();
    this.heat.dispose();
    this.hot.clear();
    for (const c of this.clients) this.drop(c, STREAM_CLOSE.goingAway, 'stopping');
    this.clients.clear();
    this.wss.close();
  }

  private readonly onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer): void => {
    const pathname = (req.url ?? '').split('?')[0];
    const port = this.opts.port();
    if (pathname !== STREAM_PATH) {
      reject(socket, 404, 'Not Found');
      return;
    }
    if (!isLocalHost(req.headers.host, port) || !isLocalOrigin(req.headers.origin, port)) {
      reject(socket, 403, 'Forbidden');
      return;
    }
    if (this.clients.size >= this.opts.maxClients) {
      reject(socket, 503, 'Service Unavailable');
      return;
    }
    this.wss.handleUpgrade(req, socket, head, (ws) => this.connect(ws));
  };

  private connect(ws: WebSocket): void {
    const client: Client = {
      ws,
      authed: false,
      projects: undefined,
      lang: this.opts.lang,
      voice: 'simple',
      alive: true,
      authTimer: undefined,
    };
    this.clients.add(client);
    client.authTimer = this.opts.timers.set(() => {
      if (!client.authed) this.drop(client, STREAM_CLOSE.auth, 'no token');
    }, this.opts.authTimeoutMs);
    ws.on('pong', () => {
      client.alive = true;
    });
    ws.on('message', (data, isBinary) => this.onMessage(client, data, isBinary));
    ws.on('close', () => {
      this.opts.timers.clear(client.authTimer);
      this.clients.delete(client);
    });
    // A socket error is followed by 'close'; nothing to report to anyone.
    ws.on('error', () => {});
  }

  private onMessage(client: Client, data: RawData, isBinary: boolean): void {
    if (isBinary) {
      this.drop(client, STREAM_CLOSE.badMessage, 'binary');
      return;
    }
    let parsed: ReturnType<typeof StreamClientMessage.safeParse>;
    try {
      parsed = StreamClientMessage.safeParse(JSON.parse(asText(data)));
    } catch {
      this.drop(client, STREAM_CLOSE.badMessage, 'not json');
      return;
    }
    if (!parsed.success) {
      this.drop(client, STREAM_CLOSE.badMessage, 'unknown message');
      return;
    }
    const msg = parsed.data;
    if (!client.authed) {
      if (msg.type !== 'auth' || !tokenMatches(msg.token, this.opts.token)) {
        this.drop(client, STREAM_CLOSE.auth, 'bad token');
        return;
      }
      client.authed = true;
      this.opts.timers.clear(client.authTimer);
      return;
    }
    if (msg.type === 'subscribe') {
      const shared = this.hasAudience(msg.lang ?? this.opts.lang, msg.voice ?? 'simple', client);
      client.projects = msg.projects ? new Set(msg.projects) : null;
      client.lang = msg.lang ?? this.opts.lang;
      client.voice = msg.voice ?? 'simple';
      if (!shared) this.markRead(client.lang, client.voice);
      this.send(client, { type: 'subscribed', ...(msg.projects ? { projects: msg.projects } : {}) });
      this.rekindle(client);
    }
  }

  /** Heat that stopped ticking while nobody watched starts again for a new watcher. */
  private rekindle(client: Client): void {
    const heat = this.opts.heat;
    if (!heat) return;
    for (const projectId of heat.active()) {
      if (client.projects === null || client.projects?.has(projectId)) this.heat.push(projectId, true);
    }
  }

  /** Whether another subscribed client already reads in this language and voice. */
  private hasAudience(lang: Lang, voice: Voice, except: Client): boolean {
    for (const c of this.clients) {
      if (c !== except && c.authed && c.projects !== undefined && c.lang === lang && c.voice === voice) return true;
    }
    return false;
  }

  /**
   * A new subscriber reads every screen again after `subscribed` (docs/18 §5), so the turns as
   * they stand now are what it will have: they are marked sent for its language and voice, and
   * the next message carries only what changes after this. Unmarked, the first change re-sent the
   * last three turns of the session whole (T4, A3 audit).
   */
  private markRead(lang: Lang, voice: Voice): void {
    const feed = this.opts.feed;
    if (!feed) return;
    for (const id of this.opts.tracker.openSessions()) {
      const turns = feed.turns(id, lang, voice) ?? [];
      this.sentFeed.set(`${id}|${lang}|${voice}`, {
        turns: new Map(turns.slice(-REMEMBERED_TURNS).map((t) => [t.id, JSON.stringify(t)])),
        now: JSON.stringify(feed.now(id, lang, voice) ?? null),
      });
    }
  }

  private deliverSession(s: SessionSummary): void {
    const wants = (c: Client) => c.projects === null || !!c.projects?.has(s.projectId);
    this.broadcast({ type: 'session.updated', session: s }, wants);
    this.deliverFeed(s, wants);
    if (s.state === 'ended') {
      this.sessions.forget(s.id);
      for (const key of [...this.sentFeed.keys()]) if (key.startsWith(`${s.id}|`)) this.sentFeed.delete(key);
    }
  }

  /** The changed turns of the session's feed, built once per language and voice in use. */
  private deliverFeed(s: SessionSummary, wants: (c: Client) => boolean): void {
    const feed = this.opts.feed;
    if (!feed) return;
    const audiences = new Map<string, { lang: Lang; voice: Voice }>();
    for (const c of this.clients) {
      if (c.authed && c.projects !== undefined && wants(c)) audiences.set(`${c.lang}|${c.voice}`, c);
    }
    for (const [audience, { lang, voice }] of audiences) {
      const turns = feed.turns(s.id, lang, voice) ?? [];
      const now = feed.now(s.id, lang, voice);
      const key = `${s.id}|${audience}`;
      const sent = this.sentFeed.get(key) ?? { turns: new Map<string, string>(), now: '' };
      const changed = turns.slice(-REMEMBERED_TURNS).filter((t) => sent.turns.get(t.id) !== JSON.stringify(t));
      const nowText = JSON.stringify(now ?? null);
      if (changed.length === 0 && nowText === sent.now) continue;
      for (const t of changed) sent.turns.set(t.id, JSON.stringify(t));
      while (sent.turns.size > REMEMBERED_TURNS) {
        const oldest = sent.turns.keys().next().value;
        if (oldest === undefined) break;
        sent.turns.delete(oldest);
      }
      sent.now = nowText;
      this.sentFeed.set(key, sent);
      const msg: StreamServerMessage = {
        type: 'feed.appended',
        sessionId: s.id,
        projectId: s.projectId,
        turns: changed,
        ...(now ? { now } : {}),
      };
      this.broadcast(msg, (c) => wants(c) && c.lang === lang && c.voice === voice);
    }
  }

  private deliverAlert(change: AlertChange): void {
    const a = change.alert;
    const msg: StreamServerMessage =
      change.type === 'raised'
        ? { type: 'alert.raised', alert: a, notify: change.notify }
        : {
            type: 'alert.cleared',
            id: a.id,
            projectId: a.projectId,
            sessionId: a.sessionId,
            ...(a.account ? { account: true as const } : {}),
          };
    // The account's alerts (the usage limit) concern every project, like `limits.updated`.
    this.broadcast(msg, (c) => a.account === true || c.projects === null || !!c.projects?.has(a.projectId));
  }

  /** The project's plan, worked out only when a subscriber watches the project. */
  private deliverPlan(projectId: string): void {
    const plans = this.opts.plans;
    if (!plans) return;
    const wants = (c: Client) => c.projects === null || !!c.projects?.has(projectId);
    if (![...this.clients].some((c) => c.authed && c.projects !== undefined && wants(c))) return;
    this.broadcast({ type: 'plan.updated', plan: plans.report(projectId) }, wants);
  }

  /**
   * The project's heat, worked out only while a subscriber watches it. Heat fades with time, so a
   * message that still holds some asks for the next one, an interval later; the first that finds
   * none left is sent empty, so the map goes dark, and the ticks stop.
   */
  private deliverHeat(projectId: string): void {
    const heat = this.opts.heat;
    if (!heat) return;
    const wants = this.watching(projectId);
    if (![...this.clients].some((c) => c.authed && c.projects !== undefined && wants(c))) {
      this.hot.delete(projectId);
      this.heat.forget(projectId);
      return;
    }
    const snapshot = heat.snapshot(projectId);
    const empty = snapshot.nodes.length === 0 && snapshot.layers.length === 0;
    if (empty && !this.hot.has(projectId)) {
      this.heat.forget(projectId);
      return;
    }
    this.broadcast({ type: 'heat', heat: snapshot }, wants);
    if (empty) {
      // The send time stays: a touch right after this still waits its interval.
      this.hot.delete(projectId);
      return;
    }
    this.hot.add(projectId);
    this.heat.push(projectId, true);
  }

  /** Clients that watch the project. */
  private watching(projectId: string): (c: Client) => boolean {
    return (c) => c.projects === null || !!c.projects?.has(projectId);
  }

  /** Progress is held to one message per interval; the end of a scan drops progress still waiting. */
  private deliverMap(e: MapEvent): void {
    if (e.type === 'scan.progress') {
      this.progress.push(e.projectId, e.progress);
      return;
    }
    this.progress.cancel(e.projectId);
    const wants = this.watching(e.projectId);
    if (e.type === 'scan.failed') {
      this.broadcast({ type: 'scan.failed', projectId: e.projectId }, wants);
      return;
    }
    const { diff } = e;
    if (diff.added.length + diff.changed.length + diff.removed.length <= MAP_DIFF_IDS_MAX) {
      this.broadcast({ type: 'map.changed', projectId: e.projectId, diff }, wants);
      return;
    }
    const empty = { generatedAt: diff.generatedAt, added: [], changed: [], removed: [] };
    this.broadcast({ type: 'map.changed', projectId: e.projectId, diff: empty, truncated: true }, wants);
  }

  private broadcast(msg: StreamServerMessage, wants: (c: Client) => boolean): void {
    const text = JSON.stringify(msg);
    for (const c of this.clients) {
      if (c.authed && c.projects !== undefined && wants(c)) this.sendText(c, text);
    }
  }

  private send(client: Client, msg: StreamServerMessage): void {
    this.sendText(client, JSON.stringify(msg));
  }

  private sendText(client: Client, text: string): void {
    if (client.ws.readyState !== client.ws.OPEN) return;
    if (client.ws.bufferedAmount > this.opts.maxBufferedBytes) {
      this.drop(client, STREAM_CLOSE.slow, 'slow');
      return;
    }
    client.ws.send(text);
  }

  private drop(client: Client, code: number, reason: string): void {
    this.opts.timers.clear(client.authTimer);
    if (client.ws.readyState === client.ws.OPEN || client.ws.readyState === client.ws.CONNECTING) {
      client.ws.close(code, reason);
    }
  }

  private armHeartbeat(): void {
    this.heartbeat = this.opts.timers.set(() => {
      for (const c of this.clients) {
        if (!c.alive) {
          c.ws.terminate();
          continue;
        }
        c.alive = false;
        if (c.ws.readyState === c.ws.OPEN) c.ws.ping();
      }
      if (this.server) this.armHeartbeat();
    }, this.opts.heartbeatMs);
  }
}
