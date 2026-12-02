// A recorded flow played without a running engine (docs/19 §6): each body goes through the same
// intake routes, mappers, pipeline and tracker as in the engine, but in memory, on a clock set to
// the line's time, with no port opened and no file touched. `replay --print-feed` and the
// narrator's recorded-session tests (ALT-ANLATICI) read the result; the forecast tests
// (ALT-TAHMIN) play it with the plans and the limit forecaster watching.

import { claudeCodePricing } from '@seyir/adapters';
import {
  type FeedTurn,
  FixedClock,
  type ForecastAccuracy,
  type Lang,
  type ReplayLine,
  SeqSource,
  type SessionReport,
  type SessionSummary,
  type Voice,
} from '@seyir/core';
import { ForecastChecks } from '../accuracy/checks.ts';
import { LimitForecaster } from '../limits/forecaster.ts';
import { Pipeline } from '../pipeline/pipeline.ts';
import { PlanService } from '../plans/service.ts';
import { createApp } from '../server/app.ts';
import { INGEST_PATHS } from '../server/ingest.ts';
import { FeedService } from '../sessions/feed.ts';
import { resolveProject } from '../sessions/project.ts';
import { SessionTracker } from '../sessions/tracker.ts';
import { type ForecastCheckRow, MemoryStore } from '../store/index.ts';
import type { Timers } from '../timers.ts';

const PORT = 1;
const TOKEN = 'offline'.padEnd(43, '-');
const STATUS_LINE = '/ingest/claude-code/statusline';
/** Nothing waits in a replay: plan files are not read, the tracker writes when flushed. */
const NO_TIMERS: Timers = { set: () => 0, clear: () => {} };
/** Project roots are not looked up: a recorded path need not exist here. */
const resolve = (cwd: string) => resolveProject(cwd, { exists: () => false });

export interface OfflineSession {
  summary: SessionSummary;
  turns: FeedTurn[];
  report: SessionReport;
}

export interface OfflineRun {
  /** Sessions in the order they started. */
  sessions(lang: Lang, voice?: Voice): OfflineSession[];
  /** Lines answered with a status other than 2xx, and lines for a path that is not an intake path. */
  failed: number;
  skipped: number;
}

interface Rig {
  clock: FixedClock;
  store: MemoryStore;
  pipeline: Pipeline;
  tracker: SessionTracker;
  run: () => void;
}

function rig(start: number): Rig {
  const clock = new FixedClock(start);
  const store = new MemoryStore();
  const queue: Array<() => void> = [];
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: (run) => queue.push(run) });
  const tracker = new SessionTracker({ store, clock, pricing: claudeCodePricing, resolve, timers: NO_TIMERS });
  tracker.attach(pipeline);
  const run = () => {
    while (queue.length > 0) queue.shift()?.();
    tracker.flush();
  };
  return { clock, store, pipeline, tracker, run };
}

/** Sends each line to its intake route on the clock set to its time; `after` runs once it is in. */
async function play(
  lines: readonly ReplayLine[],
  r: Rig,
  after: (line: ReplayLine) => void = () => {},
): Promise<{ failed: number; skipped: number }> {
  const app = createApp({ token: TOKEN, port: () => PORT, pipeline: r.pipeline });
  let failed = 0;
  let skipped = 0;
  for (const line of lines) {
    if (!INGEST_PATHS.has(line.endpoint)) {
      skipped++;
      continue;
    }
    r.clock.set(Math.max(r.clock.now(), line.ts));
    const res = await app.fetch(
      new Request(`http://127.0.0.1:${PORT}${line.endpoint}`, {
        method: 'POST',
        headers: {
          host: `127.0.0.1:${PORT}`,
          authorization: `Bearer ${TOKEN}`,
          'content-type': line.contentType ?? 'application/json',
        },
        body: JSON.stringify(line.body),
      }),
    );
    await res.body?.cancel();
    if (res.status < 200 || res.status >= 300) failed++;
    r.run();
    after(line);
  }
  return { failed, skipped };
}

/** Plays the lines in memory. */
export async function playOffline(lines: readonly ReplayLine[]): Promise<OfflineRun> {
  const r = rig(lines[0]?.ts ?? 0);
  const { failed, skipped } = await play(lines, r);
  const feed = new FeedService({ tracker: r.tracker, clock: r.clock });
  return {
    failed,
    skipped,
    sessions: (lang, voice = 'simple') =>
      r.store
        .sessions()
        .sort((a, b) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : 1))
        .flatMap((row) => {
          const summary = r.tracker.summary(row.id, row);
          const report = feed.report(row.id, lang);
          if (!summary || !report) return [];
          return [{ summary, turns: feed.turns(row.id, lang, voice) ?? [], report }];
        }),
  };
}

export interface ForecastRun {
  failed: number;
  skipped: number;
  /** The projects the flow worked in, by id. */
  projects: string[];
  /** Every forecast kept while the flow played: those with an outcome, and those still open. */
  settled: ForecastCheckRow[];
  open: ForecastCheckRow[];
  /** The History page's figures for a project. */
  accuracy(projectId: string): ForecastAccuracy;
}

/**
 * Plays the lines as `playOffline` does, with someone watching the workshop all along: after each
 * line the projects' plans are worked out, and after each status line reading the limit windows,
 * as the stream does when a plan changes or a reading arrives. The forecasts worked out are kept
 * and settled as in the engine (docs/09 §9). Plan files are not read.
 */
export async function playForecasts(lines: readonly ReplayLine[]): Promise<ForecastRun> {
  const r = rig(lines[0]?.ts ?? 0);
  const checks = new ForecastChecks({ store: r.store, clock: r.clock });
  const limits = new LimitForecaster({ store: r.store, clock: r.clock, checks });
  const plans = new PlanService({
    store: r.store,
    tracker: r.tracker,
    clock: r.clock,
    submit: (draft) => r.pipeline.submit({ draft }),
    timers: NO_TIMERS,
    find: () => undefined,
    resolve,
    checks,
  });
  plans.attach(r.pipeline);
  const { failed, skipped } = await play(lines, r, (line) => {
    for (const p of r.store.projects()) plans.report(p.id);
    if (line.endpoint === STATUS_LINE) limits.windows();
  });
  const projects = r.store.projects().map((p) => p.id);
  const settled = (['step', 'limit'] as const).flatMap((kind) => r.store.settledForecastChecks(kind));
  const open = (['step', 'limit'] as const).flatMap((kind) => r.store.openForecastChecks(kind));
  return { failed, skipped, projects, settled, open, accuracy: (projectId) => checks.report(projectId) };
}

/** The feed as plain text: each turn's request, then its lines; the summary after a blank line. */
export function feedText(session: OfflineSession): string[] {
  const out: string[] = [];
  for (const turn of session.turns) {
    if (turn.prompt !== undefined) out.push(`▸ "${turn.prompt}"`);
    for (const l of turn.lines) out.push(`  ${l.text}`);
  }
  out.push('', session.report.header, ...session.report.lines.map((l) => `  ${l}`));
  if (session.report.attention) out.push(session.report.attention);
  return out;
}
