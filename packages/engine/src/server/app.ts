// HTTP application and loopback listener (docs/18, docs/20 §3). Only 127.0.0.1 is listened
// on; a busy port is reported, never swapped for another one. Every request passes the Host
// and Origin check; every route but the workshop files and the code exchange needs the token.
import type { Server } from 'node:http';
import { serve } from '@hono/node-server';
import { type Context, Hono } from 'hono';
import { SeyirError } from '../errors.ts';
import type { FormatGuard } from '../health/guard.ts';
import type { Pipeline } from '../pipeline/pipeline.ts';
import type { PluginRoute } from '../setup/heard.ts';
import type { SetupService } from '../setup/service.ts';
import { mountAgents } from './agents.ts';
import { type AlertRoutesDeps, type DemoDeps, mountAlerts, mountDemo } from './alerts.ts';
import { type ApiDeps, mountApi } from './api.ts';
import { EXCHANGE_PATH, mountAuth } from './auth.ts';
import type { BodyLimits } from './body.ts';
import { type BudgetRoutesDeps, mountBudget } from './budget.ts';
import { type CheckpointRoutesDeps, mountCheckpoints } from './checkpoints.ts';
import type { CodeBook } from './codes.ts';
import { type ControlDeps, mountControl } from './control.ts';
import { type DataRoutesDeps, mountData } from './data.ts';
import { mountDb } from './db.ts';
import { type FindingRoutesDeps, mountFindings } from './findings.ts';
import { type GuardRoutesDeps, mountGuard } from './guard.ts';
import { type HealthDeps, mountHealth } from './health.ts';
import { bearer, localOnly, problem, securityHeaders } from './http.ts';
import { emptyIngestStats, type IngestDeps, type IngestStats, mountIngest } from './ingest.ts';
import { type JourneyRoutesDeps, mountJourney } from './journey.ts';
import { type MapRoutesDeps, mountMap } from './map.ts';
import { type McpRouteDeps, mountMcp } from './mcp.ts';
import { type ModRouteDeps, mountMod } from './mod.ts';
import { mountPreview, type PreviewRouteDeps } from './preview.ts';
import { mountReports, type ReportRoutesDeps } from './reports.ts';
import { mountSetup } from './setup.ts';
import { mountShots, type ShotRoutesDeps } from './shots.ts';
import { isStaticPath, serveStatic } from './static.ts';
import { mountTasks, type TaskRoutesDeps } from './tasks.ts';

export interface AppDeps {
  token: string;
  /** The port the server ended up on; read on every request (tests listen on port 0). */
  port: () => number;
  pipeline: Pipeline;
  limits?: BodyLimits;
  /** The read API (docs/18 §3); left out by tests that only exercise the receivers. */
  api?: ApiDeps;
  /** Browser sign-in codes; left out, the sign-in routes are not there. */
  codes?: CodeBook<'browser'>;
  /** Stop and import for the command line (decision 0009); left out, those routes are not there. */
  control?: ControlDeps;
  /** Setup level 1 (docs/18 §6); left out, the setup routes are not there. */
  setup?: SetupService;
  /** The built workshop; left out, its pages answer 503. */
  webRoot?: string;
  /** The format guard the receivers report to (docs/06 §8). */
  guard?: FormatGuard;
  /** `GET /api/v1/health`; left out, the route is not there. */
  health?: HealthDeps;
  /** Open alerts and dismissing them (docs/09 §8); left out, those routes are not there. */
  alerts?: AlertRoutesDeps;
  /** The recorded demo (docs/17 §6); left out, the route is not there. */
  demo?: DemoDeps;
  /** `POST /api/v1/data/export` (decision 0034); left out, the route is not there. */
  data?: DataRoutesDeps;
  /** The project maps (docs/18 §4); left out, those routes are not there. */
  map?: MapRoutesDeps;
  /** Findings, the scorecard, task drafts and the outbound switches (decision 0025); left out, those routes are not there. */
  findings?: FindingRoutesDeps;
  /** `POST /mcp` (docs/12 §1); left out, the route is not there. */
  mcp?: McpRouteDeps;
  /** The task queue, the agent's questions and checkpoints (decision 0028 item 14); left out, those routes are not there. */
  tasks?: TaskRoutesDeps;
  /** The checkpoint button, its shots and the visual timeline (decision 0030 item 17); left out, those routes are not there. */
  shots?: ShotRoutesDeps;
  /** A checkpoint with its parts and the difference between two (decision 0031 items 12, 15); left out, those routes are not there. */
  checkpoints?: CheckpointRoutesDeps;
  /** The preview bench's server side: status, start, stop, pages, try-out (decision 0030 item 17); left out, those routes are not there. */
  preview?: PreviewRouteDeps;
  /** The preview's journey: frames at each turn's end and the project's screenshots (decision 0045); left out, those routes are not there. */
  journey?: JourneyRoutesDeps;
  /** `POST /api/v1/mod/tick`, the plugin's mod (decision 0029 item 18); left out, the route is not there. */
  mod?: ModRouteDeps;
  /** `GET /api/v1/budget` and `POST /api/v1/budget/continue` (decision 0031 item 17); left out, those routes are not there. */
  budget?: BudgetRoutesDeps;
  /** `POST …/reports`: session, day and project reports as files (decision 0031 item 16); left out, those routes are not there. */
  reports?: ReportRoutesDeps;
  /** The safety belt: the guard hooks, its state, allowances and the mod's question (decision 0031); left out, those routes are not there. */
  belt?: GuardRoutesDeps;
  /** Told when the plugin's own hooks or MCP entry (`?via=plugin`) reached their route (setup level 3). */
  pluginHeard?: (route: PluginRoute) => void;
  /** Told of each mapped hook body (the live session files, decision 0032 item 1). */
  hookSeen?: IngestDeps['hookSeen'];
  /** Told of an error a route did not handle, so the engine log names its code (the answer still says only `unavailable`). */
  onError?: (err: unknown) => void;
}

export interface App {
  fetch: (request: Request) => Response | Promise<Response>;
  stats: IngestStats;
}

/** Header bytes a request may carry (docs/20 §3); more is `431`. */
export const MAX_HEADER_BYTES = 16 * 1024;

function isPublic(c: Context): boolean {
  const pathname = new URL(c.req.url).pathname;
  if (c.req.method === 'GET' || c.req.method === 'HEAD') return isStaticPath(pathname);
  return c.req.method === 'POST' && pathname === EXCHANGE_PATH;
}

export function createApp(deps: AppDeps): App {
  const app = new Hono();
  const stats = emptyIngestStats();
  app.use('*', securityHeaders);
  app.use('*', localOnly(deps.port));
  app.use('*', bearer(deps.token, isPublic));
  mountIngest(app, {
    pipeline: deps.pipeline,
    stats,
    ...(deps.limits ? { limits: deps.limits } : {}),
    ...(deps.guard ? { guard: deps.guard } : {}),
    ...(deps.pluginHeard ? { heard: deps.pluginHeard } : {}),
    ...(deps.hookSeen ? { hookSeen: deps.hookSeen } : {}),
  });
  if (deps.health) mountHealth(app, deps.health);
  if (deps.api) mountApi(app, deps.api);
  if (deps.codes) mountAuth(app, { token: deps.token, codes: deps.codes });
  mountAgents(app);
  if (deps.setup) mountSetup(app, { setup: deps.setup });
  if (deps.control) mountControl(app, deps.control);
  if (deps.alerts) mountAlerts(app, deps.alerts);
  if (deps.demo) mountDemo(app, deps.demo);
  if (deps.data) mountData(app, deps.data);
  if (deps.map) {
    mountMap(app, deps.map);
    mountDb(app, deps.map);
  }
  if (deps.findings) mountFindings(app, deps.findings);
  if (deps.tasks) mountTasks(app, deps.tasks);
  if (deps.shots) mountShots(app, deps.shots);
  if (deps.checkpoints) mountCheckpoints(app, deps.checkpoints);
  if (deps.preview) mountPreview(app, deps.preview);
  if (deps.journey) mountJourney(app, deps.journey);
  if (deps.mcp) mountMcp(app, { ...deps.mcp, ...(deps.pluginHeard ? { heard: deps.pluginHeard } : {}) });
  if (deps.mod) mountMod(app, deps.mod);
  if (deps.budget) mountBudget(app, deps.budget);
  if (deps.reports) mountReports(app, deps.reports);
  if (deps.belt) mountGuard(app, deps.belt);
  app.on(['GET', 'HEAD'], ['/', '/index.html', '/favicon.svg', '/assets/*'], (c) => serveStatic(c, deps.webRoot));
  app.notFound((c) => problem(c, 'not-found'));
  // No stack, path or message leaves the engine (docs/20 §3); the log gets the error's code alone.
  app.onError((err, c) => {
    deps.onError?.(err);
    return problem(c, 'unavailable');
  });
  return { fetch: app.fetch, stats };
}

export interface Listening {
  port: number;
  server: Server;
  close(): Promise<void>;
}

export function listen(fetch: App['fetch'], port: number): Promise<Listening> {
  return new Promise((resolve, reject) => {
    const server = serve(
      { fetch, port, hostname: '127.0.0.1', serverOptions: { maxHeaderSize: MAX_HEADER_BYTES } },
      (info) => {
        server.off('error', fail);
        resolve({
          port: info.port,
          server,
          close: () =>
            new Promise<void>((done) => {
              server.closeAllConnections();
              server.close(() => done());
            }),
        });
      },
    ) as Server;
    server.requestTimeout = 30_000;
    server.headersTimeout = 10_000;
    const fail = (err: NodeJS.ErrnoException) => {
      reject(
        err.code === 'EADDRINUSE'
          ? new SeyirError('port-in-use', `port ${port} is in use`, `127.0.0.1:${port}`)
          : new SeyirError('unavailable', 'the server could not start', err.code),
      );
    };
    server.once('error', fail);
  });
}
