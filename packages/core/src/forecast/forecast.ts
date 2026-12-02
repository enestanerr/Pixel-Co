// Forecasts (docs/09). Pure functions over observed samples: the caller passes `now`, nothing here
// reads a clock or a file. Every estimate carries a range and its basis, or the reason it cannot
// be given: a confident wrong number is worse than "not enough data" (İ-05). Moved from
// reference/src/forecast.ts (A4.3) and extended with the display rules of docs/09 §1.

export const FORECAST_REASONS = [
  'no-data',
  'too-few-samples',
  'not-rising',
  'no-plan',
  'too-early',
  'already-done',
  /** The plan's step states are not followed (plan mode): its steps are listed, no time is given. */
  'untracked',
] as const;
export type ForecastReason = (typeof FORECAST_REASONS)[number];
export interface Unknown {
  ok: false;
  reason: ForecastReason;
}
const unknown = (reason: ForecastReason): Unknown => ({ ok: false, reason });

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// ---------------------------------------------------------------- active time

export interface Activity {
  ts: number;
}

/**
 * Wall time minus idle gaps (docs/09 §2): a gap longer than `idleMs` (waiting for the user, a
 * closed laptop) counts as `idleMs`, otherwise estimates would balloon overnight. The session
 * summary applies the finer rules (a running tool, waiting states); this is the plain form.
 */
export function activeMs(events: ReadonlyArray<Activity>, idleMs = 2 * MINUTE): number {
  let total = 0;
  for (let i = 1; i < events.length; i++) {
    const gap = (events[i]?.ts ?? 0) - (events[i - 1]?.ts ?? 0);
    if (gap > 0) total += Math.min(gap, idleMs);
  }
  return total;
}

// ---------------------------------------------------------------- statistics

/** Linear-interpolated quantile of an ascending list; NaN when empty. */
export function quantile(sorted: ReadonlyArray<number>, q: number): number {
  if (sorted.length === 0) return Number.NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const a = sorted[lo] ?? Number.NaN;
  const b = sorted[hi] ?? Number.NaN;
  return a + (b - a) * (pos - lo);
}

export interface Point {
  x: number;
  y: number;
}

/**
 * Theil–Sen slope: the median of all pairwise slopes. One burst (a huge file read, a compaction)
 * moves a least-squares line a lot and this estimate barely at all. The quartiles of the pairwise
 * slopes are a plain spread measure.
 */
export function theilSen(points: ReadonlyArray<Point>): { slope: number; low: number; high: number } | undefined {
  const slopes: number[] = [];
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const a = points[i];
      const b = points[j];
      if (!a || !b) continue;
      const dx = b.x - a.x;
      if (dx > 0) slopes.push((b.y - a.y) / dx);
    }
  }
  if (slopes.length === 0) return undefined;
  slopes.sort((a, b) => a - b);
  return { slope: quantile(slopes, 0.5), low: quantile(slopes, 0.25), high: quantile(slopes, 0.75) };
}

// ---------------------------------------------------------------- limit forecast

export interface LimitSample {
  ts: number;
  usedPct: number;
  /** When the window resets, epoch ms, if the agent said. */
  resetsAt?: number;
}

/** How far back the pace is read: the last 45 minutes, the last day for a weekly window. */
export function lookbackFor(kind: string): number {
  return kind.startsWith('seven_day') ? 24 * HOUR : 45 * MINUTE;
}

/** A fall of more than this many points means the window reset. */
export const RESET_DROP_PCT = 1;
/** A reset time that moves by more than this means a new window. */
export const RESET_SHIFT_MS = MINUTE;

/** The samples since the window last reset (docs/09 §5): older ones say nothing about this window. */
export function currentWindow<T extends LimitSample>(samples: ReadonlyArray<T>): T[] {
  let start = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    if (!a || !b) continue;
    const fell = b.usedPct < a.usedPct - RESET_DROP_PCT;
    const moved =
      a.resetsAt !== undefined && b.resetsAt !== undefined && Math.abs(b.resetsAt - a.resetsAt) > RESET_SHIFT_MS;
    if (fell || moved) start = i;
  }
  return samples.slice(start);
}

export type LimitVerdict = 'before-reset' | 'after-reset' | 'unknown-reset';

export type LimitForecast =
  | Unknown
  | {
      ok: true;
      usedPct: number;
      /** Percentage points per hour of wall time. */
      pctPerHour: number;
      /** When 100% is reached at the current pace. */
      hitsAt: number;
      /** From the faster quartile of the pairwise slopes. */
      earliest: number;
      /** From the slower quartile; absent when that quartile does not rise at all. */
      latest?: number;
      resetsAt?: number;
      /** `before-reset`: the limit runs out first. `after-reset`: the window resets first. */
      verdict: LimitVerdict;
      /** How much earlier than the reset the limit is hit (only for `before-reset`). */
      shortfallMs?: number;
      /** The basis: how many readings over how long a stretch. */
      samples: number;
      lookbackMs: number;
    };

/**
 * When a usage window reaches 100% (docs/09 §5). `samples` are the readings of one window,
 * oldest first, from its last reset on (`currentWindow`). Only the last `lookbackMs` count, so the
 * answer follows the current pace instead of the day's average.
 */
export function forecastLimit(
  samples: ReadonlyArray<LimitSample>,
  now: number,
  resetsAt?: number,
  lookbackMs = 45 * MINUTE,
): LimitForecast {
  const last = samples[samples.length - 1];
  if (!last) return unknown('no-data');
  const recent = samples.filter((s) => s.ts >= now - lookbackMs);
  if (recent.length < 3) return unknown('too-few-samples');
  const fit = theilSen(recent.map((s) => ({ x: s.ts, y: s.usedPct })));
  if (!fit || !(fit.slope > 0)) return unknown('not-rising');
  const remaining = Math.max(0, 100 - last.usedPct);
  const at = (slope: number) => last.ts + remaining / slope;
  const hitsAt = at(fit.slope);
  const base = {
    ok: true as const,
    usedPct: last.usedPct,
    pctPerHour: fit.slope * HOUR,
    hitsAt,
    earliest: at(Math.max(fit.high, fit.slope)),
    ...(fit.low > 0 ? { latest: at(fit.low) } : {}),
    samples: recent.length,
    lookbackMs,
  };
  if (resetsAt === undefined) return { ...base, verdict: 'unknown-reset' };
  return hitsAt < resetsAt
    ? { ...base, resetsAt, verdict: 'before-reset', shortfallMs: resetsAt - hitsAt }
    : { ...base, resetsAt, verdict: 'after-reset' };
}

// ---------------------------------------------------------------- burn rate

export interface UsageSample {
  ts: number;
  tokens: number;
}

/** Tokens per active minute over the trailing window; `undefined` when nothing was spent. */
export function burnRate(
  samples: ReadonlyArray<UsageSample>,
  now: number,
  windowMs = 10 * MINUTE,
  idleMs = 2 * MINUTE,
): number | undefined {
  const recent = samples.filter((s) => s.ts >= now - windowMs);
  if (recent.length < 2) return undefined;
  const tokens = recent.slice(1).reduce((sum, s) => sum + s.tokens, 0);
  const minutes = activeMs(recent, idleMs) / MINUTE;
  return minutes > 0 ? tokens / minutes : undefined;
}

// ---------------------------------------------------------------- project forecast

export interface StepRecord {
  id: string;
  weight: number;
  status: 'pending' | 'active' | 'done' | 'skipped' | 'blocked';
  /** Active working time spent on the step so far. */
  activeMs?: number;
  /** Tokens spent on the step so far (input + output + cache writes). */
  tokens?: number;
}

export interface Range {
  low: number;
  mid: number;
  high: number;
}

export type ProjectForecast =
  | Unknown
  | {
      ok: true;
      /** 0..1, by weight. The active step counts for the part already spent. */
      progress: number;
      doneSteps: number;
      totalSteps: number;
      /** Finished steps whose time was measured: the basis of the estimate. */
      measuredSteps: number;
      /** Active working time still needed, in ms. Not wall-clock time: waiting for the user is extra. */
      remainingActiveMs: Range;
      remainingTokens?: Range;
      /** `low` when fewer than five measured steps are finished. */
      confidence: 'low' | 'medium';
    };

function ratePerWeight(
  done: ReadonlyArray<StepRecord>,
  pick: (s: StepRecord) => number | undefined,
): Range | undefined {
  const rates = done
    .flatMap((s) => {
      const v = pick(s);
      return v !== undefined && v > 0 && s.weight > 0 ? [v / s.weight] : [];
    })
    .sort((a, b) => a - b);
  if (rates.length < 2) return undefined;
  return { low: quantile(rates, 0.25), mid: quantile(rates, 0.5), high: quantile(rates, 0.75) };
}

/**
 * Active time per unit of weight over the finished steps: the quartiles the project forecast
 * scales by the weight left (docs/09 §4). Undefined until two finished steps were measured.
 */
export function stepRate(steps: ReadonlyArray<StepRecord>): Range | undefined {
  return ratePerWeight(
    steps.filter((s) => s.status === 'done'),
    (s) => s.activeMs,
  );
}

const measured = (s: StepRecord): boolean => (s.activeMs ?? 0) > 0;

/**
 * Remaining work = remaining weight × the cost per unit of weight seen so far (docs/09 §4). The
 * median makes one runaway step harmless; the quartiles give the range shown to the user. Needs
 * two finished steps with a measured time, and says so otherwise.
 */
export function forecastProject(steps: ReadonlyArray<StepRecord>): ProjectForecast {
  const counted = steps.filter((s) => s.status !== 'skipped');
  if (counted.length === 0) return unknown('no-plan');
  const done = counted.filter((s) => s.status === 'done');
  const total = counted.reduce((sum, s) => sum + s.weight, 0);
  const doneWeight = done.reduce((sum, s) => sum + s.weight, 0);
  if (done.length === counted.length) return unknown('already-done');
  const time = stepRate(done);
  if (!time) return unknown('too-early');

  // The active step has already consumed part of its expected cost.
  const active = counted.filter((s) => s.status === 'active');
  const spentWeight = active.reduce((sum, s) => sum + Math.min(s.weight, (s.activeMs ?? 0) / time.mid), 0);
  const remainingWeight = Math.max(0, total - doneWeight - spentWeight);
  const scale = (r: Range): Range => ({
    low: r.low * remainingWeight,
    mid: r.mid * remainingWeight,
    high: r.high * remainingWeight,
  });
  const tokens = ratePerWeight(done, (s) => s.tokens);
  const measuredSteps = done.filter(measured).length;
  return {
    ok: true,
    progress: total > 0 ? (doneWeight + spentWeight) / total : 0,
    doneSteps: done.length,
    totalSteps: counted.length,
    measuredSteps,
    remainingActiveMs: scale(time),
    ...(tokens ? { remainingTokens: scale(tokens) } : {}),
    confidence: measuredSteps >= 5 ? 'medium' : 'low',
  };
}

/** Progress by weight without a time estimate (docs/09 §3.4), for plans whose steps have no times. */
export function planProgress(steps: ReadonlyArray<StepRecord>): number | undefined {
  const counted = steps.filter((s) => s.status !== 'skipped');
  const total = counted.reduce((sum, s) => sum + s.weight, 0);
  if (total <= 0) return undefined;
  return counted.filter((s) => s.status === 'done').reduce((sum, s) => sum + s.weight, 0) / total;
}

// ---------------------------------------------------------------- context

export type ContextForecast =
  | Unknown
  | {
      ok: true;
      /** Median growth of the context, in percentage points per turn. */
      perTurnPct: number;
      /** Turns left until the conversation is summarized. */
      turnsLeft: { low: number; mid: number; high?: number };
      /** The summarizing threshold was not known and 90% was assumed. */
      approximate: boolean;
      /** The basis: how many turn-to-turn changes were read. */
      samples: number;
    };

/** Summarizing is assumed to start here when the agent does not say. */
export const DEFAULT_COMPACT_PCT = 90;

/**
 * Turns until the conversation is summarized (docs/09 §6), from the context percentage at the end
 * of each main-conversation turn since the last summary, oldest first. Reads the last 8 changes.
 */
export function forecastContext(turnPcts: ReadonlyArray<number>, thresholdPct?: number): ContextForecast {
  const last = turnPcts[turnPcts.length - 1];
  if (last === undefined) return unknown('no-data');
  const recent = turnPcts.slice(-9);
  const steps: number[] = [];
  for (let i = 1; i < recent.length; i++) steps.push((recent[i] ?? 0) - (recent[i - 1] ?? 0));
  if (steps.length < 3) return unknown('too-few-samples');
  steps.sort((a, b) => a - b);
  const mid = quantile(steps, 0.5);
  if (!(mid > 0)) return unknown('not-rising');
  const threshold = thresholdPct ?? DEFAULT_COMPACT_PCT;
  const room = Math.max(0, threshold - last);
  const low = quantile(steps, 0.75);
  const high = quantile(steps, 0.25);
  return {
    ok: true,
    perTurnPct: mid,
    turnsLeft: {
      low: Math.floor(room / Math.max(low, mid)),
      mid: Math.round(room / mid),
      ...(high > 0 ? { high: Math.ceil(room / high) } : {}),
    },
    approximate: thresholdPct === undefined,
    samples: steps.length,
  };
}

// ---------------------------------------------------------------- display

/**
 * docs/09 §1.3: to the minute under 10 minutes, to 5 minutes under 2 hours, to the quarter hour
 * under a day, else to the hour (a week's window is said in days and hours).
 */
export function roundingStep(ms: number): number {
  return ms < 10 * MINUTE ? MINUTE : ms < 2 * HOUR ? 5 * MINUTE : ms < DAY ? 15 * MINUTE : HOUR;
}

export function roundDuration(ms: number, how: 'nearest' | 'down' | 'up' = 'nearest'): number {
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  const step = roundingStep(ms);
  const f = how === 'down' ? Math.floor : how === 'up' ? Math.ceil : Math.round;
  return f(ms / step) * step;
}

/** A shown range widens outwards: the low end is rounded down, the high end up. */
export function roundRange(r: Range): Range {
  return { low: roundDuration(r.low, 'down'), mid: roundDuration(r.mid), high: roundDuration(r.high, 'up') };
}

/** A forecast is worked out again at most this often (docs/09 §1.5). */
export const FORECAST_EVERY_MS = 30_000;
/** …and the shown value moves only when the new one differs by at least this share. */
export const FORECAST_MIN_CHANGE = 0.1;

/** Whether a new value should replace the shown one; small changes would only make it flicker. */
export function changedEnough(shown: number | undefined, next: number): boolean {
  if (shown === undefined) return true;
  if (shown === 0) return next !== 0;
  return Math.abs(next - shown) / Math.abs(shown) >= FORECAST_MIN_CHANGE;
}

/** Two answers without a number say the same when they give the same reason. */
export function sameReason(shown: Unknown | { ok: true }, next: Unknown | { ok: true }): boolean {
  return !shown.ok && !next.ok && shown.reason === next.reason;
}

/**
 * Whether a project forecast worked out again says nearly what the shown one says: the same steps
 * done, the same confidence, and a middle that moved by less than a tenth (docs/09 §1.5).
 */
export function steadyProject(shown: ProjectForecast, next: ProjectForecast): boolean {
  if (!shown.ok || !next.ok) return sameReason(shown, next);
  return (
    shown.doneSteps === next.doneSteps &&
    shown.totalSteps === next.totalSteps &&
    shown.confidence === next.confidence &&
    !changedEnough(shown.remainingActiveMs.mid, next.remainingActiveMs.mid)
  );
}

/** The same for the turns left until the summary. */
export function steadyContext(shown: ContextForecast, next: ContextForecast): boolean {
  if (!shown.ok || !next.ok) return sameReason(shown, next);
  return shown.approximate === next.approximate && !changedEnough(shown.turnsLeft.mid, next.turnsLeft.mid);
}
