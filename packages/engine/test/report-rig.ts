// The report tests' rig: hook bodies and recorded flows go in memory through the intake routes, the
// mappers, the pipeline and the tracker, as in the engine, and the report routes are mounted on the same
// application. No port is opened and no file is touched; the clock is set to each body's time.
import { claudeCodePricing } from '@seyir/adapters';
import { FixedClock, type ReplayLine, SeqSource } from '@seyir/core';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { ReportService, type ReportServiceOptions } from '../src/reports/service.ts';
import { createApp } from '../src/server/app.ts';
import { resolveProject } from '../src/sessions/project.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { MemoryStore } from '../src/store/index.ts';
import type { Timers } from '../src/timers.ts';

export const RIG_PORT = 47318;
export const RIG_TOKEN = 'r'.repeat(43);
const HOOKS = '/ingest/claude-code/hooks';
/** Nothing waits: the tracker writes when it is flushed. */
const NO_TIMERS: Timers = { set: () => 0, clear: () => {} };

export interface ReportRig {
  clock: FixedClock;
  store: MemoryStore;
  tracker: SessionTracker;
  reports: ReportService;
  /** Sends one body to its intake route at `ts`; the answer's status. */
  send(endpoint: string, body: unknown, ts: number, contentType?: string): Promise<number>;
  hook(body: Record<string, unknown>, ts: number): Promise<number>;
  /** Plays a recorded flow; the number of bodies not answered with 2xx. */
  play(lines: readonly ReplayLine[]): Promise<number>;
  /** A request to the application, signed in, from the engine's own address. */
  request(method: string, route: string, init?: { body?: string; headers?: Record<string, string> }): Promise<Response>;
  /** `POST` with a JSON body. */
  post(route: string, body: unknown): Promise<Response>;
}

export function reportRig(opts: {
  start: number;
  /** Minutes east of UTC of the reader. */
  tz: number;
  service?: Partial<Omit<ReportServiceOptions, 'clock' | 'store' | 'sessions'>>;
}): ReportRig {
  const clock = new FixedClock(opts.start);
  const store = new MemoryStore();
  const queue: Array<() => void> = [];
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: (run) => queue.push(run) });
  const tracker = new SessionTracker({
    store,
    clock,
    pricing: claudeCodePricing,
    // A recorded folder need not exist here: project roots are not looked up.
    resolve: (cwd) => resolveProject(cwd, { exists: () => false }),
    timers: NO_TIMERS,
    tzOffsetMinutes: () => opts.tz,
  });
  tracker.attach(pipeline);
  const reports = new ReportService({
    clock,
    store,
    sessions: tracker,
    tzOffsetMinutes: () => opts.tz,
    ...opts.service,
  });
  const app = createApp({ token: RIG_TOKEN, port: () => RIG_PORT, pipeline, reports: { reports } });
  const settle = () => {
    while (queue.length > 0) queue.shift()?.();
    tracker.flush();
  };
  const request: ReportRig['request'] = (method, route, init = {}) =>
    Promise.resolve(
      app.fetch(
        new Request(`http://127.0.0.1:${RIG_PORT}${route}`, {
          method,
          headers: { host: `127.0.0.1:${RIG_PORT}`, authorization: `Bearer ${RIG_TOKEN}`, ...init.headers },
          ...(init.body === undefined ? {} : { body: init.body }),
        }),
      ),
    );
  const send: ReportRig['send'] = async (endpoint, body, ts, contentType = 'application/json') => {
    clock.set(Math.max(clock.now(), ts));
    const res = await request('POST', endpoint, {
      body: JSON.stringify(body),
      headers: { 'content-type': contentType },
    });
    await res.body?.cancel();
    settle();
    return res.status;
  };
  return {
    clock,
    store,
    tracker,
    reports,
    send,
    hook: (body, ts) => send(HOOKS, body, ts),
    play: async (lines) => {
      let failed = 0;
      for (const line of lines) {
        const status = await send(line.endpoint, line.body, line.ts, line.contentType);
        if (status < 200 || status >= 300) failed++;
      }
      return failed;
    },
    request,
    post: (route, body) =>
      request('POST', route, { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
  };
}
