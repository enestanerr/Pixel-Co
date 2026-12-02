// Shared append rule for every Store implementation (docs/05 §4–5): an id already stored
// is a replay and changes nothing; an event with a stored dedupe key only fills in what
// the stored one lacks (or takes over when its channel ranks higher); anything else is new.
import { mergeDuplicate, type SeyirEvent } from '@seyir/core';
import type { AppendOutcome } from './store.ts';

export interface AppendDecision {
  outcome: AppendOutcome;
  event: SeyirEvent;
  write: 'insert' | 'update' | 'none';
}

export function decideAppend(
  incoming: SeyirEvent,
  sameId: SeyirEvent | undefined,
  sameKey: SeyirEvent | undefined,
): AppendDecision {
  if (sameId) return { outcome: 'duplicate', event: sameId, write: 'none' };
  if (sameKey) {
    const merged = mergeDuplicate(sameKey, incoming);
    return merged
      ? { outcome: 'merged', event: merged, write: 'update' }
      : { outcome: 'duplicate', event: sameKey, write: 'none' };
  }
  return { outcome: 'inserted', event: incoming, write: 'insert' };
}

/** What a JSON column round-trip leaves of a value: no undefined fields, no shared references. */
export function jsonClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
