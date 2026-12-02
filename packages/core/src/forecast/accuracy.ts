// How well the forecasts held (docs/09 §9). Each forecast is kept with the moment it was made;
// once the step is done or the window fills, what came true is set beside it. Pure: the engine
// keeps the checks and passes them in.
import { quantile } from './forecast.ts';

/** Below this many forecasts with an outcome no share is given: a few cases say nothing (İ-05). */
export const MIN_SETTLED = 5;

export interface ForecastCheck {
  /** The range given, as durations from the moment the forecast was made (ms). */
  low: number;
  mid: number;
  /** Absent when the slow end gave no number (a limit whose slower pace does not rise). */
  high?: number;
  /** The duration that came true; absent while it is not known. */
  actual?: number;
  /** The window reset before it filled: `actual` is the time to the reset, the true value lies beyond. */
  censored?: boolean;
}

export type Accuracy =
  | { ok: false; settled: number }
  | {
      ok: true;
      /** Forecasts whose outcome is known. */
      settled: number;
      /** The median of |actual − mid| / actual; absent when every outcome was cut short by a reset. */
      medianError?: number;
      /** The share whose actual value fell inside the range given. */
      inRange: number;
      /** Fewer than half fell inside: the ranges are too narrow (docs/09 §9). */
      tooNarrow: boolean;
    };

type Settled = ForecastCheck & { actual: number };

/**
 * Whether what came true lies in the range. A check cut short by a reset counts as inside when the
 * range reaches past the reset: the window lasted at least that long, as the range allowed.
 */
export function withinRange(c: Settled): boolean {
  if (c.censored) return c.high === undefined || c.high > c.actual;
  return c.low <= c.actual && (c.high === undefined || c.actual <= c.high);
}

/** The deviation and the in-range share over the checks with an outcome; nothing below five. */
export function forecastAccuracy(checks: ReadonlyArray<ForecastCheck>): Accuracy {
  const settled = checks.filter((c): c is Settled => c.actual !== undefined && c.actual > 0);
  if (settled.length < MIN_SETTLED) return { ok: false, settled: settled.length };
  const inRange = settled.filter(withinRange).length / settled.length;
  const errors = settled
    .filter((c) => !c.censored)
    .map((c) => Math.abs(c.actual - c.mid) / c.actual)
    .sort((a, b) => a - b);
  return {
    ok: true,
    settled: settled.length,
    ...(errors.length > 0 ? { medianError: quantile(errors, 0.5) } : {}),
    inRange,
    tooNarrow: inRange < 0.5,
  };
}
