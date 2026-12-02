// The engine as the desktop app runs it (docs/21 §4, decision 0033). tools/pack.ts bundles this file
// as `dist/desktop.js`; the app imports it from the package it carries and starts the engine in its
// own process, with the options `start --foreground` gives it (engine.ts). When an engine runs
// already (`npx seyir`, a second copy of the app), its lock file names it and the app shows that one
// instead (docs/04 §5). Without Node 24 or later on PATH the status line and the other agents' hooks,
// which run the CLI, are blocked with a note; everything else works.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  type DesktopEngine,
  type DesktopEntry,
  type DesktopGlance,
  type DesktopSessionLine,
  type DesktopStart,
  EngineClient,
  type EngineRef,
  ensureHome,
  errorCode,
  fileLogger,
  findEngine,
  findOnPath,
  LOG_DIR,
  LOG_FILE,
  type Logger,
  logLevel,
  type RunningEngine,
  readConfig,
  resolveHome,
  resolvePort,
  SeyirError,
  SystemClock,
  signInUrl,
  startEngine,
} from '@seyir/engine';
import { demoFile, webRoot } from './files.ts';
import { pickLang, version } from './main.ts';
import { cliStatusCommand, guardProgramLookup } from './programs.ts';

/** The oldest Node the package runs on (docs/21 §2). */
const NODE_MAJOR = 24;
const NODE_PROBE_MS = 5000;
/** Sessions read per project when counting the ones that wait for the person. */
const GLANCE_SESSIONS = 50;

/**
 * Node 24 or later on PATH: its absolute path, or undefined. A `.cmd` or `.bat` wrapper is not taken:
 * the hook commands start Node itself. The version is asked with an argument list, never a shell.
 */
export function findNode(
  env: Readonly<Record<string, string | undefined>>,
  version: (file: string, env: Readonly<Record<string, string | undefined>>) => string = nodeVersion,
): string | undefined {
  const file = findOnPath('node', env);
  if (file === undefined || !path.isAbsolute(file) || /\.(cmd|bat)$/i.test(file)) return undefined;
  try {
    const major = Number(/^v(\d+)\./.exec(version(file, env).trim())?.[1]);
    return Number.isInteger(major) && major >= NODE_MAJOR ? file : undefined;
  } catch {
    return undefined;
  }
}

/** `node --version` of that file, with an argument list and a time limit. */
function nodeVersion(file: string, env: Readonly<Record<string, string | undefined>>): string {
  return execFileSync(file, ['--version'], {
    encoding: 'utf8',
    timeout: NODE_PROBE_MS,
    windowsHide: true,
    env: { ...env },
  });
}

async function signIn(ref: EngineRef): Promise<string | undefined> {
  const code = await new EngineClient(ref).authCode();
  return code.ok ? signInUrl(ref.port, code.data.code) : undefined;
}

/** A session waits for the person when it asks a permission or an answer. */
const WAITS = new Set(['waiting-permission', 'waiting-user']);

export async function glance(client: Pick<EngineClient, 'projects' | 'sessions'>): Promise<DesktopGlance | undefined> {
  const projects = await client.projects();
  if (!projects.ok) return undefined;
  let openSessions = 0;
  const lines: DesktopSessionLine[] = [];
  for (const p of projects.data.items) {
    if (p.openSessions === 0) continue;
    openSessions += p.openSessions;
    const sessions = await client.sessions(p.id, GLANCE_SESSIONS);
    if (!sessions.ok) continue;
    for (const s of sessions.data.items) {
      if (s.state !== 'ended') lines.push({ project: p.name, waiting: WAITS.has(s.state) });
    }
  }
  // Waiting ones first; otherwise in the engine's order (projects by last activity).
  const sessions = [...lines.filter((l) => l.waiting), ...lines.filter((l) => !l.waiting)];
  return { openSessions, waiting: sessions.filter((l) => l.waiting).length, sessions };
}

/** Another engine, found by its lock file: shown, never stopped. */
function other(ref: EngineRef, home: string, log: Logger): DesktopEngine {
  return {
    port: ref.port,
    home,
    log,
    own: false,
    signIn: () => signIn(ref),
    glance: () => glance(new EngineClient(ref)),
    stop: async () => {},
    stopped: new Promise<void>(() => {}),
  };
}

function own(engine: RunningEngine, home: string, log: Logger): DesktopEngine {
  const ref = { port: engine.port, token: engine.token };
  return {
    port: engine.port,
    home,
    log,
    own: true,
    signIn: () => signIn(ref),
    glance: () => glance(new EngineClient(ref)),
    stop: () => engine.stop(),
    stopped: engine.stopped,
  };
}

/** The engine log, where a failed start is written (docs/04 §11). */
export function logFile(env: Readonly<Record<string, string | undefined>>, userHome: string): string {
  return path.join(resolveHome(env, userHome), LOG_DIR, LOG_FILE);
}

export async function startDesktop(start: DesktopStart): Promise<DesktopEngine> {
  const env: Record<string, string | undefined> = { ...start.env };
  guardProgramLookup(env, process.platform);
  const home = ensureHome(resolveHome(env, start.userHome));
  const level = logLevel(env);
  const log = fileLogger(home, new SystemClock(), level);
  const running = findEngine(home);
  if (running) return other(running, home, log);
  const lang = pickLang({ env, locale: start.locale });
  const { port } = resolvePort(env, readConfig(home));
  try {
    const engine = await startEngine({
      home,
      env,
      userHome: start.userHome,
      port,
      version,
      ...(existsSync(webRoot) ? { webRoot } : {}),
      ...(existsSync(demoFile) ? { demoFile } : {}),
      ...(start.node !== undefined
        ? { statusCommand: cliStatusCommand(start.node, start.cli), hookCommand: { node: start.node, cli: start.cli } }
        : { noCli: true }),
      ...(start.browser ? { browser: start.browser } : {}),
      lang,
      log,
      logLevel: level,
    });
    return own(engine, home, log);
  } catch (err) {
    // Started meanwhile by someone else: show that one.
    if (err instanceof SeyirError && err.code === 'already-running') {
      const ref = findEngine(home);
      if (ref) return other(ref, home, log);
    }
    // The code only, never the message: the app names this log in its error box.
    log({ level: 'error', msg: 'desktop engine did not start', code: errorCode(err) });
    throw err;
  }
}
const entry = { version, findNode, logFile, startDesktop } satisfies DesktopEntry;
export default entry;
