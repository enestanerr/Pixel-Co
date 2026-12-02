// Read API (docs/18 §3). Every route parses its query with the shared schemas from core and
// answers from the store, the session tracker, the narrator and the plans. Nothing here writes
// but the forecasts worked out on the way, which are kept to measure them (docs/09 §9).
import {
  type AgentKind,
  CommonQuery,
  EventsQuery,
  type FeedPage,
  FeedQuery,
  type ForecastAccuracy,
  feedPage,
  type LimitsReport,
  PageQuery,
  type ProjectDetail,
  type ProjectItem,
  type ProjectList,
  type ProjectPlanReport,
  type Provenance,
  type SessionPace,
  type SessionPage,
  totalTokens,
  type UsageAmount,
  type UsageBy,
  UsageQuery,
  type UsageReport,
  type UsageRow,
} from '@seyir/core';
import type { Hono } from 'hono';
import type { ForecastChecks } from '../accuracy/checks.ts';
import { SystemClock } from '../ids.ts';
import { LimitForecaster } from '../limits/forecaster.ts';
import type { PlanService } from '../plans/service.ts';
import type { FeedService } from '../sessions/feed.ts';
import type { SessionTracker } from '../sessions/tracker.ts';
import type { ProjectRow, Store, UsageRollupRow } from '../store/store.ts';
import { langOf, problem, query } from './http.ts';

export interface ApiDeps {
  store: Store;
  tracker: SessionTracker;
  /** Feed, "now" card and summary text; left out, those routes are not there. */
  feed?: FeedService;
  /** Each agent's connection level, read from its settings; an agent left out counts as 0. */
  levels?: () => Partial<Record<AgentKind, number>>;
  /** Plans, progress and forecasts; left out, the plan route is not there. */
  plans?: PlanService;
  /** Limit windows and their forecast, shared with the stream; left out, one on the system clock. */
  limits?: LimitForecaster;
  /** The kept forecasts and how well they held; left out, the accuracy route is not there. */
  checks?: ForecastChecks;
}

const projectItem = (p: ProjectRow, open: number): ProjectItem => ({
  id: p.id,
  name: p.name,
  root: p.root,
  firstSeen: p.firstSeen,
  lastSeen: p.lastSeen,
  openSessions: open,
});

/** Sums rollup rows; the cost stays unknown when any row's price is unknown. */
function amount(rows: readonly UsageRollupRow[]): UsageAmount {
  let input = 0;
  let output = 0;
  let cacheRead = 0;
  let cacheWrite = 0;
  let cost: number | undefined = 0;
  for (const r of rows) {
    input += r.inputTokens;
    output += r.outputTokens;
    cacheRead += r.cacheReadTokens;
    cacheWrite += r.cacheCreationTokens;
    cost = cost === undefined || r.costUsd === undefined ? undefined : cost + r.costUsd;
  }
  const provenance: Provenance =
    rows.length === 0 ? 'unknown' : rows.every((r) => r.sourceChannel === 'otel') ? 'measured' : 'estimated';
  // A cost is measured only when every row says so; rows from before the label count as estimated.
  const costProvenance: Provenance =
    rows.length === 0 || cost === undefined
      ? 'unknown'
      : rows.every((r) => r.costProvenance === 'measured')
        ? 'measured'
        : 'estimated';
  return {
    input,
    output,
    cacheRead,
    cacheWrite,
    totalTokens: totalTokens({ input, output, cacheWrite }),
    ...(cost === undefined || rows.length === 0 ? {} : { costUsd: cost }),
    provenance,
    costProvenance,
  };
}

const KEY: Record<Exclude<UsageBy, 'agent'>, (r: UsageRollupRow) => string> = {
  day: (r) => r.day,
  model: (r) => r.model,
  session: (r) => r.sessionId,
};

export function mountApi(app: Hono, deps: ApiDeps): void {
  const { store, tracker } = deps;
  const limits = deps.limits ?? new LimitForecaster({ store, clock: new SystemClock() });

  app.use('/api/*', async (c, next) => {
    await next();
    c.header('cache-control', 'no-store');
  });

  app.get('/api/v1/projects', (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const open = tracker.openByProject();
    const body: ProjectList = { items: store.projects().map((p) => projectItem(p, open.get(p.id) ?? 0)) };
    return c.json(body);
  });

  app.get('/api/v1/projects/:id', (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const p = store.getProject(c.req.param('id'));
    if (!p) return problem(c, 'not-found');
    const stats = store.projectStats(p.id);
    const levels = deps.levels?.() ?? {};
    const plan = deps.plans?.brief(p.id);
    const body: ProjectDetail = {
      ...projectItem(p, tracker.openByProject().get(p.id) ?? 0),
      sessions: stats.sessions,
      agents: stats.agents,
      connection: stats.agents.map((agent) => ({ agent, level: levels[agent] ?? 0 })),
      ...(plan ? { plan } : {}),
    };
    return c.json(body);
  });

  const plans = deps.plans;
  if (plans) {
    app.get('/api/v1/projects/:id/plan', (c) => {
      const q = query(c, CommonQuery);
      if (!q.ok) return q.response;
      const p = store.getProject(c.req.param('id'));
      if (!p) return problem(c, 'not-found');
      const body: ProjectPlanReport = plans.report(p.id);
      return c.json(body);
    });
  }

  const checks = deps.checks;
  if (checks) {
    app.get('/api/v1/projects/:id/accuracy', (c) => {
      const q = query(c, CommonQuery);
      if (!q.ok) return q.response;
      const p = store.getProject(c.req.param('id'));
      if (!p) return problem(c, 'not-found');
      // The plan worked out first settles the steps done since it was last asked for.
      plans?.report(p.id);
      const body: ForecastAccuracy = checks.report(p.id);
      return c.json(body);
    });
  }

  app.get('/api/v1/projects/:id/sessions', (c) => {
    const q = query(c, PageQuery);
    if (!q.ok) return q.response;
    const projectId = c.req.param('id');
    if (!store.getProject(projectId)) return problem(c, 'not-found');
    const { limit, before } = q.data;
    if (before !== undefined && store.getSession(before)?.projectId !== projectId) {
      return problem(c, 'invalid-request', 'before');
    }
    const rows = store.sessions({ projectId, limit: limit + 1, ...(before === undefined ? {} : { before }) });
    const pageRows = rows.slice(0, limit);
    const body: SessionPage = {
      items: pageRows.flatMap((r) => tracker.summary(r.id, r) ?? []),
      ...(rows.length > limit ? { next: pageRows[pageRows.length - 1]?.id } : {}),
    };
    return c.json(body);
  });

  app.get('/api/v1/sessions/:id', (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const summary = tracker.summary(c.req.param('id'));
    return summary ? c.json(summary) : problem(c, 'not-found');
  });

  app.get('/api/v1/sessions/:id/pace', (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const body: SessionPace | undefined = tracker.pace(c.req.param('id'));
    return body ? c.json(body) : problem(c, 'not-found');
  });

  const feed = deps.feed;
  if (feed) {
    app.get('/api/v1/sessions/:id/feed', (c) => {
      const q = query(c, FeedQuery);
      if (!q.ok) return q.response;
      const id = c.req.param('id');
      const lang = langOf(c);
      const voice = q.data.voice ?? 'simple';
      const turns = feed.turns(id, lang, voice);
      if (!turns) return problem(c, 'not-found');
      const { limit, before } = q.data;
      if (before !== undefined && !turns.some((t) => t.id === before)) return problem(c, 'invalid-request', 'before');
      const page = feedPage(turns, { limit, ...(before === undefined ? {} : { before }) });
      const now = before === undefined ? feed.now(id, lang, voice) : undefined;
      const body: FeedPage = { ...page, ...(now ? { now } : {}) };
      return c.json(body);
    });

    app.get('/api/v1/sessions/:id/summary', (c) => {
      const q = query(c, CommonQuery);
      if (!q.ok) return q.response;
      const report = feed.report(c.req.param('id'), langOf(c), q.data.voice ?? 'simple');
      return report ? c.json(report) : problem(c, 'not-found');
    });
  }

  app.get('/api/v1/sessions/:id/events', (c) => {
    const q = query(c, EventsQuery);
    if (!q.ok) return q.response;
    const sessionId = c.req.param('id');
    if (!store.getSession(sessionId) && store.countEvents({ sessionId }) === 0) return problem(c, 'not-found');
    const { limit, before, kind } = q.data;
    const events = store.events({
      sessionId,
      order: 'id-desc',
      limit: limit + 1,
      ...(before === undefined ? {} : { before }),
      ...(kind === undefined ? {} : { kinds: kind }),
    });
    const items = events.slice(0, limit);
    return c.json({ items, ...(events.length > limit ? { next: items[items.length - 1]?.id } : {}) });
  });

  app.get('/api/v1/projects/:id/usage', (c) => {
    const q = query(c, UsageQuery);
    if (!q.ok) return q.response;
    const projectId = c.req.param('id');
    if (!store.getProject(projectId)) return problem(c, 'not-found');
    const { from, to, by } = q.data;
    const rows = store.usageRange({
      projectId,
      ...(from === undefined ? {} : { from }),
      ...(to === undefined ? {} : { to }),
    });
    const groups = new Map<string, UsageRollupRow[]>();
    // A session is one agent's; a row whose session is gone counts as an unknown agent's.
    const keyOf = by === 'agent' ? (r: UsageRollupRow) => store.getSession(r.sessionId)?.agent ?? 'unknown' : KEY[by];
    for (const r of rows) {
      const key = keyOf(r);
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    const out: UsageRow[] = [...groups.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, list]) => ({ key, ...amount(list) }));
    const body: UsageReport = {
      projectId,
      by,
      ...(from === undefined ? {} : { from }),
      ...(to === undefined ? {} : { to }),
      rows: out,
      total: amount(rows),
    };
    return c.json(body);
  });

  app.get('/api/v1/limits', (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const body: LimitsReport = { windows: limits.windows() };
    return c.json(body);
  });
}
