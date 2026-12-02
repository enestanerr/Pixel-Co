// The forecasts in words (docs/09 §1): a rounded middle, the range and the basis, or the reason
// there is no number. The engine works the numbers out; these say them in the reader's language.
// Time is passed in.
import type { BurnReport, ContextForecastReport } from '../api/forecast.ts';
import type { ProjectForecastReport } from '../api/plan.ts';
import type { LimitWindow } from '../api/schemas.ts';
import { type Lang, type MessageKey, t } from '../i18n/index.ts';
import { formatCount, formatDuration, formatUsd } from '../i18n/units.ts';
import { type ForecastReason, roundDuration, roundRange } from './forecast.ts';

const MINUTE = 60_000;

const REASON_KEY: Readonly<Record<ForecastReason, MessageKey>> = {
  'no-data': 'ui.forecast.noData',
  'too-few-samples': 'ui.forecast.tooFewSamples',
  'not-rising': 'ui.forecast.notRising',
  'no-plan': 'ui.forecast.noPlan',
  'too-early': 'ui.forecast.tooEarly',
  'already-done': 'ui.forecast.alreadyDone',
  untracked: 'ui.forecast.untracked',
};

/** Why there is no number (the table in docs/09 §1). */
export function reasonText(reason: ForecastReason, lang: Lang): string {
  return t(lang, REASON_KEY[reason]);
}

/**
 * A sentence to show and, when it stands on something, the basis to read on hover. `estimate`
 * marks a forecast, which the page shows as one (docs/17 §7).
 */
export interface Worded {
  text: string;
  basis?: string;
  estimate?: true;
}

interface Range {
  low: number;
  mid: number;
  high: number;
}

/**
 * The time left, rounded outwards (docs/09 §1.3): "about 1 h 50 min – 2 h 45 min". Under a minute
 * at the high end it says so; a low end that rounds to nothing starts at a minute; equal ends give
 * one value.
 */
export function remainingText(r: Range, lang: Lang): string {
  if (r.high < MINUTE) return t(lang, 'ui.progress.remainingShort');
  const shown = roundRange(r);
  const low = Math.max(shown.low, MINUTE);
  if (low >= shown.high) return t(lang, 'ui.progress.remainingOne', { d: formatDuration(shown.high, lang) });
  return t(lang, 'ui.progress.remaining', { low: formatDuration(low, lang), high: formatDuration(shown.high, lang) });
}

/** The project's forecast: the time left and the steps it stands on, or why there is none. */
export function projectText(f: ProjectForecastReport, lang: Lang): Worded {
  if (!f.ok) return { text: reasonText(f.reason, lang) };
  return {
    text: remainingText(f.remainingActiveMs, lang),
    basis: t(lang, f.confidence === 'low' ? 'ui.progress.basisRough' : 'ui.progress.basis', { n: f.measuredSteps }),
  };
}

/** A time from now, rounded the given way; under a minute it is "now". */
function fromNow(ms: number, how: 'down' | 'up', lang: Lang): string {
  return ms < MINUTE ? t(lang, 'ui.fuel.now') : formatDuration(roundDuration(ms, how), lang);
}

/**
 * A limit window's forecast, said after its bar (docs/09 §5): when it runs out at this pace, or
 * that it lasts until the reset; on hover the range and the readings it stands on. A window whose
 * reset time has passed says so, since its share is from before the reset.
 */
export function limitText(w: LimitWindow, now: number, lang: Lang): Worded & { reset: boolean } {
  if (w.resetsAt !== undefined && w.resetsAt <= now) return { text: t(lang, 'ui.fuel.reset'), reset: true };
  if (w.usedPct >= 100) return { text: t(lang, 'ui.fuel.full'), reset: false };
  const f = w.forecast;
  if (!f.ok) return { text: reasonText(f.reason, lang), reset: false };
  const early = fromNow(f.earliest - now, 'down', lang);
  const range =
    f.latest === undefined
      ? t(lang, 'ui.fuel.limitEarliest', { early })
      : t(lang, 'ui.fuel.limitRange', { early, late: fromNow(f.latest - now, 'up', lang) });
  const readings = t(lang, 'ui.fuel.limitBasis', { n: f.samples, d: formatDuration(f.lookbackMs, lang) });
  const basis = `${range} · ${readings}`;
  if (f.verdict === 'after-reset') return { text: t(lang, 'ui.fuel.enough'), basis, estimate: true, reset: false };
  const left = f.hitsAt - now;
  const text =
    left < MINUTE
      ? t(lang, 'ui.fuel.hitsSoon')
      : t(lang, 'ui.fuel.hitsIn', { d: formatDuration(roundDuration(left), lang) });
  return { text, basis, estimate: true, reset: false };
}

/**
 * The session's pace (docs/09 §6): tokens per active minute, and dollars per hour when priced.
 * A subscriber does not pay by the hour, so for them the dollars are what it would cost without one.
 */
export function burnText(b: BurnReport, lang: Lang, subscribed = false): Worded {
  if (!b.ok) return { text: reasonText(b.reason, lang) };
  const perMinute = t(lang, 'ui.fuel.perMinute', { n: formatCount(Math.round(b.tokensPerMin), lang) });
  const perHour = subscribed ? 'ui.fuel.perHourIfNoSub' : 'ui.fuel.perHour';
  const text =
    b.usdPerHour === undefined
      ? perMinute
      : `${perMinute} · ${t(lang, perHour, { usd: formatUsd(b.usdPerHour, lang) })}`;
  const w = formatDuration(b.windowMs, lang);
  const d = formatDuration(b.activeMs, lang);
  return {
    text,
    basis:
      b.requests === 1
        ? t(lang, 'ui.fuel.paceBasisOne', { w, d })
        : t(lang, 'ui.fuel.paceBasis', { n: b.requests, w, d }),
  };
}

/** Turns left until the conversation is summarized (docs/09 §6); nothing when there is no number. */
export function contextText(c: ContextForecastReport, lang: Lang): Worded | undefined {
  if (!c.ok) return undefined;
  const n = c.turnsLeft.mid;
  const text =
    n <= 0
      ? t(lang, 'ui.fuel.summaryNear')
      : n === 1
        ? t(lang, 'ui.fuel.summaryInOne')
        : t(lang, 'ui.fuel.summaryIn', { n });
  return {
    text,
    basis: t(lang, c.approximate ? 'ui.fuel.contextBasisApprox' : 'ui.fuel.contextBasis', { n: c.samples }),
  };
}
