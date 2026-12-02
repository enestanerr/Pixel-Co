// Forecasts kept to measure them (docs/09 §9). A tracked plan's step at hand is kept once, with the
// range its weight gives at the rate the finished steps show; it settles with the active time the
// step took. A limit window's shown forecast is kept at most once per quarter of its lookback; it
// settles when a reading reaches 100%, or, cut short, when the window resets first. The History
// page reads how well they held.
import {
  type Clock,
  type ForecastAccuracy,
  forecastAccuracy,
  type LimitForecastReport,
  lookbackFor,
  type PlanReportStep,
  stepRate,
} from '@seyir/core';
import type { ForecastCheckRow, ForecastOutcome, LimitSampleRow, Store } from '../store/store.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const FULL_PCT = 100;

export interface ForecastChecksOptions {
  store: Store;
  clock: Clock;
  /** An open check older than this goes: its step left the plan or was never measured (8 days). */
  openMs?: number;
  /** Settled checks are kept this long (90 days). */
  keepMs?: number;
  /** Retention runs at most this often (an hour). */
  pruneEveryMs?: number;
  /** The newest settled checks a report reads (500). */
  maxSettled?: number;
  onError?: (err: unknown) => void;
}

/** A step's check: the same step of the same plan source, under the same title. */
export const stepSubject = (projectId: string, source: string, step: Pick<PlanReportStep, 'id' | 'title'>): string =>
  `${projectId}|${source}|${step.id}|${step.title}`;

/** The steps at hand: those at work, else the first not yet done, as the progress card shows them. */
export function stepsAtHand<T extends Pick<PlanReportStep, 'status'>>(leaves: readonly T[]): T[] {
  const active = leaves.filter((s) => s.status === 'active');
  if (active.length > 0) return active;
  const next = leaves.find((s) => s.status === 'pending' || s.status === 'blocked');
  return next ? [next] : [];
}

/** A window's forecast is kept at most this often: a quarter of the stretch its pace is read over. */
export const keepEvery = (kind: string): number => lookbackFor(kind) / 4;

export class ForecastChecks {
  private readonly store: Store;
  private readonly clock: Clock;
  private readonly openMs: number;
  private readonly keepMs: number;
  private readonly pruneEveryMs: number;
  private readonly maxSettled: number;
  private readonly onError: (err: unknown) => void;
  private prunedAt = Number.NEGATIVE_INFINITY;

  constructor(opts: ForecastChecksOptions) {
    this.store = opts.store;
    this.clock = opts.clock;
    this.openMs = opts.openMs ?? 8 * DAY;
    this.keepMs = opts.keepMs ?? 90 * DAY;
    this.pruneEveryMs = opts.pruneEveryMs ?? HOUR;
    this.maxSettled = opts.maxSettled ?? 500;
    this.onError = opts.onError ?? (() => {});
  }

  /**
   * After a tracked plan was worked out: the checks of its finished steps settle, and each step at
   * hand is kept once, once two finished steps give a rate.
   */
  steps(projectId: string, source: string, leaves: readonly PlanReportStep[]): void {
    const now = this.clock.now();
    try {
      const bySubject = new Map(leaves.map((s) => [stepSubject(projectId, source, s), s]));
      for (const c of this.store.openForecastChecks('step', projectId)) {
        const s = bySubject.get(c.subject);
        const took = s?.status === 'done' ? (s.activeMs ?? 0) : 0;
        if (took > 0) this.store.settleForecastCheck(c.id, { actual: took, censored: false, at: now });
      }
      const rate = stepRate(leaves);
      if (rate) {
        for (const s of stepsAtHand(leaves)) {
          if (!(s.weight > 0)) continue;
          const subject = stepSubject(projectId, source, s);
          this.store.addForecastCheck({
            id: `step|${subject}`,
            kind: 'step',
            subject,
            projectId,
            madeAt: now,
            low: rate.low * s.weight,
            mid: rate.mid * s.weight,
            high: rate.high * s.weight,
          });
        }
      }
      this.prune(now);
    } catch (err) {
      this.onError(err);
    }
  }

  /**
   * After the forecaster worked out a window's forecast: the window's checks that came true settle,
   * and the shown forecast is kept when the window's reset is known and none was kept lately.
   */
  limit(latest: LimitSampleRow, forecast: LimitForecastReport): void {
    const now = this.clock.now();
    try {
      const subject = `${latest.agent}|${latest.kind}`;
      const open = this.settle(
        subject,
        this.store.openForecastChecks('limit').filter((c) => c.subject === subject),
        latest,
        now,
      );
      const newest = open.reduce((max, c) => Math.max(max, c.madeAt), Number.NEGATIVE_INFINITY);
      const resetsAt = latest.resetsAt;
      if (
        forecast.ok &&
        resetsAt !== undefined &&
        resetsAt > now &&
        forecast.hitsAt > now &&
        now - newest >= keepEvery(latest.kind)
      ) {
        this.store.addForecastCheck({
          id: `limit|${subject}|${now}`,
          kind: 'limit',
          subject,
          madeAt: now,
          low: Math.max(0, forecast.earliest - now),
          mid: forecast.hitsAt - now,
          ...(forecast.latest === undefined ? {} : { high: forecast.latest - now }),
          resetsAt,
        });
      }
      this.prune(now);
    } catch (err) {
      this.onError(err);
    }
  }

  /** How well the project's step forecasts and the account's limit forecasts held. */
  report(projectId: string): ForecastAccuracy {
    const now = this.clock.now();
    try {
      // Windows that filled or reset while nobody looked at the limits settle now.
      const latest = new Map(this.store.latestLimitSamples().map((r) => [`${r.agent}|${r.kind}`, r]));
      const bySubject = new Map<string, ForecastCheckRow[]>();
      for (const c of this.store.openForecastChecks('limit')) {
        bySubject.set(c.subject, [...(bySubject.get(c.subject) ?? []), c]);
      }
      for (const [subject, open] of bySubject) this.settle(subject, open, latest.get(subject), now);
      this.prune(now);
    } catch (err) {
      this.onError(err);
    }
    return {
      projectId,
      steps: forecastAccuracy(this.store.settledForecastChecks('step', projectId, this.maxSettled)),
      limits: forecastAccuracy(this.store.settledForecastChecks('limit', undefined, this.maxSettled)),
      at: now,
    };
  }

  /**
   * Settles a window's open checks: filled when a reading of 100% came after the forecast and before
   * the reset it knew of; cut short when that reset passed first. Returns those still open.
   */
  private settle(
    subject: string,
    open: readonly ForecastCheckRow[],
    latest: LimitSampleRow | undefined,
    now: number,
  ): ForecastCheckRow[] {
    const full = latest !== undefined && latest.usedPct >= FULL_PCT;
    const due = open.filter((c) => full || (c.resetsAt !== undefined && now >= c.resetsAt));
    if (due.length === 0) return [...open];
    const cut = subject.indexOf('|');
    const agent = subject.slice(0, cut);
    const kind = subject.slice(cut + 1);
    const from = due.reduce((min, c) => Math.min(min, c.madeAt), Number.POSITIVE_INFINITY);
    const readings = this.store.limitSamples(kind, from).filter((r) => r.agent === agent);
    const settled = new Set<string>();
    for (const c of due) {
      const end = c.resetsAt ?? Number.POSITIVE_INFINITY;
      const hit = readings.find((r) => r.ts >= c.madeAt && r.ts < end && r.usedPct >= FULL_PCT);
      const outcome: ForecastOutcome | undefined = hit
        ? { actual: hit.ts - c.madeAt, censored: false, at: now }
        : now >= end
          ? { actual: end - c.madeAt, censored: true, at: now }
          : undefined;
      if (outcome && this.store.settleForecastCheck(c.id, outcome)) settled.add(c.id);
    }
    return open.filter((c) => !settled.has(c.id));
  }

  private prune(now: number): void {
    if (now - this.prunedAt < this.pruneEveryMs) return;
    this.prunedAt = now;
    this.store.pruneForecastChecks(now - this.openMs, now - this.keepMs);
  }
}
