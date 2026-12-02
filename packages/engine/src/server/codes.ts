// Short-lived, single-use codes (docs/18 §1 and §6, docs/20 §3): the code that signs the
// browser in, and the confirmation codes of writing routes (a setup plan's id). Only a digest
// of each code is kept; a code works once and only until it expires.
import { createHash, randomBytes } from 'node:crypto';
import type { Clock } from '@seyir/core';

export interface IssuedCode {
  code: string;
  expiresAt: number;
}

export interface CodeBookOptions {
  clock: Clock;
  ttlMs: number;
  /** Outstanding codes kept at most; issuing past this drops the oldest (16). */
  max?: number;
}

const digest = (code: string) => createHash('sha256').update(code, 'utf8').digest('hex');

export class CodeBook<T> {
  private readonly entries = new Map<string, { payload: T; expiresAt: number }>();
  private readonly clock: Clock;
  private readonly ttlMs: number;
  private readonly max: number;

  constructor(opts: CodeBookOptions) {
    this.clock = opts.clock;
    this.ttlMs = opts.ttlMs;
    this.max = opts.max ?? 16;
  }

  /** 24 random bytes, URL-safe: 32 characters. */
  issue(payload: T): IssuedCode {
    this.prune();
    while (this.entries.size >= this.max) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    const code = randomBytes(24).toString('base64url');
    const expiresAt = this.clock.now() + this.ttlMs;
    this.entries.set(digest(code), { payload, expiresAt });
    return { code, expiresAt };
  }

  /** The payload of a valid code, which is used up; `undefined` for an unknown, used or expired one. */
  take(code: unknown): T | undefined {
    if (typeof code !== 'string' || code.length === 0 || code.length > 128) return undefined;
    const key = digest(code);
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    return entry.expiresAt > this.clock.now() ? entry.payload : undefined;
  }

  /** Codes not yet used or expired. */
  size(): number {
    this.prune();
    return this.entries.size;
  }

  private prune(): void {
    const now = this.clock.now();
    for (const [key, entry] of this.entries) if (entry.expiresAt <= now) this.entries.delete(key);
  }
}
