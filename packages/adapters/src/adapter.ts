// The adapter interface (docs/16 §2, decision 0032). One adapter per agent turns what that agent
// gives (hook bodies, telemetry, session files) into event drafts, and works out what its setup
// would write. The engine owns everything else: the receivers, the file reading, the difference,
// the consent, the backup and the undo. An adapter writes no file and never throws: what it does
// not know it skips.
import type { AgentKind, Draft, FormatCheck, Pricing } from '@seyir/core';
import type { ToolView } from './claude-code/hook-map.ts';
import type { ChannelState, PlanNote } from './claude-code/setup.ts';
import type { TranscriptStats } from './claude-code/transcript.ts';
import type { Json } from './json.ts';

/** The agents an adapter exists for: every `AgentKind` but `unknown`. */
export type AdapterKind = Exclude<AgentKind, 'unknown'>;

/** What the adapter reads its folders from. Tests give a temporary home and environment. */
export interface AdapterEnv {
  /** The environment the agent would see (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `GEMINI_CLI_HOME`). */
  env: Readonly<Record<string, string | undefined>>;
  /** The person's home folder. */
  home: string;
  /** `process.platform` of the machine: the hook command depends on the agent's shell. */
  platform: string;
}

/** What the agent can give at all (docs/16 §1). The interface shows a missing one as missing. */
export interface Capabilities {
  /** Live events through hooks. */
  hooks: boolean;
  /** Usage of each model request, a snapshot now and then, or none. */
  usage: 'per-request' | 'snapshot' | 'none';
  /** The agent's own limit percentages. */
  limits: boolean;
  /** Past sessions from the agent's files. */
  history: boolean;
  /** Days the agent keeps its session files before deleting them itself; absent when not known to. */
  historyDays?: number;
  mcp: boolean;
  /** A band and a panel inside the agent's own interface (the mod). */
  inSessionUi: boolean;
  /** The guard (docs/15): only where the agent can ask the person before a tool runs. */
  guard: boolean;
}

/** Live hooks: the route the agent's hooks reach, and how a body becomes drafts. */
export interface HookChannel {
  /** `/ingest/<kind>/hooks`. */
  path: string;
  /** Hook event names the setup installs. The receiver maps only these; any other body is dropped. */
  events: readonly string[];
  /** The format guard's look at a body (docs/06 §8): its name and the first missing field, no value. */
  check(payload: unknown): FormatCheck;
  map(payload: unknown): Draft[];
}

/** Telemetry over OTLP http/json. */
export interface OtlpChannel {
  /** The route prefix; the exporter adds `/v1/logs`, `/v1/metrics` and `/v1/traces`. */
  path: string;
  checkLogs(body: unknown): { checks: FormatCheck[]; version?: string };
  mapLogs(body: unknown): { draft: Draft; ts?: number }[];
}

/** A parser fed one line at a time. Lines it does not know lower the recognition rate, nothing else. */
export interface LineParser {
  push(line: string): void;
  finish(): { events: { draft: Draft; ts: number }[]; stats: TranscriptStats };
}

/** One of the agent's session files, as discovery found it. */
export interface HistoryFile {
  path: string;
  sessionId: string;
  /** Set for a subagent's own file. */
  agentId?: string;
  /** The project folder, when the file's place tells it (Gemini's `projects.json`); else the lines do. */
  cwd?: string;
  size: number;
  mtimeMs: number;
  /** Compressed with zstd: read whole and only once, never continued from a byte offset. */
  compression?: 'zstd';
  /** Later lines can change earlier ones (`$rewindTo`): read whole each time the file changes. */
  whole?: true;
}

/** Past sessions (docs/06 §5): only `seyir import` reads these files. */
export interface HistorySource {
  discover(env: AdapterEnv): HistoryFile[];
  /** `continued`: reading resumes inside a file already imported. */
  parser(file: HistoryFile, continued: boolean): LineParser;
  /**
   * A session the hooks watched is not imported again: the hook mapper makes its own tool ids, so the
   * file's events would not dedupe against the live ones (Gemini, decision 0032 annex 9).
   */
  skipWatched?: true;
}

/**
 * A session file the engine reads live, because the agent gives some number nowhere else (Codex's
 * usage and limits, decision 0032 item 1). The path comes from an untrusted hook body.
 */
export interface LiveFile {
  /** The path the hook body names, or undefined. */
  pathOf(payload: unknown): string | undefined;
  /** Whether this path may be read at all: inside the agent's own session folders, the right extension. */
  allowed(path: string, env: AdapterEnv): boolean;
  /** One reader per file; it keeps what it needs between lines and returns the drafts each line gives. */
  reader(sessionId: string): LiveReader;
}

export interface LiveReader {
  push(line: string): { draft: Draft; ts: number }[];
  stats(): TranscriptStats;
}

/** How the agent's hooks start the forwarder (decision 0032 items 6, 7). */
export interface HookCommand {
  /** Absolute path of Node. */
  node: string;
  /** Absolute path of the CLI's entry file. */
  cli: string;
}

export interface SetupInput {
  env: AdapterEnv;
  port: number;
  token: string;
  command: HookCommand;
  /** The files the plan reads (`SetupSource.files`), as text now; undefined when absent. */
  texts: Readonly<Record<string, string | undefined>>;
}

/** One file of a plan: the text it gets, `null` to remove it, `undefined` when it stays as it is. */
export interface FileChange {
  file: string;
  after: string | null | undefined;
}

export interface SetupPlan {
  files: FileChange[];
  summary: PlanNote[];
  warnings: PlanNote[];
  /** Why nothing may be written (not strict JSON, a foreign table, a shape Seyir does not know). */
  blocked?: PlanNote;
  /** What the person still does by hand after the files are written (Codex: approve the hooks). */
  after?: PlanNote[];
}

/** Setup of the agent's own files (docs/06 §7): level 1 the hooks and telemetry, level 2 the MCP entry. */
export interface SetupSource {
  /** Every file a plan or an inspection reads, absolute. */
  files(env: AdapterEnv): string[];
  inspect(input: SetupInput): Record<string, ChannelState>;
  plan(level: 1 | 2, input: SetupInput): SetupPlan;
  /** Removes only what Seyir wrote; the person's own entries stay. */
  undo(input: SetupInput): SetupPlan;
  /** Hides the token and the person's own values in a file's text, for the difference. */
  mask(text: string, token: string): string;
  /** The levels this interface plans; Claude Code's levels 2 and 3 stay in the engine's own setup code. */
  levels: readonly (1 | 2)[];
}

export interface Detection {
  /** The agent's folder exists. Nothing is started to find out. */
  installed: boolean;
  configDir: string;
}

export interface AgentAdapter {
  kind: AdapterKind;
  /** The agent's name as its maker writes it; the catalogs carry none. */
  displayName: string;
  capabilities: Capabilities;
  detect(env: AdapterEnv): Detection;
  /**
   * The agent's own files the map never reads or serves and the guard counts as sensitive, wherever
   * they sit (decision 0022 item 5): its settings, sign-in and session files. Tested against a path
   * with forward slashes, in lower case; no `g` flag.
   */
  privateFiles: readonly RegExp[];
  /**
   * The agent's own folders and files as the environment names them (decision 0022 items 1, 3): never
   * a project root, never walked, watched or served under one. Paths of `env.platform`'s flavour.
   */
  ownPaths(env: AdapterEnv): string[];
  hooks?: HookChannel;
  otlp?: OtlpChannel;
  history?: HistorySource;
  live?: LiveFile;
  setup?: SetupSource;
  /** Model id to price; a table that knows nothing leaves every cost unknown (İ-05). */
  pricing: Pricing;
  /** The agent's tool name and input as a common tool class (docs/16 §2). */
  describeTool(tool: string, input: Json): ToolView;
}
