// The running engine (docs/04 §1, §5): one process that owns the database, receives the agent's
// channels, keeps the session state and serves the workshop, all on 127.0.0.1. `startEngine`
// wires the parts together; `stop` takes them down in the reverse order and frees the lock.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ADAPTERS, claudeCodePricingWith, type HookCommand } from '@seyir/adapters';
import { type Clock, type ImportResult, type Lang, MOD_PANE_LINES, OfflineRegistry } from '@seyir/core';
import { ForecastChecks } from '../accuracy/checks.ts';
import { AlertCenter } from '../alerts/center.ts';
import { BudgetService } from '../budget/service.ts';
import { SeyirError } from '../errors.ts';
import { DB_FILE } from '../files.ts';
import { FindingsService } from '../findings/service.ts';
import { readSettings } from '../findings/settings.ts';
import { engineGuard, guardWarnings } from '../guard/service.ts';
import { FormatGuard } from '../health/guard.ts';
import { ensureHome } from '../home.ts';
import { SystemClock, UlidSource } from '../ids.ts';
import { claudeCodeConfigDir, discoverHistory, importHistory } from '../import/transcripts.ts';
import { LimitForecaster } from '../limits/forecaster.ts';
import { LiveFiles } from '../live/files.ts';
import { CheckpointDiffs } from '../map/checkpoint-diff.ts';
import { DiffService } from '../map/diff.ts';
import { gitCheckpoints } from '../map/git.ts';
import { HeatService } from '../map/heat.ts';
import { localRealpath, rootGuard } from '../map/roots.ts';
import { MapService } from '../map/service.ts';
import { ConnectedSessions } from '../mcp/connected.ts';
import { createSeyirMcp } from '../mcp/server.ts';
import { lastLines } from '../mod/band.ts';
import { ModBook } from '../mod/book.ts';
import { projectFinder } from '../mod/project.ts';
import { Pipeline } from '../pipeline/pipeline.ts';
import { PlanService } from '../plans/service.ts';
import { type Browser, SystemBrowser } from '../preview/browser.ts';
import { JourneyBook } from '../preview/journey.ts';
import { PreviewManager } from '../preview/manager.ts';
import { ShotsBook } from '../preview/shots.ts';
import { timeline } from '../preview/timeline.ts';
import { OsvRegistry } from '../registry/osv.ts';
import { startDemo } from '../replay/demo.ts';
import { ReportService } from '../reports/service.ts';
import { createApp, listen } from '../server/app.ts';
import { CodeBook } from '../server/codes.ts';
import { StreamHub } from '../server/stream.ts';
import { loadOrCreateToken } from '../server/token.ts';
import { FeedService, mapLayers } from '../sessions/feed.ts';
import { TaskBook } from '../sessions/tasks.ts';
import { SessionTracker } from '../sessions/tracker.ts';
import { PluginHeard } from '../setup/heard.ts';
import type { CommandRunner } from '../setup/plugin.ts';
import { SetupService } from '../setup/service.ts';
import { SqliteStore } from '../store/sqlite-store.ts';
import { AutoCheckpoints } from '../tasks/auto-checkpoints.ts';
import { CheckpointBook, mapCounts, projectUsage, scoresOf } from '../tasks/checkpoints.ts';
import { QuestionBook } from '../tasks/questions.ts';
import { TaskQueue } from '../tasks/queue.ts';
import { readConfig } from './config.ts';
import { type EngineLock, isAlive, nothingListens, readLock, releaseLock, takeLock } from './lock.ts';
import { errorCode, type Logger, type LogLevel } from './log.ts';

export interface EngineOptions {
  /** The engine home (`~/.seyir` or `SEYIR_HOME`), already resolved. */
  home: string;
  env: Readonly<Record<string, string | undefined>>;
  /** The user's home folder, for the agent's settings and logs. */
  userHome: string;
  /** 0 takes any free port. */
  port: number;
  version: string;
  /** The built workshop; without it the pages answer 503. */
  webRoot?: string;
  clock?: Clock;
  /** How often open sessions are moved on (15 s). */
  sweepMs?: number;
  /** Wait before stopping after the stop route answered (100 ms). */
  stopDelayMs?: number;
  log?: Logger;
  /** `debug` adds a line per accepted event (docs/04 §11); the logger itself drops lower levels. */
  logLevel?: LogLevel;
  /** How the agent's status line runs the CLI: an absolute command until the package ships one. */
  statusCommand?: string;
  /** How the other agents' hooks start the forwarder: Node and the CLI's entry, absolute (decision 0032 item 7). */
  hookCommand?: HookCommand;
  /** No Node to run the CLI (the desktop app without one): the status line and the other agents' hooks are blocked (decision 0033). */
  noCli?: boolean;
  /** The recorded flow `POST /api/v1/demo` plays (docs/17 §6); left out, the route is not there. */
  demoFile?: string;
  /** How much faster than recorded the demo plays (2); tests play it at once. */
  demoSpeed?: number;
  /** The engine's language for what it words by itself: the mod's band (decision 0029 item 19). */
  lang?: Lang;
  /** Runs the level 3 setup commands; `execFile` without a shell when left out (tests give a fake). */
  commandRunner?: CommandRunner;
  /** The folder the plugin installs from; found from the engine's own files when left out. */
  pluginRoot?: string;
  /** Ports the preview bench looks at on 127.0.0.1 besides the project's own (PREVIEW_PORTS); tests give only theirs. */
  previewPorts?: readonly number[];
  /** What takes the checkpoints' screenshots: the system's Edge or Chrome when left out (tests give a fake). */
  browser?: Browser;
}

export interface RunningEngine {
  port: number;
  token: string;
  /** Stops the engine; safe to call more than once. */
  stop(): Promise<void>;
  /** Settles once the engine has stopped, whoever asked. */
  stopped: Promise<void>;
}

const SIGN_IN_TTL_MS = 5 * 60 * 1000;
/** Where the agent version its data last reported is kept between runs. */
const versionKey = (agent: string) => `agent.version.${agent}`;

/** The database with its write-ahead log and shared memory files. */
function storeBytes(file: string): number {
  let total = 0;
  for (const f of [file, `${file}-wal`, `${file}-shm`]) {
    try {
      total += fs.statSync(f).size;
    } catch {
      // not there
    }
  }
  return total;
}

export async function startEngine(opts: EngineOptions): Promise<RunningEngine> {
  const home = ensureHome(opts.home);
  const log: Logger = opts.log ?? (() => {});
  const holder = readLock(home);
  let notEngine: EngineLock | undefined;
  if (holder && holder.pid !== process.pid && isAlive(holder.pid)) {
    // A live process may hold a lock it never wrote: the pid of an engine that ended was given to
    // another program (A2 finding G5, plan finding P8 at the A13 gate). An engine writes its lock only
    // once its port listens, so a refused connection there means no engine is behind the lock. A
    // maintenance lock, a port that answers or one that does not answer in time is a running engine.
    if (holder.maintenance === true || !(await nothingListens(holder.port))) {
      throw new SeyirError('already-running', 'an engine is already running', String(holder.port));
    }
    notEngine = holder;
    log({ level: 'warn', msg: 'lock of a process that is no engine is replaced', code: 'stale-lock' });
  }
  const clock = opts.clock ?? new SystemClock();
  const token = loadOrCreateToken(home);
  const dbFile = path.join(home, DB_FILE);
  const store = SqliteStore.open(dbFile, { clock });
  const startedAt = clock.now();
  const onError = (err: unknown) => log({ level: 'error', msg: 'internal', code: errorCode(err) });

  let port = opts.port;
  let sweep: ReturnType<typeof setInterval> | undefined;
  let hub: StreamHub | undefined;
  let close: (() => Promise<void>) | undefined;
  let stopping: Promise<void> | undefined;
  let done: () => void = () => {};
  const stopped = new Promise<void>((resolve) => {
    done = resolve;
  });

  const ids = new UlidSource(clock);
  const pipeline = new Pipeline({ store, clock, ids, onError });
  // Codex's usage and limits from its session file, after each of its hooks (decision 0032 item 1).
  const liveFiles = new LiveFiles({
    submit: (items) => pipeline.submit(items),
    env: { env: opts.env, home: opts.userHome, platform: process.platform },
    // The file's lines go to the format guard; over a fifth unknown, its usage stays unknown (item 1).
    onLines: (agent, lines, recognized) => guard.noteLines('transcript', lines, recognized, agent),
    usable: (agent) => !guard.isLow('transcript', agent),
  });
  // MCP-only tools: one connected tool session per project, opened by a call (docs/16 §5).
  const roots = rootGuard({ userHome: opts.userHome, engineHome: home, env: opts.env, realpath: localRealpath });
  const connected = new ConnectedSessions({
    clock,
    ids,
    submit: (draft) => pipeline.submit({ draft }),
    refused: (root) => roots.refusal(root) !== undefined,
  });
  // The person's price rows over the agent's table (docs/07 §5); a bad block is logged and left out.
  const config = readConfig(home);
  for (const key of config.ignored ?? []) log({ level: 'warn', msg: 'config key ignored', code: key });
  // Sessions the demo plays: their limits and channel times are not the person's (G1, A3 audit).
  const demoSessions = new Set<string>();
  const tracker = new SessionTracker({
    store,
    clock,
    pricing: claudeCodePricingWith(config.prices),
    noAccountData: (id) => demoSessions.has(id),
    tzOffsetMinutes: () => -new Date(clock.now()).getTimezoneOffset(),
    onError,
  });

  const tasks = new TaskBook();
  // Maps of the projects the agent works in now (docs/10 §9), kept current by watching them.
  // The security lens reads the findings the engine keeps; the findings service is made below.
  let findings: FindingsService | undefined;
  const maps = new MapService({
    store,
    clock,
    watch: true,
    tasks: (cwd) => tasks.lookup(cwd),
    ...(config.openEndpoints ? { openEndpoints: config.openEndpoints } : {}),
    securityLens: (projectId, map) => findings?.securityLens(projectId, map),
    onWatched: (projectId, changes) => connected.files(projectId, changes),
  });
  // Once a project has a map, the narrator tells a file by its layer (docs/08 §3).
  const feed = new FeedService({ tracker, clock, tasks: (cwd) => tasks.lookup(cwd), layers: mapLayers(maps) });
  // Where the agent is working now, and where each session went (docs/10 §11).
  const heat = new HeatService({
    store,
    clock,
    sessions: tracker,
    maps,
    tasks: (cwd) => tasks.lookup(cwd),
    skip: (id) => demoSessions.has(id),
    onError,
  });
  const diffs = new DiffService({ clock, sessions: tracker, maps });
  // The forecasts worked out are kept and settled to measure how well they hold (docs/09 §9).
  const checks = new ForecastChecks({ store, clock, onError });
  // One forecaster for the API, the stream and the alerts, so all say the same (docs/09 §1.5).
  const limits = new LimitForecaster({ store, clock, checks });
  // Plan files are read in the person's projects only: the demo's folders are not on this machine.
  const plans = new PlanService({
    store,
    tracker,
    clock,
    submit: (draft) => pipeline.submit({ draft }),
    skip: (id) => demoSessions.has(id),
    checks,
    onError,
  });
  // The safety belt (decision 0031): the guard hooks' and the mod's answers, this run's allowances and
  // what U-08 reads. Whether its hooks are installed is read by the setup service, made below.
  let guardHooks: (() => 'on' | 'partial' | 'off') | undefined;
  const belt = engineGuard({
    store,
    tracker,
    clock,
    submit: (draft) => pipeline.submit({ draft }),
    hook: () => guardHooks?.() ?? 'off',
    userHome: opts.userHome,
    agentDir: claudeCodeConfigDir(opts.env, opts.userHome),
    tasks: (cwd) => tasks.lookup(cwd),
    log,
    onError,
  });
  const alerts = new AlertCenter({
    tracker,
    clock,
    tasks: (cwd) => tasks.lookup(cwd),
    limits,
    plans,
    guard: (id) => belt.alertGuard(id),
    onError,
  });
  // The budget brake (decision 0031 item 10): its figures follow the summaries and the stored events, it
  // answers the prompt hook from them, and its U-12 shows with the other alerts. The demo is not the person's.
  const budget = new BudgetService({
    store,
    clock,
    settings: () => readSettings(store).budget,
    tzOffsetMinutes: () => -new Date(clock.now()).getTimezoneOffset(),
    lang: () => opts.lang,
    skip: (id) => demoSessions.has(id),
    log,
    onError,
  });
  alerts.include(budget);
  alerts.subscribe(guardWarnings(belt));
  // Findings and the scorecard after every scan (decision 0025). The advisory query is the only
  // request that leaves the machine, and only while its switch is on: off, the registry is offline.
  findings = new FindingsService({
    store,
    clock,
    maps,
    heat,
    plans,
    registry: (online) =>
      online ? new OsvRegistry({ fetch: globalThis.fetch, version: opts.version, log }) : new OfflineRegistry(),
    tasks: (cwd) => tasks.lookup(cwd),
    log,
    // A changed threshold takes effect before the next prompt.
    onSettings: () => budget.reload(),
    onError,
  });
  const findingsService = findings;
  // The person's task queue, the agent's questions and checkpoints (docs/12 §3, §5; decision 0028).
  const queue = new TaskQueue({ store, clock, ids, onError });
  // When the plugin's mod last asked for the band (decision 0029 item 29): setup reads it.
  const modBook = new ModBook(clock);
  // When the plugin's own hooks and MCP entry last reached the engine: level 3 waits for them.
  const pluginHeard = new PluginHeard({ clock, store, onError });
  const questions = new QuestionBook({ clock, ids, onError });
  // A checkpoint copies the scorecard, the map counted and the usage at once, and keeps the code with a
  // git reference of its own in the background (decision 0031 items 11–14).
  const checkpointGit = gitCheckpoints();
  const checkpoints = new CheckpointBook({
    store,
    clock,
    ids,
    parts: {
      root: (id) => maps.target(id)?.root,
      scorecard: (id) => scoresOf(store, id),
      map: (id) => mapCounts(maps.current(id)),
      usage: (id) => projectUsage(store, id),
    },
    git: checkpointGit,
    onError,
  });
  const checkpointDiffs = new CheckpointDiffs({
    store,
    maps,
    git: checkpointGit,
    tzOffsetMinutes: () => -new Date(clock.now()).getTimezoneOffset(),
  });
  // While `checkpoints.auto` is on: one at each plan step done and each session end (item 13).
  const autoCheckpoints = new AutoCheckpoints({
    book: checkpoints,
    clock,
    on: () => readSettings(store).checkpoints.auto,
    plans,
    lang: () => opts.lang,
    skip: (id) => demoSessions.has(id),
    onError,
  });
  // The system's Edge or Chrome for screenshots, loaded only when it shoots (decision 0030 items 1, 11).
  const browser = opts.browser ?? new SystemBrowser({ env: opts.env });
  // The preview bench's server side (decision 0030): finds, starts and stops the project's app; the
  // shots side asks it which app to shoot (`PreviewTargets`). What it started stops with the engine.
  const preview = new PreviewManager({
    store,
    maps,
    clock,
    env: opts.env,
    enginePort: () => port,
    tasks: (cwd) => tasks.lookup(cwd),
    ...(opts.previewPorts ? { ports: opts.previewPorts } : {}),
    browser: () => (browser.found() ? 'found' : 'none'),
    token,
    onError,
  });
  // Every checkpoint kept, the person's or the agent's, is shot while the project's app runs (items 12–13).
  const shots = new ShotsBook({ home, store, browser, targets: preview, onError });
  checkpoints.subscribe((row) => shots.taken(row));
  // A frame of the app at each turn's end while it runs in the bench: the preview's journey (decision 0045).
  const journey = new JourneyBook({ home, browser, targets: preview, clock, onError });
  // Session, day and project reports as files, made without a model (decision 0031 item 16). The demo's
  // sessions are not the person's.
  const reports = new ReportService({
    clock,
    store,
    sessions: tracker,
    plans,
    findings: findingsService,
    diffs,
    layers: mapLayers(maps),
    tasks: (cwd) => tasks.lookup(cwd),
    shots,
    skip: (id) => demoSessions.has(id),
  });
  // The MCP server (docs/12): the demo's sessions are not an agent it could be talking to.
  const mcp = createSeyirMcp({
    store,
    clock,
    tracker: {
      openSessions: () => tracker.openSessions().filter((id) => !demoSessions.has(id)),
      summary: (id) => tracker.summary(id),
    },
    maps,
    findings: findingsService,
    plans,
    submit: (draft) => pipeline.submit({ draft }),
    settle: () => pipeline.idle(),
    tasks: queue,
    questions,
    checkpoints,
    version: opts.version,
    connected,
    onError,
  });

  const guard = new FormatGuard({
    clock,
    onVersion: (v) => {
      try {
        store.setSetting(versionKey(v.agent), v);
      } catch (err) {
        onError(err);
      }
    },
  });
  guard.restoreVersion(store.getSetting(versionKey('claude-code')));

  const stop = (): Promise<void> => {
    stopping ??= (async () => {
      if (sweep !== undefined) clearInterval(sweep);
      liveFiles.close();
      hub?.close();
      // A waiting `ask_user` answers at once, so the server's connections can close.
      questions.dispose();
      // A shoot under way ends first (its browser closes), then the servers it was shooting.
      await shots.close();
      await journey.close();
      // Every server the preview bench started goes with its process tree (decision 0030 item 3).
      await preview.close();
      await mcp.close();
      if (close) await close();
      findingsService.dispose();
      plans.dispose();
      await maps.close();
      connected.close();
      await pipeline.idle();
      tracker.dispose();
      // A git reference under way is kept before the store closes.
      await checkpoints.close();
      store.close();
      releaseLock(home, process.pid);
      log({ level: 'info', msg: 'stopped' });
      done();
    })();
    return stopping;
  };

  let importing = false;
  const importNow = async (dir: string | undefined): Promise<ImportResult | undefined> => {
    if (importing) return undefined;
    importing = true;
    try {
      const folder = path.resolve(dir ?? claudeCodeConfigDir(opts.env, opts.userHome));
      // Without a folder every agent's session files; a folder names Claude Code's (decision 0032 annex 10).
      const env = { env: opts.env, home: opts.userHome, platform: process.platform };
      const sets = discoverHistory(ADAPTERS, env, dir === undefined ? undefined : folder);
      const report = await importHistory({ sets, pipeline, store, now: clock.now() });
      for (const a of report.agents) guard.noteImport(a.lines, a.recognized, a.agent);
      // The tracker waits a moment before writing; the caller reads the API right after.
      tracker.flush();
      return {
        dir: folder,
        files: report.files,
        unchanged: report.unchanged,
        lines: report.lines,
        recognized: report.recognized,
        ...(report.rate !== undefined ? { rate: report.rate } : {}),
        events: report.events,
        sessions: report.sessions.length,
        usage: report.usage,
        waiting: report.waiting,
        skipped: report.skipped,
        unreadable: report.unreadable,
        agents: report.agents,
      };
    } finally {
      importing = false;
    }
  };

  try {
    // The alert center hears the summaries of sessions a previous run left open, too.
    alerts.follow();
    // The heat service keeps the trail of a stale session the restart closes, too.
    heat.follow();
    // The brake reads the kept usage first, then hears every summary, the reopened sessions' too.
    budget.load();
    budget.follow(tracker, pipeline);
    autoCheckpoints.follow(tracker);
    tracker.resume();
    tracker.attach(pipeline);
    alerts.attach(pipeline);
    heat.attach(pipeline);
    // After the tracker: a plan event's session is already among the tracker's when plans hear it.
    plans.attach(pipeline);
    autoCheckpoints.attach();
    findingsService.attach();
    // A task drafted from findings is done once a later check finds every one of them resolved.
    findingsService.subscribe((projectId) => queue.settleFromFindings(projectId));
    // A session heard on a live channel starts its project's scan; imported history and the demo do not.
    tracker.subscribe((s) => {
      if (demoSessions.has(s.id) || s.endedAt !== undefined) return;
      const c = s.connection;
      if (c.hook || c.otel || c.statusline || c.mod || c.mcp) maps.ensure(s.projectId);
    });
    // A turn of a live session ends: the journey shoots the app if it runs (decision 0045). History
    // brought in and the demo are not the app growing now.
    pipeline.subscribe(({ event }) => {
      if (event.kind !== 'turn.completed' || demoSessions.has(event.sessionId)) return;
      const s = tracker.summary(event.sessionId);
      const c = s?.connection;
      if (s && s.projectId !== '' && c && (c.hook || c.otel || c.statusline || c.mod || c.mcp))
        journey.turnEnded(s.projectId, s.id);
    });
    // The demo is not the agent talking: it does not make a channel look alive.
    pipeline.subscribe(({ event }) => {
      if (!demoSessions.has(event.sessionId)) guard.observe(event);
    });
    // One line per accepted event only when asked for: at intake rates it is a second write.
    if (opts.logLevel === 'debug')
      pipeline.subscribe(({ event }) =>
        log({ level: 'debug', msg: 'event', kind: event.kind, channel: event.channel, session: event.sessionId }),
      );
    const setup = new SetupService({
      store,
      clock,
      ids,
      token,
      port: () => port,
      home,
      env: opts.env,
      userHome: opts.userHome,
      log,
      ...(opts.statusCommand ? { statusCommand: opts.statusCommand } : {}),
      ...(opts.hookCommand ? { hookCommand: opts.hookCommand } : {}),
      ...(opts.noCli === true ? { noCli: true } : {}),
      ...(opts.commandRunner ? { runner: opts.commandRunner } : {}),
      ...(opts.pluginRoot !== undefined ? { pluginRoot: opts.pluginRoot } : {}),
      plugin: () => modBook.latest(),
      heard: (route) => pluginHeard.last('claude-code', route),
    });
    guardHooks = () => setup.guardState();
    const app = createApp({
      token,
      port: () => port,
      pipeline,
      onError,
      hookSeen: (adapter, payload) => liveFiles.seen(adapter, payload),
      api: {
        store,
        tracker,
        feed,
        plans,
        limits,
        checks,
        levels: () => {
          const s = setup.status();
          const out: Record<string, number> = { [s.agent]: s.level };
          for (const o of setup.agentStatuses()) out[o.agent] = o.level;
          return out;
        },
      },
      codes: new CodeBook<'browser'>({ clock, ttlMs: SIGN_IN_TTL_MS }),
      setup,
      control: {
        stop: () => {
          setTimeout(() => void stop(), opts.stopDelayMs ?? 100);
        },
        importNow,
      },
      ...(opts.webRoot ? { webRoot: opts.webRoot } : {}),
      alerts: { store, alerts },
      data: { store, now: () => clock.now(), version: opts.version },
      map: { store, maps, heat, diffs, findings: findingsService },
      findings: { store, maps, findings: findingsService },
      tasks: { store, tasks: queue, questions, checkpoints },
      preview: { preview },
      journey: { store, maps, journey, clock },
      shots: {
        store,
        checkpoints,
        shots,
        timeline: (projectId) => timeline({ store, plans, shots }, projectId),
        lang: () => opts.lang,
      },
      checkpoints: { store, checkpoints, diffs: checkpointDiffs },
      mcp: { handler: mcp },
      pluginHeard: (route) => pluginHeard.note('claude-code', route),
      budget: { budget },
      reports: { reports, lang: () => opts.lang },
      belt: { guard: belt, brake: budget, lang: () => opts.lang },
      mod: {
        pipeline,
        book: modBook,
        flush: () => tracker.flush(),
        lang: () => opts.lang,
        sources: {
          clock,
          version: opts.version,
          // The demo's sessions are not one the mod can be in.
          summary: (id) => (demoSessions.has(id) ? undefined : tracker.summary(id)),
          now: (id, lang, voice) => feed.now(id, lang, voice),
          lines: (id, lang, voice) => lastLines(feed.turns(id, lang, voice), MOD_PANE_LINES * 2),
          projectOf: projectFinder(store),
          plan: (id) => plans.report(id),
          limits: () => limits.windows(),
          alerts: (id) => alerts.open(id),
          tasks: (id) => queue.waiting(id),
        },
      },
      ...(opts.demoFile ? { demo: { start: () => playDemo(opts.demoFile ?? '') } } : {}),
      guard,
      health: {
        version: opts.version,
        startedAt,
        clock,
        guard,
        queue: () => pipeline.size(),
        dropped: () => pipeline.stats().dropped,
        storeBytes: () => storeBytes(dbFile),
      },
    });
    // The demo plays through this engine's own intake, as the agent's channels would.
    const playDemo = (file: string) =>
      startDemo({
        file,
        send: async (line) => {
          const res = await app.fetch(
            new Request(`http://127.0.0.1:${port}${line.endpoint}`, {
              method: 'POST',
              headers: {
                host: `127.0.0.1:${port}`,
                authorization: `Bearer ${token}`,
                'content-type': line.contentType ?? 'application/json',
              },
              body: JSON.stringify(line.body),
            }),
          );
          await res.body?.cancel();
          return res.status;
        },
        settle: () => {
          pipeline.drain();
          tracker.flush();
        },
        summary: (id) => tracker.summary(id),
        now: () => clock.now(),
        ...(opts.demoSpeed === undefined ? {} : { speed: opts.demoSpeed }),
        newId: () => {
          const id = randomUUID();
          demoSessions.add(id);
          return id;
        },
        onError,
      });
    const listening = await listen(app.fetch, opts.port);
    port = listening.port;
    close = listening.close;
    hub = new StreamHub({
      token,
      port: () => port,
      store,
      tracker,
      clock,
      feed,
      alerts,
      plans,
      limits,
      maps,
      heat,
      findings: findingsService,
      tasks: queue,
      questions,
    });
    hub.attach(listening.server);
    const lock = takeLock(
      home,
      { pid: process.pid, port, startedAt: clock.now(), version: opts.version },
      notEngine !== undefined ? { notEngine } : {},
    );
    if (!lock.ok)
      throw new SeyirError('already-running', 'an engine is already running', String(lock.holder?.port ?? ''));
    sweep = setInterval(() => {
      tracker.sweep();
      heat.sweep();
      alerts.tick();
      plans.tick();
      budget.tick();
      connected.sweep();
    }, opts.sweepMs ?? 15_000);
    log({ level: 'info', msg: 'started', port });
  } catch (err) {
    log({ level: 'error', msg: 'start-failed', code: errorCode(err) });
    if (sweep !== undefined) clearInterval(sweep);
    hub?.close();
    questions.dispose();
    await shots.close();
    await journey.close();
    await preview.close();
    await mcp.close();
    if (close) await close();
    findingsService.dispose();
    plans.dispose();
    await maps.close();
    tracker.dispose();
    await checkpoints.close();
    store.close();
    throw err;
  }
  return { port, token, stop, stopped };
}
