// When the plugin's mod last asked for the band, per session and in all, with the version it gave
// (decision 0029 item 29): setup reads it to tell whether the plugin channel is on. Kept in memory
// only; a restart forgets it until the next tick, which comes within half a minute.
import type { Clock } from '@seyir/core';

export interface ModTick {
  at: number;
  version?: string;
}

/** Sessions remembered; past it the one heard from longest ago goes. */
const MAX_SESSIONS = 256;

export class ModBook {
  private readonly clock: Clock;
  private readonly sessions = new Map<string, ModTick>();
  private last: ModTick | undefined;

  constructor(clock: Clock) {
    this.clock = clock;
  }

  note(sessionId: string, version: string | undefined): void {
    const tick: ModTick = { at: this.clock.now(), ...(version !== undefined ? { version } : {}) };
    this.sessions.delete(sessionId);
    this.sessions.set(sessionId, tick);
    while (this.sessions.size > MAX_SESSIONS) {
      const oldest = this.sessions.keys().next().value;
      if (oldest === undefined) break;
      this.sessions.delete(oldest);
    }
    this.last = tick;
  }

  /** The latest tick of any session. */
  latest(): ModTick | undefined {
    return this.last;
  }

  of(sessionId: string): ModTick | undefined {
    return this.sessions.get(sessionId);
  }
}
