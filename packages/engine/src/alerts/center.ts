// The alert center (docs/09 §8): keeps one rule book per open session, feeds it the events that
// matter (prompts, risky commands, sensitive files), every new summary and the signs of being
// stuck, and passes what opens and closes to the stream. The plan against the limit (U-05) belongs
// to the project: one book per project with open sessions. The usage limit (U-04) belongs to the
// account: one book for all. Alerts live in memory: they are derived again after a restart.
import {
  AccountAlerts,
  type Alert,
  type AlertChange,
  type AlertContext,
  type AlertGuard,
  type Clock,
  detectStuck,
  LEVEL_ORDER,
  ProjectAlerts,
  SessionAlerts,
  type SessionSummary,
} from '@seyir/core';
import type { LimitForecaster } from '../limits/forecaster.ts';
import type { Pipeline, Published } from '../pipeline/pipeline.ts';
import type { PlanService } from '../plans/service.ts';
import type { TaskLookup } from '../sessions/tasks.ts';
import type { SessionTracker } from '../sessions/tracker.ts';

export type AlertListener = (change: AlertChange) => void;

/** A book kept outside the center (the budget brake's U-12): listed and dismissed with the others. */
export interface OuterAlerts {
  list(): Alert[];
  /** Closes an alert by id without telling its own listeners: the center passes the change on. */
  dismiss(id: string): AlertChange | undefined;
  /** What opens and closes by the book's own rules. */
  subscribe(listener: AlertListener): () => void;
}

export interface AlertCenterOptions {
  tracker: SessionTracker;
  clock: Clock;
  /** Project task lookup for a session's folder; risky tasks are judged by what they run. */
  tasks?: (cwd: string) => TaskLookup | undefined;
  /** Limit windows and their forecast (U-04, U-05); left out, neither is raised. */
  limits?: LimitForecaster;
  /** Project forecasts (U-05); left out, it is not raised. */
  plans?: PlanService;
  /** The safety belt for a session (A11): levels, allowances, root and home; left out, the default levels. */
  guard?: (sessionId: string) => AlertGuard | undefined;
  onError?: (err: unknown) => void;
}

export class AlertCenter {
  private readonly books = new Map<string, SessionAlerts>();
  private readonly projects = new Map<string, ProjectAlerts>();
  private readonly account = new AccountAlerts();
  private readonly outer = new Set<OuterAlerts>();
  private readonly listeners = new Set<AlertListener>();

  private readonly opts: AlertCenterOptions;

  constructor(opts: AlertCenterOptions) {
    this.opts = opts;
  }

  /** Follows summaries and limit readings; call before the tracker resumes so reopened sessions are judged too. */
  follow(): () => void {
    const off = [
      this.opts.tracker.subscribe((s) => this.onSummary(s)),
      this.opts.tracker.onLimits(() => this.checkLimits()),
    ];
    return () => {
      for (const f of off) f();
    };
  }

  /** Follows stored events: prompts, risky commands, sensitive files. */
  attach(pipeline: Pipeline): () => void {
    return pipeline.subscribe((p) => this.onEvent(p));
  }

  subscribe(listener: AlertListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Lists and dismisses another book's alerts with these, and passes what it opens and closes on. */
  include(book: OuterAlerts): () => void {
    this.outer.add(book);
    const off = book.subscribe((change) => this.emit([change]));
    return () => {
      off();
      this.outer.delete(book);
    };
  }

  /** Open alerts, most pressing first, then newest first; the account's show in every project. */
  open(projectId?: string): Alert[] {
    return [...this.allBooks()]
      .flatMap((b) => b.list())
      .filter((a) => projectId === undefined || a.account === true || a.projectId === projectId)
      .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || b.raisedAt - a.raisedAt);
  }

  /** Closes an open alert; undefined when no open alert has that id. */
  dismiss(id: string): Alert | undefined {
    for (const book of this.allBooks()) {
      const change = book.dismiss(id);
      if (change) {
        this.emit([change]);
        return change.alert;
      }
    }
    return undefined;
  }

  /** Repeats permission waits and reads the limits again (a reset passes, a forecast nears); on the engine's sweep. */
  tick(): void {
    const now = this.opts.clock.now();
    for (const book of this.books.values()) this.emit(book.tick(now));
    this.checkLimits();
  }

  private *allBooks(): Iterable<SessionAlerts | ProjectAlerts | AccountAlerts | OuterAlerts> {
    yield* this.books.values();
    yield* this.projects.values();
    yield this.account;
    yield* this.outer;
  }

  private checkLimits(): void {
    const limits = this.opts.limits;
    if (!limits) return;
    try {
      this.emit(this.account.update(limits.windows(), this.opts.clock.now()));
    } catch (err) {
      this.opts.onError?.(err);
    }
  }

  private book(sessionId: string): SessionAlerts {
    let book = this.books.get(sessionId);
    if (!book) {
      book = new SessionAlerts(sessionId);
      // Events from before this run tell when the current turn began.
      const known = this.opts.tracker.eventsOf(sessionId);
      if (known) book.recall(known.events);
      this.books.set(sessionId, book);
    }
    return book;
  }

  private onEvent(p: Published): void {
    const e = p.event;
    if (p.outcome !== 'inserted' || e.channel === 'transcript') return;
    if (e.kind !== 'tool.started' && e.kind !== 'prompt.submitted') return;
    try {
      const cwd = this.opts.tracker.summary(e.sessionId)?.cwd;
      const task = cwd === undefined ? undefined : this.opts.tasks?.(cwd);
      // U-08 follows the safety belt's levels and this run's allowances (decision 0031 item 2).
      const guard = e.kind === 'tool.started' ? this.opts.guard?.(e.sessionId) : undefined;
      this.book(e.sessionId).noteEvent(e, task, guard ?? {});
    } catch (err) {
      this.opts.onError?.(err);
    }
  }

  private onSummary(s: SessionSummary): void {
    const now = this.opts.clock.now();
    const book = this.books.get(s.id) ?? (s.state === 'ended' ? undefined : this.book(s.id));
    if (book) {
      this.emit(book.update(s, now, s.state === 'ended' ? {} : this.context(s)));
      if (s.state === 'ended') this.books.delete(s.id);
    }
    if (s.projectId) this.checkProject(s, now);
  }

  /** What the session's rules read besides its summary. */
  private context(s: SessionSummary): AlertContext {
    return { stuck: detectStuck(this.opts.tracker.eventsOf(s.id)?.events ?? [], s) };
  }

  /**
   * U-05 for the session's project: its forecast against the limit windows of the agents working
   * on it. The plan is read only when a window runs out before it resets; U-05 cannot hold
   * otherwise. The project's last session ending closes it.
   */
  private checkProject(s: SessionSummary, now: number): void {
    const projectId = s.projectId;
    const working = this.openOfProject(projectId);
    let book = this.projects.get(projectId);
    if (working.length === 0 || s.state === 'ended') {
      if (book && working.length === 0) {
        this.emit(book.update(undefined, [], s.id, now));
        this.projects.delete(projectId);
      }
      return;
    }
    const agents = new Set(working.map((x) => x.agent));
    const limits = (this.opts.limits?.windows() ?? []).filter((w) => agents.has(w.agent));
    const tight = limits.some((w) => w.forecast.ok && w.forecast.verdict === 'before-reset');
    const project = tight ? this.opts.plans?.report(projectId).forecast : undefined;
    if (!book) {
      if (!project?.ok) return;
      book = new ProjectAlerts(projectId);
      this.projects.set(projectId, book);
    }
    this.emit(book.update(project, limits, s.id, now));
  }

  /** The project's sessions that have not ended. */
  private openOfProject(projectId: string): SessionSummary[] {
    const out: SessionSummary[] = [];
    for (const id of this.opts.tracker.openSessions()) {
      const x = this.opts.tracker.summary(id);
      if (x && x.projectId === projectId && x.state !== 'ended') out.push(x);
    }
    return out;
  }

  private emit(changes: readonly AlertChange[]): void {
    for (const change of changes) {
      for (const l of this.listeners) {
        try {
          l(change);
        } catch (err) {
          this.opts.onError?.(err);
        }
      }
    }
  }
}
