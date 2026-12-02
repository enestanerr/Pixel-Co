// A session's pace and context forecast (docs/09 §6), for the fuel card. Pure: the caller passes
// `now` and the prices.
import type { SeyirEvent } from '../events/index.ts';
import {
  type ContextForecast,
  changedEnough,
  forecastContext,
  sameReason,
  type Unknown,
} from '../forecast/forecast.ts';
import { noPricing } from '../usage/price.ts';
import { contextByTurn, countedRequests, totalTokens, usageTotals } from '../usage/usage.ts';
import { orderEvents, type ReduceOptions, sessionActivity } from './reduce.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** The pace is read over the last ten minutes of wall time (docs/09 §6). */
export const PACE_WINDOW_MS = 10 * MINUTE;

export type Burn =
  | Unknown
  | {
      ok: true;
      /** Total tokens (input, output, cache writes) per active minute. */
      tokensPerMin: number;
      /** Dollars per active hour; absent when a price is unknown. */
      usdPerHour?: number;
      /** Active time inside the window, and the requests in it. */
      activeMs: number;
      requests: number;
      windowMs: number;
    };

/**
 * Tokens per active minute over the last ten minutes, by the "total tokens" definition (docs/07
 * §4): the requests of the window over the active time in it (docs/09 §2), so waiting for the
 * person does not thin the pace. No request ever: `no-data`; none in the window: `not-rising`.
 */
export function sessionBurn(events: readonly SeyirEvent[], now: number, opts: ReduceOptions = {}): Burn {
  const { channel, requests } = countedRequests(events);
  if (channel === 'none') return { ok: false, reason: 'no-data' };
  const from = now - PACE_WINDOW_MS;
  const recent = requests.filter((r) => r.ts > from && r.ts <= now);
  const activeMs = sessionActivity(events, now, opts).spans.reduce(
    (sum, [start, end]) => sum + Math.max(0, Math.min(end, now) - Math.max(start, from)),
    0,
  );
  if (recent.length === 0 || activeMs <= 0) return { ok: false, reason: 'not-rising' };
  const spent = usageTotals(recent, opts.pricing ?? noPricing);
  return {
    ok: true,
    tokensPerMin: totalTokens(spent) / (activeMs / MINUTE),
    ...(spent.costUsd === undefined ? {} : { usdPerHour: spent.costUsd / (activeMs / HOUR) }),
    activeMs,
    requests: recent.length,
    windowMs: PACE_WINDOW_MS,
  };
}

/**
 * Whether a pace worked out again says nearly what the shown one says: priced the same way and
 * moved by less than a tenth (docs/09 §1.5), so the number does not flicker.
 */
export function steadyBurn(shown: Burn, next: Burn): boolean {
  if (!shown.ok || !next.ok) return sameReason(shown, next);
  return (
    (shown.usdPerHour === undefined) === (next.usdPerHour === undefined) &&
    !changedEnough(shown.tokensPerMin, next.tokensPerMin)
  );
}

/** Turns left until the conversation is summarized, from the fill at the end of each turn. */
export function sessionContextForecast(events: readonly SeyirEvent[], opts: ReduceOptions = {}): ContextForecast {
  return forecastContext(contextByTurn(orderEvents(events), opts.pricing ?? noPricing));
}
