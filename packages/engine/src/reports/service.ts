// Reports (docs/15 §5, decision 0031 item 16): the engine gathers what a report needs from the store and
// its services (the session's events and summary, the diff, findings, plans, the forecast, the scorecard,
// the last checkpoint's screenshots) and core words it, without a model. Everything read here already
// passed the secret filter when it came in; core filters every text once more. The file is the answer of
// the route: nothing is written anywhere.
import fs from 'node:fs';
import { agentDisplayName, claudeCodeDisplayName } from '@seyir/adapters';
import {
  type AgentKind,
  type Clock,
  type DayUsageRow,
  dayReport,
  type Lang,
  type ProjectPlanReport,
  projectReport,
  REPORT_SHOTS_MAX,
  type RenderedReport,
  type ReportFormat,
  type ReportProject,
  renderReport,
  type Scorecard,
  type SessionDiff,
  type SessionSummary,
  type SeyirEvent,
  sessionReport,
} from '@seyir/core';
import type { ShotsBook } from '../preview/shots.ts';
import type { LayerLookup } from '../sessions/feed.ts';
import type { TaskLookup } from '../sessions/tasks.ts';
import type { ProjectRow, Store } from '../store/store.ts';

export interface ReportServiceOptions {
  clock: Clock;
  store: Pick<
    Store,
    'getProject' | 'sessions' | 'getSession' | 'usageRange' | 'findings' | 'scoreHistory' | 'checkpoints'
  >;
  /** A session's summary and events (the tracker). */
  sessions: {
    summary(sessionId: string): SessionSummary | undefined;
    eventsOf(sessionId: string): { events: SeyirEvent[] } | undefined;
  };
  plans?: { report(projectId: string): ProjectPlanReport };
  findings?: { scorecard(projectId: string): Promise<Scorecard | undefined>; checked(projectId: string): boolean };
  /** The session's diff against the last commit; a miss leaves the line counts out. */
  diffs?: { session(projectId: string, sessionId: string): Promise<SessionDiff | { miss: string }> };
  /** The map layers of a session's project (`mapLayers`), so files are told by their layer. */
  layers?: (s: SessionSummary) => LayerLookup | undefined;
  /** Project tasks of a session's folder (`npm run x`), so a test run is known as one. */
  tasks?: (cwd: string) => TaskLookup | undefined;
  /** The checkpoints' screenshots. */
  shots?: Pick<ShotsBook, 'state' | 'file'>;
  /** Minutes east of UTC at a moment; the system's zone when left out. */
  tzOffsetMinutes?: (ts: number) => number;
  /** How a screenshot file is read; `fs.readFileSync` when left out. */
  readFile?: (file: string) => Uint8Array;
  /** Sessions that are not the person's (the demo's): never reported. */
  skip?: (sessionId: string) => boolean;
  /** How long the diff or the scorecard may take before the report goes without it (10 s). */
  partMs?: number;
}

export interface ReportAsk {
  lang: Lang;
  format: ReportFormat;
  expert: boolean;
}

/** The report, or which part of the request named nothing the engine knows. */
export type ReportOutcome = { ok: true; report: RenderedReport } | { ok: false; miss: 'project' | 'session' };

const DAY_MS = 86_400_000;
/** Sessions read per page while looking for a day's. */
const PAGE = 200;

const systemOffset = (ts: number): number => -new Date(ts).getTimezoneOffset();

function agentName(agent: AgentKind): string {
  return agent === 'claude-code' ? claudeCodeDisplayName : agent;
}

const projectOf = (p: ProjectRow): ReportProject => ({ id: p.id, name: p.name, root: p.root });

/** Widths in the order a report shows them: the desktop first, then the phone, then the tablet. */
const WIDTH_RANK: Readonly<Record<number, number>> = { 1280: 0, 390: 1, 820: 2 };

export class ReportService {
  private readonly opts: ReportServiceOptions;

  constructor(opts: ReportServiceOptions) {
    this.opts = opts;
  }

  private offset(ts: number): number {
    try {
      return (this.opts.tzOffsetMinutes ?? systemOffset)(ts);
    } catch {
      return 0;
    }
  }

  /** The promise's value, or undefined when it fails or takes longer than `partMs`. */
  private async within<T>(work: Promise<T> | undefined): Promise<T | undefined> {
    if (!work) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), this.opts.partMs ?? 10_000);
    });
    try {
      return await Promise.race([work.catch(() => undefined), late]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  /** Whether the project is one the store keeps. */
  knows(projectId: string): boolean {
    return this.opts.store.getProject(projectId) !== undefined;
  }

  /** The session report of one of the project's sessions. */
  async session(projectId: string, sessionId: string, ask: ReportAsk): Promise<ReportOutcome> {
    const { store } = this.opts;
    const project = store.getProject(projectId);
    if (!project) return { ok: false, miss: 'project' };
    const s = this.opts.skip?.(sessionId) ? undefined : this.opts.sessions.summary(sessionId);
    if (!s || s.projectId !== projectId) return { ok: false, miss: 'session' };
    const events = this.opts.sessions.eventsOf(sessionId)?.events ?? [];
    const layers = this.opts.layers?.(s);
    const task = s.cwd ? this.opts.tasks?.(s.cwd) : undefined;
    const diff = await this.within(this.opts.diffs?.session(projectId, sessionId));
    const now = this.opts.clock.now();
    const doc = sessionReport({
      lang: ask.lang,
      expert: ask.expert,
      now,
      tzOffsetMinutes: this.offset(now),
      project: projectOf(project),
      agentName: agentName(s.agent),
      session: s,
      events,
      ...(layers ? { layerOf: layers.layerOf } : {}),
      ...(task ? { task } : {}),
      ...(diff && 'files' in diff ? { diff: { base: diff.base, files: diff.files } } : {}),
      findings: store.findings(projectId),
    });
    return { ok: true, report: renderReport(doc, ask.format) };
  }

  /** The day report of a local calendar day (`YYYY-MM-DD`). */
  async day(day: string, ask: ReportAsk): Promise<RenderedReport> {
    const { store } = this.opts;
    const [y, m, d] = day.split('-').map(Number);
    const midnight = Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1);
    const from = midnight - this.offset(midnight) * 60_000;
    const to = midnight + DAY_MS - this.offset(midnight + DAY_MS) * 60_000;
    const rows = store.usageRange({ from: day, to: day }).filter((r) => !this.opts.skip?.(r.sessionId));
    // The day's sessions: those with usage that day, and those begun that day (newest first in the store).
    const ids = new Set(rows.map((r) => r.sessionId));
    let before: string | undefined;
    for (;;) {
      const page = store.sessions({ limit: PAGE, ...(before === undefined ? {} : { before }) });
      for (const row of page) if (row.startedAt >= from && row.startedAt < to) ids.add(row.id);
      const last = page[page.length - 1];
      if (page.length < PAGE || !last || last.startedAt < from) break;
      before = last.id;
    }
    const sessions: SessionSummary[] = [];
    for (const id of ids) {
      if (this.opts.skip?.(id)) continue;
      const s = this.opts.sessions.summary(id);
      if (s && s.startedAt < to && s.lastEventAt >= from) sessions.push(s);
    }
    const projectOfSession = new Map(sessions.map((s) => [s.id, s.projectId]));
    const agentOfSession = new Map(sessions.map((s) => [s.id, s.agent]));
    const usage: DayUsageRow[] = rows.flatMap((r) => {
      const projectId = projectOfSession.get(r.sessionId) ?? store.getSession(r.sessionId)?.projectId;
      const agent = agentOfSession.get(r.sessionId) ?? store.getSession(r.sessionId)?.agent;
      return projectId === undefined
        ? []
        : [
            {
              sessionId: r.sessionId,
              projectId,
              inputTokens: r.inputTokens,
              outputTokens: r.outputTokens,
              cacheReadTokens: r.cacheReadTokens,
              cacheCreationTokens: r.cacheCreationTokens,
              ...(r.costUsd === undefined ? {} : { costUsd: r.costUsd }),
              ...(agent === undefined ? {} : { agent }),
            },
          ];
    });
    const projectIds = new Set([...sessions.map((s) => s.projectId), ...usage.map((r) => r.projectId)]);
    const projects = [...projectIds].flatMap((id) => {
      const p = store.getProject(id);
      if (!p) return [];
      const plan = this.opts.plans?.report(id);
      return [{ ...projectOf(p), ...(plan ? { plan } : {}), scores: store.scoreHistory(id) }];
    });
    const now = this.opts.clock.now();
    const doc = dayReport({
      lang: ask.lang,
      expert: ask.expert,
      now,
      tzOffsetMinutes: this.offset(now),
      day,
      from,
      to,
      sessions: sessions.map((summary) => ({ summary })),
      projects,
      usage,
      agentName: agentDisplayName,
    });
    return renderReport(doc, ask.format);
  }

  /** The project status report, with the screenshots of the last checkpoint that has them. */
  async project(projectId: string, ask: ReportAsk): Promise<ReportOutcome> {
    const { store } = this.opts;
    const project = store.getProject(projectId);
    if (!project) return { ok: false, miss: 'project' };
    const plan = this.opts.plans?.report(projectId);
    const scorecard = await this.within(this.opts.findings?.scorecard(projectId));
    const checkpoint = this.lastShots(projectId);
    const now = this.opts.clock.now();
    const doc = projectReport({
      lang: ask.lang,
      expert: ask.expert,
      now,
      tzOffsetMinutes: this.offset(now),
      project: projectOf(project),
      ...(plan ? { plan } : {}),
      ...(scorecard ? { scorecard } : {}),
      findings: store.findings(projectId),
      checked: this.opts.findings?.checked(projectId) ?? false,
      ...(checkpoint ? { checkpoint } : {}),
    });
    return { ok: true, report: renderReport(doc, ask.format) };
  }

  /** The newest checkpoint whose shots are kept, with at most `REPORT_SHOTS_MAX` of them read. */
  private lastShots(projectId: string) {
    const shots = this.opts.shots;
    if (!shots) return undefined;
    const read = this.opts.readFile ?? ((file: string) => new Uint8Array(fs.readFileSync(file)));
    for (const cp of this.opts.store.checkpoints(projectId)) {
      const state = shots.state(projectId, cp.id);
      if (state.state !== 'done' || state.items.length === 0) continue;
      const items = state.items
        .map((item, i) => ({ item, i }))
        .sort((a, b) => (WIDTH_RANK[a.item.width] ?? 9) - (WIDTH_RANK[b.item.width] ?? 9) || a.i - b.i)
        .slice(0, REPORT_SHOTS_MAX);
      const list = items.flatMap(({ item }) => {
        const file = shots.file(projectId, cp.id, item.name);
        if (file === undefined) return [];
        try {
          return [{ page: item.page, width: item.width, png: read(file) }];
        } catch {
          return [];
        }
      });
      if (list.length > 0) return { checkpoint: cp, shots: list };
    }
    return undefined;
  }
}
