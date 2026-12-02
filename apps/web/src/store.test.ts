// group: ENT-AKIS
// Quiet hours (docs/09 §8): which moments get no notification and no sound. Read in the person's
// own time; every case below is a clock time and its expected answer read off the hours given.
import { describe, expect, it } from 'vitest';
import { isQuiet, type QuietHours } from './store.ts';

/** A moment on a fixed day, in local time, so the hour read back is the hour given. */
const at = (clock: string) => new Date(2026, 10, 21, Number(clock.slice(0, 2)), Number(clock.slice(3, 5)));
const hours = (from: string, to: string, on = true): QuietHours => ({ on, from, to });

describe('[ENT-AKIS] quiet hours (isQuiet)', () => {
  it('off: never quiet, whatever the hours', () => {
    expect(isQuiet(hours('22:00', '08:00', false), at('23:00'))).toBe(false);
    expect(isQuiet(hours('00:00', '23:59', false), at('12:00'))).toBe(false);
  });

  it('within a day: from the first minute up to, not including, the last', () => {
    const lunch = hours('13:00', '14:30');
    expect(isQuiet(lunch, at('12:59'))).toBe(false);
    expect(isQuiet(lunch, at('13:00'))).toBe(true);
    expect(isQuiet(lunch, at('14:29'))).toBe(true);
    expect(isQuiet(lunch, at('14:30'))).toBe(false);
  });

  it('past midnight: the evening and the early morning are quiet, the day is not', () => {
    const night = hours('22:00', '08:00');
    expect(isQuiet(night, at('21:59'))).toBe(false);
    expect(isQuiet(night, at('22:00'))).toBe(true);
    expect(isQuiet(night, at('00:00'))).toBe(true);
    expect(isQuiet(night, at('07:59'))).toBe(true);
    expect(isQuiet(night, at('08:00'))).toBe(false);
    expect(isQuiet(night, at('12:00'))).toBe(false);
  });

  it('the same start and end make no quiet hours', () => {
    const none = hours('09:00', '09:00');
    expect(isQuiet(none, at('09:00'))).toBe(false);
    expect(isQuiet(none, at('03:00'))).toBe(false);
  });
});
