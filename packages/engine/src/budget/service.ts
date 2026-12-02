// The budget brake (docs/15 §3, decision 0031 item 10). It keeps the figures the thresholds are
// measured against up to date as they come: a session's tokens from its summary, every session's
// list-price amount per local day and every project's tokens from the usage rollups the tracker has
// just written, and the newest reading of each limit window from the stored `usage.snapshot` events.
// The prompt hook's question (`check`) is answered from these at once: no store query, no wait. The
// arithmetic and U-12 are the core's (`budget/`); "continue this once" raises live in memory and are
// forgotten on a restart, like the alerts.
import {
  type Alert,
  type AlertChange,
  BUDGET_CONTINUE_MAX,
  BudgetAlerts,
  type BudgetEntry,
  type BudgetFigures,
  type BudgetSettings,
  type BudgetStatus,
  type BudgetThreshold,
  type BudgetWindowReading,
  blocks,
  budgetEntries,
  budgetReason,
  budgetStatus,
  type Clock,
  dayOf,
  type Lang,
  type SessionSummary,
  totalTokens,
  windowPeriod,
} from '@seyir/core';
import type { AlertListener, OuterAlerts } from '../alerts/center.ts';
import type { PromptBrake, PromptVerdict } from '../guard/ports.ts';
import type { Published } from '../pipeline/pipeline.ts';
import type { Logger } from '../runtime/log.ts';
import type { SessionRow, Store, UsageRollupRow } from '../store/store.ts';

export interface BudgetServiceOptions {
  /** Read when the service loads and when a summary changed, never while answering `check`. */
  store: Pick<Store, 'usage' | 'sessions' | 'latestLimitSamples'>;
  clock: Clock;
  /** The thresholds as the settings hold them (`readSettings(store).budget`); read at load and on `reload`. */
  settings: () => BudgetSettings;
  /** Minutes east of UTC, which sets the local day; read at each use so a clock change applies. */
  tzOffsetMinutes?: () => number;
  /** The engine's language for the prompt hook's reason (decision 0029 item 19); English when unset. */
  lang?: () => Lang | undefined;
  /** Sessions that are not the person's (the demo): never counted, raised or stopped. */
  skip?: (sessionId: string) => boolean;
  /** One line per "continue this once": a change any holder of the token can make (decision 0026). */
  log?: Logger;
  onError?: (err: unknown) => void;
}

/** What one session adds to the figures. */
interface SessionFigures {
  projectId: string | undefined;
  /** The total its summary shows; its rollups' until a summary came. */
  tokens: number;
  /** Its rollups' tokens, all days: what it adds to its project. */
  rollupTokens: number;
  /** Its list-price amount per local day, in millionths of a dollar so sums stay exact. */
  days: Map<string, number>;
  /** Its rollups per local day whose model has no known price: that day's amount is not known. */
  unpriced: Map<string, number>;
  /** Only a live session hears U-12; an ended one still counts in its day and project. */
  live: boolean;
}

/** `continueOnce`: the new status, or why it was not taken. */
export type ContinueResult =
  | { ok: true; status: BudgetStatus }
  | { ok: false; why: 'session' | 'not-stopped' | 'limit' };

export interface BudgetQueryInput {
  session?: string | undefined;
  project?: string | undefined;
}

const MICRO = 1_000_000;

export class BudgetService implements PromptBrake, OuterAlerts {
  private readonly opts: BudgetServiceOptions;
  private thresholds: BudgetThreshold[] = [];
  private readonly sessions = new Map<string, SessionFigures>();
  /** Millionths of a dollar per local day, every session. */
  private readonly days = new Map<string, number>();
  /** Rollups without a known price per local day, every session: a day with any has no known amount. */
  private readonly unpricedDays = new Map<string, number>();
  private readonly projects = new Map<string, number>();
  /** The newest reading of each limit window, by kind. */
  private readonly windows = new Map<string, BudgetWindowReading>();
  private readonly raises = new Map<string, number>();
  private readonly book = new BudgetAlerts();
  private readonly listeners = new Set<AlertListener>();

  constructor(opts: BudgetServiceOptions) {
    this.opts = opts;
  }

  /** Reads what the store holds: the thresholds, every session's rollups, each window's newest reading. */
  load(): void {
    this.thresholds = this.readThresholds();
    try {
      const rows = new Map<string, UsageRollupRow[]>();
      for (const r of this.opts.store.usage()) {
        const list = rows.get(r.sessionId);
        if (list) list.push(r);
        else rows.set(r.sessionId, [r]);
      }
      const known = new Map<string, SessionRow>(this.opts.store.sessions().map((s) => [s.id, s]));
      for (const [id, list] of rows) {
        if (this.skipped(id)) continue;
        const row = known.get(id);
        this.place(id, row?.projectId || undefined, undefined, list, row !== undefined && row.state !== 'ended');
      }
      for (const r of this.opts.store.latestLimitSamples()) {
        this.noteWindow(r.kind, {
          usedPct: r.usedPct,
          ts: r.ts,
          ...(r.resetsAt === undefined ? {} : { resetsAt: r.resetsAt }),
        });
      }
    } catch (err) {
      this.opts.onError?.(err);
    }
  }

  /** Follows the tracker's summaries and the stored events; call before the tracker resumes. */
  follow(
    tracker: { subscribe(listener: (s: SessionSummary) => void): () => void },
    pipeline: { subscribe(listener: (p: Published) => void): () => void },
  ): () => void {
    const off = [tracker.subscribe((s) => this.onSummary(s)), pipeline.subscribe((p) => this.onEvent(p))];
    return () => {
      for (const f of off) f();
    };
  }

  /** Reads the thresholds again after the settings changed: changed ones are said again, removed ones close. */
  reload(): void {
    const before = JSON.stringify(this.thresholds);
    this.thresholds = this.readThresholds();
    if (JSON.stringify(this.thresholds) === before) return;
    this.emit(this.book.settle(this.thresholds));
    const now = this.opts.clock.now();
    for (const [id, s] of this.sessions) if (s.live) this.notice(id, now);
  }

  /** The engine's sweep: the settings once more, in case they changed some other way. */
  tick(): void {
    this.reload();
  }

  // --- PromptBrake --------------------------------------------------------------------------------

  /** Whether the next prompt in the session is stopped: a `stop` threshold used up, from the figures held. */
  check(sessionId: string, now: number): PromptVerdict {
    try {
      if (this.thresholds.length === 0 || this.skipped(sessionId)) return { block: false };
      const hit = this.entries(sessionId, undefined, now).find((e) => blocks(e.item));
      const th = hit && this.thresholds.find((x) => x.id === hit.item.thresholdId);
      if (!hit || !th) return { block: false };
      return { block: true, thresholdId: th.id, reason: budgetReason(th, hit.item, this.opts.lang?.() ?? 'en') };
    } catch (err) {
      // The brake never fails closed: an error lets the prompt go (docs/15 §1).
      this.opts.onError?.(err);
      return { block: false };
    }
  }

  // --- The routes ---------------------------------------------------------------------------------

  /** `GET /api/v1/budget`: the thresholds for a session (its project), a project, or the whole account. */
  status(q: BudgetQueryInput): BudgetStatus {
    const session = q.session !== undefined && !this.skipped(q.session) ? q.session : undefined;
    const status = budgetStatus(this.thresholds, this.figures(session, q.project, this.opts.clock.now()));
    const continued = this.continued(session, q.project);
    return continued > 0 ? { ...status, continued } : status;
  }

  /** The raises of the session asked, else of the project's sessions, else of every session. */
  private continued(session: string | undefined, project: string | undefined): number {
    if (session !== undefined) return this.raises.get(session) ?? 0;
    let n = 0;
    for (const [id, raises] of this.raises) {
      if (project === undefined || this.sessions.get(id)?.projectId === project) n += raises;
    }
    return n;
  }

  /**
   * "Continue this once": the session's limits rise by a fifth of the first limit. Taken only while a
   * stop threshold holds the session, and at most BUDGET_CONTINUE_MAX times in it (security finding G5
   * at the A13 gate: the agent holds the token too, so it cannot raise the limits ahead or without
   * end). One log line names the session, the threshold that stopped it and the new factor of the
   * limits, never a limit or an amount (decision 0026); the card shows how many raises were made.
   */
  continueOnce(sessionId: string): ContinueResult {
    if (this.skipped(sessionId) || !this.sessions.has(sessionId)) return { ok: false, why: 'session' };
    const before = this.raises.get(sessionId) ?? 0;
    if (before >= BUDGET_CONTINUE_MAX) return { ok: false, why: 'limit' };
    if (!this.status({ session: sessionId }).blocking) return { ok: false, why: 'not-stopped' };
    const raises = before + 1;
    const threshold = this.reachedThreshold(sessionId);
    this.raises.set(sessionId, raises);
    try {
      this.opts.log?.({
        level: 'info',
        msg: 'budget-continued',
        session: sessionId,
        ...(threshold === undefined ? {} : { setting: `budget.${threshold}` }),
        // limit × (1 + 0.2·n), written in tenths so it reads 1.2, 1.4, …
        value: (10 + 2 * raises) / 10,
      });
    } catch (err) {
      this.opts.onError?.(err);
    }
    return { ok: true, status: this.status({ session: sessionId }) };
  }

  /** The id of the threshold that stops the session now, else of the known one nearest its limit. */
  private reachedThreshold(sessionId: string): string | undefined {
    try {
      const known = this.entries(sessionId, undefined, this.opts.clock.now())
        .map((e) => e.item)
        .filter((i) => i.known);
      let nearest = known[0];
      for (const i of known) if (nearest === undefined || i.pct > nearest.pct) nearest = i;
      return (known.find((i) => blocks(i)) ?? nearest)?.thresholdId;
    } catch (err) {
      this.opts.onError?.(err);
      return undefined;
    }
  }

  // --- OuterAlerts (U-12) -------------------------------------------------------------------------

  list(): Alert[] {
    return this.book.list();
  }

  dismiss(id: string): AlertChange | undefined {
    return this.book.dismiss(id);
  }

  subscribe(listener: AlertListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // --- Keeping the figures ------------------------------------------------------------------------

  private readThresholds(): BudgetThreshold[] {
    try {
      return [...this.opts.settings().thresholds];
    } catch (err) {
      this.opts.onError?.(err);
      return this.thresholds;
    }
  }

  private skipped(sessionId: string): boolean {
    return this.opts.skip?.(sessionId) === true;
  }

  private onSummary(s: SessionSummary): void {
    if (this.skipped(s.id)) return;
    try {
      const live = s.state !== 'ended';
      // The tracker writes the session's rollups before it tells its listeners.
      this.place(s.id, s.projectId || undefined, totalTokens(s.usage), this.opts.store.usage(s.id), live);
      if (live) this.notice(s.id, this.opts.clock.now());
      else this.emit(this.book.sessionEnded(s.id));
    } catch (err) {
      this.opts.onError?.(err);
    }
  }

  private onEvent(p: Published): void {
    const e = p.event;
    if (p.outcome !== 'inserted' || e.kind !== 'usage.snapshot' || e.rateLimits.length === 0) return;
    if (this.skipped(e.sessionId)) return;
    try {
      for (const r of e.rateLimits) {
        this.noteWindow(r.kind, {
          usedPct: r.usedPct,
          ts: e.ts,
          ...(r.resetsAt === undefined ? {} : { resetsAt: r.resetsAt }),
        });
      }
      if (this.sessions.get(e.sessionId)?.live) this.notice(e.sessionId, this.opts.clock.now());
    } catch (err) {
      this.opts.onError?.(err);
    }
  }

  /** A newer reading of a window takes the place of the one held; an older one is left out. */
  private noteWindow(kind: string, r: { usedPct: number; resetsAt?: number; ts: number }): void {
    const last = this.windows.get(kind);
    if (last !== undefined && r.ts < last.ts) return;
    this.windows.set(kind, { ...r, period: windowPeriod(last, r) });
  }

  /** Puts a session's figures in place of what it added before, to its days and its project. */
  private place(
    id: string,
    projectId: string | undefined,
    tokens: number | undefined,
    rows: readonly UsageRollupRow[],
    live: boolean,
  ): void {
    const prev = this.sessions.get(id);
    if (prev) {
      for (const [day, micro] of prev.days) this.add(this.days, day, -micro);
      for (const [day, n] of prev.unpriced) this.add(this.unpricedDays, day, -n);
      if (prev.projectId !== undefined) this.add(this.projects, prev.projectId, -prev.rollupTokens);
    }
    const days = new Map<string, number>();
    const unpriced = new Map<string, number>();
    let rollupTokens = 0;
    for (const r of rows) {
      rollupTokens += totalTokens({ input: r.inputTokens, output: r.outputTokens, cacheWrite: r.cacheCreationTokens });
      // A model without a known price adds nothing it could be wrong about (docs/07 §5), and the day's
      // amount is then not known: a part of it is not a measurement of it (İ-05).
      if (r.costUsd !== undefined) days.set(r.day, (days.get(r.day) ?? 0) + Math.round(r.costUsd * MICRO));
      else unpriced.set(r.day, (unpriced.get(r.day) ?? 0) + 1);
    }
    for (const [day, micro] of days) this.add(this.days, day, micro);
    for (const [day, n] of unpriced) this.add(this.unpricedDays, day, n);
    if (projectId !== undefined) this.add(this.projects, projectId, rollupTokens);
    this.sessions.set(id, {
      projectId,
      tokens: tokens ?? prev?.tokens ?? rollupTokens,
      rollupTokens,
      days,
      unpriced,
      live,
    });
  }

  private add(into: Map<string, number>, key: string, n: number): void {
    const next = (into.get(key) ?? 0) + n;
    if (next === 0) into.delete(key);
    else into.set(key, next);
  }

  private figures(sessionId: string | undefined, projectId: string | undefined, now: number): BudgetFigures {
    const s = sessionId === undefined ? undefined : this.sessions.get(sessionId);
    const project = s?.projectId ?? projectId;
    const offsetMinutes = this.offset();
    const today = dayOf(now, offsetMinutes);
    return {
      ...(sessionId === undefined ? {} : { sessionId }),
      ...(project === undefined ? {} : { projectId: project }),
      ...(s === undefined ? {} : { sessionTokens: s.tokens }),
      // A day with an unpriced rollup has no known amount: not a number, which the threshold reads as unknown.
      dayCost: new Map([[today, this.unpricedDays.has(today) ? Number.NaN : (this.days.get(today) ?? 0) / MICRO]]),
      windows: this.windows,
      projectTokens: this.projects,
      raises: sessionId === undefined ? 0 : (this.raises.get(sessionId) ?? 0),
      now,
      offsetMinutes,
    };
  }

  private entries(sessionId: string | undefined, projectId: string | undefined, now: number): BudgetEntry[] {
    return budgetEntries(this.thresholds, this.figures(sessionId, projectId, now));
  }

  private offset(): number {
    try {
      const n = this.opts.tzOffsetMinutes?.() ?? 0;
      return Number.isFinite(n) ? n : 0;
    } catch {
      return 0;
    }
  }

  /** U-12 for the shares the session's figures newly reached. */
  private notice(sessionId: string, now: number): void {
    if (this.thresholds.length === 0) return;
    const at = { sessionId, projectId: this.sessions.get(sessionId)?.projectId ?? '', now };
    this.emit(this.book.update(this.thresholds, this.entries(sessionId, undefined, now), at));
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
