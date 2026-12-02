// The alert rules (docs/09 §8). `SessionAlerts` keeps one session's: U-01…U-03 and U-06…U-11.
// `ProjectAlerts` keeps U-05, the plan against the limit, which belongs to the project.
// `AccountAlerts` keeps U-04, the usage limit, which belongs to the account and shows in every
// project, open until its window resets. Condition rules stay open while their condition holds
// and close when it ends; event rules (risky command, sensitive file) open on the event and stay
// until dismissed or the session ends. A dismissed condition stays quiet until its condition ends.
// Time is always passed in.
import type { Alert, AlertLevel, AlertNotify, AlertRule } from '../api/alerts.ts';
import type { GuardRule } from '../api/guard.ts';
import type { LimitWindow } from '../api/schemas.ts';
import type { ClassifyOptions } from '../classify/classify.ts';
import type { SeyirEvent } from '../events/schema.ts';
import { type ProjectForecast, RESET_DROP_PCT, RESET_SHIFT_MS } from '../forecast/forecast.ts';
import type { StuckSignal } from '../forecast/stuck.ts';
import { type GuardPolicy, guardSubject, guardVerdict } from '../guard/decide.ts';
import { type GuardContext, type GuardHit, matchCommand, matchWrite } from '../guard/match.ts';
import type { MessageKey } from '../i18n/index.ts';
import { isShell, messageKey } from '../narrator/narrate.ts';
import { baseName } from '../narrator/roles.ts';
import { isSensitivePath } from '../redact/redact.ts';
import type { SessionSummary } from '../session/schema.ts';

export const RULE_LEVEL: Readonly<Record<AlertRule, AlertLevel>> = {
  'U-01': 'urgent',
  'U-02': 'attention',
  'U-03': 'urgent',
  /** Urgent from `LIMIT_URGENT_PCT` on. */
  'U-04': 'attention',
  'U-05': 'attention',
  'U-06': 'info',
  'U-07': 'attention',
  'U-08': 'attention',
  'U-09': 'info',
  'U-10': 'info',
  'U-11': 'info',
  /** The budget brake (A11, docs/15 §3); raised at 80 % and 100 % of a threshold. */
  'U-12': 'attention',
};

/** U-02 speaks only after a turn longer than this. */
export const LONG_TURN_MS = 60_000;
/** U-01 is repeated, silently, this often while the wait lasts. */
export const PERMISSION_REPEAT_MS = 5 * 60_000;
// Every share threshold holds on reaching it, as the shown share reads (decision 0020).
/** U-04 opens when a window is this full… */
export const LIMIT_NEAR_PCT = 80;
/** …or when it runs out before it resets, within this time… */
export const LIMIT_SOON_MS = 30 * 60_000;
/** …and turns urgent at this share. */
export const LIMIT_URGENT_PCT = 95;
/** U-06 opens when the context is this full. */
export const CONTEXT_FULL_PCT = 85;

export type AlertChange = { type: 'raised'; alert: Alert; notify: AlertNotify } | { type: 'cleared'; alert: Alert };

/**
 * The safety belt as U-08 reads it (decision 0031 item 2): the levels (defaults when absent), the
 * allowances of the session, and what the engine knows of the project (its root, the home folder).
 */
export interface AlertGuard extends GuardPolicy {
  context?: GuardContext;
}

/** What a session's rules read besides its summary. */
export interface AlertContext {
  /** The signs of being stuck that hold now (U-07). */
  stuck?: readonly StuckSignal[];
}

type LiveChannel = NonNullable<Alert['channel']>;
const CHANNELS: readonly LiveChannel[] = ['hook', 'otel', 'statusline', 'mod', 'mcp'];

interface Fact {
  ts: number;
  detail?: string;
  subject?: MessageKey;
  /** U-08: the rule the call matched; `detail` is then its filtered target. */
  guardRule?: GuardRule;
  /** U-08: the target was cut; no allowance holds for it. */
  clipped?: true;
}

/** A window that has not reset since its reading. */
const current = (w: LimitWindow, now: number): boolean => w.resetsAt === undefined || w.resetsAt > now;

const limitOf = (w: LimitWindow): NonNullable<Alert['limit']> => ({
  kind: w.kind,
  usedPct: w.usedPct,
  ...(w.forecast.ok ? { hitsAt: w.forecast.hitsAt } : {}),
  ...(w.resetsAt === undefined ? {} : { resetsAt: w.resetsAt }),
});

/** One alert per sign and target: the same command failing again is not a new reason. */
const stuckSlot = (x: StuckSignal): string =>
  x.kind === 'silent' ? 'U-07|silent' : `U-07|${x.kind}|${x.agentId ?? ''}|${x.target}`;

/** One session's alerts: what is open, what was dismissed, and the facts events left behind. */
export class SessionAlerts {
  /** Open alerts by slot: the rule, or the rule and what it is about (U-07). */
  private readonly open = new Map<string, Alert>();
  /** Conditions dismissed in their current episode, by slot. */
  private readonly dismissed = new Set<string>();
  /** Slots that speak at most once per session (U-09, each sign of U-07). */
  private readonly spent = new Set<string>();
  private readonly episodes = new Map<AlertRule, number>();
  private readonly connected = new Set<LiveChannel>();
  private readonly notifiedAt = new Map<string, number>();
  private risky: Fact[] = [];
  private sensitive: Fact[] = [];
  private turnStartedAt: number | undefined;
  private ended = false;

  readonly sessionId: string;

  constructor(sessionId: string) {
    this.sessionId = sessionId;
  }

  /**
   * Notes what an event leaves for the next summary: when the turn began, risky commands,
   * sensitive files. `task` looks a project task up so `npm run nuke` is judged by what it runs.
   * U-08 follows the safety belt's levels (decision 0031 item 2): a rule at `off` raises nothing,
   * E-06…E-09 raise it like E-01…E-05, and an allowance keeps it quiet for that session and target.
   */
  noteEvent(e: SeyirEvent, task?: ClassifyOptions['task'], guard: AlertGuard = {}): void {
    if (e.kind === 'prompt.submitted') {
      this.turnStartedAt = e.ts;
      return;
    }
    if (e.kind !== 'tool.started') return;
    const ctx: GuardContext = { ...guard.context, ...(task ? { task } : {}) };
    const writes = (e.category === 'edit' || e.category === 'create') && e.paths[0] !== undefined;
    const found: GuardHit[] = isShell(e)
      ? matchCommand(e.target ?? '', ctx)
      : writes
        ? matchWrite(e.paths[0] ?? '', ctx)
        : [];
    const v = guardVerdict(found, guard);
    if (v) {
      const said = v.match.key === undefined ? undefined : messageKey(`narrator.${v.match.key}`);
      this.risky.push({
        ts: e.ts,
        subject: said !== undefined && !(v.match.rule === 'E-01' && v.match.heavy) ? said : guardSubject(v.match),
        detail: v.match.target,
        guardRule: v.match.rule,
        ...(v.match.clipped ? { clipped: true as const } : {}),
      });
    }
    const path = e.paths.find(isSensitivePath);
    if (path !== undefined) this.sensitive.push({ ts: e.ts, detail: baseName(path).slice(0, 300) });
  }

  /** Remembers when the current turn began, from events seen before this run (no alerts). */
  recall(events: readonly SeyirEvent[]): void {
    for (const e of events) {
      if (e.kind === 'prompt.submitted' && (this.turnStartedAt === undefined || e.ts > this.turnStartedAt)) {
        this.turnStartedAt = e.ts;
      }
    }
  }

  /** Brings the alerts in line with the latest summary, the facts noted since the last one and the context. */
  update(s: SessionSummary, now: number, ctx: AlertContext = {}): AlertChange[] {
    const changes: AlertChange[] = [];
    if (s.state === 'ended') {
      for (const alert of this.open.values()) changes.push({ type: 'cleared', alert });
      this.open.clear();
      this.dismissed.clear();
      this.risky = [];
      this.sensitive = [];
      this.ended = true;
      return changes;
    }
    this.ended = false;
    for (const c of CHANNELS) if (s.connection[c]) this.connected.add(c);

    const close = (slot: string): void => {
      this.dismissed.delete(slot);
      const open = this.open.get(slot);
      if (open) {
        this.open.delete(slot);
        changes.push({ type: 'cleared', alert: open });
      }
    };
    const condition = (rule: AlertRule, holds: boolean, since: number, extra: Partial<Alert> = {}): void => {
      if (!holds) {
        close(rule);
        return;
      }
      if (!this.open.has(rule) && !this.dismissed.has(rule)) changes.push(this.raise(rule, rule, s, since, now, extra));
    };

    const waitStart = s.waitingSince ?? now;
    condition('U-01', s.state === 'waiting-permission', waitStart);
    const longTurn = this.turnStartedAt !== undefined && waitStart - this.turnStartedAt > LONG_TURN_MS;
    condition('U-02', s.state === 'waiting-user' && longTurn, waitStart);
    condition('U-03', s.state === 'failed', s.lastFailure?.ts ?? now);
    condition('U-10', s.state === 'silent', s.lastEventAt);
    // A channel that delivered before went quiet while the agent works and another still talks.
    const working = s.state === 'working' || s.state === 'background' || s.state === 'compacting';
    const others = CHANNELS.some((c) => c !== 'hook' && s.connection[c]);
    condition('U-11', working && this.connected.has('hook') && !s.connection.hook && others, now, {
      channel: 'hook',
    });

    // U-06: the context fills up; it closes when a summary makes room.
    const pct = s.context?.pct;
    condition('U-06', pct !== undefined && pct >= CONTEXT_FULL_PCT, now, pct === undefined ? {} : { contextPct: pct });

    this.stuck(s, now, ctx.stuck ?? [], changes);

    // Risky commands: every new one is a reason to look again.
    const risky = this.risky;
    this.risky = [];
    const lastRisky = risky[risky.length - 1];
    if (lastRisky) {
      const what = {
        ...(lastRisky.subject ? { subject: lastRisky.subject } : {}),
        ...(lastRisky.detail ? { detail: lastRisky.detail } : {}),
        ...(lastRisky.guardRule ? { guardRule: lastRisky.guardRule } : {}),
        ...(lastRisky.clipped ? { guardClipped: true as const } : {}),
      };
      const open = this.open.get('U-08');
      if (open) {
        const { subject: _s, detail: _d, guardRule: _g, guardClipped: _c, ...rest } = open;
        const next: Alert = { ...rest, ...what, count: open.count + risky.length, raisedAt: now };
        this.open.set('U-08', next);
        this.notifiedAt.set('U-08', now);
        changes.push({ type: 'raised', alert: next, notify: 'loud' });
      } else {
        changes.push(this.raise('U-08', 'U-08', s, risky[0]?.ts ?? now, now, { ...what, count: risky.length }));
      }
    }

    // Sensitive files: said once per session; later ones only update the count.
    const sensitive = this.sensitive;
    this.sensitive = [];
    const lastFile = sensitive[sensitive.length - 1];
    if (lastFile) {
      const open = this.open.get('U-09');
      if (open) {
        const next: Alert = {
          ...open,
          count: open.count + sensitive.length,
          ...(lastFile.detail ? { detail: lastFile.detail } : {}),
        };
        this.open.set('U-09', next);
        changes.push({ type: 'raised', alert: next, notify: 'none' });
      } else if (!this.spent.has('U-09')) {
        this.spent.add('U-09');
        changes.push(
          this.raise('U-09', 'U-09', s, sensitive[0]?.ts ?? now, now, {
            count: sensitive.length,
            ...(lastFile.detail ? { detail: lastFile.detail } : {}),
          }),
        );
      }
    }
    return changes;
  }

  /** U-07: one alert per sign that holds, said once per session; silence has its own (U-10). */
  private stuck(s: SessionSummary, now: number, signs: readonly StuckSignal[], changes: AlertChange[]): void {
    const holding = new Map<string, StuckSignal>();
    for (const x of signs) if (x.kind !== 'silent') holding.set(stuckSlot(x), x);
    for (const [slot, alert] of this.open) {
      if (alert.rule !== 'U-07' || holding.has(slot)) continue;
      this.open.delete(slot);
      changes.push({ type: 'cleared', alert });
    }
    for (const slot of this.dismissed) if (slot.startsWith('U-07|') && !holding.has(slot)) this.dismissed.delete(slot);
    for (const [slot, x] of holding) {
      if (x.kind === 'silent' || this.open.has(slot) || this.dismissed.has(slot) || this.spent.has(slot)) continue;
      this.spent.add(slot);
      const times = x.kind === 'test-loop' ? x.cycles : x.count;
      const detail = (x.kind === 'edit-loop' ? baseName(x.target) : x.target).slice(0, 300);
      changes.push(this.raise('U-07', slot, s, x.since, now, { stuck: { kind: x.kind, times }, detail }));
    }
  }

  /** Repeats a permission wait every five minutes, without sound. */
  tick(now: number): AlertChange[] {
    const wait = this.open.get('U-01');
    if (!wait || this.ended) return [];
    const last = this.notifiedAt.get('U-01') ?? wait.raisedAt;
    if (now - last < PERMISSION_REPEAT_MS) return [];
    this.notifiedAt.set('U-01', now);
    return [{ type: 'raised', alert: wait, notify: 'silent' }];
  }

  /** Closes an open alert by id. A dismissed condition stays quiet until it ends. */
  dismiss(id: string): AlertChange | undefined {
    for (const [slot, alert] of this.open) {
      if (alert.id !== id) continue;
      this.open.delete(slot);
      if (alert.rule !== 'U-08' && alert.rule !== 'U-09') this.dismissed.add(slot);
      return { type: 'cleared', alert };
    }
    return undefined;
  }

  list(): Alert[] {
    return [...this.open.values()];
  }

  get isEnded(): boolean {
    return this.ended;
  }

  private raise(
    rule: AlertRule,
    slot: string,
    s: SessionSummary,
    since: number,
    now: number,
    extra: Partial<Alert>,
  ): AlertChange {
    const episode = (this.episodes.get(rule) ?? 0) + 1;
    this.episodes.set(rule, episode);
    const alert: Alert = {
      id: `${this.sessionId}:${rule}:${episode}`,
      rule,
      level: RULE_LEVEL[rule],
      projectId: s.projectId,
      sessionId: this.sessionId,
      since: Math.min(since, now),
      raisedAt: now,
      count: 1,
      ...extra,
    };
    this.open.set(slot, alert);
    this.notifiedAt.set(slot, now);
    return { type: 'raised', alert, notify: 'loud' };
  }
}

/**
 * The window the project's remaining work outlasts at its forecast's middle: one that runs out
 * before it resets, the earliest when several do.
 */
function clashOf(project: ProjectForecast | undefined, limits: readonly LimitWindow[], now: number) {
  if (!project?.ok) return undefined;
  let first: LimitWindow | undefined;
  let firstAt = Number.POSITIVE_INFINITY;
  for (const w of limits) {
    if (!current(w, now) || !w.forecast.ok || w.forecast.verdict !== 'before-reset') continue;
    const hitsAt = w.forecast.hitsAt;
    if (now + project.remainingActiveMs.mid > hitsAt && hitsAt < firstAt) {
      first = w;
      firstAt = hitsAt;
    }
  }
  return first;
}

/**
 * U-05: the project's remaining work may not fit before a limit window runs out (docs/09 §8). The
 * plan is the project's, not one session's: one alert per project, said once per window; it
 * closes when the forecasts no longer clash or the project's last session ends.
 */
export class ProjectAlerts {
  private open: Alert | undefined;
  private dismissed = false;
  /** Windows the alert was said for: agent, kind and reset time. */
  private readonly spent = new Set<string>();
  private episode = 0;

  readonly projectId: string;

  constructor(projectId: string) {
    this.projectId = projectId;
  }

  /** `sessionId` is where the alert leads: the session whose update raised it. */
  update(
    project: ProjectForecast | undefined,
    limits: readonly LimitWindow[],
    sessionId: string,
    now: number,
  ): AlertChange[] {
    const clash = clashOf(project, limits, now);
    if (!clash) {
      this.dismissed = false;
      const open = this.open;
      this.open = undefined;
      return open ? [{ type: 'cleared', alert: open }] : [];
    }
    const once = `${clash.agent}|${clash.kind}|${clash.resetsAt ?? ''}`;
    if (this.open || this.dismissed || this.spent.has(once)) return [];
    this.spent.add(once);
    this.episode += 1;
    const alert: Alert = {
      id: `project:${this.projectId}:U-05:${this.episode}`,
      rule: 'U-05',
      level: RULE_LEVEL['U-05'],
      projectId: this.projectId,
      sessionId,
      since: now,
      raisedAt: now,
      count: 1,
      limit: limitOf(clash),
    };
    this.open = alert;
    return [{ type: 'raised', alert, notify: 'loud' }];
  }

  /** Closes the open alert by id; it stays quiet until the forecasts no longer clash. */
  dismiss(id: string): AlertChange | undefined {
    const open = this.open;
    if (!open || open.id !== id) return undefined;
    this.open = undefined;
    this.dismissed = true;
    return { type: 'cleared', alert: open };
  }

  list(): Alert[] {
    return this.open ? [this.open] : [];
  }
}

/**
 * U-04: a usage window is nearly full, or runs out before it resets within half an hour (docs/09
 * §8). The limit is the account's: one alert per window, shown in every project, said once per
 * threshold in a window (nearly full, then urgent at 95%), dismissed or not. It stays open until
 * the window resets, even when the pace drops (decision 0019 item 26, decision 0020).
 */
export class AccountAlerts {
  private readonly open = new Map<string, Alert>();
  /** Per window: its last reading, to tell a reset, and the highest level said since the reset. */
  private readonly seen = new Map<string, { usedPct: number; resetsAt?: number; said?: AlertLevel }>();
  private readonly episodes = new Map<string, number>();

  update(windows: readonly LimitWindow[], now: number): AlertChange[] {
    const changes: AlertChange[] = [];
    for (const w of windows) {
      const slot = `${w.agent}|${w.kind}`;
      const last = this.seen.get(slot);
      // A reset, read as the forecast reads it (docs/09 §5): the reset time passed, the share fell
      // or the reset time moved. What was open closes; what was said is forgotten.
      const reset =
        !current(w, now) ||
        (last !== undefined &&
          (w.usedPct < last.usedPct - RESET_DROP_PCT ||
            (last.resetsAt !== undefined &&
              w.resetsAt !== undefined &&
              Math.abs(w.resetsAt - last.resetsAt) > RESET_SHIFT_MS)));
      const open = this.open.get(slot);
      if (reset && open) {
        this.open.delete(slot);
        changes.push({ type: 'cleared', alert: open });
      }
      const said = reset ? undefined : last?.said;
      const seen: { usedPct: number; resetsAt?: number; said?: AlertLevel } = {
        usedPct: w.usedPct,
        ...(w.resetsAt === undefined ? {} : { resetsAt: w.resetsAt }),
        ...(said ? { said } : {}),
      };
      this.seen.set(slot, seen);
      const soon = w.forecast.ok && w.forecast.verdict === 'before-reset' && w.forecast.hitsAt - now < LIMIT_SOON_MS;
      if (!current(w, now) || !(w.usedPct >= LIMIT_NEAR_PCT || soon)) continue;
      const level: AlertLevel = w.usedPct >= LIMIT_URGENT_PCT ? 'urgent' : 'attention';
      const still = reset ? undefined : open;
      if (still) {
        if (level === 'urgent' && still.level !== 'urgent') {
          // The next threshold: said again, loud.
          const next: Alert = { ...still, level, raisedAt: now, limit: limitOf(w) };
          this.open.set(slot, next);
          seen.said = 'urgent';
          changes.push({ type: 'raised', alert: next, notify: 'loud' });
        }
        continue;
      }
      // Closed by the person: attention comes back only as urgent, urgent not before the reset.
      if (said === 'urgent' || (said === 'attention' && level === 'attention')) continue;
      seen.said = level;
      const episode = (this.episodes.get(slot) ?? 0) + 1;
      this.episodes.set(slot, episode);
      const alert: Alert = {
        id: `account:U-04:${w.agent}:${w.kind}:${episode}`,
        rule: 'U-04',
        level,
        projectId: '',
        sessionId: '',
        account: true,
        since: now,
        raisedAt: now,
        count: 1,
        limit: limitOf(w),
      };
      this.open.set(slot, alert);
      changes.push({ type: 'raised', alert, notify: 'loud' });
    }
    return changes;
  }

  /** Closes an open alert by id; what it said stays said, so it is quiet until urgent or the reset. */
  dismiss(id: string): AlertChange | undefined {
    for (const [slot, alert] of this.open) {
      if (alert.id !== id) continue;
      this.open.delete(slot);
      return { type: 'cleared', alert };
    }
    return undefined;
  }

  list(): Alert[] {
    return [...this.open.values()];
  }
}
