// Setup routes (docs/18 §6, docs/06 §7). `GET /setup` reports what is connected; the plan and
// undo routes compute a change and write nothing; `apply` writes a plan once, with the plan's
// one-time id as the confirmation code. The difference shown is filtered for secrets.
import { z } from 'zod';
import { AgentKind } from '../events/schema.ts';

/** A plain-language line: its catalog key, the values it was filled with, and the text. */
export const SetupNote = z.object({
  key: z.string(),
  params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  text: z.string(),
});
export type SetupNote = z.infer<typeof SetupNote>;

export const SetupChannels = z.object({
  hooks: z.enum(['on', 'partial', 'off']),
  /** Absent for an agent whose setup writes no telemetry (Codex, decision 0032 item 1). */
  telemetry: z.enum(['on', 'off', 'foreign']).optional(),
  /** Absent for an agent without a status line of ours (every agent but the first, docs/16 §1). */
  statusLine: z.enum(['on', 'wrapped', 'off', 'foreign']).optional(),
  /**
   * The MCP entry of level 2 (docs/06 §6): ours and current, ours on another port or key
   * (`stale`), or the name taken by another server (`foreign`).
   */
  mcp: z.enum(['on', 'stale', 'off', 'foreign']).optional(),
  /** The plugin's mod (level 3, decision 0029 item 29): `on` when it asked for the band in the last ten minutes. */
  plugin: z.enum(['on', 'off']).optional(),
  /** The guard hooks (A11, docs/15 §2.1): both installed, one of the two, or none. */
  guard: z.enum(['on', 'partial', 'off']).optional(),
});
export type SetupChannels = z.infer<typeof SetupChannels>;

export const SetupAgent = z.object({
  agent: AgentKind,
  /**
   * The agent is there, found by looking, never by running it: its command on PATH, or for the agents
   * set up through their adapter (decision 0032) their own folder.
   */
  installed: z.boolean(),
  /** From the agent's own data once it has sent some; unknown before that. */
  version: z.string().optional(),
  configDir: z.string(),
  settingsFile: z.string(),
  file: z.enum(['missing', 'invalid', 'ok']),
  level: z.number().int().min(0).max(3),
  channels: SetupChannels,
  /** The version the plugin's mod last reported (docs/13 §8). */
  pluginVersion: z.string().optional(),
  warnings: z.array(SetupNote),
});
export type SetupAgent = z.infer<typeof SetupAgent>;

export const SetupStatus = z.object({ agents: z.array(SetupAgent) });
export type SetupStatus = z.infer<typeof SetupStatus>;

/** The agents setup can connect: every one an adapter exists for (decision 0032). */
export const SetupAgentKind = AgentKind.exclude(['unknown']);
export type SetupAgentKind = z.infer<typeof SetupAgentKind>;

/**
 * Level 2 adds the MCP entry (A8); level 3 installs the plugin and takes out what it brings itself,
 * the level 1 hooks and the MCP entry (A9, decision 0029 items 26–29). Which agent has which level is
 * the engine's to say from its adapters (decision 0032 annex 11, 13): the core knows no agent (İ-10).
 */
export const SetupPlanRequest = z.object({
  agent: SetupAgentKind,
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  statusLine: z.boolean().optional(),
});
export type SetupPlanRequest = z.infer<typeof SetupPlanRequest>;

/**
 * The contract section of a project (docs/12 §6): `POST /projects/:id/contract/plan` and `…/undo`.
 * Without `root` the project is the one the engine knows by that id; with it (the command line,
 * for a folder the engine has not seen yet) the root must be absolute and hash to the same id.
 */
export const ContractPlanRequest = z.object({ root: z.string().min(1).max(4096).optional() });
export type ContractPlanRequest = z.infer<typeof ContractPlanRequest>;

export const SetupUndoRequest = z.object({ agent: SetupAgentKind });
export type SetupUndoRequest = z.infer<typeof SetupUndoRequest>;

export const SetupApplyRequest = z.object({ planId: z.string().min(1).max(128) });
export type SetupApplyRequest = z.infer<typeof SetupApplyRequest>;

export const SetupKind = z.enum(['setup', 'undo']);
export type SetupKind = z.infer<typeof SetupKind>;

/** What a plan writes: the agent's own files, or a project's instruction file (the contract). */
export const SetupTarget = z.enum(['agent', 'contract']);
export type SetupTarget = z.infer<typeof SetupTarget>;

export const SetupFileChange = z.object({
  file: z.string(),
  /** Unified difference, secrets hidden; empty when the file stays as it is. */
  diff: z.string(),
  created: z.boolean(),
});
export type SetupFileChange = z.infer<typeof SetupFileChange>;

/**
 * A command a level 3 plan runs (decision 0029 items 26–28): run without a shell, the program first.
 * The connection key is never among the arguments; a command that needs it reads it from its input.
 */
export const SetupCommand = z.object({
  argv: z.array(z.string().min(1)).min(1),
  /** The command as one line, to read or to copy. */
  text: z.string().min(1),
  /** What it does, in plain language. */
  note: SetupNote,
  /** The values it reads from its standard input, by name only (`port`, `token`). */
  stdin: z.array(z.string()).optional(),
});
export type SetupCommand = z.infer<typeof SetupCommand>;

/** Who runs a plan's commands: the engine on `apply`, or the person (decision 0029 item 27). */
export const SetupCommandsBy = z.enum(['engine', 'person']);
export type SetupCommandsBy = z.infer<typeof SetupCommandsBy>;

export const SetupPlan = z.object({
  agent: AgentKind,
  kind: SetupKind,
  /** Absent means `agent` (the level 1 shape). */
  target: SetupTarget.optional(),
  /** Present when there is something to write or run: good once, until `expiresAt`. */
  planId: z.string().optional(),
  expiresAt: z.number().int().nonnegative().optional(),
  changes: z.array(SetupFileChange),
  /** Level 3: the commands, in the order they run; before any file is written. */
  commands: z.array(SetupCommand).optional(),
  /** With `commands`: `person` when `apply` runs none of them and the person runs them. */
  commandsBy: SetupCommandsBy.optional(),
  summary: z.array(SetupNote),
  warnings: z.array(SetupNote),
  /** Why nothing may be written. */
  blocked: SetupNote.optional(),
  /**
   * What the person does by hand: after the write (approve the new hooks inside the agent), or, when
   * the file may not be written, in its place (the part to add, with a placeholder for the key).
   */
  after: z.array(SetupNote).optional(),
});
export type SetupPlan = z.infer<typeof SetupPlan>;

export const SetupWritten = z.object({
  file: z.string(),
  /** The copy taken before writing; absent when the file did not exist. */
  backup: z.string().optional(),
  /** The file was removed (undo of a file that held nothing but the contract section). */
  removed: z.boolean().optional(),
});
export type SetupWritten = z.infer<typeof SetupWritten>;

export const SetupApplied = z.object({
  agent: AgentKind,
  kind: SetupKind,
  target: SetupTarget.optional(),
  /** The first file written; `files` lists every one when a plan wrote more than one. */
  file: z.string(),
  /** The copy taken before writing; absent when the file did not exist. */
  backup: z.string().optional(),
  changeId: z.string(),
  files: z.array(SetupWritten).optional(),
  /**
   * The commands `apply` ran, in order. A step this engine had already done once may fail as done
   * (`ok: false`) and the run goes on (decision 0029 item 30). Any other one that fails stops the rest and
   * every file write: `apply` then answers `503` with `detail: command:<i>`, the failed one's place.
   */
  commands: z.array(z.object({ argv: z.array(z.string()), ok: z.boolean() })).optional(),
  /**
   * Level 3: the copies of the agent's settings file and `.claude.json` taken before the commands
   * ran, since the commands may write those files themselves (İ-03).
   */
  backups: z.array(z.object({ file: z.string(), backup: z.string() })).optional(),
});
export type SetupApplied = z.infer<typeof SetupApplied>;

/**
 * The `detail` of a `503` from `apply` when the command at `index` failed; those before it ran:
 * `command:<index>`, and `command:<index>:backup` when the agent's files were copied before the
 * commands ran.
 */
export const SETUP_COMMAND_FAILED = 'command:';
export const SETUP_BACKED_UP = ':backup';

/** The detail `apply` answers for the command at `index`. */
export function commandFailedDetail(index: number, backedUp: boolean): string {
  return `${SETUP_COMMAND_FAILED}${index}${backedUp ? SETUP_BACKED_UP : ''}`;
}

export function commandFailedAt(detail: string | undefined): number | undefined {
  if (detail === undefined || !detail.startsWith(SETUP_COMMAND_FAILED)) return undefined;
  const rest = detail.slice(SETUP_COMMAND_FAILED.length);
  const digits = rest.endsWith(SETUP_BACKED_UP) ? rest.slice(0, -SETUP_BACKED_UP.length) : rest;
  if (!/^\d{1,4}$/.test(digits)) return undefined;
  return Number(digits);
}

/** Whether the agent's files were copied before the failed command's run. */
export function commandFailedBackedUp(detail: string | undefined): boolean {
  return commandFailedAt(detail) !== undefined && detail?.endsWith(SETUP_BACKED_UP) === true;
}
