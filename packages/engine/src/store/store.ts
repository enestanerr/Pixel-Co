// The Store port (docs/04 §4, docs/05 §5). One writer: the engine. Events are append-only;
// the only update is adding missing fields when the same fact arrives twice (docs/05 §4).
import type {
  AgentKind,
  Channel,
  Checkpoint,
  CheckpointDetail,
  CheckpointGit,
  CheckpointMap,
  CheckpointPart,
  CheckpointScores,
  CheckpointUsage,
  Finding,
  ProjectMap,
  Provenance,
  QueuedTask,
  ScorePoint,
  SeyirEvent,
} from '@seyir/core';
import type { IndexedFile } from '@seyir/mapper';

export type AppendOutcome = 'inserted' | 'merged' | 'duplicate';

export interface AppendResult {
  outcome: AppendOutcome;
  /** The event as it is stored after this call. */
  event: SeyirEvent;
}

export interface EventQuery {
  sessionId?: string;
  kinds?: readonly string[];
  /** Inclusive lower bound on `ts`. */
  since?: number;
  /** Exclusive upper bound on `ts`. */
  until?: number;
  /** Only events whose id sorts before this id (API paging, docs/18 §1). */
  before?: string;
  /** Only events after this one in `ts-asc` order: later, or as late with a later id (export paging). */
  after?: { ts: number; id: string };
  limit?: number;
  /** `ts-asc` (default) replays in time order; `id-desc` pages the newest first. */
  order?: 'ts-asc' | 'id-desc';
}

export interface ProjectRow {
  /** Digest of the root path. */
  id: string;
  root: string;
  name: string;
  firstSeen: number;
  lastSeen: number;
}

export interface SessionRow {
  id: string;
  projectId?: string;
  agent: AgentKind;
  cwd?: string;
  title?: string;
  model?: string;
  startedAt: number;
  endedAt?: number;
  state: string;
  /** Last reducer output; reproducible from events. */
  summary?: unknown;
}

export interface SessionQuery {
  projectId?: string;
  /** Only the sessions that come after this one in the listing order (API paging). */
  before?: string;
  limit?: number;
}

export interface UsageQuery {
  projectId?: string;
  /** Inclusive `YYYY-MM-DD` bounds. */
  from?: string;
  to?: string;
}

export interface ProjectStats {
  sessions: number;
  agents: AgentKind[];
}

/** Migrations the current build applies; MemoryStore reports the same version. */
export const STORE_VERSION = 9;

/** What a checkpoint carries besides its record (migration 9), each a copy of that moment; any may be absent. */
export interface CheckpointParts {
  git?: CheckpointGit;
  scorecard?: CheckpointScores;
  map?: CheckpointMap;
  usage?: CheckpointUsage;
}

/** A checkpoint the store let go for space, and whether it named a git reference (to delete with it). */
export interface DroppedCheckpoint {
  id: string;
  ref: boolean;
}

/** What `file_index` keeps of one file (docs/05 §5): enough to skip it when it did not change. */
export type FileIndexRow = IndexedFile;

export interface UsageRollupRow {
  sessionId: string;
  model: string;
  /** `YYYY-MM-DD`. */
  day: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  /** Undefined when a model has no known price; never written as zero (docs/07 §5). */
  costUsd?: number;
  /** The single channel the totals were counted from (docs/05 §4). */
  sourceChannel: Channel;
  /** Where the cost came from; rows written before it was kept have none (İ-05). */
  costProvenance?: Provenance;
}

export interface LimitSampleRow {
  ts: number;
  kind: string;
  usedPct: number;
  resetsAt?: number;
  agent: AgentKind;
  /** The channel that measured it; absent on rows stored before migration 2. */
  channel?: Channel;
}

export interface SetupChangeRow {
  id: string;
  ts: number;
  file: string;
  backupPath?: string;
  summary: string;
  undoneAt?: number;
}

export type ForecastCheckKind = 'step' | 'limit';

/** A forecast kept with the moment it was made, and later what came true (docs/09 §9). */
export interface ForecastCheckRow {
  id: string;
  kind: ForecastCheckKind;
  /** What was forecast: a project's step (`project|source|id|title`) or a limit window (`agent|kind`). */
  subject: string;
  /** The step's project; absent for a limit window, which is the account's. */
  projectId?: string;
  madeAt: number;
  /** The range given, as durations from `madeAt` (ms). */
  low: number;
  mid: number;
  high?: number;
  /** A limit window's reset when the forecast was made: it settles by then. */
  resetsAt?: number;
  /** What came true, as a duration from `madeAt`; absent while the check is open. */
  actual?: number;
  /** The window reset before it filled: `actual` is the time to the reset. */
  censored?: boolean;
  settledAt?: number;
}

export interface ForecastOutcome {
  actual: number;
  censored: boolean;
  at: number;
}

/** Where a session went (docs/10 §11), kept when it ended; dropped with the events (retention). */
export interface TrailRow {
  sessionId: string;
  projectId: string;
  endedAt: number;
  /** The trail as the heat service writes it; read back through its schema. */
  trail: unknown;
}

/** A finding with its project: a finding's id is unique within its project only (decision 0025). */
export interface FindingRow {
  projectId: string;
  finding: Finding;
}

/**
 * A queued task (docs/12 §5) and the text the agent gets through the MCP tool, when it differs: a task
 * drafted from findings carries its quotes inside data markers there (docs/12 §7).
 */
export interface QueuedTaskRow {
  task: QueuedTask;
  agentText?: string;
}

export interface Store {
  /** Highest migration applied (MemoryStore reports the same number). */
  schemaVersion(): number;

  append(event: SeyirEvent): AppendResult;
  /** Same as `append` for each event, in one transaction where the store has one. */
  appendMany(events: readonly SeyirEvent[]): AppendResult[];
  getEvent(id: string): SeyirEvent | undefined;
  events(query?: EventQuery): SeyirEvent[];
  countEvents(query?: Pick<EventQuery, 'sessionId' | 'kinds' | 'since' | 'until'>): number;
  /** Retention: deletes events with `ts` before the cutoff; derived tables stay. */
  purgeEvents(before: number): number;

  upsertProject(row: ProjectRow): void;
  getProject(id: string): ProjectRow | undefined;
  projects(): ProjectRow[];

  upsertSession(row: SessionRow): void;
  getSession(id: string): SessionRow | undefined;
  /** Newest first by `startedAt`, then by id. */
  sessions(query?: SessionQuery): SessionRow[];
  /** Session count and the agents seen in one project. */
  projectStats(projectId: string): ProjectStats;

  upsertUsage(row: UsageRollupRow): void;
  usage(sessionId?: string): UsageRollupRow[];
  /** Rollup rows of a project's sessions within a day range, by session, day and model. */
  usageRange(query: UsageQuery): UsageRollupRow[];

  addLimitSample(row: LimitSampleRow): void;
  limitSamples(kind?: string, since?: number): LimitSampleRow[];
  /** The newest sample of each kind, by kind. */
  latestLimitSamples(): LimitSampleRow[];

  addSetupChange(row: SetupChangeRow): void;
  setupChanges(): SetupChangeRow[];
  markSetupChangeUndone(id: string, at: number): boolean;

  /** Keeps a forecast; false when one with the same id is kept already. */
  addForecastCheck(row: ForecastCheckRow): boolean;
  /** Forecasts still waiting for what comes true, oldest first. */
  openForecastChecks(kind: ForecastCheckKind, projectId?: string): ForecastCheckRow[];
  /** Sets what came true; false when the check is unknown or settled already. */
  settleForecastCheck(id: string, outcome: ForecastOutcome): boolean;
  /** Forecasts whose outcome is known, the newest settled first. */
  settledForecastChecks(kind: ForecastCheckKind, projectId?: string, limit?: number): ForecastCheckRow[];
  /** Retention: open checks made before `openBefore`, settled ones settled before `settledBefore`. */
  pruneForecastChecks(openBefore: number, settledBefore: number): number;

  getSetting(key: string): unknown;
  setSetting(key: string, value: unknown): void;

  /** Keeps the project's map in place of the one before (docs/05 §5). */
  saveMap(projectId: string, map: ProjectMap): void;
  latestMap(projectId: string): ProjectMap | undefined;
  /** Writes `rows` and removes `removed` in one transaction; `replace` drops the project's other rows first. */
  writeFileIndex(projectId: string, rows: readonly FileIndexRow[], removed: readonly string[], replace?: boolean): void;
  /** The project's rows, in path order. */
  fileIndex(projectId: string): FileIndexRow[];

  /** Keeps a session's trail in place of the one before. */
  saveTrail(row: TrailRow): void;
  trail(sessionId: string): TrailRow | undefined;
  /** Retention: the trails of sessions that ended before the cutoff. */
  purgeTrails(before: number): number;
  /** The kept trails of a project's sessions, the latest ended first. */
  trailsOf(projectId: string, limit?: number): TrailRow[];

  /** The project's findings, by id; a row that no longer reads as a finding is left out. */
  findings(projectId: string): Finding[];
  /** Every project's finding with this id. */
  findingsById(id: string): FindingRow[];
  /** Puts these in place of all the project's findings, in one transaction. */
  replaceFindings(projectId: string, findings: readonly Finding[]): void;
  /** Writes one finding in place of the project's finding with its id. */
  putFinding(projectId: string, finding: Finding): void;
  /** The project's scorecard points, oldest first. */
  scoreHistory(projectId: string): ScorePoint[];
  /** Keeps a point; only the project's newest `SCORE_HISTORY_MAX` stay. */
  addScorePoint(projectId: string, point: ScorePoint): void;

  /** Writes a queued task in place of the one with its id. */
  putQueuedTask(row: QueuedTaskRow): void;
  queuedTask(id: string): QueuedTaskRow | undefined;
  /** The project's queued tasks, newest first; a row that no longer reads as a task is left out. */
  queuedTasks(projectId: string): QueuedTaskRow[];
  /**
   * Keeps a checkpoint with the parts it has so far; only the project's newest `CHECKPOINTS_MAX` of
   * each maker (agent, person, auto) stay. Gives the ones let go.
   */
  addCheckpoint(row: Checkpoint, parts?: CheckpointParts): DroppedCheckpoint[];
  /** The project's checkpoints, newest first. */
  checkpoints(projectId: string): Checkpoint[];
  /** Sets what a kept checkpoint lacks (its shots came, or went for space); false when it is not kept. */
  setCheckpointMissing(id: string, missing: readonly CheckpointPart[]): boolean;
  /** Writes the parts given (the others stay); false when the checkpoint is not kept. */
  setCheckpointParts(id: string, parts: CheckpointParts): boolean;
  /** Writes a kept checkpoint's label (an automatic one merged with the next); false when it is not kept. */
  setCheckpointLabel(id: string, label: string): boolean;
  /** One checkpoint of the project with its parts; a part that no longer reads as one is left out. */
  checkpointDetail(projectId: string, id: string): CheckpointDetail | undefined;

  /**
   * Drops what can be rebuilt from events: session summaries and usage rollups. Forecasts, maps and
   * trails stay: a trail kept when its session ended cannot be made again once older events are gone.
   */
  clearDerived(): void;
  close(): void;
}

export const MAX_PAGE = 500;
