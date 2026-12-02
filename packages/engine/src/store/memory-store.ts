// MemoryStore: the same contract as SqliteStore without a file, for tests and replay.
// Values are copied through JSON on the way in and out, as a JSON column would.
import {
  type AgentKind,
  CHECKPOINTS_MAX,
  Checkpoint,
  CheckpointDetail,
  CheckpointGit,
  CheckpointMap,
  type CheckpointPart,
  CheckpointScores,
  CheckpointUsage,
  dedupeKey,
  Finding,
  type ProjectMap,
  QueuedTask,
  SCORE_HISTORY_MAX,
  type ScorePoint,
  type SeyirEvent,
} from '@seyir/core';
import { decideAppend, jsonClone } from './append.ts';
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
import { STORE_VERSION } from './store.ts';

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export class MemoryStore implements Store {
  private readonly version: number;
  private readonly byId = new Map<string, SeyirEvent>();
  private readonly byKey = new Map<string, string>();
  private readonly projectRows = new Map<string, ProjectRow>();
  private readonly sessionRows = new Map<string, SessionRow>();
  private readonly usageRows = new Map<string, UsageRollupRow>();
  private readonly limitRows: LimitSampleRow[] = [];
  private readonly setupRows = new Map<string, SetupChangeRow>();
  private readonly checkRows = new Map<string, ForecastCheckRow>();
  private readonly settings = new Map<string, string>();
  private readonly maps = new Map<string, string>();
  private readonly files = new Map<string, Map<string, string>>();
  private readonly trails = new Map<string, TrailRow>();
  /** By project, then by finding id: the finding as JSON, as the table's columns would hold it. */
  private readonly findingRows = new Map<string, Map<string, string>>();
  private readonly scorePoints = new Map<string, ScorePoint[]>();
  /** By id: the task row as JSON, as the table's columns would hold it. */
  private readonly taskRows = new Map<string, string>();
  private readonly checkpointRows = new Map<string, string>();
  /** By checkpoint id: its parts as JSON, as the four columns of migration 9 would hold them. */
  private readonly checkpointPartRows = new Map<string, string>();

  /** `version` mirrors the migration count of the SQLite build it stands in for. */
  constructor(version = STORE_VERSION) {
    this.version = version;
  }

  schemaVersion(): number {
    return this.version;
  }

  append(event: SeyirEvent): AppendResult {
    const key = dedupeKey(event);
    const keyedId = key === undefined ? undefined : this.byKey.get(key);
    const decision = decideAppend(
      event,
      this.byId.get(event.id),
      keyedId === undefined ? undefined : this.byId.get(keyedId),
    );
    if (decision.write !== 'none') {
      const stored = jsonClone(decision.event);
      this.byId.set(stored.id, stored);
      if (key !== undefined) this.byKey.set(key, stored.id);
    }
    return { outcome: decision.outcome, event: jsonClone(this.byId.get(decision.event.id) ?? decision.event) };
  }

  appendMany(events: readonly SeyirEvent[]): AppendResult[] {
    return events.map((e) => this.append(e));
  }

  getEvent(id: string): SeyirEvent | undefined {
    const e = this.byId.get(id);
    return e ? jsonClone(e) : undefined;
  }

  private matching(q: EventQuery): SeyirEvent[] {
    return [...this.byId.values()].filter(
      (e) =>
        (q.sessionId === undefined || e.sessionId === q.sessionId) &&
        (q.kinds === undefined || q.kinds.includes(e.kind)) &&
        (q.since === undefined || e.ts >= q.since) &&
        (q.until === undefined || e.ts < q.until) &&
        (q.before === undefined || e.id < q.before) &&
        (q.after === undefined || e.ts > q.after.ts || (e.ts === q.after.ts && e.id > q.after.id)),
    );
  }

  events(query: EventQuery = {}): SeyirEvent[] {
    const list = this.matching(query).sort(
      query.order === 'id-desc' ? (a, b) => cmp(b.id, a.id) : (a, b) => a.ts - b.ts || cmp(a.id, b.id),
    );
    const limited = query.limit === undefined ? list : list.slice(0, Math.max(0, Math.floor(query.limit)));
    return limited.map((e) => jsonClone(e));
  }

  countEvents(query: Pick<EventQuery, 'sessionId' | 'kinds' | 'since' | 'until'> = {}): number {
    return this.matching(query).length;
  }

  purgeEvents(before: number): number {
    let n = 0;
    for (const [id, e] of this.byId) {
      if (e.ts >= before) continue;
      this.byId.delete(id);
      const key = dedupeKey(e);
      if (key !== undefined && this.byKey.get(key) === id) this.byKey.delete(key);
      n++;
    }
    return n;
  }

  upsertProject(row: ProjectRow): void {
    this.projectRows.set(row.id, jsonClone(row));
  }

  getProject(id: string): ProjectRow | undefined {
    const r = this.projectRows.get(id);
    return r ? jsonClone(r) : undefined;
  }

  projects(): ProjectRow[] {
    return [...this.projectRows.values()]
      .sort((a, b) => b.lastSeen - a.lastSeen || cmp(a.id, b.id))
      .map((r) => jsonClone(r));
  }

  upsertSession(row: SessionRow): void {
    this.sessionRows.set(row.id, jsonClone(row));
  }

  getSession(id: string): SessionRow | undefined {
    const r = this.sessionRows.get(id);
    return r ? jsonClone(r) : undefined;
  }

  sessions(query: SessionQuery = {}): SessionRow[] {
    const order = (a: SessionRow, b: SessionRow) => b.startedAt - a.startedAt || cmp(a.id, b.id);
    const cursor = query.before === undefined ? undefined : this.sessionRows.get(query.before);
    if (query.before !== undefined && !cursor) return [];
    const list = [...this.sessionRows.values()]
      .filter((s) => query.projectId === undefined || s.projectId === query.projectId)
      .filter((s) => cursor === undefined || order(cursor, s) < 0)
      .sort(order);
    return (query.limit === undefined ? list : list.slice(0, Math.max(0, Math.floor(query.limit)))).map((r) =>
      jsonClone(r),
    );
  }

  projectStats(projectId: string): ProjectStats {
    const rows = [...this.sessionRows.values()].filter((s) => s.projectId === projectId);
    const agents = [...new Set(rows.map((s) => s.agent))].sort(cmp) as AgentKind[];
    return { sessions: rows.length, agents };
  }

  upsertUsage(row: UsageRollupRow): void {
    this.usageRows.set(`${row.sessionId}\u0000${row.model}\u0000${row.day}`, jsonClone(row));
  }

  usage(sessionId?: string): UsageRollupRow[] {
    return [...this.usageRows.values()]
      .filter((r) => sessionId === undefined || r.sessionId === sessionId)
      .sort((a, b) => cmp(a.sessionId, b.sessionId) || cmp(a.day, b.day) || cmp(a.model, b.model))
      .map((r) => jsonClone(r));
  }

  usageRange(query: UsageQuery): UsageRollupRow[] {
    return this.usage().filter(
      (r) =>
        (query.projectId === undefined || this.sessionRows.get(r.sessionId)?.projectId === query.projectId) &&
        (query.from === undefined || r.day >= query.from) &&
        (query.to === undefined || r.day <= query.to),
    );
  }

  addLimitSample(row: LimitSampleRow): void {
    this.limitRows.push(jsonClone(row));
  }

  limitSamples(kind?: string, since?: number): LimitSampleRow[] {
    return this.limitRows
      .map((r, i) => ({ r, i }))
      .filter(({ r }) => (kind === undefined || r.kind === kind) && (since === undefined || r.ts >= since))
      .sort((a, b) => a.r.ts - b.r.ts || a.i - b.i)
      .map(({ r }) => jsonClone(r));
  }

  latestLimitSamples(): LimitSampleRow[] {
    const latest = new Map<string, LimitSampleRow>();
    for (const r of this.limitSamples()) latest.set(r.kind, r);
    return [...latest.values()].sort((a, b) => cmp(a.kind, b.kind));
  }

  addSetupChange(row: SetupChangeRow): void {
    if (this.setupRows.has(row.id)) throw new Error(`setup change ${row.id} already recorded`);
    this.setupRows.set(row.id, jsonClone(row));
  }

  setupChanges(): SetupChangeRow[] {
    return [...this.setupRows.values()].sort((a, b) => a.ts - b.ts || cmp(a.id, b.id)).map((r) => jsonClone(r));
  }

  markSetupChangeUndone(id: string, at: number): boolean {
    const r = this.setupRows.get(id);
    if (!r || r.undoneAt !== undefined) return false;
    r.undoneAt = at;
    return true;
  }

  addForecastCheck(row: ForecastCheckRow): boolean {
    if (this.checkRows.has(row.id)) return false;
    const { censored, ...rest } = row;
    // As the table keeps it: a check is cut short or not, never unknown.
    this.checkRows.set(row.id, jsonClone({ ...rest, censored: censored ?? false }));
    return true;
  }

  private checksOf(kind: ForecastCheckKind, projectId: string | undefined, open: boolean): ForecastCheckRow[] {
    return [...this.checkRows.values()].filter(
      (r) =>
        r.kind === kind &&
        (projectId === undefined || r.projectId === projectId) &&
        (r.settledAt === undefined) === open,
    );
  }

  openForecastChecks(kind: ForecastCheckKind, projectId?: string): ForecastCheckRow[] {
    return this.checksOf(kind, projectId, true)
      .sort((a, b) => a.madeAt - b.madeAt || cmp(a.id, b.id))
      .map((r) => jsonClone(r));
  }

  settleForecastCheck(id: string, outcome: ForecastOutcome): boolean {
    const r = this.checkRows.get(id);
    if (!r || r.settledAt !== undefined) return false;
    r.actual = outcome.actual;
    r.censored = outcome.censored;
    r.settledAt = outcome.at;
    return true;
  }

  settledForecastChecks(kind: ForecastCheckKind, projectId?: string, limit?: number): ForecastCheckRow[] {
    const list = this.checksOf(kind, projectId, false).sort(
      (a, b) => (b.settledAt ?? 0) - (a.settledAt ?? 0) || cmp(b.id, a.id),
    );
    return (limit === undefined ? list : list.slice(0, Math.max(0, Math.floor(limit)))).map((r) => jsonClone(r));
  }

  pruneForecastChecks(openBefore: number, settledBefore: number): number {
    let n = 0;
    for (const [id, r] of this.checkRows) {
      const old = r.settledAt === undefined ? r.madeAt < openBefore : r.settledAt < settledBefore;
      if (!old) continue;
      this.checkRows.delete(id);
      n++;
    }
    return n;
  }

  getSetting(key: string): unknown {
    const v = this.settings.get(key);
    return v === undefined ? undefined : (JSON.parse(v) as unknown);
  }

  setSetting(key: string, value: unknown): void {
    this.settings.set(key, JSON.stringify(value));
  }

  saveMap(projectId: string, map: ProjectMap): void {
    this.maps.set(projectId, JSON.stringify(map));
  }

  latestMap(projectId: string): ProjectMap | undefined {
    const v = this.maps.get(projectId);
    return v === undefined ? undefined : (JSON.parse(v) as ProjectMap);
  }

  writeFileIndex(projectId: string, rows: readonly FileIndexRow[], removed: readonly string[], replace = false): void {
    const table = replace ? new Map<string, string>() : (this.files.get(projectId) ?? new Map<string, string>());
    for (const p of removed) table.delete(p);
    for (const r of rows) table.set(r.path, JSON.stringify(r));
    this.files.set(projectId, table);
  }

  fileIndex(projectId: string): FileIndexRow[] {
    return [...(this.files.get(projectId) ?? new Map<string, string>())]
      .sort(([a], [b]) => cmp(a, b))
      .map(([, v]) => JSON.parse(v) as FileIndexRow);
  }

  saveTrail(row: TrailRow): void {
    this.trails.set(row.sessionId, jsonClone({ ...row, trail: row.trail ?? null }));
  }

  trail(sessionId: string): TrailRow | undefined {
    const row = this.trails.get(sessionId);
    return row ? jsonClone(row) : undefined;
  }

  purgeTrails(before: number): number {
    let n = 0;
    for (const [id, row] of this.trails) {
      if (row.endedAt >= before) continue;
      this.trails.delete(id);
      n++;
    }
    return n;
  }

  trailsOf(projectId: string, limit?: number): TrailRow[] {
    const list = [...this.trails.values()]
      .filter((r) => r.projectId === projectId)
      .sort((a, b) => b.endedAt - a.endedAt || cmp(a.sessionId, b.sessionId));
    return (limit === undefined ? list : list.slice(0, Math.max(0, Math.floor(limit)))).map((r) => jsonClone(r));
  }

  private readFinding(json: string): Finding | undefined {
    const parsed = Finding.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : undefined;
  }

  findings(projectId: string): Finding[] {
    return [...(this.findingRows.get(projectId) ?? new Map<string, string>())]
      .sort(([a], [b]) => cmp(a, b))
      .flatMap(([, v]) => this.readFinding(v) ?? []);
  }

  findingsById(id: string): FindingRow[] {
    return [...this.findingRows]
      .sort(([a], [b]) => cmp(a, b))
      .flatMap(([projectId, rows]) => {
        const v = rows.get(id);
        const finding = v === undefined ? undefined : this.readFinding(v);
        return finding ? [{ projectId, finding }] : [];
      });
  }

  replaceFindings(projectId: string, findings: readonly Finding[]): void {
    this.findingRows.set(projectId, new Map(findings.map((f) => [f.id, JSON.stringify(f)])));
  }

  putFinding(projectId: string, finding: Finding): void {
    const rows = this.findingRows.get(projectId) ?? new Map<string, string>();
    rows.set(finding.id, JSON.stringify(finding));
    this.findingRows.set(projectId, rows);
  }

  scoreHistory(projectId: string): ScorePoint[] {
    return (this.scorePoints.get(projectId) ?? []).map((p) => jsonClone(p));
  }

  addScorePoint(projectId: string, point: ScorePoint): void {
    const list = [...(this.scorePoints.get(projectId) ?? []), jsonClone(point)].sort((a, b) => a.at - b.at);
    this.scorePoints.set(projectId, list.slice(-SCORE_HISTORY_MAX));
  }

  private readTask(json: string): QueuedTaskRow | undefined {
    const raw = JSON.parse(json) as { task?: unknown; agentText?: unknown };
    const parsed = QueuedTask.safeParse(raw.task);
    if (!parsed.success) return undefined;
    return { task: parsed.data, ...(typeof raw.agentText === 'string' ? { agentText: raw.agentText } : {}) };
  }

  putQueuedTask(row: QueuedTaskRow): void {
    this.taskRows.set(row.task.id, JSON.stringify(row));
  }

  queuedTask(id: string): QueuedTaskRow | undefined {
    const v = this.taskRows.get(id);
    return v === undefined ? undefined : this.readTask(v);
  }

  queuedTasks(projectId: string): QueuedTaskRow[] {
    return [...this.taskRows.values()]
      .flatMap((v) => this.readTask(v) ?? [])
      .filter((r) => r.task.projectId === projectId)
      .sort((a, b) => b.task.createdAt - a.task.createdAt || cmp(b.task.id, a.task.id));
  }

  private readCheckpoint(json: string): Checkpoint | undefined {
    const parsed = Checkpoint.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : undefined;
  }

  /** The parts kept of a checkpoint, each read back by its schema; one that does not read is left out. */
  private readParts(id: string): CheckpointParts {
    const json = this.checkpointPartRows.get(id);
    const raw = (json === undefined ? {} : JSON.parse(json)) as Record<string, unknown>;
    const out: CheckpointParts = {};
    const git = CheckpointGit.safeParse(raw.git);
    if (git.success) out.git = git.data;
    const scorecard = CheckpointScores.safeParse(raw.scorecard);
    if (scorecard.success) out.scorecard = scorecard.data;
    const map = CheckpointMap.safeParse(raw.map);
    if (map.success) out.map = map.data;
    const usage = CheckpointUsage.safeParse(raw.usage);
    if (usage.success) out.usage = usage.data;
    return out;
  }

  addCheckpoint(row: Checkpoint, parts: CheckpointParts = {}): DroppedCheckpoint[] {
    if (this.checkpointRows.has(row.id)) throw new Error(`checkpoint ${row.id} already recorded`);
    this.checkpointRows.set(row.id, JSON.stringify(row));
    this.checkpointPartRows.set(row.id, JSON.stringify(parts));
    // Counted for each maker: an agent's many checkpoints never push out the person's own.
    const same = this.checkpoints(row.projectId).filter((c) => c.by === row.by);
    const dropped: DroppedCheckpoint[] = [];
    for (const old of same.slice(CHECKPOINTS_MAX)) {
      dropped.push({ id: old.id, ref: this.readParts(old.id).git?.ref !== undefined });
      this.checkpointRows.delete(old.id);
      this.checkpointPartRows.delete(old.id);
    }
    return dropped;
  }

  setCheckpointParts(id: string, parts: CheckpointParts): boolean {
    if (!this.checkpointRows.has(id)) return false;
    const given = Object.fromEntries(Object.entries(parts).filter(([, v]) => v !== undefined));
    this.checkpointPartRows.set(id, JSON.stringify({ ...this.readParts(id), ...given }));
    return true;
  }

  setCheckpointLabel(id: string, label: string): boolean {
    const json = this.checkpointRows.get(id);
    const row = json === undefined ? undefined : this.readCheckpoint(json);
    if (!row) return false;
    this.checkpointRows.set(id, JSON.stringify({ ...row, label }));
    return true;
  }

  checkpointDetail(projectId: string, id: string): CheckpointDetail | undefined {
    const json = this.checkpointRows.get(id);
    const row = json === undefined ? undefined : this.readCheckpoint(json);
    if (!row || row.projectId !== projectId) return undefined;
    const parsed = CheckpointDetail.safeParse({ ...row, ...this.readParts(id) });
    return parsed.success ? parsed.data : undefined;
  }

  checkpoints(projectId: string): Checkpoint[] {
    return [...this.checkpointRows.values()]
      .flatMap((v) => this.readCheckpoint(v) ?? [])
      .filter((c) => c.projectId === projectId)
      .sort((a, b) => b.ts - a.ts || cmp(b.id, a.id));
  }

  setCheckpointMissing(id: string, missing: readonly CheckpointPart[]): boolean {
    const json = this.checkpointRows.get(id);
    const row = json === undefined ? undefined : this.readCheckpoint(json);
    if (!row) return false;
    this.checkpointRows.set(id, JSON.stringify({ ...row, missing: [...missing] }));
    return true;
  }

  clearDerived(): void {
    for (const s of this.sessionRows.values()) delete s.summary;
    this.usageRows.clear();
  }

  close(): void {}
}
