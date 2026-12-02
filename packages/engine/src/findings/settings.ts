// The settings kept in the `setting` table (docs/18 §6): the outbound switches (docs/20 §6, decision
// 0025), and from A11 the guard levels, the budget thresholds and taking checkpoints by itself
// (decision 0031). All outbound switches start off; in A7 only the advisory query can be turned on,
// the others are read as off. A value that does not read back as its schema is its default.
import {
  BudgetSettings,
  CheckpointSettings,
  GUARD_DEFAULT_LEVELS,
  GUARD_DEFAULT_PUBLISH_BRANCHES,
  GuardSettings,
  type Settings,
  type SettingsPatch,
} from '@seyir/core';
import type { Store } from '../store/store.ts';

export const ADVISORIES_SETTING = 'outbound.advisories';
export const GUARD_SETTING = 'guard';
export const BUDGET_SETTING = 'budget';
export const CHECKPOINTS_SETTING = 'checkpoints';

export function defaultGuard(): GuardSettings {
  return { levels: { ...GUARD_DEFAULT_LEVELS }, publishBranches: [...GUARD_DEFAULT_PUBLISH_BRANCHES] };
}

function read<T>(
  store: Store,
  key: string,
  schema: { safeParse(v: unknown): { success: true; data: T } | { success: false } },
  fallback: () => T,
): T {
  try {
    const got = schema.safeParse(store.getSetting(key));
    return got.success ? got.data : fallback();
  } catch {
    return fallback();
  }
}

export function readSettings(store: Store): Settings {
  let advisories = false;
  try {
    advisories = store.getSetting(ADVISORIES_SETTING) === true;
  } catch {
    // an unreadable value is off
  }
  return {
    outbound: { advisories, describe: false, updates: false },
    guard: read(store, GUARD_SETTING, GuardSettings, defaultGuard),
    budget: read(store, BUDGET_SETTING, BudgetSettings, () => ({ thresholds: [] })),
    checkpoints: read(store, CHECKPOINTS_SETTING, CheckpointSettings, () => ({ auto: false })),
  };
}

/** Writes the patch and gives the settings after it. Guard levels merge; the threshold list is replaced whole. */
export function patchSettings(store: Store, patch: SettingsPatch): Settings {
  if (patch.outbound) store.setSetting(ADVISORIES_SETTING, patch.outbound.advisories);
  if (patch.guard) {
    const before = readSettings(store).guard;
    const guard: GuardSettings = {
      levels: { ...before.levels, ...patch.guard.levels },
      publishBranches: patch.guard.publishBranches ?? before.publishBranches,
    };
    store.setSetting(GUARD_SETTING, guard);
  }
  if (patch.budget) store.setSetting(BUDGET_SETTING, patch.budget);
  if (patch.checkpoints) store.setSetting(CHECKPOINTS_SETTING, patch.checkpoints);
  return readSettings(store);
}
