// The preview bench's server side (docs/14 §1–§3, §6; decision 0030 items 2–10, 16): one server per
// project, found or started. `GET …/preview` lists what could run, the ports already answering on
// 127.0.0.1 or ::1 and a one-time code; `start` runs a candidate the person approved with that code, or joins
// a port that answers; `stop` stops what the engine started with its process tree and only disconnects
// from anything else. A started server that does not open its port in 60 seconds failed and is
// stopped. The engine never writes into the project: the chosen candidate and the pages are its own
// settings. This is also where the shots side asks which app to shoot (`PreviewTargets`).
import { CLAUDE_CODE_TELEMETRY_ENV, type LaunchConfig } from '@seyir/adapters';
import {
  brand,
  type Clock,
  type Lang,
  PREVIEW_HEALTH_MS,
  PREVIEW_PLAN_MS,
  PREVIEW_PORTS,
  PREVIEW_START_MS,
  type PreviewBy,
  type PreviewCandidate,
  type PreviewHealth,
  type PreviewKind,
  type PreviewPage,
  type PreviewServer,
  type PreviewStartBody,
  type PreviewState,
  type PreviewStatus,
  type ProjectMap,
  type SetupNote,
  SHOT_PAGES_MAX,
  shellClass,
  type TestRun,
  type TryRequest,
  type TryResponse,
  t,
} from '@seyir/core';
import { lastTestRun } from '../map/service.ts';
import { CodeBook } from '../server/codes.ts';
import type { TaskLookup } from '../sessions/tasks.ts';
import type { Store } from '../store/store.ts';
import { type Candidate, gatherCandidates, type Note } from './candidates.ts';
import { type CommandHost, isFileOnDisk, portOfWords } from './command.ts';
import { defaultShotPages, mapPages, mapPorts, previewKind, runLines, tryEndpoints } from './facts.ts';
import { type FileServer, startFileServer } from './file-server.ts';
import { localUrlPort, OutputTail } from './output.ts';
import {
  framableOf,
  frameOrigin,
  healthOf,
  LOOPBACK,
  type Loopback,
  loopbackOrigin,
  loopbackProbe,
  type PortProbe,
} from './probe.ts';
import { type Env, NodeRunner, type ProcessRunner, type RunningProcess } from './runner.ts';
import type { PreviewTarget, PreviewTargets } from './target.ts';
import { sendTry, tryHeaders, tryPath } from './tryout.ts';

/** What the bench needs of the maps: the current map and the folder with its private paths. */
export interface PreviewMaps {
  current(projectId: string): ProjectMap | undefined;
  /** Undefined for a project the map service does not know or whose folder it refuses. */
  target(projectId: string): { root: string; excluded: readonly string[] } | undefined;
}

export interface PreviewOptions {
  store: Store;
  maps: PreviewMaps;
  clock: Clock;
  /** The engine's environment: PATH for the programs, and the started server's own (without the engine's). */
  env: Env;
  /** The engine's own port: never offered to join. */
  enginePort: () => number;
  runner?: ProcessRunner;
  probe?: PortProbe;
  /** Ports looked at besides the project's own (PREVIEW_PORTS); tests give only ports they opened. */
  ports?: readonly number[];
  platform?: string;
  isFile?: (file: string) => boolean;
  /** The launch file's configurations; the adapter's reader when left out. */
  launch?: (root: string) => LaunchConfig[];
  /** A folder's own task names, so the agent's commands are classified as its session's are. */
  tasks?: (cwd: string) => TaskLookup | undefined;
  /** Whether a system browser was found for screenshots; the shots side knows. */
  browser?: () => 'found' | 'none';
  startMs?: number;
  pollMs?: number;
  healthMs?: number;
  onError?: (err: unknown) => void;
  /** The engine's token: a variable that holds it is never handed to a started server. */
  token?: string;
}

/** The setup's telemetry variables, dropped from a started server's environment when they point at the engine. */
const TELEMETRY_ENV: ReadonlySet<string> = new Set(CLAUDE_CODE_TELEMETRY_ENV);
/** A token shorter than this is not looked for in values (it would match by chance). */
const TOKEN_MIN = 16;

export type StartWhy =
  | 'not-found'
  | 'plan'
  | 'running'
  | 'port-busy'
  | 'not-listening'
  | 'unknown-candidate'
  | 'blocked'
  | 'closed'
  | 'failed';
export type StartResult = { ok: true; status: PreviewStatus } | { ok: false; why: StartWhy };
export type PagesResult = { ok: true; status: PreviewStatus } | { ok: false; why: 'not-found' | 'invalid' };
export type TryResult =
  | { ok: true; response: TryResponse }
  | { ok: false; why: 'not-found' | 'path' | 'headers' | 'confirm' | 'no-server' | 'timeout' | 'connect' };

type DocsPath = '/docs' | '/swagger' | '/redoc';
const DOCS_PATHS: readonly DocsPath[] = ['/docs', '/swagger', '/redoc'];
const POLL_MS = 250;
const AGENT_LOOKBACK_MS = 24 * 60 * 60 * 1000;
const AGENT_SESSIONS = 3;

interface Run {
  state: PreviewState;
  by: PreviewBy;
  candidateId?: string;
  port?: number;
  /** The loopback address the port answered on; set with `port`. */
  host?: Loopback;
  path: string;
  proc?: RunningProcess;
  files?: FileServer;
  output?: OutputTail;
  startedAt: number;
  health: PreviewHealth;
  healthAt?: number;
  status?: number;
  framable?: boolean;
  docsPath?: DocsPath;
  note?: Note;
  /** A port a started server printed (`Local: http://localhost:5174/`). */
  urlPort?: number;
  /** Ports that answered before the start: not the started server's. */
  before: ReadonlySet<number>;
  timers: Array<ReturnType<typeof setTimeout>>;
}

interface Plan {
  projectId: string;
  candidates: Candidate[];
  listening: number[];
}

interface View {
  map: ProjectMap | undefined;
  candidates: Candidate[];
  kind: PreviewKind;
  excluded: readonly string[];
  root: string | undefined;
}

const settingKey = (what: 'choice' | 'pages', projectId: string) => `preview.${what}.${projectId}`;
/** The settings the preview keeps for a project: removed with the project's records (runtime/data.ts). */
export const previewSettingKeys = (projectId: string): string[] => [
  settingKey('choice', projectId),
  settingKey('pages', projectId),
];
const live = (run: Run | undefined): run is Run => run?.state === 'starting' || run?.state === 'running';

/** A page the person names: a plain path on the app's own origin. */
export function pagePath(raw: string): string | undefined {
  if (!raw.startsWith('/') || raw.includes('//') || raw.includes('\\') || raw.length > 2048) return undefined;
  if (/[\p{Cc}\p{Cf}\s]/u.test(raw)) return undefined;
  return raw;
}

export class PreviewManager implements PreviewTargets {
  private readonly opts: PreviewOptions;
  private readonly runner: ProcessRunner;
  private readonly probe: PortProbe;
  private readonly host: CommandHost;
  private readonly plans: CodeBook<Plan>;
  private readonly runs = new Map<string, Run>();
  private closed = false;

  constructor(opts: PreviewOptions) {
    this.opts = opts;
    this.runner = opts.runner ?? new NodeRunner();
    this.probe = opts.probe ?? loopbackProbe;
    this.host = {
      env: opts.env,
      platform: opts.platform ?? process.platform,
      isFile: opts.isFile ?? isFileOnDisk,
    };
    this.plans = new CodeBook<Plan>({ clock: opts.clock, ttlMs: PREVIEW_PLAN_MS, max: 32 });
  }

  /** `GET …/preview`; undefined for a project the store does not know. */
  async status(projectId: string, lang: Lang): Promise<PreviewStatus | undefined> {
    if (!this.opts.store.getProject(projectId)) return undefined;
    const view = this.view(projectId);
    const run = this.runs.get(projectId);
    if (run) await this.checkHealth(run, view.kind);
    const listening = await this.listening(projectId, view, run);
    const canAct = !this.closed && !live(run) && (view.candidates.some((c) => !c.blocked) || listening.length > 0);
    const plan = canAct ? this.plans.issue({ projectId, candidates: view.candidates, listening }) : undefined;
    const chosen = this.chosen(projectId);
    const running = run?.state === 'running';
    return {
      projectId,
      kind: view.kind,
      server: this.server(run, lang),
      candidates: view.candidates.map((c) => this.shownCandidate(c, c.id === chosen, lang)),
      ...(plan ? { planId: plan.code, expiresAt: plan.expiresAt } : {}),
      listening,
      pages: this.pages(projectId, view.map),
      mapPages: mapPages(view.map),
      ...(running && run.docsPath ? { docsPath: run.docsPath } : {}),
      endpoints: tryEndpoints(view.map),
      browser: this.opts.browser?.() ?? 'none',
      ...(view.kind === 'none' ? { nothing: this.nothing(projectId, view.map, lang) } : {}),
    };
  }

  /** `POST …/preview/start`: a candidate with the person's code, or a port that answers. */
  async start(projectId: string, body: PreviewStartBody, lang: Lang): Promise<StartResult> {
    if (!this.opts.store.getProject(projectId)) return { ok: false, why: 'not-found' };
    if (this.closed) return { ok: false, why: 'closed' };
    const plan = this.plans.take(body.planId);
    if (!plan || plan.projectId !== projectId) return { ok: false, why: 'plan' };
    if (live(this.runs.get(projectId))) return { ok: false, why: 'running' };
    if ('join' in body) {
      const port = body.join;
      const host = plan.listening.includes(port) ? await this.probe.open(port) : undefined;
      if (host === undefined) return { ok: false, why: 'not-listening' };
      const agent = this.agentServes(projectId);
      const by: PreviewBy = agent.ports.includes(port) || (agent.seen && agent.ports.length === 0) ? 'agent' : 'found';
      this.runs.set(projectId, {
        state: 'running',
        by,
        port,
        host,
        path: '/',
        startedAt: this.opts.clock.now(),
        health: 'unknown',
        note: { key: 'preview.note.joined', params: { port } },
        before: new Set(),
        timers: [],
      });
    } else {
      const cand = plan.candidates.find((c) => c.id === body.candidateId);
      if (!cand) return { ok: false, why: 'unknown-candidate' };
      if (cand.blocked) return { ok: false, why: 'blocked' };
      this.keepChoice(projectId, cand.id);
      if (cand.source === 'static') {
        const started = await this.serveFiles(projectId, cand);
        if (!started) return { ok: false, why: 'failed' };
      } else {
        if (cand.port !== undefined && (await this.probe.open(cand.port)) !== undefined)
          return { ok: false, why: 'port-busy' };
        const view = this.view(projectId);
        const before = new Set(await this.openPorts(this.watchPorts(projectId, view)));
        if (live(this.runs.get(projectId))) return { ok: false, why: 'running' };
        this.launch(projectId, cand, before);
      }
    }
    const status = await this.status(projectId, lang);
    return status ? { ok: true, status } : { ok: false, why: 'not-found' };
  }

  /** `POST …/preview/stop`: the engine's own server goes with its tree; another is only let go. */
  async stop(projectId: string, lang: Lang): Promise<PreviewStatus | undefined> {
    if (!this.opts.store.getProject(projectId)) return undefined;
    const run = this.runs.get(projectId);
    if (run && run.state !== 'off') {
      const wasLive = live(run);
      this.clearTimers(run);
      run.state = 'off';
      if (run.by === 'engine') {
        run.note = { key: 'preview.note.stopped' };
        await this.halt(run);
      } else {
        run.note = wasLive ? { key: 'preview.note.disconnected' } : { key: 'preview.note.stopped' };
      }
      run.output = undefined;
    }
    return this.status(projectId, lang);
  }

  /** `PUT …/preview/pages`: the pages shot besides the root, kept in the engine's settings. */
  async setPages(projectId: string, paths: readonly string[], lang: Lang): Promise<PagesResult> {
    if (!this.opts.store.getProject(projectId)) return { ok: false, why: 'not-found' };
    const out: string[] = [];
    for (const raw of paths) {
      const p = pagePath(raw);
      if (p === undefined) return { ok: false, why: 'invalid' };
      if (p !== '/' && !out.includes(p)) out.push(p);
    }
    this.opts.store.setSetting(settingKey('pages', projectId), out.slice(0, SHOT_PAGES_MAX));
    const status = await this.status(projectId, lang);
    return status ? { ok: true, status } : { ok: false, why: 'not-found' };
  }

  /** `POST …/preview/request` (docs/14 §6): to the running server's port, on the loopback address it answered on. */
  async tryRequest(projectId: string, req: TryRequest): Promise<TryResult> {
    if (!this.opts.store.getProject(projectId)) return { ok: false, why: 'not-found' };
    const p = tryPath(req.path);
    if (p === undefined) return { ok: false, why: 'path' };
    const headers = tryHeaders(req.headers);
    if (headers === undefined) return { ok: false, why: 'headers' };
    if (req.method !== 'GET' && req.confirm !== true) return { ok: false, why: 'confirm' };
    const run = this.runs.get(projectId);
    if (run?.state !== 'running' || run.port === undefined || run.host === undefined || run.files)
      return { ok: false, why: 'no-server' };
    const out = await sendTry({
      host: run.host,
      port: run.port,
      method: req.method,
      path: p,
      headers,
      ...(req.body !== undefined ? { body: req.body } : {}),
    });
    return out.ok ? { ok: true, response: out.response } : { ok: false, why: out.why };
  }

  /** The app of this project that answers now (the shots side's question). */
  target(projectId: string): PreviewTarget | undefined {
    const run = this.runs.get(projectId);
    if (run?.state !== 'running' || run.port === undefined || run.host === undefined) return undefined;
    const origin = loopbackOrigin(run.host, run.port);
    const src = run.files ? run.files.keyed() : `${origin}${run.path}`;
    const pages = this.pages(projectId, this.opts.maps.current(projectId)).map((p) => p.path);
    return { origin, src, paths: ['/', ...pages.filter((p) => p !== '/')].slice(0, 1 + SHOT_PAGES_MAX) };
  }

  /** Stops every server the engine started, with its tree (the engine is stopping). */
  async close(): Promise<void> {
    this.closed = true;
    const waits: Array<Promise<void>> = [];
    for (const run of this.runs.values()) {
      this.clearTimers(run);
      if (run.by === 'engine' && run.state !== 'off') {
        run.state = 'off';
        waits.push(this.halt(run));
      }
    }
    await Promise.all(waits);
  }

  // --- What the project offers ------------------------------------------------------------------

  private view(projectId: string): View {
    const target = this.opts.maps.target(projectId);
    const map = this.opts.maps.current(projectId);
    if (!target) return { map: undefined, candidates: [], kind: 'none', excluded: [], root: undefined };
    let candidates: Candidate[] = [];
    try {
      candidates = gatherCandidates({
        root: target.root,
        map,
        host: this.host,
        ...(this.opts.launch ? { launch: this.opts.launch } : {}),
      });
    } catch (err) {
      this.opts.onError?.(err);
    }
    const kind = previewKind({
      map,
      staticSite: candidates.some((c) => c.source === 'static'),
      launch: candidates.some((c) => c.source === 'launch'),
      scripts: candidates.some((c) => c.source === 'script'),
    });
    return { map, candidates, kind, excluded: target.excluded, root: target.root };
  }

  private shownCandidate(c: Candidate, chosen: boolean, lang: Lang): PreviewCandidate {
    return {
      id: c.id,
      source: c.source,
      text: c.text,
      ...(c.runs ? { runs: [...c.runs] } : {}),
      ...(c.argv ? { argv: [...c.argv] } : {}),
      cwd: c.cwd,
      ...(c.port !== undefined ? { port: c.port } : {}),
      ...(c.path !== undefined ? { path: c.path } : {}),
      chosen,
      ...(c.blocked ? { blocked: this.note(c.blocked, lang) } : {}),
    };
  }

  private note(n: Note, lang: Lang): SetupNote {
    const text = t(lang, n.key, { app: brand.name, ...n.params });
    return { key: n.key, ...(n.params ? { params: { ...n.params } } : {}), text };
  }

  private chosen(projectId: string): string | undefined {
    try {
      const v = this.opts.store.getSetting(settingKey('choice', projectId));
      return typeof v === 'string' ? v : undefined;
    } catch {
      return undefined;
    }
  }

  private keepChoice(projectId: string, candidateId: string): void {
    try {
      this.opts.store.setSetting(settingKey('choice', projectId), candidateId);
    } catch (err) {
      this.opts.onError?.(err);
    }
  }

  /** The person's pages when set, else the map's plain routes. */
  private pages(projectId: string, map: ProjectMap | undefined): PreviewPage[] {
    let kept: unknown;
    try {
      kept = this.opts.store.getSetting(settingKey('pages', projectId));
    } catch {
      kept = undefined;
    }
    if (Array.isArray(kept)) {
      const paths = kept.filter((p): p is string => typeof p === 'string' && pagePath(p) !== undefined && p !== '/');
      return paths.slice(0, SHOT_PAGES_MAX).map((path) => ({ path, from: 'person' }));
    }
    return defaultShotPages(map).map((path) => ({ path, from: 'map' }));
  }

  private nothing(projectId: string, map: ProjectMap | undefined, lang: Lang): NonNullable<PreviewStatus['nothing']> {
    let test: TestRun | undefined;
    try {
      test = lastTestRun(this.opts.store, projectId, this.opts.tasks);
    } catch {
      test = undefined;
    }
    return { commands: runLines(map), ...(test ? { lastTest: { ts: test.at, text: this.testLine(test, lang) } } : {}) };
  }

  private testLine(run: TestRun, lang: Lang): string {
    if (run.ok)
      return run.total !== undefined && run.passed !== undefined
        ? t(lang, 'preview.lastTest.passedCount', { passed: run.passed, total: run.total })
        : t(lang, 'preview.lastTest.passed');
    return run.failed !== undefined && run.total !== undefined && run.failed > 0
      ? t(lang, 'preview.lastTest.failedCount', { failed: run.failed, total: run.total })
      : t(lang, 'preview.lastTest.failed');
  }

  // --- Ports ------------------------------------------------------------------------------------

  /**
   * The agent's serve commands (class `cmd.serve`) in the project's open sessions of the last day, and
   * the ports they name. A port it names, or any port when it names none, was the agent's to start.
   */
  private agentServes(projectId: string): { seen: boolean; ports: number[] } {
    const ports = new Set<number>();
    let seen = false;
    try {
      const since = this.opts.clock.now() - AGENT_LOOKBACK_MS;
      for (const s of this.opts.store.sessions({ projectId, limit: AGENT_SESSIONS })) {
        if (s.endedAt !== undefined) continue;
        const task = s.cwd ? this.opts.tasks?.(s.cwd) : undefined;
        for (const e of this.opts.store.events({ sessionId: s.id, kinds: ['tool.started'], since })) {
          if (e.kind !== 'tool.started' || shellClass(e, task ? { task } : {})?.key !== 'cmd.serve') continue;
          seen = true;
          const port = portOfWords((e.target ?? '').split(/\s+/));
          if (port !== undefined) ports.add(port);
        }
      }
    } catch (err) {
      this.opts.onError?.(err);
    }
    return { seen, ports: [...ports] };
  }

  /** The ports looked at for the project: the known list, the candidates', the map's and the agent's. */
  private watchPorts(projectId: string, view: View): number[] {
    const all = new Set<number>(this.opts.ports ?? PREVIEW_PORTS);
    for (const c of view.candidates) if (c.port !== undefined) all.add(c.port);
    for (const p of mapPorts(view.map)) all.add(p);
    for (const p of this.agentServes(projectId).ports) all.add(p);
    const engine = this.opts.enginePort();
    for (const p of this.enginePorts()) all.delete(p);
    all.delete(engine);
    return [...all];
  }

  /** Ports of the servers the engine runs now, any project's. */
  private enginePorts(): number[] {
    const out: number[] = [];
    for (const r of this.runs.values()) if (r.by === 'engine' && live(r) && r.port !== undefined) out.push(r.port);
    return out;
  }

  /** The ports of the list that answer, each with the loopback address it answered on, in the list's order. */
  private async answering(ports: readonly number[]): Promise<Array<{ port: number; host: Loopback }>> {
    const hosts = await Promise.all(ports.map((p) => this.probe.open(p).catch(() => undefined)));
    const out: Array<{ port: number; host: Loopback }> = [];
    ports.forEach((port, i) => {
      const host = hosts[i];
      if (host !== undefined) out.push({ port, host });
    });
    return out;
  }

  private async openPorts(ports: readonly number[]): Promise<number[]> {
    return (await this.answering(ports)).map((a) => a.port);
  }

  /** Ports answering now that the project could join: not the engine's and not the one already joined. */
  private async listening(projectId: string, view: View, run: Run | undefined): Promise<number[]> {
    if (!view.root) return [];
    const skip = live(run) && run.port !== undefined ? run.port : undefined;
    const ports = this.watchPorts(projectId, view).filter((p) => p !== skip);
    return (await this.openPorts(ports)).sort((a, b) => a - b);
  }

  // --- Starting and stopping --------------------------------------------------------------------

  /** The started server's environment: the engine's, without the engine's own variables, no browser opened. */
  /**
   * The started server's environment: the engine's, without the engine's own variables, without any
   * that holds the engine's token, without the OpenTelemetry variables that point at the engine (and
   * then the setup's other telemetry variables) and without the agent's telemetry switch; no browser
   * opened, and on Windows no program looked for in the current folder first.
   */
  private childEnv(): Env {
    const enginePort = this.opts.enginePort();
    const engineAt = [`127.0.0.1:${enginePort}`, `localhost:${enginePort}`, `[::1]:${enginePort}`];
    const token = this.opts.token !== undefined && this.opts.token.length >= TOKEN_MIN ? this.opts.token : undefined;
    const out: Record<string, string | undefined> = {};
    let toEngine = false;
    for (const [k, v] of Object.entries(this.opts.env)) {
      const name = k.toUpperCase();
      if (name.startsWith(brand.envPrefix) || name === 'CLAUDE_CODE_ENABLE_TELEMETRY') continue;
      if (v !== undefined && token !== undefined && v.includes(token)) continue;
      if (name.startsWith('OTEL_') && v !== undefined && engineAt.some((a) => v.toLowerCase().includes(a))) {
        toEngine = true;
        continue;
      }
      out[k] = v;
    }
    if (toEngine) for (const k of Object.keys(out)) if (TELEMETRY_ENV.has(k.toUpperCase())) delete out[k];
    out.BROWSER = 'none';
    if (this.host.platform === 'win32') {
      for (const k of Object.keys(out)) if (k.toUpperCase() === 'NODEFAULTCURRENTDIRECTORYINEXEPATH') delete out[k];
      out.NoDefaultCurrentDirectoryInExePath = '1';
    }
    return out;
  }

  private launch(projectId: string, cand: Candidate, before: ReadonlySet<number>): void {
    const run: Run = {
      state: 'starting',
      by: 'engine',
      candidateId: cand.id,
      path: cand.path ?? '/',
      output: new OutputTail(),
      startedAt: this.opts.clock.now(),
      health: 'unknown',
      note: { key: 'preview.note.starting' },
      before,
      timers: [],
    };
    this.runs.set(projectId, run);
    const spec = cand.run;
    if (!spec) {
      run.state = 'failed';
      run.note = { key: 'preview.note.failed' };
      return;
    }
    const proc = this.runner.start({
      file: spec.file,
      args: spec.args,
      cwd: cand.cwd,
      env: this.childEnv(),
      ...(spec.verbatim ? { verbatim: true } : {}),
    });
    run.proc = proc;
    proc.onLine((raw) => {
      const line = run.output?.push(raw) ?? '';
      if (run.urlPort === undefined) run.urlPort = localUrlPort(line);
    });
    proc.onExit(() => this.exited(run));
    const startMs = this.opts.startMs ?? PREVIEW_START_MS;
    const timeout = setTimeout(() => void this.timedOut(run, startMs), startMs);
    timeout.unref();
    run.timers.push(timeout);
    const watch = this.watchPorts(projectId, this.view(projectId));
    const tick = async (): Promise<void> => {
      if (run.state !== 'starting') return;
      let ready: { port: number; host: Loopback } | undefined;
      try {
        ready = await this.readyPort(run, cand, watch);
      } catch {
        ready = undefined;
      }
      if (run.state !== 'starting') return;
      if (ready !== undefined) {
        this.clearTimers(run);
        run.state = 'running';
        run.port = ready.port;
        run.host = ready.host;
        run.note = { key: 'preview.note.running' };
        return;
      }
      const next = setTimeout(() => void tick(), this.opts.pollMs ?? POLL_MS);
      next.unref();
      run.timers.push(next);
    };
    const first = setTimeout(() => void tick(), this.opts.pollMs ?? POLL_MS);
    first.unref();
    run.timers.push(first);
  }

  /** The port the starting server opened: the one it should, else the one it printed, else a new one of the list. */
  private async readyPort(
    run: Run,
    cand: Candidate,
    watch: readonly number[],
  ): Promise<{ port: number; host: Loopback } | undefined> {
    const known =
      cand.port ?? (run.urlPort !== undefined && run.urlPort !== this.opts.enginePort() ? run.urlPort : undefined);
    if (known !== undefined) {
      const host = await this.probe.open(known);
      return host === undefined ? undefined : { port: known, host };
    }
    const fresh = watch.filter((p) => !run.before.has(p) && !this.enginePorts().includes(p));
    return (await this.answering(fresh))[0];
  }

  private async timedOut(run: Run, startMs: number): Promise<void> {
    if (run.state !== 'starting') return;
    this.clearTimers(run);
    run.state = 'failed';
    run.note = { key: 'preview.note.timeout', params: { seconds: Math.round(startMs / 1000) } };
    await this.halt(run);
  }

  private exited(run: Run): void {
    if (run.state === 'starting') {
      this.clearTimers(run);
      run.state = 'failed';
      run.note = { key: 'preview.note.failed' };
    } else if (run.state === 'running') {
      run.state = 'failed';
      run.note = { key: 'preview.note.exited' };
    }
  }

  private async serveFiles(projectId: string, cand: Candidate): Promise<boolean> {
    const target = this.opts.maps.target(projectId);
    if (!target) return false;
    let files: FileServer;
    try {
      const enginePort = this.opts.enginePort();
      files = await startFileServer({
        root: cand.cwd,
        excluded: target.excluded,
        clock: this.opts.clock,
        frameAncestors: [`http://127.0.0.1:${enginePort}`, `http://localhost:${enginePort}`],
      });
    } catch (err) {
      this.opts.onError?.(err);
      return false;
    }
    if (this.closed || live(this.runs.get(projectId))) {
      await files.close();
      return false;
    }
    this.runs.set(projectId, {
      state: 'running',
      by: 'engine',
      candidateId: cand.id,
      port: files.port,
      host: LOOPBACK,
      path: '/',
      files,
      startedAt: this.opts.clock.now(),
      health: 'green',
      framable: true,
      note: { key: 'preview.note.static' },
      before: new Set(),
      timers: [],
    });
    return true;
  }

  private async halt(run: Run): Promise<void> {
    try {
      await run.proc?.stop();
      await run.files?.close();
    } catch (err) {
      this.opts.onError?.(err);
    }
  }

  private clearTimers(run: Run): void {
    for (const t of run.timers.splice(0)) clearTimeout(t);
  }

  // --- The status strip -------------------------------------------------------------------------

  /** The root's answer at most every 15 s (decision 0030 item 8), and the API's own docs page. */
  private async checkHealth(run: Run, kind: PreviewKind): Promise<void> {
    if (run.state !== 'running' || run.port === undefined || run.host === undefined) return;
    const { port, host } = run;
    const now = this.opts.clock.now();
    if (run.files) {
      run.healthAt = now;
      return;
    }
    if (run.healthAt !== undefined && now - run.healthAt < (this.opts.healthMs ?? PREVIEW_HEALTH_MS)) return;
    run.healthAt = now;
    const answer = await this.probe.get(host, port, '/').catch(() => undefined);
    run.health = healthOf(answer?.status);
    if (answer) {
      run.status = answer.status;
      run.framable = framableOf(answer.headers, this.opts.enginePort());
    } else {
      run.status = undefined;
    }
    if (kind !== 'api' || run.docsPath !== undefined || !answer) return;
    for (const p of DOCS_PATHS) {
      const docs = await this.probe.get(host, port, p).catch(() => undefined);
      if (docs && docs.status >= 200 && docs.status < 400) {
        run.docsPath = p;
        return;
      }
    }
  }

  private server(run: Run | undefined, lang: Lang): PreviewServer {
    if (!run) return { state: 'off', health: 'unknown' };
    const on = run.state !== 'off';
    const running = run.state === 'running' && run.port !== undefined && run.host !== undefined;
    const origin = run.port !== undefined && run.host !== undefined ? frameOrigin(run.host, run.port) : undefined;
    return {
      state: run.state,
      ...(on ? { by: run.by } : {}),
      ...(on && run.candidateId !== undefined ? { candidateId: run.candidateId } : {}),
      ...(running && origin
        ? { port: run.port, origin, src: run.files ? run.files.frameSrc() : `${origin}${run.path}` }
        : {}),
      ...(on ? { startedAt: run.startedAt } : {}),
      health: running ? run.health : 'unknown',
      ...(running && run.healthAt !== undefined ? { healthAt: run.healthAt } : {}),
      ...(running && run.status !== undefined ? { status: run.status } : {}),
      ...(running && run.framable !== undefined ? { framable: run.framable } : {}),
      ...(run.note ? { note: this.note(run.note, lang) } : {}),
      ...(on && run.output ? { output: run.output.all() } : {}),
    };
  }
}
