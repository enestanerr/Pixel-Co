// Setup of the agents other than Claude Code (docs/16 §3–§4, decision 0032 items 9–12, annex 11). Their
// adapter's `SetupSource` works out the texts; the engine reads the files, shows the difference, takes
// the consent, the backup and the undo, exactly as for Claude Code. These helpers are pure: they join an
// adapter's level 1 and level 2 plans into one, and turn what its inspection found into the status the
// routes report. Level 2 includes level 1, as for Claude Code: the level 2 plan is made on the texts
// level 1 leaves, so one file both touch (Gemini's `settings.json`) gets both changes in one write.
import {
  ADAPTERS,
  type AgentAdapter,
  type ChannelState,
  claudeCodeAdapter,
  type FileChange,
  type PlanNote,
  type SetupPlan,
  type SetupSource,
} from '@seyir/adapters';
import type { MessageKey } from '@seyir/core';

/** An adapter with a setup the engine drives through it: every one but Claude Code's. */
export type SetupAdapter = AgentAdapter & { setup: SetupSource };

export const SETUP_ADAPTERS: readonly SetupAdapter[] = ADAPTERS.filter(
  (a): a is SetupAdapter => a.kind !== claudeCodeAdapter.kind && a.setup !== undefined,
);

export function setupAdapter(kind: string): SetupAdapter | undefined {
  return SETUP_ADAPTERS.find((a) => a.kind === kind);
}

const CLOSING = new Set<MessageKey>(['setup.plan.restart', 'setup.plan.nothing', 'setup.undo.nothing']);

/** The notes without their closing line, then one closing line for the whole plan. */
export function closeSummary(notes: readonly PlanNote[], changed: boolean, nothing: MessageKey): PlanNote[] {
  return [...notes.filter((n) => !CLOSING.has(n.key)), changed ? { key: 'setup.plan.restart' } : { key: nothing }];
}

const sameNote = (a: PlanNote, b: PlanNote) => a.key === b.key && JSON.stringify(a.params) === JSON.stringify(b.params);

/** Notes of two plans, each once, in the order they came. */
export function uniqueNotes(...lists: readonly (readonly PlanNote[] | undefined)[]): PlanNote[] {
  const out: PlanNote[] = [];
  for (const list of lists) for (const n of list ?? []) if (!out.some((o) => sameNote(o, n))) out.push(n);
  return out;
}

/** The texts the files have once a plan is written: what level 2 is planned on. */
export function textsAfter(
  texts: Readonly<Record<string, string | undefined>>,
  files: readonly FileChange[],
): Record<string, string | undefined> {
  const out = { ...texts };
  for (const f of files) {
    if (f.after === undefined || !(f.file in out)) continue;
    out[f.file] = f.after === null ? undefined : f.after;
  }
  return out;
}

/**
 * Level 1 and level 2 as one plan. Each file gets level 2's text when level 2 changes it, else level 1's.
 * A blocked level 2 blocks the whole, as Claude Code's level 2 does, and gives its part to add by hand.
 */
export function joinLevels(one: SetupPlan, two: SetupPlan): SetupPlan {
  if (two.blocked) {
    return {
      files: [],
      summary: [],
      warnings: uniqueNotes(one.warnings, two.warnings),
      blocked: two.blocked,
      ...(two.after ? { after: two.after } : {}),
    };
  }
  const files: FileChange[] = one.files.map((f) => ({ ...f }));
  for (const f of two.files) {
    const at = files.find((g) => g.file === f.file);
    if (!at) files.push({ ...f });
    else if (f.after !== undefined) at.after = f.after;
  }
  const after = uniqueNotes(one.after, two.after);
  return {
    files,
    summary: [...one.summary, ...two.summary],
    warnings: uniqueNotes(one.warnings, two.warnings),
    ...(after.length > 0 ? { after } : {}),
  };
}

export interface AgentChannels {
  hooks: 'on' | 'partial' | 'off';
  telemetry?: 'on' | 'off' | 'foreign';
  mcp?: 'on' | 'stale' | 'off' | 'foreign';
}

/**
 * What an inspection found, in the words the routes use. Ours on another port or key is `partial` to
 * the adapter: for the MCP entry that is `stale`, as for Claude Code; telemetry that does not reach this
 * engine is `off`. A channel the adapter does not report (Codex writes no telemetry) is left out.
 */
export function channelsOf(state: Readonly<Record<string, ChannelState>>): AgentChannels {
  const hooks = state.hooks === 'on' || state.hooks === 'partial' ? state.hooks : 'off';
  const t = state.telemetry;
  const m = state.mcp;
  return {
    hooks,
    ...(t !== undefined ? { telemetry: t === 'on' || t === 'foreign' ? t : 'off' } : {}),
    ...(m !== undefined ? { mcp: m === 'partial' ? 'stale' : m } : {}),
  };
}

/** Level 1 once every hook is ours and current; level 2 once the MCP entry is too. */
export function levelOf(c: AgentChannels): 0 | 1 | 2 {
  if (c.hooks !== 'on') return 0;
  return c.mcp === 'on' ? 2 : 1;
}
