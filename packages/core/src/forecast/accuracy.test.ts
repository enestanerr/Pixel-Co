// group: BRM-TAHMIN
// How well the forecasts held (docs/09 §9): the median deviation of the middle from what came
// true, and the share that fell inside the range given. A window that reset before it filled
// says only that it lasted past the reset. Every expected value is worked out by hand.
import { describe, expect, it } from 'vitest';
import { forecastAccuracy, MIN_SETTLED } from './accuracy.ts';
import { stepRate } from './forecast.ts';

const MIN = 60_000;
const check = (low: number, mid: number, high: number | undefined, actual?: number, censored?: boolean) => ({
  low: low * MIN,
  mid: mid * MIN,
  ...(high === undefined ? {} : { high: high * MIN }),
  ...(actual === undefined ? {} : { actual: actual * MIN }),
  ...(censored === undefined ? {} : { censored }),
});

describe('[BRM-TAHMIN] how well the forecasts held', () => {
  it('gives no share below five forecasts with an outcome, only how many there are', () => {
    expect(MIN_SETTLED).toBe(5);
    expect(forecastAccuracy([])).toEqual({ ok: false, settled: 0 });
    // Four with an outcome; two still open and one that took no time do not count.
    const four = [check(4, 5, 6, 5), check(4, 5, 6, 7), check(1, 2, 3, 2), check(1, 2, 3, 9)];
    expect(forecastAccuracy([...four, check(4, 5, 6), check(4, 5, 6), check(4, 5, 6, 0)])).toEqual({
      ok: false,
      settled: 4,
    });
  });

  it('the median deviation of the middle and the share inside the range, both ends included', () => {
    const r = forecastAccuracy([
      check(4, 5, 6, 5), // inside; off by 0
      check(4, 5, 6, 8), // above the range; off by 3 / 8
      check(8, 10, 12, 10), // inside; off by 0
      check(8, 10, 12, 12), // on the high end, inside; off by 2 / 12
      check(2, 3, 4, 1.5), // below the range; off by 1.5 / 1.5
    ]);
    // Deviations in order: 0, 0, 1/6, 3/8, 1; the middle one is 1/6. Three of five inside.
    expect(r).toEqual({ ok: true, settled: 5, medianError: expect.closeTo(1 / 6, 12), inRange: 0.6, tooNarrow: false });
  });

  it('a window that reset first counts as inside when the range reaches past the reset', () => {
    const r = forecastAccuracy([
      check(60, 120, 180, 150, true), // the range reaches 180 min, past the reset at 150: inside
      check(30, 60, 90, 150, true), // it said the window fills by 90 min; it lasted 150: outside
      check(30, 60, undefined, 150, true), // no high end: inside
      check(10, 20, 150, 150, true), // the range ends at the reset, the window lasted past it: outside
      check(30, 45, 60, 40), // filled at 40 min: inside; off by 5 / 40
      check(30, 45, undefined, 100), // filled at 100 min, no high end: inside; off by 55 / 100
    ]);
    // Four of six inside. Only the two that filled have a deviation: 0.125 and 0.55, middle 0.3375.
    expect(r).toEqual({
      ok: true,
      settled: 6,
      medianError: expect.closeTo(0.3375, 12),
      inRange: expect.closeTo(4 / 6, 12),
      tooNarrow: false,
    });
  });

  it('fewer than half inside means the ranges are too narrow; exactly half does not', () => {
    const inside = check(4, 5, 6, 5);
    const outside = check(4, 5, 6, 9);
    expect(forecastAccuracy([inside, inside, outside, outside, outside])).toMatchObject({
      inRange: 0.4,
      tooNarrow: true,
    });
    expect(forecastAccuracy([inside, inside, inside, outside, outside, outside])).toMatchObject({
      inRange: 0.5,
      tooNarrow: false,
    });
  });

  it('when every window reset first there is no deviation to give', () => {
    const lasted = check(30, 60, undefined, 150, true);
    expect(forecastAccuracy([lasted, lasted, lasted, lasted, lasted])).toEqual({
      ok: true,
      settled: 5,
      inRange: 1,
      tooNarrow: false,
    });
  });
});

describe('[BRM-TAHMIN] the rate a step is forecast by', () => {
  it('the quartiles of the active time per unit of weight over the finished, measured steps', () => {
    const steps = [
      { id: 'a', weight: 1, status: 'done' as const, activeMs: 5 * MIN },
      { id: 'b', weight: 2, status: 'done' as const, activeMs: 12 * MIN },
      { id: 'c', weight: 1, status: 'done' as const },
      { id: 'd', weight: 1, status: 'skipped' as const, activeMs: 50 * MIN },
      { id: 'e', weight: 1, status: 'active' as const, activeMs: 2 * MIN },
    ];
    // 5 and 6 min a unit: the quartiles are 5.25, 5.5 and 5.75 min.
    expect(stepRate(steps)).toEqual({ low: 5.25 * MIN, mid: 5.5 * MIN, high: 5.75 * MIN });
    // One measured step is not enough.
    expect(stepRate(steps.filter((s) => s.id !== 'b'))).toBeUndefined();
  });
});
