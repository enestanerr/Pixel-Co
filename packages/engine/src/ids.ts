// Production Clock and IdSource (docs/04 §4). Core only has the test doubles because it
// may not read the clock or randomness (İ-11).
import { randomBytes } from 'node:crypto';
import type { Clock, IdSource } from '@seyir/core';

export class SystemClock implements Clock {
  now(): number {
    return Date.now();
  }
}

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const TIME_LEN = 10;
const RANDOM_LEN = 16;

function encodeTime(ms: number): string {
  let t = Math.max(0, Math.floor(ms));
  let out = '';
  for (let i = 0; i < TIME_LEN; i++) {
    out = (ALPHABET[t % 32] ?? '0') + out;
    t = Math.floor(t / 32);
  }
  return out;
}

/**
 * ULIDs (time-ordered, 26 characters). Ids made in the same millisecond, or after the
 * clock stepped back, keep sorting upwards by incrementing the random part.
 */
export class UlidSource implements IdSource {
  private readonly clock: Clock;
  private readonly random: (n: number) => Uint8Array;
  private lastTime = -1;
  private digits: number[] = [];

  constructor(clock: Clock = new SystemClock(), random: (n: number) => Uint8Array = (n) => randomBytes(n)) {
    this.clock = clock;
    this.random = random;
  }

  next(): string {
    const now = this.clock.now();
    if (now > this.lastTime) {
      this.lastTime = now;
      this.digits = [...this.random(RANDOM_LEN)].map((b) => b & 31);
    } else if (!this.increment()) {
      this.lastTime += 1;
      this.digits = [...this.random(RANDOM_LEN)].map((b) => b & 31);
    }
    return encodeTime(this.lastTime) + this.digits.map((d) => ALPHABET[d] ?? '0').join('');
  }

  private increment(): boolean {
    for (let i = this.digits.length - 1; i >= 0; i--) {
      const d = this.digits[i] ?? 0;
      if (d < 31) {
        this.digits[i] = d + 1;
        return true;
      }
      this.digits[i] = 0;
    }
    return false;
  }
}
