// Session tracker (docs/04 §6.1 step 5, docs/07). Listens to the pipeline, keeps the events of
// open sessions in memory and re-reduces a session shortly after it changes: a burst of hooks
// costs one pass. Each pass writes the session row with its summary, the project row and the
// usage rollups. A sweep moves quiet sessions on (silent, ended) as time passes, forgets ended
// ones and drops events past the retention period (docs/05 §5).
import {
  type Clock,
  dayOf,
  FORECAST_EVERY_MS,
  type Pricing,
  reduceSession,
  type SessionPace,
  SessionSummary,
  type SeyirEvent,
  sessionBurn,
  sessionContextForecast,
  steadyBurn,
  steadyContext,
  usageRollup,
} from '@seyir/core';
import type { Pipeline, Published } from '../pipeline/pipeline.ts';
import type { SessionRow, Store } from '../store/store.ts';
import { systemTimers, type Timers } from '../timers.ts';
import { type ProjectRef, resolveProject } from './project.ts';

export interface TrackerOptions {
  store: Store;
  clock: Clock;
  pricing: Pricing;
  /** Minutes east of UTC for usage days, read at every pass so a clock change applies. */
  tzOffsetMinutes?: () => number;
  resolve?: (cwd: string) => ProjectRef;
  timers?: Timers;
  /** Wait after a change before re-reducing (50 ms). */
  debounceMs?: number;
  /** Events older than this many days are dropped by the sweep (90, docs/05 §5). */
  retentionDays?: number;
  /** How often the sweep may purge old events (one hour). */
  purgeEveryMs?: number;
  /**
   * Sessions whose usage snapshots say nothing about the account: the demo's recorded limits
   * must not land among the person's own (docs/17 §6.4, İ-05).
   */
  noAccountData?: (sessionId: string) => boolean;
  onError?: (err: unknown) => void;
}

export type SummaryListener = (summary: SessionSummary) => void;

const DAY = 86_400_000;
const HOUR = 3_600_000;

export class SessionTracker {
  private readonly store: Store;
  private readonly clock: Clock;
  private readonly pricing: Pricing;
  private readonly tz: () => number;
  private readonly resolve: (cwd: string) => ProjectRef;
  private readonly timers: Timers;
  private readonly debounceMs: number;
  private readonly retentionMs: number;
  private readonly purgeEveryMs: number;
  private readonly onError: (err: unknown) => void;

  /** Events of the sessions that are not ended, by session and event id. */
  private readonly open = new Map<string, Map<string, SeyirEvent>>();
  /** Last summary written for each open session, with its JSON for change detection. */
  private readonly latest = new Map<string, { text: string; summary: SessionSummary }>();
  private readonly dirty = new Set<string>();
  /** Counts the events taken per open session: the version the feed cache compares. */
  private readonly revisions = new Map<string, number>();
  private readonly projects = new Map<string, ProjectRef>();
  /**
   * The pace on screen per open session (docs/09 §1.5): asked again within 30 s it is given as
   * it is, and worked out again it moves only by a tenth or more.
   */
  private readonly paces = new Map<string, SessionPace>();
  private readonly listeners = new Set<SummaryListener>();
  private readonly limitListeners = new Set<() => void>();
  private timer: unknown;
  private lastPurge = Number.NEGATIVE_INFINITY;
  private readonly noAccountData: (sessionId: string) => boolean;

  constructor(opts: TrackerOptions) {
    this.store = opts.store;
    this.clock = opts.clock;
    this.pricing = opts.pricing;
    this.tz = opts.tzOffsetMinutes ?? (() => 0);
    this.resolve = opts.resolve ?? ((cwd) => resolveProject(cwd));
    this.timers = opts.timers ?? systemTimers;
    this.debounceMs = opts.debounceMs ?? 50;
    this.noAccountData = opts.noAccountData ?? (() => false);
    this.retentionMs = (opts.retentionDays ?? 90) * DAY;
    this.purgeEveryMs = opts.purgeEveryMs ?? HOUR;
    this.onError = opts.onError ?? (() => {});
  }

  /** Follows the pipeline from now on; returns the unsubscribe function. */
  attach(pipeline: Pipeline): () => void {
    return pipeline.subscribe((p) => this.accept(p));
  }

  /** Called on every summary that changed: the WebSocket stream's `session.updated`. */
  subscribe(listener: SummaryListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Called after new limit samples are stored: the stream's `limits.updated`. */
  onLimits(listener: () => void): () => void {
    this.limitListeners.add(listener);
    return () => this.limitListeners.delete(listener);
  }

  /** Takes one stored event; the session is re-reduced after the debounce. */
  accept(p: Published): void {
    const e = p.event;
    let events = this.open.get(e.sessionId);
    if (!events) {
      // First sight since start (or since it ended): its earlier events come from the store.
      events = new Map(this.store.events({ sessionId: e.sessionId }).map((x) => [x.id, x]));
      this.open.set(e.sessionId, events);
    }
    events.set(e.id, e);
    this.revisions.set(e.sessionId, (this.revisions.get(e.sessionId) ?? 0) + 1);
    if (p.outcome === 'inserted' && e.kind === 'usage.snapshot' && !this.noAccountData(e.sessionId)) {
      for (const r of e.rateLimits) {
        this.store.addLimitSample({
          ts: e.ts,
          kind: r.kind,
          usedPct: r.usedPct,
          agent: e.agent,
          channel: e.channel,
          ...(r.resetsAt !== undefined ? { resetsAt: r.resetsAt } : {}),
        });
      }
      if (e.rateLimits.length > 0) {
        for (const l of this.limitListeners) {
          try {
            l();
          } catch (err) {
            this.onError(err);
          }
        }
      }
    }
    this.dirty.add(e.sessionId);
    if (this.timer === undefined) this.timer = this.timers.set(() => this.flush(), this.debounceMs);
  }

  /** Re-reduces every changed session now. */
  flush(): void {
    if (this.timer !== undefined) this.timers.clear(this.timer);
    this.timer = undefined;
    const ids = [...this.dirty];
    this.dirty.clear();
    const now = this.clock.now();
    for (const id of ids) this.refresh(id, now);
  }

  /**
   * Picks up the sessions a previous run left open, so a restart closes the stale ones.
   * Call once at start, before the pipeline delivers.
   */
  resume(): void {
    const now = this.clock.now();
    for (const row of this.store.sessions()) {
      if (row.state === 'ended' || this.open.has(row.id)) continue;
      this.open.set(row.id, new Map(this.store.events({ sessionId: row.id }).map((x) => [x.id, x])));
      this.refresh(row.id, now);
    }
  }

  /**
   * Writes every stored session's summary and usage rollup again from its events (`doctor
   * --rebuild`, docs/05 §5). Rows are replaced, not dropped first: a day the retention period
   * already emptied keeps the rollup it had. Listeners are not told; nobody is watching.
   */
  rebuild(): { sessions: number; events: number } {
    const now = this.clock.now();
    const bySession = new Map<string, SeyirEvent[]>();
    let events = 0;
    for (const e of this.store.events()) {
      events++;
      const list = bySession.get(e.sessionId);
      if (list) list.push(e);
      else bySession.set(e.sessionId, [e]);
    }
    for (const list of bySession.values()) {
      try {
        this.write(this.reduce(list, now), list);
      } catch (err) {
        this.onError(err);
      }
    }
    return { sessions: bySession.size, events };
  }

  /** Moves open sessions on as time passes, forgets ended ones, purges old events hourly. */
  sweep(): void {
    this.flush();
    const now = this.clock.now();
    for (const id of [...this.open.keys()]) this.refresh(id, now);
    if (now - this.lastPurge >= this.purgeEveryMs) {
      this.lastPurge = now;
      try {
        this.store.purgeEvents(now - this.retentionMs);
      } catch (err) {
        this.onError(err);
      }
      // A session's trail goes with its events (docs/10 §11): the same period, counted from its end.
      try {
        this.store.purgeTrails(now - this.retentionMs);
      } catch (err) {
        this.onError(err);
      }
    }
  }

  /**
   * The latest summary of a session: the one last written for an open session, the stored one
   * otherwise. A stored summary this build cannot read is rebuilt from the session's events.
   */
  summary(
    sessionId: string,
    row: SessionRow | undefined = this.store.getSession(sessionId),
  ): SessionSummary | undefined {
    const live = this.latest.get(sessionId);
    if (live) return live.summary;
    if (!row) return undefined;
    const stored = SessionSummary.safeParse(row.summary);
    if (stored.success) return stored.data;
    const events = this.store.events({ sessionId });
    return events.length > 0 ? this.reduce(events, this.clock.now()) : undefined;
  }

  /**
   * A session's events and a version that changes whenever they do: the ones in memory for an
   * open session, the stored ones otherwise. Undefined when the session has no events.
   */
  eventsOf(sessionId: string): { events: SeyirEvent[]; version: string } | undefined {
    const live = this.open.get(sessionId);
    if (live && live.size > 0) {
      return { events: [...live.values()], version: `live:${this.revisions.get(sessionId) ?? 0}` };
    }
    const events = this.store.events({ sessionId });
    return events.length > 0
      ? { events, version: `stored:${events.length}:${events[events.length - 1]?.id}` }
      : undefined;
  }

  /**
   * A session's pace over the last ten minutes and its context forecast, priced like its summary
   * (docs/09 §6); undefined for a session never seen.
   */
  pace(sessionId: string): SessionPace | undefined {
    const seen = this.eventsOf(sessionId);
    if (!seen) return undefined;
    const now = this.clock.now();
    const shown = this.paces.get(sessionId);
    if (shown && now >= shown.at && now - shown.at < FORECAST_EVERY_MS) return shown;
    const opts = { pricing: this.pricing };
    const burn = sessionBurn(seen.events, now, opts);
    const context = sessionContextForecast(seen.events, opts);
    const pace: SessionPace = {
      sessionId,
      burn: shown && steadyBurn(shown.burn, burn) ? shown.burn : burn,
      context: shown && steadyContext(shown.context, context) ? shown.context : context,
      at: now,
    };
    // An ended session's pace no longer moves: it is worked out when asked.
    if (this.open.has(sessionId)) this.paces.set(sessionId, pace);
    return pace;
  }

  /** The version `eventsOf` gives an open session, without copying its events; undefined when it is not open. */
  revision(sessionId: string): string | undefined {
    return this.open.get(sessionId)?.size ? `live:${this.revisions.get(sessionId) ?? 0}` : undefined;
  }

  /** Open sessions per project id. */
  openByProject(): Map<string, number> {
    const counts = new Map<string, number>();
    for (const { summary } of this.latest.values()) {
      if (summary.projectId) counts.set(summary.projectId, (counts.get(summary.projectId) ?? 0) + 1);
    }
    return counts;
  }

  /** Session ids currently held in memory (not ended). */
  openSessions(): string[] {
    return [...this.open.keys()];
  }

  dispose(): void {
    if (this.timer !== undefined) this.timers.clear(this.timer);
    this.timer = undefined;
    this.listeners.clear();
    this.limitListeners.clear();
  }

  private project(cwd: string): ProjectRef | undefined {
    if (cwd === '') return undefined;
    let ref = this.projects.get(cwd);
    if (!ref) {
      ref = this.resolve(cwd);
      this.projects.set(cwd, ref);
    }
    return ref;
  }

  private reduce(events: readonly SeyirEvent[], now: number): SessionSummary {
    const summary = reduceSession(events, now, { pricing: this.pricing });
    const project = this.project(summary.cwd);
    return project ? { ...summary, projectId: project.id } : summary;
  }

  private refresh(sessionId: string, now: number): void {
    const events = this.open.get(sessionId);
    if (!events || events.size === 0) return;
    try {
      const list = [...events.values()];
      const summary = this.reduce(list, now);
      const text = JSON.stringify(summary);
      if (this.latest.get(sessionId)?.text !== text) {
        this.write(summary, list);
        this.latest.set(sessionId, { text, summary });
        for (const l of this.listeners) {
          try {
            l(summary);
          } catch (err) {
            this.onError(err);
          }
        }
      }
      if (summary.state === 'ended') {
        this.open.delete(sessionId);
        this.latest.delete(sessionId);
        this.revisions.delete(sessionId);
        this.paces.delete(sessionId);
      }
    } catch (err) {
      this.onError(err);
    }
  }

  private write(s: SessionSummary, events: readonly SeyirEvent[]): void {
    const project = this.project(s.cwd);
    if (project) {
      const prev = this.store.getProject(project.id);
      this.store.upsertProject({
        id: project.id,
        root: project.root,
        name: project.name,
        firstSeen: Math.min(prev?.firstSeen ?? s.startedAt, s.startedAt),
        lastSeen: Math.max(prev?.lastSeen ?? s.lastEventAt, s.lastEventAt),
      });
    }
    this.store.upsertSession({
      id: s.id,
      agent: s.agent,
      startedAt: s.startedAt,
      state: s.state,
      summary: s,
      ...(project ? { projectId: project.id } : {}),
      ...(s.cwd ? { cwd: s.cwd } : {}),
      ...(s.title ? { title: s.title } : {}),
      ...(s.model ? { model: s.model } : {}),
      ...(s.endedAt !== undefined ? { endedAt: s.endedAt } : {}),
    });
    // A day whose events the retention period already dropped keeps the rollup it had.
    const offset = this.tz();
    const oldest = dayOf(this.clock.now() - this.retentionMs, offset);
    for (const row of usageRollup(events, this.pricing, offset)) {
      if (row.day > oldest) this.store.upsertUsage({ sessionId: s.id, ...row });
    }
  }
}
