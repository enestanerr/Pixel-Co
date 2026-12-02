// SqliteStore (docs/05 §5): node:sqlite, WAL, numbered SQL migrations applied at open and
// recorded in `schema_version`. The file is readable by the user only (0600 on POSIX).
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue, type SQLOutputValue, type StatementSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import {
  type AgentKind,
  CHECKPOINTS_MAX,
  type Channel,
  Checkpoint,
  CheckpointDetail,
  CheckpointGit,
  CheckpointMap,
  type CheckpointPart,
  CheckpointScores,
  CheckpointUsage,
  type Clock,
  dedupeKey,
  Finding,
  type ProjectMap,
  type Provenance,
  QueuedTask,
  SCORE_HISTORY_MAX,
  ScorePoint,
  type SeyirEvent,
} from '@seyir/core';
import { SeyirError } from '../errors.ts';
import { decideAppend } from './append.ts';
import type {
  AppendResult,
  CheckpointParts,
  DroppedCheckpoint,
  EventQuery,
  FileIndexRow,
  FindingRow,
  ForecastCheckKind,
  ForecastCheckRow,
  ForecastOutcome,
  LimitSampleRow,
  ProjectRow,
  ProjectStats,
  QueuedTaskRow,
  SessionQuery,
  SessionRow,
  SetupChangeRow,
  Store,
  TrailRow,
  UsageQuery,
  UsageRollupRow,
} from './store.ts';

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

const MIGRATION_FILE = /^(\d{3})-([a-z0-9-]+)\.sql$/;

/** Reads `NNN-name.sql` files in order; versions must run 1, 2, 3 … without gaps. */
export function loadMigrations(dir: string | URL = new URL('./migrations/', import.meta.url)): Migration[] {
  const folder = dir instanceof URL ? fileURLToPath(dir) : dir;
  const out: Migration[] = [];
  for (const file of readdirSync(folder).sort()) {
    const m = MIGRATION_FILE.exec(file);
    if (!m) continue;
    out.push({ version: Number(m[1]), name: m[2] ?? file, sql: readFileSync(path.join(folder, file), 'utf8') });
  }
  out.forEach((m, i) => {
    if (m.version !== i + 1)
      throw new SeyirError('store-migration', `migration numbers must run without gaps`, `${m.version}-${m.name}`);
  });
  return out;
}

export interface SqliteStoreOptions {
  clock: Clock;
  migrations?: readonly Migration[];
}

type Row = Record<string, SQLOutputValue>;

const str = (v: SQLOutputValue | undefined): string | undefined => (typeof v === 'string' ? v : undefined);
const num = (v: SQLOutputValue | undefined): number | undefined =>
  typeof v === 'number' ? v : typeof v === 'bigint' ? Number(v) : undefined;
const opt = <K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } =>
  (value === undefined ? {} : { [key]: value }) as { [P in K]?: V };

function usageFrom(r: Row): UsageRollupRow {
  const cost = num(r.cost_usd);
  return {
    sessionId: str(r.session_id) ?? '',
    model: str(r.model) ?? '',
    day: str(r.day) ?? '',
    inputTokens: num(r.input_tokens) ?? 0,
    outputTokens: num(r.output_tokens) ?? 0,
    cacheReadTokens: num(r.cache_read_tokens) ?? 0,
    cacheCreationTokens: num(r.cache_creation_tokens) ?? 0,
    ...(cost === undefined ? {} : { costUsd: cost }),
    sourceChannel: (str(r.source_channel) ?? 'transcript') as Channel,
    ...opt('costProvenance', str(r.cost_provenance) as Provenance | undefined),
  };
}

function limitFrom(r: Row): LimitSampleRow {
  return {
    ts: num(r.ts) ?? 0,
    kind: str(r.kind) ?? '',
    usedPct: num(r.used_pct) ?? 0,
    ...opt('resetsAt', num(r.resets_at)),
    agent: (str(r.agent) ?? 'unknown') as AgentKind,
    ...opt('channel', str(r.channel) as Channel | undefined),
  };
}

function checkFrom(r: Row): ForecastCheckRow {
  return {
    id: str(r.id) ?? '',
    kind: (str(r.kind) ?? 'step') as ForecastCheckKind,
    subject: str(r.subject) ?? '',
    ...opt('projectId', str(r.project_id)),
    madeAt: num(r.made_at) ?? 0,
    low: num(r.low) ?? 0,
    mid: num(r.mid) ?? 0,
    ...opt('high', num(r.high)),
    ...opt('resetsAt', num(r.resets_at)),
    ...opt('actual', num(r.actual)),
    censored: num(r.censored) === 1,
    ...opt('settledAt', num(r.settled_at)),
  };
}

const json = (v: SQLOutputValue | undefined): unknown => {
  const s = str(v);
  return s === undefined ? undefined : (JSON.parse(s) as unknown);
};

/** A `finding` row as a finding; undefined when it no longer reads as one (checked by its schema). */
function findingFrom(r: Row): Finding | undefined {
  try {
    const resolvedAt = num(r.resolved_at);
    const dismissedAt = num(r.dismissed_at);
    const sentAt = num(r.sent_at);
    const resolvedSession = str(r.resolved_session);
    const parsed = Finding.safeParse({
      id: str(r.id),
      rule: str(r.rule),
      kind: str(r.kind),
      severity: str(r.severity),
      confidence: str(r.confidence),
      title: str(r.title),
      why: str(r.why),
      ...opt('params', json(r.params)),
      evidence: json(r.evidence),
      nodes: json(r.nodes),
      ...opt('fix', json(r.fix)),
      state: str(r.state),
      firstSeen: num(r.first_seen),
      lastSeen: num(r.last_seen),
      ...(resolvedAt === undefined
        ? {}
        : { resolved: { at: resolvedAt, ...(resolvedSession === undefined ? {} : { sessionId: resolvedSession }) } }),
      ...(dismissedAt === undefined ? {} : { dismissed: { at: dismissedAt, reason: str(r.dismissed_reason) ?? '' } }),
      ...(sentAt === undefined ? {} : { sent: { at: sentAt } }),
    });
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** A `task_queue` row as a task; undefined when it no longer reads as one (checked by its schema). */
function queuedTaskFrom(r: Row): QueuedTaskRow | undefined {
  try {
    const sentAt = num(r.sent_at);
    const parsed = QueuedTask.safeParse({
      id: str(r.id),
      projectId: str(r.project_id),
      text: str(r.text),
      origin: str(r.origin),
      ...opt('findingIds', json(r.finding_ids)),
      state: str(r.state),
      createdAt: num(r.created_at),
      ...(sentAt === undefined
        ? {}
        : { sent: { at: sentAt, via: str(r.sent_via), ...opt('sessionId', str(r.sent_session)) } }),
      ...opt('doneAt', num(r.done_at)),
      ...opt('cancelledAt', num(r.cancelled_at)),
    });
    if (!parsed.success) return undefined;
    const agentText = str(r.agent_text);
    return { task: parsed.data, ...(agentText === undefined ? {} : { agentText }) };
  } catch {
    return undefined;
  }
}

function checkpointFrom(r: Row): Checkpoint | undefined {
  try {
    const parsed = Checkpoint.safeParse({
      id: str(r.id),
      projectId: str(r.project_id),
      ts: num(r.ts),
      label: str(r.label),
      by: str(r.made_by),
      ...opt('sessionId', str(r.session_id)),
      missing: json(r.missing),
    });
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** One part's JSON column as that part; undefined when it is empty or no longer reads as one. */
function partFrom<T>(
  schema: { safeParse(v: unknown): { success: boolean; data?: T } },
  v: SQLOutputValue | undefined,
): T | undefined {
  try {
    const parsed = schema.safeParse(json(v));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** A `checkpoint` row with its parts (migration 9). */
function checkpointDetailFrom(r: Row): CheckpointDetail | undefined {
  const row = checkpointFrom(r);
  if (row === undefined) return undefined;
  const parsed = CheckpointDetail.safeParse({
    ...row,
    ...opt('git', partFrom(CheckpointGit, r.git)),
    ...opt('scorecard', partFrom(CheckpointScores, r.scorecard)),
    ...opt('map', partFrom(CheckpointMap, r.map_summary)),
    ...opt('usage', partFrom(CheckpointUsage, r.usage)),
  });
  return parsed.success ? parsed.data : undefined;
}

const partJson = (v: unknown): string | null => (v === undefined ? null : JSON.stringify(v));

/** What `deleteData` removed. */
export interface DeletedRows {
  projects: number;
  sessions: number;
  events: number;
}

/** The tables that hold a project's own rows besides its sessions and their events. */
const PROJECT_TABLES = [
  'session_trail',
  'forecast_check',
  'map_snapshot',
  'file_index',
  'finding',
  'scorecard_history',
  'task_queue',
  'checkpoint',
] as const;
/** Every recorded table besides project, session and event; `setting` and `setup_change` are not data. */
const ALL_DATA_TABLES = [...PROJECT_TABLES, 'usage_rollup', 'limit_sample'] as const;

function restrictPermissions(file: string): void {
  if (process.platform === 'win32') return;
  for (const f of [file, `${file}-wal`, `${file}-shm`]) if (existsSync(f)) chmodSync(f, 0o600);
}

/** Copies of the store from before an upgrade that are kept, newest first (docs/21 §5). */
export const STORE_COPIES_KEPT = 2;

/** The copies of `file` taken before upgrades, `<file>.bak-<schema version>`, newest first. */
export function storeCopies(file: string): string[] {
  const dir = path.dirname(file);
  const prefix = `${path.basename(file)}.bak-`;
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .flatMap((n) => (n.startsWith(prefix) && /^\d{1,6}$/.test(n.slice(prefix.length)) ? [n] : []))
    .sort((a, b) => Number(b.slice(prefix.length)) - Number(a.slice(prefix.length)))
    .map((n) => path.join(dir, n));
}

/**
 * A whole copy of the store as it is, before an upgrade changes it: `VACUUM INTO` writes one
 * consistent file even with the write-ahead log. Older copies past `STORE_COPIES_KEPT` go.
 */
function copyBeforeUpgrade(db: DatabaseSync, file: string, from: number): void {
  const target = `${file}.bak-${from}`;
  try {
    rmSync(target, { force: true });
    db.exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`);
    restrictPermissions(target);
  } catch (err) {
    throw new SeyirError('store-migration', 'the copy before the upgrade could not be written', String(err));
  }
  for (const old of storeCopies(file).slice(STORE_COPIES_KEPT)) rmSync(old, { force: true });
}

export class SqliteStore implements Store {
  private readonly db: DatabaseSync;
  private readonly version: number;
  private readonly cache = new Map<string, StatementSync>();

  private constructor(db: DatabaseSync, version: number) {
    this.db = db;
    this.version = version;
  }

  static open(file: string, options: SqliteStoreOptions): SqliteStore {
    const inMemory = file === ':memory:';
    if (!inMemory) {
      mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      if (!existsSync(file)) closeSync(openSync(file, 'a', 0o600));
    }
    const db = new DatabaseSync(file);
    try {
      db.exec('PRAGMA journal_mode = WAL');
      db.exec('PRAGMA synchronous = NORMAL');
      db.exec('PRAGMA busy_timeout = 2000');
      const version = migrate(
        db,
        options.migrations ?? loadMigrations(),
        options.clock,
        inMemory ? undefined : (from) => copyBeforeUpgrade(db, file, from),
      );
      if (!inMemory) restrictPermissions(file);
      return new SqliteStore(db, version);
    } catch (err) {
      db.close();
      throw err;
    }
  }

  private stmt(sql: string): StatementSync {
    let s = this.cache.get(sql);
    if (!s) {
      s = this.db.prepare(sql);
      this.cache.set(sql, s);
    }
    return s;
  }

  schemaVersion(): number {
    return this.version;
  }

  /** `PRAGMA journal_mode` as SQLite reports it (`wal` for files, `memory` for :memory:). */
  journalMode(): string {
    return str(this.db.prepare('PRAGMA journal_mode').get()?.journal_mode) ?? '';
  }

  append(event: SeyirEvent): AppendResult {
    const key = dedupeKey(event);
    const decision = decideAppend(
      event,
      this.getEvent(event.id),
      key ? this.eventFrom(this.stmt('SELECT data FROM event WHERE dedupe_key = ?').get(key)) : undefined,
    );
    const e = decision.event;
    if (decision.write === 'insert') {
      this.stmt(
        'INSERT INTO event (id, ts, session_id, kind, channel, agent, agent_id, prompt_id, dedupe_key, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        e.id,
        e.ts,
        e.sessionId,
        e.kind,
        e.channel,
        e.agent,
        e.agentId ?? null,
        e.promptId ?? null,
        key ?? null,
        JSON.stringify(e),
      );
    } else if (decision.write === 'update') {
      this.stmt('UPDATE event SET ts = ?, channel = ?, agent_id = ?, prompt_id = ?, data = ? WHERE id = ?').run(
        e.ts,
        e.channel,
        e.agentId ?? null,
        e.promptId ?? null,
        JSON.stringify(e),
        e.id,
      );
    }
    return { outcome: decision.outcome, event: this.getEvent(e.id) ?? e };
  }

  appendMany(events: readonly SeyirEvent[]): AppendResult[] {
    return this.transaction(() => events.map((e) => this.append(e)));
  }

  private transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  private eventFrom(row: Row | undefined): SeyirEvent | undefined {
    const data = str(row?.data);
    return data === undefined ? undefined : (JSON.parse(data) as SeyirEvent);
  }

  getEvent(id: string): SeyirEvent | undefined {
    return this.eventFrom(this.stmt('SELECT data FROM event WHERE id = ?').get(id));
  }

  private where(q: EventQuery): { sql: string; params: SQLInputValue[] } {
    const parts: string[] = [];
    const params: SQLInputValue[] = [];
    if (q.sessionId !== undefined) {
      parts.push('session_id = ?');
      params.push(q.sessionId);
    }
    if (q.kinds !== undefined) {
      parts.push(q.kinds.length === 0 ? '0 = 1' : `kind IN (${q.kinds.map(() => '?').join(', ')})`);
      params.push(...q.kinds);
    }
    if (q.since !== undefined) {
      parts.push('ts >= ?');
      params.push(q.since);
    }
    if (q.until !== undefined) {
      parts.push('ts < ?');
      params.push(q.until);
    }
    if (q.before !== undefined) {
      parts.push('id < ?');
      params.push(q.before);
    }
    if (q.after !== undefined) {
      // `ts >= ?` first so the time index bounds the scan.
      parts.push('ts >= ? AND (ts > ? OR id > ?)');
      params.push(q.after.ts, q.after.ts, q.after.id);
    }
    return { sql: parts.length > 0 ? ` WHERE ${parts.join(' AND ')}` : '', params };
  }

  events(query: EventQuery = {}): SeyirEvent[] {
    const { sql, params } = this.where(query);
    const order = query.order === 'id-desc' ? 'id DESC' : 'ts ASC, id ASC';
    const limit = query.limit === undefined ? '' : ' LIMIT ?';
    if (query.limit !== undefined) params.push(Math.max(0, Math.floor(query.limit)));
    return this.db
      .prepare(`SELECT data FROM event${sql} ORDER BY ${order}${limit}`)
      .all(...params)
      .flatMap((row) => this.eventFrom(row) ?? []);
  }

  countEvents(query: Pick<EventQuery, 'sessionId' | 'kinds' | 'since' | 'until'> = {}): number {
    const { sql, params } = this.where(query);
    return num(this.db.prepare(`SELECT COUNT(*) AS n FROM event${sql}`).get(...params)?.n) ?? 0;
  }

  purgeEvents(before: number): number {
    return Number(this.stmt('DELETE FROM event WHERE ts < ?').run(before).changes);
  }

  upsertProject(row: ProjectRow): void {
    this.stmt(
      `INSERT INTO project (id, root, name, first_seen, last_seen) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET root = excluded.root, name = excluded.name,
         first_seen = excluded.first_seen, last_seen = excluded.last_seen`,
    ).run(row.id, row.root, row.name, row.firstSeen, row.lastSeen);
  }

  private projectFrom(r: Row): ProjectRow {
    return {
      id: str(r.id) ?? '',
      root: str(r.root) ?? '',
      name: str(r.name) ?? '',
      firstSeen: num(r.first_seen) ?? 0,
      lastSeen: num(r.last_seen) ?? 0,
    };
  }

  getProject(id: string): ProjectRow | undefined {
    const r = this.stmt('SELECT * FROM project WHERE id = ?').get(id);
    return r ? this.projectFrom(r) : undefined;
  }

  projects(): ProjectRow[] {
    return this.stmt('SELECT * FROM project ORDER BY last_seen DESC, id ASC')
      .all()
      .map((r) => this.projectFrom(r));
  }

  upsertSession(row: SessionRow): void {
    this.stmt(
      `INSERT INTO session (id, project_id, agent, cwd, title, model, started_at, ended_at, state, summary)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET project_id = excluded.project_id, agent = excluded.agent, cwd = excluded.cwd,
         title = excluded.title, model = excluded.model, started_at = excluded.started_at,
         ended_at = excluded.ended_at, state = excluded.state, summary = excluded.summary`,
    ).run(
      row.id,
      row.projectId ?? null,
      row.agent,
      row.cwd ?? null,
      row.title ?? null,
      row.model ?? null,
      row.startedAt,
      row.endedAt ?? null,
      row.state,
      row.summary === undefined ? null : JSON.stringify(row.summary),
    );
  }

  private sessionFrom(r: Row): SessionRow {
    const summary = str(r.summary);
    return {
      id: str(r.id) ?? '',
      ...opt('projectId', str(r.project_id)),
      agent: (str(r.agent) ?? 'unknown') as AgentKind,
      ...opt('cwd', str(r.cwd)),
      ...opt('title', str(r.title)),
      ...opt('model', str(r.model)),
      startedAt: num(r.started_at) ?? 0,
      ...opt('endedAt', num(r.ended_at)),
      state: str(r.state) ?? '',
      ...opt('summary', summary === undefined ? undefined : (JSON.parse(summary) as unknown)),
    };
  }

  getSession(id: string): SessionRow | undefined {
    const r = this.stmt('SELECT * FROM session WHERE id = ?').get(id);
    return r ? this.sessionFrom(r) : undefined;
  }

  sessions(query: SessionQuery = {}): SessionRow[] {
    const parts: string[] = [];
    const params: SQLInputValue[] = [];
    if (query.projectId !== undefined) {
      parts.push('project_id = ?');
      params.push(query.projectId);
    }
    if (query.before !== undefined) {
      // After the cursor in listing order; an unknown cursor matches nothing.
      parts.push(
        '(started_at < (SELECT started_at FROM session WHERE id = ?) OR (started_at = (SELECT started_at FROM session WHERE id = ?) AND id > ?))',
      );
      params.push(query.before, query.before, query.before);
    }
    let sql = 'SELECT * FROM session';
    if (parts.length > 0) sql += ` WHERE ${parts.join(' AND ')}`;
    sql += ' ORDER BY started_at DESC, id ASC';
    if (query.limit !== undefined) {
      sql += ' LIMIT ?';
      params.push(Math.max(0, Math.floor(query.limit)));
    }
    return this.db
      .prepare(sql)
      .all(...params)
      .map((r) => this.sessionFrom(r));
  }

  projectStats(projectId: string): ProjectStats {
    const n = this.stmt('SELECT COUNT(*) AS n FROM session WHERE project_id = ?').get(projectId);
    const agents = this.stmt('SELECT DISTINCT agent FROM session WHERE project_id = ? ORDER BY agent').all(projectId);
    return { sessions: num(n?.n) ?? 0, agents: agents.map((r) => (str(r.agent) ?? 'unknown') as AgentKind) };
  }

  upsertUsage(row: UsageRollupRow): void {
    this.stmt(
      `INSERT INTO usage_rollup (session_id, model, day, input_tokens, output_tokens, cache_read_tokens,
         cache_creation_tokens, cost_usd, source_channel, cost_provenance) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(session_id, model, day) DO UPDATE SET input_tokens = excluded.input_tokens,
         output_tokens = excluded.output_tokens, cache_read_tokens = excluded.cache_read_tokens,
         cache_creation_tokens = excluded.cache_creation_tokens, cost_usd = excluded.cost_usd,
         source_channel = excluded.source_channel, cost_provenance = excluded.cost_provenance`,
    ).run(
      row.sessionId,
      row.model,
      row.day,
      row.inputTokens,
      row.outputTokens,
      row.cacheReadTokens,
      row.cacheCreationTokens,
      row.costUsd ?? null,
      row.sourceChannel,
      row.costProvenance ?? null,
    );
  }

  usage(sessionId?: string): UsageRollupRow[] {
    const rows =
      sessionId === undefined
        ? this.stmt('SELECT * FROM usage_rollup ORDER BY session_id, day, model').all()
        : this.stmt('SELECT * FROM usage_rollup WHERE session_id = ? ORDER BY day, model').all(sessionId);
    return rows.map(usageFrom);
  }

  usageRange(query: UsageQuery): UsageRollupRow[] {
    const parts: string[] = [];
    const params: SQLInputValue[] = [];
    if (query.projectId !== undefined) {
      parts.push('session_id IN (SELECT id FROM session WHERE project_id = ?)');
      params.push(query.projectId);
    }
    if (query.from !== undefined) {
      parts.push('day >= ?');
      params.push(query.from);
    }
    if (query.to !== undefined) {
      parts.push('day <= ?');
      params.push(query.to);
    }
    const where = parts.length > 0 ? ` WHERE ${parts.join(' AND ')}` : '';
    return this.db
      .prepare(`SELECT * FROM usage_rollup${where} ORDER BY session_id, day, model`)
      .all(...params)
      .map(usageFrom);
  }

  addLimitSample(row: LimitSampleRow): void {
    this.stmt('INSERT INTO limit_sample (ts, kind, used_pct, resets_at, agent, channel) VALUES (?, ?, ?, ?, ?, ?)').run(
      row.ts,
      row.kind,
      row.usedPct,
      row.resetsAt ?? null,
      row.agent,
      row.channel ?? null,
    );
  }

  limitSamples(kind?: string, since?: number): LimitSampleRow[] {
    const parts: string[] = [];
    const params: SQLInputValue[] = [];
    if (kind !== undefined) {
      parts.push('kind = ?');
      params.push(kind);
    }
    if (since !== undefined) {
      parts.push('ts >= ?');
      params.push(since);
    }
    const where = parts.length > 0 ? ` WHERE ${parts.join(' AND ')}` : '';
    return this.db
      .prepare(`SELECT * FROM limit_sample${where} ORDER BY ts ASC, rowid ASC`)
      .all(...params)
      .map(limitFrom);
  }

  latestLimitSamples(): LimitSampleRow[] {
    const latest = this.stmt('SELECT * FROM limit_sample WHERE kind = ? ORDER BY ts DESC, rowid DESC LIMIT 1');
    return this.stmt('SELECT DISTINCT kind FROM limit_sample ORDER BY kind')
      .all()
      .flatMap((k) => {
        const r = latest.get(str(k.kind) ?? '');
        return r ? [limitFrom(r)] : [];
      });
  }

  addSetupChange(row: SetupChangeRow): void {
    this.stmt('INSERT INTO setup_change (id, ts, file, backup_path, summary, undone_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      row.id,
      row.ts,
      row.file,
      row.backupPath ?? null,
      row.summary,
      row.undoneAt ?? null,
    );
  }

  setupChanges(): SetupChangeRow[] {
    return this.stmt('SELECT * FROM setup_change ORDER BY ts ASC, id ASC')
      .all()
      .map((r) => ({
        id: str(r.id) ?? '',
        ts: num(r.ts) ?? 0,
        file: str(r.file) ?? '',
        ...opt('backupPath', str(r.backup_path)),
        summary: str(r.summary) ?? '',
        ...opt('undoneAt', num(r.undone_at)),
      }));
  }

  markSetupChangeUndone(id: string, at: number): boolean {
    return (
      Number(
        this.stmt('UPDATE setup_change SET undone_at = ? WHERE id = ? AND undone_at IS NULL').run(at, id).changes,
      ) > 0
    );
  }

  addForecastCheck(row: ForecastCheckRow): boolean {
    const r = this.stmt(
      `INSERT INTO forecast_check (id, kind, subject, project_id, made_at, low, mid, high, resets_at, actual,
         censored, settled_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
    ).run(
      row.id,
      row.kind,
      row.subject,
      row.projectId ?? null,
      row.madeAt,
      row.low,
      row.mid,
      row.high ?? null,
      row.resetsAt ?? null,
      row.actual ?? null,
      row.censored ? 1 : 0,
      row.settledAt ?? null,
    );
    return Number(r.changes) > 0;
  }

  openForecastChecks(kind: ForecastCheckKind, projectId?: string): ForecastCheckRow[] {
    const rows =
      projectId === undefined
        ? this.stmt(
            'SELECT * FROM forecast_check WHERE kind = ? AND settled_at IS NULL ORDER BY made_at ASC, id ASC',
          ).all(kind)
        : this.stmt(
            'SELECT * FROM forecast_check WHERE kind = ? AND project_id = ? AND settled_at IS NULL ORDER BY made_at ASC, id ASC',
          ).all(kind, projectId);
    return rows.map(checkFrom);
  }

  settleForecastCheck(id: string, outcome: ForecastOutcome): boolean {
    const r = this.stmt(
      'UPDATE forecast_check SET actual = ?, censored = ?, settled_at = ? WHERE id = ? AND settled_at IS NULL',
    ).run(outcome.actual, outcome.censored ? 1 : 0, outcome.at, id);
    return Number(r.changes) > 0;
  }

  settledForecastChecks(kind: ForecastCheckKind, projectId?: string, limit?: number): ForecastCheckRow[] {
    const params: SQLInputValue[] = [kind];
    let sql = 'SELECT * FROM forecast_check WHERE kind = ? AND settled_at IS NOT NULL';
    if (projectId !== undefined) {
      sql += ' AND project_id = ?';
      params.push(projectId);
    }
    sql += ' ORDER BY settled_at DESC, id DESC';
    if (limit !== undefined) {
      sql += ' LIMIT ?';
      params.push(Math.max(0, Math.floor(limit)));
    }
    return this.stmt(sql)
      .all(...params)
      .map(checkFrom);
  }

  pruneForecastChecks(openBefore: number, settledBefore: number): number {
    return Number(
      this.stmt(
        'DELETE FROM forecast_check WHERE (settled_at IS NULL AND made_at < ?) OR (settled_at IS NOT NULL AND settled_at < ?)',
      ).run(openBefore, settledBefore).changes,
    );
  }

  getSetting(key: string): unknown {
    const value = str(this.stmt('SELECT value FROM setting WHERE key = ?').get(key)?.value);
    return value === undefined ? undefined : (JSON.parse(value) as unknown);
  }

  /** Every setting's key: what deleting the records looks through (runtime/data.ts). */
  settingKeys(): string[] {
    return this.stmt('SELECT key FROM setting ORDER BY key')
      .all()
      .map((r) => String(r.key));
  }

  /** The ids of a project's sessions, read without parsing the rows. */
  sessionIdsOf(projectId: string): string[] {
    return this.stmt('SELECT id FROM session WHERE project_id = ? ORDER BY id')
      .all(projectId)
      .map((r) => String(r.id));
  }

  deleteSetting(key: string): void {
    this.stmt('DELETE FROM setting WHERE key = ?').run(key);
  }

  setSetting(key: string, value: unknown): void {
    this.stmt(
      'INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    ).run(key, JSON.stringify(value));
  }

  saveMap(projectId: string, map: ProjectMap): void {
    const { nodes, edges, stats, ...rest } = map;
    this.transaction(() => {
      this.stmt('DELETE FROM map_snapshot WHERE project_id = ?').run(projectId);
      this.stmt(
        'INSERT INTO map_snapshot (project_id, created_at, nodes, edges, stats, summary) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(
        projectId,
        map.generatedAt,
        JSON.stringify(nodes),
        JSON.stringify(edges),
        JSON.stringify(stats),
        JSON.stringify(rest),
      );
    });
  }

  latestMap(projectId: string): ProjectMap | undefined {
    const r = this.stmt('SELECT * FROM map_snapshot WHERE project_id = ? ORDER BY created_at DESC LIMIT 1').get(
      projectId,
    );
    if (!r) return undefined;
    try {
      const rest = JSON.parse(str(r.summary) ?? '{}') as Omit<ProjectMap, 'nodes' | 'edges' | 'stats'>;
      return {
        ...rest,
        nodes: JSON.parse(str(r.nodes) ?? '[]'),
        edges: JSON.parse(str(r.edges) ?? '[]'),
        stats: JSON.parse(str(r.stats) ?? '{}'),
      };
    } catch {
      return undefined;
    }
  }

  writeFileIndex(projectId: string, rows: readonly FileIndexRow[], removed: readonly string[], replace = false): void {
    this.transaction(() => {
      if (replace) this.stmt('DELETE FROM file_index WHERE project_id = ?').run(projectId);
      const del = this.stmt('DELETE FROM file_index WHERE project_id = ? AND path = ?');
      for (const p of removed) del.run(projectId, p);
      const put = this.stmt(
        `INSERT INTO file_index (project_id, path, hash, size, mtime, lang, layer, facts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(project_id, path) DO UPDATE SET hash = excluded.hash, size = excluded.size, mtime = excluded.mtime,
           lang = excluded.lang, layer = excluded.layer, facts = excluded.facts`,
      );
      for (const f of rows)
        put.run(projectId, f.path, f.hash, f.size, f.mtimeMs, f.lang, f.layer, JSON.stringify(f.facts));
    });
  }

  fileIndex(projectId: string): FileIndexRow[] {
    const out: FileIndexRow[] = [];
    for (const r of this.stmt('SELECT * FROM file_index WHERE project_id = ? ORDER BY path').all(projectId)) {
      try {
        out.push({
          path: str(r.path) ?? '',
          hash: str(r.hash) ?? '',
          size: num(r.size) ?? 0,
          mtimeMs: num(r.mtime) ?? 0,
          lang: str(r.lang) ?? 'other',
          layer: (str(r.layer) ?? 'service') as FileIndexRow['layer'],
          facts: JSON.parse(str(r.facts) ?? '{}'),
        });
      } catch {
        // a row that cannot be read is read again from the file
      }
    }
    return out;
  }

  saveTrail(row: TrailRow): void {
    this.stmt(
      `INSERT INTO session_trail (session_id, project_id, ended_at, trail) VALUES (?, ?, ?, ?)
       ON CONFLICT(session_id) DO UPDATE SET project_id = excluded.project_id, ended_at = excluded.ended_at,
         trail = excluded.trail`,
    ).run(row.sessionId, row.projectId, row.endedAt, JSON.stringify(row.trail ?? null));
  }

  trail(sessionId: string): TrailRow | undefined {
    const r = this.stmt('SELECT * FROM session_trail WHERE session_id = ?').get(sessionId);
    if (!r) return undefined;
    try {
      return {
        sessionId: str(r.session_id) ?? '',
        projectId: str(r.project_id) ?? '',
        endedAt: num(r.ended_at) ?? 0,
        trail: JSON.parse(str(r.trail) ?? 'null') as unknown,
      };
    } catch {
      return undefined;
    }
  }

  purgeTrails(before: number): number {
    return Number(this.stmt('DELETE FROM session_trail WHERE ended_at < ?').run(before).changes);
  }

  trailsOf(projectId: string, limit?: number): TrailRow[] {
    const rows =
      limit === undefined
        ? this.stmt('SELECT * FROM session_trail WHERE project_id = ? ORDER BY ended_at DESC, session_id ASC').all(
            projectId,
          )
        : this.stmt(
            'SELECT * FROM session_trail WHERE project_id = ? ORDER BY ended_at DESC, session_id ASC LIMIT ?',
          ).all(projectId, Math.max(0, Math.floor(limit)));
    return rows.flatMap((r) => {
      try {
        return [
          {
            sessionId: str(r.session_id) ?? '',
            projectId: str(r.project_id) ?? '',
            endedAt: num(r.ended_at) ?? 0,
            trail: JSON.parse(str(r.trail) ?? 'null') as unknown,
          },
        ];
      } catch {
        return [];
      }
    });
  }

  findings(projectId: string): Finding[] {
    return this.stmt('SELECT * FROM finding WHERE project_id = ? ORDER BY id')
      .all(projectId)
      .flatMap((r) => findingFrom(r) ?? []);
  }

  findingsById(id: string): FindingRow[] {
    return this.stmt('SELECT * FROM finding WHERE id = ? ORDER BY project_id')
      .all(id)
      .flatMap((r) => {
        const finding = findingFrom(r);
        return finding ? [{ projectId: str(r.project_id) ?? '', finding }] : [];
      });
  }

  private writeFinding(projectId: string, f: Finding): void {
    this.stmt(
      `INSERT INTO finding (project_id, id, rule, kind, severity, confidence, title, why, params, evidence, nodes, fix,
         state, first_seen, last_seen, resolved_at, resolved_session, dismissed_at, dismissed_reason, sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(project_id, id) DO UPDATE SET rule = excluded.rule, kind = excluded.kind,
         severity = excluded.severity, confidence = excluded.confidence, title = excluded.title, why = excluded.why,
         params = excluded.params, evidence = excluded.evidence, nodes = excluded.nodes, fix = excluded.fix,
         state = excluded.state, first_seen = excluded.first_seen, last_seen = excluded.last_seen,
         resolved_at = excluded.resolved_at, resolved_session = excluded.resolved_session,
         dismissed_at = excluded.dismissed_at, dismissed_reason = excluded.dismissed_reason, sent_at = excluded.sent_at`,
    ).run(
      projectId,
      f.id,
      f.rule,
      f.kind,
      f.severity,
      f.confidence,
      f.title,
      f.why,
      f.params === undefined ? null : JSON.stringify(f.params),
      JSON.stringify(f.evidence),
      JSON.stringify(f.nodes),
      f.fix === undefined ? null : JSON.stringify(f.fix),
      f.state,
      f.firstSeen,
      f.lastSeen,
      f.resolved?.at ?? null,
      f.resolved?.sessionId ?? null,
      f.dismissed?.at ?? null,
      f.dismissed?.reason ?? null,
      f.sent?.at ?? null,
    );
  }

  replaceFindings(projectId: string, findings: readonly Finding[]): void {
    this.transaction(() => {
      this.stmt('DELETE FROM finding WHERE project_id = ?').run(projectId);
      for (const f of findings) this.writeFinding(projectId, f);
    });
  }

  putFinding(projectId: string, finding: Finding): void {
    this.writeFinding(projectId, finding);
  }

  scoreHistory(projectId: string): ScorePoint[] {
    return this.stmt('SELECT at, scores FROM scorecard_history WHERE project_id = ? ORDER BY at ASC, rowid ASC')
      .all(projectId)
      .flatMap((r) => {
        try {
          const parsed = ScorePoint.safeParse({ at: num(r.at), scores: json(r.scores) });
          return parsed.success ? [parsed.data] : [];
        } catch {
          return [];
        }
      });
  }

  addScorePoint(projectId: string, point: ScorePoint): void {
    this.transaction(() => {
      this.stmt('INSERT INTO scorecard_history (project_id, at, scores) VALUES (?, ?, ?)').run(
        projectId,
        point.at,
        JSON.stringify(point.scores),
      );
      this.stmt(
        `DELETE FROM scorecard_history WHERE project_id = ? AND rowid NOT IN (
           SELECT rowid FROM scorecard_history WHERE project_id = ? ORDER BY at DESC, rowid DESC LIMIT ?)`,
      ).run(projectId, projectId, SCORE_HISTORY_MAX);
    });
  }

  putQueuedTask(row: QueuedTaskRow): void {
    const t = row.task;
    this.stmt(
      `INSERT INTO task_queue (id, project_id, text, agent_text, origin, finding_ids, state, created_at, sent_at,
         sent_via, sent_session, done_at, cancelled_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET project_id = excluded.project_id, text = excluded.text,
         agent_text = excluded.agent_text, origin = excluded.origin, finding_ids = excluded.finding_ids,
         state = excluded.state, created_at = excluded.created_at, sent_at = excluded.sent_at,
         sent_via = excluded.sent_via, sent_session = excluded.sent_session, done_at = excluded.done_at,
         cancelled_at = excluded.cancelled_at`,
    ).run(
      t.id,
      t.projectId,
      t.text,
      row.agentText ?? null,
      t.origin,
      t.findingIds === undefined ? null : JSON.stringify(t.findingIds),
      t.state,
      t.createdAt,
      t.sent?.at ?? null,
      t.sent?.via ?? null,
      t.sent?.sessionId ?? null,
      t.doneAt ?? null,
      t.cancelledAt ?? null,
    );
  }

  queuedTask(id: string): QueuedTaskRow | undefined {
    const r = this.stmt('SELECT * FROM task_queue WHERE id = ?').get(id);
    return r ? queuedTaskFrom(r) : undefined;
  }

  queuedTasks(projectId: string): QueuedTaskRow[] {
    return this.stmt('SELECT * FROM task_queue WHERE project_id = ? ORDER BY created_at DESC, id DESC')
      .all(projectId)
      .flatMap((r) => queuedTaskFrom(r) ?? []);
  }

  addCheckpoint(row: Checkpoint, parts: CheckpointParts = {}): DroppedCheckpoint[] {
    return this.transaction(() => {
      this.stmt(
        `INSERT INTO checkpoint (id, project_id, ts, label, made_by, session_id, missing, git, scorecard, map_summary, usage)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        row.id,
        row.projectId,
        row.ts,
        row.label,
        row.by,
        row.sessionId ?? null,
        JSON.stringify(row.missing),
        partJson(parts.git),
        partJson(parts.scorecard),
        partJson(parts.map),
        partJson(parts.usage),
      );
      // Counted for each maker: an agent's many checkpoints never push out the person's own.
      const gone = this.stmt(
        `SELECT id, git FROM checkpoint WHERE project_id = ? AND made_by = ? AND id NOT IN (
           SELECT id FROM checkpoint WHERE project_id = ? AND made_by = ? ORDER BY ts DESC, id DESC LIMIT ?)`,
      ).all(row.projectId, row.by, row.projectId, row.by, CHECKPOINTS_MAX);
      const dropped: DroppedCheckpoint[] = [];
      for (const r of gone) {
        const id = str(r.id);
        if (id === undefined) continue;
        this.stmt('DELETE FROM checkpoint WHERE id = ?').run(id);
        dropped.push({ id, ref: partFrom(CheckpointGit, r.git)?.ref !== undefined });
      }
      return dropped;
    });
  }

  setCheckpointParts(id: string, parts: CheckpointParts): boolean {
    const cols: Array<[string, unknown]> = [
      ['git', parts.git],
      ['scorecard', parts.scorecard],
      ['map_summary', parts.map],
      ['usage', parts.usage],
    ];
    const given = cols.filter(([, v]) => v !== undefined);
    if (given.length === 0) return this.stmt('SELECT 1 FROM checkpoint WHERE id = ?').get(id) !== undefined;
    const r = this.stmt(`UPDATE checkpoint SET ${given.map(([c]) => `${c} = ?`).join(', ')} WHERE id = ?`).run(
      ...given.map(([, v]) => JSON.stringify(v)),
      id,
    );
    return Number(r.changes) > 0;
  }

  setCheckpointLabel(id: string, label: string): boolean {
    const r = this.stmt('UPDATE checkpoint SET label = ? WHERE id = ?').run(label, id);
    return Number(r.changes) > 0;
  }

  checkpointDetail(projectId: string, id: string): CheckpointDetail | undefined {
    const r = this.stmt('SELECT * FROM checkpoint WHERE project_id = ? AND id = ?').get(projectId, id);
    return r ? checkpointDetailFrom(r) : undefined;
  }

  checkpoints(projectId: string): Checkpoint[] {
    return this.stmt('SELECT * FROM checkpoint WHERE project_id = ? ORDER BY ts DESC, id DESC')
      .all(projectId)
      .flatMap((r) => checkpointFrom(r) ?? []);
  }

  setCheckpointMissing(id: string, missing: readonly CheckpointPart[]): boolean {
    const r = this.stmt('UPDATE checkpoint SET missing = ? WHERE id = ?').run(JSON.stringify(missing), id);
    return Number(r.changes) > 0;
  }

  clearDerived(): void {
    this.transaction(() => {
      this.db.exec('UPDATE session SET summary = NULL');
      this.db.exec('DELETE FROM usage_rollup');
    });
  }

  /**
   * Deletes what was recorded (docs/20 §5, decision 0034): one project's rows, or, without a project,
   * every project's and the account's limit samples. Settings and the setup records stay: the
   * agents' setup is undone from them. Afterwards the file is rebuilt, so the deleted rows do not
   * linger in its free pages or its write-ahead log. Only with the engine stopped (runtime/data.ts).
   */
  deleteData(projectId?: string): DeletedRows {
    const deleted = this.transaction((): DeletedRows => {
      const run = (sql: string, ...args: SQLInputValue[]) => Number(this.stmt(sql).run(...args).changes);
      if (projectId === undefined) {
        const events = run('DELETE FROM event');
        const sessions = run('DELETE FROM session');
        const projects = run('DELETE FROM project');
        for (const table of ALL_DATA_TABLES) run(`DELETE FROM ${table}`);
        return { projects, sessions, events };
      }
      const ofProject = 'SELECT id FROM session WHERE project_id = ?';
      const events = run(`DELETE FROM event WHERE session_id IN (${ofProject})`, projectId);
      run(`DELETE FROM usage_rollup WHERE session_id IN (${ofProject})`, projectId);
      for (const table of PROJECT_TABLES) run(`DELETE FROM ${table} WHERE project_id = ?`, projectId);
      const sessions = run('DELETE FROM session WHERE project_id = ?', projectId);
      const projects = run('DELETE FROM project WHERE id = ?', projectId);
      return { projects, sessions, events };
    });
    this.cache.clear();
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    this.db.exec('VACUUM');
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    return deleted;
  }

  close(): void {
    this.cache.clear();
    if (this.db.isOpen) this.db.close();
  }
}

/**
 * Applies the migrations the file lacks, all in one transaction: a step that fails leaves the file as
 * it was before the upgrade, not halfway (docs/21 §5). An existing file is copied first.
 */
function migrate(
  db: DatabaseSync,
  migrations: readonly Migration[],
  clock: Clock,
  beforeUpgrade?: (from: number) => void,
): number {
  db.exec(
    'CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL) STRICT',
  );
  const current = num(db.prepare('SELECT MAX(version) AS v FROM schema_version').get()?.v) ?? 0;
  const latest = migrations.at(-1)?.version ?? 0;
  if (current > latest) {
    throw new SeyirError('store-too-new', `database schema ${current} is newer than this build supports (${latest})`);
  }
  const pending = migrations.filter((m) => m.version > current);
  if (pending.length === 0) return Math.max(current, latest);
  if (current > 0) beforeUpgrade?.(current);
  const record = db.prepare('INSERT INTO schema_version (version, name, applied_at) VALUES (?, ?, ?)');
  let step = '';
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const m of pending) {
      step = `${m.version}-${m.name}`;
      db.exec(m.sql);
      record.run(m.version, m.name, clock.now());
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw new SeyirError('store-migration', `migration ${step} failed`, String(err));
  }
  return Math.max(current, latest);
}
