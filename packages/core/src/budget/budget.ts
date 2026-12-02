// The budget brake's arithmetic (docs/15 §3, decision 0031 item 10): what each threshold has used for
// one scope, its limit after the session's "continue this once" raises, whether a `stop` threshold
// stops the next prompt, the reason the prompt hook gives, and U-12, said once per threshold and
// scope at 80 % and once at 100 %. Pure: the figures, the time and the time zone offset are passed
// in, nothing here reads a clock, and nothing throws.

import { type AlertChange, RULE_LEVEL } from '../alerts/book.ts';
import type { Alert } from '../api/alerts.ts';
import {
  BUDGET_CONTINUE_RAISE,
  BUDGET_NOTIFY_PCTS,
  type BUDGET_WINDOWS,
  type BudgetItem,
  type BudgetKind,
  type BudgetStatus,
  type BudgetThreshold,
  GUARD_REASON_MAX,
} from '../api/guard.ts';
import { brand } from '../brand.ts';
import { RESET_DROP_PCT, RESET_SHIFT_MS } from '../forecast/forecast.ts';
import { type Lang, type MessageKey, t } from '../i18n/index.ts';
import { formatCount, formatUsd } from '../i18n/units.ts';
import { dayOf } from '../usage/usage.ts';

export type BudgetWindow = (typeof BUDGET_WINDOWS)[number];

/** A `windowPct` threshold that names no window reads the 5-hour one (the example in docs/15 §3). */
export const BUDGET_DEFAULT_WINDOW: BudgetWindow = 'five_hour';

/** The newest reading of one limit window, and which of its periods it belongs to. */
export interface BudgetWindowReading {
  usedPct: number;
  /** When the window resets; from then on the reading says nothing of the new window. */
  resetsAt?: number;
  /** Counts the window's periods: each reset starts a new one, a new scope for the notices. */
  period: number;
  /** When it was measured. */
  ts: number;
}

/** What the thresholds are measured against, for one session, one project or the whole account. */
export interface BudgetFigures {
  /** The session asked about: the scope of `sessionTokens` and whose raises apply. */
  sessionId?: string;
  /** The session's project, or the project asked about. */
  projectId?: string;
  /** The session's total tokens (docs/07 §4 rule 2); undefined when the session is not known. */
  sessionTokens?: number;
  /** List-price amount in US dollars per local calendar day `YYYY-MM-DD`, every session counted. */
  dayCost: ReadonlyMap<string, number>;
  /** The newest reading of each limit window, by kind; a window never seen is not there. */
  windows: ReadonlyMap<string, BudgetWindowReading>;
  /** Total tokens per project, all its sessions. */
  projectTokens: ReadonlyMap<string, number>;
  /** How many times "continue this once" was said in the session (0 without a session). */
  raises: number;
  now: number;
  /** Minutes east of UTC, which sets the local day. */
  offsetMinutes: number;
}

/** One threshold's item and the scope it counts in: one notice per share in each. */
export interface BudgetEntry {
  item: BudgetItem;
  scope: string;
}

/** The limit after `raises` "continue this once": each adds a fifth of the first limit. */
export function effectiveLimit(limit: number, raises: number): number {
  const n = Number.isSafeInteger(raises) && raises > 0 ? raises : 0;
  // Twelve significant digits: 2 000 000 × 1.6 is 3 200 000, not 3 200 000.0000000005.
  return Number((limit * (1 + BUDGET_CONTINUE_RAISE * n)).toPrecision(12));
}

/** `used` over `limit` in percent, rounded down as the share is shown (decision 0020). */
export function sharePct(used: number, limit: number): number {
  if (!(limit > 0) || !Number.isFinite(used) || used <= 0) return 0;
  const pct = Math.floor(Number(((used * 100) / limit).toPrecision(12)));
  return Number.isSafeInteger(pct) ? pct : Number.MAX_SAFE_INTEGER;
}

/** A `stop` threshold that is known and used up stops the next prompt. */
export const blocks = (item: BudgetItem): boolean => item.known && item.action === 'stop' && item.pct >= 100;

function entryOf(th: BudgetThreshold, f: BudgetFigures): BudgetEntry | undefined {
  const effective = effectiveLimit(th.limit, f.raises);
  const entry = (used: number | undefined, scope: string, where: Partial<BudgetItem> = {}): BudgetEntry => {
    const known = used !== undefined && Number.isFinite(used);
    const amount = known ? Math.max(0, used) : 0;
    return {
      item: {
        thresholdId: th.id,
        kind: th.kind,
        action: th.action,
        limit: th.limit,
        effectiveLimit: effective,
        used: amount,
        pct: known ? sharePct(amount, effective) : 0,
        ...where,
        known,
      },
      scope,
    };
  };
  switch (th.kind) {
    case 'sessionTokens':
      return f.sessionId === undefined
        ? entry(undefined, 'session:')
        : entry(f.sessionTokens, `session:${f.sessionId}`, { sessionId: f.sessionId });
    case 'dayCost': {
      const day = dayOf(f.now, f.offsetMinutes);
      return entry(f.dayCost.get(day) ?? 0, `day:${day}`, { day });
    }
    case 'windowPct': {
      const window = th.window ?? BUDGET_DEFAULT_WINDOW;
      const r = f.windows.get(window);
      // Never seen, or reset since its reading: nothing is known of the window now.
      const live = r !== undefined && (r.resetsAt === undefined || r.resetsAt > f.now);
      return entry(live ? r.usedPct : undefined, `window:${window}:${r?.period ?? 0}`);
    }
    case 'projectTokens': {
      // Another project's threshold says nothing about this one.
      if (th.projectId !== undefined && f.projectId !== undefined && th.projectId !== f.projectId) return undefined;
      const projectId = th.projectId ?? f.projectId;
      return projectId === undefined
        ? entry(undefined, 'project:')
        : entry(f.projectTokens.get(projectId) ?? 0, `project:${projectId}`, { projectId });
    }
  }
}

/**
 * Each threshold as it stands for the figures, in the settings' order. Every threshold has an item,
 * but one of `projectTokens` on another project than the one asked about. An item without a figure
 * (no session, no project, a window never seen or reset) is `known: false` and counts nothing.
 */
export function budgetEntries(thresholds: readonly BudgetThreshold[], f: BudgetFigures): BudgetEntry[] {
  const out: BudgetEntry[] = [];
  for (const th of thresholds) {
    const e = entryOf(th, f);
    if (e) out.push(e);
  }
  return out;
}

export function budgetStatus(thresholds: readonly BudgetThreshold[], f: BudgetFigures): BudgetStatus {
  const items = budgetEntries(thresholds, f).map((e) => e.item);
  return { items, blocking: items.some(blocks) };
}

// --- The prompt hook's reason ---------------------------------------------------------------------

const KIND_KEY: Record<Exclude<BudgetKind, 'windowPct'>, MessageKey> = {
  sessionTokens: 'budget.kind.sessionTokens',
  dayCost: 'budget.kind.dayCost',
  projectTokens: 'budget.kind.projectTokens',
};
const WINDOW_KEY: Record<BudgetWindow, MessageKey> = {
  five_hour: 'budget.window.fiveHour',
  seven_day: 'budget.window.week',
};

/**
 * What a threshold counts, as a phrase inside a sentence ("this session's tokens", "the 5-hour limit"):
 * the prompt hook's reason and U-12's sentence both name it so.
 */
export function budgetWhat(kind: BudgetKind, window: BudgetWindow | undefined, lang: Lang): string {
  return kind === 'windowPct' ? t(lang, WINDOW_KEY[window ?? BUDGET_DEFAULT_WINDOW]) : t(lang, KIND_KEY[kind]);
}

function amountText(kind: BudgetKind, n: number, lang: Lang): string {
  if (kind === 'dayCost') return formatUsd(n, lang);
  if (kind === 'windowPct') return t(lang, 'budget.pct', { n: Math.floor(n) });
  return formatCount(Math.round(n), lang);
}

/**
 * Why the prompt was stopped, in the engine's language: which threshold, how much against how much,
 * that the request did not reach the agent, and what the person can do. At most `GUARD_REASON_MAX`.
 */
export function budgetReason(th: BudgetThreshold, item: BudgetItem, lang: Lang): string {
  const text = t(lang, 'budget.block', {
    app: brand.name,
    what: budgetWhat(th.kind, th.window, lang),
    used: amountText(th.kind, item.used, lang),
    limit: amountText(th.kind, item.effectiveLimit, lang),
  });
  return text.length <= GUARD_REASON_MAX ? text : text.slice(0, GUARD_REASON_MAX);
}

// --- Limit windows --------------------------------------------------------------------------------

/**
 * The period a new reading of a window belongs to: the last one's, or the next after a reset, read
 * as the forecast reads one (docs/09 §5): the reset time passed, the share fell or the reset moved.
 */
export function windowPeriod(
  last: BudgetWindowReading | undefined,
  next: { usedPct: number; resetsAt?: number; ts: number },
): number {
  if (last === undefined) return 1;
  const reset =
    (last.resetsAt !== undefined && last.resetsAt <= next.ts) ||
    next.usedPct < last.usedPct - RESET_DROP_PCT ||
    (last.resetsAt !== undefined &&
      next.resetsAt !== undefined &&
      Math.abs(next.resetsAt - last.resetsAt) > RESET_SHIFT_MS);
  return reset ? last.period + 1 : last.period;
}

// --- U-12 -----------------------------------------------------------------------------------------

/** The highest notice share `pct` has reached, if any. */
export function reachedShare(pct: number): number | undefined {
  let reached: number | undefined;
  for (const share of BUDGET_NOTIFY_PCTS) if (pct >= share) reached = share;
  return reached;
}

/** What U-12 carries for its sentence: the threshold's kind, window and action, and the share said. */
const aboutOf = (th: BudgetThreshold, share: number): NonNullable<Alert['budget']> => ({
  kind: th.kind,
  action: th.action,
  share,
  ...(th.kind === 'windowPct' ? { window: th.window ?? BUDGET_DEFAULT_WINDOW } : {}),
});

/**
 * U-12's head, for the Workshop and the band: 80% used, reached, or reached on a stop threshold (the
 * one whose next request is stopped while the guard hook is on), each naming what the threshold
 * counts. An alert that does not say what it is about (from before it carried it) keeps the old sentence.
 */
export function budgetAlertHead(about: Alert['budget'], lang: Lang): string {
  if (!about) return t(lang, 'ui.alert.budget');
  const kind = budgetWhat(about.kind, about.window, lang);
  if (about.share < 100) return t(lang, 'ui.alert.budget.near', { kind });
  return t(lang, about.action === 'stop' ? 'ui.alert.budget.stop' : 'ui.alert.budget.full', { kind });
}

/** A threshold as it is set: a changed threshold is a new one, whose notices are said again. */
const signature = (th: BudgetThreshold): string =>
  JSON.stringify([th.id, th.kind, th.limit, th.action, th.projectId ?? '', th.window ?? '']);
/** Between a slot's threshold and its scope; JSON text never holds it bare. */
const SEP = '\u0000';
const signatureOf = (slot: string): string => slot.slice(0, slot.indexOf(SEP));

export interface BudgetNoticeAt {
  /** The session whose figures reached the share: the alert belongs to it. */
  sessionId: string;
  projectId: string;
  now: number;
}

/**
 * U-12 (docs/09 §8, decision 0031 item 10): for each threshold and scope (a session, a day, a
 * window's period, a project), one notice when it reaches 80 % and one when it reaches 100 %. A
 * share passed over (from 50 straight to 100) is not said apart. The alert belongs to the session
 * whose figures reached the share; the 100 % notice raises its open 80 % alert again, loud. An alert
 * stays until it is dismissed, its session ends or its threshold changes; what was said stays said.
 */
export class BudgetAlerts {
  /** Open alerts by slot: the threshold as set, and the scope. */
  private readonly open = new Map<string, Alert>();
  /** The highest share said per slot. */
  private readonly said = new Map<string, number>();
  private episode = 0;

  update(thresholds: readonly BudgetThreshold[], entries: readonly BudgetEntry[], at: BudgetNoticeAt): AlertChange[] {
    const byId = new Map(thresholds.map((th) => [th.id, th]));
    const changes: AlertChange[] = [];
    for (const { item, scope } of entries) {
      const th = byId.get(item.thresholdId);
      if (th === undefined || !item.known) continue;
      const share = reachedShare(item.pct);
      const slot = `${signature(th)}${SEP}${scope}`;
      if (share === undefined || share <= (this.said.get(slot) ?? 0)) continue;
      this.said.set(slot, share);
      const open = this.open.get(slot);
      if (open) {
        const again: Alert = { ...open, raisedAt: at.now, budget: aboutOf(th, share) };
        this.open.set(slot, again);
        changes.push({ type: 'raised', alert: again, notify: 'loud' });
        continue;
      }
      this.episode += 1;
      const alert: Alert = {
        id: `${at.sessionId}:U-12:${th.id}:${this.episode}`,
        rule: 'U-12',
        level: RULE_LEVEL['U-12'],
        projectId: at.projectId,
        sessionId: at.sessionId,
        since: at.now,
        raisedAt: at.now,
        count: 1,
        detail: th.id,
        budget: aboutOf(th, share),
      };
      this.open.set(slot, alert);
      changes.push({ type: 'raised', alert, notify: 'loud' });
    }
    return changes;
  }

  /** The session ended: its alerts close and what it said of its own tokens is forgotten. */
  sessionEnded(sessionId: string): AlertChange[] {
    const changes: AlertChange[] = [];
    for (const [slot, alert] of this.open) {
      if (alert.sessionId !== sessionId) continue;
      this.open.delete(slot);
      changes.push({ type: 'cleared', alert });
    }
    const own = `${SEP}session:${sessionId}`;
    for (const slot of [...this.said.keys()]) if (slot.endsWith(own)) this.said.delete(slot);
    return changes;
  }

  /** The thresholds were set again: a changed or removed threshold's alerts close and its notices are forgotten. */
  settle(thresholds: readonly BudgetThreshold[]): AlertChange[] {
    const kept = new Set(thresholds.map(signature));
    const stale = (slot: string) => !kept.has(signatureOf(slot));
    const changes: AlertChange[] = [];
    for (const [slot, alert] of this.open) {
      if (!stale(slot)) continue;
      this.open.delete(slot);
      changes.push({ type: 'cleared', alert });
    }
    for (const slot of [...this.said.keys()]) if (stale(slot)) this.said.delete(slot);
    return changes;
  }

  /** Closes an open alert by id; what it said stays said. */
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
