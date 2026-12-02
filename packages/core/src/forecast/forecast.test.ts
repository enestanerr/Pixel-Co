// group: BRM-TAHMIN
// Forecast functions (docs/09 §1–6). The first groups are the reference tests that came with the
// moved code (reference/test/forecast.test.ts); the expected values were worked out by hand and
// the arithmetic is in the comments.
import { describe, expect, it } from 'vitest';
import {
  activeMs,
  burnRate,
  changedEnough,
  currentWindow,
  forecastContext,
  forecastLimit,
  forecastProject,
  lookbackFor,
  planProgress,
  quantile,
  roundDuration,
  roundRange,
  type StepRecord,
  steadyContext,
  steadyProject,
  theilSen,
} from './forecast.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = 1_795_176_000_000;

describe('[BRM-TAHMIN] active time and statistics', () => {
  it('counts work and caps idle gaps', () => {
    // gaps: 1, 1, 28 (capped to 2), 1 minutes
    const events = [0, 1, 2, 30, 31].map((m) => ({ ts: m * MIN }));
    expect(activeMs(events)).toBe(5 * MIN);
    expect(activeMs([])).toBe(0);
  });

  it('quantile interpolates', () => {
    expect(quantile([10, 12, 14, 16], 0.5)).toBe(13);
    expect(quantile([10, 12, 14, 16], 0.25)).toBe(11.5);
    expect(quantile([10, 12, 14, 16], 0.75)).toBe(14.5);
    expect(quantile([], 0.5)).toBeNaN();
  });

  it('Theil–Sen ignores one wild point that least squares would follow', () => {
    const pts = [0, 1, 2, 3, 4, 5, 6].map((x) => ({ x, y: 2 * x }));
    pts[3] = { x: 3, y: 60 };
    expect(theilSen(pts)?.slope).toBeCloseTo(2, 6);
    expect(theilSen([{ x: 1, y: 1 }])).toBeUndefined();
  });
});

describe('[BRM-TAHMIN] limit forecast', () => {
  // 2 points every 5 minutes = 24 points an hour; 26% now, so 74 points take 185 minutes.
  const samples = Array.from({ length: 9 }, (_, i) => ({ ts: NOW - (40 - 5 * i) * MIN, usedPct: 10 + 2 * i }));

  it('says the limit outlasts the window when the reset comes first', () => {
    const f = forecastLimit(samples, NOW, NOW + 120 * MIN);
    expect(f).toMatchObject({ ok: true, verdict: 'after-reset', usedPct: 26, samples: 9, lookbackMs: 45 * MIN });
    if (!f.ok) return;
    expect(f.pctPerHour).toBeCloseTo(24, 6);
    expect((f.hitsAt - NOW) / MIN).toBeCloseTo(185, 6);
  });

  it('says how much too early the limit runs out otherwise', () => {
    const f = forecastLimit(samples, NOW, NOW + 240 * MIN);
    expect(f).toMatchObject({ ok: true, verdict: 'before-reset' });
    if (f.ok) expect((f.shortfallMs ?? 0) / MIN).toBeCloseTo(55, 6);
    expect(forecastLimit(samples, NOW)).toMatchObject({ ok: true, verdict: 'unknown-reset' });
  });

  it('refuses to guess from too little or flat data', () => {
    expect(forecastLimit([], NOW)).toEqual({ ok: false, reason: 'no-data' });
    expect(forecastLimit(samples.slice(-2), NOW)).toEqual({ ok: false, reason: 'too-few-samples' });
    expect(
      forecastLimit(
        samples.map((s) => ({ ...s, usedPct: 40 })),
        NOW,
      ),
    ).toEqual({ ok: false, reason: 'not-rising' });
    // an hour-old burst says nothing about the pace now
    expect(
      forecastLimit(
        samples.map((s) => ({ ...s, ts: s.ts - 90 * MIN })),
        NOW,
      ),
    ).toEqual({
      ok: false,
      reason: 'too-few-samples',
    });
  });

  it('a falling series is not rising; readings at one moment add no pace', () => {
    // 30, 29.6, 29.2, 28.8, 28.4 five minutes apart: every pairwise slope is negative.
    const falling = [30, 29.6, 29.2, 28.8, 28.4].map((usedPct, i) => ({ ts: NOW - (20 - 5 * i) * MIN, usedPct }));
    expect(forecastLimit(falling, NOW)).toEqual({ ok: false, reason: 'not-rising' });
    // Three readings at the same moment: no time passed, so there is no pace to read.
    const together = [10, 11, 12].map((usedPct) => ({ ts: NOW, usedPct }));
    expect(forecastLimit(together, NOW)).toEqual({ ok: false, reason: 'not-rising' });
    // Two of three at one moment: only 10→12 and 10→13 over 5 minutes count, 0.4 and 0.6 points
    // a minute; their median is 0.5 (30 an hour). From 13% at −5 min, 87 points take 174 minutes:
    // 169 minutes from now.
    const twin = [
      { ts: NOW - 10 * MIN, usedPct: 10 },
      { ts: NOW - 5 * MIN, usedPct: 12 },
      { ts: NOW - 5 * MIN, usedPct: 13 },
    ];
    const f = forecastLimit(twin, NOW);
    expect(f).toMatchObject({ ok: true, usedPct: 13, samples: 3 });
    if (!f.ok) return;
    expect(f.pctPerHour).toBeCloseTo(30, 6);
    expect((f.hitsAt - NOW) / MIN).toBeCloseTo(169, 6);
  });

  it('gives a range, not a point', () => {
    const noisy = samples.map((s, i) => ({ ...s, usedPct: s.usedPct + (i % 2 ? 0.8 : -0.8) }));
    const f = forecastLimit(noisy, NOW);
    expect(f.ok && f.earliest <= f.hitsAt && f.hitsAt <= (f.latest ?? Number.POSITIVE_INFINITY)).toBe(true);
  });

  it('leaves out the late end when the slow quartile does not rise', () => {
    // y = 10, 10, 10, 10, 11, 12, 13 one minute apart: 6 of the 21 pairwise slopes are 0, so the
    // lower quartile (position 5 of 0..20) is 0 while the median is positive.
    const flatThenUp = [10, 10, 10, 10, 11, 12, 13].map((usedPct, i) => ({ ts: NOW - (6 - i) * MIN, usedPct }));
    const f = forecastLimit(flatThenUp, NOW);
    expect(f.ok).toBe(true);
    if (f.ok) expect(f.latest).toBeUndefined();
  });

  it('reads the pace over 45 minutes, a weekly window over a day', () => {
    expect(lookbackFor('five_hour')).toBe(45 * MIN);
    expect(lookbackFor('seven_day')).toBe(24 * HOUR);
    expect(lookbackFor('seven_day_opus')).toBe(24 * HOUR);
  });

  it('a reset starts a new window: a falling percentage or a new reset time', () => {
    const r1 = NOW + HOUR;
    const r2 = NOW + 6 * HOUR;
    const fell = [
      { ts: 1, usedPct: 10, resetsAt: r1 },
      { ts: 2, usedPct: 12, resetsAt: r1 },
      { ts: 3, usedPct: 2, resetsAt: r1 },
      { ts: 4, usedPct: 4, resetsAt: r1 },
    ];
    expect(currentWindow(fell).map((s) => s.ts)).toEqual([3, 4]);
    const moved = [
      { ts: 1, usedPct: 10, resetsAt: r1 },
      { ts: 2, usedPct: 12, resetsAt: r2 },
      { ts: 3, usedPct: 14, resetsAt: r2 },
    ];
    expect(currentWindow(moved).map((s) => s.ts)).toEqual([2, 3]);
    // half a point down and a reset time a few seconds off are noise, not a reset
    const noise = [
      { ts: 1, usedPct: 10, resetsAt: r1 },
      { ts: 2, usedPct: 9.5, resetsAt: r1 + 5_000 },
      { ts: 3, usedPct: 11 },
    ];
    expect(currentWindow(noise).map((s) => s.ts)).toEqual([1, 2, 3]);
    expect(currentWindow([])).toEqual([]);
  });
});

describe('[BRM-TAHMIN] burn rate', () => {
  it('is tokens per active minute', () => {
    const samples = Array.from({ length: 6 }, (_, i) => ({ ts: NOW - (5 - i) * MIN, tokens: 1000 }));
    expect(burnRate(samples, NOW)).toBeCloseTo(1000, 6);
    expect(burnRate(samples.slice(0, 1), NOW)).toBeUndefined();
  });
});

describe('[BRM-TAHMIN] project forecast', () => {
  const done = (id: string, minutes: number | undefined, tokens: number, weight = 1): StepRecord => ({
    id,
    weight,
    status: 'done',
    ...(minutes === undefined ? {} : { activeMs: minutes * MIN }),
    tokens,
  });
  const plan: StepRecord[] = [
    done('a', 10, 100_000),
    done('b', 12, 120_000),
    done('c', 14, 140_000),
    done('d', 16, 160_000),
    { id: 'e', weight: 1, status: 'active', activeMs: 6.5 * MIN },
    ...['f', 'g', 'h', 'i', 'j'].map((id): StepRecord => ({ id, weight: 1, status: 'pending' })),
  ];

  it('multiplies the remaining weight by the median cost per weight (docs/09 §4 example)', () => {
    // rates 10, 12, 14, 16 → quartiles 11.5 / 13 / 14.5 minutes per unit of weight.
    // The active step has used half of a median step: remaining weight = 10 - 4 - 0.5 = 5.5.
    const f = forecastProject(plan);
    expect(f).toMatchObject({ ok: true, doneSteps: 4, totalSteps: 10, measuredSteps: 4, confidence: 'low' });
    if (!f.ok) return;
    expect(f.progress).toBeCloseTo(0.45, 6);
    expect(f.remainingActiveMs.mid / MIN).toBeCloseTo(71.5, 6);
    expect(f.remainingActiveMs.low / MIN).toBeCloseTo(63.25, 6);
    expect(f.remainingActiveMs.high / MIN).toBeCloseTo(79.75, 6);
    expect(f.remainingTokens?.mid).toBeCloseTo(715_000, 3);
  });

  it('uses weights when the plan gives them', () => {
    // 20 min for weight 2 and 10 min for weight 1: 10 min per unit; 3 units left = 30 min
    const f = forecastProject([done('a', 20, 1, 2), done('b', 10, 1, 1), { id: 'c', weight: 3, status: 'pending' }]);
    expect(f.ok && f.remainingActiveMs.mid / MIN).toBeCloseTo(30, 6);
  });

  it('ignores skipped steps and says why it cannot answer', () => {
    expect(forecastProject([])).toEqual({ ok: false, reason: 'no-plan' });
    expect(forecastProject([{ id: 'x', weight: 1, status: 'skipped' }])).toEqual({ ok: false, reason: 'no-plan' });
    expect(forecastProject([done('a', 10, 1), { id: 'b', weight: 1, status: 'pending' }])).toEqual({
      ok: false,
      reason: 'too-early',
    });
    expect(forecastProject([done('a', 10, 1), done('b', 10, 1)])).toEqual({ ok: false, reason: 'already-done' });
  });

  it('a finished step without a measured time is progress, not a basis', () => {
    // a was done before anyone watched; b and c give 10 and 12 min → median 11 min, one step left
    const f = forecastProject([
      done('a', undefined, 0),
      done('b', 10, 1),
      done('c', 12, 1),
      { id: 'd', weight: 1, status: 'pending' },
    ]);
    expect(f).toMatchObject({ ok: true, doneSteps: 3, measuredSteps: 2, progress: 0.75, confidence: 'low' });
    if (f.ok) expect(f.remainingActiveMs.mid / MIN).toBeCloseTo(11, 6);
    // with a single measured step there is no basis yet
    expect(
      forecastProject([done('a', undefined, 0), done('b', 10, 1), { id: 'd', weight: 1, status: 'pending' }]),
    ).toEqual({
      ok: false,
      reason: 'too-early',
    });
  });

  it('five measured steps raise the confidence', () => {
    const five = [10, 11, 12, 13, 14].map((m, i) => done(`s${i}`, m, 1));
    expect(forecastProject([...five, { id: 'p', weight: 1, status: 'pending' }])).toMatchObject({
      confidence: 'medium',
    });
  });

  it('one runaway step does not move the estimate much', () => {
    const calm = forecastProject(plan);
    const wild = forecastProject([...plan.slice(0, 3), done('d', 600, 160_000), ...plan.slice(4)]);
    expect(calm.ok && wild.ok && wild.remainingActiveMs.mid / calm.remainingActiveMs.mid).toBeLessThan(1.1);
  });

  it('progress by weight alone, for plans whose steps have no times', () => {
    // done 2 + pending 1 + active 1 = 4 counted; skipped 5 is left out → 2 / 4
    const steps: StepRecord[] = [
      { id: 'a', weight: 2, status: 'done' },
      { id: 'b', weight: 1, status: 'pending' },
      { id: 'c', weight: 5, status: 'skipped' },
      { id: 'd', weight: 1, status: 'active' },
    ];
    expect(planProgress(steps)).toBe(0.5);
    expect(planProgress([])).toBeUndefined();
  });
});

describe('[BRM-TAHMIN] context', () => {
  it('turns until the conversation is summarized, from the median growth per turn', () => {
    // changes 2, 2, 2 → 2 points a turn; 90 - 16 = 74 points left → 37 turns
    expect(forecastContext([10, 12, 14, 16])).toEqual({
      ok: true,
      perTurnPct: 2,
      turnsLeft: { low: 37, mid: 37, high: 37 },
      approximate: true,
      samples: 3,
    });
    // a known threshold of 80: 64 points left → 32 turns, and no "about"
    expect(forecastContext([10, 12, 14, 16], 80)).toMatchObject({ turnsLeft: { mid: 32 }, approximate: false });
  });

  it('gives a range from the quartiles of the growth', () => {
    // changes 2, 3, 1, 4 → sorted 1, 2, 3, 4: median 2.5, upper quartile 3.25, lower 1.75.
    // 90 - 30 = 60 points: floor(60 / 3.25) = 18, round(60 / 2.5) = 24, ceil(60 / 1.75) = 35
    expect(forecastContext([20, 22, 25, 26, 30])).toMatchObject({ turnsLeft: { low: 18, mid: 24, high: 35 } });
  });

  it('reads only the last 8 changes', () => {
    // the jump from 0 to 50 is the ninth change back and is left out: 1 point a turn, 32 left
    expect(forecastContext([0, 50, 51, 52, 53, 54, 55, 56, 57, 58])).toMatchObject({
      perTurnPct: 1,
      turnsLeft: { mid: 32 },
      samples: 8,
    });
  });

  it('says why it cannot answer', () => {
    expect(forecastContext([])).toEqual({ ok: false, reason: 'no-data' });
    expect(forecastContext([10, 12, 14])).toEqual({ ok: false, reason: 'too-few-samples' });
    expect(forecastContext([50, 50, 50, 50])).toEqual({ ok: false, reason: 'not-rising' });
    // already past the threshold: no turns left
    expect(forecastContext([80, 85, 90, 95])).toMatchObject({ ok: true, turnsLeft: { low: 0, mid: 0, high: 0 } });
  });
});

describe('[BRM-TAHMIN] rounding and steadiness (docs/09 §1)', () => {
  it('to the minute under 10 minutes, to 5 minutes under 2 hours, to the quarter hour above', () => {
    expect(roundDuration(9 * MIN + 29_000)).toBe(9 * MIN);
    expect(roundDuration(9 * MIN + 31_000)).toBe(10 * MIN);
    // 1 h 53 min → 115 min (5-minute grid)
    expect(roundDuration(113 * MIN)).toBe(115 * MIN);
    expect(roundDuration(113 * MIN, 'down')).toBe(110 * MIN);
    // 2 h 32 min → quarter hours: 2 h 30 min, or 2 h 45 min rounded up
    expect(roundDuration(152 * MIN)).toBe(150 * MIN);
    expect(roundDuration(152 * MIN, 'up')).toBe(165 * MIN);
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) expect(roundDuration(bad)).toBe(0);
  });

  it('a shown range only widens', () => {
    // low 113 → 110 (down, 5 min); mid 130 → 135 (nearest, 15 min); high 152 → 165 (up, 15 min)
    expect(roundRange({ low: 113 * MIN, mid: 130 * MIN, high: 152 * MIN })).toEqual({
      low: 110 * MIN,
      mid: 135 * MIN,
      high: 165 * MIN,
    });
  });

  it('the shown value moves only when the new one differs by 10% or more', () => {
    expect(changedEnough(undefined, 5)).toBe(true);
    expect(changedEnough(100, 109)).toBe(false);
    expect(changedEnough(100, 91)).toBe(false);
    expect(changedEnough(100, 110)).toBe(true);
    expect(changedEnough(100, 89)).toBe(true);
    expect(changedEnough(0, 0)).toBe(false);
    expect(changedEnough(0, 1)).toBe(true);
  });

  it('a project forecast worked out again stays unless a step changed or the middle moved by a tenth', () => {
    const shown = {
      ok: true as const,
      progress: 0.55,
      doneSteps: 2,
      totalSteps: 4,
      measuredSteps: 2,
      remainingActiveMs: { low: 57 * MIN, mid: 60 * MIN, high: 63 * MIN },
      confidence: 'low' as const,
    };
    const moved = (mid: number) => ({ ...shown, remainingActiveMs: { low: mid - 3 * MIN, mid, high: mid + 3 * MIN } });
    // 56 min is 6.7% less: it stays. 54 min is a tenth less: it moves.
    expect(steadyProject(shown, moved(56 * MIN))).toBe(true);
    expect(steadyProject(shown, moved(54 * MIN))).toBe(false);
    expect(steadyProject(shown, { ...shown, doneSteps: 3 })).toBe(false);
    expect(steadyProject(shown, { ...shown, confidence: 'medium' })).toBe(false);
    expect(steadyProject({ ok: false, reason: 'too-early' }, { ok: false, reason: 'too-early' })).toBe(true);
    expect(steadyProject({ ok: false, reason: 'too-early' }, shown)).toBe(false);
    expect(steadyProject(shown, { ok: false, reason: 'already-done' })).toBe(false);
  });

  it('turns left until the summary stay unless they moved by a tenth or the threshold became known', () => {
    const shown = {
      ok: true as const,
      perTurnPct: 4.5,
      turnsLeft: { low: 10, mid: 12, high: 13 },
      approximate: true,
      samples: 4,
    };
    // 11 is 8.3% fewer: it stays. 10 is 16.7% fewer: it moves.
    expect(steadyContext(shown, { ...shown, turnsLeft: { low: 9, mid: 11 } })).toBe(true);
    expect(steadyContext(shown, { ...shown, turnsLeft: { low: 9, mid: 10 } })).toBe(false);
    expect(steadyContext(shown, { ...shown, approximate: false })).toBe(false);
    expect(steadyContext({ ok: false, reason: 'no-data' }, { ok: false, reason: 'no-data' })).toBe(true);
    expect(steadyContext({ ok: false, reason: 'no-data' }, { ok: false, reason: 'too-few-samples' })).toBe(false);
  });
});
