// Forecasts that come with the limit windows and with a session (docs/18 §3 `GET /limits` and
// `GET /sessions/:id/pace`, §5 `limits.updated`; docs/09 §5–6), and how well they held
// (`GET /projects/:id/accuracy`, docs/09 §9). The engine works them out; the interface rounds and
// words them (docs/09 §1). Times are epoch ms.
import { z } from 'zod';
import { FORECAST_REASONS } from '../forecast/forecast.ts';

const ms = z.number().int().nonnegative();
const count = z.number().int().nonnegative();
const Unknown = z.object({ ok: z.literal(false), reason: z.enum(FORECAST_REASONS) });

/** `forecastLimit` (docs/09 §5), or the reason there is no number. */
export const LimitForecastReport = z.union([
  Unknown,
  z.object({
    ok: z.literal(true),
    /** Percentage points per hour of wall time at the current pace. */
    pctPerHour: z.number().positive(),
    /** When 100% is reached at the current pace. */
    hitsAt: ms,
    /** From the faster quartile of the pace. */
    earliest: ms,
    /** From the slower quartile; absent when that quartile does not rise. */
    latest: ms.optional(),
    verdict: z.enum(['before-reset', 'after-reset', 'unknown-reset']),
    /** How much earlier than the reset the limit is hit; only with `before-reset`. */
    shortfallMs: ms.optional(),
    /** The basis: how many readings over how long a stretch. */
    samples: count,
    lookbackMs: ms,
    /** When it was worked out; it is worked out again at most every 30 seconds (docs/09 §1.5). */
    at: ms,
  }),
]);
export type LimitForecastReport = z.infer<typeof LimitForecastReport>;

/** Tokens per active minute over the last minutes (docs/09 §6), or why there is none. */
export const BurnReport = z.union([
  Unknown,
  z.object({
    ok: z.literal(true),
    /** Total tokens (input, output, cache writes) per active minute. */
    tokensPerMin: z.number().nonnegative(),
    /** Dollars per active hour; absent when a price is unknown. */
    usdPerHour: z.number().nonnegative().optional(),
    /** The basis: the active time and the requests looked at, and the stretch. */
    activeMs: ms,
    requests: count,
    windowMs: ms,
  }),
]);
export type BurnReport = z.infer<typeof BurnReport>;

/** `forecastContext` (docs/09 §6): turns left until the conversation is summarized. */
export const ContextForecastReport = z.union([
  Unknown,
  z.object({
    ok: z.literal(true),
    perTurnPct: z.number().positive(),
    turnsLeft: z.object({ low: count, mid: count, high: count.optional() }),
    /** The summarizing threshold was not known and 90% was assumed. */
    approximate: z.boolean(),
    samples: count,
  }),
]);
export type ContextForecastReport = z.infer<typeof ContextForecastReport>;

/** A session's pace and context forecast, for the fuel card. */
export const SessionPace = z.object({
  sessionId: z.string().min(1),
  burn: BurnReport,
  context: ContextForecastReport,
  /** When the engine worked this out. */
  at: ms,
});
export type SessionPace = z.infer<typeof SessionPace>;

const share = z.number().min(0).max(1);

/** `forecastAccuracy` (docs/09 §9): below five forecasts with an outcome, only how many there are. */
export const AccuracyReport = z.union([
  z.object({ ok: z.literal(false), settled: count }),
  z.object({
    ok: z.literal(true),
    settled: count,
    /** The median of |actual − mid| / actual; absent when every outcome was cut short by a reset. */
    medianError: z.number().nonnegative().optional(),
    /** The share whose actual value fell inside the range given. */
    inRange: share,
    /** Fewer than half fell inside: the ranges are too narrow. */
    tooNarrow: z.boolean(),
  }),
]);
export type AccuracyReport = z.infer<typeof AccuracyReport>;

/** How well the forecasts held, for the History page (docs/18 §3 `GET /projects/:id/accuracy`). */
export const ForecastAccuracy = z.object({
  projectId: z.string().min(1),
  /** The time each of the project's steps took against the time forecast for it. */
  steps: AccuracyReport,
  /** When a limit window filled against when it was forecast to: the account's, the same in every project. */
  limits: AccuracyReport,
  /** When the engine worked this out. */
  at: ms,
});
export type ForecastAccuracy = z.infer<typeof ForecastAccuracy>;
