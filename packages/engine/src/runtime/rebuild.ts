// `doctor --rebuild` (docs/05 §5, "Yeniden kurulabilirlik"): session summaries and usage
// rollups written again from the stored events, with the rules the running engine uses. Only
// while the engine is stopped: the engine holds the store, and two writers would race. The
// rebuild holds the engine's lock for as long as it writes, so an engine started meanwhile is
// refused instead of writing summaries the rebuild then overwrites with an older picture (G4).
import path from 'node:path';
import { claudeCodePricingWith } from '@seyir/adapters';
import type { Clock } from '@seyir/core';
import { SeyirError } from '../errors.ts';
import { DB_FILE } from '../files.ts';
import { SystemClock } from '../ids.ts';
import { SessionTracker } from '../sessions/tracker.ts';
import { SqliteStore } from '../store/sqlite-store.ts';
import { readConfig } from './config.ts';
import { releaseLock, takeLock } from './lock.ts';

export interface RebuildResult {
  sessions: number;
  events: number;
}

/** Rebuilds the derived tables of the store in `home`; throws `already-running` while an engine runs. */
export function rebuildStore(
  home: string,
  opts: {
    clock?: Clock;
    /** Called once the lock is held, before the store opens (tests look at the lock here). */
    onLocked?: () => void;
  } = {},
): RebuildResult {
  const clock = opts.clock ?? new SystemClock();
  const lock = takeLock(home, {
    pid: process.pid,
    port: 0,
    startedAt: clock.now(),
    version: 'rebuild',
    maintenance: true,
  });
  if (!lock.ok) {
    throw new SeyirError('already-running', 'an engine is already running', String(lock.holder?.port ?? ''));
  }
  try {
    opts.onLocked?.();
    return rebuildLocked(home, clock);
  } finally {
    releaseLock(home, process.pid);
  }
}

function rebuildLocked(home: string, clock: Clock): RebuildResult {
  const store = SqliteStore.open(path.join(home, DB_FILE), { clock });
  try {
    let failure: unknown;
    const tracker = new SessionTracker({
      store,
      clock,
      // The same prices the running engine uses, the person's rows included (docs/07 §5).
      pricing: claudeCodePricingWith(readConfig(home).prices),
      tzOffsetMinutes: () => -new Date(clock.now()).getTimezoneOffset(),
      onError: (err) => {
        failure ??= err;
      },
    });
    const result = tracker.rebuild();
    if (failure !== undefined) throw failure;
    return result;
  } finally {
    store.close();
  }
}
