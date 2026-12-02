// Plans of the projects (docs/09 §3). Plan files are read when a live session starts, after the
// agent edits one and when a turn ends, and only when their size or time changed; a reading that
// differs from the project's last one goes into the session as `plan.reported` (channel `fs`).
// A project's plan, progress and forecast are worked out from its sessions' plan events and active
// time; listeners hear when a project's plan changed. The agent's own report comes through the MCP
// tools as `plan.reported` (source `mcp`) and `plan.step` (channel `mcp`) and wins over the plan
// files (docs/09 §3.1, A8.11). Reading is read only (docs/09 §3.2).
import {
  buildPlan,
  type Clock,
  type Draft,
  forecastProject,
  leafSteps,
  PLAN_FILES,
  PLAN_KINDS,
  type PlanBrief,
  type PlanStep,
  type ProjectForecastReport,
  type ProjectPlanReport,
  planProgress,
  type SessionActivity,
  type SeyirEvent,
  sessionActivity,
  steadyProject,
} from '@seyir/core';
import type { ForecastChecks } from '../accuracy/checks.ts';
import type { Pipeline } from '../pipeline/pipeline.ts';
import { type ProjectRef, resolveProject } from '../sessions/project.ts';
import type { SessionTracker } from '../sessions/tracker.ts';
import type { SessionRow, Store } from '../store/store.ts';
import { systemTimers, type Timers } from '../timers.ts';
import { findPlanFiles, type PlanFiles, type PlanReading, readPlanFiles } from './files.ts';

export interface PlanServiceOptions {
  store: Store;
  tracker: SessionTracker;
  clock: Clock;
  /** Puts a plan file reading into a session: the pipeline's intake. */
  submit: (draft: Draft) => void;
  timers?: Timers;
  find?: (root: string) => PlanFiles | undefined;
  read?: (root: string, files: PlanFiles) => PlanReading;
  resolve?: (cwd: string) => ProjectRef;
  /** Sessions whose folders are not the person's: the demo's (docs/17 §6). */
  skip?: (sessionId: string) => boolean;
  /** Wait after a trigger before reading (250 ms): a burst of edits costs one read. */
  readDelayMs?: number;
  /** A worked-out plan is reused this long while no plan event arrives (30 s, docs/09 §1.5). */
  reuseMs?: number;
  /** Keeps the step forecasts, to measure how well they hold (docs/09 §9). */
  checks?: ForecastChecks;
  onError?: (err: unknown) => void;
}

export type PlanListener = (projectId: string) => void;

/** Sessions of one project a plan is built from, newest first. */
const MAX_SESSIONS = 500;
/** Sessions whose plan events are kept between requests. */
const MAX_PLAN_EVENTS = 1000;
/** Sessions whose active stretches are kept: a long session has thousands of requests. */
const MAX_ACTIVITIES = 200;
const MAX_KEPT = 1000;

const KINDS: readonly string[] = PLAN_KINDS;
const PLAN_NAMES: ReadonlySet<string> = new Set(PLAN_FILES);
/** Channels of the agent at work: an imported log or the engine's own events start no reading. */
const LIVE: ReadonlySet<string> = new Set(['hook', 'mod']);

const isPlanPath = (p: string) => PLAN_NAMES.has(p.split(/[\\/]/).pop() ?? '');

/** What a reading says, compared between readings. */
const shape = (steps: readonly PlanStep[]) =>
  JSON.stringify(steps.map((s) => [s.id, s.title, s.status, s.weight, s.parentId ?? '']));

/** Sets a key as the newest; the oldest keys go past `max`. */
function remember<V>(map: Map<string, V>, key: string, value: V, max: number): V {
  map.delete(key);
  map.set(key, value);
  while (map.size > max) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
  return value;
}

interface Waiting {
  sessionId: string;
  agent: SeyirEvent['agent'];
  project: ProjectRef;
  timer: unknown;
}

export class PlanService {
  private readonly store: Store;
  private readonly tracker: SessionTracker;
  private readonly clock: Clock;
  private readonly submit: (draft: Draft) => void;
  private readonly timers: Timers;
  private readonly find: (root: string) => PlanFiles | undefined;
  private readonly read: (root: string, files: PlanFiles) => PlanReading;
  private readonly resolve: (cwd: string) => ProjectRef;
  private readonly skip: (sessionId: string) => boolean;
  private readonly readDelayMs: number;
  private readonly reuseMs: number;
  private readonly checks: ForecastChecks | undefined;
  private readonly onError: (err: unknown) => void;

  /** Readings waiting for their delay, by project root. */
  private readonly waiting = new Map<string, Waiting>();
  /** The plan files' stamp at the last reading, by project root. */
  private readonly stamps = new Map<string, string>();
  /** What the project's plan file said last, by project id. */
  private readonly reported = new Map<string, string>();
  /** Edits to a plan file under way: `session|toolUseId`. */
  private readonly editing = new Map<string, true>();
  private readonly projects = new Map<string, ProjectRef>();
  private readonly planEvents = new Map<string, { version: string; events: SeyirEvent[] }>();
  private readonly activities = new Map<string, { version: string; at: number; activity: SessionActivity }>();
  private readonly reports = new Map<string, { key: string; report: ProjectPlanReport }>();
  private readonly listeners = new Set<PlanListener>();

  constructor(opts: PlanServiceOptions) {
    this.store = opts.store;
    this.tracker = opts.tracker;
    this.clock = opts.clock;
    this.submit = opts.submit;
    this.timers = opts.timers ?? systemTimers;
    this.find = opts.find ?? findPlanFiles;
    this.read = opts.read ?? readPlanFiles;
    this.resolve = opts.resolve ?? ((cwd) => resolveProject(cwd));
    this.skip = opts.skip ?? (() => false);
    this.readDelayMs = opts.readDelayMs ?? 250;
    this.reuseMs = opts.reuseMs ?? 30_000;
    this.checks = opts.checks;
    this.onError = opts.onError ?? (() => {});
  }

  /** Follows the pipeline from now on, after the tracker; returns the unsubscribe function. */
  attach(pipeline: Pipeline): () => void {
    return pipeline.subscribe(({ event }) => this.observe(event));
  }

  /** Called with a project's id when its plan changed: the stream's `plan.updated`. */
  subscribe(listener: PlanListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  observe(e: SeyirEvent): void {
    if (this.skip(e.sessionId)) return;
    if (LIVE.has(e.channel)) {
      switch (e.kind) {
        case 'session.started':
          this.schedule(e.sessionId, e.agent, e.cwd);
          break;
        case 'tool.started':
          if ((e.category === 'edit' || e.category === 'create') && e.paths.some(isPlanPath)) {
            remember(this.editing, `${e.sessionId}|${e.toolUseId}`, true, MAX_KEPT);
          }
          break;
        case 'tool.finished':
          if (this.editing.delete(`${e.sessionId}|${e.toolUseId}`) && e.ok) this.schedule(e.sessionId, e.agent);
          break;
        case 'turn.completed':
          this.schedule(e.sessionId, e.agent);
          break;
        default:
          break;
      }
    }
    if (KINDS.includes(e.kind)) this.changed(e.sessionId);
  }

  /**
   * The project's plan, progress and forecast. Worked out again when a plan event arrived and
   * otherwise at most every 30 s: the active step's time grows as the agent works (docs/09 §1.5).
   */
  report(projectId: string): ProjectPlanReport {
    const now = this.clock.now();
    const rows = this.store.sessions({ projectId, limit: MAX_SESSIONS });
    const events: SeyirEvent[] = [];
    const parts: string[] = [];
    for (const row of rows) {
      const p = this.planEventsOf(row);
      if (p.events.length === 0) continue;
      events.push(...p.events);
      parts.push(`${row.id}:${p.version}`);
    }
    const key = parts.join('|');
    const known = this.reports.get(projectId);
    if (known && known.key === key && now - known.report.at < this.reuseMs) return known.report;

    const from = events.reduce((min, e) => Math.min(min, e.ts), Number.POSITIVE_INFINITY);
    const activity =
      events.length === 0 ? [] : rows.filter((r) => (r.endedAt ?? now) >= from).map((r) => this.activityOf(r, now));
    const plan = buildPlan(events, activity, now);
    const steps = plan ? leafSteps(plan.steps) : [];
    // The step at hand is forecast and kept; the steps done since settle theirs (docs/09 §9).
    if (plan?.tracked) this.checks?.steps(projectId, plan.source, steps);
    const next: ProjectForecastReport = !plan
      ? { ok: false, reason: 'no-plan' }
      : plan.tracked
        ? forecastProject(steps)
        : { ok: false, reason: 'untracked' };
    // The same plan worked out again as the active step's time grows: a change of less than a
    // tenth keeps the shown forecast (docs/09 §1.5). A step change shows at once.
    const forecast =
      known && known.key === key && steadyProject(known.report.forecast, next) ? known.report.forecast : next;
    const progress = forecast.ok ? forecast.progress : plan ? planProgress(steps) : undefined;
    const report: ProjectPlanReport = {
      projectId,
      ...(plan ? { plan } : {}),
      ...(progress === undefined ? {} : { progress }),
      forecast,
      at: now,
    };
    remember(this.reports, projectId, { key, report }, MAX_KEPT);
    return report;
  }

  /**
   * What one source of the project's plan holds now (A8.11): the agent's own report (`mcp`) with each
   * step's latest state, or the plan file's reading. Empty when that source has no step. The MCP tools
   * ask it which step ids are known and to add a step to the end of the agent's plan.
   */
  sourceSteps(projectId: string, source: 'mcp' | 'plan-file'): PlanStep[] {
    const events: SeyirEvent[] = [];
    for (const row of this.store.sessions({ projectId, limit: MAX_SESSIONS })) {
      for (const e of this.planEventsOf(row).events) {
        if ((e.kind === 'plan.reported' && e.source === source) || e.kind === 'plan.step') events.push(e);
      }
    }
    const plan = buildPlan(events, [], this.clock.now());
    if (!plan || plan.source !== source) return [];
    return plan.steps.map((s) => ({
      id: s.id,
      title: s.title,
      status: s.status,
      weight: s.weight,
      ...(s.parentId === undefined ? {} : { parentId: s.parentId }),
    }));
  }

  /** The active plan in short, for the project detail; undefined when the project has none. */
  brief(projectId: string): PlanBrief | undefined {
    const r = this.report(projectId);
    if (!r.plan) return undefined;
    const leaves = leafSteps(r.plan.steps);
    const active = leaves.find((s) => s.status === 'active');
    return {
      source: r.plan.source,
      steps: leaves.length,
      done: leaves.filter((s) => s.status === 'done').length,
      ...(r.progress === undefined ? {} : { progress: r.progress }),
      ...(active ? { active: active.title } : {}),
    };
  }

  /**
   * Moves the forecast on while a step is at work in a project that has an open session: its
   * listeners hear at most every 30 s (docs/09 §1.5). Projects nobody asked about are left alone.
   */
  tick(): void {
    const now = this.clock.now();
    for (const projectId of this.tracker.openByProject().keys()) {
      const shown = this.reports.get(projectId)?.report;
      if (!shown?.plan?.tracked || now - shown.at < this.reuseMs) continue;
      if (shown.plan.steps.some((s) => s.status === 'active')) this.tell(projectId);
    }
  }

  dispose(): void {
    for (const w of this.waiting.values()) this.timers.clear(w.timer);
    this.waiting.clear();
    this.listeners.clear();
  }

  private projectOf(cwd: string): ProjectRef {
    const known = this.projects.get(cwd);
    return known ?? remember(this.projects, cwd, this.resolve(cwd), MAX_KEPT);
  }

  /** A reading of the session's project after the delay; the latest session asking gets it. */
  private schedule(sessionId: string, agent: SeyirEvent['agent'], cwd?: string): void {
    const dir = cwd ?? this.tracker.summary(sessionId)?.cwd;
    if (!dir) return;
    const project = this.projectOf(dir);
    const known = this.waiting.get(project.root);
    if (known) {
      known.sessionId = sessionId;
      known.agent = agent;
      return;
    }
    const timer = this.timers.set(() => this.readNow(project.root), this.readDelayMs);
    this.waiting.set(project.root, { sessionId, agent, project, timer });
  }

  private readNow(root: string): void {
    const w = this.waiting.get(root);
    this.waiting.delete(root);
    if (!w) return;
    try {
      const files = this.find(root);
      const stamp = files?.stamp ?? '';
      if (this.stamps.get(root) === stamp) return;
      remember(this.stamps, root, stamp, MAX_KEPT);
      const steps = files ? this.read(root, files).steps : [];
      const last = this.lastReading(w.project.id);
      // A project that never had a plan file says nothing; one whose file went away says so once.
      if (steps.length === 0 && (last === undefined || last === shape([]))) return;
      const text = shape(steps);
      if (text === last) return;
      remember(this.reported, w.project.id, text, MAX_KEPT);
      this.submit({
        sessionId: w.sessionId,
        agent: w.agent,
        channel: 'fs',
        kind: 'plan.reported',
        source: 'plan-file',
        steps,
      });
    } catch (err) {
      this.onError(err);
    }
  }

  /** What the project's plan file said last: this run's reading, or the newest stored one. */
  private lastReading(projectId: string): string | undefined {
    const known = this.reported.get(projectId);
    if (known !== undefined) return known;
    let latest: Extract<SeyirEvent, { kind: 'plan.reported' }> | undefined;
    for (const row of this.store.sessions({ projectId, limit: MAX_SESSIONS })) {
      for (const e of this.planEventsOf(row).events) {
        if (e.kind !== 'plan.reported' || e.source !== 'plan-file') continue;
        if (!latest || e.ts > latest.ts || (e.ts === latest.ts && e.id > latest.id)) latest = e;
      }
    }
    return latest ? remember(this.reported, projectId, shape(latest.steps), MAX_KEPT) : undefined;
  }

  /** A plan event arrived: the project's plan is worked out again and its listeners hear. */
  private changed(sessionId: string): void {
    let projectId = this.tracker.summary(sessionId)?.projectId;
    if (projectId === undefined) {
      // A session's first events: its row is written now rather than after the tracker's wait.
      this.tracker.flush();
      projectId = this.tracker.summary(sessionId)?.projectId;
    }
    if (projectId === undefined) return;
    this.reports.delete(projectId);
    this.tell(projectId);
  }

  private tell(projectId: string): void {
    for (const l of this.listeners) {
      try {
        l(projectId);
      } catch (err) {
        this.onError(err);
      }
    }
  }

  /** A version that changes when the session's events can: an open session's count, or its end. */
  private versionOf(row: SessionRow): { live: boolean; version: string } {
    const live = this.tracker.revision(row.id);
    return live === undefined
      ? { live: false, version: `stored:${row.state}:${row.endedAt ?? ''}` }
      : { live: true, version: live };
  }

  private planEventsOf(row: SessionRow): { version: string; events: SeyirEvent[] } {
    const { live, version } = this.versionOf(row);
    const known = this.planEvents.get(row.id);
    if (known?.version === version) return known;
    const events = live
      ? (this.tracker.eventsOf(row.id)?.events ?? []).filter((e) => KINDS.includes(e.kind))
      : this.store.events({ sessionId: row.id, kinds: KINDS });
    return remember(this.planEvents, row.id, { version, events }, MAX_PLAN_EVENTS);
  }

  private activityOf(row: SessionRow, now: number): SessionActivity {
    const { live, version } = this.versionOf(row);
    const known = this.activities.get(row.id);
    // An open session's last stretch grows with the clock: worked out again at most every 30 s.
    if (known && known.version === version && (!live || now - known.at < this.reuseMs)) return known.activity;
    const events = live ? (this.tracker.eventsOf(row.id)?.events ?? []) : this.store.events({ sessionId: row.id });
    const activity = sessionActivity(events, now);
    return remember(this.activities, row.id, { version, at: now, activity }, MAX_ACTIVITIES).activity;
  }
}
