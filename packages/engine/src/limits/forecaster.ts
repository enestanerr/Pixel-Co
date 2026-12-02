// Limit windows with their forecast (docs/09 §5; docs/18 §3 `GET /limits`, §5 `limits.updated`).
// A forecast is worked out again at most every 30 seconds, and a new one takes the place of the
// shown one only when the time left moved by a tenth or more (docs/09 §1.5): the number does not
// flicker as each reading comes in. The API and the stream share one forecaster, so both say
// the same. Each forecast worked out goes to the checks that measure how well they hold (§9).
import {
  type Clock,
  changedEnough,
  currentWindow,
  FORECAST_EVERY_MS,
  forecastLimit,
  type LimitForecastReport,
  type LimitWindow,
  lookbackFor,
  RESET_DROP_PCT,
  RESET_SHIFT_MS,
} from '@seyir/core';
import type { ForecastChecks } from '../accuracy/checks.ts';
import type { LimitSampleRow, Store } from '../store/store.ts';

/** More readings than this are thinned to the last one per time slot, so the fit stays cheap. */
export const MAX_FORECAST_POINTS = 240;

export interface LimitForecasterOptions {
  store: Store;
  clock: Clock;
  /** How long a forecast is kept before it is worked out again (30 s). */
  everyMs?: number;
  maxPoints?: number;
  /** Keeps the forecasts worked out, to measure how well they hold (docs/09 §9). */
  checks?: ForecastChecks;
}

interface Shown {
  forecast: LimitForecastReport;
  /** When it was last worked out. */
  at: number;
  /** The reading it was worked out from, to tell when the window reset. */
  usedPct: number;
  resetsAt: number | undefined;
}

/** A time in epoch ms as the API carries it: a whole number, never past the safe range. */
const epoch = (t: number): number =>
  Number.isFinite(t) ? Math.min(Math.max(0, Math.round(t)), Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER;

/** Keeps the last reading of each time slot when there are more than `max`; the newest stays. */
export function thinReadings<T extends { ts: number }>(
  rows: readonly T[],
  from: number,
  spanMs: number,
  max: number,
): T[] {
  if (rows.length <= max) return [...rows];
  const slot = spanMs / max;
  const kept: T[] = [];
  rows.forEach((r, i) => {
    const next = rows[i + 1];
    if (!next || Math.floor((next.ts - from) / slot) !== Math.floor((r.ts - from) / slot)) kept.push(r);
  });
  return kept;
}

/** Whether a new forecast says nearly what the shown one says. */
function steady(shown: LimitForecastReport, next: LimitForecastReport, now: number): boolean {
  if (!shown.ok || !next.ok) return !shown.ok && !next.ok && shown.reason === next.reason;
  return shown.verdict === next.verdict && !changedEnough(shown.hitsAt - now, next.hitsAt - now);
}

export class LimitForecaster {
  private readonly store: Store;
  private readonly clock: Clock;
  private readonly everyMs: number;
  private readonly maxPoints: number;
  private readonly checks: ForecastChecks | undefined;
  /** The forecast on screen per agent and window. */
  private readonly shown = new Map<string, Shown>();

  constructor(opts: LimitForecasterOptions) {
    this.store = opts.store;
    this.clock = opts.clock;
    this.everyMs = opts.everyMs ?? FORECAST_EVERY_MS;
    this.maxPoints = opts.maxPoints ?? MAX_FORECAST_POINTS;
    this.checks = opts.checks;
  }

  /** The newest reading of each window with its forecast. */
  windows(): LimitWindow[] {
    const now = this.clock.now();
    return this.store.latestLimitSamples().map((r) => ({
      kind: r.kind,
      usedPct: r.usedPct,
      ...(r.resetsAt === undefined ? {} : { resetsAt: r.resetsAt }),
      measuredAt: r.ts,
      agent: r.agent,
      ...(r.channel === undefined ? {} : { source: r.channel }),
      forecast: this.forecast(r, now),
    }));
  }

  private forecast(latest: LimitSampleRow, now: number): LimitForecastReport {
    const key = `${latest.agent}|${latest.kind}`;
    const kept = this.shown.get(key);
    const sameWindow =
      kept !== undefined &&
      latest.usedPct >= kept.usedPct - RESET_DROP_PCT &&
      !(
        kept.resetsAt !== undefined &&
        latest.resetsAt !== undefined &&
        Math.abs(latest.resetsAt - kept.resetsAt) > RESET_SHIFT_MS
      );
    if (kept && sameWindow && now >= kept.at && now - kept.at < this.everyMs) return kept.forecast;
    const next = this.work(latest, now);
    const forecast = kept && sameWindow && steady(kept.forecast, next, now) ? kept.forecast : next;
    this.shown.set(key, { forecast, at: now, usedPct: latest.usedPct, resetsAt: latest.resetsAt });
    this.checks?.limit(latest, forecast);
    return forecast;
  }

  private work(latest: LimitSampleRow, now: number): LimitForecastReport {
    // The window has reset since its last reading: nothing is known of the new one yet.
    if (latest.resetsAt !== undefined && latest.resetsAt <= now) return { ok: false, reason: 'no-data' };
    const lookbackMs = lookbackFor(latest.kind);
    const from = now - lookbackMs;
    const rows = currentWindow(this.store.limitSamples(latest.kind, from).filter((r) => r.agent === latest.agent));
    // A reading exists but none is recent: more work is needed, not a first measurement.
    if (rows.length === 0) return { ok: false, reason: 'too-few-samples' };
    const f = forecastLimit(thinReadings(rows, from, lookbackMs, this.maxPoints), now, latest.resetsAt, lookbackMs);
    if (!f.ok) return f;
    return {
      ok: true,
      pctPerHour: f.pctPerHour,
      hitsAt: epoch(f.hitsAt),
      earliest: epoch(f.earliest),
      ...(f.latest === undefined ? {} : { latest: epoch(f.latest) }),
      verdict: f.verdict,
      ...(f.shortfallMs === undefined ? {} : { shortfallMs: epoch(f.shortfallMs) }),
      samples: rows.length,
      lookbackMs,
      at: now,
    };
  }
}
