// Setup (docs/06 §6–§7, docs/12 §6): discovery, the plan with its difference, apply with a backup,
// and undo. Level 1 writes the agent's user settings file; level 2 also registers the MCP server in
// the agent's `.claude.json`; level 3 installs the plugin with the agent's own `plugin` commands and
// takes out of those files what the plugin brings itself (decision 0029 items 26–29); the contract
// writes a section into a project's instruction file. Every write and every command goes through
// `apply`, and only with the one-time id of a plan the person has seen (docs/18 §6). Nothing here
// starts an agent session: the agent's command runs only for its `plugin` subcommands. The other
// agents (Codex, Gemini CLI) get levels 1 and 2 through their adapter's setup (decision 0032 annex 11):
// the adapter works out the texts, and the same plan, apply, backup and undo write them.
import fs from 'node:fs';
import path from 'node:path';
import {
  type AdapterEnv,
  type AdapterKind,
  type SetupPlan as AgentPlan,
  CLAUDE_CODE_COMMAND,
  CLAUDE_CODE_TELEMETRY_ENV,
  type ClaudeCodeSettingsState,
  claudeCodeConfigDir,
  claudeCodeManagedSettingsPaths,
  type HookCommand,
  inspectClaudeCodeGuard,
  inspectClaudeCodeSettings,
  type PlanNote,
  type PluginCommand,
  planClaudeCodeGuard,
  planClaudeCodePluginSettings,
  planClaudeCodeSetup,
  planClaudeCodeUndo,
  pluginConfigInput,
  pluginInstallCommands,
  pluginUndoCommands,
  type SettingsPlan,
  type SetupInput,
} from '@seyir/adapters';
import {
  brand,
  type Clock,
  envVar,
  type IdSource,
  type Lang,
  type MessageKey,
  redact,
  type SetupKind,
  unifiedDiff,
} from '@seyir/core';
import { BACKUPS_DIR, TOKEN_FILE } from '../files.ts';
import { localRealpath, rootGuard } from '../map/roots.ts';
import { errorCode, type Logger } from '../runtime/log.ts';
import { CodeBook } from '../server/codes.ts';
import { isRemotePath, normalizeRoot } from '../sessions/project.ts';
import type { Store } from '../store/store.ts';
import {
  type AgentChannels,
  channelsOf,
  closeSummary,
  joinLevels,
  levelOf,
  SETUP_ADAPTERS,
  type SetupAdapter,
  setupAdapter,
  textsAfter,
  uniqueNotes,
} from './agents.ts';
import {
  CONTRACT_PLAN_FILES,
  claudeToolPrefix,
  INSTRUCTION_FILES,
  planContractAdd,
  planContractRemoval,
} from './contract.ts';
import { findOnPath } from './detect.ts';
import {
  backupFolder,
  backupStamp,
  fingerprint,
  linkKind,
  mib,
  nodeWriteOps,
  pruneBackups,
  readText,
  readTextUpTo,
  TooBig,
  type WriteOps,
  writeAtomic,
  writeBackupIn,
} from './files.ts';
import type { PluginRoute } from './heard.ts';
import {
  CLAUDE_JSON,
  claudeJsonPath,
  inspectMcpEntry,
  localShadows,
  type McpEntryPlan,
  type McpEntryState,
  manualMcpCommand,
  maskClaudeJson,
  PROJECT_MCP_JSON,
  planMcpRegistration,
  planMcpUndo,
  projectShadow,
} from './mcp-config.ts';
import {
  COMMAND_TIMEOUT_MS,
  type CommandRunner,
  commandRunnable,
  execFileRunner,
  findPluginRoot,
  isPluginRoot,
  MARKETPLACE_FILE,
} from './plugin.ts';

/** How long a plan waits for `apply` (docs/18 §6). */
export const PLAN_TTL_MS = 5 * 60 * 1000;
/**
 * The plugin channel is on while the mod asked for the band this recently (decision 0029 item 29);
 * the plugin's own hooks count as working while they were heard this recently.
 */
export const PLUGIN_SEEN_MS = 10 * 60 * 1000;

/**
 * What bash and PowerShell still read inside double quotes (`$`, the backtick), what cmd reads there
 * (`%`), the quotes themselves and a line break: a command holding one cannot be shown as a line the
 * person copies and gets the same command from.
 */
const SHELL_UNSAFE = /[$`%"'\r\n]/;

/** Whether `text` holds a character `SHELL_UNSAFE` names. */
export function shellUnsafe(text: string): boolean {
  return SHELL_UNSAFE.test(text);
}
const SETTINGS = 'settings.json';
/** Env names our setups added, so undo removes exactly those (docs/06 §7.3). */
const RECORD_KEY = 'setup.claude-code';
/** The plugin this engine installed (level 3), so undo uninstalls only that (decision 0029 item 28). */
const PLUGIN_KEY = 'setup.claude-code.plugin';
const HIDDEN = '«gizli»';
/** A project's instruction file is project text, not a secret (decision 0028). */
const PROJECT_FILE_MODE = 0o644;
/**
 * The largest files setup reads (a plan keeps what it read for minutes): a project's instruction
 * file and `.mcp.json`; the agent's settings file and `.claude.json`, which holds its history too.
 */
export const INSTRUCTION_FILE_MAX = 1024 * 1024;
export const AGENT_FILE_MAX = 8 * 1024 * 1024;
/** Known projects whose `.mcp.json` the status looks at, newest first; shadow warnings it shows. */
const SHADOW_PROJECTS = 20;
const SHADOW_NOTES = 5;
/** The status line and the other agents' hooks run the CLI, and there is no Node to run it (decision 0033). */
const NO_CLI: PlanNote = { key: 'setup.blocked.noNode' };
const TEMPORARY: PlanNote = { key: 'setup.blocked.temporary' };

/**
 * Whether the CLI runs from npx's cache (`…/_npx/<hash>/node_modules/…`, docs/21 §1). A status line
 * or hook command naming that path breaks once npm clears its cache, so neither is written from there
 * (decision 0033 item 31). The HTTP hooks, the telemetry and the MCP entry name no path.
 */
export function temporaryInstall(cli: string): boolean {
  return cli.split(/[\\/]+/).some((part) => part.toLowerCase() === '_npx');
}

/** Variables we write: their values may be shown (the token itself is hidden separately). */
const OURS = new Set<string>([envVar.token, ...CLAUDE_CODE_TELEMETRY_ENV]);
/** `"NAME": "value"` with a name in capitals: an environment variable in the settings file. */
const ENV_ENTRY = /("([A-Z][A-Z0-9_]*)"\s*:\s*)"(?:[^"\\]|\\.)*"/g;

/**
 * The user's own variables keep their names on screen but not their values: an API key there is
 * not a pattern the filter knows. Any `…_HEADERS` value is hidden whole, ours included (TH-06).
 */
export function maskEnvValues(text: string): string {
  return text.replace(ENV_ENTRY, (entry, head: string, name: string) =>
    OURS.has(name) && !name.endsWith('_HEADERS') ? entry : `${head}"${HIDDEN}"`,
  );
}

export interface SetupServiceOptions {
  store: Store;
  clock: Clock;
  ids: IdSource;
  token: string;
  port: () => number;
  /** The engine home; backups go to `<home>/backups`. */
  home: string;
  /** Where `CLAUDE_CONFIG_DIR` and PATH are read from. */
  env: Readonly<Record<string, string | undefined>>;
  /** The user's home folder, for `~/.claude` and `~/.claude.json`. */
  userHome: string;
  platform?: string;
  /** How the status line runs the CLI; defaults to `<cli> statusline`. */
  statusCommand?: string;
  /** Managed settings files read for the warnings; the platform's places by default. */
  managedPaths?: readonly string[];
  writeOps?: WriteOps;
  planTtlMs?: number;
  /** Every write and undo goes to the log too (docs/20 §5): the file and digests, never the text. */
  log?: Logger;
  /** Runs the level 3 commands (decision 0029 item 27): `execFile` without a shell when left out. */
  runner?: CommandRunner;
  commandTimeoutMs?: number;
  /** The folder that holds `.claude-plugin/marketplace.json`; found from the engine's own files when left out. */
  pluginRoot?: string;
  /** When the plugin's mod last asked for the band, and the version it gave (decision 0029 item 29). */
  plugin?: () => { at: number; version?: string } | undefined;
  /** When the plugin's own hooks or MCP entry (`?via=plugin`) last reached the engine (`PluginHeard`). */
  heard?: (route: PluginRoute) => number | undefined;
  /**
   * How the other agents' hooks start the forwarder: Node and the CLI's entry, both absolute (decision
   * 0032 items 6–7). Left out, their level 1 plan is blocked: nothing would run the hooks.
   */
  hookCommand?: HookCommand;
  /**
   * No Node on this computer to run the CLI (the desktop app, decision 0033): the status line and the
   * other agents' hooks, which run it, are blocked with a note saying so. Claude Code's levels 1–3
   * need no CLI (HTTP hooks, telemetry, the MCP entry, the plugin).
   */
  noCli?: boolean;
}

/** The setup state of an agent set up through its adapter: no status line, no plugin, no guard. */
export interface AgentSetupStateOf {
  agent: AdapterKind;
  installed: boolean;
  configDir: string;
  /** The first file its setup writes (Codex's `hooks.json`, Gemini's `settings.json`). */
  settingsFile: string;
  file: 'missing' | 'invalid' | 'ok';
  level: number;
  channels: AgentChannels;
  warnings: PlanNote[];
}

export interface AgentSetupState {
  agent: 'claude-code';
  installed: boolean;
  configDir: string;
  settingsFile: string;
  file: ClaudeCodeSettingsState['file'];
  level: number;
  channels: Pick<ClaudeCodeSettingsState, 'hooks' | 'telemetry' | 'statusLine'> & {
    mcp: McpEntryState;
    plugin: 'on' | 'off';
    /** The guard hooks (decision 0031 item 3), apart from the level. */
    guard: GuardHookState;
  };
  pluginVersion?: string;
  warnings: PlanNote[];
}

/** A command of a level 3 plan as shown: the agent's command by name, then its arguments. */
export interface PlannedCommand {
  argv: string[];
  note: PlanNote;
  stdin?: string[];
}

export interface PlannedFile {
  file: string;
  created: boolean;
  /** The file goes away (undo of a file that held nothing but the contract). */
  removed: boolean;
  /** Secrets hidden; empty when nothing changes. */
  diff: string;
}

export interface PlannedChange {
  agent: AdapterKind;
  kind: SetupKind;
  /** Absent for the agent's own files (levels 1 and 2). */
  target?: 'contract';
  planId?: string;
  expiresAt?: number;
  /** The first file of the plan, as level 1 has always shown it. */
  file: string;
  created: boolean;
  diff: string;
  /** Every file the plan writes, the first one included; empty when nothing changes. */
  files: PlannedFile[];
  /** Level 3: the commands, in the order they run, before any file is written. */
  commands?: PlannedCommand[];
  /** With `commands`: whether `apply` runs them, or the person does (decision 0029 item 27). */
  commandsBy?: 'engine' | 'person';
  summary: PlanNote[];
  warnings: PlanNote[];
  blocked?: PlanNote;
  /** What the person does by hand after the write, or in its place when blocked (the other agents). */
  after?: PlanNote[];
}

export interface WrittenFile {
  file: string;
  backup?: string;
  removed?: true;
}

export interface RanCommand {
  /** The program by its absolute path, then its arguments. */
  argv: string[];
  ok: boolean;
}

/** A copy of one of the agent's files, taken before a plan's commands ran (İ-03). */
export interface KeptCopy {
  file: string;
  backup: string;
}

export type ApplyResult =
  | {
      ok: true;
      agent: AdapterKind;
      kind: SetupKind;
      target?: 'contract';
      file: string;
      backup?: string;
      changeId: string;
      /** Present when the plan wrote more than one file, or removed one. */
      files?: WrittenFile[];
      /** The commands that ran, in order (level 3). */
      commands?: RanCommand[];
      /** With `commands`: the agent's files as they were before the commands ran. */
      backups?: KeptCopy[];
    }
  /** With `commands`: they all ran, then a file could not be written or had changed past redoing. */
  | { ok: false; reason: 'plan' | 'changed' | 'write'; commands?: RanCommand[]; backups?: KeptCopy[] }
  /**
   * The command at `index` failed: those before it ran (and are recorded as a change), the rest did
   * not, and this engine wrote no file; `backups` holds the agent's files as they were before.
   */
  | { ok: false; reason: 'command'; index: number; commands: RanCommand[]; backups?: KeptCopy[] };

/** One file of a plan as it is offered: its text now and the text it gets. */
interface Part {
  file: string;
  /** The name the difference and the backup use. */
  name: string;
  before: string | undefined;
  /** `undefined`: unchanged; `null`: removed. */
  after: string | null | undefined;
  /** Hides the person's values in the difference. */
  mask: (text: string) => string;
  /** Mode of the file when it is new. */
  newMode?: number;
  /** A link here stops the plan even when this file would not change (level 1's settings file). */
  linkStops?: true;
  /** The note that says the file is a link. */
  linkNote: (kind: 'symlink' | 'hardlink') => PlanNote;
  /** The same change made again on the text the plan's commands left (level 3). */
  redo?: Redo;
}

/**
 * The change of one file, made on its text as it is now: `undefined` when it can no longer be made
 * (the file is not JSON any more, say); `after: undefined` when nothing is left to change.
 */
type Redo = (text: string | undefined) => { after: string | undefined; settings?: SettingsPlan } | undefined;

interface PendingFile {
  file: string;
  name: string;
  /** Fingerprint of the text the plan was made from. */
  seen: string;
  after: string | null;
  newMode?: number;
  redo?: Redo;
}

/** The commands of a level 3 plan that `apply` runs, before any file is written. */
interface PendingRun {
  /** The agent's command as found on PATH: a program started without a shell. */
  program: string;
  commands: PluginCommand[];
  /** What the row of the change records: the plugin's install, or its removal. */
  kind: 'plugin' | 'plugin-undo';
  /** The marketplace file the plugin comes from: the row's file. */
  marketplace: string;
}

export type GuardHookState = 'on' | 'partial' | 'off';

interface Pending {
  /** The agent whose files the plan writes; absent for Claude Code. */
  agent?: AdapterKind;
  kind: SetupKind;
  target: 'agent' | 'contract';
  /** The guard plan's rows are kind `guard` and `guard-undo`, apart from level 1's (decision 0031 item 3). */
  row?: 'guard';
  files: PendingFile[];
  notes: MessageKey[];
  /** The level 1 plan, for the env names undo removes later. */
  settings?: SettingsPlan;
  run?: PendingRun;
}

/** What this engine has done with the plugin, so a later plan or undo runs only what is needed. */
interface PluginRecord {
  marketplace: boolean;
  plugin: boolean;
  root?: string;
}

/** A command's fixed name for the log and the record; its arguments are never logged. */
function stepOf(args: readonly string[]): string {
  if (args[1] === 'marketplace') return args[2] === 'add' ? 'marketplace-add' : 'marketplace-remove';
  return args[1] ?? 'unknown';
}

function kindOf(summary: string): unknown {
  try {
    return (JSON.parse(summary) as { kind?: unknown }).kind;
  } catch {
    return undefined;
  }
}

/** An adapter's plan that writes nothing, for the reason given. */
function blockedAgentPlan(blocked: PlanNote): AgentPlan {
  return { files: [], summary: [], warnings: [], blocked };
}

/** Notes of two plans as one: what each says, then one closing line for the whole. */
function joinNotes(first: readonly PlanNote[], more: readonly PlanNote[], changed: boolean, nothing: MessageKey) {
  const closing = new Set<MessageKey>(['setup.plan.restart', 'setup.plan.nothing', 'setup.undo.nothing']);
  return [
    ...first.filter((n) => !closing.has(n.key)),
    ...more,
    changed ? { key: 'setup.plan.restart' as const } : { key: nothing },
  ];
}

export class SetupService {
  private readonly opts: SetupServiceOptions;
  private readonly plans: CodeBook<Pending>;

  constructor(opts: SetupServiceOptions) {
    this.opts = opts;
    this.plans = new CodeBook({ clock: opts.clock, ttlMs: opts.planTtlMs ?? PLAN_TTL_MS });
  }

  private platform(): string {
    return this.opts.platform ?? process.platform;
  }

  configDir(): string {
    return path.resolve(claudeCodeConfigDir(this.opts.env, this.opts.userHome));
  }

  settingsFile(): string {
    return path.join(this.configDir(), SETTINGS);
  }

  /** Where level 2 registers the MCP server (docs/06 §6, decision 0028). */
  claudeJsonFile(): string {
    return path.resolve(claudeJsonPath(this.opts.env, this.opts.userHome));
  }

  private managed(): (string | undefined)[] {
    const paths = this.opts.managedPaths ?? claudeCodeManagedSettingsPaths(this.platform());
    return paths.map((p) => {
      try {
        return readText(p);
      } catch {
        return undefined;
      }
    });
  }

  private mcpState(): McpEntryState {
    try {
      return inspectMcpEntry(readTextUpTo(this.claudeJsonFile(), AGENT_FILE_MAX), this.opts.port(), this.opts.token);
    } catch {
      return 'off';
    }
  }

  /**
   * Entries under our name in the scopes Claude Code puts ahead of the user scope (docs/06 §6): the
   * local scope in `.claude.json` and a project's `.mcp.json`. For `root` only, or for the known
   * projects. The files are read as data; nothing in them is run or followed.
   */
  private shadows(root?: string): PlanNote[] {
    const name = brand.mcpServerName;
    const file = this.claudeJsonFile();
    const notes: PlanNote[] = [];
    let local: string[] = [];
    try {
      local = localShadows(readTextUpTo(file, AGENT_FILE_MAX));
    } catch {
      // unreadable or too big: nothing to tell from it
    }
    const at = root === undefined ? undefined : normalizeRoot(root);
    for (const dir of local) {
      if (at === undefined || normalizeRoot(dir) === at)
        notes.push({ key: 'setup.warn.mcpShadowed.local', params: { name, file, dir } });
    }
    const roots =
      root === undefined
        ? this.opts.store
            .projects()
            .map((p) => p.root)
            .slice(0, SHADOW_PROJECTS)
        : [root];
    for (const dir of roots) {
      if (isRemotePath(dir)) continue;
      try {
        if (projectShadow(readTextUpTo(path.join(dir, PROJECT_MCP_JSON), INSTRUCTION_FILE_MAX)))
          notes.push({ key: 'setup.warn.mcpShadowed.project', params: { name, dir } });
      } catch {
        // unreadable or too big: nothing to tell from it
      }
    }
    return notes;
  }

  status(): AgentSetupState {
    const file = this.settingsFile();
    const managed = this.managed();
    let state: ClaudeCodeSettingsState;
    let guard: GuardHookState = 'off';
    try {
      const text = readTextUpTo(file, AGENT_FILE_MAX);
      state = inspectClaudeCodeSettings(text, managed, {
        port: this.opts.port(),
        token: this.opts.token,
        ...(this.opts.statusCommand ? { statusCommand: this.opts.statusCommand } : {}),
      });
      guard = inspectClaudeCodeGuard(text, { port: this.opts.port(), token: this.opts.token });
    } catch {
      state = { ...inspectClaudeCodeSettings(undefined, managed), file: 'invalid' };
    }
    const mcp = this.mcpState();
    const warnings = [...state.warnings];
    if (mcp === 'stale') warnings.push({ key: 'setup.warn.mcpStale', params: { cli: brand.cli } });
    // Another server under our name ahead of ours: in those folders the agent talks to it instead.
    const shadows = this.shadows();
    warnings.push(...shadows.slice(0, SHADOW_NOTES));
    const last = this.opts.plugin?.();
    const plugin = this.pluginOn(last) ? 'on' : 'off';
    return {
      agent: 'claude-code',
      installed: findOnPath(CLAUDE_CODE_COMMAND, this.opts.env, this.platform()) !== undefined,
      configDir: this.configDir(),
      settingsFile: file,
      file: state.file,
      level: plugin === 'on' ? 3 : state.level === 1 && mcp === 'on' ? 2 : state.level,
      channels: {
        hooks: state.hooks,
        telemetry: state.telemetry,
        statusLine: state.statusLine,
        mcp: shadows.length > 0 ? 'foreign' : mcp,
        plugin,
        guard,
      },
      ...(last?.version !== undefined ? { pluginVersion: last.version } : {}),
      warnings,
    };
  }

  /** The plugin's mod asked for the band in the last ten minutes (decision 0029 item 29). */
  private pluginOn(last = this.opts.plugin?.()): boolean {
    return last !== undefined && this.opts.clock.now() - last.at <= PLUGIN_SEEN_MS;
  }

  /**
   * What of the plugin's own entries is shown to work (decision 0029 item 9 is not verified): its
   * hooks when one reached the engine in the last ten minutes; its MCP entry when it ever did (it is
   * called when a session starts) while the plugin is alive now, by its band or its hooks.
   */
  private pluginHeard(): { hooks: boolean; mcp: boolean } {
    const now = this.opts.clock.now();
    const hooksAt = this.opts.heard?.('hooks');
    const hooks = hooksAt !== undefined && now - hooksAt <= PLUGIN_SEEN_MS && now >= hooksAt;
    const mcp = (hooks || this.pluginOn()) && this.opts.heard?.('mcp') !== undefined;
    return { hooks, mcp };
  }

  /**
   * The environment and folder the agent's command runs with (TH-17): the person's home folder, never
   * the project the engine was started in, and on Windows without the current folder in the program
   * lookup of anything it starts in turn.
   */
  private commandPlace(): { cwd: string; env: Record<string, string | undefined> } {
    const env: Record<string, string | undefined> = { ...this.opts.env };
    if (this.platform() === 'win32') env.NoDefaultCurrentDirectoryInExePath = '1';
    return { cwd: this.opts.userHome, env };
  }

  /** The folder the plugin installs from, when it holds our marketplace file. */
  pluginRoot(): string | undefined {
    const given = this.opts.pluginRoot;
    if (given !== undefined) return isPluginRoot(given) ? path.resolve(given) : undefined;
    return findPluginRoot();
  }

  private pluginRecord(): PluginRecord {
    const value = this.opts.store.getSetting(PLUGIN_KEY) as Partial<PluginRecord> | undefined;
    return {
      marketplace: value?.marketplace === true,
      plugin: value?.plugin === true,
      ...(typeof value?.root === 'string' ? { root: value.root } : {}),
    };
  }

  /** The agent's command and who runs it: the engine for a program, the person for a wrapper or none. */
  private program(): { file: string | undefined; by: 'engine' | 'wrapper' | 'missing' } {
    const file = findOnPath(CLAUDE_CODE_COMMAND, this.opts.env, this.platform());
    return { file, by: commandRunnable(file) };
  }

  /**
   * The commands as shown: the engine's by the program's absolute path, the one `apply` starts; the
   * person's by the command's name, as they type it in their own terminal.
   */
  private shownCommands(
    commands: readonly PluginCommand[],
    by: 'engine' | 'person',
    program: string | undefined,
  ): PlannedCommand[] {
    const port = this.opts.port();
    const head = by === 'engine' && program !== undefined ? program : CLAUDE_CODE_COMMAND;
    return commands.map((c) => ({
      argv: [head, ...c.args],
      note:
        by === 'person' && c.stdin
          ? {
              key: 'setup.command.configure.byPerson',
              params: { port, tokenFile: path.join(this.opts.home, TOKEN_FILE) },
            }
          : c.note,
      ...(c.stdin ? { stdin: [...c.stdin] } : {}),
    }));
  }

  private settingsPart(text: string | undefined, plan: SettingsPlan): Part {
    return {
      file: this.settingsFile(),
      name: SETTINGS,
      before: text,
      after: plan.changed && plan.after !== undefined ? plan.after : undefined,
      mask: maskEnvValues,
      linkStops: true,
      linkNote: (kind) => ({ key: 'setup.blocked.link', params: { kind } }),
    };
  }

  private claudeJsonPart(text: string | undefined, after: string): Part {
    const port = this.opts.port();
    return {
      file: this.claudeJsonFile(),
      name: CLAUDE_JSON,
      before: text,
      after,
      mask: (s) => maskClaudeJson(s, port, HIDDEN),
      linkNote: (kind) => ({ key: 'setup.blocked.linkFile', params: { file: this.claudeJsonFile(), kind } }),
    };
  }

  private mcpNotes(m: McpEntryPlan): PlanNote[] {
    const port = this.opts.port();
    const manual: PlanNote = {
      key: 'setup.plan.mcp.manual',
      params: { command: manualMcpCommand(port), tokenFile: path.join(this.opts.home, TOKEN_FILE) },
    };
    if (m.outcome === 'add') return [{ key: 'setup.plan.mcp.add', params: { file: this.claudeJsonFile() } }, manual];
    if (m.outcome === 'update') return [{ key: 'setup.plan.mcp.update' }, manual];
    if (m.outcome === 'conflict') return [{ key: 'setup.plan.mcp.conflict', params: { name: brand.mcpServerName } }];
    return [];
  }

  /** A file setup reads, or the note that it is too big to be read (a plan keeps what it read). */
  private readUpTo(file: string, max: number): { ok: true; text: string | undefined } | { ok: false; note: PlanNote } {
    try {
      return { ok: true, text: readTextUpTo(file, max) };
    } catch (err) {
      if (!(err instanceof TooBig)) throw err;
      return { ok: false, note: { key: 'setup.blocked.tooBigFile', params: { file, max: mib(max) } } };
    }
  }

  /** Level 1, level 2 with the MCP entry (docs/06 §6), or level 3 with the plugin. Writes nothing. */
  plan(opts: { statusLine?: boolean; level?: 1 | 2 | 3 } = {}): PlannedChange {
    if (opts.statusLine === true && this.opts.noCli === true) {
      return this.offer('setup', 'agent', [], { summary: [], warnings: [], blocked: NO_CLI });
    }
    if (opts.statusLine === true && this.temporary()) {
      return this.offer('setup', 'agent', [], { summary: [], warnings: [], blocked: TEMPORARY });
    }
    if (opts.level === 3) return this.planPlugin(opts.statusLine ?? false);
    const read = this.readUpTo(this.settingsFile(), AGENT_FILE_MAX);
    if (!read.ok) return this.offer('setup', 'agent', [], { summary: [], warnings: [], blocked: read.note });
    const text = read.text;
    const settings = planClaudeCodeSetup({
      text,
      port: this.opts.port(),
      token: this.opts.token,
      statusLine: opts.statusLine ?? false,
      ...(this.opts.statusCommand ? { statusCommand: this.opts.statusCommand } : {}),
      managed: this.managed(),
      inheritedEnv: Object.keys(this.opts.env),
    });
    const parts = [this.settingsPart(text, settings)];
    let summary = settings.summary;
    let blocked = settings.blocked;
    let warnings = settings.warnings;
    if ((opts.level ?? 1) === 2 && !blocked) {
      const cj = this.readUpTo(this.claudeJsonFile(), AGENT_FILE_MAX);
      const m = cj.ok
        ? planMcpRegistration({
            text: cj.text,
            port: this.opts.port(),
            token: this.opts.token,
            file: this.claudeJsonFile(),
          })
        : undefined;
      if (!cj.ok) blocked = cj.note;
      else if (m?.blocked) blocked = m.blocked;
      else if (m) {
        if (m.after !== undefined) parts.push(this.claudeJsonPart(cj.text, m.after));
        const changed = parts.some((p) => p.after !== undefined);
        summary = joinNotes(settings.summary, this.mcpNotes(m), changed, 'setup.plan.nothing');
        warnings = [...warnings, ...this.shadows().slice(0, SHADOW_NOTES)];
      }
    }
    return this.offer('setup', 'agent', parts, { summary, warnings, blocked }, settings);
  }

  /**
   * Level 3 (decision 0029 items 26–29): the plugin's commands, then the settings file as level 3
   * wants it. Our level 1 hooks and level 2 MCP entry stay until the plugin's own are shown to work
   * (`pluginHeard`): Claude Code fills their address and key from `${user_config.*}`, which is not
   * verified (item 9), and taking ours out before that could leave sessions unwatched and the agent
   * without our tools. Meanwhile both sets of hooks report, and the engine counts an event that
   * comes through both once. A later plan takes the hooks out once the plugin's hooks were heard in
   * the last ten minutes, and the MCP entry once its MCP entry was. The token, the telemetry and the
   * status line stay. When the agent's command cannot be started without a shell, the person runs
   * the commands, and the files change only once the plugin runs. Writes nothing.
   */
  private planPlugin(statusLine: boolean): PlannedChange {
    const root = this.pluginRoot();
    if (root === undefined) {
      const blocked: PlanNote = { key: 'setup.blocked.pluginRoot', params: { file: MARKETPLACE_FILE } };
      return this.offer('setup', 'agent', [], { summary: [], warnings: [], blocked });
    }
    const read = this.readUpTo(this.settingsFile(), AGENT_FILE_MAX);
    if (!read.ok) return this.offer('setup', 'agent', [], { summary: [], warnings: [], blocked: read.note });
    const port = this.opts.port();
    const heard = this.pluginHeard();
    const input = {
      port,
      token: this.opts.token,
      statusLine,
      ...(this.opts.statusCommand ? { statusCommand: this.opts.statusCommand } : {}),
      managed: this.managed(),
      inheritedEnv: Object.keys(this.opts.env),
      keepHooks: !heard.hooks,
    };
    const settings = planClaudeCodePluginSettings({ ...input, text: read.text });
    if (settings.blocked) {
      return this.offer('setup', 'agent', [], { summary: [], warnings: settings.warnings, blocked: settings.blocked });
    }
    // Read even while the entry stays: the commands may write this file, so `apply` copies it first.
    const cj = this.readUpTo(this.claudeJsonFile(), AGENT_FILE_MAX);
    if (!cj.ok) return this.offer('setup', 'agent', [], { summary: [], warnings: settings.warnings, blocked: cj.note });
    const cjFile = this.claudeJsonFile();
    const mcp = planMcpUndo({ text: cj.text, file: cjFile });
    if (mcp.blocked && heard.mcp) {
      return this.offer('setup', 'agent', [], { summary: [], warnings: settings.warnings, blocked: mcp.blocked });
    }
    const ourMcp = !mcp.blocked && mcp.after !== undefined;

    const running = this.pluginOn();
    const record = this.pluginRecord();
    // While the mod is not heard from, every step runs again: the record says what this engine did,
    // not what is installed now (the person may have removed the plugin through /plugin). It only
    // guides undo and the plan's wording.
    const commands = running ? [] : pluginInstallCommands(root, port);
    const program = this.program();
    const by: 'engine' | 'person' = program.by === 'engine' ? 'engine' : 'person';
    const lead: PlanNote = running
      ? { key: 'setup.plan.plugin.running', params: { minutes: PLUGIN_SEEN_MS / 60_000 } }
      : record.plugin
        ? { key: 'setup.plan.plugin.installed', params: { root } }
        : { key: 'setup.plan.plugin.install', params: { root } };
    const shown =
      commands.length > 0 ? { commands: this.shownCommands(commands, by, program.file), commandsBy: by } : {};

    if (commands.length > 0 && by === 'person') {
      // A line the person copies must be the command it shows: a folder with a character their shell
      // reads inside quotes would make it another one.
      if (shellUnsafe(root)) {
        const blocked: PlanNote = { key: 'setup.blocked.pluginRootShell', params: { root } };
        return this.offer('setup', 'agent', [], { summary: [], warnings: settings.warnings, blocked });
      }
      const why: PlanNote =
        program.by === 'wrapper'
          ? { key: 'setup.plan.plugin.byPerson.wrapper', params: { file: program.file ?? CLAUDE_CODE_COMMAND } }
          : { key: 'setup.plan.plugin.byPerson.missing' };
      const summary = [lead, why, { key: 'setup.plan.plugin.again' as const }];
      return this.offer('setup', 'agent', [], { summary, warnings: settings.warnings }, undefined, undefined, shown);
    }

    const parts: Part[] = [
      {
        ...this.settingsPart(read.text, settings),
        redo: (text) => {
          const again = planClaudeCodePluginSettings({ ...input, text });
          if (again.blocked) return undefined;
          return { after: again.changed ? again.after : undefined, settings: again };
        },
      },
    ];
    if (heard.mcp && ourMcp && mcp.after !== undefined) {
      parts.push({
        ...this.claudeJsonPart(cj.text, mcp.after),
        redo: (text) => {
          const again = planMcpUndo({ text, file: cjFile });
          return again.blocked ? undefined : { after: again.after };
        },
      });
    }
    const changed = commands.length > 0 || parts.some((p) => p.after !== undefined);
    const summary: PlanNote[] = [
      lead,
      ...settings.summary,
      ...(heard.mcp && ourMcp ? [{ key: 'setup.plan.plugin.mcp' as const, params: { file: cjFile } }] : []),
      ...this.stayNotes(settings.keptHooks ?? 0, ourMcp && !heard.mcp, cjFile),
      { key: 'setup.plan.plugin.keep' },
      changed ? { key: 'setup.plan.restart' } : { key: 'setup.plan.nothing' },
    ];
    const run =
      commands.length > 0 && program.file !== undefined
        ? { program: program.file, commands, kind: 'plugin' as const, marketplace: path.join(root, MARKETPLACE_FILE) }
        : undefined;
    return this.offer('setup', 'agent', parts, { summary, warnings: settings.warnings }, settings, undefined, {
      ...shown,
      ...(run ? { run } : {}),
    });
  }

  /** What of ours stays until the plugin's own is heard: the hooks, the MCP entry, or both. */
  private stayNotes(hooks: number, mcp: boolean, file: string): PlanNote[] {
    if (hooks > 0 && mcp) return [{ key: 'setup.plan.plugin.stay', params: { file } }];
    if (hooks > 0) return [{ key: 'setup.plan.plugin.hooksStay', params: { count: hooks } }];
    if (mcp) return [{ key: 'setup.plan.plugin.mcpStays', params: { file } }];
    return [];
  }

  /**
   * Takes back levels 1 to 3: the plugin this engine installed, by its own commands first, then our
   * hooks (the guard entries among them), env names, status line and MCP entry, by name.
   */
  undo(): PlannedChange {
    const read = this.readUpTo(this.settingsFile(), AGENT_FILE_MAX);
    if (!read.ok) return this.offer('undo', 'agent', [], { summary: [], warnings: [], blocked: read.note });
    const text = read.text;
    const envNames = this.recordedEnv();
    const managed = this.managed();
    const undoSettings = (t: string | undefined) =>
      planClaudeCodeUndo({ text: t, ...(envNames ? { envNames } : {}), managed });
    const settings = undoSettings(text);
    const parts: Part[] = [
      {
        ...this.settingsPart(text, settings),
        redo: (t) => {
          const again = undoSettings(t);
          return again.blocked ? undefined : { after: again.changed ? again.after : undefined, settings: again };
        },
      },
    ];
    let summary = settings.summary;
    let blocked = settings.blocked;
    const cjFile = this.claudeJsonFile();
    const cj = blocked ? undefined : this.readUpTo(cjFile, AGENT_FILE_MAX);
    if (cj && !cj.ok) blocked = cj.note;
    else if (cj?.ok) {
      const cjText = cj.text;
      const m = planMcpUndo({ text: cjText, file: cjFile });
      if (m.blocked) blocked = m.blocked;
      else if (m.after !== undefined) {
        parts.push({
          ...this.claudeJsonPart(cjText, m.after),
          redo: (t) => {
            const again = planMcpUndo({ text: t, file: cjFile });
            return again.blocked ? undefined : { after: again.after };
          },
        });
        summary = joinNotes(
          settings.summary,
          [{ key: 'setup.undo.mcp', params: { file: cjFile } }],
          true,
          'setup.undo.nothing',
        );
      }
    }
    // The plugin: only what this engine installed is taken back by command (decision 0029 item 28).
    const record = this.pluginRecord();
    const commands = pluginUndoCommands().filter((c) =>
      stepOf(c.args) === 'uninstall' ? record.plugin : record.marketplace,
    );
    if (blocked || commands.length === 0) {
      if (!blocked && this.pluginOn()) {
        const changed = parts.some((p) => p.after !== undefined);
        summary = joinNotes([{ key: 'setup.undo.plugin.manual' }, ...summary], [], changed, 'setup.undo.nothing');
      }
      return this.offer('undo', 'agent', parts, { summary, warnings: settings.warnings, blocked }, settings);
    }
    const program = this.program();
    const by: 'engine' | 'person' = program.by === 'engine' ? 'engine' : 'person';
    const lead: PlanNote[] = [{ key: 'setup.undo.plugin' }];
    if (program.by === 'wrapper') {
      lead.push({ key: 'setup.plan.plugin.byPerson.wrapper', params: { file: program.file ?? CLAUDE_CODE_COMMAND } });
    } else if (program.by === 'missing') {
      lead.push({ key: 'setup.plan.plugin.byPerson.missing' });
    }
    summary = joinNotes([...lead, ...summary], [], true, 'setup.undo.nothing');
    const root = record.root ?? this.pluginRoot();
    const run =
      by === 'engine' && program.file !== undefined
        ? {
            program: program.file,
            commands,
            kind: 'plugin-undo' as const,
            marketplace: root === undefined ? this.settingsFile() : path.join(root, MARKETPLACE_FILE),
          }
        : undefined;
    return this.offer('undo', 'agent', parts, { summary, warnings: settings.warnings }, settings, undefined, {
      commands: this.shownCommands(commands, by, program.file),
      commandsBy: by,
      ...(run ? { run } : {}),
    });
  }

  // --- the guard hooks (A11, decision 0031 item 3) ---------------------------------------------

  /** Whether the guard hooks are in the user settings file for this engine (`GuardState.hook`). */
  guardState(): GuardHookState {
    try {
      return inspectClaudeCodeGuard(readTextUpTo(this.settingsFile(), AGENT_FILE_MAX), {
        port: this.opts.port(),
        token: this.opts.token,
      });
    } catch {
      return 'off';
    }
  }

  /**
   * Installs (`on`) or takes out the guard hooks: a plan of its own over the user settings file,
   * applied by `apply` like the others. Level 1–3 plans never touch these entries. Writes nothing.
   */
  planGuard(on: boolean): PlannedChange {
    const kind: SetupKind = on ? 'setup' : 'undo';
    const read = this.readUpTo(this.settingsFile(), AGENT_FILE_MAX);
    if (!read.ok) {
      return this.offer(
        kind,
        'agent',
        [],
        { summary: [], warnings: [], blocked: read.note },
        undefined,
        undefined,
        {},
        'guard',
      );
    }
    const settings = planClaudeCodeGuard({
      text: read.text,
      port: this.opts.port(),
      token: this.opts.token,
      on,
      managed: this.managed(),
    });
    // Only an install adds env names to the record (the token); taking out removes none.
    return this.offer(
      kind,
      'agent',
      [this.settingsPart(read.text, settings)],
      { summary: settings.summary, warnings: settings.warnings, blocked: settings.blocked },
      on ? settings : undefined,
      undefined,
      {},
      'guard',
    );
  }

  // --- the other agents, through their adapter (A12, decision 0032 annex 11) -------------------

  private adapterEnv(): AdapterEnv {
    return { env: this.opts.env, home: this.opts.userHome, platform: this.platform() };
  }

  /** The forwarder's two paths, when both are absolute and lasting; else nothing could start the hooks for long. */
  private hookCommand(): HookCommand | undefined {
    const c = this.opts.hookCommand;
    return c !== undefined && path.isAbsolute(c.node) && path.isAbsolute(c.cli) && !temporaryInstall(c.cli)
      ? c
      : undefined;
  }

  /** Whether this CLI runs from npx's cache. */
  private temporary(): boolean {
    const c = this.opts.hookCommand;
    return c !== undefined && temporaryInstall(c.cli);
  }

  /** Every file the agent's setup looks at, read up to what setup reads, with the input its adapter takes. */
  private agentInput(
    a: SetupAdapter,
  ): { ok: true; files: string[]; input: SetupInput } | { ok: false; files: string[]; note: PlanNote } {
    const env = this.adapterEnv();
    const files = a.setup.files(env);
    const texts: Record<string, string | undefined> = {};
    for (const file of files) {
      const read = this.readUpTo(file, AGENT_FILE_MAX);
      if (!read.ok) return { ok: false, files, note: read.note };
      texts[file] = read.text;
    }
    // Without the forwarder's paths an inspection finds ours out of date; a plan is blocked below.
    const command = this.hookCommand() ?? { node: '', cli: '' };
    return { ok: true, files, input: { env, port: this.opts.port(), token: this.opts.token, command, texts } };
  }

  /** What each agent set up through its adapter has now, in the registry's order. */
  agentStatuses(): AgentSetupStateOf[] {
    return SETUP_ADAPTERS.map((a) => this.agentStatus(a));
  }

  private agentStatus(a: SetupAdapter): AgentSetupStateOf {
    const env = this.adapterEnv();
    const found = a.detect(env);
    const files = a.setup.files(env);
    const settingsFile = files[0] ?? found.configDir;
    const base = { agent: a.kind, installed: found.installed, configDir: found.configDir, settingsFile };
    const none = { level: 0, channels: { hooks: 'off' as const } };
    let read: ReturnType<SetupService['agentInput']>;
    try {
      read = this.agentInput(a);
    } catch {
      return { ...base, ...none, file: 'invalid', warnings: [] };
    }
    if (!read.ok) return { ...base, ...none, file: 'invalid', warnings: [read.note] };
    const channels = channelsOf(a.setup.inspect(read.input));
    // What level 1 would tell: hooks switched off in the agent, a telemetry the environment overrides,
    // or why it could not write at all.
    const one = this.hookCommand() ? a.setup.plan(1, read.input) : undefined;
    return {
      ...base,
      file: read.input.texts[settingsFile] === undefined ? 'missing' : 'ok',
      level: levelOf(channels),
      channels,
      warnings: uniqueNotes(one?.warnings, one?.blocked ? [one.blocked] : []),
    };
  }

  /**
   * Level 1 (the hooks, and Gemini's telemetry) or level 2 (with the MCP entry) for an agent set up
   * through its adapter; undefined for one that is not. Level 2 is planned on the texts level 1
   * leaves, so it holds both. Writes nothing.
   */
  planAgent(kind: string, level: 1 | 2): PlannedChange | undefined {
    const a = setupAdapter(kind);
    if (!a) return undefined;
    const read = this.agentInput(a);
    if (!read.ok) return this.offerAgent(a, 'setup', read.files, {}, blockedAgentPlan(read.note));
    const { input } = read;
    if (this.opts.noCli === true) {
      return this.offerAgent(a, 'setup', read.files, input.texts, blockedAgentPlan(NO_CLI));
    }
    if (this.hookCommand() === undefined) {
      const note: PlanNote = this.temporary()
        ? TEMPORARY
        : { key: 'setup.blocked.hookCommand', params: { root: this.opts.hookCommand?.cli ?? '' } };
      return this.offerAgent(a, 'setup', read.files, input.texts, blockedAgentPlan(note));
    }
    const one = a.setup.plan(1, input);
    const plan =
      level === 2 && !one.blocked && a.setup.levels.includes(2)
        ? joinLevels(one, a.setup.plan(2, { ...input, texts: textsAfter(input.texts, one.files) }))
        : one;
    return this.offerAgent(a, 'setup', read.files, input.texts, plan);
  }

  /** Takes back what setup wrote for that agent, by name; the person's own entries stay. Writes nothing. */
  undoAgent(kind: string): PlannedChange | undefined {
    const a = setupAdapter(kind);
    if (!a) return undefined;
    const read = this.agentInput(a);
    if (!read.ok) return this.offerAgent(a, 'undo', read.files, {}, blockedAgentPlan(read.note));
    return this.offerAgent(a, 'undo', read.files, read.input.texts, a.setup.undo(read.input));
  }

  /**
   * An adapter's plan as an offer, through the same difference, plan id, backup and undo as Claude
   * Code's. Only the files it was given may be written: a change to any other is dropped. The part a
   * person adds by hand names the file that holds the key, never the key.
   */
  private offerAgent(
    a: SetupAdapter,
    kind: SetupKind,
    files: readonly string[],
    texts: Readonly<Record<string, string | undefined>>,
    plan: AgentPlan,
  ): PlannedChange {
    const token = this.opts.token;
    const parts: Part[] = [];
    for (const f of plan.files) {
      if (!files.includes(f.file)) continue;
      parts.push({
        file: f.file,
        name: `${a.kind}-${path.basename(f.file)}`,
        before: texts[f.file],
        after: f.after,
        mask: (s) => a.setup.mask(s, token),
        linkNote: (link) => ({ key: 'setup.blocked.linkFile', params: { file: f.file, kind: link } }),
      });
    }
    const changed = parts.some((p) => p.after !== undefined);
    const nothing: MessageKey = kind === 'setup' ? 'setup.plan.nothing' : 'setup.undo.nothing';
    const summary = plan.blocked ? [] : closeSummary(plan.summary, changed, nothing);
    const tokenFile = path.join(this.opts.home, TOKEN_FILE);
    const after = (plan.after ?? []).map((n) =>
      n.key === 'setup.manual.part' ? { ...n, params: { ...n.params, tokenFile } } : n,
    );
    return this.offer(
      kind,
      'agent',
      parts,
      { summary, warnings: uniqueNotes(plan.warnings), blocked: plan.blocked },
      undefined,
      undefined,
      { agent: a.kind, file: files[0] ?? a.detect(this.adapterEnv()).configDir, after },
    );
  }

  // --- the contract (docs/12 §6) ---------------------------------------------------------------

  /** The root a known project has; undefined for an id the store does not hold. */
  projectRoot(projectId: string): string | undefined {
    return this.opts.store.getProject(projectId)?.root;
  }

  /** Why nothing may be written under `root`, or undefined. Network paths are never touched. */
  private rootProblem(root: string): PlanNote | undefined {
    const guard = rootGuard({
      userHome: this.opts.userHome,
      engineHome: this.opts.home,
      env: this.opts.env,
      platform: this.platform(),
      realpath: localRealpath,
    });
    const refusal = guard.refusal(root);
    if (refusal === 'remote') return { key: 'setup.contract.refused.remote', params: { dir: root } };
    if (refusal) return { key: 'setup.contract.refused.broad', params: { dir: root } };
    try {
      if (fs.statSync(root).isDirectory()) return undefined;
    } catch {
      // missing
    }
    return { key: 'setup.contract.notFolder', params: { dir: root } };
  }

  private contractPart(root: string, name: string, before: string | undefined, after: string | null): Part {
    const file = path.join(root, name);
    return {
      file,
      name,
      before,
      after,
      mask: (s) => s,
      newMode: PROJECT_FILE_MODE,
      linkNote: () => ({ key: 'setup.contract.link', params: { file: name } }),
    };
  }

  private blockedContract(kind: SetupKind, root: string, blocked: PlanNote): PlannedChange {
    return this.offer(kind, 'contract', [], { summary: [], warnings: [], blocked }, undefined, root);
  }

  /** Adds or refreshes the section in the project's instruction file (docs/12 §6). Writes nothing. */
  planContract(root: string, lang: Lang): PlannedChange {
    const problem = this.rootProblem(root);
    if (problem) return this.blockedContract('setup', root, problem);
    let names: string[] = [];
    try {
      names = fs.readdirSync(root);
    } catch {
      return this.blockedContract('setup', root, { key: 'setup.contract.notFolder', params: { dir: root } });
    }
    const planFiles = CONTRACT_PLAN_FILES.filter((f) => names.includes(f));
    let name: string = INSTRUCTION_FILES[0];
    let before: string | undefined;
    for (const candidate of INSTRUCTION_FILES) {
      const text = this.instructionText(root, candidate);
      if (!text.ok) return this.blockedContract('setup', root, text.note);
      if (text.text !== undefined) {
        name = candidate;
        before = text.text;
        break;
      }
    }
    const plan = planContractAdd(before, { lang, prefix: claudeToolPrefix(), planFiles });
    if (plan.outcome === 'broken') {
      return this.blockedContract('setup', root, { key: 'setup.contract.broken', params: { file: name } });
    }
    if (plan.outcome === 'fenced') {
      return this.blockedContract('setup', root, { key: 'setup.contract.openFence', params: { file: name } });
    }
    const lead: Record<Exclude<typeof plan.outcome, 'broken' | 'fenced'>, MessageKey> = {
      create: 'setup.contract.create',
      add: 'setup.contract.add',
      update: 'setup.contract.update',
      present: 'setup.contract.present',
    };
    const summary: PlanNote[] = [{ key: lead[plan.outcome], params: { file: name } }];
    const parts: Part[] = [];
    if (plan.after !== undefined) {
      parts.push(this.contractPart(root, name, before, plan.after));
      summary.push({ key: plan.lang === 'tr' ? 'setup.contract.lang.tr' : 'setup.contract.lang.en' });
      if (planFiles.length > 0)
        summary.push({ key: 'setup.contract.planFiles', params: { files: planFiles.join(', ') } });
      summary.push({ key: 'setup.plan.restart' });
    }
    // The section sends the agent to our tools; another server under our name there would get its calls.
    return this.offer('setup', 'contract', parts, { summary, warnings: this.shadows(root) }, undefined, root);
  }

  /** A project's instruction file, read only up to `INSTRUCTION_FILE_MAX`. */
  private instructionText(
    root: string,
    name: string,
  ): { ok: true; text: string | undefined } | { ok: false; note: PlanNote } {
    try {
      return { ok: true, text: readTextUpTo(path.join(root, name), INSTRUCTION_FILE_MAX) };
    } catch (err) {
      if (!(err instanceof TooBig)) throw err;
      return {
        ok: false,
        note: { key: 'setup.contract.tooBig', params: { file: name, max: mib(INSTRUCTION_FILE_MAX) } },
      };
    }
  }

  /** A contract write still in force created `file`: it has no backup because nothing was there. */
  private contractCreated(file: string): boolean {
    return this.opts.store
      .setupChanges()
      .some((c) => c.file === file && c.undoneAt === undefined && !c.backupPath && kindOf(c.summary) === 'contract');
  }

  /** Takes the section out of every instruction file that holds it. Writes nothing. */
  undoContract(root: string): PlannedChange {
    const problem = this.rootProblem(root);
    if (problem) return this.blockedContract('undo', root, problem);
    const parts: Part[] = [];
    const summary: PlanNote[] = [];
    for (const name of INSTRUCTION_FILES) {
      const read = this.instructionText(root, name);
      if (!read.ok) return this.blockedContract('undo', root, read.note);
      const text = read.text;
      const removal = planContractRemoval(text);
      if (removal.outcome === 'broken') {
        return this.blockedContract('undo', root, { key: 'setup.contract.broken', params: { file: name } });
      }
      if (removal.after === undefined) continue;
      // A file left empty goes only when this product made it; one the person had stays, empty.
      const drop = removal.after === null && this.contractCreated(path.join(root, name));
      parts.push(this.contractPart(root, name, text, removal.after === null && !drop ? '' : removal.after));
      summary.push({ key: drop ? 'setup.contract.removeFile' : 'setup.contract.remove', params: { file: name } });
    }
    summary.push(parts.length > 0 ? { key: 'setup.plan.restart' } : { key: 'setup.contract.none' });
    return this.offer('undo', 'contract', parts, { summary, warnings: [] }, undefined, root);
  }

  // --- plan, apply ------------------------------------------------------------------------------

  private offer(
    kind: SetupKind,
    target: 'agent' | 'contract',
    parts: Part[],
    notes: { summary: PlanNote[]; warnings: PlanNote[]; blocked?: PlanNote | undefined },
    settings?: SettingsPlan,
    root?: string,
    level3: {
      commands?: PlannedCommand[];
      commandsBy?: 'engine' | 'person';
      run?: PendingRun;
      /** The other agents: whose files these are, the file named when none is part of the plan, and the steps by hand. */
      agent?: AdapterKind;
      file?: string;
      after?: PlanNote[];
    } = {},
    row?: 'guard',
  ): PlannedChange {
    let blocked = notes.blocked;
    for (const p of parts) {
      if (blocked) break;
      if (p.after === undefined && !p.linkStops) continue;
      const link = linkKind(p.file);
      if (link) blocked = p.linkNote(link);
    }
    // The primary file: the first that changes, else the first looked at.
    const first = (blocked ? undefined : parts.find((p) => p.after !== undefined)) ?? parts[0];
    const run = blocked ? undefined : level3.run;
    // The steps by hand stay when the adapter blocked the plan: then they are the way left (the part
    // to add). A file found to be a link here stops them too: they belong to a write that will not be.
    const after =
      level3.after && level3.after.length > 0 && (blocked === undefined || blocked === notes.blocked)
        ? level3.after
        : undefined;
    const base = {
      agent: level3.agent ?? ('claude-code' as const),
      kind,
      ...(target === 'contract' ? { target: 'contract' as const } : {}),
      file:
        first?.file ??
        level3.file ??
        (root !== undefined ? path.join(root, INSTRUCTION_FILES[0]) : this.settingsFile()),
      ...(!blocked && level3.commands && level3.commands.length > 0
        ? { commands: level3.commands, ...(level3.commandsBy ? { commandsBy: level3.commandsBy } : {}) }
        : {}),
      summary: blocked ? [] : notes.summary,
      warnings: notes.warnings,
      ...(blocked ? { blocked } : {}),
      ...(after ? { after } : {}),
    };
    const writes = blocked ? [] : parts.filter((p) => p.after !== undefined);
    if (writes.length === 0 && !run) return { ...base, created: false, diff: '', files: [] };
    const files: PlannedFile[] = writes.map((p) => ({
      file: p.file,
      created: p.before === undefined,
      removed: p.after === null,
      diff: this.hide(
        unifiedDiff(
          p.before === undefined ? undefined : p.mask(p.before),
          p.after === null || p.after === undefined ? undefined : p.mask(p.after),
          p.name,
        ),
      ),
    }));
    const issued = this.plans.issue({
      ...(level3.agent !== undefined ? { agent: level3.agent } : {}),
      kind,
      target,
      files: writes.map((p) => ({
        file: p.file,
        name: p.name,
        seen: fingerprint(p.before),
        after: p.after ?? null,
        ...(p.newMode !== undefined ? { newMode: p.newMode } : {}),
        ...(p.redo ? { redo: p.redo } : {}),
      })),
      notes: notes.summary.map((n) => n.key),
      ...(settings ? { settings } : {}),
      ...(run ? { run } : {}),
      ...(row ? { row } : {}),
    });
    const primary = files.find((f) => f.file === first?.file);
    return {
      ...base,
      planId: issued.code,
      expiresAt: issued.expiresAt,
      created: primary?.created ?? false,
      diff: primary?.diff ?? '',
      files,
    };
  }

  /** The difference goes on screen: the token, and anything secret-looking around it, is hidden. */
  private hide(diff: string): string {
    return redact(diff.split(this.opts.token).join(HIDDEN)).text;
  }

  /** Applies a plan that only writes files. A plan with commands goes through `applyPlan`. */
  apply(planId: string): ApplyResult {
    const pending = this.plans.take(planId);
    if (!pending || pending.run) return { ok: false, reason: 'plan' };
    const seen = this.readSeen(pending.files);
    if (!seen.ok) return seen;
    return this.write(pending, pending.files, seen.texts);
  }

  /**
   * Applies any plan. A level 3 plan first checks its files and copies the agent's settings file and
   * `.claude.json` (the commands may write them, İ-03), then runs its commands one by one; the first
   * that fails stops the rest, and no file is written. The commands may write the same files (the
   * agent records the plugin there), so each change is then made again on the text they left.
   */
  async applyPlan(planId: string): Promise<ApplyResult> {
    const pending = this.plans.take(planId);
    if (!pending) return { ok: false, reason: 'plan' };
    const seen = this.readSeen(pending.files);
    if (!seen.ok) return seen;
    const run = pending.run;
    if (!run) return this.write(pending, pending.files, seen.texts);

    // Nothing runs without the copies.
    const kept = this.keepAgentFiles();
    if (!kept.ok) return { ok: false, reason: kept.reason };
    const backups = kept.backups;
    const withBackups = backups.length > 0 ? { backups } : {};
    const runner = this.opts.runner ?? execFileRunner;
    const timeoutMs = this.opts.commandTimeoutMs ?? COMMAND_TIMEOUT_MS;
    const place = this.commandPlace();
    const ran: RanCommand[] = [];
    // Every step runs while the mod is silent (the plan does not trust the record). A step this
    // engine already did once may now fail as done (the marketplace is there, the plugin is in):
    // such a failure is kept as `ok: false` and the run goes on; any other failure stops it.
    const done = this.pluginRecord();
    for (const [index, command] of run.commands.entries()) {
      const input = command.stdin ? pluginConfigInput(this.opts.port(), this.opts.token) : undefined;
      let out: Awaited<ReturnType<CommandRunner['run']>>;
      try {
        out = await runner.run(run.program, command.args, {
          ...(input !== undefined ? { input } : {}),
          timeoutMs,
          cwd: place.cwd,
          env: place.env,
        });
      } catch {
        out = { ok: false, reason: 'start' };
      }
      const step = stepOf(command.args);
      ran.push({ argv: [run.program, ...command.args], ok: out.ok });
      this.opts.log?.({
        level: out.ok ? 'info' : 'error',
        msg: 'setup.command',
        step,
        code: out.ok ? 'ok' : out.reason === 'exit' ? `exit-${out.code ?? 'unknown'}` : (out.reason ?? 'unknown'),
      });
      const doneBefore = (step === 'marketplace-add' && done.marketplace) || (step === 'install' && done.plugin);
      if (!out.ok && !(doneBefore && out.reason === 'exit')) {
        // Those before it ran: a change of its own, in the list and known to undo (the record above).
        if (index > 0) this.recordRun(pending, run, this.opts.clock.now(), backups);
        return { ok: false, reason: 'command', index, commands: ran, ...withBackups };
      }
      if (out.ok) this.notePlugin(step, run);
    }

    // The commands ran: that is a change on its own, kept even when a file then cannot be written.
    const stopped = (reason: 'changed' | 'write'): ApplyResult => {
      this.recordRun(pending, run, this.opts.clock.now(), backups);
      return { ok: false, reason, commands: ran, ...withBackups };
    };
    const files: PendingFile[] = [];
    const texts: (string | undefined)[] = [];
    let settings = pending.settings;
    for (const f of pending.files) {
      let text: string | undefined;
      try {
        text = readTextUpTo(f.file, AGENT_FILE_MAX);
      } catch (err) {
        return stopped(err instanceof TooBig ? 'changed' : 'write');
      }
      if (linkKind(f.file)) return stopped('changed');
      let after: string | null | undefined = f.after;
      if (fingerprint(text) !== f.seen) {
        const again = f.redo?.(text);
        if (!again) return stopped('changed');
        after = again.after;
        if (again.settings && f.file === this.settingsFile()) settings = again.settings;
      }
      if (after === undefined) continue;
      files.push({ ...f, seen: fingerprint(text), after });
      texts.push(text);
    }
    return this.write({ ...pending, ...(settings ? { settings } : {}) }, files, texts, ran, backups);
  }

  /**
   * Copies of the agent's settings file and `.claude.json` as they are now, in one backup folder,
   * before any command runs; a file that is not there has nothing to copy. A file past what setup
   * reads, or a copy that cannot be written, stops the run before it starts.
   */
  private keepAgentFiles(): { ok: true; backups: KeptCopy[] } | { ok: false; reason: 'changed' | 'write' } {
    const now = this.opts.clock.now();
    const backups: KeptCopy[] = [];
    let folder: string | undefined;
    const files: Array<[string, string]> = [
      [this.settingsFile(), SETTINGS],
      [this.claudeJsonFile(), CLAUDE_JSON],
    ];
    for (const [file, name] of files) {
      let text: string | undefined;
      try {
        text = readTextUpTo(file, AGENT_FILE_MAX);
      } catch (err) {
        return { ok: false, reason: err instanceof TooBig ? 'changed' : 'write' };
      }
      if (text === undefined) continue;
      try {
        folder ??= backupFolder(path.join(this.opts.home, BACKUPS_DIR), backupStamp(now));
        backups.push({ file, backup: writeBackupIn(folder, name, text) });
      } catch (err) {
        this.opts.log?.({ level: 'error', msg: 'setup.backup', code: errorCode(err), file });
        return { ok: false, reason: 'write' };
      }
    }
    return { ok: true, backups };
  }

  /** The plan's files as they are now; any that changed since the plan, or became a link, stops it. */
  private readSeen(
    files: readonly PendingFile[],
  ): { ok: true; texts: (string | undefined)[] } | { ok: false; reason: 'changed' | 'write' } {
    const texts: (string | undefined)[] = [];
    for (const f of files) {
      let text: string | undefined;
      try {
        text = readTextUpTo(f.file, AGENT_FILE_MAX);
      } catch (err) {
        // Grown past what setup reads since the plan: a change like any other.
        if (err instanceof TooBig) return { ok: false, reason: 'changed' };
        return { ok: false, reason: 'write' };
      }
      // A file that became a link since the plan is a change too: writing would cut the link.
      if (fingerprint(text) !== f.seen || linkKind(f.file)) return { ok: false, reason: 'changed' };
      texts.push(text);
    }
    return { ok: true, texts };
  }

  /** What a command that finished well did to the plugin, kept so undo takes back only that. */
  private notePlugin(step: string, run: PendingRun): void {
    const record = this.pluginRecord();
    const root = run.kind === 'plugin' ? path.dirname(path.dirname(run.marketplace)) : record.root;
    const next: PluginRecord = {
      marketplace: step === 'marketplace-add' ? true : step === 'marketplace-remove' ? false : record.marketplace,
      plugin: step === 'install' ? true : step === 'uninstall' ? false : record.plugin,
      ...(root !== undefined ? { root } : {}),
    };
    this.opts.store.setSetting(PLUGIN_KEY, next);
  }

  private write(
    pending: Pending,
    files: readonly PendingFile[],
    current: readonly (string | undefined)[],
    ran?: RanCommand[],
    kept: readonly KeptCopy[] = [],
  ): ApplyResult {
    const now = this.opts.clock.now();
    const backups = path.join(this.opts.home, BACKUPS_DIR);
    const written: Array<WrittenFile & { before: string; after: string }> = [];
    let folder: string | undefined;
    let failed = false;
    for (const [i, f] of files.entries()) {
      const text = current[i];
      try {
        let backup: string | undefined;
        if (text !== undefined) {
          folder ??= backupFolder(backups, backupStamp(now));
          backup = writeBackupIn(folder, f.name, text);
        }
        if (f.after === null) {
          fs.rmSync(f.file);
          if (readText(f.file) !== undefined) throw new Error('still there');
        } else {
          writeAtomic(f.file, f.after, this.opts.writeOps ?? nodeWriteOps, f.newMode);
          if (readText(f.file) !== f.after) throw new Error('not written');
        }
        written.push({
          file: f.file,
          ...(backup ? { backup } : {}),
          ...(f.after === null ? { removed: true as const } : {}),
          before: f.seen,
          after: f.after === null ? 'missing' : fingerprint(f.after),
        });
      } catch (err) {
        this.opts.log?.({ level: 'error', msg: 'setup.write', code: errorCode(err), file: f.file });
        failed = true;
        break;
      }
    }
    try {
      pruneBackups(backups);
    } catch {
      // an old backup that cannot go yet goes next time
    }
    const changeIds = this.record(pending, written, now);
    const run = pending.run;
    // The commands are a change of their own: one row for them, on the marketplace file.
    if (run && ran) changeIds.push(this.recordRun(pending, run, now, kept));
    const copies = kept.length > 0 ? { backups: [...kept] } : {};
    const [head] = written;
    if (failed) return { ok: false, reason: 'write', ...(ran ? { commands: ran } : {}), ...copies };
    if (head === undefined && !(run && ran)) return { ok: false, reason: 'write' };
    // Commands alone (level 3 before the plugin is heard) wrote no file: an empty list says so.
    const show = written.length !== 1 || written.some((w) => w.removed);
    return {
      ok: true,
      agent: pending.agent ?? 'claude-code',
      kind: pending.kind,
      ...(pending.target === 'contract' ? { target: 'contract' as const } : {}),
      file: head?.file ?? run?.marketplace ?? this.settingsFile(),
      ...(head?.backup ? { backup: head.backup } : {}),
      changeId: changeIds[0] ?? '',
      ...(show
        ? {
            files: written.map((w) => ({
              file: w.file,
              ...(w.backup ? { backup: w.backup } : {}),
              ...(w.removed ? { removed: true as const } : {}),
            })),
          }
        : {}),
      ...(ran ? { commands: ran } : {}),
      ...copies,
    };
  }

  /**
   * The rows of a plan's commands, kind `plugin` or `plugin-undo`: one per agent file copied before
   * they ran (with its copy), then one on the marketplace file. An undo marks the install undone.
   */
  private recordRun(pending: Pending, run: PendingRun, now: number, kept: readonly KeptCopy[]): string {
    const { store } = this.opts;
    const summary = JSON.stringify({ agent: 'claude-code', kind: run.kind, notes: pending.notes });
    for (const k of kept) {
      const id = this.opts.ids.next();
      store.addSetupChange({ id, ts: now, file: k.file, backupPath: k.backup, summary });
      this.opts.log?.({ level: 'info', msg: 'setup.backup', file: k.file, change: id });
    }
    const changeId = this.opts.ids.next();
    store.addSetupChange({ id: changeId, ts: now, file: run.marketplace, summary });
    if (run.kind === 'plugin-undo') {
      for (const c of store.setupChanges()) {
        if (c.id !== changeId && c.undoneAt === undefined && kindOf(c.summary) === 'plugin') {
          store.markSetupChangeUndone(c.id, now);
        }
      }
    }
    this.opts.log?.({
      level: 'info',
      msg: run.kind === 'plugin' ? 'setup.applied' : 'setup.undone',
      file: run.marketplace,
      change: changeId,
    });
    return changeId;
  }

  /** One `setup_change` row and one log line per file written; the env record follows the settings. */
  private record(
    pending: Pending,
    written: ReadonlyArray<WrittenFile & { before: string; after: string }>,
    now: number,
  ): string[] {
    const { store } = this.opts;
    const settingsFile = this.settingsFile();
    const contract = pending.target === 'contract';
    // The guard plan's rows (decision 0031 item 3): its undo marks only guard rows undone.
    const guard = pending.row === 'guard';
    const rowKind = guard
      ? pending.kind === 'setup'
        ? 'guard'
        : 'guard-undo'
      : contract
        ? pending.kind === 'setup'
          ? 'contract'
          : 'contract-undo'
        : pending.kind;
    // The full undo takes the guard entries out of the settings file too, so it ends their rows as well.
    const undoes: readonly string[] = guard ? ['guard'] : contract ? ['contract'] : ['setup', 'guard'];
    const ids: string[] = [];
    for (const w of written) {
      const changeId = this.opts.ids.next();
      ids.push(changeId);
      const settings = !contract && w.file === settingsFile ? pending.settings : undefined;
      const env = settings ? (pending.kind === 'setup' ? settings.addedEnv : settings.removedEnv) : undefined;
      store.addSetupChange({
        id: changeId,
        ts: now,
        file: w.file,
        ...(w.backup ? { backupPath: w.backup } : {}),
        summary: JSON.stringify({
          agent: pending.agent ?? 'claude-code',
          kind: rowKind,
          notes: pending.notes,
          ...(env ? { env } : {}),
        }),
      });
      if (env && pending.kind === 'setup') {
        store.setSetting(RECORD_KEY, { env: [...new Set([...(this.recordedEnv() ?? []), ...env])] });
      } else if (env) {
        store.setSetting(RECORD_KEY, { env: [] });
      }
      if (pending.kind === 'undo') {
        for (const c of store.setupChanges()) {
          const was = kindOf(c.summary);
          if (c.id !== changeId && c.undoneAt === undefined && c.file === w.file && undoes.some((k) => k === was)) {
            store.markSetupChangeUndone(c.id, now);
          }
        }
      }
      this.opts.log?.({
        level: 'info',
        msg: pending.kind === 'setup' ? 'setup.applied' : 'setup.undone',
        file: w.file,
        change: changeId,
        before: w.before,
        after: w.after,
      });
    }
    return ids;
  }

  private recordedEnv(): string[] | undefined {
    const value = this.opts.store.getSetting(RECORD_KEY) as { env?: unknown } | undefined;
    const env = value?.env;
    return Array.isArray(env) && env.every((n) => typeof n === 'string') ? (env as string[]) : undefined;
  }
}
