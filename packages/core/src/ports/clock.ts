// Time and identity come from outside the core (İ-11, docs/04 §4). The engine wires
// a system clock and a ULID source; tests use the fixed versions below.

export interface Clock {
  /** Epoch milliseconds. */
  now(): number;
}

export interface IdSource {
  /** A new identifier that sorts after every identifier this source returned before. */
  next(): string;
}

/** A clock that only moves when told to. */
export class FixedClock implements Clock {
  private current: number;

  constructor(start: number) {
    this.current = start;
  }

  now(): number {
    return this.current;
  }

  set(ms: number): void {
    this.current = ms;
  }

  advance(ms: number): void {
    this.current += ms;
  }
}

/** Sequential, sortable identifiers for tests: 26 characters like a ULID. */
export class SeqSource implements IdSource {
  private n = 0;

  private readonly prefix: string;

  constructor(prefix = 'T') {
    this.prefix = prefix;
  }

  next(): string {
    this.n += 1;
    return `${this.prefix}${String(this.n).padStart(26 - this.prefix.length, '0')}`;
  }
}
