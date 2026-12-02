// group: BRM-OLAY
// Engine ids (docs/04 §4): ULIDs sort by time and stay increasing within a millisecond.
import { FixedClock } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { SystemClock, UlidSource } from './ids.ts';

const T0 = 1_795_176_000_000;
const CROCKFORD = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const zeros = (n: number) => new Uint8Array(n);
const ones = (n: number) => new Uint8Array(n).fill(31);

function decodeTime(id: string): number {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  return [...id.slice(0, 10)].reduce((t, c) => t * 32 + alphabet.indexOf(c), 0);
}

describe('[BRM-OLAY] ULID source', () => {
  it('makes 26 Crockford characters whose prefix is the clock time', () => {
    const id = new UlidSource(new FixedClock(T0), zeros).next();
    expect(id).toMatch(CROCKFORD);
    expect(decodeTime(id)).toBe(T0);
    expect(id.slice(10)).toBe('0'.repeat(16));
  });

  it('ids in the same millisecond keep increasing', () => {
    const src = new UlidSource(new FixedClock(T0), zeros);
    const ids = [src.next(), src.next(), src.next()];
    expect(ids.map((i) => i.slice(10))).toEqual(['0000000000000000', '0000000000000001', '0000000000000002']);
    expect([...ids].sort()).toEqual(ids);
  });

  it('a clock that steps back does not break the order', () => {
    const clock = new FixedClock(T0);
    const src = new UlidSource(clock, zeros);
    const a = src.next();
    clock.set(T0 - 5000);
    const b = src.next();
    expect(b > a).toBe(true);
    expect(decodeTime(b)).toBe(T0);
  });

  it('when the random part runs out, the time part moves on', () => {
    const src = new UlidSource(new FixedClock(T0), ones);
    const a = src.next();
    const b = src.next();
    expect(b > a).toBe(true);
    expect(decodeTime(b)).toBe(T0 + 1);
  });

  it('later milliseconds sort later, with real randomness', () => {
    const clock = new FixedClock(T0);
    const src = new UlidSource(clock);
    const ids: string[] = [];
    for (let i = 0; i < 50; i++) {
      ids.push(src.next());
      if (i % 7 === 0) clock.advance(1);
    }
    expect(new Set(ids).size).toBe(50);
    expect([...ids].sort()).toEqual(ids);
    for (const id of ids) expect(id).toMatch(CROCKFORD);
  });

  it('the system clock reads epoch milliseconds', () => {
    const before = Date.now();
    const now = new SystemClock().now();
    const after = Date.now();
    expect(Number.isInteger(now)).toBe(true);
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(after);
  });
});
